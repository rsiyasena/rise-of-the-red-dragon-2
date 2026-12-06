import * as THREE from 'three/webgpu';
import {
  uniform,
  uv,
  texture,
  positionWorld,
  positionLocal,
  float,
  vec2,
  vec3,
  vec4,
  sin,
  cos,
  atan,
  floor,
  fract,
  mix,
  smoothstep,
  length,
  abs,
  pow,
  clamp as tslClamp,
} from 'three/tsl';
import { RNG, clamp } from '../utils/math.js';

/**
 * Organic scalloped coastline radius shared across TSL water shader, sculpted terrain mesh,
 * prop placement, collision bounds, and minimap radar!
 * Base radius = 104u (~8.3x the playable area of the original 36u cove!).
 */
export function getIslandShoreRadius(angle) {
  return (
    104.0
    + Math.sin(angle * 3.0) * 6.0
    + Math.cos(angle * 5.0 + 0.7) * 4.0
    + Math.sin(angle * 2.0 - 0.4) * 3.0
    + Math.sin(angle * 13.0) * 1.15
    + Math.cos(angle * 19.0 + 0.5) * 0.75
  );
}

/** TSL equivalent of getIslandShoreRadius(angle) for seamless organic pixel-stepped surf & foam */
function tslShoreRadius(angleNode) {
  return float(104.0)
    .add(sin(angleNode.mul(3.0)).mul(6.0))
    .add(cos(angleNode.mul(5.0).add(0.7)).mul(4.0))
    .add(sin(angleNode.mul(2.0).sub(0.4)).mul(3.0))
    .add(sin(angleNode.mul(13.0)).mul(1.15))
    .add(cos(angleNode.mul(19.0).add(0.5)).mul(0.75));
}

export class DioramaWorld {
  constructor(scene, textures, lighting, fxAtlas = null) {
    this.scene = scene;
    this.textures = textures;
    this.lighting = lighting;
    this.fxAtlas = fxAtlas;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.islandRadius = 104.0;
    this.pond = { x: 58.0, z: -6.0, r: 12.2, bridgeHalfW: 2.8 };
    this.colliders = []; // { x, z, r }
    this.swayNodes = []; // ships / banners / chimes / palms
    this._campfires = [];
    this._abyssFlames = [];
    this._godRays = [];
    this._seagulls = [];
    this._cameraYaw = 0;

    // Instanced canopy queues (collapses 600+ alpha-tested tree card draw calls into 4 InstancedMeshes -> 120+ FPS!)
    this._canopyQueue = { sakura: [], pine: [], juniper: [], bamboo: [] };

    this.uTime = uniform(0);
    this.uStorm = uniform(0);
    this.uCameraYaw = uniform(0);

    this.landmarks = [
      { kind: 'plaza', x: 0, z: 0, r: 15.0 },
      { kind: 'shrine', x: 0, z: -68, r: 8.5 },
      { kind: 'pond', x: this.pond.x, z: this.pond.z, r: this.pond.r },
      { kind: 'fort', x: -64, z: -8, r: 12.0 },
      { kind: 'village', x: 0, z: 58, r: 16.0 },
      { kind: 'pier', x: -12, z: 108, r: 5.5 },
      { kind: 'pier', x: 12, z: 108, r: 5.5 },
    ];

    this._buildWater();
    this._buildTerrain();
    this._buildCenterPlaza();
    this._buildNorthSanctuary();
    this._buildSouthHarborVillage();
    this._buildEastBambooAndPond();
    this._buildWestSeaFortress();
    this._buildOuterBeachAndSeaStacks();
    this._flushCanopyInstances();
    this._buildInstancedGroundDetail();
    this._buildLivingCrittersAndAtmosphere();
    this._buildGodRays();
    this._buildBossArenaWall();
  }

  setCameraYaw(yaw) {
    this._cameraYaw = yaw;
    this.uCameraYaw.value = yaw;
  }

  /** Helper: wrap-lit alpha-tested Lumina foliage/canopy material with GPU wind sway */
  _makeCanopyMaterial(texName, { emissiveLift = 0.36, swayAmp = 0.08 } = {}) {
    const tex = this.textures.get(texName);
    const mat = new THREE.MeshLambertNodeMaterial({
      map: tex,
      alphaTest: 0.44,
      side: THREE.DoubleSide,
    });
    const samp = texture(tex, uv());
    mat.emissiveNode = samp.rgb.mul(emissiveLift);
    if (swayAmp > 0) {
      const wp = positionWorld;
      const wave = sin(this.uTime.mul(1.85).add(wp.x.mul(0.24)).add(wp.z.mul(0.21))).mul(swayAmp);
      mat.positionNode = positionLocal.add(vec3(wave, float(0.0), wave.mul(0.5)));
    }
    return mat;
  }

  /** Flush all queued Sakura, Pine, Juniper & Bamboo canopy cards into 4 zero-stall InstancedMeshes! */
  _flushCanopyInstances() {
    const dummy = new THREE.Object3D();
    const cardGeo = this._sharedGeos.canopyCard;
    for (const [kind, list] of Object.entries(this._canopyQueue)) {
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(cardGeo, this._canopyMats[kind], list.length);
      mesh.castShadow = false; // Solid trunks + soft ground shade blobs cast shadows -> 120+ FPS!
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(it.rx, it.ry, 0);
        dummy.scale.set(it.sx, it.sy, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      this.group.add(mesh);
    }
  }

  /** Helper: build a Lumina-style Broadleaf Tree (Sakura / Pine / Juniper) with instanced canopy cards & soft ground shade */
  _spawnLuminaTree(x, z, kind, rng, scale = 1.0) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const barkMat = this.textures.material('bark_palm');
    const h = (kind === 'sakura' ? 5.6 : kind === 'pine' ? 6.4 : 4.2) * scale * rng.range(0.9, 1.12);
    const leanX = rng.range(-0.42, 0.42);
    const leanZ = rng.range(-0.42, 0.42);

    // Tapered bent 3-segment trunk with flared roots
    const r0 = (kind === 'juniper' ? 0.34 : 0.42) * scale;
    let cx = 0, cy = 0, cz = 0;
    for (let s = 0; s < 3; s++) {
      const sh = (h * 0.56) / 3;
      const rb = r0 * (1.28 - s * 0.28);
      const rt = r0 * (1.0 - s * 0.26);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, sh + 0.14, 7), barkMat);
      m.position.set(cx + leanX * 0.22, cy + sh * 0.5, cz + leanZ * 0.22);
      m.rotation.z = -leanX * 0.14;
      m.rotation.x = leanZ * 0.14;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      cx += leanX * 0.35;
      cy += sh;
      cz += leanZ * 0.35;
    }

    // Branch stubs
    for (let b = 0; b < 3; b++) {
      const a = (b / 3) * Math.PI * 2 + rng.range(-0.4, 0.4);
      const br = new THREE.Mesh(new THREE.CylinderGeometry(r0 * 0.18, r0 * 0.36, h * 0.28, 5), barkMat);
      br.position.set(cx + Math.cos(a) * 0.62 * scale, cy + 0.32 * scale, cz + Math.sin(a) * 0.62 * scale);
      br.rotation.z = -Math.cos(a) * 0.65;
      br.rotation.x = Math.sin(a) * 0.65;
      br.castShadow = true;
      g.add(br);
    }

    // Soft dappled ground shadow disc under canopy so every tree sits deeply grounded
    const shadeR = (kind === 'juniper' ? 2.4 : 3.0) * scale;
    const shade = new THREE.Mesh(this._sharedGeos.shadeDisc, this._sharedMats.treeShade);
    shade.position.set(cx * 0.6, 0.035, cz * 0.6);
    shade.scale.set(shadeR, 1, shadeR);
    g.add(shade);

    // Queue crossed volumetric leaf clusters into InstancedMesh batch
    const nClusters = kind === 'pine' ? 6 : 7;
    const crownR = (kind === 'juniper' ? 2.05 : 2.45) * scale;
    const crownY = cy + (kind === 'pine' ? 1.25 : 0.95) * scale;
    const q = this._canopyQueue[kind];

    for (let i = 0; i < nClusters; i++) {
      const t = i / nClusters;
      const ang = i * 2.39996 + rng.range(-0.25, 0.25);
      const rr = i === 0 ? 0.15 : Math.sqrt(t) * crownR * (kind === 'pine' ? (1.15 - t * 0.72) : 0.92);
      const py = i === 0
        ? crownY + (kind === 'pine' ? 1.85 : 1.02) * scale
        : crownY + (kind === 'pine' ? (1.2 - t * 2.0) : Math.sin(t * Math.PI) * 1.08 - 0.32) * scale;
      const px = x + cx + Math.cos(ang) * rr;
      const pz = z + cz + Math.sin(ang) * rr;
      const cScale = (i === 0 ? 2.65 : rng.range(2.15, 2.85)) * scale;
      const sy = cScale * (kind === 'juniper' ? 0.66 : 0.9);
      for (let k = 0; k < 2; k++) {
        q.push({
          x: px,
          y: py,
          z: pz,
          sx: cScale,
          sy,
          ry: ang + k * (Math.PI * 0.5) + rng.range(-0.2, 0.2),
          rx: -0.18 + rng.range(-0.08, 0.08),
        });
      }
    }

    this.group.add(g);
    this.colliders.push({ x, z, r: Math.max(0.65, r0 * 1.7) });
  }

  /** Helper: build a Lumina-style Stone & Bronze Dragon Brazier with animated firelight */
  _spawnBrazier(x, z, scale = 1.0, registerLight = true) {
    const stoneMat = this.textures.material('fortress_stone');
    const bronzeMat = this.textures.material('bronze_metal');
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.62 * scale, 0.82 * scale, 0.75 * scale, 8), stoneMat);
    plinth.position.y = 0.375 * scale;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);

    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.76 * scale, 0.48 * scale, 0.45 * scale, 8), bronzeMat);
    bowl.position.y = 0.96 * scale;
    bowl.castShadow = true;
    g.add(bowl);

    const coals = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62 * scale, 0.62 * scale, 0.12 * scale, 8),
      new THREE.MeshBasicNodeMaterial({ color: 0xff6a1c })
    );
    coals.position.y = 1.15 * scale;
    g.add(coals);

    this.group.add(g);
    this.colliders.push({ x, z, r: 0.85 * scale });
    this._addAnimatedFireAt(x, 1.15 * scale, z, 1.35 * scale, 2.0 * scale, registerLight, 18, 17);
  }

  /** Helper: build a crisp 3D pixel-textured stone-ring & crossed-log campfire pit + animated Lumina flame */
  _spawnCampfirePit(x, z, lightI = 19, lightD = 18) {
    const stoneMat = this.textures.material('cliff_rock');
    const woodMat = this.textures.material('bark_palm');
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    // 7 perimeter river stones framing the firepit
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), stoneMat);
      st.position.set(Math.cos(a) * 0.72, 0.14, Math.sin(a) * 0.72);
      st.scale.set(1.15, 0.65, 1.0);
      st.rotation.y = a;
      st.castShadow = true;
      st.receiveShadow = true;
      g.add(st);
    }
    // 2 crossed charred timber logs + glowing ember bed
    for (const rot of [0.45, -0.65]) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.18, 6), woodMat);
      log.rotation.z = Math.PI / 2;
      log.rotation.y = rot;
      log.position.y = 0.14;
      log.castShadow = true;
      g.add(log);
    }
    const embers = new THREE.Mesh(
      new THREE.CylinderGeometry(0.52, 0.56, 0.08, 8),
      new THREE.MeshBasicNodeMaterial({ color: 0xd94c14 })
    );
    embers.position.y = 0.05;
    g.add(embers);

    this.group.add(g);
    this.colliders.push({ x, z, r: 0.92 });
    this._addAnimatedFireAt(x, 0.14, z, 1.5, 2.2, true, lightI, lightD);
  }

  /** Helper: attach Lumina 8-frame pixel flame quad at (x, y, z) */
  _addAnimatedFireAt(x, y, z, w, h, registerLight = true, lightI = 18, lightD = 16) {
    if (!this.fxAtlas) return;
    const uFrame = uniform(0);
    const strip = this.fxAtlas.flameFire;
    const fUv = vec2(uv().x.add(uFrame).div(float(strip.frames)), uv().y);
    const samp = texture(strip.texture, fUv);
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    mat.colorNode = vec4(samp.rgb.mul(1.38), samp.a);
    const geo = new THREE.PlaneGeometry(w, h);
    geo.translate(0, h * 0.46, 0);
    const flame = new THREE.Mesh(geo, mat);
    flame.position.set(x, y, z);
    flame.renderOrder = 10;
    this.group.add(flame);

    this._campfires.push({
      mesh: flame,
      uFrame,
      frames: strip.frames,
      x,
      y: y + h * 0.4,
      z,
      phase: x * 0.47 + z * 0.31,
      sparkT: Math.random() * 0.25,
    });
    if (registerLight) {
      this.lighting.addLampSource(x, y + 1.1, z, 0xff7c2e, lightI, lightD);
    }
  }

  /** Helper: build a warm Chinese red lacquer lantern post */
  _spawnLanternPost(x, z, rot = 0, registerLight = true) {
    const lacquerMat = this.textures.material('lacquer_wood');
    const lanternMat = this.textures.material('lantern_red', { emissiveIntensity: 2.5 });
    const post = new THREE.Group();
    post.position.set(x, 0, z);
    post.rotation.y = rot;

    const stoneBase = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.34, 0.56), this.textures.material('stone_plaza'));
    stoneBase.position.y = 0.17;
    stoneBase.receiveShadow = true;
    post.add(stoneBase);

    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.8, 0.24), lacquerMat);
    pole.position.y = 2.0;
    pole.castShadow = true;
    post.add(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.18, 0.18), lacquerMat);
    arm.position.set(0.38, 3.72, 0);
    post.add(arm);

    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.74, 0.52), lanternMat);
    lamp.position.set(0.75, 3.22, 0);
    post.add(lamp);

    this.group.add(post);
    if (registerLight) {
      this.lighting.addLampSource(x + Math.cos(rot) * 0.75, 3.25, z - Math.sin(rot) * 0.75, 0xff8a3c, 15, 16);
    }
    this.colliders.push({ x, z, r: 0.48 });
  }

  /** Helper: build a Lumina-inspired detailed Chinese Junk Ship (`Ships.js` curved sheer hull, aftcastle, battened sails!) */
  _spawnJunkShip(x, z, rotY, scale = 1.0, phase = 0) {
    const deckMat = this.textures.material('wood_deck');
    const lacquerMat = this.textures.material('lacquer_wood');
    const sailMat = this.textures.material('sail_junk', { side: THREE.DoubleSide });
    const lanternMat = this.textures.material('lantern_red', { emissiveIntensity: 2.6 });
    const bronzeMat = this.textures.material('bronze_metal');

    const ship = new THREE.Group();
    ship.position.set(x, 0.05, z);
    ship.rotation.y = rotY;
    ship.scale.setScalar(scale);

    const hullLen = 16.5;
    const stations = [-0.5, -0.32, -0.1, 0.14, 0.34, 0.5];
    for (let i = 0; i < stations.length - 1; i++) {
      const t0 = stations[i], t1 = stations[i + 1];
      const tm = (t0 + t1) * 0.5;
      const segLen = (t1 - t0) * hullLen;
      const width = 5.6 * Math.pow(Math.max(0.18, 1 - Math.pow(Math.abs(tm * 2), 2.1)), 0.52);
      const sheer = tm < 0 ? Math.pow(-tm * 2, 2) * 1.15 : Math.pow(tm * 2, 2) * 0.85;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(width, 2.2 + sheer * 0.45, segLen + 0.18), deckMat);
      seg.position.set(0, 0.55 + sheer * 0.32, tm * hullLen);
      seg.castShadow = true;
      seg.receiveShadow = true;
      ship.add(seg);

      for (const sx of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.58, segLen + 0.16), lacquerMat);
        rail.position.set(sx * (width * 0.5 - 0.12), 1.85 + sheer * 0.5, tm * hullLen);
        ship.add(rail);
      }
    }

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(4.8, 2.35, 4.6), lacquerMat);
    cabin.position.set(0, 2.85, -5.2);
    cabin.castShadow = true;
    ship.add(cabin);
    const cabinRoof = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.42, 5.2), this.textures.material('roof_pagoda'));
    cabinRoof.position.set(0, 4.18, -5.2);
    cabinRoof.castShadow = true;
    ship.add(cabinRoof);

    const masts = [
      { z: 0.4, h: 13.5, sw: 6.8, sh: 8.2, y: 8.2 },
      { z: 5.2, h: 9.8, sw: 4.8, sh: 5.8, y: 6.2 },
    ];
    for (const ms of masts) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, ms.h, 7), deckMat);
      mast.position.set(0, ms.h * 0.5 + 0.8, ms.z);
      mast.castShadow = true;
      ship.add(mast);

      const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, ms.sw + 0.8, 6), deckMat);
      yard.rotation.z = Math.PI / 2;
      yard.position.set(0, ms.y + ms.sh * 0.48, ms.z + 0.3);
      ship.add(yard);

      const sGeo = new THREE.PlaneGeometry(ms.sw, ms.sh, 4, 4);
      const sp = sGeo.attributes.position;
      for (let k = 0; k < sp.count; k++) {
        const u = sp.getX(k) / (ms.sw * 0.5);
        const v = sp.getY(k) / (ms.sh * 0.5);
        sp.setZ(k, (1 - u * u * 0.65) * (1 - v * v * 0.5) * 0.85);
      }
      sGeo.computeVertexNormals();
      const sail = new THREE.Mesh(sGeo, sailMat);
      sail.position.set(0, ms.y, ms.z + 0.35);
      sail.rotation.y = 0.24;
      sail.castShadow = true;
      ship.add(sail);
    }

    const sprit = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, 4.6, 6), deckMat);
    sprit.position.set(0, 2.5, 9.4);
    sprit.rotation.x = 1.15;
    ship.add(sprit);

    const ornament = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), bronzeMat);
    ornament.position.set(0, 2.9, 8.6);
    ship.add(ornament);

    const sternLan = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.92, 0.68), lanternMat);
    sternLan.position.set(0, 4.9, -7.8);
    ship.add(sternLan);

    this.group.add(ship);
    this.swayNodes.push({ obj: ship, kind: 'ship', phase });
  }

  _buildWater() {
    this._canopyMats = {
      sakura: this._makeCanopyMaterial('sakura_canopy', { emissiveLift: 0.44, swayAmp: 0.10 }),
      pine: this._makeCanopyMaterial('pine_canopy', { emissiveLift: 0.32, swayAmp: 0.08 }),
      juniper: this._makeCanopyMaterial('juniper_canopy', { emissiveLift: 0.34, swayAmp: 0.06 }),
      bamboo: this._makeCanopyMaterial('bamboo_leaf', { emissiveLift: 0.38, swayAmp: 0.13 }),
    };

    const shadeDisc = new THREE.CircleGeometry(1, 16);
    shadeDisc.rotateX(-Math.PI / 2);
    const shadeMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const sr = length(uv().sub(0.5)).mul(2.0);
    shadeMat.colorNode = vec4(vec3(0.05, 0.07, 0.09), smoothstep(float(1.0), float(0.18), sr).mul(0.32));

    this._sharedGeos = {
      canopyCard: new THREE.PlaneGeometry(1.0, 1.0),
      shadeDisc,
    };
    this._sharedMats = {
      treeShade: shadeMat,
    };

    const geo = new THREE.PlaneGeometry(620, 620, 1, 1);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.MeshBasicNodeMaterial({ transparent: false });
    const wp = positionWorld;
    // Pixel-quantized world coords (5 texels per unit = razor-sharp Lumina HD-2D ripples & stepped surf!)
    const p = floor(wp.xz.mul(5.0)).div(5.0);
    const dist = length(p);
    const ang = atan(p.y, p.x);
    const shoreR = tslShoreRadius(ang);
    const fromShore = dist.sub(shoreR);

    const wave1 = sin(p.x.mul(0.52).add(this.uTime.mul(1.55)).add(cos(p.y.mul(0.42)).mul(1.25)));
    const wave2 = cos(p.y.mul(0.62).sub(this.uTime.mul(1.25)).add(sin(p.x.mul(0.36)).mul(1.15)));
    const ripple = wave1.mul(0.5).add(wave2.mul(0.5));
    const pixelHash = fract(sin(p.x.mul(12.9898).add(p.y.mul(78.233))).mul(43758.5453));

    // Turquoise shallow reefs -> South China emerald -> deep sapphire abyss
    const shallow = smoothstep(float(22.0), float(0.0), fromShore);
    const midBlend = smoothstep(float(85.0), float(12.0), fromShore);
    const deepCol = vec3(0.025, 0.075, 0.18);
    const midCol = vec3(0.045, 0.24, 0.35);
    const reefCol = vec3(0.11, 0.48, 0.52);
    let col = mix(deepCol, midCol, midBlend);
    col = mix(col, reefCol, shallow);

    // Crisp stepped pixel wave crests
    col = col.add(vec3(0.055, 0.125, 0.165).mul(smoothstep(0.42, 0.65, ripple)));

    // Crisp 3-tier pixel-stepped animated surf foam below bloom threshold (NO hot white horizontal bar!)
    const surfNoise = sin(ang.mul(27.0).add(wave1.mul(1.3))).mul(0.85)
      .add(cos(p.x.mul(0.9).sub(p.y.mul(0.75))).mul(0.65))
      .add(pixelHash.sub(0.5).mul(0.75));
    const dSurf = fromShore.add(surfNoise);
    const shoreZone = smoothstep(float(12.0), float(0.4), dSurf);
    const surfOsc = sin(dSurf.mul(1.55).sub(this.uTime.mul(2.6)).add(wave1.mul(0.7)));
    const outerFoam = smoothstep(0.56, 0.72, surfOsc).mul(shoreZone);
    const lacyEdge = smoothstep(0.18, 0.52, surfOsc.mul(0.45).add(pixelHash.mul(0.75)));
    const innerFoam = smoothstep(float(2.4), float(0.4), dSurf).mul(float(0.55).add(lacyEdge.mul(0.45)));
    const aquaWash = smoothstep(float(5.6), float(1.2), dSurf).mul(0.36);
    col = mix(col, vec3(0.42, 0.74, 0.78), aquaWash);
    col = mix(col, vec3(0.68, 0.80, 0.84), tslClamp(outerFoam.mul(0.72).add(innerFoam.mul(0.84)), float(0.0), float(1.0)));

    // Subtle fine twinkling HDR sun/moon glints on open water (none right on the beach edge!)
    const openSea = smoothstep(float(3.0), float(12.0), fromShore);
    const twinkle = sin(this.uTime.mul(3.4).add(pixelHash.mul(44.0))).mul(0.5).add(0.5);
    const glint = smoothstep(0.978, 0.996, pixelHash).mul(pow(twinkle, float(5.0))).mul(smoothstep(0.2, 0.85, ripple)).mul(openSea);
    const glintCol = mix(vec3(1.55, 1.22, 0.78), vec3(0.95, 0.68, 1.65), this.uStorm);
    col = col.add(glintCol.mul(glint.mul(0.95)));

    col = col.mul(mix(float(1.0), float(0.66), this.uStorm));
    mat.colorNode = vec4(col, float(1.0));

    const water = new THREE.Mesh(geo, mat);
    water.position.y = -0.40;
    water.receiveShadow = false;
    this.group.add(water);
  }

  _buildTerrain() {
    // 1. High-tessellation Scalloped Organic Island Mesh (angSegs=192 -> ZERO straight polygon cuts at shore!)
    const angSegs = 192;
    const radSegs = 20;
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    positions.push(0, 0, 0);
    normals.push(0, 1, 0);
    uvs.push(0.5, 0.5);

    for (let rIdx = 1; rIdx <= radSegs; rIdx++) {
      const frac = rIdx / radSegs;
      for (let aIdx = 0; aIdx < angSegs; aIdx++) {
        const a = (aIdx / angSegs) * Math.PI * 2;
        const shoreR = getIslandShoreRadius(a);
        let r, y;
        if (frac <= 0.84) {
          r = (frac / 0.84) * (shoreR - 2.6);
          y = 0;
        } else {
          // Gentle scalloped tidal slope dipping gracefully below y=-0.40 water plane
          const bankT = (frac - 0.84) / 0.16;
          r = (shoreR - 2.6) + bankT * 7.8;
          y = -Math.pow(bankT, 1.55) * 1.25;
        }
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        positions.push(x, y, z);
        normals.push(0, 1, 0);
        uvs.push(x * 0.08, z * 0.08);
      }
    }

    for (let aIdx = 0; aIdx < angSegs; aIdx++) {
      const next = (aIdx + 1) % angSegs;
      indices.push(0, 1 + next, 1 + aIdx);
    }
    for (let rIdx = 1; rIdx < radSegs; rIdx++) {
      const row0 = 1 + (rIdx - 1) * angSegs;
      const row1 = 1 + rIdx * angSegs;
      for (let aIdx = 0; aIdx < angSegs; aIdx++) {
        const next = (aIdx + 1) % angSegs;
        indices.push(row0 + aIdx, row0 + next, row1 + next);
        indices.push(row0 + aIdx, row1 + next, row1 + aIdx);
      }
    }

    const islandGeo = new THREE.BufferGeometry();
    islandGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    islandGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    islandGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    islandGeo.setIndex(indices);
    islandGeo.computeVertexNormals();

    // 2. Single-Pass WebGPU TSL Pixel-Dithered Multi-Biome Splatting Terrain Material!
    const sandTex = this.textures.get('sand');
    const wetTex = this.textures.get('sand_wet');
    const meadowTex = this.textures.get('meadow_grass');
    const dirtTex = this.textures.get('village_dirt');
    const cobbleTex = this.textures.get('cobble_road');
    const plazaTex = this.textures.get('stone_plaza');
    const rockTex = this.textures.get('cliff_rock');
    const bronzeTex = this.textures.get('bronze_metal');

    const wp = positionWorld;
    const tileUv = wp.xz.mul(0.24);
    const plazaUv = wp.xz.mul(0.26);
    const cSand = texture(sandTex, tileUv).rgb;
    const cWet = texture(wetTex, tileUv).rgb;
    const cMeadow = texture(meadowTex, tileUv).rgb;
    const cDirt = texture(dirtTex, tileUv).rgb;
    const cCobble = texture(cobbleTex, plazaUv).rgb;
    const cPlaza = texture(plazaTex, plazaUv).rgb;
    const cRock = texture(rockTex, tileUv).rgb;
    const cBronze = texture(bronzeTex, plazaUv).rgb;

    // Pixel-quantized grid (4px/u) + crisp hash dithering -> razor-sharp HD-2D biome edges (NO Gaussian blur!)
    const pq = floor(wp.xz.mul(4.0)).div(4.0);
    const n1 = sin(pq.x.mul(0.11).add(cos(pq.y.mul(0.09)).mul(1.8)))
      .add(cos(pq.y.mul(0.14).sub(sin(pq.x.mul(0.08)).mul(1.5)))).mul(0.5);
    const dither = fract(sin(pq.x.mul(12.9898).add(pq.y.mul(78.233))).mul(43758.5453)).sub(0.5);
    // Helper for crisp pixel-dithered splat transition!
    const ditherMask = (val, edge) => smoothstep(float(edge - 0.08), float(edge + 0.08), val.add(dither.mul(0.42)));

    const dist = length(pq);
    const ang = atan(pq.y, pq.x);
    const shoreR = tslShoreRadius(ang);
    const distToShore = shoreR.sub(dist);

    // Base biome blend: Lush Meadow in North/East/Center -> Golden Beach Sand along South & outer coast
    const northEastBias = smoothstep(float(28.0), float(-18.0), pq.y.sub(pq.x.mul(0.32)).add(n1.mul(10.0)));
    const innerMeadow = smoothstep(float(12.0), float(26.0), distToShore.add(n1.mul(6.0)));
    const meadowW = innerMeadow.mul(float(0.58).add(northEastBias.mul(0.42)));
    let ground = mix(cSand, cMeadow, ditherMask(meadowW, 0.48));

    // Western Sea-Fortress weathered stone & packed earth plateau (x < -34)
    const westMask = smoothstep(float(-28.0), float(-48.0), pq.x.add(n1.mul(7.0)))
      .mul(smoothstep(float(46.0), float(18.0), abs(pq.y)))
      .mul(smoothstep(float(6.0), float(18.0), distToShore));
    ground = mix(ground, mix(cDirt, cRock, float(0.46)), ditherMask(westMask, 0.46));

    // Southern Harbor Village packed earth & cobbled square (z = 34..84, |x| < 42)
    const southVillage = smoothstep(float(28.0), float(42.0), pq.y.add(n1.mul(5.0)))
      .mul(smoothstep(float(86.0), float(72.0), pq.y))
      .mul(smoothstep(float(44.0), float(24.0), abs(pq.x)));
    ground = mix(ground, cDirt, ditherMask(southVillage, 0.48));
    const harborSquare = smoothstep(float(21.0), float(13.5), length(pq.sub(vec2(0.0, 56.0))).add(n1.mul(2.5)));
    ground = mix(ground, cCobble, ditherMask(harborSquare, 0.50));

    // Northern Cherry Blossom Sanctuary granite terrace around Shrine (0, -68)
    const northTerrace = smoothstep(float(19.5), float(13.5), length(pq.sub(vec2(0.0, -68.0))).add(n1.mul(2.0)));
    ground = mix(ground, cPlaza, ditherMask(northTerrace, 0.50));

    // 4 Cardinal Stone & Cobble Roads radiating from Central Dragon Plaza with crisp dithered kerbs!
    const roadN = smoothstep(float(3.2), float(2.5), abs(pq.x).add(sin(pq.y.mul(0.14)).mul(0.45)))
      .mul(smoothstep(float(-13.5), float(-16.0), pq.y))
      .mul(smoothstep(float(-66.0), float(-57.0), pq.y));
    const roadS = smoothstep(float(3.6), float(2.7), abs(pq.x).add(sin(pq.y.mul(0.12)).mul(0.45)))
      .mul(smoothstep(float(13.5), float(16.0), pq.y))
      .mul(smoothstep(float(94.0), float(86.0), pq.y));
    const roadE = smoothstep(float(3.0), float(2.3), abs(pq.y.add(float(4.0))).add(sin(pq.x.mul(0.14)).mul(0.45)))
      .mul(smoothstep(float(13.5), float(16.0), pq.x))
      .mul(smoothstep(float(48.0), float(42.0), pq.x));
    const roadW = smoothstep(float(3.0), float(2.3), abs(pq.y.add(float(4.0))).add(sin(pq.x.mul(0.14)).mul(0.45)))
      .mul(smoothstep(float(-13.5), float(-16.0), pq.x))
      .mul(smoothstep(float(-68.0), float(-58.0), pq.x));
    const anyRoad = tslClamp(roadN.add(roadS).add(roadE).add(roadW), float(0.0), float(1.0));
    // Handcrafted avenue variation: lighter carved granite center-runner stones + weathered cobble flanks!
    const centerRunner = smoothstep(float(1.35), float(0.95), abs(pq.x)).mul(roadN.add(roadS))
      .add(smoothstep(float(1.25), float(0.85), abs(pq.y.add(float(4.0)))).mul(roadE.add(roadW)));
    const roadStone = mix(cCobble.mul(float(0.92).add(n1.mul(0.12))), cPlaza.mul(1.06), tslClamp(centerRunner, float(0.0), float(1.0)).mul(0.75));
    ground = mix(ground, roadStone, ditherMask(anyRoad, 0.48));

    // Central Dragon Altar Plaza (r < 15.0) + Crisp World-Space Carved Stone Curb & Gilded Bronze Ring (ZERO radial UV banding!)
    const centerPlaza = ditherMask(smoothstep(float(15.6), float(14.5), dist), 0.5);
    ground = mix(ground, cPlaza, centerPlaza);
    const outerCurb = smoothstep(float(14.0), float(14.3), dist).mul(smoothstep(float(15.2), float(14.9), dist));
    ground = mix(ground, cPlaza.mul(1.22).add(vec3(0.06, 0.04, 0.01)), outerCurb.mul(0.85));
    const innerBronze = smoothstep(float(4.5), float(4.75), dist).mul(smoothstep(float(5.35), float(5.1), dist));
    ground = mix(ground, cBronze.mul(1.38).add(vec3(0.16, 0.11, 0.02)), innerBronze.mul(0.92));

    // Wet Darkened Tidal Beach Band right along the scalloped shoreline
    const wetEdge = smoothstep(float(8.5), float(1.5), distToShore.add(n1.mul(2.2)));
    ground = mix(ground, cWet, ditherMask(wetEdge, 0.48));
    // Extra damp glistening darkening right where surf meets sand
    const dampLine = smoothstep(float(3.4), float(-0.5), distToShore.add(n1.mul(1.2)));
    ground = ground.mul(mix(float(1.0), float(0.76), dampLine));

    // Subtle macro dappled sunlight variation across the island
    const dapple = float(0.90).add(sin(wp.x.mul(0.055).add(wp.z.mul(0.042))).mul(0.06))
      .add(cos(wp.x.mul(0.038).sub(wp.z.mul(0.062))).mul(0.05));
    ground = ground.mul(dapple);

    const terrainMat = new THREE.MeshLambertNodeMaterial({
      normalMap: this.textures.normal('sand'),
      normalScale: new THREE.Vector2(0.55, 0.55),
    });
    terrainMat.colorNode = vec4(ground, float(1.0));

    const island = new THREE.Mesh(islandGeo, terrainMat);
    island.receiveShadow = true;
    this.group.add(island);
  }

  _buildCenterPlaza() {
    const lacquerMat = this.textures.material('lacquer_wood');
    const roofMat = this.textures.material('roof_pagoda');
    const stoneMat = this.textures.material('stone_plaza');
    const bronzeMat = this.textures.material('bronze_metal');
    const lanternMat = this.textures.material('lantern_red', { emissiveIntensity: 2.5 });

    // 4 Corner Bronze Dragon Braziers ringing the plaza (at ±13.5, ±13.5 — keeps r=23.5 arena wide open!)
    const brazierPos = [[-13.5, -13.5], [13.5, -13.5], [-13.5, 13.5], [13.5, 13.5]];
    for (const [bx, bz] of brazierPos) {
      this._spawnBrazier(bx, bz, 1.05, true);
    }

    // Grand Red Dragon Paifang Archway at the North Plaza Entrance (z = -18.5, wide 7.2u clearance!)
    const arch = new THREE.Group();
    arch.position.set(0, 0, -18.5);
    const pillarGeo = new THREE.BoxGeometry(0.7, 5.6, 0.7);
    for (const sx of [-4.0, 4.0]) {
      const pBase = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.7, 1.2), stoneMat);
      pBase.position.set(sx, 0.35, 0);
      pBase.castShadow = true;
      arch.add(pBase);
      const p = new THREE.Mesh(pillarGeo, lacquerMat);
      p.position.set(sx, 3.1, 0);
      p.castShadow = true;
      p.receiveShadow = true;
      arch.add(p);
      this.colliders.push({ x: sx, z: -18.5, r: 0.78 });
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.78, 0.96), lacquerMat);
    lintel.position.set(0, 5.5, 0);
    lintel.castShadow = true;
    arch.add(lintel);
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 1.08), bronzeMat);
    plaque.position.set(0, 5.5, 0);
    arch.add(plaque);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.58, 2.3), roofMat);
    roof.position.set(0, 6.2, 0);
    roof.castShadow = true;
    arch.add(roof);
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.48, 1.4), roofMat);
    ridge.position.set(0, 6.72, 0);
    ridge.castShadow = true;
    arch.add(ridge);
    for (const sx of [-2.8, 2.8]) {
      const lan = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.78, 0.56), lanternMat);
      lan.position.set(sx, 4.65, 0);
      arch.add(lan);
      this.lighting.addLampSource(sx, 4.6, -18.5, 0xff7b36, 16, 16);
    }
    this.group.add(arch);
  }

  _buildNorthSanctuary() {
    const rng = new RNG(3101);
    const lacquerMat = this.textures.material('lacquer_wood');
    const roofMat = this.textures.material('roof_pagoda');
    const stoneMat = this.textures.material('stone_plaza');
    const fortMat = this.textures.material('fortress_stone');
    const plasterMat = this.textures.material('plaster_wall');
    const winMat = this.textures.material('window_glow', { emissiveIntensity: 2.0 });
    const lanternMat = this.textures.material('lantern_red', { emissiveIntensity: 2.5 });
    const bronzeMat = this.textures.material('bronze_metal');

    // 1. Pilgrim Avenue Lanterns & Lumina Wayside Bronze Bell Chimes leading North
    for (const lz of [-30, -44, -56]) {
      this._spawnLanternPost(-5.6, lz, 0, true);
      this._spawnLanternPost(5.6, lz, Math.PI, true);
    }
    for (const sx of [-11, 11]) {
      const chime = new THREE.Group();
      chime.position.set(sx, 0, -48);
      for (const px of [-0.9, 0.9]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 2.9, 6), lacquerMat);
        p.position.set(px, 1.45, 0);
        p.castShadow = true;
        chime.add(p);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.22, 0.26), lacquerMat);
      beam.position.y = 2.85;
      chime.add(beam);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.28, 0.85), roofMat);
      cap.position.y = 3.12;
      cap.castShadow = true;
      chime.add(cap);
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.38, 0.65, 8), bronzeMat);
      bell.position.y = 2.25;
      chime.add(bell);
      this.group.add(chime);
      this.swayNodes.push({ obj: bell, kind: 'chime', phase: sx * 0.5 });
      this.colliders.push({ x: sx, z: -48, r: 1.15 });
    }

    // 2. Detailed Multi-Tier Imperial Red Dragon Pagoda Shrine at (0, -68) — Colonnade Pillars, Steps, Lattice & Upturned Eaves!
    const shrine = new THREE.Group();
    shrine.position.set(0, 0, -68);

    // 2-tier carved stone podium + wide 3-step ceremonial front stairs + balustrades
    const t1 = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.65, 11.4), stoneMat);
    t1.position.y = 0.325; t1.castShadow = true; t1.receiveShadow = true; shrine.add(t1);
    const t2 = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.65, 8.8), stoneMat);
    t2.position.y = 0.975; t2.castShadow = true; t2.receiveShadow = true; shrine.add(t2);
    for (let st = 0; st < 3; st++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.36, 1.1), stoneMat);
      step.position.set(0, 0.18 + st * 0.34, 6.4 - st * 0.8);
      step.receiveShadow = true;
      shrine.add(step);
    }
    for (const sx of [-2.45, 2.45]) {
      const bal = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.95, 2.8), fortMat);
      bal.position.set(sx, 0.72, 5.6);
      bal.castShadow = true;
      shrine.add(bal);
    }

    // Recessed plaster/lacquer sanctuary core + exterior crimson colonnade pillars!
    const core1 = new THREE.Mesh(new THREE.BoxGeometry(7.6, 4.0, 5.4), plasterMat);
    core1.position.y = 3.3; core1.castShadow = true; core1.receiveShadow = true; shrine.add(core1);

    // 8 Red Lacquer Exterior Colonnade Pillars around the gallery veranda
    const colXs = [-4.6, -1.7, 1.7, 4.6];
    const colZs = [-3.4, 3.4];
    for (const cx of colXs) {
      for (const cz of colZs) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 4.1, 8), lacquerMat);
        col.position.set(cx, 3.35, cz);
        col.castShadow = true;
        shrine.add(col);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.24, 0.7), bronzeMat);
        cap.position.set(cx, 5.38, cz);
        shrine.add(cap);
      }
    }
    // Deep recessed crimson sanctuary doorway + hanging temple lantern + framed lattice side windows
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.9, 0.35), lacquerMat);
    doorFrame.position.set(0, 2.75, 2.76);
    shrine.add(doorFrame);
    const doorRecess = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.4, 0.42), new THREE.MeshBasicNodeMaterial({ color: 0x260c10 }));
    doorRecess.position.set(0, 2.55, 2.78);
    shrine.add(doorRecess);
    const shrineLan = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.78, 0.56), lanternMat);
    shrineLan.position.set(0, 4.45, 3.38);
    shrine.add(shrineLan);
    for (const wx of [-2.6, 2.6]) {
      const wFrame = new THREE.Mesh(new THREE.BoxGeometry(1.42, 1.52, 0.24), lacquerMat);
      wFrame.position.set(wx, 3.25, 2.74);
      shrine.add(wFrame);
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 1.22), winMat);
      win.position.set(wx, 3.25, 2.88);
      shrine.add(win);
    }

    // Layered Tier-1 Overhanging Pagoda Roof + Upturned Corner Eaves + Gilded Ridge!
    const eave1 = new THREE.Mesh(new THREE.BoxGeometry(11.8, 0.36, 9.2), lacquerMat);
    eave1.position.y = 5.52; eave1.castShadow = true; shrine.add(eave1);
    const roof1 = new THREE.Mesh(new THREE.ConeGeometry(8.8, 2.0, 4), roofMat);
    roof1.rotation.y = Math.PI / 4; roof1.position.y = 6.65; roof1.castShadow = true; shrine.add(roof1);
    for (const [ex, ez] of [[-5.7, -4.4], [5.7, -4.4], [-5.7, 4.4], [5.7, 4.4]]) {
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.36, 0.9), bronzeMat);
      tip.position.set(ex, 5.76, ez);
      tip.rotation.z = ex > 0 ? 0.32 : -0.32;
      shrine.add(tip);
    }

    // Tier-2 Upper Gallery + Colonnade + Pagoda Roof + Carved Bronze Lotus Finial Spire!
    const core2 = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.6, 4.0), lacquerMat);
    core2.position.y = 8.4; core2.castShadow = true; shrine.add(core2);
    const wUpper = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.15), winMat);
    wUpper.position.set(0, 8.45, 2.04); shrine.add(wUpper);
    const eave2 = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.32, 6.2), lacquerMat);
    eave2.position.y = 9.76; eave2.castShadow = true; shrine.add(eave2);
    const roof2 = new THREE.Mesh(new THREE.ConeGeometry(6.0, 2.1, 4), roofMat);
    roof2.rotation.y = Math.PI / 4; roof2.position.y = 10.9; roof2.castShadow = true; shrine.add(roof2);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.28, 2.5, 8), bronzeMat);
    spire.position.y = 12.8; shrine.add(spire);
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), bronzeMat);
    orb.position.y = 13.7; shrine.add(orb);

    this.group.add(shrine);
    this.colliders.push({ x: 0, z: -68, r: 7.6 });
    this._spawnBrazier(-5.8, -60.5, 0.95, true);
    this._spawnBrazier(5.8, -60.5, 0.95, true);

    // 3. Cherry Blossom Sanctuary Grove (18 Lumina Broadleaf Sakura Trees — Instanced Canopies -> 120+ FPS!)
    const sakuraSpots = [
      [-18, -32], [18, -32], [-26, -42], [26, -42], [-16, -54], [16, -54],
      [-32, -56], [32, -56], [-22, -68], [22, -68], [-38, -68], [38, -68],
      [-14, -80], [14, -80], [-28, -82], [28, -82], [-44, -46], [42, -44],
    ];
    for (const [tx, tz] of sakuraSpots) {
      if (this._hitsExistingCollider(tx, tz, 3.0)) continue;
      this._spawnLuminaTree(tx, tz, 'sakura', rng, rng.range(0.92, 1.22));
    }

    // 4. Asymmetrical Weathered River-Stone Cairns (irregular canted boulders — NOT smooth striped cones!)
    const rockMat = this.textures.material('cliff_rock');
    const cairns = [[-22, -38], [24, -48], [-19, -74], [21, -76], [-34, -62], [35, -60]];
    for (const [cx, cz] of cairns) {
      const c = new THREE.Group();
      c.position.set(cx, 0, cz);
      const layers = [
        { r: 0.72, sx: 1.25, sy: 0.52, sz: 1.05, y: 0.28, ox: 0, oz: 0 },
        { r: 0.56, sx: 1.15, sy: 0.54, sz: 0.92, y: 0.72, ox: 0.14, oz: -0.08 },
        { r: 0.42, sx: 1.05, sy: 0.58, sz: 1.12, y: 1.10, ox: -0.08, oz: 0.1 },
        { r: 0.28, sx: 1.0, sy: 0.65, sz: 0.95, y: 1.42, ox: 0.05, oz: 0.02 },
      ];
      for (const L of layers) {
        const st = new THREE.Mesh(new THREE.DodecahedronGeometry(L.r, 0), rockMat);
        st.position.set(L.ox, L.y, L.oz);
        st.scale.set(L.sx, L.sy, L.sz);
        st.rotation.set(rng.range(-0.2, 0.2), rng.range(0, Math.PI * 2), rng.range(-0.18, 0.18));
        st.castShadow = true;
        st.receiveShadow = true;
        c.add(st);
      }
      this.group.add(c);
      this.colliders.push({ x: cx, z: cz, r: 0.9 });
    }
  }

  _buildSouthHarborVillage() {
    const lacquerMat = this.textures.material('lacquer_wood');
    const plasterMat = this.textures.material('plaster_wall');
    const roofMat = this.textures.material('roof_pagoda');
    const deckMat = this.textures.material('wood_deck');
    const stoneMat = this.textures.material('stone_plaza');
    const winMat = this.textures.material('window_glow', { emissiveIntensity: 2.2 });
    const awningMat = this.textures.material('awning_stripe', { side: THREE.DoubleSide });
    const lanternMat = this.textures.material('lantern_red', { emissiveIntensity: 2.5 });
    const crateMat = this.textures.material('crate');
    const barrelMat = this.textures.material('barrel_wood');

    // 1. 5 Qing Coastal Village Houses flanking the South Harbor Square
    const houses = [
      { x: -25, z: 46, w: 7.4, d: 5.6, rot: 0.14 },
      { x: 26, z: 45, w: 7.8, d: 5.6, rot: -0.16 },
      { x: -34, z: 66, w: 7.0, d: 5.4, rot: 0.28 },
      { x: 33, z: 65, w: 7.4, d: 5.4, rot: -0.22 },
      { x: 22, z: 82, w: 6.4, d: 4.8, rot: -0.1 },
    ];
    for (const h of houses) {
      const hg = new THREE.Group();
      hg.position.set(h.x, 0, h.z);
      hg.rotation.y = h.rot;

      const found = new THREE.Mesh(new THREE.BoxGeometry(h.w + 0.5, 0.55, h.d + 0.5), stoneMat);
      found.position.y = 0.275; found.receiveShadow = true; hg.add(found);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(h.w, 3.3, h.d), plasterMat);
      wall.position.y = 2.15; wall.castShadow = true; wall.receiveShadow = true; hg.add(wall);

      for (const wx of [-h.w * 0.28, h.w * 0.28]) {
        const wPane = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), winMat);
        wPane.position.set(wx, 2.25, h.d * 0.5 + 0.04);
        hg.add(wPane);
      }
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 0.15), lacquerMat);
      door.position.set(0, 1.55, h.d * 0.5 + 0.04);
      hg.add(door);

      const rMain = new THREE.Mesh(new THREE.BoxGeometry(h.w + 1.5, 0.45, h.d + 1.5), roofMat);
      rMain.position.y = 4.02; rMain.castShadow = true; hg.add(rMain);
      const rUpper = new THREE.Mesh(new THREE.BoxGeometry(h.w * 0.78, 1.05, h.d * 0.62), roofMat);
      rUpper.position.y = 4.72; rUpper.castShadow = true; hg.add(rUpper);
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(h.w * 0.86, 0.26, 0.44), lacquerMat);
      ridge.position.y = 5.3; hg.add(ridge);

      this.group.add(hg);
      this.lighting.addLampSource(h.x, 2.4, h.z + h.d * 0.6, 0xff9b48, 13, 15);
      this.colliders.push({ x: h.x, z: h.z, r: Math.max(h.w, h.d) * 0.52 });
    }

    // 2. 4 Lumina Wooden Market Stalls
    const stalls = [
      { x: -12.5, z: 42, rot: 0.45 },
      { x: 12.5, z: 42, rot: -0.45 },
      { x: -14.0, z: 66, rot: 0.25 },
      { x: 14.0, z: 66, rot: -0.25 },
    ];
    for (const s of stalls) {
      const st = new THREE.Group();
      st.position.set(s.x, 0, s.z);
      st.rotation.y = s.rot;

      for (const [px, pz, ph] of [[-1.6, -0.8, 2.9], [1.6, -0.8, 2.9], [-1.6, 0.8, 2.35], [1.6, 0.8, 2.35]]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, ph, 0.16), lacquerMat);
        post.position.set(px, ph * 0.5, pz); post.castShadow = true; st.add(post);
      }
      const awning = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.08, 2.45), awningMat);
      awning.position.set(0, 2.66, 0.14); awning.rotation.x = 0.28; awning.castShadow = true; st.add(awning);
      const counter = new THREE.Mesh(new THREE.BoxGeometry(3.3, 1.0, 0.82), deckMat);
      counter.position.set(0, 0.5, 0.35); counter.castShadow = true; counter.receiveShadow = true; st.add(counter);
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.65, 0.06), lacquerMat);
      skirt.position.set(0, 0.45, 0.78); st.add(skirt);

      const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.62, 0.68), crateMat);
      c1.position.set(-0.9, 1.32, 0.35); st.add(c1);
      const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.92, 8), barrelMat);
      b1.position.set(2.15, 0.46, 0.2); b1.castShadow = true; st.add(b1);

      this.group.add(st);
      this.colliders.push({ x: s.x, z: s.z, r: 2.15 });
    }

    // 3. Lumina Octagonal Stone Village Well at (-12, 55)
    const well = new THREE.Group();
    well.position.set(-12, 0, 55);
    const wWall = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.25, 0.95, 8), this.textures.material('fortress_stone'));
    wWall.position.y = 0.475; wWall.castShadow = true; wWall.receiveShadow = true; well.add(wWall);
    for (const sx of [-1.02, 1.02]) {
      const wp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.5, 0.18), lacquerMat);
      wp.position.set(sx, 1.7, 0); wp.castShadow = true; well.add(wp);
    }
    const wRoof = new THREE.Mesh(new THREE.ConeGeometry(1.85, 0.95, 4), roofMat);
    wRoof.rotation.y = Math.PI / 4; wRoof.position.y = 3.35; wRoof.castShadow = true; well.add(wRoof);
    this.group.add(well);
    this.colliders.push({ x: -12, z: 55, r: 1.45 });

    // 4. Clean Unobstructed Southern Avenue — Flanking Tall Lantern Posts + Harbor Bollards & Cargo Stacks (NO center roadblock!)
    for (const lz of [34, 54, 74, 88]) {
      this._spawnLanternPost(-6.8, lz, 0, true);
      this._spawnLanternPost(6.8, lz, Math.PI, true);
    }
    // High Arching Harbor Timber Gate + Hanging Lanterns cleanly at z = 54 (y = 6.2 — clearly overhead!)
    const hGate = new THREE.Group();
    hGate.position.set(0, 0, 54);
    const hBeam = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.26, 0.26), lacquerMat);
    hBeam.position.y = 5.6;
    hGate.add(hBeam);
    for (const lx of [-3.4, 3.4]) {
      const lan = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.46), lanternMat);
      lan.position.set(lx, 5.05, 0);
      hGate.add(lan);
    }
    this.group.add(hGate);

    // Harbor-side cargo clusters, wine barrels & mooring bollards flanking the lower promenade!
    const harborClutter = [
      [-8.5, 82], [8.6, 80], [-19.5, 86], [19.5, 86], [-7.8, 92], [7.8, 92],
    ];
    for (const [hx, hz] of harborClutter) {
      const cg = new THREE.Group();
      cg.position.set(hx, 0, hz);
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), crateMat);
      c1.position.set(0, 0.6, 0); c1.rotation.y = hx * 0.4; c1.castShadow = true; cg.add(c1);
      const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 1.0, 8), barrelMat);
      b1.position.set(1.05, 0.5, 0.55); b1.castShadow = true; cg.add(b1);
      const b2 = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.88, 8), barrelMat);
      b2.position.set(-0.2, 1.58, 0.1); b2.castShadow = true; cg.add(b2);
      this.group.add(cg);
      this.colliders.push({ x: hx, z: hz, r: 1.35 });
    }

    // Warm Village Campfire in Harbor Square
    this._spawnCampfirePit(11.2, 55, 20, 18);

    // 5. Twin Long Timber Pirate Piers + Mooring Bollards + 5 Detailed Chinese Junk Ships!
    for (const px of [-12, 12]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.48, 28), deckMat);
      pier.position.set(px, 0.24, 108);
      pier.castShadow = true;
      pier.receiveShadow = true;
      this.group.add(pier);

      for (const sx of [-2.7, 2.7]) {
        for (let pz = 96; pz <= 120; pz += 6) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 2.8, 6), deckMat);
          post.position.set(px + sx, 0.0, pz);
          post.castShadow = true;
          this.group.add(post);
        }
      }
      this._spawnLanternPost(px + (px < 0 ? -2.5 : 2.5), 118, px < 0 ? 0 : Math.PI, true);
    }

    // Moored Hero Chinese Junk Ships & Horizon Armada
    this._spawnJunkShip(-26, 114, 0.42, 1.08, 0.0);
    this._spawnJunkShip(28, 112, -0.52, 1.02, 1.9);
    this._spawnJunkShip(96, 54, -1.18, 0.95, 3.4);
    this._spawnJunkShip(-115, 76, 0.88, 1.15, 4.7);
    this._spawnJunkShip(118, -62, -2.1, 1.12, 2.6);
  }

  _buildEastBambooAndPond() {
    const rng = new RNG(5209);
    const bambooMat = this.textures.material('bamboo_stalk');
    const lacquerMat = this.textures.material('lacquer_wood');
    const bronzeMat = this.textures.material('bronze_metal');
    const deckMat = this.textures.material('wood_deck');
    const rockMat = this.textures.material('cliff_rock');

    // 1. Sacred Jade Lotus Pond at (58, -6), r = 12.2 — Crisp Stepped Pixel Bank + Rippling Jade Water!
    const px = this.pond.x, pz = this.pond.z, pr = this.pond.r;
    const pondGeo = new THREE.CircleGeometry(pr, 48);
    pondGeo.rotateX(-Math.PI / 2);
    const pondMat = new THREE.MeshBasicNodeMaterial({ transparent: true, alphaTest: 0.4 });
    const wp = positionWorld;
    const pq = floor(wp.xz.mul(5.0)).div(5.0);
    const dPond = length(pq.sub(vec2(px, pz)));
    const pWave = sin(atan(pq.y.sub(pz), pq.x.sub(px)).mul(9.0)).mul(0.35);
    const dEdge = dPond.add(pWave);
    const pRipple = sin(dPond.mul(2.1).sub(this.uTime.mul(2.2))).mul(0.5).add(0.5);
    const pCore = mix(vec3(0.06, 0.34, 0.38), vec3(0.18, 0.64, 0.60), smoothstep(float(pr), float(2.0), dPond));
    const pRing = smoothstep(0.76, 0.94, pRipple).mul(0.16);
    const shallowStep = smoothstep(float(pr - 1.5), float(pr - 0.8), dEdge);
    const stoneRim = smoothstep(float(pr - 0.55), float(pr - 0.25), dEdge);
    let pCol = mix(pCore.add(vec3(pRing, pRing.mul(1.3), pRing.mul(1.1))), vec3(0.36, 0.76, 0.72), shallowStep.mul(0.55));
    pCol = mix(pCol, vec3(0.34, 0.38, 0.36), stoneRim); // crisp stepped mossy stone curb at water's edge!
    pondMat.colorNode = vec4(pCol, smoothstep(float(pr + 0.05), float(pr - 0.12), dEdge));
    const pondMesh = new THREE.Mesh(pondGeo, pondMat);
    pondMesh.position.set(px, 0.048, pz);
    this.group.add(pondMesh);

    // Floating Jade Lily Pads & Pink Lotus Blossoms
    if (this.fxAtlas) {
      const lotusMat = new THREE.MeshBasicNodeMaterial({ map: this.fxAtlas.lotusPad, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
      const lilyMat = new THREE.MeshBasicNodeMaterial({ map: this.fxAtlas.lilyPad, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
      const padGeo = new THREE.PlaneGeometry(1.5, 1.5);
      padGeo.rotateX(-Math.PI / 2);
      for (let i = 0; i < 28; i++) {
        const a = rng.range(0, Math.PI * 2);
        const r = rng.range(2.2, pr - 1.7);
        const lx = px + Math.cos(a) * r;
        const lz = pz + Math.sin(a) * r;
        if (Math.abs(lz - pz) < 3.2) continue;
        const m = new THREE.Mesh(padGeo, i % 3 === 0 ? lotusMat : lilyMat);
        m.position.set(lx, 0.085, lz);
        m.rotation.y = rng.range(0, Math.PI * 2);
        const s = rng.range(0.72, 1.32);
        m.scale.set(s, 1, s);
        this.group.add(m);
      }
    }

    // 2. Walkable Arched Crimson Lacquer Footbridge — Seamless Joined Deck + Continuous Curved Handrails & Gold Caps!
    const bridge = new THREE.Group();
    bridge.position.set(px, 0, pz);
    const bLen = pr * 2 + 3.2;
    const bSteps = 13;
    const segW = bLen / bSteps;
    for (let i = 0; i < bSteps; i++) {
      const t = (i / (bSteps - 1)) * 2 - 1;
      const archY = Math.cos(t * Math.PI * 0.5) * 0.78;
      const slope = -Math.sin(t * Math.PI * 0.5) * 0.095;
      // Tightly overlapping deck planks + crimson side fascia beams (ZERO gaps between slabs!)
      const plank = new THREE.Mesh(new THREE.BoxGeometry(segW + 0.36, 0.28, 4.6), deckMat);
      plank.position.set(t * (bLen * 0.48), 0.16 + archY, 0);
      plank.rotation.z = slope;
      plank.castShadow = true;
      plank.receiveShadow = true;
      bridge.add(plank);

      for (const sz of [-2.22, 2.22]) {
        const fascia = new THREE.Mesh(new THREE.BoxGeometry(segW + 0.36, 0.34, 0.22), lacquerMat);
        fascia.position.set(t * (bLen * 0.48), 0.22 + archY, sz);
        fascia.rotation.z = slope;
        bridge.add(fascia);
        // Continuous curved crimson top & mid handrails!
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(segW + 0.32, 0.18, 0.22), lacquerMat);
        topRail.position.set(t * (bLen * 0.48), 1.36 + archY, sz);
        topRail.rotation.z = slope;
        topRail.castShadow = true;
        bridge.add(topRail);
        const midRail = new THREE.Mesh(new THREE.BoxGeometry(segW + 0.32, 0.11, 0.14), lacquerMat);
        midRail.position.set(t * (bLen * 0.48), 0.82 + archY, sz);
        midRail.rotation.z = slope;
        bridge.add(midRail);
        // Baluster posts with gilded bronze caps every 2 segments
        if (i % 2 === 0) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.38, 0.24), lacquerMat);
          post.position.set(t * (bLen * 0.48), 0.82 + archY, sz);
          post.castShadow = true;
          bridge.add(post);
          const cap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.32), bronzeMat);
          cap.position.set(t * (bLen * 0.48), 1.56 + archY, sz);
          bridge.add(cap);
        }
      }
    }
    this.group.add(bridge);
    this._spawnLanternPost(px - pr - 2.4, pz - 3.2, 0, true);
    this._spawnLanternPost(px + pr + 2.4, pz + 3.2, Math.PI, true);

    // Carved Pond Shoreline Boulders WITH Colliders (prevents enemies clipping through boulders!)
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.2;
      const bx = px + Math.cos(a) * (pr + 0.35);
      const bz = pz + Math.sin(a) * (pr + 0.35);
      if (Math.abs(bz - pz) < 3.8) continue;
      const br = rng.range(0.85, 1.4);
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(br, 0), rockMat);
      rock.position.set(bx, 0.38, bz);
      rock.scale.set(1.2, 0.65, 1.0);
      rock.rotation.y = rng.range(0, Math.PI * 2);
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.group.add(rock);
      this.colliders.push({ x: bx, z: bz, r: br * 1.05 });
    }

    // 3. 26 Multi-Stalk Swaying Emerald Bamboo Clusters (canopy cards instanced!)
    const bq = this._canopyQueue.bamboo;
    for (let i = 0; i < 26; i++) {
      const a = rng.range(-1.15, 1.15);
      const r = rng.range(32, 92);
      const bx = Math.cos(a) * r;
      const bz = Math.sin(a) * r;
      if (Math.hypot(bx - px, bz - pz) < pr + 4.8) continue;
      if (Math.abs(bz + 4) < 5.5 && bx < 48) continue;
      if (this._hitsExistingCollider(bx, bz, 3.2)) continue;

      const clump = new THREE.Group();
      clump.position.set(bx, 0, bz);
      const stalks = rng.int(4, 6);
      for (let s = 0; s < stalks; s++) {
        const sa = (s / stalks) * Math.PI * 2 + rng.range(-0.3, 0.3);
        const sr = rng.range(0.15, 0.72);
        const sh = rng.range(5.2, 7.8);
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, sh, 5), bambooMat);
        stalk.position.set(Math.cos(sa) * sr, sh * 0.5, Math.sin(sa) * sr);
        stalk.rotation.z = rng.range(-0.08, 0.08);
        stalk.rotation.x = rng.range(-0.08, 0.08);
        stalk.castShadow = true;
        clump.add(stalk);
      }
      for (let c = 0; c < 4; c++) {
        const ca = (c / 4) * Math.PI * 2 + rng.range(0, 1);
        bq.push({
          x: bx + Math.cos(ca) * 0.75,
          y: rng.range(4.8, 6.4),
          z: bz + Math.sin(ca) * 0.75,
          sx: 2.8,
          sy: 2.1,
          ry: ca,
          rx: 0,
        });
      }
      this.group.add(clump);
      this.colliders.push({ x: bx, z: bz, r: 0.95 });
    }

    // 4. 14 Lumina Coastal Pine & Wind-Sculpted Juniper Trees
    const treeSpots = [
      [34, -24, 'pine'], [46, -34, 'pine'], [64, -32, 'pine'], [78, -22, 'juniper'],
      [82, 8, 'pine'], [74, 24, 'juniper'], [54, 22, 'pine'], [42, 16, 'juniper'],
      [62, -46, 'pine'], [76, -42, 'juniper'], [86, -6, 'pine'], [48, 34, 'juniper'],
      [36, -12, 'pine'], [68, 36, 'pine'],
    ];
    for (const [tx, tz, kind] of treeSpots) {
      if (Math.hypot(tx - px, tz - pz) < pr + 3.8) continue;
      if (this._hitsExistingCollider(tx, tz, 3.0)) continue;
      this._spawnLuminaTree(tx, tz, kind, rng, rng.range(0.95, 1.2));
    }

    this._spawnBrazier(38, -14, 0.95, true);
    this._spawnBrazier(74, 6, 0.95, true);
  }

  _buildWestSeaFortress() {
    const fortMat = this.textures.material('fortress_stone');
    const deckMat = this.textures.material('wood_deck');
    const bronzeMat = this.textures.material('bronze_metal');
    const lacquerMat = this.textures.material('lacquer_wood');
    const crateMat = this.textures.material('crate');
    const barrelMat = this.textures.material('barrel_wood');
    const sandbagMat = this.textures.material('sand_wet');
    const bannerMat = new THREE.MeshLambertNodeMaterial({
      map: this.textures.get('banner_red'),
      alphaTest: 0.4,
      side: THREE.DoubleSide,
    });
    bannerMat.emissiveNode = texture(this.textures.get('banner_red'), uv()).rgb.mul(0.28);

    // 1. Crenellated Ruined Fortress Battlement Wall Segments
    const wallSegs = [
      { x: -50, z: -26, len: 12, rot: 0.32 },
      { x: -50, z: 18, len: 12, rot: -0.28 },
      { x: -78, z: -26, len: 13, rot: -0.2 },
      { x: -80, z: 12, len: 13, rot: 0.25 },
      { x: -64, z: 34, len: 12, rot: 0.12 },
    ];
    for (const w of wallSegs) {
      const wg = new THREE.Group();
      wg.position.set(w.x, 0, w.z);
      wg.rotation.y = w.rot;
      const base = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.7, w.len), fortMat);
      base.position.y = 1.35; base.castShadow = true; base.receiveShadow = true; wg.add(base);
      for (let m = 0; m < 4; m++) {
        const mz = ((m / 3) - 0.5) * (w.len - 2.2);
        const merlon = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.95, 1.55), fortMat);
        merlon.position.set(0, 3.12, mz); merlon.castShadow = true; wg.add(merlon);
      }
      this.group.add(wg);
      const cosR = Math.cos(w.rot), sinR = Math.sin(w.rot);
      for (let k = -2; k <= 2; k++) {
        const dz = k * (w.len * 0.2);
        this.colliders.push({ x: w.x + sinR * dz, z: w.z + cosR * dz, r: 1.45 });
      }
    }

    // 2. Broken Stone Coastal Watchtower at (-68, -10) with roaring beacon fire!
    const tower = new THREE.Group();
    tower.position.set(-68, 0, -10);
    const tBase = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.9, 6.2, 8), fortMat);
    tBase.position.y = 3.1; tBase.castShadow = true; tBase.receiveShadow = true; tower.add(tBase);
    const tDeck = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.4, 0.45, 8), deckMat);
    tDeck.position.y = 6.35; tDeck.castShadow = true; tower.add(tDeck);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.15, 0.9), fortMat);
      m.position.set(Math.cos(a) * 3.8, 7.05, Math.sin(a) * 3.8);
      m.rotation.y = -a; m.castShadow = true; tower.add(m);
    }
    this.group.add(tower);
    this.colliders.push({ x: -68, z: -10, r: 5.1 });
    this._addAnimatedFireAt(-68, 6.6, -10, 2.2, 3.2, true, 24, 22);

    // 3. 6 Entrenched Bronze Coastal Cannons — Raised Timber Gun-Decks + Sandbag Gabions + Powder Crates & Cannonballs!
    const cannons = [
      [-62, -28, -2.5], [-74, -18, -2.9], [-76, 2, 2.95],
      [-72, 22, 2.4], [-42, -16, -2.1], [-44, 10, 2.2],
    ];
    const ballMat = new THREE.MeshLambertNodeMaterial({ color: 0x24262e });
    for (const [cx, cz, rot] of cannons) {
      const cg = new THREE.Group();
      cg.position.set(cx, 0, cz);
      cg.rotation.y = rot;

      // Timber gun-deck flooring platform
      const deck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.22, 4.2), deckMat);
      deck.position.y = 0.11; deck.receiveShadow = true; cg.add(deck);

      // Curved front sandbag breastwork (6 stacked sandbags)
      for (const [sx, sy, sz, sr] of [[-1.3, 0.35, 1.85, 0.2], [0, 0.35, 2.05, 0], [1.3, 0.35, 1.85, -0.2], [-0.65, 0.68, 1.95, 0.1], [0.65, 0.68, 1.95, -0.1]]) {
        const bag = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.42, 0.68), sandbagMat);
        bag.position.set(sx, sy, sz); bag.rotation.y = sr; bag.castShadow = true; bag.receiveShadow = true; cg.add(bag);
      }

      // Gun carriage + bronze barrel
      const carr = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.72, 1.85), deckMat);
      carr.position.y = 0.56; carr.castShadow = true; cg.add(carr);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 2.65, 8), bronzeMat);
      barrel.rotation.x = Math.PI / 2 - 0.14;
      barrel.position.set(0, 1.16, 0.5); barrel.castShadow = true; cg.add(barrel);

      // Powder crate, barrel & stacked cannonball pyramid on deck
      const pCrate = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.85, 0.95), crateMat);
      pCrate.position.set(-1.35, 0.62, -1.05); pCrate.rotation.y = 0.25; pCrate.castShadow = true; cg.add(pCrate);
      const pBar = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.4, 0.86, 8), barrelMat);
      pBar.position.set(1.42, 0.62, -1.1); pBar.castShadow = true; cg.add(pBar);
      for (const [bx, by, bz] of [[1.05, 0.36, 0.2], [1.45, 0.36, 0.2], [1.25, 0.36, -0.14], [1.25, 0.66, 0.08]]) {
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.19, 6, 6), ballMat);
        ball.position.set(bx, by, bz); cg.add(ball);
      }
      this.group.add(cg);
      this.colliders.push({ x: cx, z: cz, r: 2.15 });
    }

    // 4. 8 Fluttering Crimson-Gold Dragon War Banners
    const banners = [
      [-36, -12], [-36, 4], [-58, -16], [-58, 6],
      [-72, -32], [-72, 28], [-22, -12], [22, -12],
    ];
    for (const [bx, bz] of banners) {
      const bg = new THREE.Group();
      bg.position.set(bx, 0, bz);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 5.4, 5), lacquerMat);
      pole.position.y = 2.7; pole.castShadow = true; bg.add(pole);
      const cross = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.1), lacquerMat);
      cross.position.set(0.65, 5.15, 0); bg.add(cross);
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 2.6, 2, 4), bannerMat);
      cloth.position.set(0.65, 3.82, 0); bg.add(cloth);
      this.group.add(bg);
      this.swayNodes.push({ obj: cloth, kind: 'banner', phase: bx * 0.3 + bz * 0.4 });
      this.colliders.push({ x: bx, z: bz, r: 0.42 });
    }

    // 5. 3 Crackling Guard Campfires across the Western Battery
    const camps = [[-44, -2], [-60, 12], [-56, -22]];
    for (const [fx, fz] of camps) {
      this._spawnCampfirePit(fx, fz, 19, 18);
    }
  }

  _buildOuterBeachAndSeaStacks() {
    const rng = new RNG(7721);
    const barkMat = this.textures.material('bark_palm');
    const cliffMat = this.textures.material('cliff_rock');
    const deckMat = this.textures.material('wood_deck');
    const grassTex = this.textures.get('meadow_grass');
    const grassCapMat = new THREE.MeshLambertNodeMaterial({ map: grassTex });

    const frondGeo = new THREE.PlaneGeometry(3.5, 1.6, 5, 1);
    const fPos = frondGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const u = (fPos.getX(i) + 1.75) / 3.5;
      const droop = Math.sin(u * Math.PI) * 0.58 - u * u * 0.88;
      fPos.setX(i, u * 3.5);
      fPos.setZ(i, droop);
    }
    frondGeo.rotateX(-Math.PI / 2);
    frondGeo.computeVertexNormals();

    const frondTex = this.textures.get('frond_palm');
    const frondRichMat = new THREE.MeshLambertNodeMaterial({
      map: frondTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
    });
    frondRichMat.emissiveNode = texture(frondTex, uv()).rgb.mul(0.30);

    // 32 Leaning Coastal Tropical Palm Trees lining the sandy coves
    for (let i = 0; i < 32; i++) {
      const ang = (i / 32) * Math.PI * 2 + rng.range(-0.06, 0.06);
      const shoreR = getIslandShoreRadius(ang);
      const rad = shoreR - rng.range(7.0, 18.0);
      const px = Math.cos(ang) * rad;
      const pz = Math.sin(ang) * rad;
      if (pz > 82 && Math.abs(px) < 22) continue;
      if (this._hitsExistingCollider(px, pz, 4.2)) continue;

      const palm = new THREE.Group();
      palm.position.set(px, 0, pz);
      const h = rng.range(5.0, 6.8);
      const rot = ang + rng.range(-0.6, 0.6);
      const lean = rng.range(0.16, 0.28);
      let cx = 0, cy = 0, cz = 0;
      const lx = Math.cos(rot), lz = Math.sin(rot);
      for (let s = 0; s < 4; s++) {
        const sh = h / 4;
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.24 - s * 0.032, 0.28 - s * 0.032, sh + 0.14, 6), barkMat);
        seg.position.set(cx + lx * lean * 0.5, cy + sh * 0.5, cz + lz * lean * 0.5);
        seg.rotation.z = -lx * lean * 0.55;
        seg.rotation.x = lz * lean * 0.55;
        seg.castShadow = true;
        palm.add(seg);
        cx += lx * lean; cy += sh; cz += lz * lean;
      }
      const crown = new THREE.Group();
      crown.position.set(cx, cy, cz);
      for (let f = 0; f < 7; f++) {
        const fa = (f / 7) * Math.PI * 2 + rot;
        const frond = new THREE.Mesh(frondGeo, frondRichMat);
        frond.rotation.y = fa;
        frond.rotation.z = 0.12 + (f % 2) * 0.15;
        crown.add(frond);
      }
      palm.add(crown);
      this.group.add(palm);
      this.swayNodes.push({ obj: crown, kind: 'palm', phase: i * 1.1 });
      this.colliders.push({ x: px, z: pz, r: 0.72 });
    }

    // Coastal Tide-Pool Boulders dotting the scalloped beach shoreline (breaks up beach curves naturally!)
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + rng.range(-0.08, 0.08);
      const shoreR = getIslandShoreRadius(a);
      const bx = Math.cos(a) * (shoreR - rng.range(0.5, 4.5));
      const bz = Math.sin(a) * (shoreR - rng.range(0.5, 4.5));
      if (bz > 86 && Math.abs(bx) < 20) continue; // keep southern twin piers clear
      const br = rng.range(1.1, 2.3);
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(br, 0), cliffMat);
      rock.position.set(bx, 0.25, bz);
      rock.scale.set(1.25, 0.58, 1.05);
      rock.rotation.y = rng.range(0, Math.PI * 2);
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.group.add(rock);
      this.colliders.push({ x: bx, z: bz, r: br * 0.9 });
    }

    // Beached Wooden Rowboats / Sampans resting on the coves
    const rowboats = [[-36, 92, 0.5], [38, 90, -0.65], [-88, 42, 1.2], [86, 48, -1.1], [0, 96, 0.15]];
    for (const [rx, rz, rot] of rowboats) {
      const rb = new THREE.Group();
      rb.position.set(rx, 0.16, rz);
      rb.rotation.y = rot;
      rb.rotation.z = 0.08;
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.56, 3.8), deckMat);
      body.castShadow = true;
      rb.add(body);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.12, 0.45), this.textures.material('lacquer_wood'));
      seat.position.y = 0.32;
      rb.add(seat);
      this.group.add(rb);
      this.colliders.push({ x: rx, z: rz, r: 1.5 });
    }

    // 16 Towering Tiered Offshore Sea Stacks & Northern Rim Crags
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + rng.range(-0.1, 0.1);
      if (Math.abs(a - Math.PI * 0.5) < 0.28) continue;
      const shoreR = getIslandShoreRadius(a);
      const dist = shoreR + rng.range(18, 52);
      const sx = Math.cos(a) * dist;
      const sz = Math.sin(a) * dist;
      const r = rng.range(5.5, 11.5);
      const h = rng.range(6.5, 14.5);

      const b1 = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.76, r, h * 0.58, 9), cliffMat);
      b1.position.set(sx, h * 0.24 - 0.6, sz); b1.castShadow = true; b1.receiveShadow = true; this.group.add(b1);
      const b2 = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.48, r * 0.74, h * 0.56, 8), cliffMat);
      b2.position.set(sx + 0.7, h * 0.68 - 0.5, sz - 0.4); b2.castShadow = true; this.group.add(b2);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.5, 0.48, 8), grassCapMat);
      cap.position.set(sx + 0.7, h * 0.96 - 0.4, sz - 0.4); this.group.add(cap);
    }

    const northCrags = [[-22, -94, 7.5, 8.5], [0, -96, 9.0, 10.5], [24, -93, 7.8, 8.8], [-44, -84, 6.8, 7.4], [46, -82, 7.2, 7.8]];
    for (const [cx, cz, r, h] of northCrags) {
      const c1 = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r, h * 0.65, 8), cliffMat);
      c1.position.set(cx, h * 0.28, cz); c1.castShadow = true; this.group.add(c1);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.72, 0.5, 8), grassCapMat);
      cap.position.set(cx, h * 0.62, cz); this.group.add(cap);
      this.colliders.push({ x: cx, z: cz, r: r * 0.85 });
    }
  }

  /**
   * Lumina GroundDetail.js ported to WebGPU InstancedMesh (6 draw calls for 1,200+ wind-swaying plants!)
   */
  _buildInstancedGroundDetail() {
    if (!this.fxAtlas) return;
    const rng = new RNG(9123);
    const dummy = new THREE.Object3D();

    const makeFoliageInstMat = (tex, { sway = 0.14, lift = 0.36, flat = false } = {}) => {
      const mat = new THREE.MeshLambertNodeMaterial({
        map: tex,
        alphaTest: 0.36,
        side: THREE.DoubleSide,
      });
      const samp = texture(tex, uv());
      mat.emissiveNode = samp.rgb.mul(lift);
      if (!flat && sway > 0) {
        const wp = positionWorld;
        const bend = uv().y.mul(uv().y);
        const w = sin(this.uTime.mul(2.3).add(wp.x.mul(0.28)).add(wp.z.mul(0.24))).mul(sway).mul(bend);
        mat.positionNode = positionLocal.add(vec3(w, float(0.0), w.mul(0.45)));
      }
      return mat;
    };

    const buildCrossedQuadGeo = (w, h) => {
      const g1 = new THREE.PlaneGeometry(w, h);
      g1.translate(0, h * 0.46, 0);
      const g2 = new THREE.PlaneGeometry(w, h);
      g2.rotateY(Math.PI * 0.5);
      g2.translate(0, h * 0.46, 0);
      const pos = new Float32Array(8 * 3);
      const norm = new Float32Array(8 * 3);
      const uvs = new Float32Array(8 * 2);
      pos.set(g1.attributes.position.array, 0);
      pos.set(g2.attributes.position.array, 12);
      for (let i = 0; i < 8; i++) { norm[i * 3] = 0; norm[i * 3 + 1] = 0.92; norm[i * 3 + 2] = 0.38; }
      uvs.set(g1.attributes.uv.array, 0);
      uvs.set(g2.attributes.uv.array, 8);
      const idx = [0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geo.setIndex(idx);
      g1.dispose();
      g2.dispose();
      return geo;
    };

    const isClearGround = (x, z, minPlazaR = 16.2) => {
      const d = Math.hypot(x, z);
      if (d < minPlazaR) return false;
      const shoreR = getIslandShoreRadius(Math.atan2(z, x));
      if (d > shoreR - 4.5) return false;
      if (Math.hypot(x - this.pond.x, z - this.pond.z) < this.pond.r + 1.4) return false;
      if (Math.abs(x) < 4.2 && z > -64 && z < 96) return false;
      if (Math.abs(z + 4) < 3.6 && x > -66 && x < 46) return false;
      if (Math.hypot(x, z + 68) < 13.5) return false;
      return !this._hitsExistingCollider(x, z, 1.4);
    };

    const scatterBatch = (tex, count, w, h, filterFn, opts = {}) => {
      const geo = opts.flat ? new THREE.PlaneGeometry(w, h) : buildCrossedQuadGeo(w, h);
      if (opts.flat) geo.rotateX(-Math.PI / 2);
      const mat = makeFoliageInstMat(tex, opts);
      const pts = [];
      let tries = 0;
      while (pts.length < count && tries < count * 8) {
        tries++;
        const a = rng.range(0, Math.PI * 2);
        const shoreR = getIslandShoreRadius(a);
        const r = Math.sqrt(rng.float()) * (shoreR - 5.0);
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        if (!filterFn(x, z)) continue;
        pts.push([x, z]);
      }
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, pts.length));
      mesh.frustumCulled = false;
      mesh.receiveShadow = !!opts.flat;
      pts.forEach(([x, z], idx) => {
        const sc = rng.range(opts.minS ?? 0.78, opts.maxS ?? 1.28);
        dummy.position.set(x, opts.flat ? 0.032 : 0, z);
        dummy.rotation.set(0, rng.range(0, Math.PI * 2), 0);
        dummy.scale.set(sc, opts.flat ? 1 : sc * rng.range(0.88, 1.18), sc);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      this.group.add(mesh);
    };

    scatterBatch(this.fxAtlas.grassTuft, 440, 1.15, 0.95, (x, z) => isClearGround(x, z, 16.2), { sway: 0.12, lift: 0.36 });
    scatterBatch(this.fxAtlas.grassTall, 250, 1.15, 1.65, (x, z) => isClearGround(x, z, 20.0) && (z < 26 || x > 18), { sway: 0.22, lift: 0.34 });
    scatterBatch(this.fxAtlas.grassFlowers, 220, 1.15, 1.05, (x, z) => isClearGround(x, z, 17.5) && (z < 36 || Math.abs(x) > 22), { sway: 0.14, lift: 0.42 });
    scatterBatch(this.fxAtlas.fernBush, 150, 1.65, 1.28, (x, z) => isClearGround(x, z, 22.0), { sway: 0.10, lift: 0.32, minS: 0.85, maxS: 1.38 });

    // Pond Reeds & Cattails hugging the Sacred Jade Lotus Pond shoreline
    const reedGeo = buildCrossedQuadGeo(1.15, 1.85);
    const reedMat = makeFoliageInstMat(this.fxAtlas.reeds, { sway: 0.20, lift: 0.36 });
    const reedPts = [];
    for (let i = 0; i < 68; i++) {
      const a = (i / 68) * Math.PI * 2 + rng.range(-0.04, 0.04);
      const rr = this.pond.r + rng.range(-0.5, 1.2);
      const rx = this.pond.x + Math.cos(a) * rr;
      const rz = this.pond.z + Math.sin(a) * rr;
      if (Math.abs(rz - this.pond.z) < 3.6) continue;
      reedPts.push([rx, rz]);
    }
    const reedMesh = new THREE.InstancedMesh(reedGeo, reedMat, Math.max(1, reedPts.length));
    reedMesh.frustumCulled = false;
    reedPts.forEach(([x, z], idx) => {
      const sc = rng.range(0.82, 1.25);
      dummy.position.set(x, 0, z);
      dummy.rotation.set(0, rng.range(0, Math.PI * 2), 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      reedMesh.setMatrixAt(idx, dummy.matrix);
    });
    reedMesh.instanceMatrix.needsUpdate = true;
    this.group.add(reedMesh);

    // Subtle Rim Moss ONLY along the outer plaza rim & road edges (NO noisy moss confetti on center stones!)
    scatterBatch(this.fxAtlas.decalMoss, 22, 2.8, 2.8, (x, z) => {
      const d = Math.hypot(x, z);
      return (d > 13.6 && d < 15.6) || (Math.abs(Math.abs(x) - 3.6) < 0.8 && z > -60 && z < 40);
    }, { flat: true, lift: 0.20, minS: 0.9, maxS: 1.3 });

    scatterBatch(this.fxAtlas.decalPebbles, 64, 2.2, 2.2, (x, z) => {
      const d = Math.hypot(x, z);
      const shoreR = getIslandShoreRadius(Math.atan2(z, x));
      return d > shoreR - 20 && d < shoreR - 4;
    }, { flat: true, lift: 0.18 });
  }

  _buildLivingCrittersAndAtmosphere() {
    const rng = new RNG(1810);

    // 14 Animated 2-Frame Soaring Coastal Seagulls
    if (this.fxAtlas?.seagull) {
      const sg = this.fxAtlas.seagull;
      const geo = new THREE.PlaneGeometry(1.75, 0.9);
      for (let i = 0; i < 14; i++) {
        const uFrame = uniform(0);
        const fUv = vec2(uv().x.add(uFrame).div(float(sg.frames)), uv().y);
        const samp = texture(sg.texture, fUv);
        const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
        mat.colorNode = vec4(samp.rgb.mul(1.15), samp.a);
        const m = new THREE.Mesh(geo, mat);
        const cx = rng.range(-55, 55);
        const cz = rng.range(-45, 78);
        const orbitR = rng.range(14, 34);
        const alt = rng.range(10.5, 18.5);
        m.position.set(cx, alt, cz);
        this.group.add(m);
        this._seagulls.push({
          mesh: m,
          uFrame,
          cx,
          cz,
          orbitR,
          alt,
          speed: rng.range(0.18, 0.36) * (i % 2 === 0 ? 1 : -1),
          phase: rng.range(0, Math.PI * 2),
          flapRate: rng.range(3.2, 4.8),
        });
      }
    }

    // 72 Drifting Sakura Petals & Golden Fireflies
    const petalTex = this.fxAtlas?.petal || null;
    const sparkTex = this.fxAtlas?.sparkle || null;
    const petalMat = new THREE.MeshBasicNodeMaterial({
      map: petalTex,
      color: 0xffd2e2,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const fireflyMat = new THREE.MeshBasicNodeMaterial({
      map: sparkTex,
      color: 0xffe488,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    const pGeo = new THREE.PlaneGeometry(0.42, 0.36);
    const fGeo = new THREE.PlaneGeometry(0.55, 0.55);
    this._motes = [];
    for (let i = 0; i < 72; i++) {
      const isPetal = i % 2 === 0;
      const m = new THREE.Mesh(isPetal ? pGeo : fGeo, isPetal ? petalMat : fireflyMat);
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.float()) * 90;
      const x = Math.cos(a) * r;
      const z = isPetal ? rng.range(-86, 20) : Math.sin(a) * r;
      m.position.set(x, rng.range(0.8, 7.2), z);
      this.group.add(m);
      this._motes.push({
        mesh: m,
        baseX: x,
        baseZ: z,
        y: m.position.y,
        speed: rng.range(0.35, 1.05),
        phase: rng.range(0, Math.PI * 2),
        isPetal,
      });
    }
  }

  _buildGodRays() {
    const raySpots = [
      { x: -7, z: -12, h: 24, w: 6.5 },
      { x: 10, z: -4, h: 22, w: 5.8 },
      { x: 0, z: -56, h: 26, w: 7.4 },
      { x: 56, z: -8, h: 24, w: 6.8 },
      { x: -56, z: -6, h: 22, w: 6.0 },
      { x: 4, z: 54, h: 22, w: 6.0 },
    ];
    for (let i = 0; i < raySpots.length; i++) {
      const r = raySpots[i];
      const mat = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const u = uv().x;
      const v = uv().y;
      const edgeFade = smoothstep(float(0.0), float(0.45), u).mul(smoothstep(float(1.0), float(0.55), u));
      const vertFade = smoothstep(float(0.0), float(0.24), v).mul(smoothstep(float(1.0), float(0.35), v));
      const shimmer = sin(this.uTime.mul(0.85).add(float(i * 1.9))).mul(0.16).add(0.84);
      const dayFactor = float(1.0).sub(this.uStorm.mul(0.75));
      const alpha = edgeFade.mul(vertFade).mul(shimmer).mul(0.11).mul(dayFactor);
      mat.colorNode = vec4(vec3(1.18, 0.90, 0.56), alpha);

      const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.h), mat);
      m.position.set(r.x, r.h * 0.42, r.z);
      m.rotation.z = -0.34;
      m.renderOrder = 6;
      this.group.add(m);
      this._godRays.push(m);
    }
  }

  _buildBossArenaWall() {
    const geo = new THREE.CylinderGeometry(1, 1, 7.2, 48, 1, true);
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const uvN = uv();
    const bands = sin(uvN.x.mul(36.0).add(this.uTime.mul(3.4)))
      .mul(cos(uvN.y.mul(8.0).sub(this.uTime.mul(2.4))))
      .mul(0.5).add(0.5);
    const hFade = smoothstep(float(1.0), float(0.12), uvN.y).mul(smoothstep(float(0.0), float(0.14), uvN.y));
    const col = mix(vec3(0.46, 0.14, 0.92), vec3(0.95, 0.34, 0.88), bands);
    mat.colorNode = vec4(col.mul(1.35), hFade.mul(bands.mul(0.42).add(0.26)));

    this.bossWall = new THREE.Mesh(geo, mat);
    this.bossWall.visible = false;
    this.bossWall.renderOrder = 10;
    this.group.add(this.bossWall);

    this.bossFlameRing = new THREE.Group();
    this.bossFlameRing.visible = false;
    if (this.fxAtlas) {
      const strip = this.fxAtlas.flameAbyss;
      const fGeo = new THREE.PlaneGeometry(2.6, 4.0);
      fGeo.translate(0, 1.9, 0);
      for (let i = 0; i < 16; i++) {
        const uFrame = uniform(0);
        const fUv = vec2(uv().x.add(uFrame).div(float(strip.frames)), uv().y);
        const samp = texture(strip.texture, fUv);
        const fMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
        fMat.colorNode = vec4(samp.rgb.mul(1.42), samp.a);
        const fm = new THREE.Mesh(fGeo, fMat);
        const a = (i / 16) * Math.PI * 2;
        fm.position.set(Math.cos(a), 0.05, Math.sin(a));
        fm.renderOrder = 11;
        this.bossFlameRing.add(fm);
        this._abyssFlames.push({ mesh: fm, uFrame, frames: strip.frames, phase: i * 0.65, ang: a });
      }
    }
    this.group.add(this.bossFlameRing);
  }

  setBossArena(arena) {
    if (!arena) {
      this.bossWall.visible = false;
      this.bossFlameRing.visible = false;
      return;
    }
    this.bossWall.visible = true;
    this.bossWall.position.set(arena.x, 3.6, arena.z);
    this.bossWall.scale.set(arena.r, 1, arena.r);

    this.bossFlameRing.visible = true;
    this.bossFlameRing.position.set(arena.x, 0, arena.z);
    for (const af of this._abyssFlames) {
      af.mesh.position.set(Math.cos(af.ang) * arena.r, 0.05, Math.sin(af.ang) * arena.r);
    }
  }

  _hitsExistingCollider(x, z, pad) {
    for (const c of this.colliders) {
      const d = Math.hypot(x - c.x, z - c.z);
      if (d < c.r + pad) return true;
    }
    return false;
  }

  resolvePosition(x, z, radius = 0.55) {
    let rx = x;
    let rz = z;

    const onWestPier = Math.abs(rx + 12) < 2.8 && rz >= 90 && rz <= 120.5;
    const onEastPier = Math.abs(rx - 12) < 2.8 && rz >= 90 && rz <= 120.5;
    if (!onWestPier && !onEastPier) {
      const ang = Math.atan2(rz, rx);
      const maxR = getIslandShoreRadius(ang) - radius - 2.2;
      const dist = Math.hypot(rx, rz);
      if (dist > maxR && dist > 0.0001) {
        rx = (rx / dist) * maxR;
        rz = (rz / dist) * maxR;
      }
    }

    const pdx = rx - this.pond.x;
    const pdz = rz - this.pond.z;
    const pdist = Math.hypot(pdx, pdz);
    const onBridge = Math.abs(pdz) < (this.pond.bridgeHalfW - radius * 0.6);
    if (!onBridge && pdist < this.pond.r + radius) {
      if (Math.abs(pdz) < this.pond.bridgeHalfW + 1.2 && Math.abs(pdx) < this.pond.r - 0.5) {
        rz = this.pond.z + (pdz >= 0 ? (this.pond.bridgeHalfW + 0.25) : -(this.pond.bridgeHalfW + 0.25));
      } else {
        const push = (this.pond.r + radius) / Math.max(pdist, 0.001);
        rx = this.pond.x + pdx * push;
        rz = this.pond.z + pdz * push;
      }
    }

    for (const c of this.colliders) {
      const dx = rx - c.x;
      const dz = rz - c.z;
      const minD = c.r + radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 0.00001) {
        const d = Math.sqrt(d2);
        rx = c.x + (dx / d) * minD;
        rz = c.z + (dz / d) * minD;
      }
    }
    return { x: rx, z: rz };
  }

  update(dt, elapsed, stormFactor = 0, combatFx = null) {
    this.uTime.value = elapsed;
    this.uStorm.value = clamp(stormFactor, 0, 1);

    for (const n of this.swayNodes) {
      if (n.kind === 'palm') {
        n.obj.rotation.z = Math.sin(elapsed * (1.35 + stormFactor * 2.2) + n.phase) * (0.045 + stormFactor * 0.06);
        n.obj.rotation.x = Math.cos(elapsed * (1.1 + stormFactor * 1.8) + n.phase) * (0.032 + stormFactor * 0.045);
      } else if (n.kind === 'ship') {
        n.obj.position.y = 0.05 + Math.sin(elapsed * 1.3 + n.phase) * (0.28 + stormFactor * 0.26);
        n.obj.rotation.z = Math.sin(elapsed * 0.95 + n.phase) * (0.04 + stormFactor * 0.045);
      } else if (n.kind === 'banner') {
        n.obj.rotation.y = Math.sin(elapsed * (3.2 + stormFactor * 3.5) + n.phase) * (0.26 + stormFactor * 0.2);
        n.obj.rotation.z = Math.cos(elapsed * 2.4 + n.phase) * 0.06;
      } else if (n.kind === 'chime') {
        n.obj.rotation.z = Math.sin(elapsed * (2.1 + stormFactor * 2.5) + n.phase) * (0.14 + stormFactor * 0.16);
      }
    }

    for (const cf of this._campfires) {
      cf.mesh.rotation.y = this._cameraYaw;
      cf.uFrame.value = Math.floor((elapsed * 11.5 + cf.phase) % cf.frames);
      if (combatFx) {
        cf.sparkT -= dt;
        if (cf.sparkT <= 0) {
          cf.sparkT = 0.24 + Math.random() * 0.28;
          combatFx.spawnParticle('star', cf.x + (Math.random() - 0.5) * 0.55, cf.y, cf.z + (Math.random() - 0.5) * 0.55, {
            color: 0xffb844,
            vx: (Math.random() - 0.5) * 0.85,
            vy: 2.1 + Math.random() * 1.6,
            vz: (Math.random() - 0.5) * 0.85,
            life: 0.72,
            size: 0.26,
          });
          if (Math.random() < 0.32) {
            combatFx.spawnParticle('smoke', cf.x, cf.y + 0.35, cf.z, {
              color: 0x9c8f86,
              vx: (Math.random() - 0.5) * 0.45,
              vy: 1.45,
              vz: (Math.random() - 0.5) * 0.45,
              life: 1.25,
              size: 0.46,
            });
          }
        }
      }
    }

    for (const sg of this._seagulls) {
      const a = elapsed * sg.speed + sg.phase;
      const nx = sg.cx + Math.cos(a) * sg.orbitR;
      const nz = sg.cz + Math.sin(a) * sg.orbitR;
      sg.mesh.position.set(nx, sg.alt + Math.sin(elapsed * 1.4 + sg.phase) * 0.85, nz);
      sg.mesh.rotation.y = this._cameraYaw;
      sg.uFrame.value = Math.floor((elapsed * sg.flapRate + sg.phase) % 2);
    }

    if (this.bossFlameRing.visible) {
      for (const af of this._abyssFlames) {
        af.mesh.rotation.y = this._cameraYaw;
        af.uFrame.value = Math.floor((elapsed * 12.0 + af.phase) % af.frames);
      }
    }

    for (const gr of this._godRays) {
      gr.rotation.y = this._cameraYaw;
    }

    for (const p of this._motes) {
      p.mesh.rotation.y = this._cameraYaw;
      if (p.isPetal) {
        p.y -= p.speed * 0.72 * dt;
        if (p.y < 0.2) p.y = 7.2;
        p.mesh.position.set(
          p.baseX + Math.sin(elapsed * 0.75 + p.phase) * 3.4,
          p.y,
          p.baseZ + Math.cos(elapsed * 0.6 + p.phase) * 2.8
        );
      } else {
        p.mesh.position.set(
          p.baseX + Math.sin(elapsed * 0.9 + p.phase) * 2.6,
          1.2 + Math.sin(elapsed * 1.4 + p.phase) * 1.15,
          p.baseZ + Math.cos(elapsed * 0.8 + p.phase) * 2.6
        );
      }
    }
  }
}
