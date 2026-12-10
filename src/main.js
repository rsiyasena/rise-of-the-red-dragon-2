import './ui/style.css';
import * as THREE from 'three/webgpu';
import { Engine } from './engine/core/Engine.js';
import { CameraRig } from './engine/core/CameraRig.js';
import { Input } from './engine/core/Input.js';
import { PostFX } from './engine/render/PostFX.js';
import { TextureLibrary } from './engine/pixel/TextureLibrary.js';
import { FxAtlas } from './engine/pixel/FxAtlas.js';
import { LightingSystem } from './engine/lighting/LightingSystem.js';
import { SpriteBank, SpriteActor, updateSpriteRimLighting } from './engine/sprite/Sprite3D.js';
import { DioramaWorld } from './engine/world/DioramaWorld.js';
import { CombatFX } from './engine/fx/CombatFX.js';
import { AudioSystem } from './engine/audio/AudioSystem.js';
import { SPRITE_KEYS, HEROES } from './game/data.js';
import { GameSim } from './game/GameSim.js';
import { GameUI } from './ui/UI.js';

async function boot() {
  const viewport = document.getElementById('viewport');
  const engine = new Engine(viewport);
  await engine.init();

  const input = new Input(window);
  const cameraRig = new CameraRig(engine.camera, { fov: 28, pitch: 35, distance: 29 });
  const textures = new TextureLibrary();
  const fxAtlas = new FxAtlas();
  const lighting = new LightingSystem(engine);
  const world = new DioramaWorld(engine.scene, textures, lighting, fxAtlas);
  const postFX = new PostFX(engine.renderer, engine.scene, engine.camera);
  const fx = new CombatFX(engine.scene, lighting, fxAtlas);
  const audio = new AudioSystem();

  const spriteBank = new SpriteBank();
  await spriteBank.preload(SPRITE_KEYS);

  const sim = new GameSim(0, (x, z, r) => world.resolvePosition(x, z, r));

  // Visual actors managed by the main scene orchestrator
  let playerActor = null;
  const enemyActors = new Map();
  let mode = 'title'; // 'title' | 'playing'
  let dofEnabled = true;
  let stormFlash = 0;
  let hurtPulse = 0;
  const _proj = new THREE.Vector3();

  function syncPlayerActor() {
    if (playerActor) {
      engine.scene.remove(playerActor);
      playerActor.dispose();
    }
    playerActor = new SpriteActor(spriteBank, sim.player.hero.id, {
      height: 2.55,
      isHero: true,
      castShadow: true,
      bossRingHex: 0x48efff,
      ringOpacity: 0.42,
    });
    playerActor.position.set(sim.player.x, 0, sim.player.z);
    engine.scene.add(playerActor);
  }

  function clearEnemyActors() {
    for (const a of enemyActors.values()) {
      engine.scene.remove(a);
      a.dispose();
    }
    enemyActors.clear();
  }

  function startRun(heroIdx) {
    audio.startMusic();
    audio.setMusicDuck(false);
    audio.setBossIntensity(false);
    clearEnemyActors();
    fx.clear();
    ui.clearDmgNumbers();

    sim.reset(heroIdx);
    syncPlayerActor();
    world.setBossArena(null);
    cameraRig.setBossFraming(false);
    cameraRig.yawTarget = 0;
    cameraRig.distanceTarget = 29;
    cameraRig.setTargetPosition(sim.player.x, 0, sim.player.z);
    cameraRig.snap();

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
      dofEnabled = !dofEnabled;
      return dofEnabled;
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
      clearEnemyActors();
      fx.clear();
      world.setBossArena(null);
      if (playerActor) { engine.scene.remove(playerActor); playerActor.dispose(); playerActor = null; }
      ui.showScreen('title');
      audio.setMusicDuck(true);
    },
  });

  ui.setBackendBadge(engine.backendName, engine.isWebGPU);
  ui.showScreen('title');

  // Floating multi-touch virtual joystick + right-thumb Sea Dash button for phones & tablets
  const stickEl = document.getElementById('touch-stick');
  const knobEl = document.getElementById('touch-knob');
  const touchDashBtn = document.getElementById('btn-touch-dash');
  const touchDashLbl = document.getElementById('touch-dash-lbl');
  let touchMode = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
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
    if (mode === 'playing' && !sim.paused && !sim.player.choosing) {
      touchDashQueued = true;
    }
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

  function projectToScreen(wx, wy, wz) {
    _proj.set(wx, wy, wz).project(engine.camera);
    return {
      x: (_proj.x * 0.5 + 0.5) * engine.width,
      y: (-_proj.y * 0.5 + 0.5) * engine.height,
      visible: _proj.z < 1,
    };
  }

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
          fx.spawnSlash(ev.x, ev.z, ev.ang, ev.r, ev.arc, ev.color, ev.dur, ev.isWave);
          break;
        case 'fireExplosion':
          fx.spawnFireExplosion(ev.x, ev.z, ev.r);
          break;
        case 'seismicSlam':
          fx.spawnSeismicSlam(ev.x, ev.z, ev.r, ev.color);
          break;
        case 'firePillar':
          fx.spawnFirePillar(ev.x, ev.z, ev.scale);
          break;
        case 'dashCyclone':
          fx.spawnDashCyclone(ev.x, ev.z, ev.color);
          break;
        case 'sigil':
          fx.spawnSigil(ev.x, ev.z, ev.size, ev.color, ev.dur);
          break;
        case 'hitEffect':
          fx.spawnHitEffect(ev.x, ev.y, ev.z, { crit: ev.crit, kx: ev.kx, kz: ev.kz });
          break;
        case 'deathEffect':
          fx.spawnDeathEffect(ev.x, ev.z, { boss: ev.boss, miniBoss: ev.miniBoss, elite: ev.elite });
          break;
        case 'ring':
          fx.spawnRing(ev.x, ev.z, ev.maxR, ev.color, ev.duration);
          break;
        case 'lightning':
          fx.spawnLightning(ev.x, ev.z);
          break;
        case 'levelPillar':
          fx.spawnLevelPillar(ev.x, ev.z);
          break;
        case 'burst':
          fx.burst(ev.x, ev.y, ev.z, ev.color, ev.count, ev.speed);
          break;
        case 'vfxLight':
          lighting.flashVfxLight(ev.x, ev.y, ev.z, ev.color, ev.intensity, ev.dur);
          break;
        case 'shake':
          cameraRig.shake(ev.intensity, ev.duration);
          if (ev.intensity >= 0.42) {
            input.rumble(Math.min(0.85, ev.intensity * 0.72), Math.min(0.6, ev.intensity * 0.45), Math.round((ev.duration || 0.2) * 520));
          }
          break;
        case 'stormFlash':
          stormFlash = Math.max(stormFlash, ev.amount);
          break;
        case 'dmgText': {
          const sp = projectToScreen(ev.x, ev.y, ev.z);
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

  // Main Engine Update System
  engine.addSystem({
    update(dt, elapsed) {
      ui.setFps(engine.time.fps);

      // Poll connected gamepad once per frame & sync HUD/menu prompts
      input.pollGamepad(dt);
      ui.setGamepadState(input.gamepadConnected, input.usingGamepad);

      // Global shortcuts (keyboard M or Gamepad Select/View)
      if (input.wasPressed('KeyM') || input.wasGamepadPressed('select')) {
        const muted = audio.toggleMute();
        document.getElementById('btn-mute').textContent = muted ? '音 OFF' : '音 ON';
      }

      if (mode === 'title') {
        touchDashBtn.classList.add('hidden');
        ui.handleGamepadMenu(input);
        // Scenic live HD-2D diorama camera orbit behind title & captain select!
        const ang = elapsed * 0.14;
        cameraRig.yawTarget = Math.sin(ang) * 0.45;
        cameraRig.distanceTarget = 34;
        cameraRig.setTargetPosition(Math.sin(ang * 0.7) * 8, 1.2, Math.cos(ang * 0.5) * 6 - 4);
        cameraRig.update(dt, null);
        lighting.setMoodTarget(0.25 + Math.sin(elapsed * 0.08) * 0.25);
        lighting.setFollowPosition(cameraRig.focusPoint.x, 0, cameraRig.focusPoint.z);
        lighting.update(dt, elapsed);
        updateSpriteRimLighting(lighting.sunDirection, lighting.rimColor, lighting.rimStrength, cameraRig.yaw);
        world.setCameraYaw(cameraRig.yaw);
        fx.setCameraYaw(cameraRig.yaw);
        world.update(dt, elapsed, 0, fx);
        fx.sync(sim, dt, elapsed);
        postFX.setEffects({ hurt: 0, stormFlash: 0, time: elapsed, tiltShift: dofEnabled ? 0.85 : 0 });
        input.endFrame();
        return;
      }

      // If any in-game modal (Level-Up, Pause, Victory/Game Over) is open, let gamepad navigate it cleanly
      const menuOpen = ui.handleGamepadMenu(input);

      // Playing mode shortcuts (keyboard Esc or Gamepad Start when not already handled by menu)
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

      // Compute camera-relative movement on XZ ground plane
      const mv = input.getMoveVector();
      const basis = cameraRig.getMoveBasis();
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

      // Update dynamic 15-minute voyage time-of-day mood + bespoke per-boss atmospheric overrides!
      const activeBoss = (sim.boss && !sim.boss.dead) ? sim.boss : ((sim.miniBoss && !sim.miniBoss.dead) ? sim.miniBoss : null);
      const inBoss = !!activeBoss;
      const bossKind = activeBoss?.def.bossKind || null;
      let targetMood = 0;
      if (sim.time < 210) targetMood = (sim.time / 210) * 0.75;
      else if (sim.time < 450) targetMood = 0.75 + ((sim.time - 210) / 240) * 0.85;
      else if (sim.time < 675) targetMood = 1.60 + ((sim.time - 450) / 225) * 0.65;
      else targetMood = 2.25 + Math.min(0.75, ((sim.time - 675) / 225) * 0.75);

      lighting.setMoodTarget(targetMood);
      lighting.setBossMood(activeBoss ? activeBoss.def.mood : null);
      lighting.setFollowPosition(sim.player.x, 0, sim.player.z);
      lighting.update(dt, elapsed);
      updateSpriteRimLighting(lighting.sunDirection, lighting.rimColor, lighting.rimStrength, cameraRig.yaw);

      // Periodic atmospheric sky lightning flashes during Typhoon Abyss (Black Fang) & Emerald Maelstrom (Leviathan)!
      if ((bossKind === 'blackfang' || bossKind === 'leviathan') && Math.random() < dt * (bossKind === 'blackfang' ? 0.32 : 0.16)) {
        stormFlash = Math.max(stormFlash, bossKind === 'blackfang' ? 0.52 : 0.32);
      }

      world.setBossArena(sim.bossArena);
      world.setCameraYaw(cameraRig.yaw);
      fx.setCameraYaw(cameraRig.yaw);
      const stormFactor = bossKind === 'blackfang' ? 1.0 : (inBoss ? 0.72 : Math.max(0, (targetMood - 1.5) * 0.5));
      world.update(dt, elapsed, stormFactor, fx);
      cameraRig.setBossFraming(inBoss);
      audio.setBossIntensity(inBoss);

      // Update Player HD-2D Sprite
      const p = sim.player;
      if (playerActor) {
        playerActor.position.set(p.x, 0, p.z);
        playerActor.setDirectionFromVector(p.dirX, p.dirZ);
        const flash = p.hurtFx > 0 ? Math.min(1, p.hurtFx * 4.0) : (p.dashT > 0 ? 0.55 : 0);
        const flashHex = p.hurtFx > 0 ? 0xff4242 : 0x6ef6ff;
        playerActor.updateVisual(dt, {
          moving: p.moving,
          speed: p.dashT > 0 ? 2.0 : 1.15,
          flash,
          flashHex,
          aura: p.dashT > 0 ? 0.9 : 0,
          auraHex: 0x48f2ff,
          cameraYaw: cameraRig.yaw,
        });
      }

      // Sync Enemy HD-2D Sprites
      const liveIds = new Set();
      for (const e of sim.enemies) {
        if (e.dead) continue;
        liveIds.add(e.id);
        let act = enemyActors.get(e.id);
        if (!act) {
          const isAnyBoss = !!(e.boss || e.miniBoss);
          act = new SpriteActor(spriteBank, e.spriteKey, {
            height: e.def.h,
            isBoss: isAnyBoss,
            actionSheet: isAnyBoss,
            castShadow: true,
            brightness: isAnyBoss ? 1.15 : 1.13,
            ambientLift: isAnyBoss ? 0.58 : 0.56,
            blobScale: e.boss ? 0.72 : (e.miniBoss ? 0.68 : 0.56),
            bossRingHex: e.def.ringHex || (e.boss ? 0xc855ff : (e.miniBoss ? 0xffb838 : 0)),
            ringTex: isAnyBoss ? fxAtlas.heroSigil.texture : null,
            ringOpacity: isAnyBoss ? 0.56 : 0.42,
          });
          engine.scene.add(act);
          enemyActors.set(e.id, act);
        }
        if (act.key !== e.spriteKey) act.setSheet(e.spriteKey);
        const wantH = (e.phase2 && e.def.hPhase2) ? e.def.hPhase2 : e.def.h;
        if (Math.abs(act.height - wantH) > 0.05) act.setHeight(wantH);
        act.position.set(e.x, 0, e.z);
        act.setDirectionFromVector(e.dirX, e.dirZ);

        let hopOffset = 0;
        if (e.def.hop) hopOffset = Math.max(0, Math.sin(e.hopT)) * (e.miniBoss ? 0.85 : 0.55);
        else if (e.def.drift) hopOffset = (e.miniBoss ? 0.45 : 0.28) + Math.sin(elapsed * 3.5 + e.seed) * 0.22;

        const isCharging = e.windT > 0 || e.castT > 0;
        const isAnyBoss = !!(e.boss || e.miniBoss);
        const baseAuraHex = e.def.auraHex || (e.boss ? 0x9e4cff : (e.miniBoss ? 0xffbb44 : 0x4effa6));
        // Subtle restrained aura on bosses so crisp pixel armor/scales stay 100% readable!
        const aura = e.phase2 ? 0.42 : (isCharging ? 0.46 : (isAnyBoss ? 0.14 : (e.def.elite ? 0.22 : 0)));
        const auraHex = e.phase2 ? 0xd466ff : (isCharging ? 0xff4054 : baseAuraHex);
        if (act.footRing) {
          const pulse = 0.94 + Math.sin(elapsed * 4.5) * 0.08;
          const rw = act.height * (isAnyBoss ? 0.92 : 0.48) * pulse;
          act.footRing.scale.set(rw, 1, rw);
          act.footRing.rotation.y = elapsed * (e.phase2 ? -1.4 : 0.75);
          if (e.phase2) act.footRing.material.color.setHex(0xe866ff);
        }

        // Restrained 32% hit-flash pulse on colossal bosses so silhouettes NEVER turn into solid white cutouts!
        const hitFlash = e.flash > 0 ? Math.min(isAnyBoss ? 0.32 : 0.88, e.flash * (isAnyBoss ? 4.5 : 9)) : 0;
        const actionState = isAnyBoss
          ? ((e.chanT > 0 || e.strikeT > 0 || e.dashT > 0) ? 'attack' : ((e.castT > 0 || e.windT > 0) ? 'windup' : 'move'))
          : null;
        const facingX = e.dirX * Math.cos(cameraRig.yaw) - e.dirZ * Math.sin(cameraRig.yaw);
        act.updateVisual(dt, {
          moving: !e.castT && !e.windT && !e.chanT,
          speed: e.dashT > 0 ? 1.8 : 0.95,
          flash: hitFlash,
          flashHex: isAnyBoss ? 0xffe2b0 : 0xffffff,
          aura,
          auraHex,
          hopOffset,
          cameraYaw: cameraRig.yaw,
          actionState,
          facingX,
        });
      }
      for (const [id, act] of enemyActors) {
        if (!liveIds.has(id)) {
          engine.scene.remove(act);
          act.dispose();
          enemyActors.delete(id);
        }
      }

      fx.tickBossAtmosphere(dt, bossKind, p.x, p.z);
      fx.sync(sim, dt, elapsed);

      cameraRig.setTargetPosition(p.x, 0, p.z, p.vx * 0.14, p.vz * 0.14);
      cameraRig.update(dt, menuOpen ? null : input);

      // PostFX hurt vignette + low-HP heartbeat + lightning flash
      stormFlash = Math.max(0, stormFlash - dt * 2.2);
      const lowHp = p.hp / p.maxhp < 0.35 ? (0.28 + Math.sin(elapsed * 7.5) * 0.14) : 0;
      hurtPulse = Math.max(lowHp, p.hurtFx * 3.2);
      postFX.setEffects({
        hurt: hurtPulse,
        stormFlash,
        time: elapsed,
        tiltShift: dofEnabled ? 0.82 : 0.0,
      });

      ui.updateHud(sim, dt, cameraRig.yaw);
      const feet = projectToScreen(p.x, 0.02, p.z);
      ui.updateWorldHpBar(feet.x, feet.y, feet.visible && !sim.over, p.hp / Math.max(1, p.maxhp));
      input.endFrame();
    },
  });

  engine.setRenderFn(() => postFX.render());
  engine.start();

  // Expose live debug & playtest inspection hook
  window.__rrd2 = {
    engine,
    sim,
    world,
    cameraRig,
    postFX,
    audio,
    startRun,
    jumpToBoss: (k) => sim.jumpToBoss(k),
    getStatus: () => ({
      backend: engine.backendName,
      isWebGPU: engine.isWebGPU,
      fps: engine.time.fps,
      mode,
      time: Math.round(sim.time * 10) / 10,
      kills: sim.kills,
      level: sim.player.level,
      hp: Math.round(sim.player.hp),
      maxhp: Math.round(sim.player.maxhp),
      enemies: sim.enemies.length,
      bossHp: sim.boss && !sim.boss.dead ? Math.round((sim.boss.hp / sim.boss.maxhp) * 100) : null,
      miniBossHp: sim.miniBoss && !sim.miniBoss.dead ? Math.round((sim.miniBoss.hp / sim.miniBoss.maxhp) * 100) : null,
      over: sim.over,
      won: sim.won,
    }),
  };
}

boot().catch((err) => {
  console.error('[RRD2] Boot error:', err);
  document.body.innerHTML = `<div style="color:#f8dc94;padding:40px;font-family:serif;"><h2>Rise of the Red Dragon II failed to initialize</h2><pre>${err?.stack || err}</pre></div>`;
});
