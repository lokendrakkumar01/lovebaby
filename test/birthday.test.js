import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import bcrypt from 'bcryptjs';
import { ObjectId } from 'mongodb';
import { installBirthdayRoutes } from '../lib/birthday.js';

async function fixture(t, initial = {}, extraDocs = []) {
  process.env.SESSION_SECRET = 'test-secret-at-least-thirty-two-characters';
  let settings = { _id: 'birthday', ...initial };
  const id = new ObjectId();
  const docs = [{ _id: id, kind: 'image', caption: 'Memory', order: 1 }, ...extraDocs];
  const birthdaySettings = {
    async findOne() { return settings; },
    async updateOne(_filter, update) { settings = { ...settings, ...update.$set }; }
  };
  const birthdayMedia = {
    find(filter) {
      const result = filter.kind ? docs.filter((doc) => filter.kind.$in.includes(doc.kind)) : docs;
      return { sort() { return this; }, async toArray() { return result; } };
    },
    async findOne(filter) { return docs.find((doc) => String(doc._id) === String(filter._id)) || null; }
  };
  const parseCookies = (header = '') => Object.fromEntries(header.split(';').map((part) => part.trim().split('=')));
  const app = express();
  app.use(express.json());
  installBirthdayRoutes({
    app, birthdaySettings, birthdayMedia, entries: {}, users: {}, systemGalleryId: new ObjectId(),
    requireAdmin(req, res, next) { if (req.get('cookie')?.includes('admin=yes')) next(); else res.sendStatus(401); },
    verifySignedToken: (token) => token === 'yes', parseCookies,
    streamMedia: (req, res, doc) => req.get('range')
      ? res.status(206).type(doc.kind === 'video' ? 'video/mp4' : 'image/webp').send(Buffer.alloc(32))
      : res.send(doc.kind),
    saveMedia: () => {}, destroyCloudMedia: () => {}, cloudinary: {},
    memoryUpload: { single: () => (_req, _res, next) => next() },
    birthdayUploadLimiter: (_req, _res, next) => next(),
    rateLimit: () => (_req, _res, next) => next(), isProduction: false
  });
  const server = await new Promise((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { url: `http://127.0.0.1:${server.address().port}`, id };
}

test('birthday stays private before unlock and preview requires an admin session', async (t) => {
  const { url, id } = await fixture(t, { enabled: true, forcePreview: true, unlockAt: '2099-01-01T00:00:00Z' });
  const publicState = await (await fetch(`${url}/api/birthday?preview=1`)).json();
  assert.equal(publicState.state, 'countdown');
  assert.equal(publicState.media, undefined);
  assert.equal((await fetch(`${url}/api/birthday/media/${id}`)).status, 404);
  const preview = await (await fetch(`${url}/api/birthday?preview=1&phase=reveal`, { headers: { cookie: 'lm_admin_session=yes' } })).json();
  assert.equal(preview.state, 'ready');
  assert.equal(preview.media.length, 1);
  assert.equal((await fetch(`${url}/api/birthday/media/${id}?preview=1`, { headers: { cookie: 'lm_admin_session=yes' } })).status, 200);
});

test('passcode gates media and unlock cookie is signed', async (t) => {
  const { url, id } = await fixture(t, { enabled: true, unlockAt: '2000-01-01T00:00:00Z', passcodeEnabled: true,
    passcodeHash: await bcrypt.hash('1234', 4) });
  assert.equal((await (await fetch(`${url}/api/birthday`)).json()).state, 'locked');
  assert.equal((await fetch(`${url}/api/birthday/media/${id}`)).status, 404);
  const unlock = (passcode) => fetch(`${url}/api/birthday/unlock`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passcode }) });
  assert.equal((await unlock('wrong')).status, 401);
  const response = await unlock('1234');
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie').split(';')[0];
  assert.equal((await (await fetch(`${url}/api/birthday`, { headers: { cookie } })).json()).state, 'ready');
  assert.equal((await fetch(`${url}/api/birthday/media/${id}`, { headers: { cookie: 'lm_birthday_unlock=fake.signature' } })).status, 404);
});

test('settings require admin and validate dates, passcodes and music URLs', async (t) => {
  const { url } = await fixture(t);
  const put = (body, admin = true) => fetch(`${url}/api/admin/birthday`, { method: 'PUT',
    headers: { 'content-type': 'application/json', ...(admin ? { cookie: 'admin=yes' } : {}) }, body: JSON.stringify(body) });
  const valid = { enabled: true, unlockAt: '2027-01-01T00:00:00+05:30', heading: 'Happy Birthday', tune: { type: 'default' }, volume: .7 };
  assert.equal((await put(valid, false)).status, 401);
  assert.equal((await put({ ...valid, unlockAt: 'invalid' })).status, 400);
  assert.equal((await put({ ...valid, passcodeEnabled: true })).status, 400);
  assert.equal((await put({ ...valid, tune: { type: 'url', url: 'http://example.com/song.mp3' } })).status, 400);
  assert.equal((await put(valid)).status, 200);
  const config = await (await fetch(`${url}/api/admin/birthday`, { headers: { cookie: 'admin=yes' } })).json();
  assert.equal(config.config.unlockAt, '2026-12-31T18:30:00.000Z');
  assert.equal(config.config.volume, .7);
  assert.equal(config.config.passcodeHash, undefined);
});

test('opening film and poster follow the birthday unlock and preview rules', async (t) => {
  const videoId = new ObjectId();
  const { url, id } = await fixture(t, { enabled: true, forcePreview: true, unlockAt: '2099-01-01T00:00:00Z' },
    [{ _id: videoId, kind: 'video' }]);
  const settings = { enabled: true, forcePreview: true, unlockAt: '2099-01-01T00:00:00Z', heading: 'Birthday',
    introEnabled: true, introVideoId: String(videoId), introPosterId: String(id) };
  assert.equal((await fetch(`${url}/api/admin/birthday`, { method: 'PUT', headers: { cookie: 'admin=yes', 'content-type': 'application/json' }, body: JSON.stringify(settings) })).status, 200);
  assert.equal((await fetch(`${url}/api/birthday/intro/video`)).status, 404);
  assert.equal((await fetch(`${url}/api/birthday/intro/poster?preview=1`)).status, 404);
  const headers = { cookie: 'lm_admin_session=yes', range: 'bytes=0-31' };
  const preview = await (await fetch(`${url}/api/birthday?preview=1&phase=reveal`, { headers })).json();
  assert.equal(preview.content.intro.videoUrl, '/api/birthday/intro/video?preview=1');
  const video = await fetch(`${url}${preview.content.intro.videoUrl}`, { headers });
  assert.equal(video.status, 206);
  assert.match(video.headers.get('content-type'), /video\/mp4/);
  assert.equal((await video.arrayBuffer()).byteLength, 32);
  const poster = await fetch(`${url}${preview.content.intro.posterUrl}`, { headers });
  assert.equal(poster.status, 206);
  assert.match(poster.headers.get('content-type'), /image\/webp/);
});

test('illustrated opening is available on reveal and opening selections require admin', async (t) => {
  const { url, id } = await fixture(t, { enabled: true, unlockAt: '2000-01-01T00:00:00Z' });
  const publicState = await (await fetch(`${url}/api/birthday`)).json();
  assert.equal(publicState.content.intro.videoUrl, null);
  assert.match(publicState.content.intro.posterUrl, /birthday-illustration/);
  const set = (cookie, body) => fetch(`${url}/api/admin/birthday/opening`, {
    method: 'PATCH', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body)
  });
  assert.equal((await set('', { kind: 'image', id: String(id) })).status, 401);
  assert.equal((await set('admin=yes', { kind: 'audio', id: String(id) })).status, 400);
  assert.equal((await set('admin=yes', { kind: 'image', id: String(id) })).status, 200);
  assert.match((await (await fetch(`${url}/api/birthday`)).json()).content.intro.posterUrl, /intro\/poster/);
});
