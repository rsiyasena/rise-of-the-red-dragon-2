import * as THREE from 'three/webgpu';
import { uniform, positionLocal, normalize, smoothstep, mix, vec3, vec4, dot, pow, max, float } from 'three/tsl';
import { clamp, lerp } from '../utils/math.js';

const MOODS = [
  // 0: Golden Hour South China Sea Sunset (0:00 - 3:30)
  {
    name: 'Golden Sunset',
    top: 0x24346c, horizon: 0xf49d64, bottom: 0x69425a,
    sun: 0xffb86c, sunI: 3.6, sunDir: [0.68, 0.42, -0.60],
    hemiSky: 0x7c86d6, hemiGround: 0x8a583e, hemiI: 1.35,
    fog: 0xd98a62, fogDensity: 0.0044,
    exposure: 1.08, lanternMul: 0.9,
    rim: 0xffcf7a, rimI: 0.85,
  },
  // 1: Crimson Dusk — lanterns blaze! (3:30 - 6:30)
  {
    name: 'Crimson Dusk',
    top: 0x161a4a, horizon: 0xc85458, bottom: 0x2c1b3d,
    sun: 0xff7048, sunI: 2.2, sunDir: [0.78, 0.25, -0.57],
    hemiSky: 0x5c5ab2, hemiGround: 0x4b2838, hemiI: 1.25,
    fog: 0x623656, fogDensity: 0.0056,
    exposure: 1.15, lanternMul: 1.55,
    rim: 0xff9254, rimI: 0.98,
  },
  // 2: Moonlit Midnight Reef (6:30 - Boss)
  {
    name: 'Moonlit Reef',
    top: 0x070c22, horizon: 0x1d3464, bottom: 0x0b1530,
    sun: 0x8bb0ff, sunI: 1.65, sunDir: [-0.48, 0.62, -0.62],
    hemiSky: 0x3b62be, hemiGround: 0x18203a, hemiI: 1.28,
    fog: 0x182b52, fogDensity: 0.0064,
    exposure: 1.24, lanternMul: 2.1,
    rim: 0x90ccff, rimI: 0.92,
  },
  // 3: Black Fang Typhoon Storm (Boss Arena)
  {
    name: 'Typhoon Abyss',
    top: 0x090518, horizon: 0x341c4e, bottom: 0x140822,
    sun: 0xb68aff, sunI: 1.95, sunDir: [-0.32, 0.72, -0.62],
    hemiSky: 0x6244b8, hemiGround: 0x26122c, hemiI: 1.42,
    fog: 0x241338, fogDensity: 0.0074,
    exposure: 1.24, lanternMul: 2.45,
    rim: 0xd088ff, rimI: 1.12,
  },
  // 4: Ao-Qing Reef Leviathan — Bioluminescent Emerald Maelstrom
  {
    name: 'Emerald Maelstrom',
    top: 0x041a24, horizon: 0x12666e, bottom: 0x07262d,
    sun: 0x52ffe4, sunI: 2.1, sunDir: [0.42, 0.58, -0.68],
    hemiSky: 0x28c8b8, hemiGround: 0x10343a, hemiI: 1.45,
    fog: 0x0e444e, fogDensity: 0.0068,
    exposure: 1.22, lanternMul: 1.95,
    rim: 0x60ffe8, rimI: 1.06,
  },
  // 5: General Yin Ironclad — Blood-Moon Crimson Eclipse
  {
    name: 'Blood-Moon Eclipse',
    top: 0x18040a, horizon: 0x6e121e, bottom: 0x24070e,
    sun: 0xff4c58, sunI: 2.15, sunDir: [-0.55, 0.48, -0.66],
    hemiSky: 0xb82c3e, hemiGround: 0x321018, hemiI: 1.38,
    fog: 0x46101c, fogDensity: 0.0070,
    exposure: 1.22, lanternMul: 2.25,
    rim: 0xff5a66, rimI: 1.08,
  },
];

/**
 * Lumina-style LightingSystem + TSL Sky Dome + Pooled Lantern & Combat VFX Lights.
 */
export class LightingSystem {
  constructor(engine) {
    this.engine = engine;
    this.scene = engine.scene;

    // Key Directional Sun/Moon with texel-snapped 2048 shadow map
    this.sun = new THREE.DirectionalLight(0xffb86c, 3.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.radius = 2.5;
    const ext = 26;
    this.sun.shadow.camera.left = -ext;
    this.sun.shadow.camera.right = ext;
    this.sun.shadow.camera.top = ext;
    this.sun.shadow.camera.bottom = -ext;
    this.sun.shadow.camera.near = 2;
    this.sun.shadow.camera.far = 110;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0x7c86d6, 0x8a583e, 1.35);
    this.scene.add(this.hemi);

    this.fog = new THREE.FogExp2(0xd98a62, 0.0068);
    this.scene.fog = this.fog;

    // TSL Sky Dome
    this._uSkyTop = uniform(new THREE.Color(0x24346c));
    this._uSkyHorizon = uniform(new THREE.Color(0xf49d64));
    this._uSkyBottom = uniform(new THREE.Color(0x69425a));
    this._uSunDir = uniform(new THREE.Vector3(0.68, 0.42, -0.60).normalize());
    this._uSunCol = uniform(new THREE.Color(0xffd090));

    const skyMat = new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const dir = normalize(positionLocal);
    const upAmt = smoothstep(0.0, 0.65, dir.y);
    const downAmt = smoothstep(0.0, -0.3, dir.y);
    let skyCol = mix(this._uSkyHorizon, this._uSkyTop, upAmt);
    skyCol = mix(skyCol, this._uSkyBottom, downAmt);
    const sunDot = max(dot(dir, this._uSunDir), float(0.0));
    const sunHalo = pow(sunDot, float(18.0)).mul(0.55).add(pow(sunDot, float(220.0)).mul(1.8));
    skyCol = skyCol.add(this._uSunCol.mul(sunHalo));
    skyMat.colorNode = vec4(skyCol, float(1.0));

    this.sky = new THREE.Mesh(new THREE.SphereGeometry(360, 24, 16), skyMat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // Pooled static lamp light descriptors (up to 8 nearest active PointLights)
    this._lampSources = [];
    this._lampLights = [];
    for (let i = 0; i < 8; i++) {
      const l = new THREE.PointLight(0xff9b48, 0, 14, 1.8);
      l.castShadow = false;
      this.scene.add(l);
      this._lampLights.push(l);
    }

    // 4 dynamic combat VFX lights (fire bursts, lightning, boss powers)
    this._vfxLights = [];
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffaa44, 0, 16, 1.6);
      this.scene.add(l);
      this._vfxLights.push({ light: l, life: 0, maxLife: 0.25, peak: 0 });
    }

    this._moodT = 0; // 0..3 continuous voyage mood index
    this._targetMood = 0;
    this._bossMoodIdx = null; // 1, 3, 4, or 5 when a boss fight overrides atmosphere!
    this._activeBossMood = 3;
    this._bossBlend = 0;
    this._lanternMul = 1.0;
    this._sunDirVec = new THREE.Vector3(0.68, 0.42, -0.60).normalize();
    this.rimColor = new THREE.Color(0xffcf7a);
    this.rimStrength = 0.85;
    this._tmpC1 = new THREE.Color();
    this._tmpC2 = new THREE.Color();
    this._tmpC3 = new THREE.Color();
    this._follow = new THREE.Vector3();
  }

  get sunDirection() { return this._sunDirVec; }

  setBossMood(idxOrNull) {
    this._bossMoodIdx = idxOrNull;
    if (idxOrNull !== null && idxOrNull !== undefined) {
      this._activeBossMood = idxOrNull;
    }
  }

  addLampSource(x, y, z, color = 0xff9444, intensity = 14, distance = 14) {
    this._lampSources.push({ x, y, z, color, intensity, distance, seed: x * 3.1 + z * 5.7 });
  }

  flashVfxLight(x, y, z, color = 0xffaa44, intensity = 22, duration = 0.26, distance = 15) {
    let slot = this._vfxLights[0];
    for (const v of this._vfxLights) {
      if (v.life <= slot.life) slot = v;
    }
    slot.light.position.set(x, y, z);
    slot.light.color.setHex(color);
    slot.light.distance = distance;
    slot.life = duration;
    slot.maxLife = duration;
    slot.peak = intensity;
  }

  setMoodTarget(m) {
    this._targetMood = clamp(m, 0, 3);
  }

  setFollowPosition(x, y, z) {
    this._follow.set(x, y, z);
  }

  _mixHex(a, b, t, out) {
    this._tmpC1.setHex(a);
    this._tmpC2.setHex(b);
    return out.copy(this._tmpC1).lerp(this._tmpC2, t);
  }

  update(dt, elapsed) {
    this._moodT += (this._targetMood - this._moodT) * Math.min(1, dt * 0.85);
    const bossGoal = this._bossMoodIdx !== null ? 1.0 : 0.0;
    this._bossBlend += (bossGoal - this._bossBlend) * Math.min(1, dt * 1.45);
    const bW = this._bossBlend;
    const BM = MOODS[this._activeBossMood] || MOODS[3];

    const idx0 = Math.floor(clamp(this._moodT, 0, 2.999));
    const idx1 = Math.min(3, idx0 + 1);
    const f = this._moodT - idx0;
    const A = MOODS[idx0];
    const B = MOODS[idx1];

    const blendColor = (k, out) => {
      this._mixHex(A[k], B[k], f, out);
      if (bW > 0.002) {
        this._tmpC3.setHex(BM[k]);
        out.lerp(this._tmpC3, bW);
      }
    };
    const blendNum = (k) => lerp(lerp(A[k], B[k], f), BM[k], bW);

    blendColor('top', this._uSkyTop.value);
    blendColor('horizon', this._uSkyHorizon.value);
    blendColor('bottom', this._uSkyBottom.value);
    blendColor('sun', this.sun.color);
    this._uSunCol.value.copy(this.sun.color);
    blendColor('hemiSky', this.hemi.color);
    blendColor('hemiGround', this.hemi.groundColor);
    blendColor('fog', this.fog.color);
    blendColor('rim', this.rimColor);

    this.sun.intensity = blendNum('sunI');
    this.hemi.intensity = blendNum('hemiI');
    this.fog.density = blendNum('fogDensity');
    this.engine.renderer.toneMappingExposure = blendNum('exposure');
    this._lanternMul = blendNum('lanternMul');
    this.rimStrength = blendNum('rimI');

    this._sunDirVec.set(
      lerp(lerp(A.sunDir[0], B.sunDir[0], f), BM.sunDir[0], bW),
      lerp(lerp(A.sunDir[1], B.sunDir[1], f), BM.sunDir[1], bW),
      lerp(lerp(A.sunDir[2], B.sunDir[2], f), BM.sunDir[2], bW)
    ).normalize();
    this._uSunDir.value.copy(this._sunDirVec);

    // Keep sky centered on camera & shadow frustum texel-snapped around player
    this.sky.position.copy(this._follow);
    const snap = 0.5;
    const sx = Math.round(this._follow.x / snap) * snap;
    const sz = Math.round(this._follow.z / snap) * snap;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(
      sx + this._sunDirVec.x * 46,
      this._sunDirVec.y * 46,
      sz + this._sunDirVec.z * 46
    );
    this.sun.target.updateMatrixWorld();

    // Assign 8 nearest lantern sources to the pooled PointLights with smooth warm flicker
    if (this._lampSources.length > 0) {
      const fx = this._follow.x;
      const fz = this._follow.z;
      const sorted = this._lampSources
        .map((s) => ({ s, d2: (s.x - fx) ** 2 + (s.z - fz) ** 2 }))
        .sort((a, b) => a.d2 - b.d2);
      for (let i = 0; i < this._lampLights.length; i++) {
        const l = this._lampLights[i];
        const item = sorted[i];
        if (!item || item.d2 > 42 * 42) {
          l.intensity = 0;
        } else {
          const s = item.s;
          const flick = 0.88 + 0.12 * Math.sin(elapsed * 5.2 + s.seed) * Math.cos(elapsed * 2.7 + s.seed * 0.4);
          l.position.set(s.x, s.y, s.z);
          l.color.setHex(s.color);
          l.distance = s.distance;
          l.intensity = s.intensity * this._lanternMul * flick;
        }
      }
    }

    // Decay dynamic combat VFX lights
    for (const v of this._vfxLights) {
      if (v.life > 0) {
        v.life = Math.max(0, v.life - dt);
        const k = v.life / v.maxLife;
        v.light.intensity = v.peak * k * k;
      } else {
        v.light.intensity = 0;
      }
    }
  }
}
