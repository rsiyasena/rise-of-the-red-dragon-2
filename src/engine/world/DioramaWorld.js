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
  fract,
  mix,
  smoothstep,
  length,
  max,
  pow,
  abs,
  exp,
} from 'three/tsl';
import { RNG, clamp } from '../utils/math.js';

export class DioramaWorld {
  constructor(scene, textures, lighting, fxAtlas = null) {
    this.scene = scene;
    this.textures = textures;
    this.lighting = lighting;
    this.fxAtlas = fxAtlas;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.islandRadius = 36.0;
    this.colliders = []; // { x, z, r }
    this.swayNodes = []; // palms / banners / ship bob
    this._palmGroups = [];
    this._campfires = [];
    this._abyssFlames = [];
    this._foliageQuads = [];
    this._godRays = [];
    this._cameraYaw = 0;
    this.uTime = uniform(0);
    this.uStorm = uniform(0);

    this._buildWater();
    this._buildTerrain();
    this._buildLandmarks();
    this._buildFoliageAndLanterns();
    this._buildCampfiresAndCoastalGrass();
    this._buildGodRays();
    this._buildAtmosphereParticles();
    this._buildBossArenaWall();
  }

  setCameraYaw(yaw) {
    this._cameraYaw = yaw;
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
    const shallow = smoothstep(float(49.0), float(35.0), dist);
    const deepCol = vec3(0.03, 0.08, 0.19);
    const midCol = vec3(0.05, 0.25, 0.36);
    const reefCol = vec3(0.12, 0.48, 0.52);
    let col = mix(deepCol, midCol, smoothstep(float(80.0), float(40.0), dist));
    col = mix(col, reefCol, shallow);

    // Subtle crest tint
    col = col.add(vec3(0.06, 0.12, 0.16).mul(smoothstep(0.35, 0.95, ripple)));

    // Rolling animated white shore foam near island boundary (radius ~35.5..42)
    const shoreBand = smoothstep(float(43.0), float(35.8), dist);
    const foamWave = sin(dist.mul(1.85).sub(this.uTime.mul(2.9)).add(wave1.mul(0.85)));
    const foamMask = smoothstep(0.50, 0.84, foamWave).mul(shoreBand);
    const edgeFoam = smoothstep(float(37.4), float(35.6), dist);
    col = mix(col, vec3(0.86, 0.94, 0.98), clampNode(foamMask.mul(0.72).add(edgeFoam.mul(0.9))));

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

    const islandGeo = new THREE.CylinderGeometry(36.2, 38.4, 1.1, 48);
    const island = new THREE.Mesh(islandGeo, sandMat);
    island.position.y = -0.55;
    island.receiveShadow = true;
    this.group.add(island);

    // Wet tidal rim ring around island edge
    const wetTex = this.textures.get('sand_wet');
    wetTex.repeat.set(22, 22);
    const wetMat = new THREE.MeshLambertNodeMaterial({ map: wetTex });
    const wetRim = new THREE.Mesh(new THREE.CylinderGeometry(38.2, 40.2, 0.72, 48), wetMat);
    wetRim.position.y = -0.62;
    wetRim.receiveShadow = true;
    this.group.add(wetRim);

    // 2. Central Ancient Temple Plaza (carved granite flagstones)
    const plazaTex = this.textures.get('stone_plaza');
    plazaTex.repeat.set(7, 7);
    const plazaNorm = this.textures.normal('stone_plaza');
    plazaNorm.repeat.set(7, 7);
    const plazaMat = new THREE.MeshLambertNodeMaterial({
      map: plazaTex,
      normalMap: plazaNorm,
      normalScale: new THREE.Vector2(0.9, 0.9),
    });
    const plaza = new THREE.Mesh(new THREE.CylinderGeometry(14.0, 14.6, 0.16, 20), plazaMat);
    plaza.position.y = -0.02;
    plaza.receiveShadow = true;
    this.group.add(plaza);

    // Stone paths radiating North & South (to pier)
    const pathGeoNS = new THREE.BoxGeometry(4.2, 0.12, 22);
    const pathS = new THREE.Mesh(pathGeoNS, plazaMat);
    pathS.position.set(0, -0.02, 24);
    pathS.receiveShadow = true;
    this.group.add(pathS);

    const pathN = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.12, 16), plazaMat);
    pathN.position.set(0, -0.02, -21);
    pathN.receiveShadow = true;
    this.group.add(pathN);

    // 3. Scenic Offshore Coastal Sea Stacks rising out of the turquoise shallows (gives depth & ocean horizon!)
    const cliffMat = this.textures.material('cliff_rock');
    const grassTex = this.textures.get('grass_cliff');
    grassTex.repeat.set(4, 4);
    const grassMat = new THREE.MeshLambertNodeMaterial({ map: grassTex });

    const seaStacks = [
      { x: -34, z: -26, r: 5.5, h: 5.2 },
      { x: 35, z: -24, r: 6.2, h: 6.0 },
      { x: -46, z: 6, r: 5.0, h: 4.8 },
      { x: 47, z: -4, r: 5.8, h: 5.5 },
      { x: -30, z: 36, r: 4.4, h: 3.6 },
    ];
    for (const s of seaStacks) {
      // Stepped tiered coastal rock formation (not a flat block!)
      const b1 = new THREE.Mesh(new THREE.CylinderGeometry(s.r * 0.78, s.r, s.h * 0.6, 9), cliffMat);
      b1.position.set(s.x, s.h * 0.25 - 0.5, s.z);
      b1.castShadow = true;
      b1.receiveShadow = true;
      this.group.add(b1);
      const b2 = new THREE.Mesh(new THREE.CylinderGeometry(s.r * 0.52, s.r * 0.76, s.h * 0.55, 8), cliffMat);
      b2.position.set(s.x + 0.5, s.h * 0.68 - 0.4, s.z - 0.3);
      b2.castShadow = true;
      this.group.add(b2);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(s.r * 0.54, s.r * 0.54, 0.4, 8), grassMat);
      cap.position.set(s.x + 0.5, s.h * 0.96 - 0.3, s.z - 0.3);
      this.group.add(cap);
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

    // 2. Northern Cliff Pagoda Shrine (scenic focal point on northern rim)
    const shrine = new THREE.Group();
    shrine.position.set(0, 0, -29.5);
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
    this.lighting.addLampSource(0, 3.4, -25.2, 0xff8c3d, 20, 18);
    this.colliders.push({ x: 0, z: -29.5, r: 5.5 });
    this.group.add(shrine);

    // 3. Southern Timber Pirate Pier & Moored Red Dragon Junk Ship (visible from coastal combat!)
    const pier = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.45, 14), deckMat);
    pier.position.set(0, 0.25, 38.5);
    pier.castShadow = true;
    pier.receiveShadow = true;
    this.group.add(pier);
    for (const px of [-2.4, 2.4]) {
      for (const pz of [34, 39, 44]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 2.2, 6), deckMat);
        post.position.set(px, -0.2, pz);
        post.castShadow = true;
        this.group.add(post);
      }
    }

    // Moored Crimson Chinese Junk Ship bobbing gently off the eastern cove!
    const ship = new THREE.Group();
    ship.position.set(42, 0.1, 18);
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
    const cratePos = [[-4.8, 30.5], [-3.7, 31.2], [5.1, 29.8]];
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

    // Warm Chinese Lantern Posts ringing the perimeter & pier walkway (keeping central arena clean!)
    const lanternSpots = [
      [-15.5, -6], [15.5, -6], [-15.5, 9], [15.5, 9],
      [-4.4, 20], [4.4, 20], [-4.4, 30], [4.4, 30],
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

    // 3D Leaning Tropical Palm Trees framing the scenic outer beaches (radius 27..34, never occluding center!)
    const palmSpots = [];
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2 + rng.range(-0.08, 0.08);
      if (Math.abs(Math.sin(ang) - 1) < 0.1 || Math.abs(Math.sin(ang) + 1) < 0.14) continue;
      const rad = rng.range(27.5, 34.0);
      const px = Math.cos(ang) * rad;
      const pz = Math.sin(ang) * rad;
      if (this._hitsExistingCollider(px, pz, 3.0)) continue;
      palmSpots.push([px, pz, rng.range(4.6, 6.2), rng.range(0, Math.PI * 2)]);
    }

    // Build cleanly arched 3-segment curved palm frond geometry (NO flat intersecting green bar!)
    const frondGeo = new THREE.PlaneGeometry(3.4, 1.55, 5, 1);
    const fPos = frondGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const u = (fPos.getX(i) + 1.7) / 3.4; // 0 at stem -> 1 at drooping tip
      const droop = Math.sin(u * Math.PI) * 0.55 - u * u * 0.85;
      fPos.setX(i, u * 3.4);
      fPos.setZ(i, droop);
    }
    frondGeo.rotateX(-Math.PI / 2);
    frondGeo.computeVertexNormals();

    // Give fronds subtle sunlit ambient lift so they stay rich tropical green at dusk
    const frondTex = this.textures.get('frond_palm');
    const frondRichMat = new THREE.MeshLambertNodeMaterial({
      map: frondTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    const fSamp = texture(frondTex, uv());
    frondRichMat.emissiveNode = fSamp.rgb.mul(0.28);

    for (const [px, pz, h, rot] of palmSpots) {
      const palm = new THREE.Group();
      palm.position.set(px, 0, pz);
      const lean = rng.range(0.14, 0.25);
      const segs = 4;
      let cx = 0, cy = 0, cz = 0;
      const lx = Math.cos(rot), lz = Math.sin(rot);
      for (let s = 0; s < segs; s++) {
        const sh = h / segs;
        const rBot = 0.27 - s * 0.032;
        const rTop = 0.23 - s * 0.032;
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, sh + 0.14, 6), barkMat);
        seg.position.set(cx + lx * lean * 0.5, cy + sh * 0.5, cz + lz * lean * 0.5);
        seg.rotation.z = -lx * lean * 0.55;
        seg.rotation.x = lz * lean * 0.55;
        seg.castShadow = true;
        palm.add(seg);
        cx += lx * lean;
        cy += sh;
        cz += lz * lean;
      }
      const crown = new THREE.Group();
      crown.position.set(cx, cy, cz);
      for (let f = 0; f < 7; f++) {
        const fa = (f / 7) * Math.PI * 2 + rot;
        const frond = new THREE.Mesh(frondGeo, frondRichMat);
        frond.rotation.y = fa;
        frond.rotation.z = 0.12 + (f % 2) * 0.15;
        frond.castShadow = true;
        crown.add(frond);
      }
      palm.add(crown);
      this.group.add(palm);
      this._palmGroups.push(palm);
      this.swayNodes.push({ obj: crown, kind: 'palm', phase: px * 0.3 + pz * 0.2 });
      this.colliders.push({ x: px, z: pz, r: 0.6 });
    }

    // Coastal basalt boulders scattered near outer shore
    for (let i = 0; i < 12; i++) {
      const ang = rng.range(0, Math.PI * 2);
      const rad = rng.range(26, 33.5);
      const rx = Math.cos(ang) * rad;
      const rz = Math.sin(ang) * rad;
      if (Math.abs(rx) < 5 && rz > 16) continue;
      if (this._hitsExistingCollider(rx, rz, 2.5)) continue;
      const sz = rng.range(0.85, 1.55);
      const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(sz, 0), rockMat);
      boulder.position.set(rx, sz * 0.42, rz);
      boulder.scale.set(1.2, 0.72, 1.0);
      boulder.rotation.set(rng.range(0, 3), rng.range(0, 3), 0);
      boulder.castShadow = true;
      boulder.receiveShadow = true;
      this.group.add(boulder);
      this.colliders.push({ x: rx, z: rz, r: sz * 0.92 });
    }
  }

  _buildCampfiresAndCoastalGrass() {
    if (!this.fxAtlas) return;
    const rng = new RNG(777);

    // 1. 4 Blazing Lumina-style Pixel-Art Campfires & Temple Braziers!
    const fireSpots = [
      [-8.5, -9.5],
      [8.5, -9.5],
      [-7.2, 16.5],
      [7.2, 16.5],
    ];
    const quadUp = new THREE.PlaneGeometry(1, 1);
    quadUp.translate(0, 0.5, 0);

    for (const [fx, fz] of fireSpots) {
      const uFrame = uniform(0);
      const mat = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        alphaTest: 0.35,
        side: THREE.DoubleSide,
      });
      const baseUv = uv();
      const uCoord = baseUv.x.add(uFrame).div(float(this.fxAtlas.campfire.frames));
      const samp = texture(this.fxAtlas.campfire.texture, vec2(uCoord, baseUv.y));
      // Warm HDR emissive boost so campfire flames glow & bloom like Emberfall!
      mat.colorNode = vec4(samp.rgb.mul(1.55), samp.a);

      const mesh = new THREE.Mesh(quadUp, mat);
      mesh.position.set(fx, 0.02, fz);
      mesh.scale.set(1.9, 2.05, 1);
      this.group.add(mesh);
      this._campfires.push({ mesh, uFrame, x: fx, z: fz, phase: fx * 1.7 + fz });
      this.lighting.addLampSource(fx, 1.4, fz, 0xff8228, 18, 16);
      this.colliders.push({ x: fx, z: fz, r: 0.72 });
    }

    // 2. Wrap-lit Lush Coastal Grass Tufts & Crimson Poppies (NEVER dark silhouettes!)
    const gTex = this.fxAtlas.grassTuft;
    const fTex = this.fxAtlas.grassFlowers;
    const grassMat = new THREE.MeshLambertNodeMaterial({
      map: gTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    grassMat.emissiveNode = texture(gTex, uv()).rgb.mul(0.55);

    const flowerMat = new THREE.MeshLambertNodeMaterial({
      map: fTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    flowerMat.emissiveNode = texture(fTex, uv()).rgb.mul(0.58);

    for (let i = 0; i < 145; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(14.8, 33.8);
      const gx = Math.cos(a) * r;
      const gz = Math.sin(a) * r;
      if (Math.abs(gx) < 3.2 && gz > 12) continue;
      if (this._hitsExistingCollider(gx, gz, 0.9)) continue;
      const isFlower = rng.float() < 0.28;
      const m = new THREE.Mesh(quadUp, isFlower ? flowerMat : grassMat);
      const sc = rng.range(0.75, 1.25);
      m.position.set(gx, 0.01, gz);
      m.scale.set(sc * 1.15, sc * 0.95, 1);
      this.group.add(m);
      this._foliageQuads.push({ mesh: m, phase: gx * 0.4 + gz * 0.35 });
    }

    // 3. Environmental Micro-Detail: weathered plaza-rim moss patches + beach pebbles/driftwood breaking up repetition!
    const decalFlat = new THREE.PlaneGeometry(1, 1);
    decalFlat.rotateX(-Math.PI / 2);
    const mossMat = new THREE.MeshBasicNodeMaterial({
      map: this.fxAtlas.decalMoss, transparent: true, depthWrite: false, opacity: 0.72,
    });
    const pebbleMat = new THREE.MeshBasicNodeMaterial({
      map: this.fxAtlas.decalPebbles, transparent: true, depthWrite: false, opacity: 0.78,
    });
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + rng.range(-0.1, 0.1);
      const r = rng.range(11.8, 14.3);
      const m = new THREE.Mesh(decalFlat, mossMat);
      const sz = rng.range(1.6, 2.8);
      m.position.set(Math.cos(a) * r, 0.065, Math.sin(a) * r);
      m.scale.set(sz, 1, sz);
      m.rotation.y = rng.range(0, Math.PI * 2);
      this.group.add(m);
    }
    for (let i = 0; i < 38; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(15.5, 34.0);
      const m = new THREE.Mesh(decalFlat, pebbleMat);
      const sz = rng.range(1.8, 3.0);
      m.position.set(Math.cos(a) * r, 0.025, Math.sin(a) * r);
      m.scale.set(sz, 1, sz);
      m.rotation.y = rng.range(0, Math.PI * 2);
      this.group.add(m);
    }
  }

  _buildGodRays() {
    // Diagonal Volumetric HD-2D Sun / Moon Light Shafts (Lumina GodRays style in pure TSL!)
    const rayGeo = new THREE.PlaneGeometry(5.5, 22);
    rayGeo.translate(0, 11, 0);

    const raySpots = [
      [-10, -14], [11, -10], [-18, 6], [17, 10], [0, -24], [-6, 22],
    ];
    for (let i = 0; i < raySpots.length; i++) {
      const [rx, rz] = raySpots[i];
      const uSeed = uniform(i * 1.7 + 0.5);
      const mat = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });

      const u = uv().x.sub(0.5).mul(2.0); // -1..1 across beam
      const v = uv().y;                   // 0..1 bottom to top
      const across = exp(u.mul(u).mul(-3.6));
      const vertFade = smoothstep(float(0.0), float(0.22), v).mul(smoothstep(float(1.0), float(0.35), v));
      const streak = sin(u.mul(6.5).add(v.mul(4.0)).sub(this.uTime.mul(0.55)).add(uSeed)).mul(0.28).add(0.72);
      const breathe = sin(this.uTime.mul(0.45).add(uSeed)).mul(0.16).add(0.84);
      const col = mix(vec3(1.15, 0.78, 0.42), vec3(0.55, 0.42, 1.05), this.uStorm);
      const alpha = across.mul(vertFade).mul(streak).mul(breathe).mul(mix(float(0.11), float(0.05), this.uStorm));
      mat.colorNode = vec4(col, alpha);

      const mesh = new THREE.Mesh(rayGeo, mat);
      mesh.position.set(rx, -0.5, rz);
      mesh.rotation.z = -0.34;
      this.group.add(mesh);
      this._godRays.push(mesh);
    }
  }

  _buildAtmosphereParticles() {
    // Drifting textured golden embers / blossom petals / fireflies across the diorama!
    const count = 130;
    const rng = new RNG(999);
    const quad = new THREE.PlaneGeometry(0.34, 0.34);
    const tex = this.fxAtlas ? this.fxAtlas.sparkle : null;
    this._moteMat = new THREE.MeshBasicNodeMaterial({
      map: tex,
      color: 0xffd878,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this._moteSeeds = [];
    this._moteMeshes = [];
    for (let i = 0; i < count; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.float()) * 40;
      const m = new THREE.Mesh(quad, this._moteMat);
      const bx = Math.cos(a) * r;
      const by = rng.range(0.8, 7.2);
      const bz = Math.sin(a) * r;
      m.position.set(bx, by, bz);
      const sc = rng.range(0.6, 1.35);
      m.scale.setScalar(sc);
      this.group.add(m);
      this._moteMeshes.push(m);
      this._moteSeeds.push({ bx, by, bz, spd: rng.range(0.45, 1.2), ph: rng.range(0, Math.PI * 2) });
    }
  }

  _buildBossArenaWall() {
    // Dramatic swirling typhoon storm-wall cylinder + 16 roaring Abyssal Pixel Flame Pillars!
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
    mat.colorNode = vec4(col.mul(1.35), hFade.mul(bands.mul(0.42).add(0.26)));

    this.bossWall = new THREE.Mesh(geo, mat);
    this.bossWall.visible = false;
    this.group.add(this.bossWall);

    // 16 roaring Lumina pixel-art abyssal fire pillars ringing Black Fang's arena!
    if (this.fxAtlas) {
      const quadUp = new THREE.PlaneGeometry(1, 1);
      quadUp.translate(0, 0.5, 0);
      for (let i = 0; i < 16; i++) {
        const uFrame = uniform(0);
        const fMat = new THREE.MeshBasicNodeMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        });
        const buv = uv();
        const uc = buv.x.add(uFrame).div(float(this.fxAtlas.flameAbyss.frames));
        const samp = texture(this.fxAtlas.flameAbyss.texture, vec2(uc, buv.y));
        fMat.colorNode = vec4(samp.rgb.mul(1.75), samp.a);
        const fm = new THREE.Mesh(quadUp, fMat);
        fm.scale.set(2.8, 4.4, 1);
        fm.visible = false;
        this.group.add(fm);
        this._abyssFlames.push({ mesh: fm, uFrame, ang: (i / 16) * Math.PI * 2, phase: i * 1.3 });
      }
    }
  }

  setBossArena(arena) {
    if (!arena) {
      this.bossWall.visible = false;
      for (const f of this._abyssFlames) f.mesh.visible = false;
      return;
    }
    this.bossWall.visible = true;
    this.bossWall.position.set(arena.x, 4.0, arena.z);
    this.bossWall.scale.set(arena.r, 1, arena.r);
    for (const f of this._abyssFlames) {
      f.mesh.visible = true;
      f.mesh.position.set(arena.x + Math.cos(f.ang) * arena.r, 0.0, arena.z + Math.sin(f.ang) * arena.r);
    }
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

  update(dt, elapsed, stormFactor = 0, fx = null) {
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

    // Animate Lumina coastal campfires + emit rising embers & curling smoke puffs!
    for (const cf of this._campfires) {
      cf.mesh.rotation.y = this._cameraYaw;
      cf.uFrame.value = Math.floor(elapsed * 10 + cf.phase) % this.fxAtlas.campfire.frames;
      if (fx && Math.random() < dt * 5.0) {
        fx.spawnParticle('streak', cf.x + (Math.random() - 0.5) * 0.5, 0.85, cf.z + (Math.random() - 0.5) * 0.5, {
          color: Math.random() < 0.5 ? 0xff9a2e : 0xffdf6a,
          vx: (Math.random() - 0.5) * 0.9,
          vy: 2.2 + Math.random() * 1.6,
          vz: (Math.random() - 0.5) * 0.9,
          life: 0.55,
          size: 0.22,
        });
      }
      if (fx && Math.random() < dt * 1.8) {
        fx.spawnParticle('smoke', cf.x + (Math.random() - 0.5) * 0.3, 1.3, cf.z + (Math.random() - 0.5) * 0.3, {
          color: 0xc2b8ae,
          vx: 0.4 + Math.random() * 0.3,
          vy: 1.1,
          vz: -0.2,
          life: 1.35,
          size: 0.48,
        });
      }
    }

    // Sway coastal grass & crimson poppies gently facing camera
    for (const fq of this._foliageQuads) {
      fq.mesh.rotation.y = this._cameraYaw;
      fq.mesh.rotation.z = Math.sin(elapsed * (2.0 + stormFactor * 2.5) + fq.phase) * (0.09 + stormFactor * 0.1);
    }

    // Orient diagonal God-Ray shafts softly toward camera yaw
    for (const gr of this._godRays) {
      gr.rotation.y = this._cameraYaw;
    }

    // Animate roaring violet-crimson Abyssal Flame Pillars ringing Black Fang's storm arena
    for (const af of this._abyssFlames) {
      if (!af.mesh.visible) continue;
      af.mesh.rotation.y = this._cameraYaw;
      af.uFrame.value = Math.floor(elapsed * 12 + af.phase) % this.fxAtlas.flameAbyss.frames;
    }

    // Float sparkling star motes / fireflies
    for (let i = 0; i < this._moteSeeds.length; i++) {
      const m = this._moteSeeds[i];
      const mesh = this._moteMeshes[i];
      mesh.position.set(
        m.bx + Math.sin(elapsed * m.spd + m.ph) * 1.25,
        m.by + Math.sin(elapsed * m.spd * 1.3 + m.ph) * 0.65,
        m.bz + Math.cos(elapsed * m.spd * 0.9 + m.ph) * 1.25
      );
      mesh.rotation.y = this._cameraYaw;
    }
    this._moteMat.color.setHex(stormFactor > 0.4 ? 0xd298ff : 0xffe288);
  }
}

function clampNode(x) {
  return smoothstep(float(0.0), float(1.0), x);
}
