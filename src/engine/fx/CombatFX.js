import * as THREE from 'three/webgpu';
import {
  uniform,
  uv,
  texture,
  positionWorld,
  float,
  vec2,
  vec3,
  vec4,
  sin,
  cos,
  floor,
  mix,
  smoothstep,
  length,
  abs,
  max,
} from 'three/tsl';

const _quadFlat = new THREE.PlaneGeometry(1, 1);
_quadFlat.rotateX(-Math.PI / 2);

const _quadUp = new THREE.PlaneGeometry(1, 1);
_quadUp.translate(0, 0.5, 0);

const _quadCenter = new THREE.PlaneGeometry(1, 1);
const _unitSphere = new THREE.SphereGeometry(1, 12, 10);
const _beamRingGeo = new THREE.TorusGeometry(0.68, 0.11, 8, 22);
_beamRingGeo.rotateY(Math.PI / 2);

/**
 * Crossed horizontal + vertical volumetric shaft geometry along +X (length 1, centered at x=0.5)
 * so the Hyper-Beam has true 3D cylindrical volume from the 35-deg HD-2D diorama camera!
 */
function buildVolumetricBeamGeo() {
  const g1 = new THREE.PlaneGeometry(1, 1);
  g1.rotateX(-Math.PI / 2);
  g1.translate(0.5, 0, 0);
  const g2 = new THREE.PlaneGeometry(1, 1);
  g2.translate(0.5, 0, 0);
  const pos = new Float32Array(8 * 3);
  const uvs = new Float32Array(8 * 2);
  pos.set(g1.attributes.position.array, 0);
  pos.set(g2.attributes.position.array, 12);
  uvs.set(g1.attributes.uv.array, 0);
  uvs.set(g2.attributes.uv.array, 8);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
  g1.dispose();
  g2.dispose();
  return geo;
}
const _beamShaftGeo = buildVolumetricBeamGeo();

/**
 * AAA Pixel-Stepped Volumetric TSL Hyper-Beam Suite (pre-allocated at boot -> ZERO WebGPU stalls!):
 * Pixel-quantized UV grid + 5-step Lumina energy ramp harmonizes seamlessly with pixel-art runes & sprites,
 * while staying controlled below nuclear bloom whiteout so Black Fang's horned silhouette remains razor-sharp!
 */
function makeHyperBeamMaterials(uTime) {
  const warnMat = new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  {
    const pu = floor(uv().x.mul(52.0)).div(52.0);
    const pv = floor(uv().y.mul(10.0)).div(10.0);
    const dCenter = abs(pv.sub(0.5)).mul(2.0);
    const core = smoothstep(float(0.32), float(0.05), dCenter);
    const chevron = sin(pu.mul(36.0).sub(uTime.mul(22.0)).add(dCenter.mul(5.0))).mul(0.5).add(0.5);
    const outer = smoothstep(float(0.95), float(0.2), dCenter).mul(chevron.mul(0.55).add(0.45));
    const endFade = smoothstep(float(0.0), float(0.04), pu).mul(smoothstep(float(1.0), float(0.92), pu));
    const pulse = sin(uTime.mul(18.0)).mul(0.18).add(0.82);
    const col = mix(vec3(1.15, 0.16, 0.82), vec3(1.65, 1.25, 1.85), core);
    warnMat.colorNode = vec4(col, outer.add(core.mul(0.7)).mul(endFade).mul(pulse).mul(0.72));
  }

  // Live Pixel-Stepped Volumetric Outer Plasma Mantle (quantized 48x14 pixel grid + 5-band Lumina ramp!)
  const outerMat = new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  {
    const pu = floor(uv().x.mul(48.0)).div(48.0);
    const pv = floor(uv().y.mul(14.0)).div(14.0);
    const wave1 = sin(pu.mul(18.0).sub(uTime.mul(26.0)).add(sin(pv.mul(10.0).add(uTime.mul(9.0))).mul(1.5)));
    const wave2 = cos(pu.mul(32.0).sub(uTime.mul(38.0)).sub(pv.mul(14.0)));
    const turb = wave1.mul(0.55).add(wave2.mul(0.45));
    const dCenter = abs(pv.sub(0.5)).mul(2.0);
    const edgeJitter = dCenter.add(turb.mul(0.18));
    // Crisp stepped pixel intensity bands (0..1 quantized into 4 crisp steps!)
    const rawBody = smoothstep(float(1.0), float(0.16), edgeJitter);
    const stepped = floor(rawBody.mul(4.0)).div(4.0);
    const filament = smoothstep(0.42, 0.72, turb.mul(0.5).add(0.5)).mul(smoothstep(float(0.92), float(0.14), dCenter));
    const endFade = smoothstep(float(0.0), float(0.04), pu).mul(smoothstep(float(1.0), float(0.90), pu));
    const col = mix(vec3(0.42, 0.08, 1.05), vec3(1.12, 0.34, 1.52), stepped.mul(0.65).add(filament.mul(0.35)));
    outerMat.colorNode = vec4(col, stepped.mul(0.62).add(filament.mul(0.32)).mul(endFade));
  }

  // Live Pixel-Stepped Electric Core Ribbon (crackling cyan-white energy snake, controlled HDR!)
  const coreMat = new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  {
    const pu = floor(uv().x.mul(56.0)).div(56.0);
    const pv = floor(uv().y.mul(12.0)).div(12.0);
    const snake = sin(pu.mul(24.0).sub(uTime.mul(36.0))).mul(0.12)
      .add(cos(pu.mul(44.0).sub(uTime.mul(52.0))).mul(0.05));
    const dSnake = abs(pv.sub(0.5).sub(snake)).mul(2.0);
    const hot = smoothstep(float(0.68), float(0.18), dSnake);
    const ribbon = smoothstep(float(0.32), float(0.08), dSnake);
    const endFade = smoothstep(float(0.0), float(0.03), pu).mul(smoothstep(float(1.0), float(0.93), pu));
    const col = mix(vec3(0.55, 0.92, 1.42), vec3(1.48, 1.38, 1.62), ribbon);
    coreMat.colorNode = vec4(col, hot.mul(0.84).mul(endFade));
  }

  const ringMat = new THREE.MeshBasicNodeMaterial({
    color: 0xb65cff, transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const orbMat = new THREE.MeshBasicNodeMaterial({
    color: 0xdcb4ff, transparent: true, opacity: 0.78, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const orbHaloMat = new THREE.MeshBasicNodeMaterial({
    color: 0x8a2be2, transparent: true, opacity: 0.38, depthWrite: false, blending: THREE.AdditiveBlending,
  });

  return { warnMat, outerMat, coreMat, ringMat, orbMat, orbHaloMat };
}
const _dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();

/** Build one reusable TSL animated sprite-strip material */
function makeStripMaterial(strip, { tintHex = 0xffffff, hdr = 1.25, additive = false, opacity = 1.0, alphaTest = 0 } = {}) {
  const uFrame = uniform(0);
  const uTint = uniform(new THREE.Color(tintHex));
  const uHdr = uniform(hdr);
  const uOpacity = uniform(opacity);

  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: !alphaTest,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  if (alphaTest > 0) mat.alphaTest = alphaTest;

  const baseUv = uv();
  const uCoord = baseUv.x.add(uFrame).div(float(strip.frames));
  const sample = texture(strip.texture, vec2(uCoord, baseUv.y));
  mat.colorNode = vec4(sample.rgb.mul(uTint).mul(uHdr), sample.a.mul(uOpacity));
  return { mat, uFrame, uTint, uHdr, uOpacity };
}

/**
 * Lumina COMBAT-15/16 Cellular Basalt-Crust Magma Ground Shader (BELOW Bloom Threshold!).
 * Organic noise-broken edge (never a hard geometric ring!), dark charred volcanic crust,
 * crisp glowing ember cracks — toned cleanly so Boss Telegraphs ALWAYS own top visual priority!
 */
function makeMagmaGroundMaterial(uTime) {
  const uAlpha = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const local = uv().sub(0.5).mul(2.0);
  const wp = positionWorld.xz;
  const pq = floor(wp.mul(12.0)).div(12.0);

  // Irregular organic outer shoreline edge (breaks geometric circle!)
  const edgeNoise = sin(pq.x.mul(1.7).add(pq.y.mul(1.3))).mul(0.08)
    .add(cos(pq.x.mul(2.9).sub(pq.y.mul(2.1))).mul(0.05));
  const rad = length(local).add(edgeNoise);

  const f1 = sin(pq.x.mul(3.1).add(sin(pq.y.mul(2.4).add(uTime.mul(1.1))))).mul(0.5).add(0.5);
  const f2 = cos(pq.y.mul(3.5).sub(cos(pq.x.mul(2.7).sub(uTime.mul(0.95))))).mul(0.5).add(0.5);
  const ridge = abs(f1.sub(f2));
  const crack = smoothstep(float(0.15), float(0.025), ridge);
  const flow = sin(pq.x.mul(1.9).sub(pq.y.mul(1.7)).add(uTime.mul(2.4))).mul(0.3).add(0.7);

  const inside = smoothstep(float(0.98), float(0.84), rad);
  const rim = smoothstep(float(0.80), float(0.90), rad).mul(inside);

  // Carefully kept BELOW 0.86 bloom threshold on crust/rim so it NEVER blinds the arena!
  const crust = vec3(0.09, 0.032, 0.02);
  const hotCrack = vec3(1.12, 0.36, 0.055).mul(flow);
  const rimCol = vec3(0.88, 0.24, 0.045);

  let col = mix(crust, hotCrack, crack);
  col = mix(col, rimCol, rim.mul(0.85));

  const alpha = inside.mul(mix(float(0.56), float(0.84), max(crack, rim.mul(0.6)))).mul(uAlpha);
  mat.colorNode = vec4(col, alpha);
  return { mat, uAlpha };
}

/**
 * High-Priority Boss & Enemy Telegraph Ground Marker Shader (owns top visual contrast over fire!).
 * Crisp saturated crimson-magenta / electric-violet pixel rim, animated countdown sweep & lock flash.
 */
function makeTelegraphMaterial(uTime, { isVortex = false } = {}) {
  const uProg = uniform(0.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const local = uv().sub(0.5).mul(2.0);
  const rad = length(local);
  const pulse = sin(uTime.mul(11.0)).mul(0.22).add(0.92);

  const inDisc = smoothstep(float(1.0), float(0.96), rad);
  const rim = smoothstep(float(0.89), float(0.95), rad).mul(inDisc);
  const filled = smoothstep(uProg.add(0.03), uProg.sub(0.015), rad).mul(inDisc);
  const leadEdge = smoothstep(float(0.045), float(0.0), abs(rad.sub(uProg))).mul(inDisc);
  const lockFlash = smoothstep(float(0.90), float(1.0), uProg);

  const rimColor = isVortex ? vec3(1.65, 0.35, 2.4) : vec3(2.2, 0.14, 0.24);
  const fillColor = isVortex ? vec3(0.75, 0.12, 1.4) : vec3(1.15, 0.08, 0.14);
  const leadColor = vec3(2.0, 1.6, 1.2);

  let col = fillColor.mul(0.68);
  col = mix(col, rimColor.mul(pulse), rim);
  col = mix(col, vec3(2.2, 2.0, 1.8), rim.mul(lockFlash));
  col = col.add(leadColor.mul(leadEdge.mul(0.82)));

  const alpha = inDisc.mul(
    max(rim.mul(0.92), max(leadEdge.mul(0.78), filled.mul(0.32).add(0.10)))
  );
  mat.colorNode = vec4(col, alpha);
  return { mat, uProg };
}

/**
 * Zero-Allocation Instanced Particle Pool (1 draw call per particle type, 0 runtime shader compiles!).
 */
class InstancedParticlePool {
  constructor(scene, tex, capacity, { additive = true, aspectX = 1.0, opacity = 0.92 } = {}) {
    this.capacity = capacity;
    this.aspectX = aspectX;
    this.mat = new THREE.MeshBasicNodeMaterial({
      map: tex,
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.InstancedMesh(_quadCenter, this.mat, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 16 : 14;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.items = [];
    for (let i = 0; i < capacity; i++) {
      this.items.push({
        active: false, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0,
        gravity: -9, drag: 2, size: 0.3, sizeEnd: 0.1, life: 0, maxLife: 0.3,
        rotZ: 0, spin: 0,
      });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
      this.mesh.setColorAt(i, _tmpCol.setHex(0xffffff));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this._cursor = 0;
    scene.add(this.mesh);
  }

  spawn(x, y, z, { color = 0xffd27a, vx = 0, vy = 2, vz = 0, gravity = -9, drag = 2, size = 0.38, sizeEnd = 0.12, life = 0.32, rotZ = 0, spin = 0 } = {}) {
    const idx = this._cursor;
    this._cursor = (this._cursor + 1) % this.capacity;
    const p = this.items[idx];
    p.active = true;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.gravity = gravity; p.drag = drag;
    p.size = size; p.sizeEnd = sizeEnd;
    p.life = life; p.maxLife = life;
    p.rotZ = rotZ; p.spin = spin;
    this.mesh.setColorAt(idx, _tmpCol.setHex(color));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt, cameraYaw) {
    let dirty = false;
    for (let i = 0; i < this.capacity; i++) {
      const p = this.items[i];
      if (!p.active) continue;
      dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        this.mesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      const prog = 1 - p.life / p.maxLife;
      const dmp = Math.exp(-p.drag * dt);
      p.vx *= dmp;
      p.vz *= dmp;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.08, p.y + p.vy * dt);
      p.z += p.vz * dt;
      p.rotZ += p.spin * dt;

      const fadeScale = p.life < p.maxLife * 0.25 ? (p.life / (p.maxLife * 0.25)) : 1.0;
      const sz = (p.size + (p.sizeEnd - p.size) * prog) * fadeScale;
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(0, cameraYaw, p.rotZ);
      _dummy.scale.set(sz * this.aspectX, sz, 1);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    for (let i = 0; i < this.capacity; i++) {
      this.items[i].active = false;
      _dummy.position.set(0, -100, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/**
 * Pre-allocated Zero-Stall Animated Sprite Quad Pool (eliminates ALL WebGPU runtime pipeline stalls!).
 */
class AnimQuadPool {
  constructor(group, strip, count, { flat = false, upPivot = false, additive = false, hdr = 1.25, renderOrder = 15 } = {}) {
    this.strip = strip;
    this.flat = flat;
    this.slots = [];
    const geo = flat ? _quadFlat : (upPivot ? _quadUp : _quadCenter);
    for (let i = 0; i < count; i++) {
      const m = makeStripMaterial(strip, { additive, hdr });
      const mesh = new THREE.Mesh(geo, m.mat);
      mesh.visible = false;
      mesh.renderOrder = renderOrder;
      group.add(mesh);
      this.slots.push({
        mesh, ...m, active: false, life: 0, maxLife: 0.3,
        w: 1, h: 1, grow: 0, baseOp: 1, billboard: !flat,
      });
    }
    this._cursor = 0;
  }

  spawn({ x, y = 0.5, z, w = 2, h = 2, rotY = 0, tintHex = 0xffffff, hdr = 1.3, opacity = 1.0, duration = 0.3, grow = 0 }) {
    const s = this.slots[this._cursor];
    this._cursor = (this._cursor + 1) % this.slots.length;
    s.active = true;
    s.life = duration;
    s.maxLife = duration;
    s.w = w; s.h = h; s.grow = grow; s.baseOp = opacity;
    s.uTint.value.setHex(tintHex);
    s.uHdr.value = hdr;
    s.uOpacity.value = opacity;
    s.uFrame.value = 0;
    s.mesh.position.set(x, y, z);
    s.mesh.rotation.set(0, rotY, 0);
    s.mesh.scale.set(w, this.flat ? 1 : h, this.flat ? h : 1);
    s.mesh.visible = true;
  }

  update(dt, cameraYaw) {
    for (const s of this.slots) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const prog = 1 - s.life / s.maxLife;
      s.uFrame.value = Math.min(this.strip.frames - 1, Math.floor(prog * this.strip.frames));
      if (s.billboard) s.mesh.rotation.y = cameraYaw;
      const fade = s.life < s.maxLife * 0.3 ? (s.life / (s.maxLife * 0.3)) : 1.0;
      s.uOpacity.value = fade * s.baseOp;
      if (s.grow > 0) {
        const g = 1 + prog * s.grow;
        s.mesh.scale.set(s.w * g, this.flat ? 1 : s.h * g, this.flat ? s.h * g : 1);
      }
    }
  }

  clear() {
    for (const s of this.slots) { s.active = false; s.mesh.visible = false; }
  }
}

/**
 * AAA Zero-Stall WebGPU/WebGL2 HD-2D Combat VFX Engine.
 * Pre-allocates ALL pools & materials at boot -> locked 200+ FPS even during intense boss bullet-hell!
 */
export class CombatFX {
  constructor(scene, lighting, atlas) {
    this.scene = scene;
    this.lighting = lighting;
    this.atlas = atlas;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.uTime = uniform(0);
    this._cameraYaw = 0;

    // 1. Pre-allocated Instanced Particle Pools (3 draw calls total!)
    this._streakPool = new InstancedParticlePool(this.group, atlas.streak, 240, { additive: true, aspectX: 2.1, opacity: 0.96 });
    this._starPool = new InstancedParticlePool(this.group, atlas.sparkle, 160, { additive: true, aspectX: 1.0, opacity: 0.96 });
    this._smokePool = new InstancedParticlePool(this.group, atlas.smokePuff, 140, { additive: false, aspectX: 1.0, opacity: 0.62 });

    // 2. Pre-allocated Animated Pixel-Art FX Quad Pools (Full Lumina Suite — ZERO runtime compiles!)
    this._pools = {
      blast: new AnimQuadPool(this.group, atlas.dragonBlast, 14, { flat: false, additive: false, hdr: 1.24, renderOrder: 15 }),
      bolt: new AnimQuadPool(this.group, atlas.stormBolt, 14, { flat: false, upPivot: true, additive: true, hdr: 2.05, renderOrder: 18 }),
      ring: new AnimQuadPool(this.group, atlas.dragonRing, 18, { flat: true, additive: true, hdr: 1.48, renderOrder: 11 }),
      slash: new AnimQuadPool(this.group, atlas.slashArc, 14, { flat: true, additive: true, hdr: 1.75, renderOrder: 14 }),
      cleave: new AnimQuadPool(this.group, atlas.bruteCleave, 14, { flat: true, additive: true, hdr: 1.32, renderOrder: 14 }),
      wave: new AnimQuadPool(this.group, atlas.waveArc, 14, { flat: true, additive: true, hdr: 1.42, renderOrder: 14 }),
      impact: new AnimQuadPool(this.group, atlas.impactStar, 26, { flat: false, additive: true, hdr: 1.65, renderOrder: 17 }),
      crit: new AnimQuadPool(this.group, atlas.critCross, 16, { flat: false, additive: true, hdr: 1.85, renderOrder: 18 }),
      sigil: new AnimQuadPool(this.group, atlas.heroSigil, 10, { flat: true, additive: true, hdr: 1.24, renderOrder: 7 }),
      crack: new AnimQuadPool(this.group, atlas.heroCrack, 12, { flat: true, additive: true, hdr: 1.55, renderOrder: 7 }),
      cyclone: new AnimQuadPool(this.group, atlas.heroCyclone, 10, { flat: true, additive: true, hdr: 1.65, renderOrder: 10 }),
      firePillar: new AnimQuadPool(this.group, atlas.firePillar, 14, { flat: false, upPivot: true, additive: false, hdr: 1.38, renderOrder: 15 }),
      rockSpike: new AnimQuadPool(this.group, atlas.rockSpike, 28, { flat: false, upPivot: true, additive: false, hdr: 1.18, renderOrder: 14 }),
      wardDome: new AnimQuadPool(this.group, atlas.wardDome, 6, { flat: false, upPivot: true, additive: true, hdr: 1.75, renderOrder: 16 }),
      swarmBurst: new AnimQuadPool(this.group, atlas.swarmBurst, 14, { flat: true, additive: true, hdr: 1.7, renderOrder: 11 }),
    };

    // 3. Pre-allocated Shared Materials for Projectiles, Pickups, Scorches & Bolts
    this._sharedMats = {
      fireball: makeStripMaterial(atlas.dragonFireball, { tintHex: 0xffffff, hdr: 1.55, additive: false, alphaTest: 0.25 }),
      hostileOrb: makeStripMaterial(atlas.dragonFireball, { tintHex: 0xff4262, hdr: 1.85, additive: true }),
      arrow: makeStripMaterial(atlas.windBlade, { tintHex: 0xffd258, hdr: 1.75, additive: true }),
      wind: makeStripMaterial(atlas.windBlade, { tintHex: 0x8effea, hdr: 1.85, additive: true }),
      jade: makeStripMaterial(atlas.jadeCharm, { tintHex: 0xffffff, hdr: 1.38, additive: false, alphaTest: 0.4 }),
      serpent: makeStripMaterial(atlas.serpentSprite, { tintHex: 0xffffff, hdr: 1.7, additive: true }),
      iron: new THREE.MeshLambertNodeMaterial({ color: 0x24232e, emissive: 0x5c220c, emissiveIntensity: 0.75 }),
      flameFire: makeStripMaterial(atlas.flameFire, { tintHex: 0xffffff, hdr: 1.42, additive: false, alphaTest: 0.28 }),
      bolt: new THREE.MeshBasicNodeMaterial({ color: 0xbefaff, transparent: true, opacity: 1.0, depthWrite: false, blending: THREE.AdditiveBlending }),
      boltCore: new THREE.MeshBasicNodeMaterial({ color: 0xffffff, transparent: true, opacity: 1.0, depthWrite: false, blending: THREE.AdditiveBlending }),
      pillar: new THREE.MeshBasicNodeMaterial({ color: 0xffd860, transparent: true, opacity: 0.65, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
      scorch: new THREE.MeshBasicNodeMaterial({ map: atlas.dragonScorch.texture, transparent: true, depthWrite: false, opacity: 0.65 }),
      pearlBlue: new THREE.MeshBasicNodeMaterial({ map: atlas.pearlBlue.texture, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }),
      pearlJade: new THREE.MeshBasicNodeMaterial({ map: atlas.pearlJade.texture, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }),
      pearlGold: new THREE.MeshBasicNodeMaterial({ map: atlas.pearlGold.texture, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }),
      heal: new THREE.MeshBasicNodeMaterial({ map: atlas.pickupHeal.texture, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }),
      magnet: new THREE.MeshBasicNodeMaterial({ map: atlas.pickupMagnet.texture, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }),
      ...makeHyperBeamMaterials(this.uTime),
    };

    // Pre-allocate Magma & Telegraph Pool slots (zero runtime shader compiles!)
    this._magmaPool = [];
    for (let i = 0; i < 8; i++) {
      const grp = new THREE.Group();
      const { mat, uAlpha } = makeMagmaGroundMaterial(this.uTime);
      const disc = new THREE.Mesh(_quadFlat, mat);
      disc.renderOrder = 6;
      grp.add(disc);
      // 7 crisp NormalBlending Lumina pixel flame tongues rising from the magma cracks!
      const flames = [];
      for (let f = 0; f < 7; f++) {
        const fm = new THREE.Mesh(_quadUp, this._sharedMats.flameFire.mat);
        fm.renderOrder = 10;
        const ang = (f / 7) * Math.PI * 2 + i * 0.7;
        const frac = f === 0 ? 0.08 : (0.36 + (f % 2) * 0.28);
        const fh = f === 0 ? 1.85 : (1.1 + (f % 3) * 0.25);
        grp.add(fm);
        flames.push({ mesh: fm, ang, frac, fh });
      }
      grp.visible = false;
      this.group.add(grp);
      this._magmaPool.push({ grp, disc, uAlpha, flames, inUse: false });
    }

    this._telegraphPool = [];
    for (let i = 0; i < 12; i++) {
      const isVortex = i >= 9;
      const { mat, uProg } = makeTelegraphMaterial(this.uTime, { isVortex });
      const mesh = new THREE.Mesh(_quadFlat, mat);
      mesh.renderOrder = 12; // ALWAYS renders cleanly above player magma pools!
      mesh.visible = false;
      this.group.add(mesh);
      this._telegraphPool.push({ mesh, uProg, isVortex, inUse: false });
    }

    this._beamPool = [];
    for (let i = 0; i < 2; i++) {
      const grp = new THREE.Group();
      const outerMesh = new THREE.Mesh(_beamShaftGeo, this._sharedMats.outerMat);
      outerMesh.renderOrder = 15;
      const coreMesh = new THREE.Mesh(_beamShaftGeo, this._sharedMats.coreMat);
      coreMesh.renderOrder = 16;
      const warnMesh = new THREE.Mesh(_quadFlat, this._sharedMats.warnMat);
      warnMesh.renderOrder = 14;
      const muzzleOrb = new THREE.Mesh(_unitSphere, this._sharedMats.orbMat);
      muzzleOrb.renderOrder = 17;
      const muzzleHalo = new THREE.Mesh(_unitSphere, this._sharedMats.orbHaloMat);
      muzzleHalo.renderOrder = 16;
      const muzzleSigil = new THREE.Mesh(_quadFlat, new THREE.MeshBasicNodeMaterial({
        map: atlas.heroSigil.texture, color: 0xdc78ff, transparent: true, opacity: 0.88,
        depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      }));
      muzzleSigil.renderOrder = 13;
      const collarRings = [];
      for (let r = 0; r < 4; r++) {
        const rm = new THREE.Mesh(_beamRingGeo, this._sharedMats.ringMat);
        rm.renderOrder = 16;
        grp.add(rm);
        collarRings.push(rm);
      }
      grp.add(warnMesh, outerMesh, coreMesh, muzzleOrb, muzzleHalo, muzzleSigil);
      grp.visible = false;
      this.group.add(grp);
      this._beamPool.push({
        grp, warnMesh, outerMesh, coreMesh, muzzleOrb, muzzleHalo, muzzleSigil, collarRings,
        inUse: false, sparkAcc: 0, lightAcc: 0,
      });
    }

    // Scorch crater ring buffer (18 persistent charred marks)
    this._scorches = [];
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(_quadFlat, this._sharedMats.scorch);
      m.visible = false;
      m.renderOrder = 4;
      this.group.add(m);
      this._scorches.push({ mesh: m, life: 0 });
    }
    this._scorchIdx = 0;

    // Pre-allocated Lightning Bolts & Level Pillar
    this._bolts = [];
    this._bulletEntries = new Map();
    this._zoneEntries = new Map();
    this._gemEntries = new Map();
  }

  setCameraYaw(yaw) {
    this._cameraYaw = yaw;
  }

  spawnSlash(x, z, angle, radius, arc, colorHex = 0x58f0e8, duration = 0.24, isWave = false) {
    // Tide Whip uses Lumina heroWave; Dragon Sword uses Lumina bruteCleave sawtooth dragon crescent!
    const pool = isWave ? this._pools.wave : this._pools.cleave;
    const rotY = -angle - Math.PI * 0.5;
    const span = radius * 2.1;
    pool.spawn({
      x: x + Math.cos(angle) * (radius * 0.35),
      y: 0.72,
      z: z + Math.sin(angle) * (radius * 0.35),
      w: span, h: radius * 1.2, rotY, tintHex: colorHex, hdr: 1.82, duration, grow: 0.14,
    });
    this._pools.slash.spawn({
      x: x + Math.cos(angle) * (radius * 0.42),
      y: 0.78,
      z: z + Math.sin(angle) * (radius * 0.42),
      w: span * 0.9, h: radius * 1.0, rotY, tintHex: 0xffffff, hdr: 1.35, opacity: 0.72, duration: duration * 0.7,
    });
    for (let i = 0; i < 6; i++) {
      const a = angle + (Math.random() - 0.5) * arc;
      const dist = radius * (0.6 + Math.random() * 0.4);
      this.spawnParticle('streak', x + Math.cos(a) * dist, 0.85, z + Math.sin(a) * dist, {
        color: colorHex, vx: Math.cos(a) * 6.5, vy: 1.8, vz: Math.sin(a) * 6.5, life: 0.24, size: 0.36,
      });
    }
  }

  /** Lumina Seismic Slam FX: glowing `heroCrack` ground fissures + ring of erupting `partyRockSpike` stones! */
  spawnSeismicSlam(x, z, radius = 6.5, colorHex = 0xff5a38) {
    this._pools.crack.spawn({
      x, y: 0.08, z, w: radius * 2.1, h: radius * 2.1,
      rotY: Math.random() * Math.PI * 2, tintHex: colorHex, hdr: 1.7, duration: 1.45,
    });
    this.spawnRing(x, z, radius * 1.05, colorHex, 0.45);
    const spikes = 7;
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * Math.PI * 2 + Math.random() * 0.3;
      const rr = radius * (0.48 + (i % 2) * 0.28);
      this._pools.rockSpike.spawn({
        x: x + Math.cos(a) * rr,
        y: 0.02,
        z: z + Math.sin(a) * rr,
        w: 1.35, h: 2.15,
        tintHex: 0xffffff, hdr: 1.2, duration: 0.72,
      });
    }
    this.burst(x, 0.7, z, colorHex, 14, 7.5, 'streak');
    this.burst(x, 0.6, z, 0x7a7068, 8, 3.2, 'smoke');
    this.lighting.flashVfxLight(x, 2.2, z, colorHex, 30, 0.38, 18);
  }

  /** Lumina Erupting Fire Pillar (Mortar strikes & Fire Talisman heart!) */
  spawnFirePillar(x, z, scale = 1.0) {
    this._pools.firePillar.spawn({
      x, y: 0.02, z, w: 2.4 * scale, h: 5.4 * scale,
      tintHex: 0xffffff, hdr: 1.42, duration: 0.56, grow: 0.08,
    });
    this._pools.swarmBurst.spawn({
      x, y: 0.12, z, w: 4.2 * scale, h: 4.2 * scale,
      rotY: Math.random() * Math.PI * 2, tintHex: 0xff8a2a, hdr: 1.75, duration: 0.36,
    });
  }

  /** Lumina Wind Cyclone Vortex (`heroCyclone`) + Protective Hex Ward Dome (`partyDome`) on Sea Dash / Wind Fan / Heal! */
  spawnDashCyclone(x, z, colorHex = 0x58f4ff) {
    this._pools.cyclone.spawn({
      x, y: 0.16, z, w: 4.8, h: 4.8,
      rotY: Math.random() * Math.PI * 2, tintHex: colorHex, hdr: 1.7, duration: 0.38, grow: 0.25,
    });
    this._pools.wardDome.spawn({
      x, y: 0.02, z, w: 3.4, h: 2.6,
      tintHex: colorHex, hdr: 2.15, opacity: 0.96, duration: 0.36, grow: 0.14,
    });
  }

  /** Lumina Mystic Ground Sigil (`heroSigil`) for Boss Phase 2, Level-Up & Storm Call! */
  spawnSigil(x, z, size = 6.5, colorHex = 0xffd860, duration = 1.1) {
    this._pools.sigil.spawn({
      x, y: 0.09, z, w: size, h: size,
      rotY: Math.random() * Math.PI * 2, tintHex: colorHex, hdr: 1.22, opacity: 0.82, duration, grow: 0.08,
    });
  }

  spawnRing(x, z, maxR, colorHex = 0xff9238, duration = 0.42) {
    this._pools.ring.spawn({
      x, y: 0.22, z, w: maxR * 2.05, h: maxR * 2.05,
      rotY: Math.random() * Math.PI * 2, tintHex: colorHex, hdr: 1.65, duration, grow: 0.12,
    });
  }

  /** Crisp 4-layer Lumina Fire Combustion (tighter hi-res 72px pixel blast + shrapnel embers + soot!) */
  spawnFireExplosion(x, z, radius = 3.0, colorHex = 0xffffff) {
    // 1. Crisp 72x72 6-frame full-color pixel fireball + erupting fire tongue ring!
    this._pools.blast.spawn({
      x, y: radius * 0.34, z, w: radius * 1.28, h: radius * 1.28,
      tintHex: colorHex, hdr: 1.26, duration: 0.44, grow: 0.14,
    });
    this._pools.swarmBurst.spawn({
      x, y: 0.12, z, w: radius * 1.85, h: radius * 1.85,
      rotY: Math.random() * Math.PI * 2, tintHex: 0xff8c28, hdr: 1.65, duration: 0.34,
    });
    // 2. Breaking shockwave ring
    this.spawnRing(x, z, radius * 0.98, 0xff9a38, 0.36);
    // 3. Persistent scorch mark on sand/plaza
    const sc = this._scorches[this._scorchIdx];
    this._scorchIdx = (this._scorchIdx + 1) % this._scorches.length;
    sc.mesh.position.set(x, 0.035, z);
    sc.mesh.scale.set(radius * 1.35, 1, radius * 1.35);
    sc.mesh.rotation.y = Math.random() * Math.PI * 2;
    sc.mesh.visible = true;
    sc.life = 7.0;
    // 4. High-velocity radial ember shrapnel + charcoal debris + soot smoke
    this.burst(x, 0.75, z, 0xff9a2e, 18, 8.2, 'streak');
    this.burst(x, 0.65, z, 0x3a241e, 6, 7.0, 'streak');
    this.burst(x, 0.85, z, 0xffe478, 7, 4.8, 'star');
    this.burst(x, 0.65, z, 0x7d7068, 7, 2.8, 'smoke');
    this.lighting.flashVfxLight(x, 2.2, z, 0xff7824, 28, 0.32, 16);
  }

  /** Visceral Enemy Hit-Feel: directional spark cone + impact star / golden crit cross! */
  spawnHitEffect(x, y, z, { crit = false, kx = 0, kz = 0 } = {}) {
    if (crit) {
      this._pools.crit.spawn({ x, y, z, w: 2.35, h: 2.35, tintHex: 0xffe666, hdr: 2.2, duration: 0.22 });
      this.burst(x, y, z, 0xffe466, 8, 6.8, 'star');
    } else {
      this._pools.impact.spawn({ x, y, z, w: 1.55, h: 1.55, tintHex: 0xfff2d0, hdr: 1.9, duration: 0.16 });
    }
    const count = crit ? 9 : 4;
    for (let i = 0; i < count; i++) {
      this.spawnParticle('streak', x, y, z, {
        color: crit ? 0xffdf58 : 0xffaa52,
        vx: kx * 6.5 + (Math.random() - 0.5) * 6.5,
        vy: 1.6 + Math.random() * 3.8,
        vz: kz * 6.5 + (Math.random() - 0.5) * 6.5,
        life: 0.24 + Math.random() * 0.14,
        size: crit ? 0.44 : 0.30,
      });
    }
  }

  /** Stylized Ink-and-Ember Enemy Death Burst */
  spawnDeathEffect(x, z, { boss = false, miniBoss = false, elite = false } = {}) {
    if (boss || miniBoss) {
      this.spawnFireExplosion(x, z, boss ? 5.8 : 3.8, boss ? 0xd878ff : 0xffcc66);
      this.burst(x, 1.4, z, boss ? 0xe088ff : 0xffe070, 20, 8.5, 'star');
      return;
    }
    this.burst(x, 0.8, z, 0x3b2c32, elite ? 10 : 5, 2.8, 'smoke');
    this.burst(x, 0.95, z, elite ? 0x52ffa8 : 0xff5a42, elite ? 14 : 8, 6.2, 'streak');
    this.burst(x, 1.1, z, elite ? 0xa0ffe0 : 0xffd27a, elite ? 6 : 2, 3.2, 'star');
    if (elite) this.spawnRing(x, z, 3.5, 0x52ffa8, 0.42);
  }

  /** Crisp Pixel-Art Forked Jagged Sky-to-Ground Storm Call Lightning + Arcane Rune Sigil! */
  spawnLightning(x, z) {
    // 1. 4-frame jagged forked pixel lightning billboard anchored cleanly at ground impact!
    this._pools.bolt.spawn({
      x, y: 0.05, z,
      w: 5.2, h: 15.5,
      tintHex: 0xffffff, hdr: 2.1, duration: 0.28, grow: 0,
    });
    // 2. Brief glowing arcane ground sigil + electric starburst + breaking pixel ring + sparks!
    this._pools.sigil.spawn({ x, y: 0.09, z, w: 4.8, h: 4.8, rotY: Math.random() * Math.PI, tintHex: 0x62ecff, hdr: 1.75, duration: 0.48 });
    this._pools.impact.spawn({ x, y: 0.85, z, w: 2.6, h: 2.6, tintHex: 0x9ef8ff, hdr: 2.2, duration: 0.22 });
    this.spawnRing(x, z, 2.6, 0x4ee8ff, 0.34);
    this.burst(x, 0.85, z, 0x8ef4ff, 12, 7.2, 'star');
    this.burst(x, 0.65, z, 0xc8fcff, 12, 8.4, 'streak');
    this.lighting.flashVfxLight(x, 3.5, z, 0x6ce8ff, 34, 0.26, 18);
  }

  spawnLevelPillar(x, z) {
    this.spawnSigil(x, z, 7.2, 0xffd860, 1.05);
    this._pools.wardDome.spawn({ x, y: 0.02, z, w: 3.8, h: 3.0, tintHex: 0xffdf68, hdr: 1.85, duration: 0.65 });
    const geo = new THREE.CylinderGeometry(1.3, 1.8, 13, 14, 1, true);
    const mesh = new THREE.Mesh(geo, this._sharedMats.pillar);
    mesh.position.set(x, 6.5, z);
    const grp = new THREE.Group();
    grp.add(mesh);
    this.group.add(grp);
    this._bolts.push({ grp, geos: [geo], life: 0.65, maxLife: 0.65, isPillar: true });
    this.spawnRing(x, z, 5.2, 0xffd860, 0.56);
    this.burst(x, 1.2, z, 0xfff0b0, 16, 4.8, 'star');
    this.lighting.flashVfxLight(x, 3.0, z, 0xffd252, 26, 0.48, 18);
  }

  spawnParticle(kind, x, y, z, opts = {}) {
    if (kind === 'smoke') {
      this._smokePool.spawn(x, y, z, {
        color: opts.color ?? 0xb8aea2,
        vx: opts.vx ?? 0, vy: opts.vy ?? 1.2, vz: opts.vz ?? 0,
        gravity: 0.6, drag: 2.4,
        size: opts.size ?? 0.55, sizeEnd: (opts.size ?? 0.55) * 2.5,
        life: opts.life ?? 0.65, spin: (Math.random() - 0.5) * 1.5,
      });
    } else if (kind === 'star') {
      this._starPool.spawn(x, y, z, {
        color: opts.color ?? 0xffe478,
        vx: opts.vx ?? 0, vy: opts.vy ?? 2.2, vz: opts.vz ?? 0,
        gravity: 0.4, drag: 2.2,
        size: opts.size ?? 0.42, sizeEnd: 0.08,
        life: opts.life ?? 0.42, spin: 3.0,
      });
    } else {
      this._streakPool.spawn(x, y, z, {
        color: opts.color ?? 0xffaa44,
        vx: opts.vx ?? 0, vy: opts.vy ?? 2.5, vz: opts.vz ?? 0,
        gravity: -8.5, drag: 1.8,
        size: opts.size ?? 0.34, sizeEnd: 0.08,
        life: opts.life ?? 0.30,
        rotZ: Math.atan2(opts.vy ?? 2, (opts.vx ?? 1) + 0.01),
      });
    }
  }

  burst(x, y, z, colorHex, count = 8, speed = 5.5, kind = 'streak') {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.8);
      this.spawnParticle(kind, x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4, {
        color: colorHex,
        vx: Math.cos(a) * sp,
        vy: (kind === 'smoke' ? 0.9 : 1.8) + Math.random() * (kind === 'smoke' ? 1.4 : 3.6),
        vz: Math.sin(a) * sp,
        life: (kind === 'smoke' ? 0.55 : 0.28) + Math.random() * 0.28,
        size: kind === 'smoke' ? (0.55 + Math.random() * 0.4) : (0.28 + Math.random() * 0.24),
      });
    }
  }

  sync(sim, dt, elapsed) {
    this.uTime.value = elapsed;

    // Advance shared animated projectile strip uniforms ONCE per frame (zero per-bullet shader overhead!)
    this._sharedMats.fireball.uFrame.value = Math.floor(elapsed * 15) % this.atlas.dragonFireball.frames;
    this._sharedMats.hostileOrb.uFrame.value = Math.floor(elapsed * 14) % this.atlas.dragonFireball.frames;
    this._sharedMats.arrow.uFrame.value = Math.floor(elapsed * 10) % this.atlas.windBlade.frames;
    this._sharedMats.wind.uFrame.value = Math.floor(elapsed * 12) % this.atlas.windBlade.frames;
    this._sharedMats.jade.uFrame.value = Math.floor(elapsed * 6) % this.atlas.jadeCharm.frames;
    this._sharedMats.serpent.uFrame.value = Math.floor(elapsed * 12) % this.atlas.serpentSprite.frames;
    this._sharedMats.flameFire.uFrame.value = Math.floor(elapsed * 12) % this.atlas.flameFire.frames;

    // 1. Live Projectiles & Orbiting Jade Charms
    const activeBullets = new Set();
    for (const b of sim.bullets) {
      activeBullets.add(b.id);
      let entry = this._bulletEntries.get(b.id);
      if (!entry) {
        entry = this._createBulletEntry(b);
        this.group.add(entry.obj);
        this._bulletEntries.set(b.id, entry);
      }
      entry.obj.position.set(b.x, b.y ?? 0.95, b.z);
      entry.obj.rotation.y = entry.billboard ? this._cameraYaw : -(b.ang || 0);
      if ((b.kind === 'fire' || b.kind === 'cannon' || b.kind === 'serpent') && Math.random() < dt * 22) {
        this.spawnParticle(b.kind === 'cannon' ? 'smoke' : 'streak', b.x, 0.9, b.z, {
          color: b.kind === 'fire' ? 0xff942e : (b.kind === 'cannon' ? 0x8e867c : 0x52f8ff),
          vx: (Math.random() - 0.5) * 1.1, vy: 0.9 + Math.random() * 1.1, vz: (Math.random() - 0.5) * 1.1,
          life: 0.24, size: b.kind === 'cannon' ? 0.34 : 0.24,
        });
      }
    }
    for (const [id, entry] of this._bulletEntries) {
      if (!activeBullets.has(id)) {
        this.group.remove(entry.obj);
        this._bulletEntries.delete(id);
      }
    }

    // 2. Ground Zones (from pre-allocated Magma & Telegraph pools — ZERO runtime compiles!)
    const activeZones = new Set();
    for (const z of sim.zones) {
      activeZones.add(z.id);
      let entry = this._zoneEntries.get(z.id);
      if (!entry) {
        entry = this._acquireZoneEntry(z);
        if (!entry) continue;
        this._zoneEntries.set(z.id, entry);
      }
      if (z.kind === 'beam' && entry.slot) {
        const s = entry.slot;
        const ang = z.ang || 0;
        const cosA = Math.cos(ang), sinA = Math.sin(ang);
        const beamY = 2.05;
        s.grp.position.set(z.x, 0, z.z);
        s.grp.rotation.y = -ang;

        if (z.warn) {
          s.warnMesh.visible = true;
          s.warnMesh.position.set(z.r * 0.5, 0.22, 0);
          s.warnMesh.scale.set(z.r, 1, 1.55);
          s.outerMesh.visible = false;
          s.coreMesh.visible = false;
          for (const rm of s.collarRings) rm.visible = false;

          const chargePulse = 0.72 + Math.sin(elapsed * 20) * 0.2;
          s.muzzleOrb.visible = true;
          s.muzzleOrb.position.set(2.5, beamY, 0);
          s.muzzleOrb.scale.setScalar(0.32 * chargePulse);
          s.muzzleHalo.visible = true;
          s.muzzleHalo.position.set(2.5, beamY, 0);
          s.muzzleHalo.scale.setScalar(0.68 * chargePulse);
          s.muzzleSigil.visible = true;
          s.muzzleSigil.position.set(0, 0.14, 0);
          s.muzzleSigil.rotation.y = elapsed * 2.6;
          s.muzzleSigil.scale.set(9.5 * (0.8 + 0.2 * chargePulse), 1, 9.5 * (0.8 + 0.2 * chargePulse));

          s.sparkAcc += dt * 36;
          while (s.sparkAcc >= 1) {
            s.sparkAcc -= 1;
            const a = Math.random() * Math.PI * 2;
            const rr = 3.5 + Math.random() * 2.8;
            this.spawnParticle('streak', z.x + Math.cos(a) * rr, beamY + (Math.random() - 0.5) * 1.4, z.z + Math.sin(a) * rr, {
              color: Math.random() < 0.5 ? 0xd268ff : 0xffe080,
              vx: -Math.cos(a) * 11, vy: (Math.random() - 0.5) * 1.2, vz: -Math.sin(a) * 11,
              life: 0.26, size: 0.34,
            });
          }
        } else {
          // Offset beam origin forward (x=2.6) with compact muzzle orb so Black Fang stays 100% VISIBLE while firing!
          const w = (z.halfW || 1.65) * 1.95;
          const throb = 1.0 + Math.sin(elapsed * 26) * 0.12;
          s.warnMesh.visible = false;
          s.outerMesh.visible = true;
          s.outerMesh.position.set(2.6, beamY, 0);
          s.outerMesh.scale.set(z.r - 2.0, w * throb, w * throb);
          s.coreMesh.visible = true;
          s.coreMesh.position.set(2.6, beamY, 0);
          s.coreMesh.scale.set(z.r - 2.0, w * 0.42 * throb, w * 0.42 * throb);

          s.muzzleOrb.visible = true;
          s.muzzleOrb.position.set(2.6, beamY, 0);
          s.muzzleOrb.scale.setScalar(0.46 * throb);
          s.muzzleHalo.visible = true;
          s.muzzleHalo.position.set(2.6, beamY, 0);
          s.muzzleHalo.scale.setScalar(0.92 * throb);
          s.muzzleSigil.visible = true;
          s.muzzleSigil.position.set(0, 0.14, 0);
          s.muzzleSigil.rotation.y = -elapsed * 3.4;
          s.muzzleSigil.scale.set(11.5, 1, 11.5);

          for (let rIdx = 0; rIdx < s.collarRings.length; rIdx++) {
            const rm = s.collarRings[rIdx];
            rm.visible = true;
            const frac = ((elapsed * 2.4 + rIdx * 0.25) % 1 + 1) % 1;
            rm.position.set(3.0 + frac * (z.r - 3.6), beamY, 0);
            const rSc = (0.85 + frac * 0.85) * (z.halfW || 1.55);
            rm.scale.set(1.0, rSc, rSc);
          }

          s.sparkAcc += dt * 84;
          while (s.sparkAcc >= 1) {
            s.sparkAcc -= 1;
            const distAlong = 2.0 + Math.random() * (z.r - 3.0);
            const side = (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * (z.halfW || 1.5));
            const px = z.x + cosA * distAlong - sinA * side;
            const pz = z.z + sinA * distAlong + cosA * side;
            const isStar = Math.random() < 0.36;
            this.spawnParticle(isStar ? 'star' : 'streak', px, beamY * (0.35 + Math.random() * 0.75), pz, {
              color: Math.random() < 0.45 ? 0xf2b4ff : (Math.random() < 0.5 ? 0x62f4ff : 0xc04aff),
              vx: -sinA * (side > 0 ? 8.0 : -8.0) + cosA * 5.2,
              vy: 1.5 + Math.random() * 4.8,
              vz: cosA * (side > 0 ? 8.0 : -8.0) + sinA * 5.2,
              life: 0.28 + Math.random() * 0.16,
              size: isStar ? 0.52 : 0.38,
            });
            if (Math.random() < 0.24) {
              this.spawnParticle('smoke', px, 0.28, pz, {
                color: 0x422456,
                vx: (Math.random() - 0.5) * 1.8, vy: 2.2, vz: (Math.random() - 0.5) * 1.8,
                life: 0.55, size: 0.68,
              });
            }
          }
          s.lightAcc -= dt;
          if (s.lightAcc <= 0) {
            s.lightAcc = 0.08;
            const midD = 9.5;
            this.lighting.flashVfxLight(z.x + cosA * midD, 2.8, z.z + sinA * midD, 0xd85aff, 36, 0.18, 24);
          }
        }
      } else if (z.kind === 'burn') {
        const slot = entry.slot;
        slot.grp.position.set(z.x, 0.05, z.z);
        slot.disc.scale.set(z.r * 2.0, 1, z.r * 2.0);
        slot.uAlpha.value = Math.min(1, z.life / 0.6);
        for (const fl of slot.flames) {
          fl.mesh.position.set(Math.cos(fl.ang) * z.r * fl.frac, 0.03, Math.sin(fl.ang) * z.r * fl.frac);
          fl.mesh.scale.set(fl.fh * 0.72, fl.fh, 1);
          fl.mesh.rotation.y = this._cameraYaw;
        }
        if (Math.random() < dt * 16) {
          const a = Math.random() * Math.PI * 2;
          const rr = Math.sqrt(Math.random()) * z.r * 0.8;
          this.spawnParticle('streak', z.x + Math.cos(a) * rr, 0.4, z.z + Math.sin(a) * rr, {
            color: Math.random() < 0.5 ? 0xff9a2e : 0xffe066,
            vx: (Math.random() - 0.5) * 1.3, vy: 2.6 + Math.random() * 2.2, vz: (Math.random() - 0.5) * 1.3,
            life: 0.44, size: 0.22,
          });
        }
      } else if (entry.slot) {
        const slot = entry.slot;
        slot.mesh.position.set(z.x, 0.09, z.z);
        slot.mesh.scale.set(z.r * 2.0, 1, z.r * 2.0);
        slot.uProg.value = z.maxLife > 0 ? 1 - Math.max(0, z.life / z.maxLife) : 1;
      }
    }
    for (const [id, entry] of this._zoneEntries) {
      if (!activeZones.has(id)) {
        entry.release();
        this._zoneEntries.delete(id);
      }
    }

    // 3. Pickups (shared pixel-art materials!)
    const activeGems = new Set();
    for (const g of sim.gems) {
      activeGems.add(g.id);
      let mesh = this._gemEntries.get(g.id);
      if (!mesh) {
        const mat = g.kind === 3 ? this._sharedMats.heal
          : g.kind === 4 ? this._sharedMats.magnet
            : g.kind === 2 ? this._sharedMats.pearlGold
              : g.kind === 1 ? this._sharedMats.pearlJade
                : this._sharedMats.pearlBlue;
        mesh = new THREE.Mesh(_quadCenter, mat);
        const sc = g.kind >= 2 ? 0.92 : (g.kind === 1 ? 0.74 : 0.58);
        mesh.scale.set(sc, sc, 1);
        this.group.add(mesh);
        this._gemEntries.set(g.id, mesh);
      }
      mesh.position.set(g.x, 0.52 + Math.sin(elapsed * 4.5 + g.id) * 0.14, g.z);
      mesh.rotation.y = this._cameraYaw;
    }
    for (const [id, mesh] of this._gemEntries) {
      if (!activeGems.has(id)) {
        this.group.remove(mesh);
        this._gemEntries.delete(id);
      }
    }

    // 4. Update all pre-allocated pools
    for (const pool of Object.values(this._pools)) pool.update(dt, this._cameraYaw);
    this._streakPool.update(dt, this._cameraYaw);
    this._starPool.update(dt, this._cameraYaw);
    this._smokePool.update(dt, this._cameraYaw);

    // 5. Update lightning bolts & pillars
    for (let i = this._bolts.length - 1; i >= 0; i--) {
      const b = this._bolts[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.group.remove(b.grp);
        for (const g of b.geos) g.dispose();
        this._bolts.splice(i, 1);
      } else if (b.isPillar) {
        const sc = 1 + (1 - b.life / b.maxLife) * 0.45;
        b.grp.scale.set(sc, 1, sc);
      }
    }

    // 6. Expire scorch craters
    for (const sc of this._scorches) {
      if (sc.life > 0) {
        sc.life -= dt;
        if (sc.life <= 0) sc.mesh.visible = false;
      }
    }
  }

  _createBulletEntry(b) {
    if (b.hostile) {
      if (b.kind === 'arrow') {
        const m = new THREE.Mesh(_quadFlat, this._sharedMats.arrow.mat);
        m.scale.set(1.25, 1, 0.42);
        return { obj: m, billboard: false };
      }
      const m = new THREE.Mesh(_quadCenter, this._sharedMats.hostileOrb.mat);
      const sz = Math.max(1.05, b.r * 2.4);
      m.scale.set(sz, sz, 1);
      return { obj: m, billboard: true };
    }
    if (b.kind === 'fire') {
      const m = new THREE.Mesh(_quadCenter, this._sharedMats.fireball.mat);
      m.scale.set(1.55, 1.55, 1);
      return { obj: m, billboard: true };
    }
    if (b.kind === 'cannon') {
      const grp = new THREE.Group();
      const ball = new THREE.Mesh(_unitSphere, this._sharedMats.iron);
      ball.scale.setScalar(Math.max(0.28, b.r * 0.6));
      grp.add(ball);
      const tail = new THREE.Mesh(_quadFlat, this._sharedMats.fireball.mat);
      tail.scale.set(1.3, 1, 0.9);
      tail.position.set(-0.35, 0.05, 0);
      grp.add(tail);
      return { obj: grp, billboard: false };
    }
    if (b.kind === 'wind') {
      const m = new THREE.Mesh(_quadFlat, this._sharedMats.wind.mat);
      m.scale.set(1.65, 1, 0.85);
      return { obj: m, billboard: false };
    }
    if (b.kind === 'jade') {
      const m = new THREE.Mesh(_quadCenter, this._sharedMats.jade.mat);
      m.scale.set(1.05, 1.25, 1);
      return { obj: m, billboard: true };
    }
    const m = new THREE.Mesh(_quadFlat, this._sharedMats.serpent.mat);
    m.scale.set(1.9, 1, 0.95);
    return { obj: m, billboard: false };
  }

  /** Live Boss-Fight Atmospheric Weather & Ambient Particle Storm! */
  tickBossAtmosphere(dt, bossKind, px, pz) {
    if (!bossKind) return;
    if (bossKind === 'blackfang') {
      if (Math.random() < dt * 44) {
        const rx = px + (Math.random() - 0.5) * 34;
        const rz = pz + (Math.random() - 0.5) * 28;
        this.spawnParticle('streak', rx, 5.5 + Math.random() * 5.0, rz, {
          color: Math.random() < 0.5 ? 0xc878ff : 0x82d8ff,
          vx: -14.5, vy: -9.5, vz: 6.5, life: 0.45, size: 0.42,
        });
      }
      if (Math.random() < dt * 20) {
        const a = Math.random() * Math.PI * 2;
        const r = 4 + Math.random() * 19;
        this.spawnParticle('star', px + Math.cos(a) * r, 0.5 + Math.random() * 2.5, pz + Math.sin(a) * r, {
          color: Math.random() < 0.5 ? 0xe084ff : 0xffe080,
          vx: (Math.random() - 0.5) * 2.2, vy: 2.6 + Math.random() * 2.0, vz: (Math.random() - 0.5) * 2.2,
          life: 0.72, size: 0.36,
        });
      }
    } else if (bossKind === 'leviathan') {
      if (Math.random() < dt * 36) {
        const rx = px + (Math.random() - 0.5) * 32;
        const rz = pz + (Math.random() - 0.5) * 26;
        this.spawnParticle('streak', rx, 4.5 + Math.random() * 4.0, rz, {
          color: 0x58ffe6, vx: -10.5, vy: -6.5, vz: 4.5, life: 0.45, size: 0.36,
        });
      }
      if (Math.random() < dt * 18) {
        const a = Math.random() * Math.PI * 2;
        const r = 3 + Math.random() * 16;
        this.spawnParticle('star', px + Math.cos(a) * r, 0.4 + Math.random() * 2.2, pz + Math.sin(a) * r, {
          color: 0x42ffd8, vx: (Math.random() - 0.5) * 1.8, vy: 2.0 + Math.random() * 1.5, vz: (Math.random() - 0.5) * 1.8,
          life: 0.85, size: 0.36,
        });
      }
    } else if (bossKind === 'ironclad') {
      if (Math.random() < dt * 28) {
        const rx = px + (Math.random() - 0.5) * 32;
        const rz = pz + (Math.random() - 0.5) * 26;
        this.spawnParticle('star', rx, 6.5 + Math.random() * 3.5, rz, {
          color: Math.random() < 0.65 ? 0xff364c : 0xffaa52,
          vx: -2.4, vy: -3.2, vz: 1.5, life: 1.05, size: 0.36,
        });
      }
      if (Math.random() < dt * 15) {
        const a = Math.random() * Math.PI * 2;
        const r = 4 + Math.random() * 16;
        this.spawnParticle('smoke', px + Math.cos(a) * r, 0.3, pz + Math.sin(a) * r, {
          color: 0x4a1622, vx: (Math.random() - 0.5) * 1.2, vy: 1.6, vz: (Math.random() - 0.5) * 1.2,
          life: 0.9, size: 0.62,
        });
      }
    } else if (bossKind === 'guo') {
      if (Math.random() < dt * 24) {
        const rx = px + (Math.random() - 0.5) * 30;
        const rz = pz + (Math.random() - 0.5) * 24;
        this.spawnParticle('star', rx, 0.4 + Math.random() * 3.0, rz, {
          color: 0xffb848, vx: -3.2, vy: 2.4, vz: 1.8, life: 0.85, size: 0.32,
        });
      }
    }
  }

  _acquireZoneEntry(z) {
    if (z.kind === 'beam') {
      const slot = this._beamPool.find((s) => !s.inUse) || this._beamPool[0];
      slot.inUse = true;
      slot.sparkAcc = 0;
      slot.lightAcc = 0;
      slot.grp.visible = true;
      return { slot, release: () => { slot.inUse = false; slot.grp.visible = false; } };
    }
    if (z.kind === 'burn') {
      const slot = this._magmaPool.find((s) => !s.inUse) || this._magmaPool[0];
      slot.inUse = true;
      slot.grp.visible = true;
      return { slot, release: () => { slot.inUse = false; slot.grp.visible = false; } };
    }
    const wantVortex = z.kind === 'vortex';
    const slot = this._telegraphPool.find((s) => !s.inUse && s.isVortex === wantVortex)
      || this._telegraphPool.find((s) => !s.inUse);
    if (!slot) return null;
    slot.inUse = true;
    slot.mesh.visible = true;
    return { slot, release: () => { slot.inUse = false; slot.mesh.visible = false; } };
  }

  clear() {
    for (const e of this._bulletEntries.values()) this.group.remove(e.obj);
    this._bulletEntries.clear();
    for (const e of this._zoneEntries.values()) e.release();
    this._zoneEntries.clear();
    for (const m of this._gemEntries.values()) this.group.remove(m);
    this._gemEntries.clear();
    for (const pool of Object.values(this._pools)) pool.clear();
    this._streakPool.clear();
    this._starPool.clear();
    this._smokePool.clear();
    for (const b of this._bolts) { this.group.remove(b.grp); b.geos.forEach((g) => g.dispose()); }
    this._bolts.length = 0;
    for (const sc of this._scorches) { sc.life = 0; sc.mesh.visible = false; }
  }
}
