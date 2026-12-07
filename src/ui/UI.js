import { HEROES, WEAPONS, PASSIVES } from '../game/data.js';
import { getIslandShoreRadius } from '../engine/world/DioramaWorld.js';
import { getIconUrl, iconImgHtml } from './IconBank.js';

const $ = (id) => document.getElementById(id);

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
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
    this._padConnected = false;
    this._usingPad = false;
    this._menuCtx = null;
    this._menuIdx = 0;
    this._selectRow = 0; // 0 = hero cards, 1 = action buttons
    this._selectBtnIdx = 1; // default Set Sail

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
    $('btn-jump-leviathan').addEventListener('click', () => {
      this.cb.onClick();
      this.cb.onJumpBoss('leviathan');
    });
    $('btn-jump-ironclad').addEventListener('click', () => {
      this.cb.onClick();
      this.cb.onJumpBoss('ironclad');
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
    this._bannerTimer = isBoss ? 2.6 : 2.4;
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
    $('over-title').textContent = won ? 'The Red Dragon Rises' : 'Swallowed by the Dragon’s Tide';
    $('over-sub').textContent = won
      ? 'Black Fang has been cast into the abyss — the South China Sea bows to the Red Dragon!'
      : 'The South China Sea claims another captain. Rise again and master stronger coastal arts.';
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
    const showPadHints = this._padConnected || this._usingPad;
    const dashPrompt = showPadHints ? 'SEA DASH [A / RB]' : 'SEA DASH [SPACE]';
    $('hud-dash-txt').textContent = p.dashCd <= 0 ? dashPrompt : `DASH ${p.dashCd.toFixed(1)}s`;

    // Top-center Voyage Storm Watch Timer + Active Objective Pill (no boss-timer spoilers!)
    const activeBoss = (sim.boss && !sim.boss.dead) ? sim.boss : ((sim.miniBoss && !sim.miniBoss.dead) ? sim.miniBoss : null);
    const cdEl = $('hud-countdown');
    const cdSub = $('hud-countdown-sub');
    const objWrap = $('hud-objective');
    const objTxt = $('obj-text');

    if (sim.boss && !sim.boss.dead) {
      cdEl.textContent = sim.boss.phase2 ? 'PEARL AWAKENED' : 'TYPHOON ABYSS';
      cdEl.className = 'mb-countdown boss';
      cdSub.textContent = 'CAST DOWN BLACK FANG';
      objWrap.classList.add('hidden');
    } else if (sim.miniBoss && !sim.miniBoss.dead) {
      cdEl.textContent = sim.miniBoss.def.duelLabel || 'IMPERIAL SIEGE';
      cdEl.className = 'mb-countdown boss';
      cdSub.textContent = `${sim.miniBoss.def.name.toUpperCase()} ENGAGED`;
      objWrap.classList.add('hidden');
    } else {
      cdEl.textContent = fmtTime(sim.time);
      cdEl.className = 'mb-countdown';
      objWrap.className = 'mb-objective';
      if (sim.time < 180) {
        cdSub.textContent = 'DRAGON’S COVE · FIRST WATCH';
        objTxt.textContent = 'Hold Dragon’s Cove';
      } else if (sim.time < 420) {
        cdSub.textContent = 'THE TIDE TURNS DARK';
        objTxt.textContent = 'Weather the Rising Assault';
      } else if (sim.time < 660) {
        cdSub.textContent = 'DEEP REEF MAELSTROM';
        objTxt.textContent = 'Endure the Abyssal Surge';
      } else {
        cdSub.textContent = 'EYE OF THE RED DRAGON';
        objTxt.textContent = 'Survive the Final Storm';
      }
    }

    // Active Boss Bar (themed across all 4 Colossal Bosses!)
    const bWrap = $('boss-bar-wrap');
    if (activeBoss) {
      bWrap.classList.remove('hidden');
      $('boss-name').textContent = activeBoss.def.titleZh || activeBoss.def.name;
      $('boss-phase').textContent = activeBoss.boss
        ? (activeBoss.phase2 ? 'PHASE II · PEARL OF THE DEEP' : 'PHASE I · PIRATE LORD')
        : (activeBoss.def.sub || 'CHAMPION OF THE SEA');
      const pct = Math.max(0, (activeBoss.hp / activeBoss.maxhp) * 100);
      const bFill = $('boss-fill');
      bFill.style.width = `${pct.toFixed(1)}%`;
      bFill.className = `boss-fill${activeBoss.phase2 ? ' phase2' : (activeBoss.def.bossKind ? ' boss-' + activeBoss.def.bossKind : '')}`;
    } else {
      bWrap.classList.add('hidden');
    }

    // Single crisp bottom-center Megabonk Medallion Dock (no duplicate top-left build list!)
    const bKey = p.weapons.map((w) => w.id + w.lvl).join(',') + '|' + p.passives.map((q) => q.id + q.lvl).join(',');
    if (bKey !== this._buildKey) {
      this._buildKey = bKey;
      const tray = $('hud-bottom-tray');
      tray.innerHTML = '';

      for (const w of p.weapons) {
        const d = WEAPONS[w.id];
        const tip = `${d.name} (Lv.${w.lvl}) — ${d.desc}`;
        tray.insertAdjacentHTML('beforeend', `<div class="mb-medallion weapon" data-tip="${tip}">${iconImgHtml(w.id, 'med-ico', d.name)}<span class="mb-med-stack">Lv${w.lvl}</span></div>`);
      }
      for (const ps of p.passives) {
        const d = PASSIVES[ps.id];
        const tip = `${d.name} (Lv.${ps.lvl}) — ${d.desc}`;
        tray.insertAdjacentHTML('beforeend', `<div class="mb-medallion passive" data-tip="${tip}">${iconImgHtml(ps.id, 'med-ico', d.name)}<span class="mb-med-stack">Lv${ps.lvl}</span></div>`);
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
    const scale = 1.15; // pixels per world unit (shows ~58u radius across the 104u multi-district island!)
    const p = sim.player;

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    // Clip to radar circle
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    // Dark sea backdrop
    ctx.fillStyle = '#081222';
    ctx.fillRect(0, 0, W, H);

    // Rotate map relative to camera yaw so "up" on minimap always matches screen-up!
    const cosY = Math.cos(-cameraYaw);
    const sinY = Math.sin(-cameraYaw);
    const toMap = (wx, wz) => {
      const dx = (wx - p.x) * scale;
      const dz = (wz - p.z) * scale;
      return [cx + dx * cosY - dz * sinY, cy + dx * sinY + dz * cosY];
    };

    // Sculpted organic 104u island coastline polygon
    ctx.beginPath();
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const sr = getIslandShoreRadius(a);
      const [sx, sy] = toMap(Math.cos(a) * sr, Math.sin(a) * sr);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(42, 62, 42, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(84, 212, 198, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 4 Cardinal Stone Roads connecting the districts
    ctx.strokeStyle = 'rgba(132, 126, 114, 0.45)';
    ctx.lineWidth = 4;
    const drawSeg = (x0, z0, x1, z1) => {
      const [ax, ay] = toMap(x0, z0);
      const [bx, by] = toMap(x1, z1);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    };
    drawSeg(0, -66, 0, 96);
    drawSeg(-68, -4, 48, -4);

    // Twin Southern Pirate Piers
    ctx.strokeStyle = 'rgba(156, 110, 68, 0.8)';
    ctx.lineWidth = 4;
    drawSeg(-12, 95, -12, 120);
    drawSeg(12, 95, 12, 120);

    // Central Dragon Altar Plaza
    const [ix, iy] = toMap(0, 0);
    ctx.beginPath();
    ctx.arc(ix, iy, 15 * scale, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(128, 124, 114, 0.52)';
    ctx.fill();

    // Eastern Sacred Jade Lotus Pond
    const [lpx, lpy] = toMap(58, -6);
    ctx.beginPath();
    ctx.arc(lpx, lpy, 12.2 * scale, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(34, 154, 148, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(196, 56, 60, 0.85)';
    ctx.lineWidth = 2.5;
    drawSeg(45, -6, 71, -6);

    // Northern Pagoda Shrine & Western Sea-Fortress district markers
    const [shx, shy] = toMap(0, -68);
    ctx.fillStyle = 'rgba(208, 62, 68, 0.8)';
    ctx.fillRect(shx - 5, shy - 4, 10, 8);
    const [fx, fy] = toMap(-68, -10);
    ctx.fillStyle = 'rgba(138, 142, 156, 0.78)';
    ctx.beginPath(); ctx.arc(fx, fy, 5, 0, Math.PI * 2); ctx.fill();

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

  /** Sync controller indicator pill & dynamic prompt labels whenever a controller is attached */
  setGamepadState(connected, usingGamepad) {
    this._padConnected = connected;
    this._usingPad = usingGamepad;
    const showPad = connected || usingGamepad;
    document.body.classList.toggle('pad-connected', connected);
    document.body.classList.toggle('using-gamepad', usingGamepad);
    const chip = $('badge-pad');
    if (chip) {
      chip.classList.toggle('hidden', !connected);
      chip.classList.toggle('active', usingGamepad);
    }
    const btnPause = $('btn-pause');
    if (btnPause) {
      btnPause.textContent = showPad ? 'START' : '休';
      btnPause.title = showPad ? 'Pause (Start / Esc)' : 'Pause (Esc)';
    }
    const lvHint = $('lv-hint');
    if (lvHint) {
      lvHint.innerHTML = showPad
        ? '<kbd class="gp-btn">D-PAD</kbd> / <kbd class="gp-btn">LB·RB</kbd> Choose Scroll &nbsp;·&nbsp; <kbd class="gp-btn a">A</kbd> Confirm'
        : 'Press 1, 2, or 3 · or click a scroll';
    }
  }

  getActiveMenuContext() {
    if (!$('modal-how').classList.contains('hidden')) return 'how';
    if (!$('modal-over').classList.contains('hidden')) return 'over';
    if (!$('modal-level').classList.contains('hidden')) return 'level';
    if (!$('modal-pause').classList.contains('hidden')) return 'pause';
    if ($('scr-select').classList.contains('active')) return 'select';
    if ($('scr-title').classList.contains('active')) return 'title';
    return null;
  }

  _clearFocusRing() {
    document.querySelectorAll('.gp-focus').forEach((el) => el.classList.remove('gp-focus'));
  }

  _setFocusEl(el) {
    this._clearFocusRing();
    if (!el) return;
    el.classList.add('gp-focus');
    if (this._usingPad) {
      el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }

  _syncHeroSelection(idx) {
    const len = HEROES.length;
    this.selectedHero = ((idx % len) + len) % len;
    const grid = $('hero-grid');
    if (!grid) return;
    grid.querySelectorAll('.hero-card').forEach((el, j) => {
      el.classList.toggle('selected', j === this.selectedHero);
    });
  }

  _refreshMenuFocus(ctx) {
    if (!ctx) {
      this._clearFocusRing();
      return;
    }
    if (ctx === 'how') {
      this._setFocusEl($('btn-how-close'));
    } else if (ctx === 'title') {
      const ids = ['btn-start-voyage', 'btn-how'];
      this._setFocusEl($(ids[this._menuIdx % ids.length]));
    } else if (ctx === 'select') {
      if (this._selectRow === 0) {
        const cards = $('hero-grid')?.querySelectorAll('.hero-card');
        this._setFocusEl(cards?.[this.selectedHero] || null);
      } else {
        const ids = ['btn-select-back', 'btn-sail-now'];
        this._setFocusEl($(ids[this._selectBtnIdx % ids.length]));
      }
    } else if (ctx === 'level') {
      const cards = Array.from($('lv-grid')?.querySelectorAll('.lv-card') || []);
      if (cards.length > 0) {
        this._menuIdx = ((this._menuIdx % cards.length) + cards.length) % cards.length;
        this._setFocusEl(cards[this._menuIdx]);
        cards.forEach((c, i) => {
          const k = c.querySelector('.lv-key');
          const showPad = this._padConnected || this._usingPad;
          if (k) k.textContent = showPad ? (i === this._menuIdx ? 'Press [A]' : `Scroll ${i + 1}`) : `Press [${i + 1}]`;
        });
      }
    } else if (ctx === 'pause') {
      const ids = ['btn-resume', 'btn-toggle-dof', 'btn-jump-guo', 'btn-jump-leviathan', 'btn-jump-ironclad', 'btn-jump-boss', 'btn-quit'];
      this._setFocusEl($(ids[this._menuIdx % ids.length]));
    } else if (ctx === 'over') {
      const ids = ['btn-retry', 'btn-over-chars'];
      this._setFocusEl($(ids[this._menuIdx % ids.length]));
    }
  }

  /**
   * End-to-end gamepad menu controller across Title, Hero Select, How-To, Level-Up, Pause & Over.
   * Returns true while a menu is open so gameplay inputs stay isolated.
   */
  handleGamepadMenu(input) {
    const ctx = this.getActiveMenuContext();
    if (!ctx) {
      if (this._menuCtx !== null) {
        this._menuCtx = null;
        this._clearFocusRing();
      }
      return false;
    }

    if (ctx !== this._menuCtx) {
      this._menuCtx = ctx;
      this._menuIdx = 0;
      this._selectRow = 0;
      this._selectBtnIdx = 1;
      this._refreshMenuFocus(ctx);
    }

    const nav = input.getMenuNav();
    const moved = nav.x !== 0 || nav.y !== 0 || nav.lb || nav.rb;
    const tick = () => {
      this.cb.onClick();
      input.rumble(0.0, 0.14, 26);
    };

    if (ctx === 'how') {
      if (nav.confirm || nav.back || nav.start) {
        $('btn-how-close').click();
      }
    } else if (ctx === 'title') {
      if (nav.x !== 0 || nav.y !== 0 || nav.lb || nav.rb) {
        this._menuIdx = (this._menuIdx + 1) % 2;
        tick();
      }
      if (nav.confirm) {
        const ids = ['btn-start-voyage', 'btn-how'];
        $(ids[this._menuIdx]).click();
      } else if (nav.start) {
        $('btn-start-voyage').click();
      }
    } else if (ctx === 'select') {
      if (this._selectRow === 0) {
        const delta = nav.x !== 0 ? nav.x : (nav.rb ? 1 : (nav.lb ? -1 : 0));
        if (delta !== 0) {
          this._syncHeroSelection(this.selectedHero + delta);
          tick();
        } else if (nav.y > 0) {
          this._selectRow = 1;
          this._selectBtnIdx = 1; // Set Sail
          tick();
        }
        if (nav.confirm || nav.start) {
          input.suppressDash(0.28);
          $('btn-sail-now').click();
        } else if (nav.back) {
          $('btn-select-back').click();
        }
      } else {
        if (nav.x !== 0 || nav.lb || nav.rb) {
          this._selectBtnIdx = (this._selectBtnIdx + 1) % 2;
          tick();
        } else if (nav.y < 0) {
          this._selectRow = 0;
          tick();
        }
        if (nav.confirm) {
          if (this._selectBtnIdx === 1) input.suppressDash(0.28);
          $(this._selectBtnIdx === 0 ? 'btn-select-back' : 'btn-sail-now').click();
        } else if (nav.start) {
          input.suppressDash(0.28);
          $('btn-sail-now').click();
        } else if (nav.back) {
          $('btn-select-back').click();
        }
      }
    } else if (ctx === 'level') {
      const cards = Array.from($('lv-grid')?.querySelectorAll('.lv-card') || []);
      if (cards.length > 0) {
        const delta = nav.x !== 0 ? nav.x : (nav.y !== 0 ? nav.y : (nav.rb ? 1 : (nav.lb ? -1 : 0)));
        if (delta !== 0) {
          this._menuIdx = ((this._menuIdx + delta) % cards.length + cards.length) % cards.length;
          tick();
        }
        if (nav.confirm) {
          input.suppressDash(0.28);
          input.rumble(0.18, 0.45, 70);
          cards[this._menuIdx]?.click();
        }
      }
    } else if (ctx === 'pause') {
      const ids = ['btn-resume', 'btn-toggle-dof', 'btn-jump-guo', 'btn-jump-leviathan', 'btn-jump-ironclad', 'btn-jump-boss', 'btn-quit'];
      if (nav.y > 0) {
        this._menuIdx = this._menuIdx === 0 ? 1
          : this._menuIdx === 1 ? 2
            : this._menuIdx === 2 ? 4
              : this._menuIdx === 3 ? 5
                : this._menuIdx <= 5 ? 6 : 0;
        tick();
      } else if (nav.y < 0) {
        this._menuIdx = this._menuIdx === 0 ? 6
          : this._menuIdx === 1 ? 0
            : this._menuIdx <= 3 ? 1
              : this._menuIdx === 4 ? 2
                : this._menuIdx === 5 ? 3 : 4;
        tick();
      } else if (nav.x !== 0) {
        if (this._menuIdx === 2 || this._menuIdx === 3) { this._menuIdx = this._menuIdx === 2 ? 3 : 2; tick(); }
        else if (this._menuIdx === 4 || this._menuIdx === 5) { this._menuIdx = this._menuIdx === 4 ? 5 : 4; tick(); }
      }
      if (nav.confirm) {
        input.suppressDash(0.28);
        $(ids[this._menuIdx]).click();
      } else if (nav.back || nav.start) {
        input.suppressDash(0.28);
        $('btn-resume').click();
      }
    } else if (ctx === 'over') {
      if (nav.x !== 0 || nav.y !== 0 || nav.lb || nav.rb) {
        this._menuIdx = (this._menuIdx + 1) % 2;
        tick();
      }
      if (nav.confirm || nav.start) {
        input.suppressDash(0.28);
        $(this._menuIdx === 0 ? 'btn-retry' : 'btn-over-chars').click();
      } else if (nav.back) {
        $('btn-over-chars').click();
      }
    }

    if (moved || this._usingPad || this._padConnected) {
      this._refreshMenuFocus(this.getActiveMenuContext());
    }
    return true;
  }
}
