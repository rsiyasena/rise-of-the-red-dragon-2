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
    this._makeMeadowGrass();
    this._makeCobbleRoad();
    this._makeVillageDirt();
    this._makePlasterWall();
    this._makeWindowGlow();
    this._makeFortressStone();
    this._makeAwningStripe();
    this._makeBannerRed();
    this._makeBarrelWood();
    this._makeCanopy('sakura_canopy', ['#7a2540', '#b84266', '#e6789c', '#ffadc8', '#ffe4ee'], 71);
    this._makeCanopy('pine_canopy', ['#163426', '#245234', '#387644', '#5ca054', '#92c86a'], 109);
    this._makeCanopy('juniper_canopy', ['#1d3b38', '#2c5950', '#447b69', '#6aa084', '#9bc6a2'], 157);
    this._makeCanopy('bamboo_leaf', ['#1c4424', '#2e6c34', '#4e9644', '#7cc05a', '#b6df7e'], 211);
    this._makeBronze();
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

  _makeMeadowGrass() {
    const S = 64;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    const R = ['#274d2c', '#386b38', '#528c42', '#77ad4d', '#a4c864'];
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const n = fbm2(x * 0.12 + 4.3, y * 0.12 + 1.9, 3);
        const tuft = hash2(x * 1.9 + 3, y * 2.3 + 7);
        const stripe = Math.sin((x + y * 0.6) * 0.25) * 0.08;
        const v = clamp(n * 0.72 + tuft * 0.22 + stripe, 0, 1);
        let col = v < 0.25 ? R[0] : v < 0.5 ? R[1] : v < 0.76 ? R[2] : v < 0.91 ? R[3] : R[4];
        if (tuft > 0.965) col = '#e6e89e'; // tiny clover/sun glint
        pc.set(x, y, col);
        h[y * S + x] = v * 0.7 + (tuft > 0.8 ? 0.25 : 0);
      }
    }
    this._reg('meadow_grass', pc.toTexture({ repeat: true }), normalMapFromHeight(h, S, S, 1.5));
  }

  _makeCobbleRoad() {
    const S = 64;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    const stones = ['#6b6963', '#7f7c73', '#5c5b57', '#8f897c', '#746e66'];
    for (let y = 0; y < S; y++) {
      const row = Math.floor(y / 8);
      const oy = y % 8;
      for (let x = 0; x < S; x++) {
        const shift = (row % 2) * 5 + (row % 3) * 2;
        const colIdx = Math.floor((x + shift) / 10);
        const ox = (x + shift) % 10;
        const seam = ox === 0 || oy === 0 || (ox === 9 && oy === 7);
        const id = colIdx * 31 + row * 17;
        if (seam) {
          const moss = hash2(x * 0.5, y * 0.5) > 0.66;
          pc.set(x, y, moss ? '#3e5e38' : '#2d2b28');
          h[y * S + x] = 0.08;
        } else {
          const base = stones[Math.floor(hash2(id, 4) * stones.length)];
          const hi = (ox <= 2 || oy <= 2) ? 0.26 : 0;
          const lo = (ox >= 8 || oy >= 6) ? 0.3 : 0;
          let c = mixColor(base, '#b5ae9d', hi + hash2(x, y) * 0.14);
          if (lo > 0) c = mixColor(c, '#383632', lo);
          pc.set(x, y, c);
          h[y * S + x] = 0.58 + hi * 0.9 - lo * 0.5;
        }
      }
    }
    this._reg('cobble_road', pc.toTexture({ repeat: true }), normalMapFromHeight(h, S, S, 2.4));
  }

  _makeVillageDirt() {
    const S = 64;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const n = fbm2(x * 0.14 + 9.2, y * 0.14 + 2.4, 3);
        const speck = hash2(x * 2.1 + 13, y * 1.7 + 5);
        let col = mixColor('#6f5038', '#9c7652', clamp(n * 0.78 + speck * 0.22, 0, 1));
        if (speck > 0.94) col = '#bca07b';
        else if (speck < 0.05) col = '#4a3425';
        pc.set(x, y, col);
        h[y * S + x] = n * 0.6 + speck * 0.3;
      }
    }
    this._reg('village_dirt', pc.toTexture({ repeat: true }), normalMapFromHeight(h, S, S, 1.6));
  }

  _makePlasterWall() {
    const S = 32;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const beam = x < 3 || x > 28 || y < 3 || y > 28 || y === 15 || y === 16;
        const n = hash2(x * 1.3, y * 1.3);
        if (beam) {
          pc.set(x, y, mixColor('#4a2018', '#6a2c20', n * 0.6));
          h[y * S + x] = 0.92;
        } else {
          const stain = y > 22 ? 0.22 : 0;
          pc.set(x, y, mixColor('#d8cab2', '#a8977e', clamp(n * 0.28 + stain, 0, 1)));
          h[y * S + x] = 0.45 + n * 0.1;
        }
      }
    }
    this._reg('plaster_wall', pc.toTexture({ repeat: true }), normalMapFromHeight(h, S, S, 2.0));
  }

  _makeWindowGlow() {
    const S = 16;
    const pc = new PixelCanvas(S, S);
    const em = new PixelCanvas(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const frame = x <= 1 || x >= 14 || y <= 1 || y >= 14 || x === 7 || x === 8 || y === 7 || y === 8;
        if (frame) {
          pc.set(x, y, '#3d1b14');
          em.set(x, y, '#000000');
        } else {
          const warm = mixColor('#ff9d3b', '#fff0a6', 1 - Math.hypot(x - 7.5, y - 7.5) / 10);
          pc.set(x, y, warm);
          em.set(x, y, warm);
        }
      }
    }
    this._reg('window_glow', pc.toTexture({ repeat: false }), null, em.toTexture({ repeat: false }));
  }

  _makeFortressStone() {
    const S = 32;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      const row = Math.floor(y / 8);
      const oy = y % 8;
      for (let x = 0; x < S; x++) {
        const ox = (x + (row % 2) * 8) % 16;
        const seam = oy === 0 || ox === 0;
        const n = hash2(x + row * 5, y * 2);
        if (seam) {
          pc.set(x, y, n > 0.72 ? '#365236' : '#25262b');
          h[y * S + x] = 0.1;
        } else {
          const base = mixColor('#4a4e58', '#6f7480', hash2(Math.floor((x + (row % 2) * 8) / 16), row));
          const col = mixColor(base, '#8a8e98', oy === 1 ? 0.35 : n * 0.2);
          pc.set(x, y, col);
          h[y * S + x] = oy === 1 ? 0.9 : 0.72;
        }
      }
    }
    this._reg('fortress_stone', pc.toTexture({ repeat: true }), normalMapFromHeight(h, S, S, 2.6));
  }

  _makeAwningStripe() {
    const S = 32;
    const pc = new PixelCanvas(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const stripe = Math.floor(x / 4) % 2 === 0;
        const fold = Math.sin((x / 4) * Math.PI) * 0.15;
        const col = stripe
          ? mixColor('#a62228', '#d4363c', clamp(0.5 + fold, 0, 1))
          : mixColor('#d8c49a', '#f2e4c2', clamp(0.5 + fold, 0, 1));
        pc.set(x, y, y >= 28 ? '#dfb660' : col);
      }
    }
    this._reg('awning_stripe', pc.toTexture({ repeat: true }));
  }

  _makeBannerRed() {
    const W = 16, H = 32;
    const pc = new PixelCanvas(W, H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const border = x === 0 || x === W - 1 || y === 0 || y === H - 1;
        const emblem = Math.hypot(x - 7.5, y - 12) < 4.2 && Math.hypot(x - 7.5, y - 12) > 2.0;
        const tail = y > 26 && Math.abs(x - 7.5) < (y - 26) * 1.1;
        if (tail) { pc.set(x, y, [0, 0, 0, 0]); continue; }
        pc.set(x, y, (border || emblem) ? '#f2cc68' : mixColor('#8e1820', '#c82832', 1 - y / H));
      }
    }
    this._reg('banner_red', pc.toTexture({ repeat: false }));
  }

  _makeBarrelWood() {
    const S = 16;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      const hoop = y === 3 || y === 4 || y === 11 || y === 12;
      for (let x = 0; x < S; x++) {
        const stave = x % 4 === 0;
        if (hoop) {
          pc.set(x, y, '#383840');
          h[y * S + x] = 0.95;
        } else {
          pc.set(x, y, stave ? '#3b2416' : mixColor('#664128', '#8a5a38', hash2(x, y) * 0.6));
          h[y * S + x] = stave ? 0.25 : 0.65;
        }
      }
    }
    this._reg('barrel_wood', pc.toTexture({ repeat: true }), normalMapFromHeight(h, S, S, 2.0));
  }

  /** Lumina-style alpha-tested pixel leaf cluster card (32x32) for broadleaf Sakura, Pine, Juniper & Bamboo canopies */
  _makeCanopy(name, ramp, seed) {
    const S = 32;
    const pc = new PixelCanvas(S, S);
    const blobs = [];
    for (let i = 0; i < 18; i++) {
      const a = hash2(i + seed, 1) * Math.PI * 2;
      const d = Math.sqrt(hash2(i + seed, 2)) * 9.5;
      blobs.push({
        cx: 15.5 + Math.cos(a) * d,
        cy: 15.5 + Math.sin(a) * d * 0.88,
        r: 3.4 + hash2(i + seed, 3) * 3.8,
      });
    }
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        let hit = false;
        for (const b of blobs) {
          if (Math.hypot(x - b.cx, y - b.cy) <= b.r) { hit = true; break; }
        }
        if (!hit) continue;
        // Spherical cluster shading: upper-left sunlit, lower-right deep shade + crisp leaf dither
        const ny = 1 - y / S;
        const nx = 1 - x / S;
        const lit = clamp(ny * 0.68 + nx * 0.28 + (hash2(x * 1.7 + seed, y * 1.9) - 0.5) * 0.34, 0, 1);
        const idx = Math.min(ramp.length - 1, Math.floor(lit * ramp.length));
        pc.set(x, y, ramp[idx]);
      }
    }
    this._reg(name, pc.toTexture({ repeat: false }));
  }

  _makeBronze() {
    const S = 16;
    const pc = new PixelCanvas(S, S);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const n = hash2(x * 1.4, y * 1.4);
        const pat = n > 0.82 ? '#3e7266' : mixColor('#44382c', '#7c6244', n);
        pc.set(x, y, pat);
        h[y * S + x] = 0.5 + n * 0.4;
      }
    }
    this._reg('bronze_metal', pc.toTexture({ repeat: true }), normalMapFromHeight(h, S, S, 1.8));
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
