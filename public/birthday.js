(() => {
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  let state = '', target = 0, serverBase = 0, clockBase = 0, sound = null, armed = false;
  let media = [], index = 0, mode = 'story', viewerFocus = null, typing = null, heroTyping = null, heroTimer = null;
  let heroHeading = '', heroSubtitle = '', heroComplete = false, heroSequence = 0;
  let letterText = '', letterPages = [], letterPageIndex = 0, letterTurnTimer = null, touchX = null;
  let introTimer = null, autoTimer = null, autoTurn = true, turnBusy = false, pageWriting = false;
  let rainTimer = null, rainCleanup = null, bannerTimer = null;
  let openingTimer = null, openingStage = '', filmPausedByUser = false, storyStarted = false;
  let illustratedOpening = false, illustrationRemaining = 8000, illustrationStarted = 0;
  let currentIntro = null, introRevision = null, refreshInProgress = false;
  let lastReadySnapshot = null;
  let soundKey = '', soundPending = null, soundMutedByUser = false;
  let soundGesturePrepared = false;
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
    source ||= { type: 'default' };
    const key = JSON.stringify(source);
    if (sound && key === soundKey) { sound.setVolume(volume ?? .5); return false; }
    sound?.dispose(); sound = new BirthdaySound(source, volume ?? .5);
    soundKey = key; soundPending = null; return true;
  }
  async function playSound() {
    if (!sound || soundMutedByUser) return;
    if (soundPending) return soundPending;
    const active = sound;
    soundPending = active.resume().then(() => {
      if (sound === active) { setSoundLabel('Mute sound'); $('birthday-sound-control').hidden = !$('birthday-opening').hidden; }
    }).catch(() => {
      if (sound === active) { setSoundLabel('Play sound'); $('birthday-sound-control').hidden = !$('birthday-opening').hidden; }
    }).finally(() => { if (sound === active) soundPending = null; });
    return soundPending;
  }
  function setSoundLabel(label) {
    $('birthday-sound-control').textContent = label; $('viewer-sound').textContent = label;
    const playing = label === 'Mute sound';
    $('opening-sound').textContent = playing ? 'Mute song' : 'Play song';
    $('opening-sound').setAttribute('aria-pressed', String(playing));
    $('opening-music-status').textContent = playing ? 'Playing with your birthday film' : 'Tap anywhere once if sound is blocked';
    document.querySelector('.birthday-opening-music').classList.toggle('is-playing', playing);
  }
  function now() { return serverBase + performance.now() - clockBase; }
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
      const data = await request(endpoint());
      serverBase = data.serverNow; clockBase = performance.now(); lastSync = clockBase;
      target = preview && params.get('phase') === 'countdown' ? (previewDeadline ||= Date.parse(data.unlockAt)) : Date.parse(data.unlockAt);
      const soundChanged = setSound(data.tune, data.volume);
      if (data.state === 'countdown') {
        showState('countdown'); $('preview-reveal').hidden = !preview;
        const date = new Date(target).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'long', timeStyle: 'short' });
        document.querySelector('.birthday-countdown > p').textContent = `The surprise opens ${date} IST.`;
        tick();
      } else if (data.state === 'ready') {
        const snapshot = JSON.stringify([data.content, data.media]);
        if (preview && state === 'celebration' && snapshot === lastReadySnapshot) return;
        lastReadySnapshot = snapshot;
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
        const nextRevision = data.content.intro ? JSON.stringify(data.content.intro) : null;
        const introChanged = nextRevision !== introRevision;
        currentIntro = data.content.intro || null; introRevision = nextRevision;
        $('replay-opening').hidden = !currentIntro;
        if (firstReveal || (preview && introChanged)) {
          if (data.content.intro) startOpening(data.content.intro);
          else { storyStarted = false; beginStory(); }
        }
        $('birthday-sound-control').hidden = false;
        if (!firstReveal && soundChanged && (openingStage || storyStarted)) playSound();
        if (!currentIntro && (armed || wasCountdown || firstReveal)) playSound();
      } else if (data.state === 'locked') {
        const wasCountdown = state === 'countdown'; showState('locked'); $('birthday-sound-control').hidden = false;
        if (wasCountdown) { celebrate(); await playSound(); }
      } else showState(data.state);
    } catch (error) {
      $('birthday-loading').hidden = true; $('birthday-error').hidden = false; $('birthday-error').textContent = error.message;
    } finally { refreshing = false; }
  }
  function beginStory() {
    if (storyStarted) return;
    storyStarted = true; openingStage = ''; clearTimeout(openingTimer);
    const video = $('opening-video'); video.pause(); video.removeAttribute('src'); video.load();
    $('birthday-opening').hidden = true; $('birthday-story-content').hidden = false;
    $('birthday-sound-control').hidden = false;
    if (!sound?.playing) playSound();
    celebrate();
    startHeroSequence();
  }
  function startOpening(sources) {
    clearTimeout(introTimer); clearTimeout(autoTimer); clearTimeout(heroTimer); clearTimeout(letterTurnTimer);
    clearInterval(heroTyping); clearInterval(typing); heroSequence++;
    storyStarted = false;
    $('birthday-opening').hidden = false; $('birthday-story-content').hidden = true;
    $('birthday-sound-control').hidden = true;
    $('opening-poster').src = sources.posterUrl; $('poster-large').src = sources.posterUrl;
    illustratedOpening = !sources.videoUrl;
    illustrationRemaining = 8000;
    const video = $('opening-video');
    video.defaultMuted = true; video.muted = true; video.volume = 0;
    if (sources.videoUrl) video.src = sources.videoUrl;
    playOpeningFilm();
  }
  function runIllustration() {
    const scene = $('opening-illustration');
    scene.style.animationPlayState = 'running';
    illustrationStarted = performance.now();
    clearTimeout(openingTimer);
    if (!document.hidden) openingTimer = setTimeout(showOpeningPoster, illustrationRemaining);
    if (!document.hidden) playSound();
  }
  function pauseIllustration() {
    clearTimeout(openingTimer);
    illustrationRemaining = Math.max(0, illustrationRemaining - (performance.now() - illustrationStarted));
    $('opening-illustration').style.animationPlayState = 'paused';
  }
  function pauseFilmSound() {
    if (sound?.playing) { sound.pause(); setSoundLabel('Play sound'); }
  }
  function playOpeningFilm() {
    clearTimeout(openingTimer); openingStage = 'film'; filmPausedByUser = false;
    const video = $('opening-video');
    $('opening-step').textContent = '01 / 02 · Birthday film';
    video.hidden = illustratedOpening; $('opening-illustration').hidden = !illustratedOpening;
    $('opening-poster').hidden = true; $('opening-view').hidden = true;
    $('opening-play').textContent = 'Pause film';
    if (illustratedOpening) {
      const scene = $('opening-illustration');
      scene.classList.remove('is-playing'); void scene.offsetWidth; scene.classList.add('is-playing');
      illustrationRemaining = 8000; runIllustration(); return;
    }
    if (video.ended) video.currentTime = 0;
    if (!document.hidden) video.play().catch(() => { if (openingStage === 'film') showOpeningPoster(); });
  }
  function showOpeningPoster() {
    if (openingStage !== 'film') return;
    openingStage = 'poster'; $('opening-video').pause(); $('opening-video').hidden = true;
    $('opening-illustration').hidden = true;
    $('opening-poster').hidden = false; $('opening-view').hidden = false;
    $('opening-step').textContent = '02 / 02 · Birthday poster'; $('opening-play').textContent = 'Replay film';
    if (!sound?.playing) playSound();
    scheduleOpeningContinue();
  }
  function scheduleOpeningContinue() {
    clearTimeout(openingTimer);
    if (openingStage === 'poster' && !document.hidden && !$('opening-poster-dialog').open) {
      openingTimer = setTimeout(beginStory, 10000);
    }
  }
  $('opening-video').addEventListener('ended', showOpeningPoster);
  $('opening-video').addEventListener('playing', () => { if (openingStage === 'film') playSound(); });
  $('opening-video').addEventListener('error', showOpeningPoster);
  $('opening-poster').addEventListener('error', () => {
    const poster = $('opening-poster');
    if (!poster.src.includes('/birthday-illustration.svg')) {
      poster.src = '/birthday-illustration.svg?v=2';
      $('poster-large').src = poster.src;
    }
  });
  $('opening-play').addEventListener('click', () => {
    const video = $('opening-video');
    if (openingStage === 'poster') {
      sound?.rewind(); setSoundLabel('Play sound');
      if (illustratedOpening) { playOpeningFilm(); return; }
      if (video.error) video.load();
      else if (video.readyState) video.currentTime = 0;
      playOpeningFilm(); return;
    }
    if (illustratedOpening && openingStage === 'film') {
      if (filmPausedByUser) {
        filmPausedByUser = false; runIllustration(); $('opening-play').textContent = 'Pause film';
      } else {
        filmPausedByUser = true; pauseIllustration(); pauseFilmSound(); $('opening-play').textContent = 'Play film';
      }
      return;
    }
    if (video.paused) { filmPausedByUser = false; video.play().then(() => { $('opening-play').textContent = 'Pause film'; }).catch(showOpeningPoster); }
    else { filmPausedByUser = true; video.pause(); pauseFilmSound(); $('opening-play').textContent = 'Play film'; }
  });
  $('opening-continue').addEventListener('click', beginStory);
  $('replay-opening').addEventListener('click', () => {
    if (!currentIntro) return;
    startOpening(currentIntro); $('birthday-opening').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('opening-view').addEventListener('click', () => {
    clearTimeout(openingTimer); $('opening-poster-dialog').showModal();
  });
  $('poster-close').addEventListener('click', () => $('opening-poster-dialog').close());
  $('opening-poster-dialog').addEventListener('close', () => {
    $('poster-viewport').classList.remove('is-zoomed'); $('poster-zoom').textContent = 'Zoom in'; scheduleOpeningContinue();
  });
  $('poster-zoom').addEventListener('click', () => {
    const zoomed = $('poster-viewport').classList.toggle('is-zoomed');
    $('poster-zoom').textContent = zoomed ? 'Zoom out' : 'Zoom in';
  });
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
    clearInterval(rainTimer); clearTimeout(rainCleanup); clearTimeout(bannerTimer);
    const gift = document.querySelector('.birthday-gift');
    gift.classList.remove('is-opening'); void gift.offsetWidth; gift.classList.add('is-opening');
    const banner = document.createElement('div'); banner.className = 'birthday-rain-banner';
    const photos = media.filter((item) => item.kind === 'image');
    banner.textContent = `🎂 Happy Birthday, My Jaan ❤️ · ${photos.length} little memories`; layer.append(banner);
    bannerTimer = setTimeout(() => banner.remove(), 4200);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const emojis = ['🎂', '🎈', '💖', '🥳', '✨', '💗', '🎉', '🎁', '💕'];
    let photoIndex = 0, waveNumber = 0;
    const mobile = matchMedia('(max-width: 767px)').matches;
    const perWave = mobile ? 3 : 4;
    const waveEveryMs = 1250;
    const photoWaveCount = Math.ceil(photos.length / perWave);
    const rainForMs = Math.max(15000, photoWaveCount * waveEveryMs + 6000);
    const wave = () => {
      if (document.hidden) return;
      const count = mobile ? 7 : 11;
      waveNumber++;
      for (let i = 0; i < count; i++) {
        const showPhoto = photoIndex < photos.length && i >= count - perWave;
        const piece = document.createElement(showPhoto ? 'img' : 'i');
        if (showPhoto) {
          const photo = photos[photoIndex++ % photos.length];
          piece.src = photo.url; piece.alt = ''; piece.draggable = false;
          piece.className = 'birthday-rain-photo';
          piece.style.setProperty('--x', '50vw');
          piece.style.setProperty('--start-y', '38dvh');
          piece.style.setProperty('--delay', '0s');
          piece.style.setProperty('--duration', `${4.8 + Math.random() * 1.4}s`);
          piece.style.setProperty('--drift', `${(Math.random() - .5) * (mobile ? 72 : 86)}vw`);
          piece.addEventListener('error', () => piece.remove(), { once: true });
          piece.addEventListener('animationend', () => piece.remove(), { once: true });
          layer.append(piece); continue;
        }
        const words = i % 6 === 0;
        piece.className = words ? 'birthday-rain-words' : 'birthday-rain-emoji';
        piece.textContent = words ? 'Happy Birthday' : emojis[Math.floor(Math.random() * emojis.length)];
        piece.style.setProperty('--x', `${Math.random() * (words ? 78 : 96)}vw`);
        piece.style.setProperty('--start-y', `${-60 + Math.random() * 25}px`);
        piece.style.setProperty('--delay', `${Math.random() * 1.2}s`);
        piece.style.setProperty('--duration', `${3.8 + Math.random() * 2.5}s`);
        piece.style.setProperty('--drift', `${Math.random() * 100 - 50}px`);
        piece.addEventListener('animationend', () => piece.remove(), { once: true }); layer.append(piece);
      }
    };
    wave(); rainTimer = setInterval(wave, waveEveryMs);
    rainCleanup = setTimeout(() => { clearInterval(rainTimer); }, rainForMs);
  }
  $('enable-sound').addEventListener('click', async () => {
    if (!sound) return;
    try {
      await sound.arm(); armed = true; soundGesturePrepared = true;
      $('sound-hint').textContent = sound.audio ? 'Your birthday song is ready. It will fade in with the film.' : 'Birthday music is ready for the celebration.';
      $('enable-sound').textContent = 'Sound enabled ♡';
    } catch { $('sound-hint').textContent = 'Tap Play song on the surprise if the browser blocks sound.'; }
  });
  document.addEventListener('pointerdown', (event) => {
    if (soundGesturePrepared || !sound || sound.playing || soundMutedByUser || !['countdown', 'celebration'].includes(state)) return;
    if (event.target.closest('button,a,input,select,textarea,[role="button"]')) return;
    soundGesturePrepared = true;
    if (state === 'countdown') {
      sound.arm().then(() => {
        armed = true;
        $('sound-hint').textContent = 'Song ready. It will fade in automatically at midnight.';
        $('enable-sound').textContent = 'Sound enabled ♡';
      }).catch(() => { soundGesturePrepared = false; });
    } else {
      armed = true;
      playSound();
    }
  }, { capture: true, passive: true });
  async function toggleSound() {
    if (sound?.playing) { soundMutedByUser = true; sound.pause(); setSoundLabel('Play sound'); }
    else { soundMutedByUser = false; armed = true; await playSound(); }
  }
  $('opening-sound').addEventListener('click', toggleSound);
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
    openLetter();
  });
  function scheduleLetter() {
    clearTimeout(introTimer);
    if (document.hidden || state !== 'celebration' || !$('birthday-letter').hidden) return;
    introTimer = setTimeout(() => { if (!document.hidden && state === 'celebration') openLetter(); }, 8000);
  }
  function openLetter() {
    clearTimeout(introTimer);
    const letter = $('birthday-letter');
    if (letter.hidden) {
      letter.hidden = false; letterPages = paginateLetter(letterText); letterPageIndex = 0;
      autoTurn = true; showLetterPage(0, false);
    }
    letter.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
  }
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
    if (turnBusy) return;
    clearInterval(typing); clearTimeout(letterTurnTimer); clearTimeout(autoTimer);
    const previous = letterPageIndex;
    letterPageIndex = Math.max(0, Math.min(position, letterPages.length - 1));
    const page = $('birthday-book-page');
    const display = () => {
      turnBusy = false;
      $('birthday-book-count').textContent = `${String(letterPageIndex + 1).padStart(2, '0')} / ${String(letterPages.length).padStart(2, '0')}`;
      $('birthday-previous-page').disabled = letterPageIndex === 0;
      $('birthday-next-page').textContent = letterPageIndex === letterPages.length - 1 ? 'See our memories →' : 'Turn the page →';
      page.classList.remove('is-turning', 'is-turning-back');
      if (animate) {
        page.classList.add('is-arriving');
        const finishArrival = (event) => {
          if (event.target !== page) return;
          page.classList.remove('is-arriving'); page.removeEventListener('animationend', finishArrival);
        };
        page.addEventListener('animationend', finishArrival);
      }
      pageWriting = true; updateAutoTurn();
      typing = typeWords($('birthday-letter-text'), letterPages[letterPageIndex], 145, () => {
        typing = null; pageWriting = false; scheduleAutoTurn();
      });
    };
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { display(); return; }
    turnBusy = true;
    page.classList.remove('is-arriving');
    page.classList.add(letterPageIndex < previous ? 'is-turning-back' : 'is-turning');
    letterTurnTimer = setTimeout(display, 480);
  }
  function updateAutoTurn() {
    const button = $('birthday-auto-turn');
    const finished = letterPageIndex === letterPages.length - 1 && !pageWriting;
    button.textContent = finished ? 'Replay automatic pages' : autoTurn ? 'Pause automatic pages' : 'Resume automatic pages';
    button.setAttribute('aria-pressed', String(autoTurn && !finished));
  }
  function scheduleAutoTurn() {
    clearTimeout(autoTimer); updateAutoTurn();
    if (!autoTurn || document.hidden || $('birthday-letter').hidden || pageWriting || letterPageIndex >= letterPages.length - 1) return;
    const words = (letterPages[letterPageIndex].match(/\S+/gu) || []).length;
    autoTimer = setTimeout(() => {
      const bounds = $('birthday-book-page').getBoundingClientRect();
      if (bounds.bottom <= 0 || bounds.top >= window.innerHeight) {
        autoTimer = setTimeout(scheduleAutoTurn, 1500); return;
      }
      showLetterPage(letterPageIndex + 1);
    }, Math.max(5000, words * 300));
  }
  $('birthday-auto-turn').addEventListener('click', () => {
    if (letterPageIndex === letterPages.length - 1 && !pageWriting) {
      autoTurn = true; showLetterPage(0); return;
    }
    autoTurn = !autoTurn; clearTimeout(autoTimer);
    if (autoTurn && !pageWriting) scheduleAutoTurn();
    else updateAutoTurn();
  });
  $('skip-letter').addEventListener('click', () => {
    if (turnBusy) return;
    clearInterval(typing); typing = null; pageWriting = false;
    $('birthday-letter-text').textContent = letterPages[letterPageIndex] || ''; scheduleAutoTurn();
  });
  $('birthday-previous-page').addEventListener('click', () => showLetterPage(letterPageIndex - 1));
  $('birthday-next-page').addEventListener('click', () => {
    if (turnBusy) return;
    if (letterPageIndex < letterPages.length - 1) showLetterPage(letterPageIndex + 1);
    else openGallery();
  });
  function openGallery() {
    clearInterval(typing); clearTimeout(letterTurnTimer); clearTimeout(autoTimer); clearTimeout(introTimer);
    autoTurn = false; turnBusy = false; pageWriting = false;
    $('birthday-book-page').classList.remove('is-turning', 'is-turning-back', 'is-arriving'); updateAutoTurn();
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
        if (!media.length) { heroComplete = true; scheduleLetter(); return; }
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
    scheduleLetter();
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
  setInterval(() => {
    if (preview && !document.hidden && state === 'celebration' && !refreshInProgress) {
      refreshInProgress = true; refresh().finally(() => { refreshInProgress = false; });
    }
  }, 10000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearTimeout(introTimer); clearTimeout(autoTimer); clearTimeout(openingTimer);
      if (openingStage === 'film') {
        if (illustratedOpening && !filmPausedByUser) pauseIllustration();
        else $('opening-video').pause();
        pauseFilmSound();
      }
      return;
    }
    if (state === 'countdown') refresh();
    if (state === 'celebration') {
      if (openingStage === 'film' && !filmPausedByUser) {
        if (illustratedOpening) runIllustration();
        else $('opening-video').play().catch(showOpeningPoster);
      }
      if (openingStage === 'poster') scheduleOpeningContinue();
      if ($('birthday-letter').hidden && heroComplete) scheduleLetter();
      else if (!$('birthday-letter').hidden && !pageWriting) scheduleAutoTurn();
    }
  });
  refresh();
})();
