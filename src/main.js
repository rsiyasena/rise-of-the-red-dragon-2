import './ui/style.css';
import { Input } from './engine/core/Input.js';
import { AudioSystem } from './engine/audio/AudioSystem.js';
import { GameSim } from './game/GameSim.js';
import { GameUI } from './ui/UI.js';
import { StackAtlas, STACK_MOODS } from './stack/StackAtlas.js';
import { StackWorld } from './stack/StackWorld.js';
import { StackRenderer } from './stack/StackRenderer.js';

async function boot() {
  const viewport = document.getElementById('viewport');
  const input = new Input(window);
  const audio = new AudioSystem();

  // Load all 34 genuine horizontal slice-strip stacks & build Dragon's Cove
  const atlas = new StackAtlas();
  await atlas.preload('./stacks');
  const world = new StackWorld();
  const renderer = new StackRenderer(viewport, atlas, world);

  const sim = new GameSim(0, (x, z, r) => world.resolvePosition(x, z, r));
  let mode = 'title'; // 'title' | 'playing'

  function startRun(heroIdx) {
    audio.startMusic();
    audio.setMusicDuck(false);
    audio.setBossIntensity(false);
    renderer.clearFX();
    ui.clearDmgNumbers();

    sim.reset(heroIdx);
    world.setBossArena(null);
    renderer.setBossFraming(false);
    renderer.camYaw = 0;
    renderer.camYawTarget = 0;
    renderer.camX = sim.player.x;
    renderer.camZ = sim.player.z;

    mode = 'playing';
    input.suppressDash(0.28);
    ui.showScreen('game');
    ui.setPauseVisible(false);
    ui.hideLevelModal();
  }

  const ui = new GameUI({
    onClick: () => { audio.unlock(); audio.play('ui_click', { vol: 0.7 }); },
    onStartGame: (heroIdx) => startRun(heroIdx),
    onToggleMute: () => audio.toggleMute(),
    onTogglePause: () => {
      if (mode !== 'playing' || sim.over || sim.player.choosing) return;
      sim.paused = !sim.paused;
      ui.setPauseVisible(sim.paused);
      audio.setMusicDuck(sim.paused);
    },
    onToggleDof: () => {
      renderer.outline = !renderer.outline;
      syncDemoBar();
      const btn = document.getElementById('btn-toggle-dof');
      if (btn) btn.textContent = `1px Pixel Outline: ${renderer.outline ? 'ON' : 'OFF'}`;
      return renderer.outline;
    },
    onChooseUpgrade: (idx) => {
      sim.chooseUpgrade(idx);
      if (!sim.player.choosing) {
        ui.hideLevelModal();
        audio.setMusicDuck(false);
      }
    },
    onJumpBoss: (kind) => {
      if (mode !== 'playing') return;
      sim.paused = false;
      ui.setPauseVisible(false);
      audio.setMusicDuck(false);
      sim.jumpToBoss(kind);
    },
    onQuitToTitle: () => {
      mode = 'title';
      sim.paused = false;
      renderer.clearFX();
      world.setBossArena(null);
      ui.showScreen('title');
      audio.setMusicDuck(true);
    },
  });

  ui.setBackendBadge('SPRITE-STACK', true);
  ui.showScreen('title');

  // Wire Sprite-Stacking Demo Controls Bar (bottom-left)
  const sdbToggle = document.getElementById('sdb-toggle');
  const sdbBody = document.getElementById('sdb-body');
  const sdbOrbit = document.getElementById('sdb-orbit');
  const sdbMood = document.getElementById('sdb-mood');
  const sdbSpacing = document.getElementById('sdb-spacing');
  const sdbSpacingOut = document.getElementById('sdb-spacing-out');
  const sdbSquash = document.getElementById('sdb-squash');
  const sdbSquashOut = document.getElementById('sdb-squash-out');
  const sdbOutline = document.getElementById('sdb-outline');
  const sdbShadow = document.getElementById('sdb-shadow');
  const sdbTour = document.getElementById('sdb-tour');
  const tourStops = [
    { name: 'Plaza', x: 0, z: 6, yaw: 0.42 },
    { name: 'Pagoda', x: 0, z: -55, yaw: 0.58 },
    { name: 'Harbor', x: -8, z: 102, yaw: -0.28 },
    { name: 'Pond', x: 46, z: -6, yaw: 0.72 },
    { name: 'Fort', x: -58, z: -8, yaw: -0.55 },
  ];
  let tourIdx = 0;

  function syncDemoBar() {
    if (sdbOrbit) {
      sdbOrbit.textContent = `360° Orbit: ${renderer.autoOrbit ? 'ON' : 'OFF'}`;
      sdbOrbit.classList.toggle('active', renderer.autoOrbit);
    }
    if (sdbMood) {
      const lbl = renderer.moodOverride === null ? 'Auto' : STACK_MOODS[renderer.moodOverride].name.split(' ')[0];
      sdbMood.textContent = `Mood: ${lbl}`;
      sdbMood.classList.toggle('active', renderer.moodOverride !== null);
    }
    if (sdbSpacing) sdbSpacing.value = String(renderer.spacing);
    if (sdbSpacingOut) sdbSpacingOut.textContent = `${renderer.spacing.toFixed(1)}x`;
    if (sdbSquash) sdbSquash.value = String(renderer.squash);
    if (sdbSquashOut) sdbSquashOut.textContent = renderer.squash.toFixed(2);
    if (sdbOutline) sdbOutline.classList.toggle('active', renderer.outline);
    if (sdbShadow) sdbShadow.classList.toggle('active', renderer.shadow);
  }

  sdbToggle?.addEventListener('click', () => {
    const c = sdbBody.classList.toggle('collapsed');
    sdbToggle.textContent = c ? '▸' : '▾';
  });
  sdbOrbit?.addEventListener('click', () => {
    renderer.autoOrbit = !renderer.autoOrbit;
    syncDemoBar();
  });
  sdbMood?.addEventListener('click', () => {
    if (renderer.moodOverride === null) renderer.moodOverride = 0;
    else if (renderer.moodOverride + 1 < STACK_MOODS.length) renderer.moodOverride += 1;
    else renderer.moodOverride = null;
    syncDemoBar();
  });
  sdbSpacing?.addEventListener('input', () => {
    renderer.spacing = parseFloat(sdbSpacing.value);
    syncDemoBar();
  });
  sdbSquash?.addEventListener('input', () => {
    renderer.squash = parseFloat(sdbSquash.value);
    syncDemoBar();
  });
  sdbOutline?.addEventListener('click', () => {
    renderer.outline = !renderer.outline;
    syncDemoBar();
  });
  sdbShadow?.addEventListener('click', () => {
    renderer.shadow = !renderer.shadow;
    syncDemoBar();
  });
  sdbTour?.addEventListener('click', () => {
    tourIdx = (tourIdx + 1) % tourStops.length;
    const stop = tourStops[tourIdx];
    sim.player.x = stop.x;
    sim.player.z = stop.z;
    renderer.camX = stop.x;
    renderer.camZ = stop.z;
    renderer.camYawTarget = stop.yaw;
    sdbTour.textContent = `Warp: ${stop.name}`;
  });
  syncDemoBar();

  // Floating multi-touch virtual joystick + right-thumb Sea Dash button for phones & tablets
  const stickEl = document.getElementById('touch-stick');
  const knobEl = document.getElementById('touch-knob');
  const touchDashBtn = document.getElementById('btn-touch-dash');
  const touchDashLbl = document.getElementById('touch-dash-lbl');
  let touchMode = false;
  let touchId = null, stickOx = 0, stickOy = 0;
  let touchDashQueued = false;

  const syncTouchDashUi = () => {
    const show = touchMode && mode === 'playing' && !sim.paused && !sim.player.choosing && !sim.over;
    touchDashBtn.classList.toggle('hidden', !show);
    if (show) {
      const cd = sim.player.dashCd;
      touchDashBtn.classList.toggle('cooling', cd > 0);
      touchDashLbl.textContent = cd > 0 ? `${cd.toFixed(1)}s` : 'DASH';
    }
  };

  touchDashBtn.addEventListener('touchstart', (e) => {
    e.preventDefault();
    e.stopPropagation();
    touchMode = true;
    audio.unlock();
    if (mode === 'playing' && !sim.paused && !sim.player.choosing) touchDashQueued = true;
  }, { passive: false });

  viewport.addEventListener('touchstart', (e) => {
    touchMode = true;
    audio.unlock();
    if (mode !== 'playing' || sim.paused || sim.player.choosing) return;
    if (touchId !== null) return;
    const t = e.changedTouches[0];
    touchId = t.identifier;
    stickOx = t.clientX;
    stickOy = t.clientY;
    stickEl.style.left = `${stickOx}px`;
    stickEl.style.top = `${stickOy}px`;
    stickEl.classList.remove('hidden');
  }, { passive: true });

  viewport.addEventListener('touchmove', (e) => {
    if (touchId === null) return;
    if (mode === 'playing' && !sim.paused && !sim.player.choosing) e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier !== touchId) continue;
      const dx = t.clientX - stickOx;
      const dy = t.clientY - stickOy;
      const d = Math.hypot(dx, dy);
      const maxR = 46;
      const cl = Math.min(d, maxR);
      const nx = d > 6 ? (dx / d) * (cl / maxR) : 0;
      const ny = d > 6 ? (dy / d) * (cl / maxR) : 0;
      knobEl.style.transform = `translate(${nx * 28}px, ${ny * 28}px)`;
      input.touchVec.x = nx;
      input.touchVec.y = ny;
    }
  }, { passive: false });

  const endTouch = (e) => {
    if (touchId === null) return;
    let ended = false;
    for (const t of e.changedTouches) {
      if (t.identifier === touchId) { ended = true; break; }
    }
    if (!ended) return;
    touchId = null;
    input.touchVec.x = 0;
    input.touchVec.y = 0;
    knobEl.style.transform = 'translate(0, 0)';
    stickEl.classList.add('hidden');
  };
  viewport.addEventListener('touchend', endTouch, { passive: true });
  viewport.addEventListener('touchcancel', endTouch, { passive: true });

  function handleSimEvents(events) {
    for (const ev of events) {
      switch (ev.type) {
        case 'sfx':
          audio.play(ev.name, { vol: ev.vol ?? 0.8, throttleMs: ev.throttleMs ?? 55, rate: ev.rate ?? 1.0 });
          if (ev.name === 'player_hurt') input.rumble(0.68, 0.35, 165);
          else if (ev.name === 'dash') input.rumble(0.14, 0.42, 75);
          break;
        case 'banner':
          ui.showBanner(ev.txt, ev.boss);
          break;
        case 'slash':
          renderer.spawnSlash(ev.x, ev.z, ev.ang, ev.r, ev.arc, ev.color, ev.dur, ev.isWave);
          break;
        case 'fireExplosion':
          renderer.spawnFireExplosion(ev.x, ev.z, ev.r);
          break;
        case 'seismicSlam':
          renderer.spawnSeismicSlam(ev.x, ev.z, ev.r, ev.color);
          break;
        case 'firePillar':
          renderer.spawnFirePillar(ev.x, ev.z, ev.scale);
          break;
        case 'dashCyclone':
          renderer.spawnDashCyclone(ev.x, ev.z, ev.color);
          break;
        case 'sigil':
          renderer.spawnSigil(ev.x, ev.z, ev.size, ev.color, ev.dur);
          break;
        case 'hitEffect':
          renderer.spawnHitEffect(ev.x, ev.y, ev.z, { crit: ev.crit, kx: ev.kx, kz: ev.kz });
          break;
        case 'deathEffect':
          renderer.spawnDeathEffect(ev.x, ev.z, { boss: ev.boss, miniBoss: ev.miniBoss, elite: ev.elite });
          break;
        case 'ring':
          renderer.spawnRing(ev.x, ev.z, ev.maxR, ev.color, ev.duration);
          break;
        case 'lightning':
          renderer.spawnLightning(ev.x, ev.z);
          break;
        case 'levelPillar':
          renderer.spawnLevelPillar(ev.x, ev.z);
          break;
        case 'burst':
          renderer.burst(ev.x, ev.y, ev.z, ev.color, ev.count, ev.speed);
          break;
        case 'shake':
          renderer.shake(ev.intensity, ev.duration);
          if (ev.intensity >= 0.42) {
            input.rumble(Math.min(0.85, ev.intensity * 0.72), Math.min(0.6, ev.intensity * 0.45), Math.round((ev.duration || 0.2) * 520));
          }
          break;
        case 'stormFlash':
          renderer.stormFlash = Math.max(renderer.stormFlash, ev.amount);
          break;
        case 'dmgText': {
          const sp = renderer.worldToScreen(ev.x, ev.y, ev.z);
          if (sp.visible) ui.spawnDmgNumber(sp.x, sp.y, ev.val, ev.crit);
          break;
        }
        case 'levelup':
          audio.setMusicDuck(true);
          input.rumble(0.22, 0.55, 140);
          ui.showLevelModal(ev.opts, ev.level);
          break;
        case 'over':
          audio.setMusicDuck(true);
          audio.setBossIntensity(false);
          ui.showOver(ev.won, ev.stats);
          break;
      }
    }
  }

  // Smooth rAF game loop with FPS tracking
  let lastT = performance.now();
  let elapsed = 0;
  let fpsFrames = 0;
  let fpsTimer = 0;
  let currentFps = 60;

  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;
    elapsed += dt;
    fpsFrames++;
    fpsTimer += dt;
    if (fpsTimer >= 0.35) {
      currentFps = Math.round(fpsFrames / fpsTimer);
      fpsFrames = 0;
      fpsTimer = 0;
      ui.setFps(currentFps);
    }

    input.pollGamepad(dt);
    ui.setGamepadState(input.gamepadConnected, input.usingGamepad);

    if (input.wasPressed('KeyM') || input.wasGamepadPressed('select')) {
      const muted = audio.toggleMute();
      document.getElementById('btn-mute').textContent = muted ? '音 OFF' : '音 ON';
    }

    if (mode === 'title') {
      touchDashBtn.classList.add('hidden');
      ui.handleGamepadMenu(input);
      renderer.moodIdx = 0;
      renderer.update(dt, elapsed, null, { mode, sim, menuOpen: true });
      renderer.render(sim, mode, elapsed);
      input.endFrame();
      return;
    }

    const menuOpen = ui.handleGamepadMenu(input);

    if (!menuOpen && (input.wasPressed('Escape') || input.wasGamepadPressed('start')) && !sim.over && !sim.player.choosing) {
      sim.paused = true;
      ui.setPauseVisible(true);
      audio.setMusicDuck(true);
    } else if (menuOpen && input.wasPressed('Escape') && sim.paused && !sim.over && !sim.player.choosing) {
      sim.paused = false;
      ui.setPauseVisible(false);
      audio.setMusicDuck(false);
    }
    if (sim.player.choosing) {
      if (input.wasPressed('Digit1')) { sim.chooseUpgrade(0); if (!sim.player.choosing) { ui.hideLevelModal(); audio.setMusicDuck(false); } }
      else if (input.wasPressed('Digit2')) { sim.chooseUpgrade(1); if (!sim.player.choosing) { ui.hideLevelModal(); audio.setMusicDuck(false); } }
      else if (input.wasPressed('Digit3')) { sim.chooseUpgrade(2); if (!sim.player.choosing) { ui.hideLevelModal(); audio.setMusicDuck(false); } }
    }

    // Camera-relative movement on XZ ground plane (works seamlessly at ANY 360° camera angle!)
    const mv = input.getMoveVector();
    const basis = renderer.getMoveBasis();
    const worldMoveX = mv.x * basis.rightX + mv.y * basis.downX;
    const worldMoveZ = mv.x * basis.rightZ + mv.y * basis.downZ;

    const wantDash = input.wasPressed('Space') || input.wasPressed('ShiftLeft') || input.wasPressed('ShiftRight') || input.pollGamepadDash() || touchDashQueued;
    touchDashQueued = false;
    if (!menuOpen && wantDash && !sim.paused && !sim.player.choosing) {
      sim.triggerDash(worldMoveX, worldMoveZ);
    }
    syncTouchDashUi();

    const simEvents = sim.step(dt, worldMoveX, worldMoveZ);
    handleSimEvents(simEvents);

    // Sync voyage & boss atmospheric lighting mood
    const activeBoss = (sim.boss && !sim.boss.dead) ? sim.boss : ((sim.miniBoss && !sim.miniBoss.dead) ? sim.miniBoss : null);
    const inBoss = !!activeBoss;
    const bossKind = activeBoss?.def.bossKind || null;
    if (activeBoss && activeBoss.def.mood !== undefined) {
      renderer.moodIdx = activeBoss.def.mood;
    } else if (sim.time < 180) {
      renderer.moodIdx = 0; // Golden Day
    } else if (sim.time < 420) {
      renderer.moodIdx = 1; // Imperial Dusk
    } else {
      renderer.moodIdx = 2; // Moonlit Cove
    }

    if ((bossKind === 'blackfang' || bossKind === 'leviathan') && Math.random() < dt * (bossKind === 'blackfang' ? 0.34 : 0.16)) {
      renderer.stormFlash = Math.max(renderer.stormFlash, bossKind === 'blackfang' ? 0.55 : 0.34);
    }

    world.setBossArena(sim.bossArena);
    renderer.setBossFraming(inBoss);
    audio.setBossIntensity(inBoss);

    renderer.stormFlash = Math.max(0, renderer.stormFlash - dt * 2.2);
    const p = sim.player;
    const lowHp = p.hp / p.maxhp < 0.35 ? (0.30 + Math.sin(elapsed * 7.5) * 0.14) : 0;
    renderer.hurtPulse = Math.max(lowHp, p.hurtFx * 3.0);

    renderer.update(dt, elapsed, input, { mode, sim, menuOpen });
    renderer.render(sim, mode, elapsed);

    ui.updateHud(sim, dt, renderer.camYaw);
    const feet = renderer.worldToScreen(p.x, 0.0, p.z);
    ui.updateWorldHpBar(feet.x, feet.y, feet.visible && !sim.over, p.hp / Math.max(1, p.maxhp));
    input.endFrame();
  }

  requestAnimationFrame(tick);

  // Live inspection & demo control hook
  window.__rrd2 = {
    sim,
    world,
    atlas,
    renderer,
    audio,
    startRun,
    jumpToBoss: (k) => sim.jumpToBoss(k),
    setStackOpts: (opts = {}) => {
      if (opts.spacing !== undefined) renderer.spacing = opts.spacing;
      if (opts.squash !== undefined) renderer.squash = opts.squash;
      if (opts.camYaw !== undefined) { renderer.camYaw = opts.camYaw; renderer.camYawTarget = opts.camYaw; }
      if (opts.autoOrbit !== undefined) renderer.autoOrbit = opts.autoOrbit;
      if (opts.outline !== undefined) renderer.outline = opts.outline;
      if (opts.shadow !== undefined) renderer.shadow = opts.shadow;
      if (opts.moodOverride !== undefined) renderer.moodOverride = opts.moodOverride;
      syncDemoBar();
    },
    getStatus: () => ({
      backend: 'SPRITE-STACK',
      fps: currentFps,
      mode,
      time: Math.round(sim.time * 10) / 10,
      kills: sim.kills,
      level: sim.player.level,
      hp: Math.round(sim.player.hp),
      maxhp: Math.round(sim.player.maxhp),
      enemies: sim.enemies.length,
      cacheSize: atlas.cache.size,
      camYawDeg: Math.round((renderer.camYaw * 180) / Math.PI),
      spacing: renderer.spacing,
      squash: renderer.squash,
      bossHp: sim.boss && !sim.boss.dead ? Math.round((sim.boss.hp / sim.boss.maxhp) * 100) : null,
      miniBossHp: sim.miniBoss && !sim.miniBoss.dead ? Math.round((sim.miniBoss.hp / sim.miniBoss.maxhp) * 100) : null,
      over: sim.over,
      won: sim.won,
    }),
  };
}

boot().catch((err) => {
  console.error('[RRD2 Sprite-Stack] Boot error:', err);
  document.body.innerHTML = `<div style="color:#f8dc94;padding:40px;font-family:serif;"><h2>Rise of the Red Dragon II (Sprite-Stacking Demo) failed to initialize</h2><pre>${err?.stack || err}</pre></div>`;
});
