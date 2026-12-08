/**
 * Rise of the Red Dragon II — Sprite-Stacking 360° Renderer & Pixel-Art Combat FX
 * Renders the full action-roguelite at crisp art-pixel resolution (integer/nearest upscale):
 *  - Rotatable 360° camera yaw (Q/E, Right-Stick, or Auto-Orbit)
 *  - Adjustable Pitch Squash (0.50..0.92) & live Slice Spacing / Explode (1.0x..2.6x)
 *  - Unified ground-point Y-sorting across 175+ world props, heroes, 150 enemies, 4 colossal bosses & FX
 *  - Full pixel-art combat FX (Dragon Sword sweeps, Tide Whip crescents, Fire Talismans, Storm Call
 *    lightning, Jade Charms, River Serpents, Boss telegraphs & Black Fang's Volumetric Hyper-Beam!)
 */
import { STACK_MOODS } from './StackAtlas.js';

function hexToRgbStr(hex, alpha = 1) {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

export class StackRenderer {
  constructor(container, atlas, world) {
    this.container = container;
    this.atlas = atlas;
    this.world = world;

    // Display canvas stretched to viewport with crisp pixelated CSS scaling
    this.canvas = document.createElement('canvas');
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.imageRendering = 'pixelated';
    this.container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    // Low-res art-pixel framebuffer (all sprite stacks & FX share one crisp art-pixel grid!)
    this.fb = document.createElement('canvas');
    this.fbCtx = this.fb.getContext('2d');

    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.pixelScale = 3; // 3x integer art-pixel scale (crisp 426x240 @ 720p, 640x360 @ 1080p!)
    this.fbW = Math.max(320, Math.round(this.width / this.pixelScale));
    this.fbH = Math.max(180, Math.round(this.height / this.pixelScale));

    // Camera & Sprite-Stacking Demo Parameters
    this.camX = 0;
    this.camZ = 0;
    this.camYaw = 0;          // radians (continuous 360°!)
    this.camYawTarget = 0;
    this.squash = 0.72;       // 0.50..0.92 (tilt angle)
    this.spacing = 1.0;       // 1.0 normal, up to 2.6 for Exploded Slice inspection!
    this.ppu = 12.2;          // art pixels per world unit
    this.ppuTarget = 12.2;
    this.outline = true;
    this.shadow = true;
    this.autoOrbit = false;
    this.moodIdx = 0;
    this.moodOverride = null; // null = follow game voyage/boss mood; 0..5 = user preview override

    // Screen shake & flash state
    this._shakeT = 0;
    this._shakeDur = 0.1;
    this._shakeAmt = 0;
    this._shakeOx = 0;
    this._shakeOy = 0;
    this.stormFlash = 0;
    this.hurtPulse = 0;

    // Transient Combat FX pools
    this.slashes = [];
    this.rings = [];
    this.bolts = [];
    this.pillars = [];
    this.particles = [];
    this.dashGhosts = [];
    this._spawnAges = new Map(); // enemyId -> seconds alive (for bottom-to-top slice-bloom spawn!)
    this._renderList = [];

    // Pre-seeded ambient weather particles (rain / embers / sakura)
    this._weatherSeeds = [];
    for (let i = 0; i < 84; i++) {
      this._weatherSeeds.push({
        x: Math.random(),
        y: Math.random(),
        spd: 0.55 + Math.random() * 0.75,
        len: 4 + Math.floor(Math.random() * 5),
        phase: Math.random() * Math.PI * 2,
      });
    }

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this.resize();
  }

  resize() {
    this.width = this.container.clientWidth || window.innerWidth;
    this.height = this.container.clientHeight || window.innerHeight;
    // Choose a clean integer pixelScale so the art-pixel framebuffer stays around 400..540px wide
    this.pixelScale = this.width >= 1600 ? 4 : (this.width >= 900 ? 3 : 2);
    this.fbW = Math.max(300, Math.ceil(this.width / this.pixelScale));
    this.fbH = Math.max(170, Math.ceil(this.height / this.pixelScale));
    this.fb.width = this.fbW;
    this.fb.height = this.fbH;
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx.imageSmoothingEnabled = false;
    this.fbCtx.imageSmoothingEnabled = false;
  }

  getActiveMood() {
    const idx = this.moodOverride !== null ? this.moodOverride : this.moodIdx;
    return STACK_MOODS[Math.max(0, Math.min(STACK_MOODS.length - 1, idx))] || STACK_MOODS[0];
  }

  setBossFraming(inBoss) {
    this.ppuTarget = inBoss ? 9.8 : 12.2;
  }

  shake(intensity = 0.4, duration = 0.18) {
    if (intensity >= this._shakeAmt || this._shakeT <= 0) {
      this._shakeAmt = intensity;
      this._shakeDur = Math.max(0.05, duration);
      this._shakeT = this._shakeDur;
    }
  }

  /** Camera-relative movement basis matching CameraRig.getMoveBasis() for GameSim! */
  getMoveBasis() {
    const c = Math.cos(this.camYaw);
    const s = Math.sin(this.camYaw);
    // Screen right (+rx) maps to world (cosY, -sinY); Screen down (+ry) maps to world (sinY, cosY)
    return {
      rightX: c,
      rightZ: -s,
      downX: s,
      downZ: c,
    };
  }

  /** Project 3D world (wx, wy, wz) into full viewport pixel coords (for HUD damage numbers & HP bar) */
  worldToScreen(wx, wy, wz) {
    const dx = wx - this.camX;
    const dz = wz - this.camZ;
    const c = Math.cos(this.camYaw);
    const s = Math.sin(this.camYaw);
    const rx = dx * c - dz * s;
    const ry = dx * s + dz * c;
    const fx = this.fbW * 0.5 + rx * this.ppu + this._shakeOx;
    const fy = this.fbH * 0.54 + ry * this.ppu * this.squash - wy * this.ppu * this.spacing + this._shakeOy;
    return {
      x: (fx / this.fbW) * this.width,
      y: (fy / this.fbH) * this.height,
      visible: fx > -40 && fx < this.fbW + 40 && fy > -40 && fy < this.fbH + 40,
    };
  }

  clearFX() {
    this.slashes.length = 0;
    this.rings.length = 0;
    this.bolts.length = 0;
    this.pillars.length = 0;
    this.particles.length = 0;
    this.dashGhosts.length = 0;
    this._spawnAges.clear();
  }

  // ---- Combat FX Spawners (drop-in replacements for Lumina CombatFX) ----
  spawnSlash(x, z, ang, r, arc, color, dur = 0.24, isWave = false) {
    this.slashes.push({ x, z, ang, r, arc, color, life: dur, maxLife: dur, isWave });
  }

  spawnRing(x, z, maxR, color, duration = 0.42) {
    this.rings.push({ x, z, maxR, color, life: duration, maxLife: duration });
  }

  spawnFireExplosion(x, z, r) {
    this.spawnRing(x, z, r * 1.15, 0xff6e24, 0.36);
    this.burst(x, 0.4, z, 0xff8c28, 18, 9.0);
    this.burst(x, 0.6, z, 0xffe066, 10, 6.5);
  }

  spawnSeismicSlam(x, z, r, color = 0xff4455) {
    this.spawnRing(x, z, r * 1.05, color, 0.48);
    this.spawnRing(x, z, r * 0.65, 0xffe088, 0.34);
    this.burst(x, 0.3, z, color, 26, 11.5);
  }

  spawnFirePillar(x, z, scale = 1.0) {
    this.pillars.push({ x, z, color: 0xff7828, core: 0xffe478, w: 1.4 * scale, h: 7.5 * scale, life: 0.42, maxLife: 0.42 });
    this.burst(x, 0.5, z, 0xffaa38, 10, 6.0);
  }

  spawnDashCyclone(x, z, color = 0x52f6ff) {
    this.spawnRing(x, z, 3.2, color, 0.28);
    this.burst(x, 0.5, z, color, 12, 7.5);
  }

  spawnSigil(x, z, size, color, dur = 0.4) {
    this.spawnRing(x, z, size * 0.7, color, dur);
  }

  spawnHitEffect(x, y, z, { crit = false, kx = 0, kz = 0 } = {}) {
    const col = crit ? 0xffe866 : 0xffffff;
    const count = crit ? 9 : 4;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (crit ? 6.5 : 4.2) * (0.5 + Math.random() * 0.8);
      this.particles.push({
        x, y: y || 0.9, z,
        vx: Math.cos(a) * spd + kx * 1.8,
        vy: 3.0 + Math.random() * 4.5,
        vz: Math.sin(a) * spd + kz * 1.8,
        col,
        size: crit ? 2 : 1,
        life: 0.22 + Math.random() * 0.14,
        maxLife: 0.36,
      });
    }
  }

  spawnDeathEffect(x, z, { boss = false, miniBoss = false, elite = false } = {}) {
    const count = boss ? 46 : (miniBoss ? 30 : (elite ? 18 : 8));
    const col = boss ? 0xd466ff : (miniBoss ? 0xffbe48 : (elite ? 0x54ffc8 : 0xff6248));
    this.spawnRing(x, z, boss ? 9.5 : (miniBoss ? 6.0 : 2.4), col, boss ? 0.72 : 0.32);
    this.burst(x, 0.8, z, col, count, boss ? 13.0 : 7.5);
  }

  spawnLightning(x, z) {
    const segs = [];
    let cx = 0;
    for (let i = 0; i <= 7; i++) {
      segs.push({ dx: cx, h: (i / 7) * 16.0 });
      cx += (Math.random() - 0.5) * 1.8;
    }
    this.bolts.push({ x, z, segs, life: 0.26, maxLife: 0.26 });
    this.spawnRing(x, z, 2.8, 0x8ef4ff, 0.30);
    this.burst(x, 0.4, z, 0x9ef8ff, 10, 7.0);
  }

  spawnLevelPillar(x, z) {
    this.pillars.push({ x, z, color: 0xffd252, core: 0xffffff, w: 2.2, h: 14.0, life: 0.75, maxLife: 0.75 });
    this.spawnRing(x, z, 6.2, 0xffd85c, 0.58);
    this.burst(x, 1.0, z, 0xffe47a, 24, 9.0);
  }

  burst(x, y, z, color, count = 8, speed = 6.0) {
    if (this.particles.length > 260) return;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.75);
      this.particles.push({
        x, y: y || 0.6, z,
        vx: Math.cos(a) * spd,
        vy: 2.5 + Math.random() * 5.0,
        vz: Math.sin(a) * spd,
        col: color,
        size: Math.random() > 0.55 ? 2 : 1,
        life: 0.26 + Math.random() * 0.24,
        maxLife: 0.5,
      });
    }
  }

  /** Step camera, shake, particles & weather */
  update(dt, elapsed, input, { mode, sim, menuOpen }) {
    // Camera orbit controls (Q/E, Right Stick, or Auto-Orbit showcase!)
    if (mode === 'title') {
      this.camYaw += dt * 0.22;
      this.camYawTarget = this.camYaw;
      this.camX = Math.sin(elapsed * 0.18) * 14;
      this.camZ = Math.cos(elapsed * 0.14) * 14 - 8;
      this.ppu += (10.5 - this.ppu) * Math.min(1, dt * 3.0);
    } else {
      if (!menuOpen && input) {
        let rot = 0;
        if (input.isDown('KeyQ')) rot -= 1;
        if (input.isDown('KeyE')) rot += 1;
        if (Math.abs(input.camStickX || 0) > 0.12) rot += input.camStickX;
        if (rot !== 0) {
          this.autoOrbit = false;
          this.camYawTarget += rot * dt * 1.85;
        }
        if (input.wasPressed('KeyR')) {
          this.camYawTarget = 0;
          this.autoOrbit = false;
        }
      }
      if (this.autoOrbit && !sim.paused && !sim.player.choosing) {
        this.camYawTarget += dt * 0.42;
      }
      this.camYaw += (this.camYawTarget - this.camYaw) * Math.min(1, dt * 9.0);
      const p = sim.player;
      const tx = p.x + p.vx * 0.14;
      const tz = p.z + p.vz * 0.14;
      this.camX += (tx - this.camX) * Math.min(1, dt * 7.5);
      this.camZ += (tz - this.camZ) * Math.min(1, dt * 7.5);
      this.ppu += (this.ppuTarget - this.ppu) * Math.min(1, dt * 3.5);

      // Spawn Sea Dash afterimage ghosts!
      if (p.dashT > 0 && Math.random() < dt * 28) {
        this.dashGhosts.push({
          id: p.hero.id,
          x: p.x,
          z: p.z,
          dirX: p.dirX,
          dirZ: p.dirZ,
          life: 0.24,
          maxLife: 0.24,
        });
      }
    }

    // Update screen shake
    if (this._shakeT > 0) {
      this._shakeT = Math.max(0, this._shakeT - dt);
      const k = (this._shakeT / this._shakeDur) * this._shakeAmt * 7.5;
      this._shakeOx = (Math.random() - 0.5) * 2 * k;
      this._shakeOy = (Math.random() - 0.5) * 2 * k;
    } else {
      this._shakeOx = 0;
      this._shakeOy = 0;
    }

    // Step transient FX
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      this.slashes[i].life -= dt;
      if (this.slashes[i].life <= 0) this.slashes.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      this.rings[i].life -= dt;
      if (this.rings[i].life <= 0) this.rings.splice(i, 1);
    }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      this.bolts[i].life -= dt;
      if (this.bolts[i].life <= 0) this.bolts.splice(i, 1);
    }
    for (let i = this.pillars.length - 1; i >= 0; i--) {
      this.pillars[i].life -= dt;
      if (this.pillars[i].life <= 0) this.pillars.splice(i, 1);
    }
    for (let i = this.dashGhosts.length - 1; i >= 0; i--) {
      this.dashGhosts[i].life -= dt;
      if (this.dashGhosts[i].life <= 0) this.dashGhosts.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) { this.particles.splice(i, 1); continue; }
      pt.x += pt.vx * dt;
      pt.z += pt.vz * dt;
      pt.y = Math.max(0, pt.y + pt.vy * dt);
      pt.vy -= 14.0 * dt;
    }

    // Track enemy spawn-bloom ages
    if (sim && mode === 'playing') {
      const liveIds = new Set();
      for (const e of sim.enemies) {
        if (e.dead) continue;
        liveIds.add(e.id);
        this._spawnAges.set(e.id, (this._spawnAges.get(e.id) || 0) + dt);
      }
      for (const id of this._spawnAges.keys()) {
        if (!liveIds.has(id)) this._spawnAges.delete(id);
      }
    }
  }

  /** Render the full Sprite-Stacked Dragon's Cove frame! */
  render(sim, mode, elapsed) {
    const ctx = this.fbCtx;
    const W = this.fbW;
    const H = this.fbH;
    const mood = this.getActiveMood();
    const cosY = Math.cos(this.camYaw);
    const sinY = Math.sin(this.camYaw);
    const yawDeg = (this.camYaw * 180) / Math.PI;
    const ppu = this.ppu;
    const sq = this.squash;
    const ox = W * 0.5 + this._shakeOx;
    const oy = H * 0.54 + this._shakeOy;

    // 1. Animated Pixel-Art South China Sea Ocean Backdrop
    ctx.fillStyle = mood.waterDeep;
    ctx.fillRect(0, 0, W, H);
    this._drawOceanWaves(ctx, W, H, mood, elapsed, cosY, sinY);

    // 2. Rotated & Squashed Crisp Pixel-Art Island Ground Texture (1:1 lockstep with 3D stacks!)
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(ox, oy);
    ctx.scale(1, sq);
    ctx.rotate(this.camYaw);
    const halfPx = this.world.groundHalfWorld * ppu;
    ctx.drawImage(
      this.world.groundCanvas,
      -halfPx - this.camX * ppu,
      -halfPx - this.camZ * ppu,
      halfPx * 2,
      halfPx * 2
    );

    // 3. Ground-Plane Decals & Telegraphs (in rotated world space so circles become exact perspective ellipses!)
    ctx.translate(-this.camX * ppu, -this.camZ * ppu);

    // Boss Storm Arena Lock Wall
    if (sim && sim.bossArena && mode === 'playing') {
      const a = sim.bossArena;
      const pulse = 0.55 + Math.sin(elapsed * 5.0) * 0.25;
      ctx.strokeStyle = `rgba(216, 108, 255, ${pulse})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(a.x * ppu, a.z * ppu, a.r * ppu, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255, 224, 140, ${pulse * 0.6})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(a.x * ppu, a.z * ppu, (a.r - 0.8) * ppu, elapsed * 0.3, elapsed * 0.3 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Ground Fire Pools & Boss Telegraphs (all unified in sim.zones!)
    if (sim && mode === 'playing') {
      const zones = sim.zones || [];
      for (const z of zones) {
        if (z.kind === 'burn') {
          const alpha = Math.min(0.75, (z.life || 0.5) * 0.65);
          const rPx = z.r * ppu;
          ctx.fillStyle = `rgba(255, 92, 24, ${alpha * 0.55})`;
          ctx.beginPath();
          ctx.arc(z.x * ppu, z.z * ppu, rPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = `rgba(255, 212, 76, ${alpha})`;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(z.x * ppu, z.z * ppu, rPx * (0.72 + Math.sin(elapsed * 14 + z.x) * 0.12), 0, Math.PI * 2);
          ctx.stroke();
        } else if (z.kind === 'beam') {
          this._drawHyperBeamGround(ctx, z, ppu, elapsed);
        } else if (z.kind === 'vortex') {
          const prog = z.maxLife > 0 ? 1 - Math.max(0, z.life / z.maxLife) : 0.5;
          const rPx = z.r * ppu;
          ctx.fillStyle = `rgba(54, 240, 212, ${0.14 + prog * 0.24})`;
          ctx.beginPath();
          ctx.arc(z.x * ppu, z.z * ppu, rPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(148, 255, 238, 0.88)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(z.x * ppu, z.z * ppu, Math.max(2, rPx * (1 - prog * 0.7)), 0, Math.PI * 2);
          ctx.stroke();
        } else {
          const prog = z.maxLife > 0 ? 1 - Math.max(0, z.life / z.maxLife) : 0.8;
          const rPx = z.r * ppu;
          ctx.fillStyle = `rgba(255, 42, 64, ${0.18 + prog * 0.30})`;
          ctx.beginPath();
          ctx.arc(z.x * ppu, z.z * ppu, rPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 198, 96, 0.92)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(z.x * ppu, z.z * ppu, Math.max(1, rPx * prog), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Hero & Boss Ground Sigil Rings
      const p = sim.player;
      ctx.strokeStyle = p.dashT > 0 ? 'rgba(92, 248, 255, 0.85)' : 'rgba(92, 240, 255, 0.42)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(p.x * ppu, p.z * ppu, 1.35 * ppu, 0, Math.PI * 2);
      ctx.stroke();

      for (const e of sim.enemies) {
        if (e.dead || (!e.boss && !e.miniBoss)) continue;
        const ringCol = e.phase2 ? 0xe866ff : (e.def.ringHex || 0xffb838);
        const pulse = 0.92 + Math.sin(elapsed * 5.0) * 0.08;
        ctx.strokeStyle = hexToRgbStr(ringCol, 0.65);
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(e.x * ppu, e.z * ppu, e.r * 1.45 * pulse * ppu, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Sweeping Weapon Slash Arcs (Dragon Sword & Tide Whip!)
    for (const sl of this.slashes) {
      const t = 1 - sl.life / sl.maxLife;
      const alpha = Math.max(0, 1 - t * t);
      const rPx = sl.r * ppu * (0.88 + t * 0.18);
      ctx.strokeStyle = hexToRgbStr(sl.color, alpha * 0.92);
      ctx.lineWidth = (sl.isWave ? 5.5 : 4.2) * (1 - t * 0.4);
      ctx.beginPath();
      ctx.arc(sl.x * ppu, sl.z * ppu, rPx, sl.ang - sl.arc * 0.5, sl.ang + sl.arc * 0.5);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.85})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(sl.x * ppu, sl.z * ppu, rPx * 1.03, sl.ang - sl.arc * 0.42, sl.ang + sl.arc * 0.42);
      ctx.stroke();
    }

    // Expanding Ground Shockwave Rings
    for (const rg of this.rings) {
      const t = 1 - rg.life / rg.maxLife;
      const alpha = Math.max(0, 1 - t);
      ctx.strokeStyle = hexToRgbStr(rg.color, alpha * 0.85);
      ctx.lineWidth = Math.max(1, 2.8 * (1 - t));
      ctx.beginPath();
      ctx.arc(rg.x * ppu, rg.z * ppu, Math.max(1, rg.maxR * t * ppu), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Warm Emissive Ground Light Pools at Dusk / Night / Boss Storms
    if (mood.emisGlow > 0.22) {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < this.world.props.length; i++) {
        const pr = this.world.props[i];
        if (!pr.lightColor) continue;
        const ddx = pr.x - this.camX;
        const ddz = pr.z - this.camZ;
        if (ddx * ddx + ddz * ddz > 1300) continue;
        const radPx = pr.lightRadius * ppu * (0.94 + Math.sin(elapsed * 5 + pr.x) * 0.06);
        const grad = ctx.createRadialGradient(pr.x * ppu, pr.z * ppu, 1, pr.x * ppu, pr.z * ppu, radPx);
        grad.addColorStop(0, pr.lightColor);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = mood.emisGlow * 0.34;
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(pr.x * ppu, pr.z * ppu, radPx, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();

    // 4. Collect All 3D Sprite-Stacked Objects & Entities for Strict Ground-Point Y-Sorting!
    const list = this._renderList;
    list.length = 0;
    const viewPadX = W * 0.5 + 80;
    const viewPadY = H * 0.65 + 100;

    const pushScreen = (wx, wz) => {
      const dx = wx - this.camX;
      const dz = wz - this.camZ;
      const rx = dx * cosY - dz * sinY;
      const ry = dx * sinY + dz * cosY;
      const sx = ox + rx * ppu;
      const sy = oy + ry * ppu * sq;
      if (Math.abs(sx - ox) > viewPadX || Math.abs(sy - oy) > viewPadY) return null;
      return { sx, sy, sortY: ry };
    };

    // 4a. World Props (Pagoda, Paifangs, Junk Ships, Watchtowers, Houses, Trees, Lanterns, Cannons)
    const stormWind = 1.0 + mood.rain * 1.4;
    for (let i = 0; i < this.world.props.length; i++) {
      const pr = this.world.props[i];
      const pos = pushScreen(pr.x, pr.z);
      if (!pos) continue;
      const sway = pr.swayAmp > 0 ? Math.sin(elapsed * 2.4 + pr.swayPhase) * pr.swayAmp * stormWind : 0;
      const bob = pr.bobAmp > 0 ? Math.sin(elapsed * 2.1 + pr.swayPhase) * pr.bobAmp : 0;
      list.push({
        kind: 'stack',
        id: pr.id,
        sx: pos.sx,
        sy: pos.sy - bob,
        sortY: pos.sortY,
        angleDeg: pr.rotDeg + yawDeg,
        scale: pr.scale,
        flash: 0,
        swayAmp: sway,
        maxSlices: 0,
        alpha: 1,
      });
    }

    if (sim && mode === 'playing') {
      // 4b. XP Pearls, Ginseng Heal Tonics & Magnet Pickups (all in sim.gems!)
      for (const g of sim.gems || []) {
        const pos = pushScreen(g.x, g.z);
        if (!pos) continue;
        list.push({ kind: 'gem', g, sx: pos.sx, sy: pos.sy, sortY: pos.sortY - 0.1 });
      }

      // 4c. Sea Dash Ghost Trails
      for (const gh of this.dashGhosts) {
        const pos = pushScreen(gh.x, gh.z);
        if (!pos) continue;
        const cdx = gh.dirX * cosY - gh.dirZ * sinY;
        const cdz = gh.dirX * sinY + gh.dirZ * cosY;
        const ang = (Math.atan2(-cdx, cdz) * 180) / Math.PI;
        list.push({
          kind: 'stack',
          id: gh.id,
          sx: pos.sx,
          sy: pos.sy,
          sortY: pos.sortY - 0.05,
          angleDeg: ang,
          scale: 1.0,
          flash: 3,
          swayAmp: 0,
          maxSlices: 0,
          alpha: (gh.life / gh.maxLife) * 0.55,
        });
      }

      // 4d. Player Captain Sprite-Stack!
      const p = sim.player;
      const pPos = pushScreen(p.x, p.z);
      if (pPos) {
        const cdx = p.dirX * cosY - p.dirZ * sinY;
        const cdz = p.dirX * sinY + p.dirZ * cosY;
        const pAng = (Math.atan2(-cdx, cdz) * 180) / Math.PI;
        const walkBob = p.moving ? Math.abs(Math.sin(elapsed * 13.5)) * 2.0 : Math.sin(elapsed * 3.5) * 0.4;
        const walkLean = p.moving ? Math.sin(elapsed * 13.5) * 0.8 : 0;
        const pFlash = p.hurtFx > 0 ? 2 : (p.dashT > 0 ? 3 : 0);
        list.push({
          kind: 'stack',
          id: p.hero.id,
          sx: pPos.sx,
          sy: pPos.sy - walkBob,
          sortY: pPos.sortY,
          angleDeg: pAng,
          scale: 1.08,
          flash: pFlash,
          swayAmp: walkLean,
          maxSlices: 0,
          alpha: 1,
        });
      }

      // 4e. Enemies & 4 Colossal Bosses!
      for (const e of sim.enemies) {
        if (e.dead) continue;
        const pos = pushScreen(e.x, e.z);
        if (!pos) continue;
        const cdx = e.dirX * cosY - e.dirZ * sinY;
        const cdz = e.dirX * sinY + e.dirZ * cosY;
        const eAng = (Math.atan2(-cdx, cdz) * 180) / Math.PI;

        let bob = Math.abs(Math.sin(elapsed * 9.5 + e.seed)) * 1.2;
        if (e.def.hop) bob = Math.max(0, Math.sin(e.hopT)) * (e.miniBoss ? 7.5 : 5.5);
        else if (e.def.drift) bob = 2.6 + Math.sin(elapsed * 3.8 + e.seed) * 2.0;

        // Bottom-to-top Slice-Bloom Spawn Animation!
        const age = this._spawnAges.get(e.id) || 1.0;
        const vol = this.atlas.get(e.spriteKey);
        const bloomDur = (e.boss || e.miniBoss) ? 0.55 : 0.24;
        const maxSlices = (vol && age < bloomDur) ? Math.max(2, Math.ceil((age / bloomDur) * vol.n)) : 0;

        const eScale = e.boss ? (e.phase2 ? 1.18 : 1.08) : (e.miniBoss ? 1.08 : 1.0);
        const eFlash = e.flash > 0 ? ((e.boss || e.miniBoss) ? 4 : 1) : 0;
        list.push({
          kind: 'stack',
          id: e.spriteKey,
          sx: pos.sx,
          sy: pos.sy - bob,
          sortY: pos.sortY,
          angleDeg: eAng,
          scale: eScale,
          flash: eFlash,
          swayAmp: (e.windT > 0 || e.castT > 0) ? Math.sin(elapsed * 36) * 1.2 : 0,
          maxSlices,
          alpha: 1,
          bossBar: (e.boss || e.miniBoss) ? null : (e.hp < e.maxhp ? e.hp / e.maxhp : null),
        });
      }

      // 4f. Projectiles (Player & Hostile bullets + Orbiting Jade Charms in sim.bullets!)
      for (const b of sim.bullets || []) {
        const pos = pushScreen(b.x, b.z);
        if (!pos) continue;
        list.push({ kind: b.hostile ? 'ebullet' : 'bullet', b, eb: b, sx: pos.sx, sy: pos.sy - 5, sortY: pos.sortY });
      }
    }

    // 4g. Vertical Light/Fire Pillars & Storm Call Lightning Bolts
    for (const pl of this.pillars) {
      const pos = pushScreen(pl.x, pl.z);
      if (pos) list.push({ kind: 'pillar', pl, sx: pos.sx, sy: pos.sy, sortY: pos.sortY });
    }
    for (const bt of this.bolts) {
      const pos = pushScreen(bt.x, bt.z);
      if (pos) list.push({ kind: 'bolt', bt, sx: pos.sx, sy: pos.sy, sortY: pos.sortY + 0.2 });
    }

    // Strict back-to-front Y-sort by ground contact point!
    list.sort((a, b) => a.sortY - b.sortY);

    // 5. Blit Sorted Sprite Stacks & Entities (nearest-neighbor pixel-snapped!)
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (it.kind === 'stack') {
        const spr = this.atlas.getSprite(it.id, {
          angleDeg: it.angleDeg,
          squash: this.squash,
          spacing: this.spacing,
          mood,
          outline: this.outline,
          shadow: this.shadow,
          flash: it.flash,
          swayAmp: it.swayAmp,
          maxSlices: it.maxSlices,
          sunYawOffset: yawDeg,
        });
        if (!spr) continue;
        const sc = spr.scale * it.scale * (ppu / 12.2);
        const dw = Math.round(spr.w * sc);
        const dh = Math.round(spr.h * sc);
        const dx = Math.round(it.sx - spr.cx * sc);
        const dy = Math.round(it.sy - spr.baseY * sc);
        if (it.alpha < 1) ctx.globalAlpha = it.alpha;
        ctx.drawImage(spr.canvas, dx, dy, dw, dh);
        if (it.alpha < 1) ctx.globalAlpha = 1;

        // Crisp mini HP pip above damaged non-boss enemies
        if (it.bossBar !== null && it.bossBar !== undefined) {
          const bw = 12;
          const bx = Math.round(it.sx - bw * 0.5);
          const by = dy - 3;
          ctx.fillStyle = '#181420';
          ctx.fillRect(bx - 1, by - 1, bw + 2, 4);
          ctx.fillStyle = '#ff4454';
          ctx.fillRect(bx, by, Math.max(1, Math.round(bw * it.bossBar)), 2);
        }
      } else if (it.kind === 'gem') {
        const g = it.g;
        const bob = Math.sin(elapsed * 6 + g.id) * 1.5;
        const sx = Math.round(it.sx);
        const sy = Math.round(it.sy - 3 - bob);
        if (g.kind === 3 || g.kind === 4) {
          // Heal tonic (3) or Magnet (4)
          const col = g.kind === 3 ? '#4eff8a' : '#66c8ff';
          ctx.fillStyle = '#141824';
          ctx.fillRect(sx - 3, sy - 3, 7, 7);
          ctx.fillStyle = col;
          ctx.fillRect(sx - 2, sy - 2, 5, 5);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(sx - 1, sy - 1, 2, 2);
        } else {
          const col = g.kind === 2 ? '#ffd858' : (g.kind === 1 ? '#58ffc8' : '#64e8ff');
          ctx.fillStyle = '#141824';
          ctx.fillRect(sx - 2, sy - 2, 5, 5);
          ctx.fillStyle = col;
          ctx.fillRect(sx - 1, sy - 1, 3, 3);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(sx - 1, sy - 1, 1, 1);
        }
      } else if (it.kind === 'bullet') {
        const b = it.b;
        const sx = Math.round(it.sx), sy = Math.round(it.sy);
        const col = b.kind === 'cannon' ? '#ff9c38'
          : b.kind === 'fire' ? '#ff6424'
            : b.kind === 'jade' ? '#4effa6'
              : b.kind === 'serpent' ? '#3ce8ff' : '#98ffe8';
        const rad = b.kind === 'cannon' || b.kind === 'fire' ? 3.2 : (b.kind === 'jade' ? 3.0 : 2.3);
        ctx.fillStyle = '#181420';
        ctx.beginPath();
        ctx.arc(sx, sy, rad + 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx - 1, sy - 1, 2, 2);
      } else if (it.kind === 'ebullet') {
        const eb = it.eb;
        const sx = Math.round(it.sx), sy = Math.round(it.sy);
        const col = eb.color ? hexToRgbStr(eb.color, 1) : '#ff4c58';
        ctx.fillStyle = '#1e0c18';
        ctx.beginPath();
        ctx.arc(sx, sy, 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(sx, sy, 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff0c8';
        ctx.fillRect(sx - 1, sy - 1, 1, 1);
      } else if (it.kind === 'pillar') {
        const pl = it.pl;
        const a = pl.life / pl.maxLife;
        const pw = Math.max(2, Math.round(pl.w * ppu * (0.6 + a * 0.5)));
        const ph = Math.round(pl.h * ppu);
        ctx.fillStyle = hexToRgbStr(pl.color, a * 0.58);
        ctx.fillRect(Math.round(it.sx - pw * 0.5), Math.round(it.sy - ph), pw, ph);
        ctx.fillStyle = hexToRgbStr(pl.core, a * 0.9);
        ctx.fillRect(Math.round(it.sx - pw * 0.2), Math.round(it.sy - ph), Math.max(1, Math.round(pw * 0.4)), ph);
      } else if (it.kind === 'bolt') {
        const bt = it.bt;
        const a = bt.life / bt.maxLife;
        ctx.strokeStyle = `rgba(116, 240, 255, ${a})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let s = 0; s < bt.segs.length; s++) {
          const px = it.sx + bt.segs[s].dx * ppu;
          const py = it.sy - bt.segs[s].h * ppu;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.strokeStyle = `rgba(255, 255, 255, ${a})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // 6. Crisp Pixel Combat Particles (sparks, fire, bursts)
    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      const dx = pt.x - this.camX;
      const dz = pt.z - this.camZ;
      const rx = dx * cosY - dz * sinY;
      const ry = dx * sinY + dz * cosY;
      const sx = Math.round(ox + rx * ppu);
      const sy = Math.round(oy + ry * ppu * sq - pt.y * ppu * this.spacing);
      if (sx < -4 || sx > W + 4 || sy < -4 || sy > H + 4) continue;
      ctx.fillStyle = hexToRgbStr(pt.col, Math.min(1, (pt.life / pt.maxLife) * 1.4));
      ctx.fillRect(sx, sy, pt.size, pt.size);
    }

    // 7. Dynamic Weather (Typhoon Rain Streaks & Glowing Embers)
    this._drawWeather(ctx, W, H, mood, elapsed);

    // 8. Atmospheric Mood Wash, Sky Lightning Flash & Low-HP Vignette
    if (mood.tint) {
      ctx.fillStyle = mood.tint;
      ctx.fillRect(0, 0, W, H);
    }
    if (this.stormFlash > 0.01) {
      ctx.fillStyle = `rgba(218, 224, 255, ${Math.min(0.45, this.stormFlash * 0.55)})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (this.hurtPulse > 0.02) {
      const gr = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.25, W * 0.5, H * 0.5, W * 0.65);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(1, `rgba(215, 24, 38, ${Math.min(0.65, this.hurtPulse * 0.55)})`);
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, W, H);
    }

    // 9. Nearest-neighbor blit from low-res art-pixel framebuffer to full viewport!
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(this.fb, 0, 0, this.width, this.height);
  }

  _drawOceanWaves(ctx, W, H, mood, elapsed, cosY, sinY) {
    // Parallax pixel wave crests drifting softly across the South China Sea
    const step = 28;
    const scrollX = (elapsed * 6.5 - (this.camX * cosY - this.camZ * sinY) * this.ppu) % step;
    const scrollY = (elapsed * 3.2 - (this.camX * sinY + this.camZ * cosY) * this.ppu * this.squash) % (step * 0.8);
    ctx.fillStyle = mood.waterMid;
    for (let y = -step; y < H + step; y += Math.round(step * 0.8)) {
      const rowShift = ((Math.round(y / (step * 0.8)) & 1) ? step * 0.5 : 0);
      for (let x = -step; x < W + step; x += step) {
        const wx = Math.round(x + scrollX + rowShift);
        const wy = Math.round(y + scrollY);
        ctx.fillRect(wx, wy, 10, 2);
      }
    }
    ctx.fillStyle = mood.waterFoam;
    ctx.globalAlpha = 0.22;
    for (let y = -step; y < H + step; y += Math.round(step * 1.6)) {
      for (let x = -step; x < W + step; x += step * 2) {
        const wx = Math.round(x + scrollX * 1.4 + Math.sin(elapsed + y) * 3);
        const wy = Math.round(y + scrollY * 1.2);
        ctx.fillRect(wx, wy, 5, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  _drawHyperBeamGround(ctx, z, ppu, elapsed) {
    // Black Fang's Volumetric Pixel-Stepped Sweeping Hyper-Beam!
    const x0 = z.x * ppu;
    const z0 = z.z * ppu;
    const len = (z.r || 30) * ppu;
    const x1 = x0 + Math.cos(z.ang) * len;
    const z1 = z0 + Math.sin(z.ang) * len;
    const hw = (z.halfW || 1.7) * ppu;

    ctx.save();
    if (z.warning) {
      // Warning telegraph laser sight + pulsing outer bounds
      const prog = z.maxLife > 0 ? 1 - Math.max(0, z.life / z.maxLife) : 0.6;
      ctx.strokeStyle = `rgba(220, 96, 255, ${0.35 + prog * 0.5})`;
      ctx.lineWidth = hw * 2 * (0.25 + prog * 0.75);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, z0);
      ctx.lineTo(x1, z1);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 224, 255, 0.95)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x0, z0);
      ctx.lineTo(x1, z1);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      // ACTIVE VOLUMETRIC HYPER-BEAM: multi-layer glowing violet aura + jagged plasma arcs + white-hot core!
      const pulse = 1.0 + Math.sin(elapsed * 42) * 0.14;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(138, 42, 232, 0.45)';
      ctx.lineWidth = hw * 2.5 * pulse;
      ctx.beginPath(); ctx.moveTo(x0, z0); ctx.lineTo(x1, z1); ctx.stroke();

      ctx.strokeStyle = 'rgba(214, 92, 255, 0.85)';
      ctx.lineWidth = hw * 1.45 * pulse;
      ctx.beginPath(); ctx.moveTo(x0, z0); ctx.lineTo(x1, z1); ctx.stroke();

      ctx.strokeStyle = '#fff4ff';
      ctx.lineWidth = hw * 0.55;
      ctx.beginPath(); ctx.moveTo(x0, z0); ctx.lineTo(x1, z1); ctx.stroke();

      // Crackling plasma lightning ribbon weaving along the beam!
      const nx = -Math.sin(z.ang);
      const nz = Math.cos(z.ang);
      ctx.strokeStyle = '#9ef6ff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i <= 14; i++) {
        const u = i / 14;
        const jig = (Math.sin(elapsed * 55 + i * 2.7) * 0.65 + (Math.random() - 0.5) * 0.6) * hw;
        const px = x0 + (x1 - x0) * u + nx * jig;
        const pz = z0 + (z1 - z0) * u + nz * jig;
        if (i === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      }
      ctx.stroke();

      // Muzzle flare orb at Black Fang's blade
      ctx.fillStyle = 'rgba(255, 198, 255, 0.92)';
      ctx.beginPath();
      ctx.arc(x0, z0, hw * 1.15 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawWeather(ctx, W, H, mood, elapsed) {
    if (mood.rain > 0.05) {
      const count = Math.round(this._weatherSeeds.length * mood.rain);
      ctx.strokeStyle = mood.key === 4 ? 'rgba(132, 255, 232, 0.42)' : 'rgba(198, 224, 255, 0.36)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const s = this._weatherSeeds[i];
        const rx = (((s.x - elapsed * 0.28 * s.spd) % 1) + 1) % 1 * W;
        const ry = (((s.y + elapsed * 1.15 * s.spd) % 1) + 1) % 1 * H;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 2, ry + s.len);
      }
      ctx.stroke();
    }
    if (mood.embers > 0.05) {
      const count = Math.round(28 * mood.embers);
      ctx.fillStyle = mood.key === 3 ? '#d876ff' : '#ffaa44';
      for (let i = 0; i < count; i++) {
        const s = this._weatherSeeds[i];
        const ex = Math.round((((s.x + Math.sin(elapsed + s.phase) * 0.04 + elapsed * 0.06) % 1) + 1) % 1 * W);
        const ey = Math.round((((s.y - elapsed * 0.14 * s.spd) % 1) + 1) % 1 * H);
        ctx.fillRect(ex, ey, 1, 1);
      }
    }
  }
}
