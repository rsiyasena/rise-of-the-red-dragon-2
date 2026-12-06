import * as THREE from 'three/webgpu';

const _unitSphere = new THREE.SphereGeometry(1, 10, 8);
const _unitRing = new THREE.RingGeometry(0.84, 1.0, 32);
_unitRing.rotateX(-Math.PI / 2);
const _unitDisc = new THREE.CircleGeometry(1, 28);
_unitDisc.rotateX(-Math.PI / 2);
const _unitPlane = new THREE.PlaneGeometry(1, 1);
_unitPlane.rotateX(-Math.PI / 2);
const _unitBox = new THREE.BoxGeometry(1, 1, 1);
const _unitOcta = new THREE.OctahedronGeometry(0.42, 0);

function makeGlowMat(colorHex, opacity = 0.9, additive = true) {
  return new THREE.MeshBasicNodeMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

/**
 * 3D HD-2D Combat VFX, Projectiles, Telegraphs, Pearls & Particle Bursts.
 * Uses glowing HDR colors (>1.0 via bright additive meshes) so TSL Bloom makes
 * slashes, fire talismans, storm lightning, jade charms, pearls, and boss beams pop!
 */
export class CombatFX {
  constructor(scene, lighting) {
    this.scene = scene;
    this.lighting = lighting;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this._transients = []; // short-lived slashes, rings, bolts, sparks
    this._bulletMeshes = new Map();
    this._zoneMeshes = new Map();
    this._gemMeshes = new Map();
    this._particles = [];

    // Reusable glowing materials
    this._mats = {
      cannon: makeGlowMat(0xff9c38, 1.0, false),
      cannonHostile: makeGlowMat(0xff3848, 1.0, true),
      arrow: makeGlowMat(0xffd268, 0.95, true),
      wind: makeGlowMat(0x98ffe8, 0.9, true),
      fire: makeGlowMat(0xff6b22, 0.95, true),
      jade: makeGlowMat(0x4effa6, 0.95, true),
      serpent: makeGlowMat(0x3ce8ff, 0.92, true),
      gem0: makeGlowMat(0x48dcff, 0.95, true),
      gem1: makeGlowMat(0x52ff98, 0.95, true),
      gem2: makeGlowMat(0xffd855, 0.98, true),
      heal: makeGlowMat(0xff6888, 0.95, true),
      magnet: makeGlowMat(0x88b8ff, 0.95, true),
      burnZone: makeGlowMat(0xff5a18, 0.36, true),
      warnZone: makeGlowMat(0xff2442, 0.34, true),
      vortexZone: makeGlowMat(0x9c42ff, 0.38, true),
      beamWarn: makeGlowMat(0xff3a88, 0.42, true),
      beamLive: makeGlowMat(0xd46eff, 0.95, true),
    };
  }

  /** Spawn a dramatic sweeping crescent slash on the XZ combat plane */
  spawnSlash(x, z, angle, radius, arc, colorHex = 0x58f0e8, duration = 0.24) {
    const geo = new THREE.RingGeometry(radius * 0.42, radius, 22, 1, -arc / 2, arc);
    geo.rotateX(-Math.PI / 2);
    const mat = makeGlowMat(colorHex, 0.92, true);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.95, z);
    mesh.rotation.y = -angle;
    this.group.add(mesh);
    this._transients.push({ mesh, geo, mat, life: duration, maxLife: duration, kind: 'slash' });
  }

  /** Spawn an expanding shockwave ring (cannon explosion, slam, level-up) */
  spawnRing(x, z, maxR, colorHex = 0xff9238, duration = 0.38) {
    const mat = makeGlowMat(colorHex, 0.9, true);
    const mesh = new THREE.Mesh(_unitRing, mat);
    mesh.position.set(x, 0.25, z);
    mesh.scale.set(0.5, 1, 0.5);
    this.group.add(mesh);
    this._transients.push({ mesh, geo: null, mat, life: duration, maxLife: duration, kind: 'ring', maxR });
  }

  /** Spawn a sky-to-ground jagged 3D lightning bolt column */
  spawnLightning(x, z, colorHex = 0x8ef2ff) {
    const pts = [];
    for (let i = 0; i <= 7; i++) {
      const y = (i / 7) * 16;
      const jitter = i === 0 || i === 7 ? 0 : 0.75;
      pts.push(new THREE.Vector3(
        x + (Math.random() - 0.5) * jitter * 2,
        y,
        z + (Math.random() - 0.5) * jitter * 2
      ));
    }
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.16, 5, false);
    const mat = makeGlowMat(colorHex, 1.0, true);
    const mesh = new THREE.Mesh(geo, mat);
    this.group.add(mesh);
    this._transients.push({ mesh, geo, mat, life: 0.24, maxLife: 0.24, kind: 'fade' });
    this.spawnRing(x, z, 2.4, colorHex, 0.32);
    this.lighting.flashVfxLight(x, 3.0, z, colorHex, 28, 0.22, 16);
  }

  /** Spawn a celebratory gold level-up pillar around the player */
  spawnLevelPillar(x, z) {
    const geo = new THREE.CylinderGeometry(1.4, 1.8, 12, 16, 1, true);
    const mat = makeGlowMat(0xffd252, 0.72, true);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 6.0, z);
    this.group.add(mesh);
    this._transients.push({ mesh, geo, mat, life: 0.65, maxLife: 0.65, kind: 'pillar' });
    this.spawnRing(x, z, 4.8, 0xffd252, 0.55);
    this.lighting.flashVfxLight(x, 2.8, z, 0xffd252, 26, 0.5, 18);
  }

  /** Burst glowing 3D spark cubes for hits, deaths, explosions, heals */
  burst(x, y, z, colorHex, count = 8, speed = 5.5, scale = 0.22) {
    if (this._particles.length > 220) return;
    for (let i = 0; i < count; i++) {
      const mat = makeGlowMat(colorHex, 0.95, true);
      const mesh = new THREE.Mesh(_unitBox, mat);
      mesh.position.set(x, y, z);
      mesh.scale.setScalar(scale * (0.6 + Math.random() * 0.8));
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.85);
      this.group.add(mesh);
      this._particles.push({
        mesh, mat,
        vx: Math.cos(a) * sp,
        vy: 1.5 + Math.random() * 4.2,
        vz: Math.sin(a) * sp,
        life: 0.24 + Math.random() * 0.26,
        maxLife: 0.5,
      });
    }
  }

  /** Sync live projectiles, ground zones, and pearls/pickups from simulation state */
  sync(sim, dt, elapsed) {
    // 1. Bullets / Projectiles / Orbiting Jade Charms
    const activeBullets = new Set();
    for (const b of sim.bullets) {
      activeBullets.add(b.id);
      let mesh = this._bulletMeshes.get(b.id);
      if (!mesh) {
        mesh = this._createBulletMesh(b);
        this.group.add(mesh);
        this._bulletMeshes.set(b.id, mesh);
      }
      mesh.position.set(b.x, b.y ?? 0.95, b.z);
      if (b.kind === 'wind' || b.kind === 'jade') {
        mesh.rotation.y = elapsed * 10 + b.id;
      } else {
        mesh.rotation.y = -(b.ang || 0);
      }
    }
    for (const [id, mesh] of this._bulletMeshes) {
      if (!activeBullets.has(id)) {
        this.group.remove(mesh);
        this._bulletMeshes.delete(id);
      }
    }

    // 2. Ground Zones (fire pools, boss slam/mortar/vortex telegraphs, sweeping hyper-beam!)
    const activeZones = new Set();
    for (const z of sim.zones) {
      activeZones.add(z.id);
      let entry = this._zoneMeshes.get(z.id);
      if (!entry) {
        entry = this._createZoneMesh(z);
        this.group.add(entry.group);
        this._zoneMeshes.set(z.id, entry);
      }
      entry.group.position.set(z.x, 0.08, z.z);
      if (z.kind === 'beam') {
        entry.group.rotation.y = -(z.ang || 0);
        entry.fill.material = z.warn ? this._mats.beamWarn : this._mats.beamLive;
        const width = z.warn ? 0.55 : z.halfW * 2.0;
        entry.fill.scale.set(z.r, 1, width);
        entry.fill.position.set(z.r * 0.5, 0.32, 0);
      } else {
        const prog = z.maxLife > 0 ? 1 - Math.max(0, z.life / z.maxLife) : 1;
        entry.ring.scale.set(z.r, 1, z.r);
        if (z.warn) {
          // Filling inner disc shows exact detonation timing!
          const inner = Math.max(0.05, prog) * z.r;
          entry.fill.scale.set(inner, 1, inner);
        } else {
          const pulse = 0.92 + Math.sin(elapsed * 12 + z.id) * 0.08;
          entry.fill.scale.set(z.r * pulse, 1, z.r * pulse);
        }
      }
    }
    for (const [id, entry] of this._zoneMeshes) {
      if (!activeZones.has(id)) {
        this.group.remove(entry.group);
        this._zoneMeshes.delete(id);
      }
    }

    // 3. Pickups (Pearls, Heal Bao, Luopan Magnet)
    const activeGems = new Set();
    for (const g of sim.gems) {
      activeGems.add(g.id);
      let mesh = this._gemMeshes.get(g.id);
      if (!mesh) {
        const mat = g.kind === 3 ? this._mats.heal
          : g.kind === 4 ? this._mats.magnet
            : g.kind === 2 ? this._mats.gem2
              : g.kind === 1 ? this._mats.gem1
                : this._mats.gem0;
        mesh = new THREE.Mesh(_unitOcta, mat);
        const sc = g.kind >= 2 ? 1.15 : (g.kind === 1 ? 0.85 : 0.62);
        mesh.scale.setScalar(sc);
        this.group.add(mesh);
        this._gemMeshes.set(g.id, mesh);
      }
      mesh.position.set(g.x, 0.55 + Math.sin(elapsed * 4.2 + g.id) * 0.16, g.z);
      mesh.rotation.y = elapsed * 2.6 + g.id;
    }
    for (const [id, mesh] of this._gemMeshes) {
      if (!activeGems.has(id)) {
        this.group.remove(mesh);
        this._gemMeshes.delete(id);
      }
    }

    // 4. Update short-lived transients
    for (let i = this._transients.length - 1; i >= 0; i--) {
      const tr = this._transients[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.group.remove(tr.mesh);
        if (tr.geo) tr.geo.dispose();
        tr.mat.dispose();
        this._transients.splice(i, 1);
        continue;
      }
      const k = tr.life / tr.maxLife;
      if (tr.kind === 'slash') {
        tr.mat.opacity = k * 0.92;
        const grow = 1.0 + (1 - k) * 0.14;
        tr.mesh.scale.set(grow, 1, grow);
      } else if (tr.kind === 'ring') {
        const rad = tr.maxR * (0.18 + (1 - k) * 0.82);
        tr.mesh.scale.set(rad, 1, rad);
        tr.mat.opacity = k * 0.85;
      } else if (tr.kind === 'pillar') {
        tr.mat.opacity = k * 0.72;
        tr.mesh.scale.set(1 + (1 - k) * 0.5, 1, 1 + (1 - k) * 0.5);
      } else {
        tr.mat.opacity = k;
      }
    }

    // 5. Update spark particles
    for (let i = this._particles.length - 1; i >= 0; i--) {
      const p = this._particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        p.mat.dispose();
        this._particles.splice(i, 1);
        continue;
      }
      p.vy -= 12.5 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.1, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      p.mat.opacity = Math.min(1, (p.life / p.maxLife) * 1.4);
    }
  }

  _createBulletMesh(b) {
    if (b.hostile) {
      if (b.kind === 'arrow') {
        const m = new THREE.Mesh(_unitBox, this._mats.arrow);
        m.scale.set(0.85, 0.12, 0.16);
        return m;
      }
      const m = new THREE.Mesh(_unitSphere, this._mats.cannonHostile);
      m.scale.setScalar(Math.max(0.32, b.r * 0.85));
      return m;
    }
    if (b.kind === 'cannon') {
      const grp = new THREE.Group();
      const ironMat = new THREE.MeshLambertNodeMaterial({ color: 0x2a2932, emissive: 0x4a2210, emissiveIntensity: 0.6 });
      const ball = new THREE.Mesh(_unitSphere, ironMat);
      ball.scale.setScalar(Math.max(0.32, b.r * 0.68));
      grp.add(ball);
      const halo = new THREE.Mesh(_unitSphere, this._mats.fire);
      halo.scale.setScalar(Math.max(0.42, b.r * 0.88));
      halo.position.set(-0.22, 0.06, 0);
      grp.add(halo);
      return grp;
    }
    if (b.kind === 'wind') {
      const m = new THREE.Mesh(_unitBox, this._mats.wind);
      m.scale.set(1.1, 0.14, 0.35);
      return m;
    }
    if (b.kind === 'fire') {
      const m = new THREE.Mesh(_unitOcta, this._mats.fire);
      m.scale.setScalar(1.1);
      return m;
    }
    if (b.kind === 'jade') {
      const m = new THREE.Mesh(_unitBox, this._mats.jade);
      m.scale.set(0.42, 0.72, 0.18);
      return m;
    }
    // serpent homing spirit
    const m = new THREE.Mesh(_unitSphere, this._mats.serpent);
    m.scale.set(0.9, 0.35, 0.45);
    return m;
  }

  _createZoneMesh(z) {
    const group = new THREE.Group();
    if (z.kind === 'beam') {
      const fill = new THREE.Mesh(_unitPlane, this._mats.beamWarn);
      group.add(fill);
      return { group, fill, ring: fill };
    }
    const mat = z.kind === 'burn' ? this._mats.burnZone
      : z.kind === 'vortex' ? this._mats.vortexZone
        : this._mats.warnZone;
    const fill = new THREE.Mesh(_unitDisc, mat);
    const ringMat = z.kind === 'burn' ? this._mats.fire : this._mats.cannonHostile;
    const ring = new THREE.Mesh(_unitRing, ringMat);
    ring.position.y = 0.03;
    group.add(fill);
    group.add(ring);
    return { group, fill, ring };
  }

  clear() {
    for (const m of this._bulletMeshes.values()) this.group.remove(m);
    this._bulletMeshes.clear();
    for (const e of this._zoneMeshes.values()) this.group.remove(e.group);
    this._zoneMeshes.clear();
    for (const m of this._gemMeshes.values()) this.group.remove(m);
    this._gemMeshes.clear();
    for (const tr of this._transients) {
      this.group.remove(tr.mesh);
      if (tr.geo) tr.geo.dispose();
      tr.mat.dispose();
    }
    this._transients.length = 0;
  }
}
