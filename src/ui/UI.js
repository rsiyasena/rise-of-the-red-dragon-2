import { HEROES, WEAPONS, PASSIVES } from '../game/data.js';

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

    this._wireButtons();
    this._renderHeroCards();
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
        <div class="hero-weapon-tag">${w.ch} ${w.name}</div>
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
    $('hud').classList.toggle('hidden', !inGame);
    $('btn-pause').classList.toggle('hidden', !inGame);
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
      btn.innerHTML = `
        <div class="lv-seal">${o.ch}</div>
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

  updateHud(sim, dt) {
    const p = sim.player;
    $('hud-time').textContent = fmtTime(sim.time);
    $('hud-kills').textContent = String(sim.kills);
    $('hud-pearls').textContent = String(p.pearls);

    const xpPct = Math.min(100, (p.xp / Math.max(1, p.xpNext)) * 100);
    $('xp-fill').style.width = `${xpPct.toFixed(1)}%`;
    $('xp-label').textContent = `Lv. ${p.level}`;

    $('hud-hero-name').textContent = `${p.hero.zh} ${p.hero.name}`;
    $('hud-hp-txt').textContent = `${Math.ceil(p.hp)} / ${Math.round(p.maxhp)}`;
    $('hud-hp-fill').style.width = `${Math.max(0, (p.hp / p.maxhp) * 100).toFixed(1)}%`;
    const pSrc = `./sprites/portraits/${p.hero.id}.png`;
    if (!$('hud-portrait').src.endsWith(p.hero.id + '.png')) $('hud-portrait').src = pSrc;

    const dashReady = p.dashCd <= 0 ? 100 : Math.max(0, (1 - p.dashCd / (2.5 * p.st.dashCdMul)) * 100);
    $('hud-dash-fill').style.width = `${dashReady.toFixed(1)}%`;

    // Active Boss Bar (Black Fang takes priority, else Commander Guo)
    const activeBoss = (sim.boss && !sim.boss.dead) ? sim.boss : ((sim.miniBoss && !sim.miniBoss.dead) ? sim.miniBoss : null);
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

    // Build slots (rebuild only when changed)
    const bKey = p.weapons.map((w) => w.id + w.lvl).join(',') + '|' + p.passives.map((q) => q.id + q.lvl).join(',');
    if (bKey !== this._buildKey) {
      this._buildKey = bKey;
      const host = $('hud-build');
      host.innerHTML = '';
      for (const w of p.weapons) {
        const d = WEAPONS[w.id];
        host.insertAdjacentHTML('beforeend', `<div class="build-slot weapon" title="${d.name}"><div class="build-ch">${d.ch}</div><div class="build-lvl">${w.lvl}</div></div>`);
      }
      for (const ps of p.passives) {
        const d = PASSIVES[ps.id];
        host.insertAdjacentHTML('beforeend', `<div class="build-slot passive" title="${d.name}"><div class="build-ch">${d.ch}</div><div class="build-lvl">${ps.lvl}</div></div>`);
      }
    }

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

  clearDmgNumbers() {
    for (const n of this._dmgNodes) n.el.remove();
    this._dmgNodes.length = 0;
  }
}
