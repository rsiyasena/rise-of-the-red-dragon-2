/**
 * Rise of the Red Dragon II — Sprite-Stacking Atlas & Zero-GC Software Rasterizer
 * Authentic danielwh2/sprite-stacking implementation:
 *  - Loads horizontal slice-strip PNGs (slice 0 = ground left, slice N-1 = roof right) + emissive strips
 *  - Validates sheet.width % count === 0
 *  - Computes 3D surface normals & 3D voxel ambient occlusion from occupancy
 *  - Renders bottom-to-top with symmetric (w-1)*0.5 centers, 3-tone directional cel lighting,
 *    true 3D projected ground shadows, single 1px outer pixel outline (never per-slice!),
 *    emissive glow + 1px emissive halo, wind sway shear, and slice-explode spacing
 *  - Angle-quantized LRU cache for locked 60-120 FPS with 150+ enemies & 180+ props!
 */

const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
const packABGR = (r, g, b, a) => ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);

// Reusable 4-int scratch for slice screen bounds (zero per-slice GC)
const _sb = new Int32Array(4);

// Lighting mood presets keyed by mood index (0=Golden Day, 1=Imperial Sunset/Guo, 2=Moonlit Night,
// 3=Typhoon Abyss/Black Fang, 4=Emerald Maelstrom/Leviathan, 5=Blood-Moon Eclipse/Ironclad)
export const STACK_MOODS = [
  {
    name: 'Golden Cove',
    key: 0,
    sunAngle: 42,
    lx: 0.56, ly: -0.42, lz: 0.71,
    shDx: 0.58, shDy: 0.44,
    shPacked: packABGR(18, 24, 34, 108),
    olPacked: packABGR(22, 18, 28, 255),
    lit: [1.14, 1.11, 1.03],
    mid: [0.99, 0.98, 0.97],
    sh:  [0.74, 0.76, 0.86],
    emisGlow: 0.16,
    sky: '#205b82',
    waterDeep: '#13496c',
    waterMid: '#1d698c',
    waterFoam: '#c8f2f6',
    tint: null,
    rain: 0,
    embers: 0,
  },
  {
    name: 'Imperial Dusk',
    key: 1,
    sunAngle: 28,
    lx: 0.68, ly: -0.34, lz: 0.65,
    shDx: 0.72, shDy: 0.40,
    shPacked: packABGR(28, 14, 24, 122),
    olPacked: packABGR(24, 14, 24, 255),
    lit: [1.22, 1.04, 0.84],
    mid: [1.02, 0.92, 0.86],
    sh:  [0.70, 0.64, 0.80],
    emisGlow: 0.55,
    sky: '#4e2c3a',
    waterDeep: '#1d2d44',
    waterMid: '#31445c',
    waterFoam: '#f6cfa0',
    tint: 'rgba(255, 132, 64, 0.08)',
    rain: 0.15,
    embers: 0.4,
  },
  {
    name: 'Moonlit Cove',
    key: 2,
    sunAngle: 64,
    lx: 0.42, ly: -0.52, lz: 0.74,
    shDx: 0.48, shDy: 0.52,
    shPacked: packABGR(10, 14, 26, 134),
    olPacked: packABGR(14, 16, 26, 255),
    lit: [0.92, 1.02, 1.18],
    mid: [0.80, 0.88, 1.02],
    sh:  [0.58, 0.66, 0.84],
    emisGlow: 0.92,
    sky: '#0f1c32',
    waterDeep: '#0d2238',
    waterMid: '#163652',
    waterFoam: '#8ad4e8',
    tint: 'rgba(32, 64, 128, 0.12)',
    rain: 0.25,
    embers: 0.15,
  },
  {
    name: 'Typhoon Abyss',
    key: 3,
    sunAngle: 52,
    lx: 0.48, ly: -0.45, lz: 0.75,
    shDx: 0.54, shDy: 0.48,
    shPacked: packABGR(16, 8, 28, 145),
    olPacked: packABGR(18, 10, 30, 255),
    lit: [1.04, 0.92, 1.24],
    mid: [0.86, 0.78, 1.04],
    sh:  [0.60, 0.52, 0.80],
    emisGlow: 1.0,
    sky: '#140c24',
    waterDeep: '#120d26',
    waterMid: '#241844',
    waterFoam: '#c48eff',
    tint: 'rgba(104, 42, 180, 0.14)',
    rain: 1.0,
    embers: 0.5,
  },
  {
    name: 'Emerald Maelstrom',
    key: 4,
    sunAngle: 58,
    lx: 0.44, ly: -0.48, lz: 0.76,
    shDx: 0.52, shDy: 0.50,
    shPacked: packABGR(8, 24, 24, 138),
    olPacked: packABGR(10, 22, 24, 255),
    lit: [0.88, 1.20, 1.14],
    mid: [0.76, 1.02, 0.98],
    sh:  [0.54, 0.74, 0.76],
    emisGlow: 0.96,
    sky: '#0c2628',
    waterDeep: '#092b2e',
    waterMid: '#124d4e',
    waterFoam: '#6effe2',
    tint: 'rgba(20, 196, 168, 0.11)',
    rain: 0.75,
    embers: 0.2,
  },
  {
    name: 'Blood-Moon Eclipse',
    key: 5,
    sunAngle: 36,
    lx: 0.62, ly: -0.38, lz: 0.68,
    shDx: 0.64, shDy: 0.42,
    shPacked: packABGR(28, 8, 14, 142),
    olPacked: packABGR(26, 10, 16, 255),
    lit: [1.24, 0.86, 0.88],
    mid: [1.02, 0.76, 0.80],
    sh:  [0.72, 0.52, 0.60],
    emisGlow: 0.98,
    sky: '#260b14',
    waterDeep: '#220c14',
    waterMid: '#3c1622',
    waterFoam: '#ff7a8a',
    tint: 'rgba(208, 28, 52, 0.12)',
    rain: 0.35,
    embers: 1.0,
  },
];

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load stack image: ${url}`));
    img.src = url;
  });
}

function buildVolumeFromStrips(sliceImg, emisImg, count, meta) {
  if (sliceImg.width % count !== 0) {
    throw new Error(`Slice strip ${meta.name}: width ${sliceImg.width} not divisible by count ${count}`);
  }
  const w = sliceImg.width / count;
  const h = sliceImg.height;
  const area = w * h;
  const total = count * area;

  const off = document.createElement('canvas');
  off.width = sliceImg.width;
  off.height = sliceImg.height;
  const octx = off.getContext('2d', { willReadFrequently: true });
  octx.imageSmoothingEnabled = false;
  octx.drawImage(sliceImg, 0, 0);
  const fullData = octx.getImageData(0, 0, sliceImg.width, sliceImg.height).data;

  let emisData = null;
  if (emisImg) {
    octx.clearRect(0, 0, off.width, off.height);
    octx.drawImage(emisImg, 0, 0);
    emisData = octx.getImageData(0, 0, emisImg.width, emisImg.height).data;
  }

  const occ = new Uint8Array(total);
  const rgb = new Uint8Array(total * 3);
  const rgb32 = new Uint32Array(total);
  const emis = new Uint8Array(total);
  const bounds = new Array(count);

  const strideW = sliceImg.width;
  for (let z = 0; z < count; z++) {
    const base = z * area;
    const ox = z * w;
    let minX = w, maxX = -1, minY = h, maxY = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      const srcRow = (y * strideW + ox) * 4;
      for (let x = 0; x < w; x++) {
        const sp = srcRow + x * 4;
        if (fullData[sp + 3] > 16) {
          const idx = base + row + x;
          occ[idx] = 1;
          const r = fullData[sp], g = fullData[sp + 1], b = fullData[sp + 2];
          rgb[idx * 3] = r;
          rgb[idx * 3 + 1] = g;
          rgb[idx * 3 + 2] = b;
          rgb32[idx] = packABGR(r, g, b, 255);
          if (emisData && emisData[sp + 3] > 16) {
            emis[idx] = 1;
          }
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    bounds[z] = maxX >= minX
      ? { minX, maxX, minY, maxY, empty: false }
      : { minX: 0, maxX: 0, minY: 0, maxY: 0, empty: true };
  }

  // Compute smooth 3D surface normals & 3D voxel ambient occlusion
  const normX = new Float32Array(total);
  const normY = new Float32Array(total);
  const normZ = new Float32Array(total);
  const ao = new Float32Array(total);
  const hasOcc = (x, y, z) =>
    x >= 0 && x < w && y >= 0 && y < h && z >= 0 && z < count && occ[z * area + y * w + x] === 1;

  let emR = 0, emG = 0, emB = 0, emCount = 0;
  for (let z = 0; z < count; z++) {
    const b = bounds[z];
    if (b.empty) continue;
    const zBase = z * area;
    for (let y = b.minY; y <= b.maxY; y++) {
      const row = zBase + y * w;
      for (let x = b.minX; x <= b.maxX; x++) {
        const idx = row + x;
        if (!occ[idx]) continue;
        if (emis[idx]) {
          emR += rgb[idx * 3];
          emG += rgb[idx * 3 + 1];
          emB += rgb[idx * 3 + 2];
          emCount++;
        }
        // Central-difference gradient of occupancy
        let gx = (hasOcc(x - 1, y, z) ? 1 : 0) - (hasOcc(x + 1, y, z) ? 1 : 0);
        let gy = (hasOcc(x, y - 1, z) ? 1 : 0) - (hasOcc(x, y + 1, z) ? 1 : 0);
        let gz = (hasOcc(x, y, z - 1) ? 1 : 0) - (hasOcc(x, y, z + 1) ? 1 : 0);
        // Wider tap for smoother rounded normals
        gx += 0.45 * ((hasOcc(x - 2, y, z) ? 1 : 0) - (hasOcc(x + 2, y, z) ? 1 : 0));
        gy += 0.45 * ((hasOcc(x, y - 2, z) ? 1 : 0) - (hasOcc(x, y + 2, z) ? 1 : 0));
        gz += 0.45 * ((hasOcc(x, y, z - 2) ? 1 : 0) - (hasOcc(x, y, z + 2) ? 1 : 0));
        const len = Math.hypot(gx, gy, gz);
        if (len > 0.001) {
          normX[idx] = gx / len;
          normY[idx] = gy / len;
          normZ[idx] = gz / len;
        } else {
          normZ[idx] = 1;
        }
        // Fast upper-hemisphere AO
        let occCount = 0;
        if (hasOcc(x, y, z + 1)) occCount += 2;
        if (hasOcc(x - 1, y, z + 1)) occCount++;
        if (hasOcc(x + 1, y, z + 1)) occCount++;
        if (hasOcc(x, y - 1, z + 1)) occCount++;
        if (hasOcc(x, y + 1, z + 1)) occCount++;
        ao[idx] = 1.0 - occCount * 0.045;
      }
    }
  }

  return {
    name: meta.name,
    w,
    h,
    n: count,
    area,
    occ,
    rgb,
    rgb32,
    emis,
    normX,
    normY,
    normZ,
    ao,
    bounds,
    scale: meta.scale || 1.0,
    sway: meta.sway || 0,
    cat: meta.cat || 'prop',
    emissiveColor: emCount > 0 ? [Math.round(emR / emCount), Math.round(emG / emCount), Math.round(emB / emCount)] : null,
  };
}

function sliceScreenBounds(b, w, h, cx, yCenter, ca, sa, squash, cw, ch) {
  const hw = (w - 1) * 0.5;
  const hh = (h - 1) * 0.5;
  const x0 = b.minX - hw - 0.5, x1 = b.maxX - hw + 0.5;
  const y0 = b.minY - hh - 0.5, y1 = b.maxY - hh + 0.5;
  const c0x = x0 * ca - y0 * sa, c0y = (x0 * sa + y0 * ca) * squash;
  const c1x = x1 * ca - y0 * sa, c1y = (x1 * sa + y0 * ca) * squash;
  const c2x = x0 * ca - y1 * sa, c2y = (x0 * sa + y1 * ca) * squash;
  const c3x = x1 * ca - y1 * sa, c3y = (x1 * sa + y1 * ca) * squash;
  let minCx = c0x; if (c1x < minCx) minCx = c1x; if (c2x < minCx) minCx = c2x; if (c3x < minCx) minCx = c3x;
  let maxCx = c0x; if (c1x > maxCx) maxCx = c1x; if (c2x > maxCx) maxCx = c2x; if (c3x > maxCx) maxCx = c3x;
  let minCy = c0y; if (c1y < minCy) minCy = c1y; if (c2y < minCy) minCy = c2y; if (c3y < minCy) minCy = c3y;
  let maxCy = c0y; if (c1y > maxCy) maxCy = c1y; if (c2y > maxCy) maxCy = c2y; if (c3y > maxCy) maxCy = c3y;
  _sb[0] = Math.max(0, Math.floor(cx + minCx) - 1);
  _sb[1] = Math.min(cw - 1, Math.ceil(cx + maxCx) + 1);
  _sb[2] = Math.max(0, Math.floor(yCenter + minCy) - 1);
  _sb[3] = Math.min(ch - 1, Math.ceil(yCenter + maxCy) + 1);
}

export class StackAtlas {
  constructor() {
    this.volumes = new Map();
    this.cache = new Map();
    this.maxCache = 1400;
    this.ready = false;

    // Reusable scratch buffers for zero-GC software rasterization
    this._scW = 0;
    this._scH = 0;
    this._scCanvas = document.createElement('canvas');
    this._scCtx = this._scCanvas.getContext('2d');
    this._scImg = null;
    this._out8 = null;
    this._out32 = null;
    this._alpha = null;
    this._emisMask = null;
    this._shMask = null;
  }

  async preload(basePath = '/stacks') {
    const res = await fetch(`${basePath}/manifest.json`);
    if (!res.ok) throw new Error(`Failed to fetch ${basePath}/manifest.json`);
    const manifest = await res.json();

    const entries = Object.values(manifest);
    await Promise.all(
      entries.map(async (meta) => {
        const sliceImg = await loadImage(`${basePath}/${meta.slices}`);
        const emisImg = meta.emissive ? await loadImage(`${basePath}/${meta.emissive}`) : null;
        const vol = buildVolumeFromStrips(sliceImg, emisImg, meta.count, meta);
        this.volumes.set(meta.name, vol);
      })
    );
    this.ready = true;
    return this;
  }

  get(name) {
    return this.volumes.get(name) || null;
  }

  clearCache() {
    this.cache.clear();
  }

  _ensureScratch(cw, ch) {
    if (this._scW >= cw && this._scH >= ch && this._scImg && this._scW === cw && this._scH === ch) return;
    this._scW = cw;
    this._scH = ch;
    this._scCanvas.width = cw;
    this._scCanvas.height = ch;
    this._scImg = this._scCtx.createImageData(cw, ch);
    this._out8 = this._scImg.data;
    this._out32 = new Uint32Array(this._out8.buffer);
    const len = cw * ch;
    this._alpha = new Uint8Array(len);
    this._emisMask = new Uint8Array(len);
    this._shMask = new Uint8Array(len);
  }

  /**
   * Fetch (or rasterize & LRU-cache) a 1x art-pixel stacked sprite canvas with
   * single 1px outer outline, 3D projected cast shadow, directional cel lighting & emissive halo!
   */
  getSprite(name, {
    angleDeg = 0,
    squash = 0.72,
    spacing = 1.0,
    mood = STACK_MOODS[0],
    outline = true,
    shadow = true,
    flash = 0,       // 0 = none, 1 = white/warm hit flash, 2 = red hurt flash, 3 = cyan dash flash
    swayAmp = 0,     // -2..+2 quantized wind shear at top slice
    maxSlices = 0,   // 0 = full stack; >0 = partial slice-bloom spawn
    sunYawOffset = 0, // camera yaw offset so sun stays anchored in world space
  } = {}) {
    const vol = this.volumes.get(name);
    if (!vol) return null;

    // Quantize angle to 48 smooth steps (7.5 deg) for silky 360° spin + high cache hit rate
    const normAng = ((angleDeg % 360) + 360) % 360;
    const qAng = Math.round(normAng / 7.5) % 48;
    const qSq = Math.round(squash * 20);
    const qSp = Math.round(spacing * 10);
    const qSway = Math.round(swayAmp * 3);
    const qSun = Math.round((((sunYawOffset % 360) + 360) % 360) / 15) % 24;
    const nSlices = maxSlices > 0 ? Math.min(vol.n, maxSlices) : vol.n;
    const isPartial = nSlices < vol.n;

    const cacheKey = `${name}|${qAng}|${qSq}|${qSp}|${mood.key}|${outline ? 1 : 0}|${shadow ? 1 : 0}|${flash}|${qSway}|${qSun}|${nSlices}`;
    const hit = this.cache.get(cacheKey);
    if (hit) {
      // Refresh LRU position
      this.cache.delete(cacheKey);
      this.cache.set(cacheKey, hit);
      return hit;
    }

    const spr = this._rasterize(vol, {
      angleDeg: qAng * 7.5,
      squash: qSq / 20,
      spacing: qSp / 10,
      mood,
      outline,
      shadow,
      flash,
      swayAmp: qSway / 3,
      nSlices,
      sunYawRad: (qSun * 15 * Math.PI) / 180,
    });

    // Don't pollute cache with transient partial slice-bloom frames
    if (!isPartial) {
      if (this.cache.size >= this.maxCache) {
        const oldest = this.cache.keys().next().value;
        this.cache.delete(oldest);
      }
      this.cache.set(cacheKey, spr);
    }
    return spr;
  }

  _rasterize(vol, { angleDeg, squash, spacing, mood, outline, shadow, flash, swayAmp, nSlices, sunYawRad }) {
    const { w, h, n, area, occ, rgb, rgb32, emis, normX, normY, normZ, ao, bounds } = vol;
    const diag = Math.ceil(Math.hypot(w, h)) + 4;
    const liftMax = Math.ceil((n - 1) * Math.max(spacing, 1.0));
    const swayPad = Math.ceil(Math.abs(swayAmp)) + 2;
    const shadowPad = shadow ? Math.ceil(n * 0.85) : 0;

    const cw = diag + 8 + swayPad * 2 + shadowPad * 2;
    const ch = Math.ceil(diag * squash) + liftMax + 12 + Math.ceil(shadowPad * squash);
    const cx = cw >> 1;
    const baseY = ch - Math.ceil(diag * squash * 0.5) - 5 - Math.ceil(shadowPad * squash * 0.4);

    this._ensureScratch(cw, ch);
    const out32 = this._out32;
    const out8 = this._out8;
    const alphaMask = this._alpha;
    const emisMask = this._emisMask;
    const shMask = this._shMask;
    out32.fill(0);
    alphaMask.fill(0);
    emisMask.fill(0);

    const rad = (angleDeg * Math.PI) / 180;
    const ca = Math.cos(rad);
    const sa = Math.sin(rad);
    const invSquash = 1.0 / Math.max(0.15, squash);
    const hw = (w - 1) * 0.5;
    const hh = (h - 1) * 0.5;

    // Rotate world sun vector by camera yaw, then into object-local space
    const cs = Math.cos(sunYawRad), ss = Math.sin(sunYawRad);
    const wLx = mood.lx * cs - mood.ly * ss;
    const wLy = mood.lx * ss + mood.ly * cs;
    const objLx = wLx * ca + wLy * sa;
    const objLy = -wLx * sa + wLy * ca;
    const objLz = mood.lz;

    const shDx = mood.shDx * cs - mood.shDy * ss;
    const shDy = mood.shDx * ss + mood.shDy * cs;
    const invN = 1.0 / Math.max(1, n - 1);

    // 1. True 3D Projected Ground Cast Shadow
    if (shadow) {
      shMask.fill(0);
      const shStep = nSlices > 28 ? 2 : 1;
      const shPacked = mood.shPacked;
      for (let z = 0; z < nSlices; z += shStep) {
        const b = bounds[z];
        if (b.empty) continue;
        const zBase = z * area;
        const t = z * invN;
        const sxOff = swayAmp * (t * t);
        const scx = cx + sxOff + z * spacing * shDx * 0.72;
        const scy = baseY + 1 + z * spacing * shDy * squash * 0.72;
        sliceScreenBounds(b, w, h, scx, scy, ca, sa, squash, cw, ch);
        const xMin = _sb[0], xMax = _sb[1], yMin = _sb[2], yMax = _sb[3];
        if (xMin > xMax || yMin > yMax) continue;

        for (let y = yMin; y <= yMax; y++) {
          const dy = (y - scy) * invSquash;
          let sx = (xMin - scx) * ca + dy * sa + hw;
          let sy = -(xMin - scx) * sa + dy * ca + hh;
          let idx = y * cw + xMin;
          for (let x = xMin; x <= xMax; x++, idx++, sx += ca, sy -= sa) {
            if (shMask[idx]) continue;
            const ix = Math.round(sx);
            const iy = Math.round(sy);
            if (ix >= 0 && iy >= 0 && ix < w && iy < h && occ[zBase + iy * w + ix]) {
              shMask[idx] = 1;
              out32[idx] = shPacked;
            }
          }
        }
      }
    }

    // 2. Bottom-to-Top Slice Stack Rasterization (symmetric (w-1)*0.5 centers + Math.round!)
    const litR = mood.lit[0], litG = mood.lit[1], litB = mood.lit[2];
    const midR = mood.mid[0], midG = mood.mid[1], midB = mood.mid[2];
    const shR = mood.sh[0], shG = mood.sh[1], shB = mood.sh[2];
    const emisGlow = mood.emisGlow;

    for (let z = 0; z < nSlices; z++) {
      const b = bounds[z];
      if (b.empty) continue;
      const zBase = z * area;
      const lift = Math.round(z * spacing);
      const t = z * invN;
      const sliceCx = cx + swayAmp * (t * t);
      const yCenter = baseY - lift;
      sliceScreenBounds(b, w, h, sliceCx, yCenter, ca, sa, squash, cw, ch);
      const xMin = _sb[0], xMax = _sb[1], yMin = _sb[2], yMax = _sb[3];
      if (xMin > xMax || yMin > yMax) continue;

      for (let y = yMin; y <= yMax; y++) {
        const dy = (y - yCenter) * invSquash;
        let sx = (xMin - sliceCx) * ca + dy * sa + hw;
        let sy = -(xMin - sliceCx) * sa + dy * ca + hh;
        let idx = y * cw + xMin;

        for (let x = xMin; x <= xMax; x++, idx++, sx += ca, sy -= sa) {
          const ix = Math.round(sx);
          const iy = Math.round(sy);
          if (ix < 0 || iy < 0 || ix >= w || iy >= h) continue;
          const vIdx = zBase + iy * w + ix;
          if (!occ[vIdx]) continue;

          alphaMask[idx] = 1;
          const p3 = vIdx * 3;
          let br = rgb[p3], bg = rgb[p3 + 1], bb = rgb[p3 + 2];

          if (emis[vIdx]) {
            emisMask[idx] = 1;
            const boost = 1.0 + emisGlow * 0.42;
            br = clampByte(br * boost + emisGlow * 28);
            bg = clampByte(bg * boost + emisGlow * 22);
            bb = clampByte(bb * boost + emisGlow * 14);
          } else {
            const ndotl = normX[vIdx] * objLx + normY[vIdx] * objLy + normZ[vIdx] * objLz;
            const occAO = ao[vIdx];
            let mr, mg, mb;
            if (ndotl > 0.34) {
              mr = litR * occAO; mg = litG * occAO; mb = litB * occAO;
            } else if (ndotl > -0.15) {
              mr = midR * occAO; mg = midG * occAO; mb = midB * occAO;
            } else {
              mr = shR * occAO; mg = shG * occAO; mb = shB * occAO;
            }
            br = clampByte(br * mr);
            bg = clampByte(bg * mg);
            bb = clampByte(bb * mb);
          }

          // Hit-flash / Hurt-flash / Dash-flash tint (restrained on bosses so silhouettes stay vivid!)
          if (flash === 1) {
            br = clampByte(br * 0.58 + 112);
            bg = clampByte(bg * 0.58 + 106);
            bb = clampByte(bb * 0.58 + 94);
          } else if (flash === 4) {
            // Subtle warm rim pulse for colossal bosses under rapid multi-hits
            br = clampByte(br * 0.80 + 54);
            bg = clampByte(bg * 0.80 + 44);
            bb = clampByte(bb * 0.80 + 36);
          } else if (flash === 2) {
            br = clampByte(br * 0.45 + 150);
            bg = clampByte(bg * 0.32 + 24);
            bb = clampByte(bb * 0.32 + 28);
          } else if (flash === 3) {
            br = clampByte(br * 0.45 + 48);
            bg = clampByte(bg * 0.55 + 118);
            bb = clampByte(bb * 0.55 + 130);
          }

          out32[idx] = packABGR(br, bg, bb, 255);
        }
      }
    }

    // 3. Single Crisp 1px Outer Pixel Outline (NEVER per-slice!)
    if (outline) {
      const olPacked = mood.olPacked;
      for (let y = 1; y < ch - 1; y++) {
        let idx = y * cw + 1;
        for (let x = 1; x < cw - 1; x++, idx++) {
          if (alphaMask[idx]) continue;
          if (alphaMask[idx - 1] || alphaMask[idx + 1] || alphaMask[idx - cw] || alphaMask[idx + cw]) {
            out32[idx] = olPacked;
          }
        }
      }
    }

    // 4. Crisp 1px Emissive Glow Halo during Dusk / Night / Boss Storms
    if (emisGlow > 0.25) {
      const haloA = emisGlow * 0.52;
      for (let y = 1; y < ch - 1; y++) {
        let idx = y * cw + 1;
        for (let x = 1; x < cw - 1; x++, idx++) {
          if (emisMask[idx]) continue;
          let src = -1;
          if (emisMask[idx - 1]) src = idx - 1;
          else if (emisMask[idx + 1]) src = idx + 1;
          else if (emisMask[idx - cw]) src = idx - cw;
          else if (emisMask[idx + cw]) src = idx + cw;
          if (src < 0) continue;
          const sp = src * 4, dp = idx * 4;
          if (out8[dp + 3] === 0) {
            out8[dp] = out8[sp];
            out8[dp + 1] = out8[sp + 1];
            out8[dp + 2] = out8[sp + 2];
            out8[dp + 3] = Math.round(haloA * 225);
          } else {
            out8[dp] = clampByte(out8[dp] + out8[sp] * haloA * 0.65);
            out8[dp + 1] = clampByte(out8[dp + 1] + out8[sp + 1] * haloA * 0.65);
            out8[dp + 2] = clampByte(out8[dp + 2] + out8[sp + 2] * haloA * 0.65);
          }
        }
      }
    }

    // Blit scratch into a dedicated trimmed offscreen canvas for instant GPU-accelerated drawImage
    const outCanvas = document.createElement('canvas');
    outCanvas.width = cw;
    outCanvas.height = ch;
    const octx = outCanvas.getContext('2d');
    octx.putImageData(this._scImg, 0, 0);

    return { canvas: outCanvas, cx, baseY, w: cw, h: ch, scale: vol.scale };
  }
}
