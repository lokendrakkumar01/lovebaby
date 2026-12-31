import crypto from 'node:crypto';
import { rm } from 'node:fs/promises';
import bcrypt from 'bcryptjs';
import { ObjectId } from 'mongodb';
import { fileTypeFromFile } from 'file-type';

const defaults = {
  enabled: false, forcePreview: false, introEnabled: true, introVideoId: null, introPosterId: null,
  unlockAt: '2026-12-31T18:30:00.000Z', passcodeEnabled: false,
  heading: 'Happy Birthday, My Jaan ❤️',
  subtitle: 'You make my little moments brighter, my hardest days softer, and this life sweeter just by being in it.',
  message: 'To the girl who makes my world feel softer and brighter,\n\nLife with you is made of the little moments I treasure most — your smile, our laughs, and all the dreams we share.\n\nI hope this new year brings you every joy your heart deserves. I will be right beside you, making more memories one day at a time.\n\nHappy birthday, My Jaan. I love the life we are building together. ❤️',
  closing: 'Every chapter is brighter with you in it. Here’s to many more, My Jaan ❤️', tune: { type: 'default' }, volume: .5,
};

const legacyText = {
  heading: ['Happy Birthday My Jaan ❤️', defaults.heading],
  subtitle: ['A little surprise for the person who makes every day special.', defaults.subtitle],
  message: ['Happy birthday, my love! Every moment with you is a gift I will always treasure.', defaults.message],
  closing: ['With all my love, always. ❤️', defaults.closing],
};

export function installBirthdayRoutes({ app, birthdayMedia, birthdaySettings, entries, users, systemGalleryId,
  requireAdmin, verifySignedToken, parseCookies, saveMedia, streamMedia, destroyCloudMedia,
  cloudinary, memoryUpload, birthdayUploadLimiter, rateLimit, isProduction }) {
  const settingsId = 'birthday';
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many passcode attempts. Try again in 15 minutes.' } });
  const cookieOptions = { httpOnly: true, secure: isProduction, sameSite: 'lax', path: '/api/birthday', maxAge: 12 * 60 * 60 * 1000 };
  const getSettings = async () => {
    const saved = await birthdaySettings.findOne({ _id: settingsId });
    const config = { ...defaults, ...saved };
    for (const [field, [oldText, newText]] of Object.entries(legacyText)) {
      if (saved?.[field] === oldText) config[field] = newText;
    }
    return config;
  };
  const adminPreview = (req, config) => req.query.preview === '1' && config.forcePreview &&
    verifySignedToken(parseCookies(req.get('cookie')).lm_admin_session, 'admin');
  const passVersion = (config) => crypto.createHash('sha256').update(config.passcodeHash || '').digest('base64url');
  const signUnlock = (config) => {
    const payload = Buffer.from(JSON.stringify({ version: passVersion(config), exp: Date.now() + cookieOptions.maxAge })).toString('base64url');
    return `${payload}.${crypto.createHmac('sha256', process.env.SESSION_SECRET).update(`birthday:${payload}`).digest('base64url')}`;
  };
  const unlockedByPasscode = (req, config) => {
    const [payload, signature, extra] = (parseCookies(req.get('cookie')).lm_birthday_unlock || '').split('.');
    if (!payload || !signature || extra) return false;
    const expected = crypto.createHmac('sha256', process.env.SESSION_SECRET).update(`birthday:${payload}`).digest('base64url');
    if (Buffer.byteLength(signature) !== Buffer.byteLength(expected) || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return false;
    try { const data = JSON.parse(Buffer.from(payload, 'base64url')); return data.exp > Date.now() && data.version === passVersion(config); }
    catch { return false; }
  };
  const stateFor = (req, config) => {
    if (adminPreview(req, config)) return req.query.phase === 'countdown' ? 'countdown' : 'ready';
    if (!config.enabled) return 'disabled';
    if (Date.now() < Date.parse(config.unlockAt)) return 'countdown';
    if (config.passcodeEnabled && !unlockedByPasscode(req, config)) return 'locked';
    return 'ready';
  };
  const mediaView = (entry, admin = false, preview = false) => ({ id: String(entry._id), kind: entry.kind,
    caption: entry.caption || '', label: entry.label || '', order: entry.order || 0,
    url: `${admin ? '/api/admin/birthday/media/' : '/api/birthday/media/'}${entry._id}${preview && !admin ? '?preview=1' : ''}` });
  const publicConfig = (config) => ({ heading: config.heading, subtitle: config.subtitle, message: config.message,
    closing: config.closing, tune: config.tune?.type === 'url' ? { type: 'url', url: config.tune.url } :
      config.tune?.type === 'upload' ? { type: 'upload', url: `/api/birthday/media/${config.tune.id}` } : { type: 'default' } });
  const eligibleLinkedIds = async (docs) => {
    const ids = docs.filter((doc) => doc.sourceEntryId).map((doc) => new ObjectId(doc.sourceEntryId));
    if (!ids.length) return new Set();
    const owners = await users.find({ suspended: { $ne: true }, $or: [{ _id: systemGalleryId }, { visibility: 'all' }, { visibility: { $exists: false } }] }, { projection: { _id: 1 } }).toArray();
    const allowed = await entries.find({ _id: { $in: ids }, ownerId: { $in: owners.map((owner) => owner._id) }, adminHidden: { $ne: true } }, { projection: { _id: 1 } }).toArray();
    return new Set(allowed.map((entry) => String(entry._id)));
  };
  const allowedDocs = async (docs) => {
    const allowed = await eligibleLinkedIds(docs);
    return docs.filter((doc) => !doc.sourceEntryId || allowed.has(doc.sourceEntryId));
  };

  app.get('/api/admin/birthday', requireAdmin, async (_req, res) => {
    const config = await getSettings();
    const docs = await birthdayMedia.find({}).sort({ order: 1, createdAt: 1 }).toArray();
    const { passcodeHash, _id, ...safe } = config;
    res.json({ config: { ...safe, passcodeSet: Boolean(passcodeHash) }, media: docs.map((doc) => mediaView(doc, true)) });
  });
  app.put('/api/admin/birthday', requireAdmin, async (req, res) => {
    const body = req.body || {};
    const date = Date.parse(body.unlockAt);
    const heading = String(body.heading || '').trim();
    const subtitle = String(body.subtitle || '').trim();
    const message = String(body.message || '').trim();
    const closing = String(body.closing || '').trim();
    if (!Number.isFinite(date) || !heading || heading.length > 100 || subtitle.length > 250 || message.length > 5000 || closing.length > 500)
      return res.status(400).json({ error: 'Check the unlock date and text lengths.' });
    const current = await getSettings();
    let passcodeHash = current.passcodeHash;
    if (body.passcode) {
      if (typeof body.passcode !== 'string' || body.passcode.length < 4 || body.passcode.length > 72) return res.status(400).json({ error: 'Use a passcode of 4 to 72 characters.' });
      passcodeHash = await bcrypt.hash(body.passcode, 12);
    }
    if (body.passcodeEnabled && !passcodeHash) return res.status(400).json({ error: 'Set a passcode before enabling the lock.' });
    const introMedia = {};
    for (const [field, kind] of [['introVideoId', 'video'], ['introPosterId', 'image']]) {
      const id = Object.hasOwn(body, field) ? body[field] : current[field];
      if (id && (!ObjectId.isValid(id) || !await birthdayMedia.findOne({ _id: new ObjectId(id), kind })))
        return res.status(400).json({ error: 'Choose a valid birthday opening video and poster.' });
      introMedia[field] = id || null;
    }
    let tune = { type: 'default' };
    if (body.tune?.type === 'url') {
      let url; try { url = new URL(body.tune.url); } catch { return res.status(400).json({ error: 'Enter a valid HTTPS audio URL.' }); }
      if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 1000) return res.status(400).json({ error: 'Enter a valid HTTPS audio URL.' });
      tune = { type: 'url', url: url.href };
    } else if (body.tune?.type === 'upload') {
      if (!ObjectId.isValid(body.tune.id) || !await birthdayMedia.findOne({ _id: new ObjectId(body.tune.id), kind: 'audio' })) return res.status(400).json({ error: 'Choose an uploaded audio file.' });
      tune = { type: 'upload', id: body.tune.id };
    }
    await birthdaySettings.updateOne({ _id: settingsId }, { $set: { enabled: body.enabled === true, forcePreview: body.forcePreview === true,
      introEnabled: typeof body.introEnabled === 'boolean' ? body.introEnabled : current.introEnabled, ...introMedia,
      unlockAt: new Date(date).toISOString(), passcodeEnabled: body.passcodeEnabled === true, ...(passcodeHash ? { passcodeHash } : {}),
      heading, subtitle, message, closing, tune, volume: Number.isFinite(body.volume) ? Math.max(0, Math.min(1, body.volume)) : .5, updatedAt: new Date() } }, { upsert: true });
    res.json({ ok: true });
  });
  app.post('/api/admin/birthday/media', requireAdmin, birthdayUploadLimiter, memoryUpload.single('file'), async (req, res) => {
    const entry = await saveMedia(systemGalleryId, req, birthdayMedia);
    await birthdayMedia.updateOne({ _id: entry._id }, { $set: { order: Date.now(), label: '' } });
    res.status(201).json({ item: mediaView({ ...entry, order: Date.now() }, true) });
  });
  app.patch('/api/admin/birthday/opening', requireAdmin, async (req, res) => {
    const { kind, id } = req.body || {};
    if (!['video', 'image'].includes(kind) || !ObjectId.isValid(id)) return res.status(400).json({ error: 'Choose a valid opening file.' });
    const doc = await birthdayMedia.findOne({ _id: new ObjectId(id), kind });
    if (!doc || !(await allowedDocs([doc])).length) return res.status(404).json({ error: 'Opening file is unavailable.' });
    const field = kind === 'video' ? 'introVideoId' : 'introPosterId';
    await birthdaySettings.updateOne({ _id: settingsId }, { $set: { [field]: id, introEnabled: true, updatedAt: new Date() } }, { upsert: true });
    res.json({ ok: true });
  });
  app.post('/api/admin/birthday/audio', requireAdmin, birthdayUploadLimiter, memoryUpload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Choose an audio file.' });
    try {
      const type = await fileTypeFromFile(req.file.path);
      if (!type || !['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/flac'].includes(type.mime))
        return res.status(415).json({ error: 'Choose an MP3, M4A, WAV, OGG or FLAC audio file.' });
      const uploaded = await cloudinary.uploader.upload(req.file.path, { resource_type: 'video', type: 'authenticated', folder: 'little-moments/birthday-audio', unique_filename: true });
      const doc = { kind: 'audio', publicId: uploaded.public_id, resourceType: 'video', deliveryType: 'authenticated', version: uploaded.version, format: uploaded.format, createdAt: new Date() };
      const result = await birthdayMedia.insertOne(doc);
      res.status(201).json({ item: mediaView({ ...doc, _id: result.insertedId }, true) });
    } finally { await rm(req.file.path, { force: true }); }
  });
  app.post('/api/admin/birthday/import', requireAdmin, async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids)] : [];
    if (!ids.length || ids.length > 500 || ids.some((id) => !ObjectId.isValid(id))) return res.status(400).json({ error: 'Select valid memories to import.' });
    const docs = await entries.find({ _id: { $in: ids.map((id) => new ObjectId(id)) }, kind: { $in: ['image', 'video'] }, adminHidden: { $ne: true } }).toArray();
    const allowed = await allowedDocs(docs.map((doc) => ({ ...doc, sourceEntryId: String(doc._id) })));
    if (allowed.length !== ids.length) return res.status(400).json({ error: 'Some memories are private or unavailable.' });
    const existing = new Set((await birthdayMedia.find({ sourceEntryId: { $in: ids } }).toArray()).map((doc) => doc.sourceEntryId));
    const copies = allowed.filter((doc) => !existing.has(doc.sourceEntryId)).map((doc, index) => ({ sourceEntryId: doc.sourceEntryId,
      kind: doc.kind, caption: doc.caption || '', label: '', order: Date.now() + index, publicId: doc.publicId,
      resourceType: doc.resourceType, deliveryType: doc.deliveryType, version: doc.version, format: doc.format, createdAt: new Date() }));
    if (copies.length) await birthdayMedia.insertMany(copies);
    res.json({ added: copies.length });
  });
  app.patch('/api/admin/birthday/media/:id', requireAdmin, async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return res.sendStatus(404);
    const caption = String(req.body?.caption || '').trim(); const label = String(req.body?.label || '').trim(); const order = Number(req.body?.order);
    if (caption.length > 180 || label.length > 80 || !Number.isFinite(order)) return res.status(400).json({ error: 'Invalid memory details.' });
    const result = await birthdayMedia.updateOne({ _id: new ObjectId(req.params.id), kind: { $in: ['image', 'video'] } }, { $set: { caption, label, order } });
    if (!result.matchedCount) return res.sendStatus(404);
    res.json({ ok: true });
  });
  app.delete('/api/admin/birthday/media/:id', requireAdmin, async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return res.sendStatus(404);
    const doc = await birthdayMedia.findOne({ _id: new ObjectId(req.params.id) });
    if (!doc) return res.sendStatus(404);
    const config = await getSettings();
    if (config.tune?.type === 'upload' && config.tune.id === req.params.id) return res.status(409).json({ error: 'Select another tune and save before removing this audio.' });
    if ([config.introVideoId, config.introPosterId].includes(req.params.id)) return res.status(409).json({ error: 'Select another opening file and save before removing this memory.' });
    if (!doc.sourceEntryId) await destroyCloudMedia(doc);
    await birthdayMedia.deleteOne({ _id: doc._id });
    res.json({ ok: true });
  });
  app.get('/api/admin/birthday/media/:id', requireAdmin, async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return res.sendStatus(404);
    const doc = await birthdayMedia.findOne({ _id: new ObjectId(req.params.id) });
    if (!doc || !(await allowedDocs([doc])).length) return res.sendStatus(404);
    await streamMedia(req, res, doc);
  });
  app.get('/api/birthday', async (req, res) => {
    const config = await getSettings(); const state = stateFor(req, config);
    res.set('Cache-Control', 'no-store');
    const preview = Boolean(adminPreview(req, config));
    const tune = config.tune?.type === 'upload' ? { type: 'upload', url: `/api/birthday/tune?v=${config.tune.id}${preview ? '&preview=1' : ''}` } : config.tune;
    const base = { state, serverNow: Date.now(), volume: config.volume, unlockAt: preview && req.query.phase === 'countdown' ? new Date(Date.now() + 60000).toISOString() : config.unlockAt,
      ...(state !== 'disabled' ? { tune } : {}) };
    if (state !== 'ready') return res.json(base);
    const docs = await allowedDocs(await birthdayMedia.find({ kind: { $in: ['image', 'video'] } }).sort({ order: 1, createdAt: 1 }).toArray());
    const content = publicConfig(config);
    content.tune = tune;
    if (config.introEnabled) {
      const suffix = preview ? '?preview=1' : '';
      content.intro = {
        videoUrl: config.introVideoId ? `/api/birthday/intro/video${suffix}` : null,
        posterUrl: config.introPosterId ? `/api/birthday/intro/poster${suffix}` : '/birthday-illustration.svg?v=2',
        revision: `${config.introVideoId || ''}:${config.introPosterId || ''}`
      };
    }
    res.json({ ...base, content, media: docs.map((doc) => mediaView(doc, false, preview)) });
  });
  app.get('/api/birthday/intro/:kind', async (req, res) => {
    const config = await getSettings();
    if (!['video', 'poster'].includes(req.params.kind) || !config.introEnabled || stateFor(req, config) !== 'ready') return res.sendStatus(404);
    res.set('Cache-Control', 'private, no-store');
    const selectedId = req.params.kind === 'video' ? config.introVideoId : config.introPosterId;
    if (!selectedId || !ObjectId.isValid(selectedId)) return res.sendStatus(404);
    const doc = await birthdayMedia.findOne({ _id: new ObjectId(selectedId), kind: req.params.kind === 'video' ? 'video' : 'image' });
    if (!doc || !(await allowedDocs([doc])).length) return res.sendStatus(404);
    return streamMedia(req, res, doc);
  });
  app.post('/api/birthday/unlock', limiter, async (req, res) => {
    const config = await getSettings();
    if (!config.enabled || Date.now() < Date.parse(config.unlockAt) || !config.passcodeEnabled || !config.passcodeHash) return res.status(403).json({ error: 'The surprise is not available yet.' });
    const passcode = String(req.body?.passcode || '');
    if (passcode.length > 72 || !await bcrypt.compare(passcode, config.passcodeHash)) return res.status(401).json({ error: 'That passcode did not match.' });
    res.cookie('lm_birthday_unlock', signUnlock(config), cookieOptions);
    res.json({ ok: true });
  });
  app.get('/api/birthday/tune', async (req, res) => {
    const config = await getSettings();
    if ((!config.enabled && !adminPreview(req, config)) || config.tune?.type !== 'upload' || !ObjectId.isValid(config.tune.id)) return res.sendStatus(404);
    const doc = await birthdayMedia.findOne({ _id: new ObjectId(config.tune.id), kind: 'audio' });
    if (!doc) return res.sendStatus(404);
    await streamMedia(req, res, doc);
  });
  app.get('/api/birthday/media/:id', async (req, res) => {
    const config = await getSettings();
    if (stateFor(req, config) !== 'ready' || !ObjectId.isValid(req.params.id)) return res.sendStatus(404);
    const doc = await birthdayMedia.findOne({ _id: new ObjectId(req.params.id) });
    if (!doc || (doc.kind === 'audio' && !(config.tune?.type === 'upload' && config.tune.id === req.params.id)) || !(await allowedDocs([doc])).length) return res.sendStatus(404);
    await streamMedia(req, res, doc);
  });
}
