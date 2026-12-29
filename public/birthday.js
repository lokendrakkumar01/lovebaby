(() => {
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  let state = '', target = 0, serverBase = 0, clockBase = 0, sound = null, armed = false;
  let media = [], index = 0, mode = 'story', viewerFocus = null, typing = null, heroTyping = null, heroTimer = null;
  let heroHeading = '', heroSubtitle = '', heroComplete = false, heroSequence = 0;
  let letterText = '', letterPages = [], letterPageIndex = 0, letterTurnTimer = null, touchX = null;
  let refreshing = false, lastSync = 0, previewDeadline = 0, preview = params.get('preview') === '1';
  const endpoint = () => `/api/birthday${preview ? `?preview=1&phase=${encodeURIComponent(params.get('phase') || 'reveal')}` : ''}`;
  const sections = ['countdown', 'locked', 'celebration', 'disabled'];
  function showState(next) {
    state = next; $('birthday-loading').hidden = true; $('birthday-error').hidden = true;
    sections.forEach((name) => { $(`birthday-${name}`).hidden = name !== next; });
  }
  async function request(path, options = {}) {
    const response = await fetch(path, { cache: 'no-store', credentials: 'same-origin', ...options });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The surprise could not be loaded. Please try again.');
    return data;
  }
  function setSound(source, volume) {
    if (sound) return;
    sound = new BirthdaySound(source || { type: 'default' }, volume ?? .5);
  }
  async function playSound() {
    if (!sound) return;
    try { await sound.resume(); setSoundLabel('Mute sound'); $('birthday-sound-control').hidden = false; }
    catch { setSoundLabel('Play sound'); $('birthday-sound-control').hidden = false; }
  }
  function setSoundLabel(label) { $('birthday-sound-control').textContent = label; $('viewer-sound').textContent = label; }
  function now() { return serverBase + performance.now() - clockBase; }
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
      const data = await request(endpoint());
      serverBase = data.serverNow; clockBase = performance.now(); lastSync = clockBase;
      target = preview && params.get('phase') === 'countdown' ? (previewDeadline ||= Date.parse(data.unlockAt)) : Date.parse(data.unlockAt);
      setSound(data.tune, data.volume);
      if (data.state === 'countdown') {
        showState('countdown'); $('preview-reveal').hidden = !preview;
        const date = new Date(target).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'long', timeStyle: 'short' });
        document.querySelector('.birthday-countdown > p').textContent = `The surprise opens ${date} IST.`;
        tick();
      } else if (data.state === 'ready') {
        const wasCountdown = state === 'countdown';
        const firstReveal = state !== 'celebration';
        showState('celebration');
        heroHeading = data.content.heading; heroSubtitle = data.content.subtitle;
        const posterDate = data.unlockAt && Number.isFinite(Date.parse(data.unlockAt))
          ? new Date(data.unlockAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase()
          : 'MADE FOR YOU';
        $('birthday-poster-date').textContent = `${posterDate} · A DAY FOR US ♡`;
        letterText = data.content.message; $('birthday-closing').textContent = data.content.closing;
        media = data.media || []; renderFeatured(); renderGallery();
        if (firstReveal) startHeroSequence();
        $('birthday-sound-control').hidden = false;
        if (firstReveal) celebrate();
        if (armed || wasCountdown || firstReveal) await playSound();
      } else if (data.state === 'locked') {
        const wasCountdown = state === 'countdown'; showState('locked'); $('birthday-sound-control').hidden = false;
        if (wasCountdown) { celebrate(); await playSound(); }
      } else showState(data.state);
    } catch (error) {
      $('birthday-loading').hidden = true; $('birthday-error').hidden = false; $('birthday-error').textContent = error.message;
    } finally { refreshing = false; }
  }
  function tick() {
    if (state !== 'countdown') return;
    const remaining = Math.max(0, Math.ceil((target - now()) / 1000));
    const values = { days: Math.floor(remaining / 86400), hours: Math.floor(remaining / 3600) % 24,
      minutes: Math.floor(remaining / 60) % 60, seconds: remaining % 60 };
    Object.entries(values).forEach(([key, value]) => { $(key).textContent = String(value).padStart(2, '0'); });
    $('birthday-countdown').classList.toggle('final-seconds', remaining > 0 && remaining <= 10);
    if (remaining === 0 && !refreshing) {
      if (preview && params.get('phase') === 'countdown') { params.set('phase', 'reveal'); }
      refresh();
    }
  }
  function celebrate() {
    const layer = $('birthday-confetti'); layer.replaceChildren();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (let i = 0; i < 55; i++) {
      const piece = document.createElement('i'); piece.textContent = ['♡', '✦', '♥', '✧'][i % 4];
      piece.style.setProperty('--x', `${Math.random() * 100}vw`); piece.style.setProperty('--delay', `${Math.random() * 2}s`);
      piece.style.setProperty('--drift', `${Math.random() * 120 - 60}px`); layer.append(piece);
    }
    setTimeout(() => layer.replaceChildren(), 9000);
  }
  $('enable-sound').addEventListener('click', async () => {
    if (!sound) return;
    try { await sound.arm(); armed = true; $('sound-hint').textContent = 'Sound is ready for the celebration.'; $('enable-sound').textContent = 'Sound enabled ♡'; }
    catch { $('sound-hint').textContent = 'Sound can be played after the reveal using the sound button.'; }
  });
  async function toggleSound() {
    if (sound?.playing) { sound.pause(); setSoundLabel('Play sound'); }
    else { armed = true; await playSound(); }
  }
  $('birthday-sound-control').addEventListener('click', toggleSound);
  $('viewer-sound').addEventListener('click', toggleSound);
  $('preview-reveal').addEventListener('click', () => { params.set('phase', 'reveal'); refresh(); });
  $('birthday-unlock').addEventListener('submit', async (event) => {
    event.preventDefault();
    try { await request('/api/birthday/unlock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passcode: $('birthday-code').value }) }); $('birthday-code').value = ''; await refresh(); }
    catch (error) { $('unlock-status').textContent = error.message; }
  });
  $('open-gift').addEventListener('click', () => {
    showFeatured();
    celebrate(); if (!sound?.playing) { armed = true; playSound(); }
    $('birthday-letter').hidden = false; $('birthday-letter').scrollIntoView({ behavior: 'smooth', block: 'start' });
    letterPages = paginateLetter(letterText); letterPageIndex = 0; showLetterPage(0, false);
  });
  function paginateLetter(text) {
    const paragraphs = String(text).split(/\n\s*\n/u).map((paragraph) => paragraph.trim()).filter(Boolean);
    const pages = [];
    for (const paragraph of paragraphs.length ? paragraphs : [String(text).trim()]) {
      const words = paragraph.match(/\S+/gu) || [];
      let lines = [], line = '';
      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (candidate.length > 300 && line) { lines.push(line); line = word; }
        else line = candidate;
      }
      if (line) lines.push(line);
      pages.push(...lines);
    }
    return pages.length ? pages : ['A little note, written with love. ♡'];
  }
  function showLetterPage(position, animate = true) {
    clearInterval(typing); clearTimeout(letterTurnTimer);
    letterPageIndex = Math.max(0, Math.min(position, letterPages.length - 1));
    const page = $('birthday-book-page');
    const display = () => {
      $('birthday-book-count').textContent = `${String(letterPageIndex + 1).padStart(2, '0')} / ${String(letterPages.length).padStart(2, '0')}`;
      $('birthday-previous-page').disabled = letterPageIndex === 0;
      $('birthday-next-page').textContent = letterPageIndex === letterPages.length - 1 ? 'See our memories →' : 'Turn the page →';
      page.classList.remove('is-turning');
      typing = typeWords($('birthday-letter-text'), letterPages[letterPageIndex], 145, () => { typing = null; });
    };
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { display(); return; }
    page.classList.add('is-turning');
    letterTurnTimer = setTimeout(display, 280);
  }
  $('skip-letter').addEventListener('click', () => {
    clearInterval(typing); $('birthday-letter-text').textContent = letterPages[letterPageIndex] || '';
  });
  $('birthday-previous-page').addEventListener('click', () => showLetterPage(letterPageIndex - 1));
  $('birthday-next-page').addEventListener('click', () => {
    if (letterPageIndex < letterPages.length - 1) showLetterPage(letterPageIndex + 1);
    else openGallery();
  });
  function openGallery() {
    clearInterval(typing); clearTimeout(letterTurnTimer);
    $('birthday-letter-text').textContent = letterPages[letterPageIndex] || '';
    $('birthday-gallery').hidden = false; $('birthday-gallery').scrollIntoView({ behavior: 'smooth' });
  }
  $('open-gallery').addEventListener('click', openGallery);

  function mediaFrame(item, { controls = false, lazy = false } = {}) {
    const frame = document.createElement('div'); frame.className = 'birthday-frame is-loading';
    if (item.kind === 'image') {
      const blur = document.createElement('img'); blur.className = 'birthday-frame-blur'; blur.alt = ''; blur.setAttribute('aria-hidden', 'true'); blur.src = item.url; blur.loading = lazy ? 'lazy' : 'eager';
      const image = document.createElement('img'); image.className = 'birthday-frame-main'; image.alt = item.caption || 'Birthday memory'; image.loading = lazy ? 'lazy' : 'eager'; image.decoding = 'async';
      image.addEventListener('load', () => frame.classList.remove('is-loading'), { once: true });
      image.addEventListener('error', () => { frame.classList.remove('is-loading'); frame.textContent = 'This photo could not be loaded.'; }, { once: true });
      image.src = item.url; frame.append(blur, image);
    } else {
      const video = document.createElement('video'); video.className = 'birthday-frame-main'; video.playsInline = true; video.preload = 'metadata'; video.controls = controls; video.muted = !controls;
      video.addEventListener('loadedmetadata', () => frame.classList.remove('is-loading'), { once: true });
      video.addEventListener('error', () => { frame.classList.remove('is-loading'); frame.textContent = 'This video could not be loaded.'; }, { once: true });
      video.src = item.url; frame.append(video);
    }
    return frame;
  }
  function renderFeatured() {
    const wrap = $('birthday-featured-wrap'); const target = $('birthday-featured-media');
    stopVideos(target); target.replaceChildren();
    const item = media.find((memory) => memory.kind === 'image') || media[0];
    if (!item) { wrap.hidden = true; return; }
    if (!heroComplete) wrap.hidden = true;
    target.append(mediaFrame(item, { controls: item.kind === 'video' }));
    $('birthday-featured-caption').textContent = [item.label, item.caption].filter(Boolean).join(' · ') || 'A moment to keep ♡';
  }
  function typeWords(element, text, delay, done) {
    element.textContent = ''; element.setAttribute('aria-label', text);
    const parts = [...String(text).matchAll(/(\S+)(\s*)/gu)].map((match) => match[1] + match[2]);
    if (!parts.length || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      element.textContent = text; done(); return null;
    }
    let position = 0;
    const timer = setInterval(() => {
      const token = document.createElement('span'); token.className = 'birthday-word';
      token.textContent = parts[position++]; element.append(token);
      if (position >= parts.length) { clearInterval(timer); done(); }
    }, delay);
    return timer;
  }
  function startHeroSequence() {
    const sequence = ++heroSequence; heroComplete = false;
    $('birthday-featured-wrap').hidden = true;
    heroTyping = typeWords($('birthday-title'), heroHeading, 170, () => {
      if (sequence !== heroSequence) return;
      heroTyping = typeWords($('birthday-subtitle'), heroSubtitle, 85, () => {
        if (sequence !== heroSequence) return;
        if (!media.length) { heroComplete = true; return; }
        heroTimer = setTimeout(showFeatured, 5000);
      });
    });
  }
  function showFeatured() {
    if (heroTyping) clearInterval(heroTyping);
    if (heroTimer) clearTimeout(heroTimer);
    heroTyping = null; heroTimer = null; heroComplete = true; heroSequence++;
    $('birthday-title').textContent = heroHeading; $('birthday-subtitle').textContent = heroSubtitle;
    $('birthday-featured-wrap').hidden = !media.length;
    requestAnimationFrame(() => $('birthday-featured-wrap').classList.add('is-visible'));
  }
  function stopVideos(container) {
    container.querySelectorAll('video').forEach((video) => { video.pause(); try { video.currentTime = 0; } catch {} video.removeAttribute('src'); video.load(); });
  }
  function makeButton(label, callback) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'birthday-button secondary'; button.textContent = label;
    button.addEventListener('click', callback); return button;
  }
  function renderGallery() {
    const target = $('birthday-gallery-content'); stopVideos(target); target.replaceChildren(); target.className = mode === 'grid' ? 'birthday-grid' : 'birthday-story';
    $('story-mode').setAttribute('aria-pressed', String(mode === 'story')); $('grid-mode').setAttribute('aria-pressed', String(mode === 'grid'));
    if (!media.length) { target.textContent = 'Birthday memories will appear here soon.'; return; }
    if (mode === 'grid') {
      media.forEach((item, position) => {
        const card = document.createElement('button'); card.type = 'button'; card.className = 'birthday-grid-card'; card.setAttribute('aria-label', `Open ${item.caption || `memory ${position + 1}`}`);
        card.append(mediaFrame(item, { lazy: true })); const caption = document.createElement('span'); caption.textContent = item.label || item.caption || `Memory ${position + 1}`;
        card.append(caption); card.addEventListener('click', () => openViewer(position)); target.append(card);
      });
    } else {
      const item = media[index]; target.append(mediaFrame(item, { controls: true }));
      const caption = document.createElement('p'); caption.className = 'birthday-story-caption'; caption.textContent = [item.label, item.caption].filter(Boolean).join(' · ') || `Memory ${index + 1}`; target.append(caption);
      const controls = document.createElement('div'); controls.className = 'birthday-actions';
      controls.append(makeButton('‹ Previous', () => moveStory(-1)), makeButton('Full screen', () => openViewer(index)), makeButton('Next ›', () => moveStory(1)));
      target.append(controls);
    }
  }
  function moveStory(direction) { if (!media.length) return; index = (index + direction + media.length) % media.length; renderGallery(); }
  $('story-mode').addEventListener('click', () => { mode = 'story'; renderGallery(); });
  $('grid-mode').addEventListener('click', () => { mode = 'grid'; renderGallery(); });
  function renderViewer() {
    const target = $('viewer-media'); stopVideos(target); target.replaceChildren(mediaFrame(media[index], { controls: true }));
    $('viewer-count').textContent = `${index + 1} / ${media.length}`; $('viewer-caption').textContent = [media[index].label, media[index].caption].filter(Boolean).join(' · ');
    $('viewer-prev').disabled = media.length < 2; $('viewer-next').disabled = media.length < 2;
  }
  function openViewer(position) {
    viewerFocus = document.activeElement; index = position; $('birthday-viewer').hidden = false; document.body.classList.add('viewer-open'); renderViewer(); $('viewer-close').focus();
  }
  function closeViewer() {
    $('birthday-viewer').hidden = true; stopVideos($('viewer-media')); $('viewer-media').replaceChildren(); document.body.classList.remove('viewer-open');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    viewerFocus?.focus(); if (mode === 'story') renderGallery();
  }
  function moveViewer(direction) { if (!media.length) return; index = (index + direction + media.length) % media.length; renderViewer(); }
  $('viewer-close').addEventListener('click', closeViewer); $('viewer-prev').addEventListener('click', () => moveViewer(-1)); $('viewer-next').addEventListener('click', () => moveViewer(1));
  $('viewer-media').addEventListener('touchstart', (event) => { touchX = event.changedTouches[0]?.clientX; }, { passive: true });
  $('viewer-media').addEventListener('touchend', (event) => { const dx = event.changedTouches[0]?.clientX - touchX; if (Math.abs(dx) > 55) moveViewer(dx < 0 ? 1 : -1); }, { passive: true });
  document.addEventListener('keydown', (event) => {
    if ($('birthday-viewer').hidden) return;
    if (event.key === 'Escape') closeViewer();
    if (event.key === 'ArrowLeft') moveViewer(-1);
    if (event.key === 'ArrowRight') moveViewer(1);
  });
  setInterval(tick, 250);
  setInterval(() => { if (state === 'countdown' && performance.now() - lastSync > 60000) refresh(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state === 'countdown') refresh(); });
  refresh();
})();
