(() => {
  const $ = (id) => document.getElementById(`birthday-${id}`);
  let config = null, media = [], sound = null, uploadedAudio = null, loaded = false, importLoaded = false;
  const status = (text, target = $('settings-status')) => { target.textContent = text; };
  async function request(path, options = {}) {
    const response = await fetch(path, { credentials: 'same-origin', ...options });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  }
  const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const istInput = (value) => new Date(Date.parse(value) + 330 * 60000).toISOString().slice(0, 19);
  function updateTuneFields() {
    $('url-field').hidden = $('tune-type').value !== 'url';
    $('audio-field').hidden = $('tune-type').value !== 'upload';
    $('tune-url').disabled = $('url-field').hidden;
    $('audio').disabled = $('audio-field').hidden;
    stopSound();
  }
  function stopSound() { sound?.dispose(); sound = null; $('audio-play').textContent = 'Play preview'; }
  async function load() {
    const data = await request('/api/admin/birthday');
    config = data.config; media = data.media; loaded = true;
    $('enabled').checked = config.enabled; $('preview').checked = config.forcePreview; $('intro-enabled').checked = config.introEnabled !== false;
    $('lock').checked = config.passcodeEnabled; $('date').value = istInput(config.unlockAt);
    for (const field of ['heading', 'subtitle', 'message', 'closing']) $(field).value = config[field] || '';
    $('passcode').value = ''; $('pass-status').textContent = config.passcodeSet ? 'A passcode is set. Leave blank to keep it.' : 'No passcode set yet.';
    $('tune-type').value = config.tune?.type || 'default'; $('tune-url').value = config.tune?.url || '';
    $('volume').value = config.volume ?? .5;
    uploadedAudio = config.tune?.type === 'upload' ? { id: config.tune.id, url: `/api/admin/birthday/media/${config.tune.id}` } : null;
    updateTuneFields(); fillIntroChoices(true); renderMedia(); showOpeningStatus();
  }
  function showOpeningStatus() {
    status(`Opening film · ${config?.introVideoId ? 'Set' : 'Not set'} | Poster · ${config?.introPosterId ? 'Set' : 'Not set'}`, $('opening-status'));
  }
  async function refreshMedia() {
    const data = await request('/api/admin/birthday');
    media = data.media; fillIntroChoices(); renderMedia();
  }
  function fillIntroChoices(reset = false) {
    for (const [id, field, kind, fallback] of [
      ['intro-video', 'introVideoId', 'video', 'Choose an uploaded film'],
      ['intro-poster', 'introPosterId', 'image', 'Choose an uploaded poster']
    ]) {
      const select = $(id); const selected = reset ? config?.[field] || '' : select.value;
      select.replaceChildren(new Option(fallback, ''));
      media.filter((item) => item.kind === kind).forEach((item, index) => {
        select.add(new Option(item.caption || item.label || `${kind} ${index + 1}`, item.id));
      });
      select.value = selected;
    }
  }
  function element(tag, text, className = '') {
    const node = document.createElement(tag); node.textContent = text; node.className = className; return node;
  }
  async function saveItem(item) {
    await request(`/api/admin/birthday/media/${item.id}`, json('PATCH', { caption: item.caption, label: item.label, order: item.order }));
  }
  async function reorder(index, direction) {
    const photos = media.filter((item) => item.kind !== 'audio');
    const next = index + direction;
    if (next < 0 || next >= photos.length) return;
    [photos[index], photos[next]] = [photos[next], photos[index]];
    try { await Promise.all(photos.map((item, order) => { item.order = order; return saveItem(item); })); await refreshMedia(); status('Order saved.', $('media-status')); }
    catch (error) { status(error.message, $('media-status')); await refreshMedia(); }
  }
  async function uploadFile(file, endpoint, progress) {
    const form = new FormData(); form.append('file', file);
    return uploadWithProgress(endpoint, form, progress);
  }
  for (const [name, kind, field, select] of [
    ['video', 'video', 'introVideoId', 'intro-video'],
    ['poster', 'image', 'introPosterId', 'intro-poster']
  ]) {
    const input = $(`opening-${name}-file`), button = $(`opening-${name}-upload`);
    button.addEventListener('click', async () => {
      const file = input.files[0], target = $('opening-status');
      if (!file) { status('Choose a file first.', target); return; }
      button.disabled = true;
      try {
        const result = await uploadFile(file, '/api/admin/birthday/media', (p) => status(`Uploading · ${p}`, target));
        await request('/api/admin/birthday/opening', json('PATCH', { kind, id: result.item.id }));
        config[field] = result.item.id; config.introEnabled = true; $('intro-enabled').checked = true;
        await refreshMedia(); $(select).value = result.item.id; input.value = '';
        status(`${name === 'video' ? 'Film' : 'Poster'} uploaded and set. Open admin preview to see it.`, target);
      } catch (error) { status(error.message, target); }
      finally { button.disabled = false; }
    });
  }
  function renderMedia() {
    const target = $('media-list'); target.replaceChildren();
    const photos = media.filter((item) => item.kind !== 'audio');
    if (!photos.length) { target.append(element('p', 'No birthday memories yet. Upload or import some above.')); return; }
    photos.forEach((item, index) => {
      const card = element('article', '', 'birthday-admin-card');
      const preview = document.createElement(item.kind === 'video' ? 'video' : 'img');
      preview.src = item.url; preview.className = 'birthday-admin-thumb';
      if (item.kind === 'video') { preview.controls = true; preview.playsInline = true; preview.preload = 'metadata'; }
      else { preview.alt = item.caption || 'Birthday photo'; preview.loading = 'lazy'; }
      card.append(preview);
      for (const [key, label, max] of [['caption', 'Caption', 180], ['label', 'Memory date or label', 80]]) {
        const field = element('label', label); const input = document.createElement('input');
        input.value = item[key] || ''; input.maxLength = max; input.addEventListener('input', () => { item[key] = input.value; });
        field.append(input); card.append(field);
      }
      const actions = element('div', '', 'birthday-admin-actions');
      const action = (label, callback, disabled = false) => {
        const button = element('button', label, 'quiet'); button.type = 'button'; button.disabled = disabled;
        button.addEventListener('click', async () => { try { await callback(); } catch (error) { status(error.message, $('media-status')); } });
        actions.append(button);
      };
      action('Save details', async () => { await saveItem(item); status('Memory details saved.', $('media-status')); });
      const field = item.kind === 'video' ? 'introVideoId' : 'introPosterId';
      action(config?.[field] === item.id ? 'Current opening' : `Set as opening ${item.kind === 'video' ? 'film' : 'poster'}`, async () => {
        await request('/api/admin/birthday/opening', json('PATCH', { kind: item.kind, id: item.id }));
        config[field] = item.id; config.introEnabled = true; $('intro-enabled').checked = true;
        $(item.kind === 'video' ? 'intro-video' : 'intro-poster').value = item.id;
        renderMedia(); showOpeningStatus(); status('Opening selection saved.', $('media-status'));
      }, config?.[field] === item.id);
      action('↑ Up', () => reorder(index, -1), index === 0); action('↓ Down', () => reorder(index, 1), index === photos.length - 1);
      action('Delete', async () => {
        if (!confirm('Remove this memory from the birthday collection? Uploaded files will be deleted from Cloudinary.')) return;
        await request(`/api/admin/birthday/media/${item.id}`, { method: 'DELETE' }); await refreshMedia(); status('Memory removed.', $('media-status'));
      });
      const replace = element('label', 'Replace', 'quiet birthday-replace');
      const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*,video/*';
      input.addEventListener('change', async () => {
        if (!input.files[0] || !confirm('Replace this birthday memory? The old uploaded file will be deleted.')) { input.value = ''; return; }
        try {
          const result = await uploadFile(input.files[0], '/api/admin/birthday/media', (p) => status(p, $('media-status')));
          await saveItem({ ...result.item, caption: item.caption, label: item.label, order: item.order });
          await request(`/api/admin/birthday/media/${item.id}`, { method: 'DELETE' }); await refreshMedia(); status('Memory replaced.', $('media-status'));
        } catch (error) { status(error.message, $('media-status')); }
      });
      replace.append(input); actions.append(replace); card.append(actions); target.append(card);
    });
  }
  document.querySelector('[data-view="birthday-view"]').addEventListener('click', () => {
    if (!loaded) load().catch((error) => status(error.message));
  });
  $('tune-type').addEventListener('change', updateTuneFields);
  $('volume').addEventListener('input', () => sound?.setVolume($('volume').value));
  $('audio').addEventListener('change', async () => {
    const file = $('audio').files[0]; if (!file) return;
    try {
      status('Uploading audio…');
      const result = await uploadFile(file, '/api/admin/birthday/audio', (p) => status(p));
      uploadedAudio = result.item; stopSound(); status('Audio uploaded. Save settings to use it.');
    } catch (error) { status(error.message); }
  });
  $('audio-play').addEventListener('click', async () => {
    if (sound?.playing) { stopSound(); return; }
    const type = $('tune-type').value;
    const url = type === 'url' ? $('tune-url').value.trim() : type === 'upload' ? uploadedAudio?.url : null;
    if (type !== 'default' && !url) { status('Choose an audio file or enter its URL first.'); return; }
    try { sound = new BirthdaySound({ type, url }, Number($('volume').value)); await sound.resume(); $('audio-play').textContent = 'Pause preview'; }
    catch { stopSound(); status('Audio could not be played. Check the file or URL.'); }
  });
  $('settings').addEventListener('submit', async (event) => {
    event.preventDefault();
    const type = $('tune-type').value;
    const tune = type === 'url' ? { type, url: $('tune-url').value.trim() } : type === 'upload' ? { type, id: uploadedAudio?.id } : { type: 'default' };
    const body = { enabled: $('enabled').checked, forcePreview: $('preview').checked, introEnabled: $('intro-enabled').checked, passcodeEnabled: $('lock').checked,
      introVideoId: $('intro-video').value || null, introPosterId: $('intro-poster').value || null,
      passcode: $('passcode').value, unlockAt: `${$('date').value}+05:30`, tune, volume: Number($('volume').value) };
    for (const field of ['heading', 'subtitle', 'message', 'closing']) body[field] = $(field).value;
    try { await request('/api/admin/birthday', json('PUT', body)); await load(); status('Birthday settings saved. Preview links use the saved settings.'); }
    catch (error) { status(error.message); }
  });
  let previewUrls = [];
  $('files').addEventListener('change', () => {
    previewUrls.forEach(URL.revokeObjectURL); previewUrls = [];
    const target = $('upload-preview'); target.replaceChildren();
    [...$('files').files].forEach((file) => {
      const url = URL.createObjectURL(file); previewUrls.push(url);
      const node = document.createElement(file.type.startsWith('video/') ? 'video' : 'img'); node.src = url;
      if (node.tagName === 'VIDEO') { node.muted = true; node.playsInline = true; }
      else node.alt = file.name;
      target.append(node);
    });
  });
  $('upload').addEventListener('click', async () => {
    const files = [...$('files').files]; if (!files.length) return;
    const progress = $('upload-progress'); progress.hidden = false; $('upload').disabled = true;
    let completed = 0; const errors = [];
    for (const file of files) {
      try { await uploadFile(file, '/api/admin/birthday/media', (p) => status(`${file.name} · ${p}`, $('media-status'))); }
      catch (error) { errors.push(`${file.name}: ${error.message}`); }
      progress.value = ++completed / files.length * 100;
    }
    $('files').value = ''; $('files').dispatchEvent(new Event('change')); $('upload').disabled = false;
    try { await refreshMedia(); } catch (error) { errors.push(error.message); }
    status(errors.length ? `Some uploads failed. ${errors.join(' · ')}` : `${completed} memories uploaded.`, $('media-status'));
  });
  document.querySelector('#birthday-view details').addEventListener('toggle', async (event) => {
    if (!event.currentTarget.open || importLoaded) return;
    try {
      const data = await request('/api/admin/memories'); const target = $('import-list'); target.replaceChildren();
      data.items.filter((item) => ['image', 'video'].includes(item.kind) && item.storyEligible && !item.adminHidden).forEach((item) => {
        const label = element('label', ''); const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.value = item.id;
        label.append(checkbox, document.createTextNode(` ${item.caption || item.kind} · ${item.ownerName}`)); target.append(label);
      });
      importLoaded = true;
    } catch (error) { status(error.message, $('media-status')); }
  });
  $('import').addEventListener('click', async () => {
    const ids = [...$('import-list').querySelectorAll('input:checked')].map((input) => input.value); if (!ids.length) return;
    try { const result = await request('/api/admin/birthday/import', json('POST', { ids })); await refreshMedia(); status(`${result.added} memories imported.`, $('media-status')); }
    catch (error) { status(error.message, $('media-status')); }
  });
})();
