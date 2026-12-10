import * as THREE from 'three/webgpu';
import {
  uniform, uv, texture, normalMap,
  vec2, vec3, mix, float, clamp, max, dot, smoothstep, oneMinus,
} from 'three/tsl';

const DIR_ROW = { south: 0, west: 1, east: 2, north: 3 };
const COLS = 5;
const ROWS = 4;

// Shared per-frame global HD-2D rim lighting uniforms (updated once per frame from LightingSystem)
const _uRimColor = uniform(new THREE.Color(0xffcf7a));
const _uRimDir2D = uniform(new THREE.Vector2(0.68, 0.73));
const _uRimStrength = uniform(0.95);

/**
 * Projects the live world sun/moon direction onto the billboard camera plane
 * so every pixel-art sprite catches crisp 1px backlit rim-lighting matching the active mood!
 */
export function updateSpriteRimLighting(sunDir, rimColor, rimStrength, cameraYaw = 0) {
  if (rimColor) _uRimColor.value.copy(rimColor);
  if (rimStrength !== undefined) _uRimStrength.value = rimStrength;
  if (sunDir) {
    // Camera right vector on XZ plane for a Y-rotated billboard facing cameraYaw
    const rx = Math.cos(cameraYaw);
    const rz = -Math.sin(cameraYaw);
    const dx = sunDir.x * rx + sunDir.z * rz;
    const dy = Math.max(0.28, sunDir.y + 0.34);
    const len = Math.hypot(dx, dy) || 1;
    _uRimDir2D.value.set(dx / len, dy / len);
  }
}

/**
 * Loads and caches all 5x4 HD-2D spritesheets (`public/sprites/<key>.png`)
 * AND auto-generates cached per-cell tangent-space pixel-art normal maps at load time!
 */
export class SpriteBank {
  constructor() {
    this._loader = new THREE.TextureLoader();
    this._textures = new Map();
    this._normals = new Map();
    this._texels = new Map();
    this._blobTex = this._makeBlobShadowTexture();
  }

  _makeBlobShadowTexture() {
    const S = 64;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2 - 2);
    gr.addColorStop(0, 'rgba(10, 8, 16, 0.56)');
    gr.addColorStop(0.65, 'rgba(10, 8, 16, 0.28)');
    gr.addColorStop(1, 'rgba(10, 8, 16, 0.0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  }

  get blobTexture() { return this._blobTex; }

  async preload(keys) {
    await Promise.all(keys.map((k) => this.load(k)));
  }

  /**
   * Builds a crisp per-cell tangent-space pixel-art normal map from alpha silhouette bevel
   * + local luminance micro-relief so sprites dynamically catch sunlight, lanterns & VFX lights.
   */
  _buildSpriteNormalMap(img) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = w;
    srcCanvas.height = h;
    const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(img, 0, 0, w, h);
    const src = sctx.getImageData(0, 0, w, h).data;

    const dstCanvas = document.createElement('canvas');
    dstCanvas.width = w;
    dstCanvas.height = h;
    const dctx = dstCanvas.getContext('2d');
    const dstImg = dctx.createImageData(w, h);
    const dst = dstImg.data;

    const cw = Math.max(1, Math.floor(w / COLS));
    const ch = Math.max(1, Math.floor(h / ROWS));

    // Precompute luminance & binary opacity once for fast load-time baking
    const nPx = w * h;
    const lum = new Float32Array(nPx);
    const alp = new Float32Array(nPx);
    for (let i = 0; i < nPx; i++) {
      const p = i * 4;
      const a = src[p + 3] / 255;
      alp[i] = a;
      lum[i] = (0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2]) / 255;
    }

    for (let row = 0; row < ROWS; row++) {
      const y0 = row * ch;
      const y1 = Math.min(h, y0 + ch);
      for (let col = 0; col < COLS; col++) {
        const x0 = col * cw;
        const x1 = Math.min(w, x0 + cw);

        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const idx = y * w + x;
            const outP = idx * 4;
            if (alp[idx] < 0.35) {
              dst[outP] = 128;
              dst[outP + 1] = 128;
              dst[outP + 2] = 255;
              dst[outP + 3] = 255;
              continue;
            }

            // 1) Silhouette bevel gradient (5x5 clamped to cell -> smooth 3D body curvature!)
            let gxA = 0;
            let gyA = 0;
            for (let ky = -2; ky <= 2; ky++) {
              const sy = y + ky;
              const inY = sy >= y0 && sy < y1;
              for (let kx = -2; kx <= 2; kx++) {
                if (kx === 0 && ky === 0) continue;
                const sx = x + kx;
                const a = (inY && sx >= x0 && sx < x1) ? alp[sy * w + sx] : 0;
                const invD2 = 1 / (kx * kx + ky * ky);
                gxA += kx * invD2 * a;
                gyA += ky * invD2 * a;
              }
            }

            // 2) Luminance micro-relief Sobel (3x3 masked to opaque neighbors -> armor/scale/fold relief!)
            const cL = lum[idx];
            const sampleL = (sx, sy) => {
              if (sx < x0 || sx >= x1 || sy < y0 || sy >= y1) return cL;
              const si = sy * w + sx;
              return alp[si] > 0.45 ? lum[si] : cL;
            };
            const lTL = sampleL(x - 1, y - 1);
            const lTC = sampleL(x, y - 1);
            const lTR = sampleL(x + 1, y - 1);
            const lML = sampleL(x - 1, y);
            const lMR = sampleL(x + 1, y);
            const lBL = sampleL(x - 1, y + 1);
            const lBC = sampleL(x, y + 1);
            const lBR = sampleL(x + 1, y + 1);
            const gxL = (lTR + 2 * lMR + lBR) - (lTL + 2 * lML + lBL);
            const gyL = (lBL + 2 * lBC + lBR) - (lTL + 2 * lTC + lTR);

            // Tangent-space normal: +X right, +Y up (flip top-down image Y), +Z toward camera
            let nx = -gxA * 0.24 - gxL * 0.42;
            let ny = gyA * 0.24 + gyL * 0.42;
            let nz = 0.86;
            const len = Math.hypot(nx, ny, nz) || 1;
            nx /= len;
            ny /= len;
            nz /= len;

            dst[outP] = Math.round((nx * 0.5 + 0.5) * 255);
            dst[outP + 1] = Math.round((ny * 0.5 + 0.5) * 255);
            dst[outP + 2] = Math.round((nz * 0.5 + 0.5) * 255);
            dst[outP + 3] = 255;
          }
        }
      }
    }

    dctx.putImageData(dstImg, 0, 0);
    const nTex = new THREE.CanvasTexture(dstCanvas);
    nTex.magFilter = THREE.NearestFilter;
    nTex.minFilter = THREE.NearestFilter;
    nTex.generateMipmaps = false;
    nTex.colorSpace = THREE.NoColorSpace;
    nTex.wrapS = THREE.ClampToEdgeWrapping;
    nTex.wrapT = THREE.ClampToEdgeWrapping;
    nTex.needsUpdate = true;
    return nTex;
  }

  load(key) {
    if (this._textures.has(key)) return Promise.resolve(this._textures.get(key));
    return new Promise((resolve) => {
      const url = `./sprites/${key}.png`;
      this._loader.load(
        url,
        (tex) => {
          tex.magFilter = THREE.NearestFilter;
          tex.minFilter = THREE.NearestFilter;
          tex.generateMipmaps = false;
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.needsUpdate = true;
          this._textures.set(key, tex);
          if (tex.image) {
            const iw = tex.image.naturalWidth || tex.image.width || 480;
            const ih = tex.image.naturalHeight || tex.image.height || 384;
            this._texels.set(key, new THREE.Vector2(1 / iw, 1 / ih));
            this._normals.set(key, this._buildSpriteNormalMap(tex.image));
          }
          resolve(tex);
        },
        undefined,
        (err) => {
          console.warn(`[SpriteBank] failed to load ${url}:`, err);
          resolve(null);
        }
      );
    });
  }

  get(key) {
    return this._textures.get(key) || null;
  }

  getNormal(key) {
    return this._normals.get(key) || null;
  }

  getTexel(key) {
    return this._texels.get(key) || new THREE.Vector2(1 / 480, 1 / 384);
  }
}

const _sharedQuadGeo = new THREE.PlaneGeometry(1, 1);
_sharedQuadGeo.translate(0, 0.5, 0); // pivot at feet!

const _sharedBlobGeo = new THREE.PlaneGeometry(1, 1);
_sharedBlobGeo.rotateX(-Math.PI / 2);

const _sharedSlimRingGeo = new THREE.RingGeometry(0.88, 1.0, 32);
_sharedSlimRingGeo.rotateX(-Math.PI / 2);

/**
 * Lit, shadow-casting HD-2D Pixel-Art Billboard Sprite built with TSL NodeMaterial
 * so it renders crisply in both WebGPU (WGSL) and WebGL2 (GLSL).
 */
export class SpriteActor extends THREE.Group {
  constructor(bank, key, opts = {}) {
    super();
    this.bank = bank;
    this.key = key;
    this.height = opts.height ?? 2.35;
    this.isHero = !!opts.isHero;
    this.isBoss = !!opts.isBoss;
    this.actionSheet = !!opts.actionSheet;
    this.brightness = opts.brightness ?? (this.isHero ? 1.20 : (this.isBoss ? 1.15 : 1.13));
    this.ambientLift = opts.ambientLift ?? (this.isHero ? 0.68 : (this.isBoss ? 0.56 : 0.56));
    this.rimGain = opts.rimGain ?? (this.isHero ? 0.88 : (this.isBoss ? 0.84 : 0.62));
    this.castShadow = opts.castShadow ?? true;
    this.direction = 'south';
    this._facingRight = false;
    this._animT = Math.random() * 10;
    this._col = 0;

    this.uCell = uniform(new THREE.Vector4(0, 0, COLS, ROWS));
    this.uTexel = uniform(new THREE.Vector2(1 / 480, 1 / 384));
    this.uTuning = uniform(new THREE.Vector3(this.brightness, this.ambientLift, this.rimGain));
    this.uFlash = uniform(0.0);
    this.uFlashColor = uniform(new THREE.Color(0xffffff));
    this.uAura = uniform(0.0);
    this.uAuraColor = uniform(new THREE.Color(0xb255ff));

    const tex = bank.get(key);
    const normTex = bank.getNormal(key);
    const texel = bank.getTexel(key);
    this.uTexel.value.copy(texel);
    this._mat = this._buildMaterial(tex, normTex);

    this.mesh = new THREE.Mesh(_sharedQuadGeo, this._mat);
    this.mesh.rotation.order = 'YXZ';
    this.mesh.scale.set(this.height, this.height, 1);
    // Avoid full-quad shadow boxes on alpha-sliced NodeMaterial billboards; use dual soft ground shadow instead
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.add(this.mesh);

    // Contact blob shadow on the ground (crisp dark center + soft outer falloff)
    const blobMat = new THREE.MeshBasicNodeMaterial({
      map: bank.blobTexture,
      transparent: true,
      depthWrite: false,
      opacity: opts.blobOpacity ?? 0.90,
    });
    this.blob = new THREE.Mesh(_sharedBlobGeo, blobMat);
    const bw = this.height * (opts.blobScale ?? 0.62);
    this.blob.scale.set(bw, 1, bw * 0.78);
    this.blob.position.y = 0.04;
    this.add(this.blob);

    // Sleek Pixel-Art Arcane Rune Ground Ring (or slim translucent ring for Hero) — zero chunky solid torus!
    this.footRing = null;
    if (opts.bossRingHex) {
      const useRuneTex = !!opts.ringTex;
      const ringMat = new THREE.MeshBasicNodeMaterial({
        map: useRuneTex ? opts.ringTex : null,
        color: opts.bossRingHex,
        transparent: true,
        opacity: opts.ringOpacity ?? (useRuneTex ? 0.56 : 0.42),
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      this.footRing = new THREE.Mesh(useRuneTex ? _sharedBlobGeo : _sharedSlimRingGeo, ringMat);
      const rw = this.height * (useRuneTex ? 0.96 : 0.48);
      this.footRing.scale.set(rw, 1, rw);
      this.footRing.position.y = 0.06;
      this.add(this.footRing);
    }
  }

  _buildMaterial(tex, normTex) {
    const mat = new THREE.MeshLambertNodeMaterial({
      alphaTest: 0.48,
      side: THREE.DoubleSide,
    });

    if (tex) {
      // Canvas/WebGPU flipY=true: row 0 (south) is at top of PNG -> UV v in [1 - 1/ROWS, 1]
      const baseUv = uv();
      const cellCol = this.uCell.x;
      const cellRow = this.uCell.y;
      const cellCols = this.uCell.z;
      const cellRows = this.uCell.w;

      const uMin = cellCol.div(cellCols);
      const vMin = cellRows.sub(1.0).sub(cellRow).div(cellRows);
      const uMax = cellCol.add(1.0).div(cellCols);
      const vMax = cellRows.sub(cellRow).div(cellRows);

      const uCoord = baseUv.x.add(cellCol).div(cellCols);
      const vCoord = baseUv.y.add(cellRows.sub(1.0).sub(cellRow)).div(cellRows);
      const cellUv = vec2(uCoord, vCoord);
      const sample = texture(tex, cellUv);

      mat.opacityNode = sample.a;

      // Auto-generated pixel-art normal map so directional sun, lanterns & VFX blasts sculpt character forms!
      let normalRimWrap = float(0.0);
      if (normTex) {
        const nSample = texture(normTex, cellUv);
        mat.normalNode = normalMap(nSample, vec2(0.95, 0.95));
        const nVec2 = nSample.xy.mul(2.0).sub(1.0);
        normalRimWrap = max(dot(nVec2, _uRimDir2D), float(0.0)).mul(0.24);
      }

      // Crisp 1px Silhouette Directional Rim-Lighting in TSL (all sprites share ONE compiled shader pipeline!)
      const tx = this.uTexel.x;
      const ty = this.uTexel.y;
      const padMin = vec2(uMin.add(tx.mul(0.5)), vMin.add(ty.mul(0.5)));
      const padMax = vec2(uMax.sub(tx.mul(0.5)), vMax.sub(ty.mul(0.5)));

      const uvSun = clamp(cellUv.add(vec2(_uRimDir2D.x.mul(tx.mul(1.35)), _uRimDir2D.y.mul(ty.mul(1.35)))), padMin, padMax);
      const uvTop = clamp(cellUv.add(vec2(float(0.0), ty.mul(1.25))), padMin, padMax);
      const aSun = texture(tex, uvSun).a;
      const aTop = texture(tex, uvTop).a;
      const edgeSun = oneMinus(smoothstep(float(0.18), float(0.55), aSun));
      const edgeTop = oneMinus(smoothstep(float(0.18), float(0.55), aTop)).mul(0.45);
      const rimMask = clamp(max(edgeSun, edgeTop).add(normalRimWrap), float(0.0), float(1.15));

      // Vivid character color lift so hero & enemies pop sharply off sunlit sand AND dark twilight cobbles!
      const lifted = sample.rgb.mul(this.uTuning.x);
      const tinted = mix(lifted, this.uFlashColor, this.uFlash);
      mat.colorNode = tinted;

      // Balanced wrap-lit self-illumination + dynamic sun/mood 1px backlit rim + restrained boss aura!
      const flashEm = this.uFlashColor.mul(this.uFlash.mul(1.12));
      const auraEm = this.uAuraColor.mul(this.uAura.mul(0.20));
      const rimEm = _uRimColor.mul(rimMask.mul(_uRimStrength).mul(this.uTuning.z));
      const spriteLift = lifted.mul(this.uTuning.y);
      mat.emissiveNode = spriteLift.add(rimEm).add(flashEm).add(auraEm);
    }
    return mat;
  }

  setSheet(key) {
    if (this.key === key) return;
    const tex = this.bank.get(key);
    if (!tex) return;
    this.key = key;
    this.uTexel.value.copy(this.bank.getTexel(key));
    const oldMat = this._mat;
    this._mat = this._buildMaterial(tex, this.bank.getNormal(key));
    this.mesh.material = this._mat;
    oldMat.dispose();
  }

  setHeight(h) {
    this.height = h;
    this.mesh.scale.set(h, h, 1);
    const bw = h * 0.52;
    this.blob.scale.set(bw, 1, bw * 0.72);
  }

  setDirectionFromVector(dx, dz) {
    if (Math.abs(dx) < 0.001 && Math.abs(dz) < 0.001) return;
    if (Math.abs(dx) > Math.abs(dz) * 1.15) {
      this.direction = dx >= 0 ? 'east' : 'west';
    } else {
      this.direction = dz >= 0 ? 'south' : 'north';
    }
  }

  updateVisual(dt, {
    moving = false, speed = 1, flash = 0, flashHex = 0xffffff,
    aura = 0, auraHex = 0xb255ff, hopOffset = 0, cameraYaw = 0,
    actionState = null, facingX = 0,
  } = {}) {
    let row = DIR_ROW[this.direction] ?? 0;
    let extraScaleX = 1.0;
    let extraScaleY = 1.0;
    let tiltZ = 0.0;
    let shakeX = 0.0;
    let breathe = 0.0;

    if (this.actionSheet) {
      // Multi-pose Boss Action Sheet:
      // Row 0/1 = Facing Left (Primary / Crackle-Motion), Row 2/3 = Facing Right (Primary / Crackle-Motion)
      // Col 0 = Idle, Col 1 = Stride 1, Col 2 = Stride 2, Col 3 = Power Wind-Up, Col 4 = Explosive Attack
      if (Math.abs(facingX) > 0.14) this._facingRight = facingX > 0;
      const baseRow = this._facingRight ? 2 : 0;
      const dirSign = this._facingRight ? 1 : -1;
      const st = actionState || (moving ? 'move' : 'idle');

      if (st === 'windup') {
        this._animT += dt * 11.0;
        this._col = 3;
        row = baseRow + (Math.floor(this._animT) % 2);
        const pulse = Math.sin(this._animT * Math.PI);
        extraScaleX = 1.05 + pulse * 0.025;
        extraScaleY = 0.94 + pulse * 0.035;
        tiltZ = dirSign * 0.065;
        shakeX = -dirSign * 0.08 + Math.sin(this._animT * 5.2) * 0.055;
        breathe = Math.abs(pulse) * 0.05;
      } else if (st === 'attack') {
        this._animT += dt * 13.0;
        this._col = 4;
        row = baseRow + (Math.floor(this._animT) % 2);
        const pulse = Math.sin(this._animT * Math.PI);
        extraScaleX = 1.10 + pulse * 0.03;
        extraScaleY = 1.03 - pulse * 0.02;
        tiltZ = -dirSign * 0.085;
        shakeX = dirSign * 0.14;
        breathe = 0.10 + Math.abs(pulse) * 0.06;
      } else if (st === 'move') {
        this._animT += dt * 6.4 * speed;
        const step = Math.floor(this._animT) % 4;
        // 4-step genuine stride cycle alternating Nano Banana Stride 1 & Stride 2 poses + transition frames
        this._col = step < 2 ? 1 : 2;
        row = baseRow + (step % 2);
        const phase = this._animT * Math.PI * 0.5;
        breathe = Math.abs(Math.sin(phase)) * 0.13;
        tiltZ = Math.cos(phase) * 0.042;
        extraScaleX = 1.0 + Math.sin(phase) * 0.025;
        extraScaleY = 1.0 - Math.sin(phase) * 0.02;
      } else {
        this._animT += dt * 2.6;
        this._col = 0;
        row = baseRow + (Math.floor(this._animT) % 2);
        breathe = Math.sin(this._animT * Math.PI) * 0.04;
      }
    } else {
      if (moving) {
        this._animT += dt * 8.5 * speed;
        this._col = 1 + (Math.floor(this._animT) % 4);
      } else {
        this._animT += dt * 2.2;
        this._col = 0;
      }
      row = DIR_ROW[this.direction] ?? 0;
      breathe = moving ? Math.abs(Math.sin(this._animT * Math.PI * 0.5)) * 0.06 : Math.sin(this._animT) * 0.025;
    }

    this.uCell.value.set(this._col, row, COLS, ROWS);
    this.uFlash.value = flash;
    this.uFlashColor.value.setHex(flashHex);
    this.uAura.value = aura;
    this.uAuraColor.value.setHex(auraHex);

    // Cylindrical billboard facing camera yaw + screen-plane combat tilt + visceral squash-and-stretch!
    this.mesh.rotation.y = cameraYaw;
    this.mesh.rotation.z = tiltZ;
    const squashX = (1 + flash * 0.18) * extraScaleX;
    const squashY = (1 - flash * 0.12) * extraScaleY;
    this.mesh.scale.set(this.height * squashX, this.height * squashY, 1);
    this.mesh.position.x = shakeX * Math.cos(cameraYaw);
    this.mesh.position.z = -shakeX * Math.sin(cameraYaw);
    this.mesh.position.y = hopOffset + breathe;
  }

  dispose() {
    this._mat.dispose();
    this.blob.material.dispose();
  }
}
