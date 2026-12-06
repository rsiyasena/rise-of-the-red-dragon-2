import { HEROES, WEAPONS, PASSIVES, BAL } from '../game/data.js';
import { getIconUrl, iconImgHtml } from './IconBank.js';

const $ = (id) => document.getElementById(id);

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function fmtCountdown(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export class GameUI {
  constructor(callbacks) {
    this.cb = callbacks;
    this.selectedHero = 0;
    this._buildKey = '';
    this._bannerTimer = 0;
    this._dmgNodes = [];
    this._mapCanvas = $('minimap');
    this._mapCtx = this._mapCanvas ? this._mapCanvas.getContext('2d') : null;

    this._wireButtons();
    this._renderHeroCards();
    this._initStatIcons();
  }

  _initStatIcons() {
    const c = $('ico-clock'); if (c) c.src = getIconUrl('stat_clock');
    const p = $('ico-pearl'); if (p) p.src = getIconUrl('stat_pearl');
    const k = $('ico-kills'); if (k) k.src = getIconUrl('stat_kills');
  }

  _wireButtons() {
    $('btn-start-voyage').addEventListener('click', () => {
      this.cb.onClick();
      this.showScreen('select');
    });
    $('btn-select-back').addEventListener('click', () => {
      this.cb.onClick();
      this.showScreen('title');
    });
    $('btn-sail-now').addEventListener('click', () => {
      this.cb.onClick();
      this.cb.onStartGame(this.selectedHero);
    });
    $('btn-how').addEventListener('click', () => {
      this.cb.onClick();
      $('modal-how').classList.remove('hidden');
    });
    $('btn-how-close').addEventListener('click', () => {
      this.cb.onClick();
      $('modal-how').classList.add('hidden');
    });
    $('btn-mute').addEventListener('click', () => {
      const muted = this.cb.onToggleMute();
      $('btn-mute').textContent = muted ? '音 OFF' : '音 ON';
    });
    $('btn-pause').addEventListener('click', () => this.cb.onTogglePause());
    $('btn-resume').addEventListener('click', () => this.cb.onTogglePause());
    $('btn-toggle-dof').addEventListener('click', () => {
      this.cb.onClick();
      const on = this.cb.onToggleDof();
      $('btn-toggle-dof').textContent = `Tilt-Shift DOF: ${on ? 'ON' : 'OFF'}`;
    });
    $('btn-jump-guo').addEventListener('click', () => {
      this.cb.onClick();
      this.cb.onJumpBoss('guo');
    });
    $('btn-jump-boss').addEventListener('click', () => {
      this.cb.onClick();
      this.cb.onJumpBoss('blackfang');
    });
    $('btn-quit').addEventListener('click', () => {
      this.cb.onClick();
      this.cb.onQuitToTitle();
    });
    $('btn-retry').addEventListener('click', () => {
      this.cb.onClick();
      this.cb.onStartGame(this.selectedHero);
    });
    $('btn-over-chars').addEventListener('click', () => {
      this.cb.onClick();
      $('modal-over').classList.add('hidden');
      this.showScreen('select');
    });
  }

  _renderHeroCards() {
    const grid = $('hero-grid');
    grid.innerHTML = '';
    HEROES.forEach((h, idx) => {
      const w = WEAPONS[h.weapon];
      const card = document.createElement('button');
      card.className = `hero-card${idx === this.selectedHero ? ' selected' : ''}`;
      card.innerHTML = `
        <div class="hero-portrait-ring"><img src="./sprites/portraits/${h.id}.png" alt="${h.name}" /></div>
        <div class="hero-zh">${h.zh}</div>
        <div class="hero-name">${h.name}</div>
        <div class="hero-title">${h.title}</div>
        <div class="hero-desc">${h.desc}</div>
        <div class="hero-weapon-tag">${iconImgHtml(h.weapon, 'tag-ico', w.name)}<span>${w.name}</span></div>
        <div class="hero-note">${h.note} · HP ${h.hp}</div>
      `;
      card.addEventListener('click', () => {
        this.cb.onClick();
        this.selectedHero = idx;
        grid.querySelectorAll('.hero-card').forEach((el, j) => el.classList.toggle('selected', j === idx));
      });
      grid.appendChild(card);
    });
  }

  setBackendBadge(name, isWebGPU) {
    const el = $('badge-gpu');
    el.textContent = name;
    el.classList.toggle('webgpu', isWebGPU);
    el.classList.toggle('webgl', !isWebGPU);
  }

  setFps(fps) {
    $('badge-fps').textContent = `${fps} FPS`;
  }

  showScreen(which) {
    $('scr-title').classList.toggle('active', which === 'title');
    $('scr-select').classList.toggle('active', which === 'select');
    const inGame = which === 'game';
    document.body.classList.toggle('in-game', inGame);
    $('hud').classList.toggle('hidden', !inGame);
    $('btn-pause').classList.toggle('hidden', !inGame);
    $('hero-world-hp').classList.toggle('hidden', !inGame);
    $('modal-level').classList.add('hidden');
    $('modal-pause').classList.add('hidden');
    $('modal-over').classList.add('hidden');
    if (!inGame) {
      $('boss-bar-wrap').classList.add('hidden');
    }
  }

  showBanner(txt, isBoss = false) {
    const el = $('banner');
    el.textContent = txt;
    el.className = `banner${isBoss ? ' boss' : ''}`;
    this._bannerTimer = isBoss ? 4.8 : 3.4;
  }

  showLevelModal(opts, level) {
    $('lv-sub').textContent = `LEVEL ${level} · CHOOSE YOUR ART`;
    const grid = $('lv-grid');
    grid.innerHTML = '';
    opts.forEach((o, i) => {
      const btn = document.createElement('button');
      btn.className = 'lv-card';
      const iconId = o.kind === 'heal' ? 'heal' : o.id;
      btn.innerHTML = `
        <div class="lv-seal">${iconImgHtml(iconId, 'lv-ico', o.name)}</div>
        <div class="lv-tag">${o.tag}</div>
        <div class="lv-name">${o.name}</div>
        <div class="lv-desc">${o.desc}</div>
        <div class="lv-key">Press [${i + 1}]</div>
      `;
      btn.addEventListener('click', () => this.cb.onChooseUpgrade(i));
      grid.appendChild(btn);
    });
    $('modal-level').classList.remove('hidden');
  }

  hideLevelModal() {
    $('modal-level').classList.add('hidden');
  }

  setPauseVisible(show) {
    $('modal-pause').classList.toggle('hidden', !show);
  }

  showOver(won, stats) {
    $('over-seal').textContent = won ? '勝' : '沉';
    $('over-title').textContent = won ? 'The Red Dragon Rises' : 'Davy Jones Claims You';
    $('over-sub').textContent = won
      ? 'Black Fang has been cast into the abyss — the South China Sea bows to the Red Dragon!'
      : 'The tide swallowed your ship. Rise again and master stronger coastal arts.';
    $('over-stats').innerHTML = `
      <div class="over-stat"><div class="k">CAPTAIN</div><div class="v">${stats.hero}</div></div>
      <div class="over-stat"><div class="k">VOYAGE TIME</div><div class="v">${fmtTime(stats.time)}</div></div>
      <div class="over-stat"><div class="k">FOES SLAIN</div><div class="v">${stats.kills}</div></div>
      <div class="over-stat"><div class="k">LEVEL REACHED</div><div class="v">Lv. ${stats.level}</div></div>
    `;
    $('modal-over').classList.remove('hidden');
  }

  spawnDmgNumber(sx, sy, val, crit) {
    if (this._dmgNodes.length > 36) return;
    const el = document.createElement('div');
    el.className = `dmg-num${crit ? ' crit' : ''}`;
    el.textContent = crit ? `${val}!` : String(val);
    el.style.left = `${sx}px`;
    el.style.top = `${sy}px`;
    $('dmg-layer').appendChild(el);
    this._dmgNodes.push({ el, x: sx + (Math.random() - 0.5) * 18, y: sy, life: 0.72, maxLife: 0.72 });
  }

  updateWorldHpBar(sx, sy, visible, hpPct) {
    const el = $('hero-world-hp');
    if (!visible) {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');
    el.style.left = `${sx}px`;
    el.style.top = `${sy + 10}px`;
    $('hero-world-hp-fill').style.width = `${Math.max(0, Math.min(100, hpPct * 100)).toFixed(1)}%`;
  }

  updateHud(sim, dt, cameraYaw = 0) {
    const p = sim.player;
    $('hud-time').textContent = fmtTime(sim.time);
    $('hud-kills').textContent = String(sim.kills);
    $('hud-pearls').textContent = String(p.pearls);

    // Top full-width XP bar + Top-right bold LVL X
    const xpPct = Math.min(100, (p.xp / Math.max(1, p.xpNext)) * 100);
    $('xp-fill').style.width = `${xpPct.toFixed(1)}%`;
    $('xp-label').textContent = `LVL ${p.level}`;
    $('hud-hero-tag').textContent = p.hero.zh;

    // Portrait + Stacked Cyan Sea Dash Bar / Crimson HP Bar
    const pSrc = `./sprites/portraits/${p.hero.id}.png`;
    if (!$('hud-portrait').src.endsWith(p.hero.id + '.png')) $('hud-portrait').src = pSrc;

    $('hud-hp-txt').textContent = `${Math.ceil(p.hp)} / ${Math.round(p.maxhp)}`;
    $('hud-hp-fill').style.width = `${Math.max(0, (p.hp / p.maxhp) * 100).toFixed(1)}%`;

    const dashMax = 2.5 * p.st.dashCdMul;
    const dashFrac = p.dashCd <= 0 ? 1 : Math.max(0, 1 - p.dashCd / dashMax);
    $('hud-dash-fill').style.width = `${(dashFrac * 100).toFixed(1)}%`;
    $('hud-dash-txt').textContent = p.dashCd <= 0 ? 'SEA DASH [SPACE]' : `DASH ${p.dashCd.toFixed(1)}s`;

    // Top-center Boss Countdown + Active Objective Pill
    const activeBoss = (sim.boss && !sim.boss.dead) ? sim.boss : ((sim.miniBoss && !sim.miniBoss.dead) ? sim.miniBoss : null);
    const cdEl = $('hud-countdown');
    const cdSub = $('hud-countdown-sub');
    const objWrap = $('hud-objective');
    const objTxt = $('obj-text');

    if (sim.boss && !sim.boss.dead) {
      cdEl.textContent = sim.boss.phase2 ? 'PEARL AWAKENED' : 'TYPHOON DUEL';
      cdEl.className = 'mb-countdown boss';
      cdSub.textContent = 'CAST DOWN BLACK FANG';
      objWrap.className = 'mb-objective boss-live';
      objTxt.textContent = sim.boss.phase2 ? 'Slay Awakened Black Fang' : 'Defeat Black Fang';
    } else if (sim.miniBoss && !sim.miniBoss.dead) {
      cdEl.textContent = 'IMPERIAL DUEL';
      cdEl.className = 'mb-countdown boss';
      cdSub.textContent = 'COMMANDER GUO ENGAGED';
      objWrap.className = 'mb-objective boss-live';
      objTxt.textContent = 'Defeat Commander Guo';
    } else if (!sim.miniBossSpawned && sim.time < BAL.miniBossAt) {
      const rem = BAL.miniBossAt - sim.time;
      cdEl.textContent = fmtCountdown(rem);
      cdEl.className = `mb-countdown${rem < 20 ? ' urgent' : ''}`;
      cdSub.textContent = 'UNTIL COMMANDER GUO';
      objWrap.className = 'mb-objective';
      objTxt.textContent = 'Survive to Commander Guo';
    } else {
      const rem = Math.max(0, BAL.bossAt - sim.time);
      cdEl.textContent = fmtCountdown(rem);
      cdEl.className = `mb-countdown${rem < 25 ? ' urgent' : ''}`;
      cdSub.textContent = 'UNTIL BLACK FANG';
      objWrap.className = 'mb-objective';
      objTxt.textContent = 'Prepare for Black Fang';
    }

    // Active Boss Bar
    const bWrap = $('boss-bar-wrap');
    if (activeBoss) {
      bWrap.classList.remove('hidden');
      $('boss-name').textContent = activeBoss.boss ? '黑牙 · BLACK FANG' : '郭統領 · COMMANDER GUO';
      $('boss-phase').textContent = activeBoss.boss
        ? (activeBoss.phase2 ? 'PHASE II · PEARL OF THE DEEP' : 'PHASE I · PIRATE LORD')
        : 'QING IMPERIAL NAVY';
      const pct = Math.max(0, (activeBoss.hp / activeBoss.maxhp) * 100);
      const bFill = $('boss-fill');
      bFill.style.width = `${pct.toFixed(1)}%`;
      bFill.classList.toggle('phase2', !!activeBoss.phase2);
    } else {
      bWrap.classList.add('hidden');
    }

    // 2-row Megabonk build icons (top-left) + bottom-center medallion dock
    const bKey = p.weapons.map((w) => w.id + w.lvl).join(',') + '|' + p.passives.map((q) => q.id + q.lvl).join(',');
    if (bKey !== this._buildKey) {
      this._buildKey = bKey;
      const wRow = $('hud-weapons-row');
      const pRow = $('hud-passives-row');
      const tray = $('hud-bottom-tray');
      wRow.innerHTML = '';
      pRow.innerHTML = '';
      tray.innerHTML = '';

      for (const w of p.weapons) {
        const d = WEAPONS[w.id];
        const tip = `${d.name} (Lv.${w.lvl}) — ${d.desc}`;
        wRow.insertAdjacentHTML('beforeend', `<div class="mb-slot weapon" data-tip="${tip}">${iconImgHtml(w.id, 'slot-ico', d.name)}<span class="mb-slot-lvl">LVL ${w.lvl}</span></div>`);
        tray.insertAdjacentHTML('beforeend', `<div class="mb-medallion weapon" data-tip="${tip}">${iconImgHtml(w.id, 'med-ico', d.name)}<span class="mb-med-stack">×${w.lvl}</span></div>`);
      }
      for (const ps of p.passives) {
        const d = PASSIVES[ps.id];
        const tip = `${d.name} (Lv.${ps.lvl}) — ${d.desc}`;
        pRow.insertAdjacentHTML('beforeend', `<div class="mb-slot passive" data-tip="${tip}">${iconImgHtml(ps.id, 'slot-ico', d.name)}<span class="mb-slot-lvl">LVL ${ps.lvl}</span></div>`);
        tray.insertAdjacentHTML('beforeend', `<div class="mb-medallion passive" data-tip="${tip}">${iconImgHtml(ps.id, 'med-ico', d.name)}<span class="mb-med-stack">×${ps.lvl}</span></div>`);
      }
    }

    // Live Compass Minimap
    this._drawMinimap(sim, cameraYaw);

    // Banner decay
    if (this._bannerTimer > 0) {
      this._bannerTimer -= dt;
      if (this._bannerTimer <= 0) $('banner').classList.add('hidden');
    }

    // Floating damage numbers
    for (let i = this._dmgNodes.length - 1; i >= 0; i--) {
      const n = this._dmgNodes[i];
      n.life -= dt;
      if (n.life <= 0) {
        n.el.remove();
        this._dmgNodes.splice(i, 1);
        continue;
      }
      n.y -= 36 * dt;
      n.el.style.top = `${n.y}px`;
      n.el.style.opacity = String(Math.min(1, (n.life / n.maxLife) * 1.6));
    }
  }

  _drawMinimap(sim, cameraYaw) {
    const ctx = this._mapCtx;
    if (!ctx) return;
    const W = 148, H = 148, cx = W / 2, cy = H / 2, R = 68;
    const scale = 1.85; // pixels per world unit (shows ~36u radius around player!)
    const p = sim.player;

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    // Clip to radar circle
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    // Dark sea backdrop
    ctx.fillStyle = '#09111f';
    ctx.fillRect(0, 0, W, H);

    // Rotate map relative to camera yaw so "up" on minimap always matches screen-up!
    const cosY = Math.cos(-cameraYaw);
    const sinY = Math.sin(-cameraYaw);
    const toMap = (wx, wz) => {
      const dx = (wx - p.x) * scale;
      const dz = (wz - p.z) * scale;
      return [cx + dx * cosY - dz * sinY, cy + dx * sinY + dz * cosY];
    };

    // Island shoreline circle (world origin 0,0 radius 42)
    const [ix, iy] = toMap(0, 0);
    ctx.beginPath();
    ctx.arc(ix, iy, 42 * scale, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(48, 39, 30, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(72, 200, 190, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Central granite plaza marker
    ctx.beginPath();
    ctx.arc(ix, iy, 12.5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(110, 105, 96, 0.32)';
    ctx.fill();

    // Boss Typhoon Storm Arena Ring
    if (sim.bossArena) {
      const [ax, ay] = toMap(sim.bossArena.x, sim.bossArena.z);
      ctx.beginPath();
      ctx.arc(ax, ay, sim.bossArena.r * scale, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(208, 92, 255, 0.9)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // Important pickups (heal, magnet, gold pearls)
    for (const g of sim.gems) {
      if (g.kind < 2) continue;
      const [gx, gy] = toMap(g.x, g.z);
      ctx.fillStyle = g.kind === 3 ? '#ff6488' : (g.kind === 4 ? '#55c4ff' : '#ffd855');
      ctx.fillRect(gx - 2, gy - 2, 4, 4);
    }

    // Enemies, Elites & Bosses
    let priorityBoss = null;
    for (const e of sim.enemies) {
      if (e.dead) continue;
      const [ex, ey] = toMap(e.x, e.z);
      if (e.boss || e.miniBoss) {
        priorityBoss = e;
        ctx.beginPath();
        ctx.arc(ex, ey, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = e.boss ? (e.phase2 ? '#e066ff' : '#ff3044') : '#ffb838';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (e.def.elite) {
        ctx.beginPath();
        ctx.arc(ex, ey, 3.8, 0, Math.PI * 2);
        ctx.fillStyle = '#48ffa8';
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(255, 76, 86, 0.85)';
        ctx.fillRect(ex - 1.5, ey - 1.5, 3, 3);
      }
    }

    // Player directional chevron at center (cyan-jade like Megabonk!)
    const aimScreen = p.aim - cameraYaw;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(aimScreen + Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fillStyle = '#38f5ff';
    ctx.fill();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();

    // Edge directional indicator chevron toward active Boss if off-radar!
    if (priorityBoss) {
      const [bx, by] = toMap(priorityBoss.x, priorityBoss.z);
      const distPx = Math.hypot(bx - cx, by - cy);
      if (distPx > R - 10) {
        const ang = Math.atan2(by - cy, bx - cx);
        ctx.save();
        ctx.translate(cx + Math.cos(ang) * (R - 8), cy + Math.sin(ang) * (R - 8));
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(6, 0);
        ctx.lineTo(-4, -5);
        ctx.lineTo(-2, 0);
        ctx.lineTo(-4, 5);
        ctx.closePath();
        ctx.fillStyle = priorityBoss.boss ? '#ff3a54' : '#ffc845';
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.restore();

    // Subtle radar crosshair rings & N/E/S/W compass ticks
    ctx.strokeStyle = 'rgba(223, 182, 96, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    const dirs = [
      ['N', -Math.PI / 2],
      ['E', 0],
      ['S', Math.PI / 2],
      ['W', Math.PI],
    ];
    ctx.font = 'bold 10px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [lbl, baseA] of dirs) {
      const a = baseA - cameraYaw;
      const lx = cx + Math.cos(a) * (R - 8);
      const ly = cy + Math.sin(a) * (R - 8);
      ctx.fillStyle = lbl === 'N' ? '#ff6464' : '#f5e6ca';
      ctx.fillText(lbl, lx, ly);
    }
  }

  clearDmgNumbers() {
    for (const n of this._dmgNodes) n.el.remove();
    this._dmgNodes.length = 0;
  }
}
