import * as THREE from 'three/webgpu';
import { clamp } from '../utils/math.js';

export function parseColor(c) {
  if (Array.isArray(c)) return [c[0], c[1], c[2], c[3] ?? 255];
  if (typeof c === 'number') {
    return [(c >> 16) & 255, (c >> 8) & 255, c & 255, 255];
  }
  const s = String(c).replace('#', '');
  const n = parseInt(s.length === 3 ? s.split('').map((x) => x + x).join('') : s, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
}

export function mixColor(a, b, t) {
  const ca = parseColor(a);
  const cb = parseColor(b);
  return [
    Math.round(ca[0] + (cb[0] - ca[0]) * t),
    Math.round(ca[1] + (cb[1] - ca[1]) * t),
    Math.round(ca[2] + (cb[2] - ca[2]) * t),
    Math.round(ca[3] + (cb[3] - ca[3]) * t),
  ];
}

export class PixelCanvas {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d');
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  set(x, y, color, alpha = null) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return;
    const [r, g, b, a] = parseColor(color);
    const idx = (iy * this.width + ix) * 4;
    this.data[idx] = r;
    this.data[idx + 1] = g;
    this.data[idx + 2] = b;
    this.data[idx + 3] = alpha === null ? a : Math.round(clamp(alpha, 0, 1) * 255);
  }

  fill(color) {
    const [r, g, b, a] = parseColor(color);
    for (let i = 0; i < this.data.length; i += 4) {
      this.data[i] = r;
      this.data[i + 1] = g;
      this.data[i + 2] = b;
      this.data[i + 3] = a;
    }
  }

  rect(x, y, w, h, color) {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        this.set(xx, yy, color);
      }
    }
  }

  commit() {
    const img = new ImageData(this.data, this.width, this.height);
    this.ctx.putImageData(img, 0, 0);
    return this.canvas;
  }

  toTexture({ repeat = true, srgb = true, mipmaps = false } = {}) {
    this.commit();
    const tex = new THREE.CanvasTexture(this.canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter;
    tex.generateMipmaps = mipmaps;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }
}

export function normalMapFromHeight(heightField, width, height, strength = 2.0, repeat = true) {
  const pc = new PixelCanvas(width, height);
  const sample = (x, y) => {
    const xx = ((x % width) + width) % width;
    const yy = ((y % height) + height) % height;
    return heightField[yy * width + xx];
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const t = sample(x, y - 1);
      const b = sample(x, y + 1);
      const dx = (l - r) * strength;
      const dy = (b - t) * strength;
      const dz = 1.0;
      const inv = 1 / Math.hypot(dx, dy, dz);
      pc.set(x, y, [
        Math.round((dx * inv * 0.5 + 0.5) * 255),
        Math.round((dy * inv * 0.5 + 0.5) * 255),
        Math.round((dz * inv * 0.5 + 0.5) * 255),
        255,
      ]);
    }
  }
  return pc.toTexture({ repeat, srgb: false, mipmaps: false });
}
