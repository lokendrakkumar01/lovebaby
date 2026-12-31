/* Default melody transcribed from the 1915 public-domain score “Good Morning
   and Happy Birthday” in The Golden Book of Favorite Songs:
   https://commons.wikimedia.org/wiki/File:Golden_Book_Of_Favorite_Songs.pdf
   Synthesized locally; optional audio is supplied by the admin. */
window.BirthdaySound = class BirthdaySound {
  constructor(source = { type: 'default' }, volume = .5) {
    this.source = source; this.volume = volume; this.context = null; this.audio = null;
    this.timer = null; this.fade = null; this.playing = false; this.master = null; this.voices = []; this.audioArmed = false;
    if (source.url) { this.audio = new Audio(source.url); this.audio.preload = 'auto'; this.audio.loop = true; this.audio.volume = volume; }
  }
  async arm() {
    if (this.audio) {
      this.audio.muted = true;
      await this.audio.play();
      this.audioArmed = true;
      return;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error('Sound is unavailable in this browser.');
    if (!this.context) {
      this.context = new AudioContextClass(); this.master = this.context.createGain();
      this.master.gain.value = 0; this.master.connect(this.context.destination);
    }
    await this.context.resume();
  }
  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1, Number(volume) || 0));
    if (this.audio) this.audio.volume = this.volume;
    if (this.master) this.master.gain.setTargetAtTime(this.volume, this.context.currentTime, .05);
  }
  async play() {
    if (this.playing) return;
    if (this.audio) {
      if (!this.audioArmed || this.audio.paused) await this.audio.play();
      this.audioArmed = false;
      this.audio.muted = false; this.audio.volume = 0; this.playing = true;
      let step = 0; clearInterval(this.fade);
      this.fade = setInterval(() => {
        this.audio.volume = this.volume * Math.min(1, ++step / 18);
        if (step >= 18) clearInterval(this.fade);
      }, 65);
      return;
    }
    await this.arm();
    if (this.playing) return;
    this.master.gain.setTargetAtTime(this.volume, this.context.currentTime, .25);
    this.playing = true;
    const phrase = () => {
      if (!this.playing) return;
      const notes = [[67,.5],[67,.5],[69,1],[67,1],[72,1],[71,2],
        [67,.5],[67,.5],[69,1],[67,1],[74,1],[72,2],
        [67,.5],[67,.5],[79,1],[76,1],[72,1],[71,1],[69,2],
        [77,.5],[77,.5],[76,1],[72,1],[74,1],[72,2]];
      const beat = .52; let offset = .05; this.voices = [];
      notes.forEach(([midi, length]) => {
        const start = this.context.currentTime + offset; const oscillator = this.context.createOscillator(); const gain = this.context.createGain();
        oscillator.type = 'sine'; oscillator.frequency.value = 440 * 2 ** ((midi - 69) / 12);
        gain.gain.setValueAtTime(.0001, start); gain.gain.exponentialRampToValueAtTime(.15, start + .035);
        gain.gain.exponentialRampToValueAtTime(.0001, start + length * beat + .18);
        oscillator.connect(gain); gain.connect(this.master); oscillator.start(start); oscillator.stop(start + length * beat + .2);
        this.voices.push(oscillator); offset += length * beat;
      });
      this.timer = setTimeout(phrase, (offset + 1) * 1000);
    };
    phrase();
  }
  pause() {
    this.playing = false; clearTimeout(this.timer); clearInterval(this.fade); this.timer = null;
    this.voices.forEach((voice) => { try { voice.stop(); } catch {} }); this.voices = [];
    if (this.audio) { this.audio.pause(); this.audio.muted = false; this.audioArmed = false; }
    if (this.master) this.master.gain.setTargetAtTime(0, this.context.currentTime, .025);
  }
  rewind() {
    this.pause();
    if (this.audio && this.audio.readyState) {
      try { this.audio.currentTime = 0; } catch {}
    }
  }
  async resume() {
    await this.play();
  }
  dispose() {
    this.pause();
    if (this.audio) { this.audio.removeAttribute('src'); this.audio.load(); }
    if (this.context) this.context.close().catch(() => {});
  }
};
