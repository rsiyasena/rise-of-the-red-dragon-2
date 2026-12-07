import * as THREE from 'three/webgpu';
import { uniform, uv, texture, vec2, vec3, vec4, mix, float } from 'three/tsl';

const DIR_ROW = { south: 0, west: 1, east: 2, north: 3 };
const COLS = 5;
const ROWS = 4;

/**
 * Loads and caches all PixelLab-animated 5x4 HD-2D spritesheets (`public/sprites/<key>.png`).
 */
export class SpriteBank {
  constructor() {
    this._loader = new THREE.TextureLoader();
    this._textures = new Map();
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
    this.brightness = opts.brightness ?? (this.isHero ? 1.24 : 1.15);
    this.ambientLift = opts.ambientLift ?? (this.isHero ? 0.84 : 0.68);
    this.castShadow = opts.castShadow ?? true;
    this.direction = 'south';
    this._animT = Math.random() * 10;
    this._col = 0;

    this.uCell = uniform(new THREE.Vector4(0, 0, COLS, ROWS));
    this.uFlash = uniform(0.0);
    this.uFlashColor = uniform(new THREE.Color(0xffffff));
    this.uAura = uniform(0.0);
    this.uAuraColor = uniform(new THREE.Color(0xb255ff));

    const tex = bank.get(key);
    this._mat = this._buildMaterial(tex);

    this.mesh = new THREE.Mesh(_sharedQuadGeo, this._mat);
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

  _buildMaterial(tex) {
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

      const uCoord = baseUv.x.add(cellCol).div(cellCols);
      const vCoord = baseUv.y.add(cellRows.sub(1.0).sub(cellRow)).div(cellRows);
      const sample = texture(tex, vec2(uCoord, vCoord));

      mat.opacityNode = sample.a;
      // Vivid character color lift so hero & enemies pop sharply off sunlit sand AND dark twilight cobbles!
      const lifted = sample.rgb.mul(this.brightness);
      const tinted = mix(lifted, this.uFlashColor, this.uFlash);
      mat.colorNode = tinted;
      // Strong wrap-lit self-illumination + restrained rim aura (0.22 max so pixel armor/scales stay crisp!)
      const flashEm = this.uFlashColor.mul(this.uFlash.mul(1.15));
      const auraEm = this.uAuraColor.mul(this.uAura.mul(0.22));
      const spriteLift = lifted.mul(this.ambientLift);
      mat.emissiveNode = spriteLift.add(flashEm).add(auraEm);
    }
    return mat;
  }

  setSheet(key) {
    if (this.key === key) return;
    const tex = this.bank.get(key);
    if (!tex) return;
    this.key = key;
    const oldMat = this._mat;
    this._mat = this._buildMaterial(tex);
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

  updateVisual(dt, { moving = false, speed = 1, flash = 0, flashHex = 0xffffff, aura = 0, auraHex = 0xb255ff, hopOffset = 0, cameraYaw = 0 } = {}) {
    if (moving) {
      this._animT += dt * 8.5 * speed;
      this._col = 1 + (Math.floor(this._animT) % 4);
    } else {
      this._animT += dt * 2.2;
      this._col = 0;
    }

    const row = DIR_ROW[this.direction] ?? 0;
    this.uCell.value.set(this._col, row, COLS, ROWS);
    this.uFlash.value = flash;
    this.uFlashColor.value.setHex(flashHex);
    this.uAura.value = aura;
    this.uAuraColor.value.setHex(auraHex);

    // Cylindrical billboard facing camera yaw + visceral squash-and-stretch hit recoil!
    this.mesh.rotation.y = cameraYaw;
    const squashX = 1 + flash * 0.20;
    const squashY = 1 - flash * 0.14;
    this.mesh.scale.set(this.height * squashX, this.height * squashY, 1);
    const breathe = moving ? Math.abs(Math.sin(this._animT * Math.PI * 0.5)) * 0.06 : Math.sin(this._animT) * 0.025;
    this.mesh.position.y = hopOffset + breathe;
  }

  dispose() {
    this._mat.dispose();
    this.blob.material.dispose();
  }
}
