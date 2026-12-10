import { HEROES, WEAPONS, WEAPON_IDS, PASSIVES, PASSIVE_IDS, ENEMIES, WAVES, ANNOUNCE, BAL, xpNext } from './data.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const dist2 = (ax, az, bx, bz) => {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
};

/**
 * Pure simulation core for Rise of the Red Dragon 2 (XZ ground plane).
 * Emits structured events (`sfx`, `banner`, `slash`, `ring`, `lightning`, `burst`,
 * `dmgText`, `levelup`, `shake`, `stormFlash`, `bossPhase2`, `over`) for the HD-2D renderer & UI.
 */
export class GameSim {
  constructor(heroIdx = 0, worldColliderFn = null) {
    this.worldResolve = worldColliderFn || ((x, z) => ({ x, z }));
    this.nextId = 1;
    this.events = [];
    this.reset(heroIdx);
  }

  reset(heroIdx = 0) {
    this.nextId = 1;
    this.events = [];
    const ch = HEROES[heroIdx] || HEROES[0];

    this.time = 0;
    this.kills = 0;
    this.over = false;
    this.won = false;
    this.paused = false;

    this.player = {
      heroIdx,
      hero: ch,
      x: 0,
      z: 6,
      vx: 0,
      vz: 0,
      hp: ch.hp,
      maxhp: ch.hp,
      aim: -Math.PI / 2, // facing North toward the Paifang initially
      moving: false,
      dirX: 0,
      dirZ: 1,
      xp: 0,
      level: 1,
      xpNext: xpNext(1),
      pearls: 0,
      weapons: [{ id: ch.weapon, lvl: 1, t: 0.25 }],
      passives: [],
      choosing: false,
      opts: null,
      pendingLvls: 0,
      touchT: 0,
      hurtFx: 0,
      wallT: 0,
      dashT: 0,
      dashCd: 0,
      dashDirX: 0,
      dashDirZ: 1,
      orbs: null,
      st: null,
    };
    this.recalcPlayer();

    this.enemies = [];
    this.bullets = [];
    this.gems = [];
    this.zones = [];

    this.spawnAcc = 0;
    this.eliteAt = 120;
    this.guoSpawned = false;
    this.leviathanSpawned = false;
    this.ironcladSpawned = false;
    this.miniBossSpawned = false;
    this.miniBoss = null;
    this.bossSpawned = false;
    this.boss = null;
    this.bossArena = null; // { x, z, r }
    this.annIdx = 0;
    this.bossDefeatedCount = 0;
  }

  recalcPlayer() {
    const p = this.player;
    const ch = p.hero;
    const st = {
      dmgMul: ch.bonus.dmgMul || 1,
      areaMul: ch.bonus.areaMul || 1,
      cdMul: ch.bonus.cdMul || 1,
      speedMul: ch.bonus.speedMul || 1,
      dashCdMul: 1,
      xpMul: 1,
      armor: ch.bonus.armor || 0,
      regen: 0,
      pickupMul: 1,
      maxhpAdd: 0,
      crit: 0.10 + (ch.bonus.critAdd || 0),
      pierceAdd: ch.bonus.pierceAdd || 0,
    };
    for (const ps of p.passives) {
      PASSIVES[ps.id].apply(st, ps.lvl);
    }
    const oldMax = p.maxhp;
    p.maxhp = ch.hp + st.maxhpAdd;
    if (p.maxhp > oldMax) p.hp += p.maxhp - oldMax;
    p.speed = ch.speed * st.speedMul;
    p.st = st;
  }

  triggerDash(moveX, moveZ) {
    const p = this.player;
    if (this.over || p.choosing || p.dashCd > 0 || p.dashT > 0) return false;
    const len = Math.hypot(moveX, moveZ);
    if (len > 0.1) {
      p.dashDirX = moveX / len;
      p.dashDirZ = moveZ / len;
    } else {
      p.dashDirX = Math.cos(p.aim);
      p.dashDirZ = Math.sin(p.aim);
    }
    p.dashT = 0.21;
    p.dashCd = 2.5 * p.st.dashCdMul;
    p.touchT = Math.max(p.touchT, 0.30); // generous i-frames through projectiles & beams!
    this.events.push({ type: 'sfx', name: 'wind_blade', vol: 0.72, rate: 1.25 });
    this.events.push({ type: 'dashCyclone', x: p.x, z: p.z, color: 0x6ef6ff });
    this.events.push({ type: 'burst', x: p.x, y: 0.9, z: p.z, color: 0x6ef6ff, count: 10, speed: 6 });
    return true;
  }

  /** Quick-challenge jump directly to any of the 4 Epic Boss Trials with balanced gear */
  jumpToBoss(kind = 'blackfang') {
    const p = this.player;
    const cfg = {
      guo:       { lvl: 11, w0: 5, wExtra: 4, pLvl: 2, extras: ['jade', 'storm'],            t: BAL.guoAt - 0.4 },
      leviathan: { lvl: 17, w0: 7, wExtra: 5, pLvl: 3, extras: ['jade', 'storm', 'serpent'], t: BAL.leviathanAt - 0.4 },
      ironclad:  { lvl: 23, w0: 8, wExtra: 6, pLvl: 4, extras: ['jade', 'storm', 'fire'],    t: BAL.ironcladAt - 0.4 },
      blackfang: { lvl: 30, w0: 9, wExtra: 7, pLvl: 5, extras: ['jade', 'storm', 'serpent'], t: BAL.bossAt - 0.4 },
    }[kind] || { lvl: 30, w0: 9, wExtra: 7, pLvl: 5, extras: ['jade', 'storm', 'serpent'], t: BAL.bossAt - 0.4 };

    p.level = Math.max(p.level, cfg.lvl);
    p.weapons[0].lvl = Math.max(p.weapons[0].lvl, cfg.w0);
    for (const id of cfg.extras) {
      if (p.weapons.length >= BAL.maxWeapons) break;
      const ex = p.weapons.find((w) => w.id === id);
      if (ex) ex.lvl = Math.max(ex.lvl, cfg.wExtra);
      else p.weapons.push({ id, lvl: cfg.wExtra, t: 0 });
    }
    for (const pid of ['powder', 'tonic', 'legs', 'scale']) {
      if (p.passives.length >= BAL.maxPassives) break;
      const ex = p.passives.find((q) => q.id === pid);
      if (ex) ex.lvl = Math.max(ex.lvl, cfg.pLvl);
      else p.passives.push({ id: pid, lvl: cfg.pLvl });
    }
    this.recalcPlayer();
    p.hp = p.maxhp;

    // Clear any currently active boss/hazards cleanly so back-to-back boss tests feel crisp!
    this.enemies = this.enemies.filter((e) => !e.boss && !e.miniBoss);
    this.bullets = [];
    this.zones = [];
    this.miniBoss = null;
    this.boss = null;
    this.bossArena = null;

    this.time = cfg.t;
    this.guoSpawned = kind !== 'guo' && cfg.t >= BAL.guoAt - 1;
    this.leviathanSpawned = kind !== 'leviathan' && cfg.t >= BAL.leviathanAt - 1;
    this.ironcladSpawned = kind !== 'ironclad' && cfg.t >= BAL.ironcladAt - 1;
    this.miniBossSpawned = this.guoSpawned;
    this.bossSpawned = false;
    this.annIdx = 0;
    while (this.annIdx < ANNOUNCE.length && ANNOUNCE[this.annIdx].t < this.time) this.annIdx++;
  }

  chooseUpgrade(idx) {
    const p = this.player;
    if (!p.choosing || !p.opts) return;
    const o = p.opts[idx] || p.opts[0];
    if (o.kind === 'w') {
      const w = p.weapons.find((x) => x.id === o.id);
      if (w) w.lvl++;
      else p.weapons.push({ id: o.id, lvl: 1, t: 0 });
    } else if (o.kind === 'p') {
      const ps = p.passives.find((x) => x.id === o.id);
      if (ps) ps.lvl++;
      else p.passives.push({ id: o.id, lvl: 1 });
      this.recalcPlayer();
    } else {
      p.hp = Math.min(p.maxhp, p.hp + Math.round(p.maxhp * 0.38));
    }
    p.choosing = false;
    p.opts = null;
    this.events.push({ type: 'sfx', name: 'ui_click', vol: 0.85 });
    if (p.pendingLvls > 0) this._offerLevel();
  }

  _offerLevel() {
    const p = this.player;
    p.pendingLvls--;
    p.choosing = true;
    const pool = [];
    for (const w of p.weapons) {
      if (w.lvl < BAL.weaponMax) pool.push({ kind: 'w', id: w.id, lvl: w.lvl + 1 });
    }
    if (p.weapons.length < BAL.maxWeapons) {
      for (const id of WEAPON_IDS) {
        if (!p.weapons.find((w) => w.id === id)) pool.push({ kind: 'w', id, lvl: 1 });
      }
    }
    for (const ps of p.passives) {
      if (ps.lvl < BAL.passiveMax) pool.push({ kind: 'p', id: ps.id, lvl: ps.lvl + 1 });
    }
    if (p.passives.length < BAL.maxPassives) {
      for (const id of PASSIVE_IDS) {
        if (!p.passives.find((ps) => ps.id === id)) pool.push({ kind: 'p', id, lvl: 1 });
      }
    }
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const picks = pool.slice(0, 3);
    while (picks.length < 3) picks.push({ kind: 'heal' });
    p.opts = picks.map((o) => {
      if (o.kind === 'w') {
        const w = WEAPONS[o.id];
        return { ...o, ch: w.ch, name: w.name, desc: o.lvl === 1 ? w.desc : w.up, tag: o.lvl === 1 ? 'New Art' : (o.lvl === BAL.weaponMax ? 'Mastery ★' : `Rank ${o.lvl}`) };
      }
      if (o.kind === 'p') {
        const ps = PASSIVES[o.id];
        return { ...o, ch: ps.ch, name: ps.name, desc: ps.desc, tag: o.lvl === 1 ? 'New Boon' : `Rank ${o.lvl}` };
      }
      return { kind: 'heal', ch: '食', name: 'Harbor Feast', desc: 'Restore 38% health and steady your breath.', tag: 'Respite' };
    });
    this.events.push({ type: 'levelup', opts: p.opts, level: p.level });
  }

  /** Step simulation forward by dt seconds given world-space XZ movement input */
  step(dt, moveX = 0, moveZ = 0) {
    if (this.over || this.paused || this.player.choosing) return this.drainEvents();

    this.time += dt;

    // Timed narrative banners
    while (this.annIdx < ANNOUNCE.length && this.time >= ANNOUNCE[this.annIdx].t) {
      const a = ANNOUNCE[this.annIdx++];
      this.events.push({ type: 'banner', txt: a.txt, boss: a.boss });
    }

    this._updateSpawns(dt);
    this._updatePlayer(dt, moveX, moveZ);
    this._updateBullets(dt);
    this._updateZones(dt);
    this._updateEnemies(dt);

    return this.drainEvents();
  }

  drainEvents() {
    const out = this.events;
    this.events = [];
    return out;
  }

  _spawnEnemy(ti, hpMul = 1, customPos = null) {
    const def = ENEMIES[ti];
    let x, z;
    if (customPos) {
      x = customPos.x;
      z = customPos.z;
    } else {
      const a = Math.random() * Math.PI * 2;
      const dist = rnd(16, 22);
      const pos = this.worldResolve(this.player.x + Math.cos(a) * dist, this.player.z + Math.sin(a) * dist, def.r);
      x = pos.x;
      z = pos.z;
    }
    const maxhp = Math.round(def.hp * hpMul);
    const e = {
      id: this.nextId++,
      ti,
      def,
      spriteKey: def.sprite,
      x,
      z,
      hp: maxhp,
      maxhp,
      kx: 0,
      kz: 0,
      flash: 0,
      dead: false,
      seed: Math.random() * 100,
      hopT: Math.random() * 6,
      atkT: def.ranged ? rnd(0.8, 2.0) : (def.charges ? rnd(1.5, 3.0) : 2.2),
      windT: 0,
      dashT: 0,
      dashA: 0,
      boss: !!def.boss,
      miniBoss: !!def.miniBoss,
      phase2: false,
      castT: 0,
      castKind: null,
      strikeT: 0,
      chan: null,
      chanT: 0,
      chanA: 0,
      chanFire: 0,
      addT: 7.0,
      bornT: this.time,
      lastPow: null,
      dirX: 0,
      dirZ: 1,
    };
    this.enemies.push(e);
    return e;
  }

  _updateSpawns(dt) {
    const t = this.time;

    // Final Boss — Black Fang Typhoon Abyss Finale at 50:00
    if (!this.bossSpawned && t >= BAL.bossAt) {
      this.bossSpawned = true;
      const ax = 0;
      const az = 0;
      this.bossArena = { x: ax, z: az, r: BAL.arenaR };
      const pd = Math.hypot(this.player.x, this.player.z);
      if (pd > BAL.arenaR - 3.0) {
        this.player.x = (this.player.x / pd) * (BAL.arenaR - 4.0);
        this.player.z = (this.player.z / pd) * (BAL.arenaR - 4.0);
      }

      for (const e of this.enemies) {
        if (!e.boss) {
          e.dead = true;
          this.events.push({ type: 'burst', x: e.x, y: 1.0, z: e.z, color: 0x9c55ff, count: 5, speed: 4 });
        }
      }
      this.bullets = this.bullets.filter((b) => !b.hostile);

      const ba = Math.atan2(this.player.z - az, this.player.x - ax) + Math.PI;
      const bx = ax + Math.cos(ba) * BAL.bossSpawnDist;
      const bz = az + Math.sin(ba) * BAL.bossSpawnDist;
      this.boss = this._spawnEnemy(11, 1.0, { x: bx, z: bz });
      this.boss.atkT = 1.6;
      this.boss.addT = 9.0;
      this.boss.powCount = 0;
      this.events.push({ type: 'sfx', name: 'boss_roar', vol: 1.0 });
      this.events.push({ type: 'shake', intensity: 1.0, duration: 0.75 });
      this.events.push({ type: 'stormFlash', amount: 1.0 });
      this.events.push({ type: 'sigil', x: bx, z: bz, size: 15.0, color: 0xc855ff, dur: 1.6 });
      this.events.push({ type: 'seismicSlam', x: bx, z: bz, r: 9.0, color: 0xb255ff });
      return;
    }
    if (this.bossArena) return;

    // 3 Epic Mid-Bosses across the 50-minute run (12:00 Guo, 24:00 Reef Leviathan, 37:00 General Yin)
    const spawnMidBoss = (enemyIdx, ringCol, sigilSize = 11.0) => {
      const a = Math.random() * Math.PI * 2;
      const pos = this.worldResolve(this.player.x + Math.cos(a) * 15, this.player.z + Math.sin(a) * 15, 1.8);
      this.miniBoss = this._spawnEnemy(enemyIdx, 1.0, pos);
      this.miniBoss.atkT = 1.8;
      this.miniBoss.powCount = 0;
      this.events.push({ type: 'sfx', name: 'boss_roar', vol: 1.0 });
      this.events.push({ type: 'shake', intensity: 0.85, duration: 0.55 });
      this.events.push({ type: 'stormFlash', amount: 0.65 });
      this.events.push({ type: 'sigil', x: pos.x, z: pos.z, size: sigilSize, color: ringCol, dur: 1.4 });
      this.events.push({ type: 'seismicSlam', x: pos.x, z: pos.z, r: 7.5, color: ringCol });
    };

    if (!this.guoSpawned && t >= BAL.guoAt) {
      this.guoSpawned = true;
      this.miniBossSpawned = true;
      spawnMidBoss(8, 0xffb838, 10.5);
    } else if (!this.leviathanSpawned && t >= BAL.leviathanAt) {
      this.leviathanSpawned = true;
      spawnMidBoss(9, 0x26ffd8, 12.5);
    } else if (!this.ironcladSpawned && t >= BAL.ironcladAt) {
      this.ironcladSpawned = true;
      spawnMidBoss(10, 0xff2848, 12.0);
    }

    // Sea Serpent Elites
    if (t >= this.eliteAt) {
      this.eliteAt += BAL.eliteEvery;
      this._spawnEnemy(7, 1 + t / 420);
      this.events.push({ type: 'banner', txt: 'A Sea Serpent coils out of the reef!', boss: false });
      this.events.push({ type: 'sfx', name: 'serpent_cast', vol: 0.85 });
    }

    // Regular Escalating Waves across 15 minutes (pool shifts every 90 seconds)
    const rate = Math.min(8.5, BAL.spawnBase + t * BAL.spawnGrowth);
    this.spawnAcc += rate * dt;
    const hpMul = 1 + (t / 60) * BAL.hpGrowth;
    const pool = WAVES[Math.min(WAVES.length - 1, Math.floor(t / 90))];
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.enemies.length >= BAL.maxEnemies) break;
      const ti = pool[Math.floor(Math.random() * pool.length)];
      this._spawnEnemy(ti, hpMul);
    }
  }

  _updatePlayer(dt, moveX, moveZ) {
    const p = this.player;
    if (p.touchT > 0) p.touchT = Math.max(0, p.touchT - dt);
    if (p.hurtFx > 0) p.hurtFx = Math.max(0, p.hurtFx - dt);
    if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - dt);
    if (p.wallT > 0) p.wallT = Math.max(0, p.wallT - dt);

    let vx = 0, vz = 0;
    if (p.dashT > 0) {
      p.dashT = Math.max(0, p.dashT - dt);
      const dashSpd = p.speed * 2.85;
      vx = p.dashDirX * dashSpd;
      vz = p.dashDirZ * dashSpd;
      p.moving = true;
      p.dirX = p.dashDirX;
      p.dirZ = p.dashDirZ;
      p.aim = Math.atan2(p.dashDirZ, p.dashDirX);
    } else {
      const len = Math.hypot(moveX, moveZ);
      p.moving = len > 0.04;
      if (p.moving) {
        const nx = moveX / Math.max(1, len);
        const nz = moveZ / Math.max(1, len);
        vx = nx * p.speed;
        vz = nz * p.speed;
        p.dirX = nx;
        p.dirZ = nz;
        p.aim = Math.atan2(nz, nx);
      }
    }
    p.vx = vx;
    p.vz = vz;

    const resolved = this.worldResolve(p.x + vx * dt, p.z + vz * dt, 0.55);
    p.x = resolved.x;
    p.z = resolved.z;

    // Boss Storm Wall containment
    if (this.bossArena) {
      const dx = p.x - this.bossArena.x;
      const dz = p.z - this.bossArena.z;
      const d = Math.hypot(dx, dz);
      if (d > this.bossArena.r - 0.6) {
        p.x = this.bossArena.x + (dx / d) * (this.bossArena.r - 0.6);
        p.z = this.bossArena.z + (dz / d) * (this.bossArena.r - 0.6);
        if (p.wallT <= 0) {
          this._hurtPlayer(BAL.arenaDot * 0.5);
          p.wallT = 0.55;
        }
      }
    }

    // Regen
    if (p.st.regen > 0) p.hp = Math.min(p.maxhp, p.hp + p.st.regen * dt);

    // Fire Weapons
    for (const w of p.weapons) {
      if (w.id !== 'jade') this._fireWeapon(w, dt);
    }
    this._updateOrbits(dt);

    // Pickups & Pearl Magnet
    const pullR = 3.2 * p.st.pickupMul;
    for (let i = this.gems.length - 1; i >= 0; i--) {
      const g = this.gems[i];
      const d2 = dist2(g.x, g.z, p.x, p.z);
      if (g.pull || d2 < pullR * pullR) {
        const d = Math.sqrt(d2) || 0.01;
        const sp = g.pull ? 26 : 16;
        g.x += ((p.x - g.x) / d) * sp * dt;
        g.z += ((p.z - g.z) / d) * sp * dt;
      }
      if (d2 < 0.95 * 0.95) {
        this.gems.splice(i, 1);
        if (g.kind === 3) {
          p.hp = Math.min(p.maxhp, p.hp + Math.round(p.maxhp * 0.28));
          this.events.push({ type: 'sfx', name: 'heal_chime', vol: 0.85 });
          this.events.push({ type: 'dashCyclone', x: p.x, z: p.z, color: 0x58ffa8 });
          this.events.push({ type: 'burst', x: p.x, y: 1.0, z: p.z, color: 0xff6e96, count: 12, speed: 5 });
        } else if (g.kind === 4) {
          for (const gg of this.gems) if (gg.kind <= 2) gg.pull = true;
          this.events.push({ type: 'sfx', name: 'heal_chime', vol: 0.95, rate: 1.15 });
          this.events.push({ type: 'ring', x: p.x, z: p.z, maxR: 7.5, color: 0x72c8ff, duration: 0.5 });
        } else {
          p.pearls++;
          this._gainXp(g.v);
          this.events.push({ type: 'sfx', name: 'pearl_pickup', vol: 0.45, throttleMs: 65 });
        }
      }
    }
  }

  _gainXp(val) {
    const p = this.player;
    p.xp += val * p.st.xpMul;
    while (p.xp >= p.xpNext) {
      p.xp -= p.xpNext;
      p.level++;
      p.xpNext = xpNext(p.level);
      p.pendingLvls++;
      this.events.push({ type: 'sfx', name: 'level_gong', vol: 0.95, throttleMs: 200 });
      this.events.push({ type: 'levelPillar', x: p.x, z: p.z });
    }
    if (p.pendingLvls > 0 && !p.choosing) this._offerLevel();
  }

  _rollCrit(baseDmg) {
    const isCrit = Math.random() < this.player.st.crit;
    return { dmg: isCrit ? baseDmg * 1.75 : baseDmg, crit: isCrit };
  }

  _hurtEnemy(e, rawDmg, kb, kx, kz) {
    if (e.dead) return;
    const { dmg, crit } = this._rollCrit(rawDmg);
    e.hp -= dmg;
    e.flash = 0.12;
    if (kb && !e.boss) {
      const resist = e.miniBoss ? 0.15 : (e.def.elite ? 0.35 : 1.0);
      e.kx += kx * kb * resist;
      e.kz += kz * kb * resist;
    }
    this.events.push({
      type: 'hitEffect',
      x: e.x,
      y: e.def.h * 0.52,
      z: e.z,
      crit,
      kx,
      kz,
    });
    this.events.push({
      type: 'dmgText',
      x: e.x,
      y: e.def.h * 0.85,
      z: e.z,
      val: Math.round(dmg),
      crit,
    });
    this.events.push({
      type: 'sfx',
      name: crit ? 'hit_crit' : 'hit_flesh',
      vol: crit ? 0.65 : 0.34,
      throttleMs: crit ? 70 : 55,
    });
    if (crit) {
      this.events.push({ type: 'shake', intensity: e.boss ? 0.20 : 0.11, duration: 0.09 });
    }
    if (e.hp <= 0) this._killEnemy(e);
  }

  _killEnemy(e) {
    e.dead = true;
    this.kills++;
    this.events.push({ type: 'sfx', name: 'enemy_die', vol: 0.38, throttleMs: 85 });
    this.events.push({
      type: 'deathEffect',
      x: e.x,
      z: e.z,
      boss: !!e.boss,
      miniBoss: !!e.miniBoss,
      elite: !!e.def.elite,
    });

    if (e.boss) {
      this.bossDefeatedCount++;
      this.bossArena = null;
      this.events.push({ type: 'sfx', name: 'victory_gong', vol: 1.0 });
      this.events.push({ type: 'shake', intensity: 1.2, duration: 0.8 });
      this.events.push({ type: 'ring', x: e.x, z: e.z, maxR: 12, color: 0xffd252, duration: 0.8 });
      this._endGame(true);
      return;
    }

    if (e.miniBoss) {
      this.miniBoss = null;
      this.bossDefeatedCount++;
      this.events.push({ type: 'sfx', name: 'level_gong', vol: 1.0 });
      this.events.push({ type: 'shake', intensity: 0.9, duration: 0.55 });
      this.events.push({ type: 'sigil', x: e.x, z: e.z, size: 12.0, color: e.def.ringHex || 0xffd252, dur: 1.2 });
      this.events.push({ type: 'banner', txt: `${e.def.name} has fallen — seize the Imperial Spoils!`, boss: false });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        this.gems.push({ id: this.nextId++, x: e.x + Math.cos(a) * 1.8, z: e.z + Math.sin(a) * 1.8, v: 10, kind: 2, pull: false });
      }
      this.gems.push({ id: this.nextId++, x: e.x, z: e.z, v: 0, kind: 3, pull: false });
      this.gems.push({ id: this.nextId++, x: e.x + 1.2, z: e.z - 0.8, v: 0, kind: 4, pull: false });
      return;
    }

    const v = e.def.xp;
    if (v > 0) {
      const kind = v >= 10 ? 2 : (v >= 3 ? 1 : 0);
      this.gems.push({ id: this.nextId++, x: e.x + rnd(-0.3, 0.3), z: e.z + rnd(-0.3, 0.3), v, kind, pull: false });
    }
    if (e.def.elite) {
      this.gems.push({ id: this.nextId++, x: e.x + 0.8, z: e.z, v: 0, kind: 3, pull: false });
      if (Math.random() < 0.65) this.gems.push({ id: this.nextId++, x: e.x - 0.8, z: e.z, v: 0, kind: 4, pull: false });
    } else {
      const roll = Math.random();
      if (roll < 0.012) this.gems.push({ id: this.nextId++, x: e.x, z: e.z, v: 0, kind: 3, pull: false });
      else if (roll < 0.017) this.gems.push({ id: this.nextId++, x: e.x, z: e.z, v: 0, kind: 4, pull: false });
    }

    if (this.gems.length > 260) {
      let vsum = 0;
      for (let i = 0; i < 40; i++) vsum += this.gems[i].v;
      const last = this.gems[39];
      this.gems.splice(0, 40);
      if (vsum > 0) this.gems.unshift({ id: this.nextId++, x: last.x, z: last.z, v: vsum, kind: 2, pull: false });
    }
  }

  _hurtPlayer(dmg) {
    const p = this.player;
    if (this.over) return;
    const real = Math.max(1, dmg - p.st.armor);
    p.hp -= real;
    p.hurtFx = 0.28;
    this.events.push({ type: 'sfx', name: 'player_hurt', vol: 0.85, throttleMs: 120 });
    this.events.push({ type: 'shake', intensity: 0.52, duration: 0.24 });
    this.events.push({ type: 'burst', x: p.x, y: 1.0, z: p.z, color: 0xff2838, count: 10, speed: 6 });
    if (p.hp <= 0) {
      p.hp = 0;
      this._endGame(false);
    }
  }

  _endGame(won) {
    if (this.over) return;
    this.over = true;
    this.won = won;
    this.events.push({
      type: 'over',
      won,
      stats: {
        time: this.time,
        kills: this.kills,
        level: this.player.level,
        pearls: this.player.pearls,
        hero: this.player.hero.name,
      },
    });
  }

  _fireWeapon(w, dt) {
    const p = this.player;
    const def = WEAPONS[w.id];
    const st = def.stats(w.lvl);
    w.t -= dt;
    if (w.t > 0) return;

    const cd = (st.cd || 0.6) * p.st.cdMul;
    const dmg = st.dmg * p.st.dmgMul;
    const area = p.st.areaMul;
    w.t = cd;

    switch (def.kind) {
      case 'arc':
      case 'sweep': {
        const a = p.aim;
        const R = st.range * area;
        const half = (st.arc * area) / 2;
        for (const e of this.enemies) {
          if (e.dead) continue;
          const d = Math.hypot(e.x - p.x, e.z - p.z);
          if (d > R + e.def.r) continue;
          let da = Math.atan2(e.z - p.z, e.x - p.x) - a;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          if (Math.abs(da) <= half || d < e.def.r + 0.7) {
            const nx = (e.x - p.x) / (d || 1);
            const nz = (e.z - p.z) / (d || 1);
            this._hurtEnemy(e, dmg, st.kb, nx, nz);
          }
        }
        this.events.push({
          type: 'slash',
          x: p.x,
          z: p.z,
          ang: a,
          r: R,
          arc: st.arc * area,
          color: def.color,
          dur: def.kind === 'sweep' ? 0.26 : 0.22,
          isWave: def.kind === 'arc',
        });
        this.events.push({ type: 'sfx', name: def.sfx, vol: 0.62, throttleMs: 110 });
        break;
      }
      case 'shot': {
        const a = p.aim;
        this.bullets.push({
          id: this.nextId++,
          kind: 'cannon',
          x: p.x + Math.cos(a) * 0.7,
          z: p.z + Math.sin(a) * 0.7,
          vx: Math.cos(a) * st.speed,
          vz: Math.sin(a) * st.speed,
          ang: a,
          r: st.r * area,
          dmg,
          pierce: st.pierce + p.st.pierceAdd,
          kb: st.kb,
          hit: new Set(),
          life: 1.8,
        });
        this.events.push({ type: 'sfx', name: def.sfx, vol: 0.72, throttleMs: 120 });
        this.events.push({ type: 'shake', intensity: 0.16, duration: 0.1 });
        break;
      }
      case 'bomb': {
        const a = p.aim;
        const tx = p.x + Math.cos(a) * Math.min(st.range, 9.5);
        const tz = p.z + Math.sin(a) * Math.min(st.range, 9.5);
        const spd = 16.0;
        this.bullets.push({
          id: this.nextId++,
          kind: 'fire',
          x: p.x,
          z: p.z,
          vx: Math.cos(a) * spd,
          vz: Math.sin(a) * spd,
          ang: a,
          r: 0.45,
          dmg,
          blastR: st.r * area,
          dps: st.dps * p.st.dmgMul,
          burn: st.burn,
          tx,
          tz,
          life: 0.75,
        });
        this.events.push({ type: 'sfx', name: def.sfx, vol: 0.65, throttleMs: 150 });
        break;
      }
      case 'fan': {
        const spread = 0.22;
        for (let i = 0; i < st.n; i++) {
          const off = (i - (st.n - 1) / 2) * spread;
          const a = p.aim + off;
          this.bullets.push({
            id: this.nextId++,
            kind: 'wind',
            x: p.x,
            z: p.z,
            vx: Math.cos(a) * st.speed,
            vz: Math.sin(a) * st.speed,
            ang: a,
            r: st.r * area,
            dmg,
            pierce: st.pierce + p.st.pierceAdd,
            kb: 2.2,
            hit: new Set(),
            life: 1.35,
          });
        }
        this.events.push({ type: 'sfx', name: def.sfx, vol: 0.55, throttleMs: 90 });
        this.events.push({ type: 'dashCyclone', x: p.x, z: p.z, color: 0x8effea });
        break;
      }
      case 'storm': {
        const cands = this.enemies.filter((e) => !e.dead && dist2(e.x, e.z, p.x, p.z) < st.radius * st.radius);
        for (let i = 0; i < st.n; i++) {
          const tgt = cands.length ? cands[Math.floor(Math.random() * cands.length)] : null;
          if (!tgt) break;
          const sr = st.splash * area;
          for (const e of this.enemies) {
            if (!e.dead && dist2(e.x, e.z, tgt.x, tgt.z) < (sr + e.def.r) ** 2) {
              this._hurtEnemy(e, dmg, 2.5, 0, 0);
            }
          }
          this.events.push({ type: 'lightning', x: tgt.x, z: tgt.z });
        }
        if (cands.length) {
          this.events.push({ type: 'sfx', name: def.sfx, vol: 0.78, throttleMs: 220 });
          this.events.push({ type: 'stormFlash', amount: 0.32 });
        }
        break;
      }
      case 'homing': {
        const a = p.aim;
        this.bullets.push({
          id: this.nextId++,
          kind: 'serpent',
          x: p.x,
          z: p.z,
          vx: Math.cos(a) * st.speed,
          vz: Math.sin(a) * st.speed,
          ang: a,
          speed: st.speed,
          turn: st.turn,
          r: st.r * area,
          dmg,
          pierce: st.pierce + p.st.pierceAdd,
          kb: 2.4,
          hit: new Set(),
          life: st.life,
        });
        this.events.push({ type: 'sfx', name: def.sfx, vol: 0.62, throttleMs: 140 });
        break;
      }
    }
  }

  _updateOrbits(dt) {
    const p = this.player;
    const w = p.weapons.find((x) => x.id === 'jade');
    if (!w) return;
    const st = WEAPONS.jade.stats(w.lvl);
    const area = p.st.areaMul;
    const R = st.radius * area;
    const n = st.n;

    if (!p.orbs) p.orbs = [];
    while (p.orbs.length < n) {
      const orb = { id: this.nextId++, kind: 'jade', orbit: true, x: p.x, z: p.z, r: st.r * area, ang: 0, hitCd: new Map() };
      p.orbs.push(orb);
      this.bullets.push(orb);
    }
    w.ang = (w.ang || 0) + st.rot * dt;
    const dmg = st.dmg * p.st.dmgMul;
    for (let i = 0; i < p.orbs.length; i++) {
      const orb = p.orbs[i];
      const a = w.ang + (i / p.orbs.length) * Math.PI * 2;
      orb.x = p.x + Math.cos(a) * R;
      orb.z = p.z + Math.sin(a) * R;
      orb.r = st.r * area;
      for (const [eid, t] of orb.hitCd) {
        if (t - dt <= 0) orb.hitCd.delete(eid);
        else orb.hitCd.set(eid, t - dt);
      }
      for (const e of this.enemies) {
        if (e.dead || orb.hitCd.has(e.id)) continue;
        const rr = orb.r + e.def.r;
        if (dist2(orb.x, orb.z, e.x, e.z) < rr * rr) {
          orb.hitCd.set(e.id, st.tick);
          const d = Math.hypot(e.x - p.x, e.z - p.z) || 1;
          this._hurtEnemy(e, dmg, st.kb, (e.x - p.x) / d, (e.z - p.z) / d);
        }
      }
    }
  }

  _updateBullets(dt) {
    const p = this.player;
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      if (b.orbit) continue;
      b.life -= dt;

      if (b.kind === 'serpent') {
        // Homing toward nearest enemy
        let best = null, bd = 20 * 20;
        for (const e of this.enemies) {
          if (e.dead || b.hit.has(e.id)) continue;
          const d = dist2(b.x, b.z, e.x, e.z);
          if (d < bd) { bd = d; best = e; }
        }
        if (best) {
          const want = Math.atan2(best.z - b.z, best.x - b.x);
          let da = want - b.ang;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          b.ang += Math.max(-b.turn * dt, Math.min(b.turn * dt, da));
          b.vx = Math.cos(b.ang) * b.speed;
          b.vz = Math.sin(b.ang) * b.speed;
        }
      }

      b.x += b.vx * dt;
      b.z += b.vz * dt;

      if (b.hostile) {
        const rr = b.r + 0.52;
        if (p.touchT <= 0 && dist2(b.x, b.z, p.x, p.z) < rr * rr) {
          this._hurtPlayer(b.dmg);
          p.touchT = 0.62;
          this.bullets.splice(i, 1);
          continue;
        }
        if (b.life <= 0) this.bullets.splice(i, 1);
        continue;
      }

      if (b.kind === 'fire') {
        let explode = b.life <= 0 || dist2(b.x, b.z, b.tx, b.tz) < 0.8;
        if (!explode) {
          for (const e of this.enemies) {
            if (!e.dead && dist2(b.x, b.z, e.x, e.z) < (b.r + e.def.r) ** 2) {
              explode = true;
              break;
            }
          }
        }
        if (explode) {
          for (const e of this.enemies) {
            if (!e.dead && dist2(b.x, b.z, e.x, e.z) < (b.blastR + e.def.r) ** 2) {
              this._hurtEnemy(e, b.dmg, 3.0, 0, 0);
            }
          }
          this.zones.push({
            id: this.nextId++,
            kind: 'burn',
            x: b.x,
            z: b.z,
            r: b.blastR,
            dps: b.dps,
            life: b.burn,
            maxLife: b.burn,
            tickT: 0.25,
            warn: false,
          });
          this.events.push({ type: 'fireExplosion', x: b.x, z: b.z, r: b.blastR });
          this.events.push({ type: 'shake', intensity: 0.24, duration: 0.16 });
          this.bullets.splice(i, 1);
        }
        continue;
      }

      // Piercing projectiles (cannon, wind, serpent)
      for (const e of this.enemies) {
        if (e.dead || b.hit.has(e.id)) continue;
        const rr = b.r + e.def.r;
        if (dist2(b.x, b.z, e.x, e.z) < rr * rr) {
          b.hit.add(e.id);
          const d = Math.hypot(b.vx, b.vz) || 1;
          this._hurtEnemy(e, b.dmg, b.kb, b.vx / d, b.vz / d);
          if (b.kind === 'cannon') {
            this.events.push({ type: 'burst', x: b.x, y: 0.9, z: b.z, color: 0xffaa44, count: 6, speed: 5 });
          }
          b.pierce--;
          if (b.pierce <= 0) { b.life = 0; break; }
        }
      }
      if (b.life <= 0) this.bullets.splice(i, 1);
    }
  }

  _updateZones(dt) {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.life -= dt;
      if (z.kind === 'burn') {
        z.tickT -= dt;
        if (z.tickT <= 0) {
          z.tickT = 0.35;
          for (const e of this.enemies) {
            if (!e.dead && dist2(e.x, e.z, z.x, z.z) < (z.r + e.def.r) ** 2) {
              this._hurtEnemy(e, z.dps * 0.35, 0, 0, 0);
            }
          }
        }
      }
      if (z.life <= 0) this.zones.splice(i, 1);
    }
  }

  _updateEnemies(dt) {
    const p = this.player;
    const E = this.enemies;
    for (let i = E.length - 1; i >= 0; i--) {
      const e = E[i];
      if (e.dead) { E.splice(i, 1); continue; }
      if (e.flash > 0) e.flash = Math.max(0, e.flash - dt);
      if (e.strikeT > 0) e.strikeT = Math.max(0, e.strikeT - dt);

      let spd = e.def.spd * (1 + ((e.seed % 0.18) - 0.09));
      if (e.def.hop) {
        e.hopT += dt * 3.0;
        spd *= Math.max(0.15, Math.sin(e.hopT)) * 2.1;
      }
      if (e.miniBoss) spd = this._updateMiniBoss(e, dt, spd);
      if (e.boss) spd = this._updateBoss(e, dt, spd);

      const d2 = dist2(p.x, p.z, e.x, e.z);
      // Vampire Survivors-style straggler relocation on the huge 104u island so hordes stay intense while roaming!
      if (!e.boss && !e.miniBoss && !e.def.elite && !this.bossArena && d2 > 46 * 46) {
        const wrapA = p.aim + (Math.random() - 0.5) * 2.2;
        const wrapR = rnd(20, 27);
        const wp = this.worldResolve(p.x + Math.cos(wrapA) * wrapR, p.z + Math.sin(wrapA) * wrapR, e.def.r);
        e.x = wp.x;
        e.z = wp.z;
        continue;
      }
      const d = Math.sqrt(d2) || 0.01;
      let dx = (p.x - e.x) / d;
      let dz = (p.z - e.z) / d;

      if (e.def.ranged) {
        e.atkT -= dt;
        if (d < e.def.ranged.range) {
          spd = d < e.def.ranged.range * 0.5 ? -spd * 0.75 : 0;
          if (e.atkT <= 0) {
            e.atkT = e.def.ranged.cd * (0.85 + (e.seed % 0.3));
            const a = Math.atan2(p.z - e.z, p.x - e.x);
            this.bullets.push({
              id: this.nextId++,
              kind: 'arrow',
              hostile: true,
              x: e.x,
              z: e.z,
              vx: Math.cos(a) * e.def.ranged.speed,
              vz: Math.sin(a) * e.def.ranged.speed,
              ang: a,
              r: 0.32,
              dmg: e.def.dmg,
              life: 2.5,
            });
            this.events.push({ type: 'sfx', name: 'arrow_shoot', vol: 0.45, throttleMs: 110 });
          }
        }
      }

      if (e.def.charges) {
        e.atkT -= dt;
        if (e.dashT > 0) {
          e.dashT -= dt;
          spd = 13.5;
          dx = Math.cos(e.dashA);
          dz = Math.sin(e.dashA);
        } else if (e.windT > 0) {
          e.windT -= dt;
          spd = 0;
          if (e.windT <= 0) {
            e.dashT = 0.55;
            e.dashA = Math.atan2(p.z - e.z, p.x - e.x);
          }
        } else if (e.atkT <= 0 && d < 13.5 && d > 3.0) {
          e.atkT = 4.2 + (e.seed % 1.4);
          e.windT = 0.60;
          this.events.push({ type: 'ring', x: e.x, z: e.z, maxR: 1.9, color: 0xff3040, duration: 0.45 });
        }
      }

      if (e.def.drift) {
        const s = Math.sin(this.time * 2.4 + e.seed) * 0.55;
        dx += -dz * s;
        dz += dx * s;
      }

      const nextPos = this.worldResolve(e.x + (dx * spd + e.kx) * dt, e.z + (dz * spd + e.kz) * dt, e.def.r);
      e.x = nextPos.x;
      e.z = nextPos.z;
      if (Math.abs(dx * spd) + Math.abs(dz * spd) > 0.05) {
        e.dirX = dx;
        e.dirZ = dz;
      }

      e.kx *= Math.pow(0.0005, dt);
      e.kz *= Math.pow(0.0005, dt);

      // Contact damage
      if (d < e.def.r + 0.55 && p.touchT <= 0) {
        this._hurtPlayer(e.def.dmg);
        p.touchT = 0.70;
      }

      // Cheap soft separation from one random neighbor
      if (E.length > 1) {
        const o = E[Math.floor(Math.random() * E.length)];
        if (o !== e && !o.dead) {
          const rr = e.def.r + o.def.r;
          const od2 = dist2(e.x, e.z, o.x, o.z);
          if (od2 < rr * rr && od2 > 0.001) {
            const od = Math.sqrt(od2);
            const push = (rr - od) * 0.45;
            const nx = (e.x - o.x) / od;
            const nz = (e.z - o.z) / od;
            e.x += nx * push;
            e.z += nz * push;
            if (!o.boss && !o.miniBoss) {
              o.x -= nx * push;
              o.z -= nz * push;
            }
          }
        }
      }
    }
  }

  // ============ Mid-Bosses: Commander Guo (12:00), Ao-Qing Reef Leviathan (24:00), General Yin Ironclad (37:00) ============
  _updateMiniBoss(e, dt, spd) {
    const p = this.player;
    const kind = e.def.bossKind || 'guo';
    const col = e.def.ringHex || 0xffaa38;

    if (e.castT > 0) {
      e.dirX = p.x - e.x;
      e.dirZ = p.z - e.z;
      e.castT -= dt;
      if (e.castT <= 0) {
        e.strikeT = 0.65;
        if (e.castKind === 'volley') {
          const baseA = Math.atan2(p.z - e.z, p.x - e.x);
          for (let i = -5; i <= 5; i++) {
            const a = baseA + i * 0.14;
            this.bullets.push({
              id: this.nextId++, kind: 'arrow', hostile: true, x: e.x, z: e.z,
              vx: Math.cos(a) * 12.6, vz: Math.sin(a) * 12.6, ang: a, r: 0.38, dmg: 15, life: 3.2,
            });
          }
          this.events.push({ type: 'sfx', name: 'arrow_shoot', vol: 0.88 });
        } else if (e.castKind === 'slam') {
          const r = kind === 'ironclad' ? 8.2 : 6.8;
          if (p.touchT <= 0 && dist2(p.x, p.z, e.x, e.z) < r * r) {
            this._hurtPlayer(kind === 'ironclad' ? 32 : 24);
            p.touchT = 0.6;
          }
          this.events.push({ type: 'sfx', name: 'boss_slam', vol: 0.95 });
          this.events.push({ type: 'shake', intensity: 0.72, duration: 0.4 });
          this.events.push({ type: 'seismicSlam', x: e.x, z: e.z, r, color: col });
        } else if (e.castKind === 'mortars') {
          for (const m of (e.mortars || [])) {
            if (p.touchT <= 0 && dist2(p.x, p.z, m.x, m.z) < m.r * m.r) {
              this._hurtPlayer(kind === 'ironclad' ? 28 : 22);
              p.touchT = 0.6;
            }
            this.events.push({ type: 'firePillar', x: m.x, z: m.z, scale: kind === 'ironclad' ? 1.25 : 1.05 });
          }
          e.mortars = null;
          this.events.push({ type: 'sfx', name: 'cannon_fire', vol: 0.92 });
          this.events.push({ type: 'shake', intensity: 0.55, duration: 0.3 });
        } else if (e.castKind === 'maelstrom') {
          // Ao-Qing Reef Leviathan: 16 spiraling glowing sea orbs + cyclone vortex!
          const off = Math.random() * Math.PI * 2;
          for (let i = 0; i < 16; i++) {
            const a = off + (i / 16) * Math.PI * 2;
            this.bullets.push({
              id: this.nextId++, kind: 'cannon', hostile: true, x: e.x, z: e.z,
              vx: Math.cos(a) * 10.6, vz: Math.sin(a) * 10.6, ang: a, r: 0.44, dmg: 18, life: 4.2,
            });
          }
          this.events.push({ type: 'dashCyclone', x: e.x, z: e.z, color: 0x26ffd8 });
          this.events.push({ type: 'sigil', x: e.x, z: e.z, size: 11.0, color: 0x26ffd8, dur: 1.0 });
          this.events.push({ type: 'sfx', name: 'serpent_cast', vol: 0.95 });
        } else if (e.castKind === 'riptide') {
          // Ao-Qing Reef Leviathan: 3 huge sweeping turquoise wave-crescent slashes toward the hero!
          const baseA = Math.atan2(p.z - e.z, p.x - e.x);
          for (const off of [-0.45, 0, 0.45]) {
            const a = baseA + off;
            this.events.push({ type: 'slash', x: e.x, z: e.z, ang: a, r: 9.5, arc: 1.1, color: 0x38fff0, dur: 0.36, isWave: true });
            this.bullets.push({
              id: this.nextId++, kind: 'cannon', hostile: true, x: e.x + Math.cos(a) * 2.0, z: e.z + Math.sin(a) * 2.0,
              vx: Math.cos(a) * 13.0, vz: Math.sin(a) * 13.0, ang: a, r: 0.55, dmg: 22, life: 2.8,
            });
          }
          if (p.touchT <= 0 && dist2(p.x, p.z, e.x, e.z) < 8.5 * 8.5) {
            this._hurtPlayer(26);
            p.touchT = 0.6;
          }
          this.events.push({ type: 'sfx', name: 'wind_blade', vol: 0.95, rate: 0.72 });
        } else if (e.castKind === 'geysers') {
          // Ao-Qing Reef Leviathan: 5 reef storm-lightning geysers!
          for (const m of (e.mortars || [])) {
            if (p.touchT <= 0 && dist2(p.x, p.z, m.x, m.z) < m.r * m.r) {
              this._hurtPlayer(26);
              p.touchT = 0.6;
            }
            this.events.push({ type: 'lightning', x: m.x, z: m.z });
            this.events.push({ type: 'seismicSlam', x: m.x, z: m.z, r: m.r, color: 0x26ffd8 });
          }
          e.mortars = null;
          this.events.push({ type: 'sfx', name: 'lightning_strike', vol: 0.95 });
          this.events.push({ type: 'stormFlash', amount: 0.55 });
        } else if (e.castKind === 'bloodcleave') {
          // General Yin Ironclad: triple crimson dragon-scythe cleave arcs + blood sparks!
          const baseA = Math.atan2(p.z - e.z, p.x - e.x);
          for (const off of [-0.55, 0, 0.55]) {
            const a = baseA + off;
            this.events.push({ type: 'slash', x: e.x, z: e.z, ang: a, r: 9.2, arc: 1.25, color: 0xff2848, dur: 0.36, isWave: false });
            this.bullets.push({
              id: this.nextId++, kind: 'cannon', hostile: true, x: e.x, z: e.z,
              vx: Math.cos(a) * 12.2, vz: Math.sin(a) * 12.2, ang: a, r: 0.5, dmg: 24, life: 3.0,
            });
          }
          if (p.touchT <= 0 && dist2(p.x, p.z, e.x, e.z) < 8.4 * 8.4) {
            this._hurtPlayer(30);
            p.touchT = 0.6;
          }
          this.events.push({ type: 'sfx', name: 'sword_slash', vol: 1.0, rate: 0.65 });
          this.events.push({ type: 'shake', intensity: 0.55, duration: 0.3 });
        } else if (e.castKind === 'summon') {
          const addType = kind === 'guo' ? 1 : (kind === 'leviathan' ? 4 : 3);
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2 + Math.random();
            const sp = this.worldResolve(e.x + Math.cos(a) * 5.2, e.z + Math.sin(a) * 5.2, 0.7);
            this._spawnEnemy(addType, 1.35, sp);
          }
          this.events.push({ type: 'sigil', x: e.x, z: e.z, size: 9.0, color: col, dur: 0.9 });
          this.events.push({ type: 'sfx', name: 'boss_roar', vol: 0.75, rate: 1.15 });
        }
      }
      return 0;
    }

    e.atkT -= dt;
    if (e.atkT <= 0) {
      e.atkT = kind === 'guo' ? 3.4 : (kind === 'leviathan' ? 3.1 : 2.9);
      const pools = {
        guo:       ['volley', 'slam', 'mortars', 'summon'],
        leviathan: ['maelstrom', 'riptide', 'geysers', 'summon'],
        ironclad:  ['bloodcleave', 'slam', 'mortars', 'summon'],
      };
      const pool = pools[kind] || pools.guo;
      const k = pool[(e.powCount++ + Math.floor(Math.random() * 2)) % pool.length];
      e.castKind = k;
      e.castT = k === 'summon' ? 0.75 : 1.0;
      e.dirX = p.x - e.x;
      e.dirZ = p.z - e.z;

      if (k === 'slam') {
        const r = kind === 'ironclad' ? 8.2 : 6.8;
        this.zones.push({ id: this.nextId++, kind: 'warn', x: e.x, z: e.z, r, warn: true, life: e.castT, maxLife: e.castT });
      } else if (k === 'mortars' || k === 'geysers') {
        e.mortars = [];
        const n = kind === 'guo' ? 4 : 5;
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2 + Math.random() * 0.4;
          const dist = i === 0 ? 0.8 : rnd(3.2, 6.2);
          const mx = p.x + Math.cos(ang) * dist;
          const mz = p.z + Math.sin(ang) * dist;
          const z = { id: this.nextId++, kind: 'warn', x: mx, z: mz, r: 3.8, warn: true, life: e.castT, maxLife: e.castT };
          this.zones.push(z);
          e.mortars.push(z);
        }
      }
      this.events.push({ type: 'ring', x: e.x, z: e.z, maxR: 3.6, color: col, duration: 0.48 });
      return 0;
    }
    return spd;
  }

  // ============ Final Boss: Black Fang (Phase 1 & Awakened Pearl Phase 2) ============
  _updateBoss(e, dt, spd) {
    const p = this.player;
    const fury = 1 + Math.min(0.55, ((this.time - e.bornT) / 140) * 0.55);

    if (!e.phase2 && e.hp <= e.maxhp * BAL.bossPhase2At) {
      e.phase2 = true;
      e.spriteKey = 'blackfang_p2';
      // Clear active hostile projectiles & grant dramatic grace window as the Black Pearl awakens!
      this.bullets = this.bullets.filter((b) => !b.hostile);
      e.chan = null;
      e.chanT = 0;
      e.castT = 0;
      if (e.beamZone) { e.beamZone.life = 0.1; e.beamZone = null; }
      e.atkT = 1.8;
      e.addT = Math.max(e.addT, 3.5);
      p.touchT = Math.max(p.touchT, 1.0);
      // Gentle shockwave pushback if player is hugging Black Fang
      const pd = Math.hypot(p.x - e.x, p.z - e.z) || 1;
      if (pd < 8.0) {
        const pushed = this.worldResolve(e.x + ((p.x - e.x) / pd) * 8.5, e.z + ((p.z - e.z) / pd) * 8.5, 0.55);
        p.x = pushed.x;
        p.z = pushed.z;
      }
      this.events.push({ type: 'bossPhase2' });
      this.events.push({ type: 'sfx', name: 'boss_roar', vol: 1.0 });
      this.events.push({ type: 'shake', intensity: 1.0, duration: 0.7 });
      this.events.push({ type: 'stormFlash', amount: 1.0 });
      this.events.push({ type: 'sigil', x: e.x, z: e.z, size: 14, color: 0xd668ff, dur: 1.6 });
      this.events.push({ type: 'seismicSlam', x: e.x, z: e.z, r: 9.5, color: 0xd068ff });
      this.events.push({ type: 'banner', txt: '黑牙 — THE BLACK PEARL AWAKENS · WITNESS THE ABYSS!', boss: true });
    }

    // Clamp inside storm arena
    if (this.bossArena) {
      const dx = e.x - this.bossArena.x;
      const dz = e.z - this.bossArena.z;
      const d = Math.hypot(dx, dz);
      if (d > this.bossArena.r - 2.0) {
        e.x = this.bossArena.x + (dx / d) * (this.bossArena.r - 2.0);
        e.z = this.bossArena.z + (dz / d) * (this.bossArena.r - 2.0);
      }
    }

    // Summon spectral crew adds (pearls stay available!)
    e.addT -= dt;
    if (e.addT <= 0) {
      e.addT = (e.phase2 ? 10 : 14) / fury;
      const n = e.phase2 ? 6 : 4;
      for (let i = 0; i < n; i++) {
        const ang = Math.random() * Math.PI * 2;
        const rr = rnd(4.5, 9.5);
        this._spawnEnemy([0, 3, 4][Math.floor(Math.random() * 3)], 1.4 * fury, {
          x: e.x + Math.cos(ang) * rr,
          z: e.z + Math.sin(ang) * rr,
        });
      }
      this.events.push({ type: 'banner', txt: '"Drag them down!" — Black Fang summons his crew', boss: false });
    }

    if (e.chanT > 0) {
      this._tickBossChannel(e, dt, fury);
      e.chanT -= dt;
      if (e.chanT <= 0) {
        e.chan = null;
        if (e.beamZone) { e.beamZone.life = 0.12; e.beamZone = null; }
      }
      return 0;
    }

    if (e.castT > 0) {
      e.dirX = p.x - e.x;
      e.dirZ = p.z - e.z;
      e.castT -= dt;
      if (e.castT <= 0) this._fireBossPower(e, fury);
      return 0;
    }

    e.atkT -= dt;
    if (e.atkT <= 0) {
      e.atkT = (e.phase2 ? BAL.bossPowerCd * 0.68 : BAL.bossPowerCd) / fury;
      this._beginBossPower(e);
      return 0;
    }

    return spd * (e.phase2 ? 1.25 : 1.0);
  }

  _beginBossPower(e) {
    const p = this.player;
    e.powCount = (e.powCount || 0) + 1;
    const pool = e.phase2
      ? ['beam', 'slam', 'cannon', 'vortex', 'broadside', 'mortars', 'sweep', 'beam', 'spiral']
      : ['slam', 'beam', 'cannon', 'vortex', 'broadside', 'mortars', 'sweep'];
    let k;
    // Guarantee players witness Black Fang's signature Volumetric Hyper-Beam early in the duel!
    if (e.powCount === 2) {
      k = 'beam';
    } else {
      do { k = pool[Math.floor(Math.random() * pool.length)]; } while (k === e.lastPow);
    }
    e.lastPow = e.castKind = k;
    e.castT = k === 'vortex' ? BAL.bossVortexWindup : (k === 'beam' ? BAL.bossBeamWindup : BAL.bossWindup) * (e.phase2 ? 0.86 : 1);

    if (k === 'slam') {
      const r = BAL.bossSlamR * (e.phase2 ? 1.15 : 1);
      e.slamR = r;
      this.zones.push({ id: this.nextId++, kind: 'warn', x: e.x, z: e.z, r, warn: true, life: e.castT, maxLife: e.castT });
    } else if (k === 'vortex') {
      e.vx = p.x;
      e.vz = p.z;
      this.zones.push({ id: this.nextId++, kind: 'vortex', x: p.x, z: p.z, r: BAL.bossVortexCoreR, warn: true, life: e.castT, maxLife: e.castT });
    } else if (k === 'mortars') {
      e.mortars = [];
      for (let i = 0; i < BAL.bossMortarN; i++) {
        const mx = p.x + rnd(-4.5, 4.5);
        const mz = p.z + rnd(-4.5, 4.5);
        const z = { id: this.nextId++, kind: 'warn', x: mx, z: mz, r: BAL.bossMortarR, warn: true, life: e.castT, maxLife: e.castT };
        this.zones.push(z);
        e.mortars.push(z);
      }
    } else if (k === 'beam') {
      const a0 = Math.atan2(p.z - e.z, p.x - e.x);
      e.beamFrom = a0 - BAL.bossBeamArc / 2;
      e.beamZone = {
        id: this.nextId++,
        kind: 'beam',
        x: e.x,
        z: e.z,
        r: BAL.bossBeamLen,
        halfW: BAL.bossBeamHalfW,
        ang: e.beamFrom,
        warn: true,
        life: e.castT + BAL.bossBeamTime + 0.2,
        maxLife: e.castT + BAL.bossBeamTime + 0.2,
      };
      this.zones.push(e.beamZone);
    }

    this.events.push({ type: 'ring', x: e.x, z: e.z, maxR: 3.6, color: e.phase2 ? 0xd068ff : 0xff4255, duration: 0.5 });
    this.events.push({ type: 'sfx', name: 'boss_roar', vol: 0.55, throttleMs: 800, rate: 1.18 });
  }

  _fireBossPower(e, fury) {
    const p = this.player;
    e.dirX = p.x - e.x;
    e.dirZ = p.z - e.z;
    e.strikeT = 0.68;
    const emit = (a, spd, dmg, r = 0.38, life = 4.0) => {
      this.bullets.push({
        id: this.nextId++,
        kind: 'cannon',
        hostile: true,
        x: e.x,
        z: e.z,
        vx: Math.cos(a) * spd,
        vz: Math.sin(a) * spd,
        ang: a,
        r,
        dmg,
        life,
      });
    };

    if (e.castKind === 'slam') {
      const r = e.slamR || BAL.bossSlamR;
      if (p.touchT <= 0 && dist2(p.x, p.z, e.x, e.z) < r * r) {
        this._hurtPlayer(BAL.bossSlamDmg * fury);
        p.touchT = 0.6;
      }
      this.events.push({ type: 'sfx', name: 'boss_slam', vol: 1.0 });
      this.events.push({ type: 'shake', intensity: 0.85, duration: 0.4 });
      this.events.push({ type: 'seismicSlam', x: e.x, z: e.z, r, color: 0xff3b52 });
    } else if (e.castKind === 'cannon') {
      const n = BAL.bossCannonN + (e.phase2 ? 6 : 0);
      const off = Math.random() * Math.PI * 2;
      for (let i = 0; i < n; i++) emit(off + (i / n) * Math.PI * 2, BAL.bossCannonSpd, BAL.bossCannonDmg * fury, 0.4, 4.2);
      this.events.push({ type: 'sfx', name: 'cannon_fire', vol: 0.9 });
    } else if (e.castKind === 'vortex') {
      const cr = BAL.bossVortexCoreR;
      if (p.touchT <= 0 && dist2(p.x, p.z, e.vx, e.vz) < cr * cr) {
        this._hurtPlayer(BAL.bossVortexDmg * fury);
        p.touchT = 0.65;
      }
      this.events.push({ type: 'sfx', name: 'boss_slam', vol: 0.95 });
      this.events.push({ type: 'shake', intensity: 0.75, duration: 0.38 });
      this.events.push({ type: 'sigil', x: e.vx, z: e.vz, size: cr * 2.2, color: 0xc055ff, dur: 1.1 });
      this.events.push({ type: 'seismicSlam', x: e.vx, z: e.vz, r: cr, color: 0xb652ff });
    } else if (e.castKind === 'mortars') {
      for (const z of (e.mortars || [])) {
        if (p.touchT <= 0 && dist2(p.x, p.z, z.x, z.z) < z.r * z.r) {
          this._hurtPlayer(BAL.bossMortarDmg * fury);
          p.touchT = 0.6;
        }
        this.events.push({ type: 'firePillar', x: z.x, z: z.z, scale: 1.2 });
      }
      e.mortars = null;
      this.events.push({ type: 'sfx', name: 'cannon_fire', vol: 0.95 });
      this.events.push({ type: 'shake', intensity: 0.55, duration: 0.3 });
    } else if (e.castKind === 'sweep' && this.bossArena) {
      const a = Math.random() * Math.PI * 2;
      const px = -Math.sin(a), pz = Math.cos(a);
      const ox = this.bossArena.x - Math.cos(a) * (this.bossArena.r * 0.92);
      const oz = this.bossArena.z - Math.sin(a) * (this.bossArena.r * 0.92);
      const step = 3.6;
      const n = Math.ceil((this.bossArena.r * 2) / step);
      for (let i = -n; i <= n; i++) {
        const bx = ox + px * i * step;
        const bz = oz + pz * i * step;
        if (dist2(bx, bz, this.bossArena.x, this.bossArena.z) > this.bossArena.r ** 2) continue;
        this.bullets.push({
          id: this.nextId++,
          kind: 'cannon',
          hostile: true,
          x: bx,
          z: bz,
          vx: Math.cos(a) * BAL.bossSweepSpd,
          vz: Math.sin(a) * BAL.bossSweepSpd,
          ang: a,
          r: 0.52,
          dmg: BAL.bossSweepDmg * fury,
          life: 6.0,
        });
      }
      this.events.push({ type: 'sfx', name: 'cannon_fire', vol: 0.95 });
    } else if (e.castKind === 'broadside') {
      e.chan = 'broadside';
      e.chanT = BAL.bossBroadsideTime;
      e.chanA = Math.random() * Math.PI * 2;
      e.chanFire = 0;
    } else if (e.castKind === 'spiral') {
      e.chan = 'spiral';
      e.chanT = BAL.bossSpiralTime;
      e.chanA = Math.random() * Math.PI * 2;
      e.chanFire = 0;
    } else if (e.castKind === 'beam') {
      e.chan = 'beam';
      e.chanT = BAL.bossBeamTime;
      e.beamA = e.beamFrom;
      e.beamFury = fury;
      if (e.beamZone) e.beamZone.warn = false;
      this.events.push({ type: 'sfx', name: 'boss_beam', vol: 0.95 });
      this.events.push({ type: 'shake', intensity: 0.45, duration: 0.5 });
    }
  }

  _tickBossChannel(e, dt, fury) {
    const p = this.player;
    if (e.chan === 'broadside' || e.chan === 'spiral') {
      const spiral = e.chan === 'spiral';
      e.chanA += (spiral ? BAL.bossSpiralSpin : BAL.bossBroadsideSpin) * dt;
      e.chanFire -= dt;
      if (e.chanFire <= 0) {
        e.chanFire = spiral ? BAL.bossSpiralRate : BAL.bossBroadsideRate;
        const spokes = spiral ? BAL.bossSpiralSpokes : BAL.bossBroadsideSpokes;
        const spd = BAL.bossBroadsideSpd * (spiral ? 1.06 : 1.0);
        const dmg = BAL.bossBroadsideDmg * fury;
        for (let i = 0; i < spokes; i++) {
          const a = e.chanA + (i / spokes) * Math.PI * 2;
          this.bullets.push({ id: this.nextId++, kind: 'cannon', hostile: true, x: e.x, z: e.z, vx: Math.cos(a) * spd, vz: Math.sin(a) * spd, ang: a, r: 0.36, dmg, life: 3.6 });
          if (spiral) {
            const a2 = e.chanA * 2 - a;
            this.bullets.push({ id: this.nextId++, kind: 'cannon', hostile: true, x: e.x, z: e.z, vx: Math.cos(a2) * spd, vz: Math.sin(a2) * spd, ang: a2, r: 0.36, dmg, life: 3.6 });
          }
        }
        this.events.push({ type: 'sfx', name: 'arrow_shoot', vol: 0.32, throttleMs: 140, rate: 0.72 });
      }
    } else if (e.chan === 'beam') {
      e.beamA = e.beamFrom + (1 - e.chanT / BAL.bossBeamTime) * BAL.bossBeamArc;
      if (e.beamZone) { e.beamZone.x = e.x; e.beamZone.z = e.z; e.beamZone.ang = e.beamA; }
      const ca = Math.cos(e.beamA);
      const sa = Math.sin(e.beamA);
      if (p.touchT <= 0) {
        const rx = p.x - e.x;
        const rz = p.z - e.z;
        const proj = rx * ca + rz * sa;
        if (proj >= 0 && proj <= BAL.bossBeamLen && Math.abs(-rx * sa + rz * ca) < BAL.bossBeamHalfW + 0.5) {
          this._hurtPlayer(BAL.bossBeamDmg * (e.beamFury || fury));
          p.touchT = 0.5;
        }
      }
    }
  }
}
