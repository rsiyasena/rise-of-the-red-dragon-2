import * as THREE from 'three/webgpu';
import { PixelCanvas, mixColor, normalMapFromHeight } from './PixelCanvas.js';
import { fbm2, hash2, clamp } from '../utils/math.js';

/**
 * Procedural 16px-per-unit HD-2D Pixel Art Texture & Normal Map Library
 * themed for Qing-dynasty South China Sea shores, ancient shrines, and pirate docks.
 */
export class TextureLibrary {
  constructor() {
    this._textures = new Map();
    this._normals = new Map();
    this._emissives = new Map();
    this._materials = new Map();
    this._buildAll();
  }

  _reg(name, map, normal = null, emissive = null) {
    this._textures.set(name, map);
    if (normal) this._normals.set(name, normal);
    if (emissive) this._emissives.set(name, emissive);
  }

  _buildAll() {
    this._makeSand('sand', '#d6b482', '#be9866', '#ebd0a0', '#8f724d', 1.0);
    this._makeSand('sand_wet', '#8f7351', '#755c3f', '#a68761', '#5a4630', 1.4);
    this._makePlaza();
    this._makeWoodDeck();
    this._makeGrassCliff();
    this._makeCliffRock();
    this._makePagodaRoof();
    this._makeLacquerWood();
    this._makeLantern();
    this._makePalmBark();
    this._makePalmFrond();
    this._makeSail();
    this._makeBamboo();
    this._makeCrate();
  }

  _makeSand(name, base, dark, light, pebble, strength) {
    const S = 64;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        // Periodic wind ripples + fine sand grain
        const angle = (x / S) * Math.PI * 2;
        const ripple = Math.sin((y / S) * Math.PI * 6 + Math.sin(angle) * 1.4) * 0.5 + 0.5;
        const n = fbm2((x % S) * 0.14 + 3.1, (y % S) * 0.14 + 7.7, 3);
        const speck = hash2(x * 1.7 + 11, y * 1.9 + 5);
        let col = mixColor(dark, base, clamp(ripple * 0.55 + n * 0.45, 0, 1));
        let hv = ripple * 0.5 + n * 0.35;
        if (speck > 0.945) { col = mixColor(col, light, 0.7); hv += 0.25; }
        else if (speck < 0.035) { col = mixColor(col, pebble, 0.65); hv -= 0.2; }
        pc.set(x, y, col);
        h[y * S + x] = hv;
      }
    }
    this._reg(name, pc.toTexture({ repeat: true }), normalMapFromHeight(h, S, S, strength));
  }

  _makePlaza() {
    const S = 64;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    const stones = ['#7e7c74', '#6d6c66', '#8d8a7f', '#605f5a'];
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const row = Math.floor(y / 16);
        const ox = (row % 2) * 8;
        const gx = (x + ox) % 16;
        const gy = y % 16;
        const tileId = Math.floor((x + ox) / 16) + row * 17;
        const seam = gx === 0 || gy === 0;
        const bevel = gx === 1 || gy === 1;
        const n = hash2(x * 0.8 + 19, y * 0.8 + 31);
        if (seam) {
          const moss = hash2(x * 0.4, y * 0.4) > 0.68;
          pc.set(x, y, moss ? '#3f573a' : '#353430');
          h[y * S + x] = 0.05;
        } else {
          const base = stones[Math.floor(hash2(tileId, 9) * stones.length)];
          let col = mixColor(base, '#9e998b', bevel ? 0.35 : n * 0.22);
          if (gx === 15 || gy === 15) col = mixColor(col, '#3d3c37', 0.35);
          pc.set(x, y, col);
          h[y * S + x] = bevel ? 0.85 : 0.7 + n * 0.15;
        }
      }
    }
    this._reg('stone_plaza', pc.toTexture({ repeat: true }), normalMapFromHeight(h, S, S, 2.2));
  }

  _makeWoodDeck() {
    const S = 32;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      const plank = Math.floor(y / 8);
      const py = y % 8;
      for (let x = 0; x < S; x++) {
        const joint = (x + plank * 13) % 32 === 0;
        if (py === 0 || joint) {
          pc.set(x, y, '#2e1f14');
          h[y * S + x] = 0.1;
        } else {
          const grain = Math.sin(x * 0.45 + plank * 2.1) * 0.5 + 0.5;
          const n = hash2(x + plank * 7, y * 3);
          const col = mixColor('#5c3e26', '#7b5536', clamp(grain * 0.5 + n * 0.3 + (py === 1 ? 0.25 : 0), 0, 1));
          const isNail = (py === 2 || py === 6) && ((x + plank * 13) % 32 === 2 || (x + plank * 13) % 32 === 30);
          pc.set(x, y, isNail ? '#262322' : col);
          h[y * S + x] = isNail ? 0.95 : 0.6 + grain * 0.2;
        }
      }
    }
    this._reg('wood_deck', pc.toTexture({ repeat: true }), normalMapFromHeight(h, S, S, 2.0));
  }

  _makeGrassCliff() {
    const S = 64;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const n = fbm2(x * 0.16, y * 0.16, 3);
        const blade = hash2(x * 2.3, y * 1.7);
        let col = mixColor('#2e5932', '#4c8442', n);
        if (blade > 0.85) col = mixColor(col, '#79ad52', 0.65);
        else if (blade < 0.12) col = mixColor(col, '#1f3f25', 0.6);
        pc.set(x, y, col);
        h[y * S + x] = n * 0.6 + blade * 0.4;
      }
    }
    this._reg('grass_cliff', pc.toTexture({ repeat: true }), normalMapFromHeight(h, S, S, 1.3));
  }

  _makeCliffRock() {
    const S = 32;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const strata = Math.sin(y * 0.55 + hash2(Math.floor(x / 4), Math.floor(y / 4)) * 2.5) * 0.5 + 0.5;
        const n = fbm2(x * 0.22, y * 0.22, 3);
        const crack = Math.abs(Math.sin(y * 0.38 + x * 0.12)) < 0.09;
        const col = crack ? '#29292f' : mixColor('#4a4c54', '#72747d', clamp(strata * 0.55 + n * 0.45, 0, 1));
        pc.set(x, y, col);
        h[y * S + x] = crack ? 0.1 : strata * 0.6 + n * 0.4;
      }
    }
    this._reg('cliff_rock', pc.toTexture({ repeat: true }), normalMapFromHeight(h, S, S, 2.8));
  }

  _makePagodaRoof() {
    const S = 32;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const rib = x % 4;
        const tier = y % 8;
        const ridge = rib === 0;
        const lip = tier === 7;
        let col = mixColor('#8e2323', '#be3830', rib === 1 ? 0.85 : rib === 2 ? 0.45 : 0.15);
        if (ridge) col = '#5a1618';
        if (lip) col = '#d89b3c';
        pc.set(x, y, col);
        h[y * S + x] = ridge ? 0.2 : (rib === 1 ? 0.9 : 0.6) - (lip ? 0.2 : 0);
      }
    }
    this._reg('roof_pagoda', pc.toTexture({ repeat: true }), normalMapFromHeight(h, S, S, 2.4));
  }

  _makeLacquerWood() {
    const S = 32;
    const pc = new PixelCanvas(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const goldBand = y < 3 || y > 28;
        const n = hash2(x, Math.floor(y / 2));
        pc.set(x, y, goldBand ? mixColor('#c9952c', '#f3ce68', n) : mixColor('#6e161a', '#992025', n * 0.6));
      }
    }
    this._reg('lacquer_wood', pc.toTexture({ repeat: true }));
  }

  _makeLantern() {
    const S = 16;
    const pc = new PixelCanvas(S, S);
    const em = new PixelCanvas(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const cap = y <= 1 || y >= 14;
        const rib = x % 4 === 0;
        if (cap) {
          pc.set(x, y, '#291a12');
          em.set(x, y, '#000000');
        } else {
          const glow = 1.0 - Math.abs(y - 7.5) / 7.5;
          const col = rib ? '#b8251c' : mixColor('#e84528', '#ffd275', glow * 0.72);
          pc.set(x, y, col);
          em.set(x, y, rib ? '#9c1b12' : mixColor('#ff4c24', '#ffe194', glow * 0.85));
        }
      }
    }
    this._reg('lantern_red', pc.toTexture({ repeat: false }), null, em.toTexture({ repeat: false }));
  }

  _makePalmBark() {
    const W = 16, H = 32;
    const pc = new PixelCanvas(W, H);
    const h = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      const ring = y % 4 === 0;
      for (let x = 0; x < W; x++) {
        const n = hash2(x, y);
        pc.set(x, y, ring ? '#473322' : mixColor('#6c5036', '#8d6c4c', n * 0.7 + (y % 4 === 1 ? 0.3 : 0)));
        h[y * W + x] = ring ? 0.15 : 0.75;
      }
    }
    this._reg('bark_palm', pc.toTexture({ repeat: true }), normalMapFromHeight(h, W, H, 2.0));
  }

  _makePalmFrond() {
    const S = 32;
    const pc = new PixelCanvas(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const nx = (x - 15.5) / 15.5;
        const ny = y / (S - 1);
        const width = Math.sin(ny * Math.PI) * 0.92;
        const dist = Math.abs(nx);
        const leaflet = ((y + Math.floor(dist * 6)) % 3) !== 0;
        if (dist < 0.08) {
          pc.set(x, y, '#7ea84a');
        } else if (dist < width && leaflet) {
          const shade = 1 - dist / Math.max(width, 0.01);
          pc.set(x, y, mixColor('#23542d', '#589c46', clamp(shade * 0.85 + hash2(x, y) * 0.15, 0, 1)));
        } else {
          pc.set(x, y, [0, 0, 0, 0]);
        }
      }
    }
    this._reg('frond_palm', pc.toTexture({ repeat: false }));
  }

  _makeSail() {
    const S = 32;
    const pc = new PixelCanvas(S, S);
    for (let y = 0; y < S; y++) {
      const batten = y % 6 === 0;
      for (let x = 0; x < S; x++) {
        const n = hash2(x, y);
        pc.set(x, y, batten ? '#3c1e16' : mixColor('#822126', '#a83333', n * 0.5 + ((y % 6) / 6) * 0.3));
      }
    }
    this._reg('sail_junk', pc.toTexture({ repeat: true }));
  }

  _makeBamboo() {
    const W = 16, H = 32;
    const pc = new PixelCanvas(W, H);
    for (let y = 0; y < H; y++) {
      const node = y % 10 === 0;
      for (let x = 0; x < W; x++) {
        const shade = Math.sin((x / W) * Math.PI);
        pc.set(x, y, node ? '#b9cc82' : mixColor('#2d5a34', '#6ea252', shade));
      }
    }
    this._reg('bamboo_stalk', pc.toTexture({ repeat: true }));
  }

  _makeCrate() {
    const S = 16;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const border = x < 2 || x > 13 || y < 2 || y > 13 || Math.abs(x - y) <= 1;
        const n = hash2(x, y);
        pc.set(x, y, border ? mixColor('#543822', '#704b2d', n) : mixColor('#7c5636', '#9a6e46', n));
        h[y * S + x] = border ? 0.9 : 0.45;
      }
    }
    this._reg('crate', pc.toTexture({ repeat: false }), normalMapFromHeight(h, S, S, 2.0));
  }

  get(name) { return this._textures.get(name) || null; }
  normal(name) { return this._normals.get(name) || null; }
  emissive(name) { return this._emissives.get(name) || null; }

  material(name, extra = {}) {
    const key = name + JSON.stringify(extra);
    if (this._materials.has(key)) return this._materials.get(key);
    const params = {
      map: this.get(name),
      ...extra,
    };
    const n = this.normal(name);
    if (n && !extra.noNormal) {
      params.normalMap = n;
      params.normalScale = new THREE.Vector2(0.85, 0.85);
    }
    const e = this.emissive(name);
    if (e) {
      params.emissiveMap = e;
      params.emissive = new THREE.Color(0xff9248);
      params.emissiveIntensity = extra.emissiveIntensity ?? 2.2;
    }
    const mat = new THREE.MeshLambertNodeMaterial(params);
    this._materials.set(key, mat);
    return mat;
  }

  dispose() {
    for (const t of this._textures.values()) t.dispose();
    for (const t of this._normals.values()) t.dispose();
    for (const t of this._emissives.values()) t.dispose();
    for (const m of this._materials.values()) m.dispose();
  }
}
