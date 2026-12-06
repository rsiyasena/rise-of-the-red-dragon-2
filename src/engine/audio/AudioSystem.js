/**
 * High-fidelity Audio System for Rise of the Red Dragon 2.
 * - Theme music: user's epic orchestral South China Storm (`./audio/theme.mp3`)
 * - Ambience: seamless coastal ocean waves (`./audio/sfx/ocean_loop.mp3`)
 * - 20 bespoke SFX generated locally via LocalAI Stable Audio 3 Small-SFX!
 * Features per-sound throttling, subtle pitch humanization, master/music/SFX mix, and boss boost.
 */
const SFX_LIST = [
  'tide_whip', 'dragon_sword', 'cannon_fire', 'fire_talisman',
  'wind_blade', 'storm_thunder', 'serpent_cast',
  'hit_flesh', 'hit_crit', 'enemy_die',
  'pearl_pickup', 'heal_chime', 'level_gong', 'player_hurt',
  'arrow_shoot', 'boss_roar', 'boss_slam', 'boss_beam',
  'ui_click', 'victory_gong', 'ocean_loop',
];

export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.ambienceGain = null;
    this.buffers = new Map();
    this.lastPlayed = new Map();
    this.muted = false;
    this.musicVol = 0.42;
    this.sfxVol = 0.68;
    this._musicEl = null;
    this._musicNode = null;
    this._oceanSrc = null;
    this._loaded = false;
    this._unlocked = false;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 1;
      this.masterGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVol;
      this.sfxGain.connect(this.masterGain);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicVol;
      this.musicGain.connect(this.masterGain);

      this.ambienceGain = this.ctx.createGain();
      this.ambienceGain.gain.value = 0.22;
      this.ambienceGain.connect(this.masterGain);

      this._preloadAll();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this._unlocked = true;
  }

  async _preloadAll() {
    if (this._loaded) return;
    this._loaded = true;
    await Promise.all(
      SFX_LIST.map(async (name) => {
        try {
          const res = await fetch(`./audio/sfx/${name}.mp3`);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const buf = await this.ctx.decodeAudioData(arr);
          this.buffers.set(name, buf);
          if (name === 'ocean_loop' && this._unlocked && !this._oceanSrc) {
            this._startOceanLoop();
          }
        } catch {
          // ignore decode error
        }
      })
    );
  }

  _startOceanLoop() {
    const buf = this.buffers.get('ocean_loop');
    if (!buf || !this.ctx || this._oceanSrc) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.ambienceGain);
    src.start(0);
    this._oceanSrc = src;
  }

  startMusic() {
    this.unlock();
    if (!this._musicEl) {
      const el = new Audio('./audio/theme.mp3');
      el.loop = true;
      el.crossOrigin = 'anonymous';
      el.volume = 1.0;
      this._musicEl = el;
      try {
        this._musicNode = this.ctx.createMediaElementSource(el);
        this._musicNode.connect(this.musicGain);
      } catch {
        el.volume = this.muted ? 0 : this.musicVol;
      }
    }
    this._musicEl.play().catch(() => {});
    this._startOceanLoop();
  }

  setMusicDuck(ducked) {
    if (!this.musicGain || !this.ctx) return;
    const target = ducked ? this.musicVol * 0.42 : this.musicVol;
    this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.18);
  }

  setBossIntensity(active) {
    if (!this.musicGain || !this.ctx) return;
    const target = active ? Math.min(0.62, this.musicVol * 1.25) : this.musicVol;
    this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.4);
  }

  play(name, { vol = 1.0, throttleMs = 55, pitchJitter = 0.08, rate = 1.0 } = {}) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const buf = this.buffers.get(name);
    if (!buf) return;

    const now = performance.now();
    const prev = this.lastPlayed.get(name) || 0;
    if (now - prev < throttleMs) return;
    this.lastPlayed.set(name, now);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * pitchJitter);

    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(g);
    g.connect(this.sfxGain);
    src.start(0);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.04);
    }
    if (this._musicEl && !this._musicNode) {
      this._musicEl.volume = this.muted ? 0 : this.musicVol;
    }
    return this.muted;
  }
}
