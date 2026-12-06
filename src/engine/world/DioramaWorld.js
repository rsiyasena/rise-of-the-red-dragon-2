import * as THREE from 'three/webgpu';
import {
  uniform,
  positionWorld,
  float,
  vec2,
  vec3,
  vec4,
  sin,
  cos,
  floor,
  fract,
  mix,
  smoothstep,
  length,
  max,
  pow,
  abs,
} from 'three/tsl';
import { RNG, clamp } from '../utils/math.js';

/**
 * South China Sea HD-2D 2.5D Diorama Island ("Dragon's Cove").
 * - Playable island radius ~42 units (84x84 world units = spacious Survivors kiting arena!)
 * - Surrounded by infinite TSL animated pixel-art ocean with shore foam & HDR blooming sun/moon glints
 * - Central granite temple plaza, timber pirate pier, moored Red Dragon junk ship,
 *   pagoda shrine, leaning 3D palm trees, glowing Chinese red lanterns, bamboo & coastal rocks
 * - Crisp circle colliders for smooth sliding navigation
 */
export class DioramaWorld {
  constructor(scene, textures, lighting) {
    this.scene = scene;
    this.textures = textures;
    this.lighting = lighting;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.islandRadius = 42.0;
    this.colliders = []; // { x, z, r }
    this.swayNodes = []; // palms / banners / ship bob
    this.uTime = uniform(0);
    this.uStorm = uniform(0);

    this._buildWater();
    this._buildTerrain();
    this._buildLandmarks();
    this._buildFoliageAndLanterns();
    this._buildAtmosphereParticles();
    this._buildBossArenaWall();
  }

  _buildWater() {
    const geo = new THREE.PlaneGeometry(360, 360, 1, 1);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: false,
    });

    const wp = positionWorld;
    // Pixel-quantized world coords (4 texels per unit = crisp HD-2D sea ripples)
    const p = floor(wp.xz.mul(3.5)).div(3.5);
    const dist = length(wp.xz);

    // Shoreline wave oscillation
    const wave1 = sin(p.x.mul(0.55).add(this.uTime.mul(1.6)).add(cos(p.y.mul(0.45)).mul(1.2)));
    const wave2 = cos(p.y.mul(0.65).sub(this.uTime.mul(1.3)).add(sin(p.x.mul(0.35)).mul(1.1)));
    const ripple = wave1.mul(0.5).add(wave2.mul(0.5));

    // Depth color gradient: turquoise shallow reef -> South China emerald -> deep indigo abyss
    const shallow = smoothstep(float(55.0), float(41.0), dist);
    const deepCol = vec3(0.03, 0.08, 0.19);
    const midCol = vec3(0.05, 0.24, 0.34);
    const reefCol = vec3(0.11, 0.44, 0.48);
    let col = mix(deepCol, midCol, smoothstep(float(85.0), float(46.0), dist));
    col = mix(col, reefCol, shallow);

    // Subtle crest tint
    col = col.add(vec3(0.05, 0.11, 0.14).mul(smoothstep(0.35, 0.95, ripple)));

    // Rolling animated white shore foam near island boundary (radius ~41..47)
    const shoreBand = smoothstep(float(48.5), float(41.8), dist);
    const foamWave = sin(dist.mul(1.8).sub(this.uTime.mul(2.8)).add(wave1.mul(0.8)));
    const foamMask = smoothstep(0.55, 0.85, foamWave).mul(shoreBand);
    const edgeFoam = smoothstep(float(43.2), float(41.4), dist);
    col = mix(col, vec3(0.82, 0.92, 0.96), clampNode(foamMask.mul(0.65).add(edgeFoam.mul(0.85))));

    // Sparkling HDR sun/moon glints on wave peaks (bright > 1.3 so TSL Bloom makes them twinkle!)
    const sparkleHash = fract(sin(p.x.mul(12.9898).add(p.y.mul(78.233))).mul(43758.5453));
    const twinkle = sin(this.uTime.mul(3.4).add(sparkleHash.mul(40.0))).mul(0.5).add(0.5);
    const glint = smoothstep(0.955, 0.995, sparkleHash).mul(pow(twinkle, float(4.0))).mul(smoothstep(0.1, 0.8, ripple));
    const glintCol = mix(vec3(1.8, 1.35, 0.85), vec3(1.1, 0.75, 1.9), this.uStorm);
    col = col.add(glintCol.mul(glint.mul(1.35)));

    // Darken slightly during storm night
    col = col.mul(mix(float(1.0), float(0.68), this.uStorm));

    mat.colorNode = vec4(col, float(1.0));
    const water = new THREE.Mesh(geo, mat);
    water.position.y = -0.35;
    water.receiveShadow = false;
    this.group.add(water);
  }

  _buildTerrain() {
    // 1. Main warm sandy island disc with raised central plateau
    const sandTex = this.textures.get('sand');
    sandTex.repeat.set(22, 22);
    const sandNorm = this.textures.normal('sand');
    sandNorm.repeat.set(22, 22);
    const sandMat = new THREE.MeshLambertNodeMaterial({
      map: sandTex,
      normalMap: sandNorm,
      normalScale: new THREE.Vector2(0.75, 0.75),
    });

    const islandGeo = new THREE.CylinderGeometry(42.2, 44.5, 1.1, 48);
    const island = new THREE.Mesh(islandGeo, sandMat);
    island.position.y = -0.55;
    island.receiveShadow = true;
    this.group.add(island);

    // Wet tidal rim ring around island edge
    const wetTex = this.textures.get('sand_wet');
    wetTex.repeat.set(24, 24);
    const wetMat = new THREE.MeshLambertNodeMaterial({ map: wetTex });
    const wetRim = new THREE.Mesh(new THREE.CylinderGeometry(44.2, 46.2, 0.72, 48), wetMat);
    wetRim.position.y = -0.62;
    wetRim.receiveShadow = true;
    this.group.add(wetRim);

    // 2. Central Ancient Temple Plaza (carved granite flagstones)
    const plazaTex = this.textures.get('stone_plaza');
    plazaTex.repeat.set(6, 6);
    const plazaNorm = this.textures.normal('stone_plaza');
    plazaNorm.repeat.set(6, 6);
    const plazaMat = new THREE.MeshLambertNodeMaterial({
      map: plazaTex,
      normalMap: plazaNorm,
      normalScale: new THREE.Vector2(0.9, 0.9),
    });
    const plaza = new THREE.Mesh(new THREE.CylinderGeometry(12.5, 13.0, 0.16, 16), plazaMat);
    plaza.position.y = -0.02;
    plaza.receiveShadow = true;
    this.group.add(plaza);

    // Stone paths radiating North, South (to pier), East, West
    const pathGeoNS = new THREE.BoxGeometry(4.2, 0.12, 26);
    const pathS = new THREE.Mesh(pathGeoNS, plazaMat);
    pathS.position.set(0, -0.02, 25);
    pathS.receiveShadow = true;
    this.group.add(pathS);

    const pathN = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.12, 20), plazaMat);
    pathN.position.set(0, -0.02, -22);
    pathN.receiveShadow = true;
    this.group.add(pathN);

    // 3. Elevated scenic grassy headland cliffs along the far Northern rim (non-playable scenic backdrop!)
    const cliffMat = this.textures.material('cliff_rock');
    const grassTex = this.textures.get('grass_cliff');
    grassTex.repeat.set(5, 5);
    const grassMat = new THREE.MeshLambertNodeMaterial({ map: grassTex });

    const bluffConfigs = [
      { x: -24, z: -34, rx: 10, rz: 7, h: 3.4 },
      { x: 24, z: -33, rx: 9.5, rz: 7.5, h: 3.8 },
      { x: -35, z: -12, rx: 7.5, rz: 9, h: 2.6 },
      { x: 36, z: -8, rx: 7, rz: 8, h: 2.8 },
    ];
    for (const b of bluffConfigs) {
      const rock = new THREE.Mesh(new THREE.CylinderGeometry(b.rx * 0.85, b.rx, b.h, 10), cliffMat);
      rock.position.set(b.x, b.h * 0.5 - 0.2, b.z);
      rock.scale.set(1, 1, b.rz / b.rx);
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.group.add(rock);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(b.rx * 0.88, b.rx * 0.88, 0.35, 10), grassMat);
      cap.position.set(b.x, b.h - 0.1, b.z);
      cap.scale.set(1, 1, b.rz / b.rx);
      cap.receiveShadow = true;
      this.group.add(cap);

      this.colliders.push({ x: b.x, z: b.z, r: Math.max(b.rx, b.rz) * 0.86 });
    }
  }

  _buildLandmarks() {
    const lacquerMat = this.textures.material('lacquer_wood');
    const roofMat = this.textures.material('roof_pagoda');
    const deckMat = this.textures.material('wood_deck');
    const lanternMat = this.textures.material('lantern_red', { emissiveIntensity: 2.4 });
    const sailMat = this.textures.material('sail_junk', { side: THREE.DoubleSide });
    const crateMat = this.textures.material('crate');

    // 1. Grand Red Dragon Paifang Archway (north edge of central plaza — hero landmark!)
    const arch = new THREE.Group();
    arch.position.set(0, 0, -12.2);
    const pillarGeo = new THREE.BoxGeometry(0.65, 5.2, 0.65);
    for (const sx of [-3.2, 3.2]) {
      const p = new THREE.Mesh(pillarGeo, lacquerMat);
      p.position.set(sx, 2.6, 0);
      p.castShadow = true;
      p.receiveShadow = true;
      arch.add(p);
      this.colliders.push({ x: sx, z: -12.2, r: 0.7 });
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.7, 0.9), lacquerMat);
    lintel.position.set(0, 4.9, 0);
    lintel.castShadow = true;
    arch.add(lintel);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.55, 2.1), roofMat);
    roof.position.set(0, 5.55, 0);
    roof.castShadow = true;
    arch.add(roof);
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.45, 1.3), roofMat);
    ridge.position.set(0, 6.0, 0);
    ridge.castShadow = true;
    arch.add(ridge);
    // Hanging red lanterns under the archway
    for (const sx of [-2.2, 2.2]) {
      const lan = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.75, 0.55), lanternMat);
      lan.position.set(sx, 4.1, 0);
      arch.add(lan);
      this.lighting.addLampSource(sx, 4.0, -12.2, 0xff7b36, 16, 16);
    }
    this.group.add(arch);

    // 2. Northern Cliff Pagoda Shrine (scenic focal point)
    const shrine = new THREE.Group();
    shrine.position.set(0, 0, -34.5);
    const base = new THREE.Mesh(new THREE.BoxGeometry(9.5, 1.0, 7.2), this.textures.material('stone_plaza'));
    base.position.y = 0.5;
    base.castShadow = true;
    base.receiveShadow = true;
    shrine.add(base);
    const body = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.8, 5.0), lacquerMat);
    body.position.y = 2.9;
    body.castShadow = true;
    shrine.add(body);
    const r1 = new THREE.Mesh(new THREE.ConeGeometry(6.2, 1.8, 4), roofMat);
    r1.rotation.y = Math.PI / 4;
    r1.position.y = 5.4;
    r1.castShadow = true;
    shrine.add(r1);
    const r2 = new THREE.Mesh(new THREE.ConeGeometry(4.2, 1.6, 4), roofMat);
    r2.rotation.y = Math.PI / 4;
    r2.position.y = 6.9;
    r2.castShadow = true;
    shrine.add(r2);
    this.lighting.addLampSource(0, 3.4, -30.2, 0xff8c3d, 20, 18);
    this.colliders.push({ x: 0, z: -34.5, r: 5.5 });
    this.group.add(shrine);

    // 3. Southern Timber Pirate Pier & Moored Red Dragon Junk Ship (scenic diorama edge!)
    const pier = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.45, 15), deckMat);
    pier.position.set(0, 0.25, 44.5);
    pier.castShadow = true;
    pier.receiveShadow = true;
    this.group.add(pier);
    for (const px of [-2.4, 2.4]) {
      for (const pz of [39, 44, 49]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 2.2, 6), deckMat);
        post.position.set(px, -0.2, pz);
        post.castShadow = true;
        this.group.add(post);
      }
    }

    // Moored Crimson Chinese Junk Ship bobbing gently off the eastern cove!
    const ship = new THREE.Group();
    ship.position.set(49, 0.1, 22);
    ship.rotation.y = -0.65;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(5.5, 2.4, 15.5), deckMat);
    hull.position.y = 0.6;
    hull.castShadow = true;
    ship.add(hull);
    const stern = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.2, 4.4), lacquerMat);
    stern.position.set(0, 2.6, -5.2);
    stern.castShadow = true;
    ship.add(stern);
    const mast1 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 12, 6), deckMat);
    mast1.position.set(0, 6.2, 0.5);
    ship.add(mast1);
    const sail1 = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 7.6), sailMat);
    sail1.position.set(0, 7.6, 0.8);
    sail1.rotation.y = 0.22;
    sail1.castShadow = true;
    ship.add(sail1);
    const shipLan = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 0.7), lanternMat);
    shipLan.position.set(0, 4.2, -7.2);
    ship.add(shipLan);
    this.group.add(ship);
    this.swayNodes.push({ obj: ship, kind: 'ship', phase: 0 });

    // Cargo crates near pier entrance
    const cratePos = [[-4.8, 34.5], [-3.7, 35.2], [5.1, 33.8]];
    for (const [cx, cz] of cratePos) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.25, 1.25), crateMat);
      c.position.set(cx, 0.62, cz);
      c.rotation.y = cx * 0.7;
      c.castShadow = true;
      c.receiveShadow = true;
      this.group.add(c);
      this.colliders.push({ x: cx, z: cz, r: 0.85 });
    }
  }

  _buildFoliageAndLanterns() {
    const rng = new RNG(2026);
    const barkMat = this.textures.material('bark_palm');
    const frondMat = new THREE.MeshLambertNodeMaterial({
      map: this.textures.get('frond_palm'),
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    const lacquerMat = this.textures.material('lacquer_wood');
    const lanternMat = this.textures.material('lantern_red', { emissiveIntensity: 2.5 });
    const rockMat = this.textures.material('cliff_rock');

    // Warm Chinese Lantern Posts ringing the plaza and coastal walkways
    const lanternSpots = [
      [-11, -6], [11, -6], [-11, 8], [11, 8],
      [-4.2, 21], [4.2, 21], [-4.2, 34], [4.2, 34],
      [-23, 14], [23, 14], [-22, -16], [22, -16],
    ];
    for (const [lx, lz] of lanternSpots) {
      const post = new THREE.Group();
      post.position.set(lx, 0, lz);
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.6, 0.28), lacquerMat);
      pole.position.y = 1.8;
      pole.castShadow = true;
      post.add(pole);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.2, 0.2), lacquerMat);
      arm.position.set(0.35, 3.45, 0);
      post.add(arm);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.72, 0.52), lanternMat);
      lamp.position.set(0.7, 3.0, 0);
      post.add(lamp);
      this.group.add(post);
      this.lighting.addLampSource(lx + 0.7, 3.1, lz, 0xff8a3c, 14, 15);
      this.colliders.push({ x: lx, z: lz, r: 0.45 });
    }

    // 3D Leaning Tropical Palm Trees around the outer beaches (keeping central combat clear!)
    const palmSpots = [];
    for (let i = 0; i < 26; i++) {
      const ang = (i / 26) * Math.PI * 2 + rng.range(-0.1, 0.1);
      // Leave pier corridor open in the south (+Z) and shrine open in the north (-Z)
      if (Math.abs(Math.sin(ang) - 1) < 0.08 || Math.abs(Math.sin(ang) + 1) < 0.12) continue;
      const rad = rng.range(26, 38.5);
      const px = Math.cos(ang) * rad;
      const pz = Math.sin(ang) * rad;
      if (this._hitsExistingCollider(px, pz, 2.8)) continue;
      palmSpots.push([px, pz, rng.range(4.4, 6.2), rng.range(0, Math.PI * 2)]);
    }

    const frondGeo = new THREE.PlaneGeometry(3.2, 1.5);
    frondGeo.translate(1.5, 0, 0);
    frondGeo.rotateX(-Math.PI / 2);

    for (const [px, pz, h, rot] of palmSpots) {
      const palm = new THREE.Group();
      palm.position.set(px, 0, pz);
      const lean = rng.range(0.14, 0.28);
      const segs = 4;
      let cx = 0, cy = 0;
      const lx = Math.cos(rot), lz = Math.sin(rot);
      for (let s = 0; s < segs; s++) {
        const sh = h / segs;
        const rBot = 0.28 - s * 0.035;
        const rTop = 0.24 - s * 0.035;
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, sh + 0.15, 6), barkMat);
        const nx = cx + lx * lean * (s + 0.5);
        const nz = lx === 0 ? 0 : (cx / lx) * lz;
        seg.position.set(cx + lx * lean * 0.5, cy + sh * 0.5, lz * lean * s * 0.5);
        seg.rotation.z = -lx * lean * 0.65;
        seg.rotation.x = lz * lean * 0.65;
        seg.castShadow = true;
        palm.add(seg);
        cx += lx * lean;
        cy += sh;
      }
      const crown = new THREE.Group();
      crown.position.set(cx, cy, lz * lean * (segs - 1) * 0.5);
      for (let f = 0; f < 6; f++) {
        const fa = (f / 6) * Math.PI * 2 + rot;
        const frond = new THREE.Mesh(frondGeo, frondMat);
        frond.rotation.y = fa;
        frond.rotation.z = -0.32 - (f % 2) * 0.18;
        frond.castShadow = true;
        crown.add(frond);
      }
      palm.add(crown);
      this.group.add(palm);
      this.swayNodes.push({ obj: crown, kind: 'palm', phase: px * 0.3 + pz * 0.2 });
      this.colliders.push({ x: px, z: pz, r: 0.6 });
    }

    // Coastal basalt boulders scattered near outer shore
    for (let i = 0; i < 16; i++) {
      const ang = rng.range(0, Math.PI * 2);
      const rad = rng.range(24, 39);
      const rx = Math.cos(ang) * rad;
      const rz = Math.sin(ang) * rad;
      if (Math.abs(rx) < 5 && rz > 16) continue;
      if (this._hitsExistingCollider(rx, rz, 2.5)) continue;
      const sz = rng.range(0.9, 1.9);
      const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(sz, 0), rockMat);
      boulder.position.set(rx, sz * 0.42, rz);
      boulder.scale.set(1.2, 0.72, 1.0);
      boulder.rotation.set(rng.range(0, 3), rng.range(0, 3), 0);
      boulder.castShadow = true;
      boulder.receiveShadow = true;
      this.group.add(boulder);
      this.colliders.push({ x: rx, z: rz, r: sz * 0.95 });
    }
  }

  _buildAtmosphereParticles() {
    // Drifting golden embers / fireflies / lantern motes floating across the diorama!
    const count = 160;
    const positions = new Float32Array(count * 3);
    const rng = new RNG(999);
    this._moteSeeds = [];
    for (let i = 0; i < count; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.float()) * 42;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = rng.range(0.6, 7.5);
      positions[i * 3 + 2] = Math.sin(a) * r;
      this._moteSeeds.push({
        bx: positions[i * 3],
        by: positions[i * 3 + 1],
        bz: positions[i * 3 + 2],
        spd: rng.range(0.4, 1.2),
        ph: rng.range(0, Math.PI * 2),
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffd27a,
      size: 0.26,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this._motes = new THREE.Points(geo, mat);
    this.group.add(this._motes);
  }

  _buildBossArenaWall() {
    // Dramatic swirling typhoon storm-wall cylinder activated when Black Fang appears!
    const geo = new THREE.CylinderGeometry(1, 1, 8.5, 48, 1, true);
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const wp = positionWorld;
    const hFade = smoothstep(float(8.5), float(0.0), wp.y).mul(smoothstep(float(-0.2), float(0.8), wp.y));
    const swirl = sin(wp.x.mul(0.6).add(wp.z.mul(0.6)).add(this.uTime.mul(4.5))).mul(0.5).add(0.5);
    const bands = sin(wp.y.mul(2.4).sub(this.uTime.mul(6.0))).mul(0.5).add(0.5);
    const col = mix(vec3(0.48, 0.14, 0.92), vec3(1.15, 0.25, 0.45), swirl);
    mat.colorNode = vec4(col.mul(1.4), hFade.mul(bands.mul(0.45).add(0.28)));

    this.bossWall = new THREE.Mesh(geo, mat);
    this.bossWall.visible = false;
    this.group.add(this.bossWall);
  }

  setBossArena(arena) {
    if (!arena) {
      this.bossWall.visible = false;
      return;
    }
    this.bossWall.visible = true;
    this.bossWall.position.set(arena.x, 4.0, arena.z);
    this.bossWall.scale.set(arena.r, 1, arena.r);
  }

  _hitsExistingCollider(x, z, pad) {
    for (const c of this.colliders) {
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz < (c.r + pad) * (c.r + pad)) return true;
    }
    return false;
  }

  /** Slide-resolve entity movement against island boundary & prop colliders */
  resolvePosition(x, z, radius = 0.55) {
    let rx = x, rz = z;
    // Clamp inside island shore
    const maxR = this.islandRadius - radius - 0.4;
    const d = Math.hypot(rx, rz);
    if (d > maxR && d > 0.001) {
      rx = (rx / d) * maxR;
      rz = (rz / d) * maxR;
    }
    // Slide out of prop colliders
    for (const c of this.colliders) {
      const dx = rx - c.x;
      const dz = rz - c.z;
      const minD = c.r + radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 0.0001) {
        const dist = Math.sqrt(d2);
        const push = minD - dist;
        rx += (dx / dist) * push;
        rz += (dz / dist) * push;
      }
    }
    return { x: rx, z: rz };
  }

  update(dt, elapsed, stormFactor = 0) {
    this.uTime.value = elapsed;
    this.uStorm.value = stormFactor;

    for (const n of this.swayNodes) {
      if (n.kind === 'palm') {
        n.obj.rotation.z = Math.sin(elapsed * (1.5 + stormFactor * 2.2) + n.phase) * (0.045 + stormFactor * 0.06);
        n.obj.rotation.x = Math.cos(elapsed * (1.2 + stormFactor * 1.8) + n.phase) * (0.035 + stormFactor * 0.05);
      } else if (n.kind === 'ship') {
        n.obj.position.y = 0.1 + Math.sin(elapsed * 1.4) * 0.18;
        n.obj.rotation.z = Math.sin(elapsed * 1.1) * 0.04;
      }
    }

    // Float glowing embers / fireflies gently
    const pos = this._motes.geometry.attributes.position;
    for (let i = 0; i < this._moteSeeds.length; i++) {
      const m = this._moteSeeds[i];
      pos.setXYZ(
        i,
        m.bx + Math.sin(elapsed * m.spd + m.ph) * 1.2,
        m.by + Math.sin(elapsed * m.spd * 1.3 + m.ph) * 0.6,
        m.bz + Math.cos(elapsed * m.spd * 0.9 + m.ph) * 1.2
      );
    }
    pos.needsUpdate = true;
    this._motes.material.color.setHex(stormFactor > 0.4 ? 0xb488ff : 0xffd27a);
  }
}

function clampNode(x) {
  return smoothstep(float(0.0), float(1.0), x);
}
