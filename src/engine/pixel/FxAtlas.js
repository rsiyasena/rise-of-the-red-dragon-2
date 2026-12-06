import * as THREE from 'three/webgpu';
import { PixelCanvas, parseColor, mixColor } from './PixelCanvas.js';
import { RNG, clamp, lerp, smoothstep, valueNoise2, hash2 } from '../utils/math.js';

const FIRE = ['#5a1208', '#a8260c', '#e0561a', '#f59a2e', '#ffd36a', '#fff6d0'];
const GRASS = ['#1f3a2c', '#2e5a34', '#4a7d3a', '#77a345', '#a9c95d', '#d6e58a'];
const WOOD = ['#302016', '#4a3120', '#69472e', '#8c6140', '#b38258'];
const STONE = ['#262630', '#3d4050', '#5a5f72', '#7e8696', '#a8b0bc'];
const RED = ['#4a121a', '#8c1d28', '#c82e36', '#eb4b46', '#ff8070', '#ffd0c4'];
const OUT = '#18121c';

const W = 255, L = 228, MID = 192, D = 148, S = 104, R = 64;

function setA(pc, x, y, color, a) {
  const c = parseColor(color);
  pc.set(x, y, [c[0], c[1], c[2], Math.round(clamp(a, 0, 1) * 255)]);
}

function makeTex(pc, { smooth = false } = {}) {
  const tex = pc.toTexture({ repeat: false, srgb: true, mipmaps: false });
  if (smooth) {
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
  }
  return tex;
}

function makeGreyPen(pc, ox, oy, w, h) {
  const getA = (x, y) => {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return 0;
    return pc.data[((oy + iy) * pc.width + (ox + ix)) * 4 + 3];
  };
  const lum = (x, y) => {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return 0;
    const idx = ((oy + iy) * pc.width + (ox + ix)) * 4;
    return pc.data[idx + 3] ? pc.data[idx] : 0;
  };
  const set = (x, y, v, a = 255) => {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return;
    pc.set(ox + ix, oy + iy, [v, v, v, a]);
  };
  const max = (x, y, v) => {
    if (lum(x, y) < v) set(x, y, v);
  };
  return { set, max, getA, lum, w, h };
}

/** Lumina's looping organic multi-tongue flame heat field */
function flameHeat(x, y, t, { cx, baseY, height, halfW, seed = 0, tongues = 3 }) {
  const up = (baseY - y) / height;
  if (up < -0.15 || up > 1.35) return 0;
  const TAU = Math.PI * 2;
  const sway = Math.sin(t * TAU + up * 3.1 + seed) * 0.95 * up
    + Math.sin(t * TAU * 2 + up * 5.3 + seed * 1.7) * 0.52 * up * up;
  const u = (x + 0.5 - cx - sway) / halfW;
  const width = Math.max(0.05, 1 - Math.pow(Math.max(0, up), 1.25));
  let heat = 1 - Math.abs(u) / width;
  let tongue = 0;
  for (let k = 0; k < tongues; k++) {
    const ph = t * TAU * (k % 2 ? 1 : 2) + k * 2.1 + seed;
    const tx = Math.sin(ph) * 0.55 + (k - (tongues - 1) / 2) * 0.35;
    const th = 0.75 + 0.35 * (0.5 + 0.5 * Math.sin(ph + k));
    const du = (x + 0.5 - cx - sway) / halfW - tx;
    const tw = 0.30 * (1 - up / th);
    if (up < th && tw > 0) tongue = Math.max(tongue, 1 - Math.abs(du) / tw);
  }
  heat = Math.max(heat, tongue * 0.88);
  const n = valueNoise2(x * 0.55 + seed, (y + t * 12) * 0.55) * 0.5
    + valueNoise2(x * 1.3 + seed + 3, (y + t * 24) * 1.1) * 0.25;
  heat = heat * (1.05 - up * 0.55) + (n - 0.38) * 0.55;
  if (up < 0) heat *= 1 + up * 5;
  return heat;
}

function flameColor(h, palette = FIRE) {
  if (h > 0.85) return palette[5];
  if (h > 0.67) return palette[4];
  if (h > 0.49) return palette[3];
  if (h > 0.32) return palette[2];
  if (h > 0.19) return palette[1];
  return null;
}

function paintFlameStrip(fw, fh, frames, opts, palette = FIRE) {
  const pc = new PixelCanvas(fw * frames, fh);
  for (let f = 0; f < frames; f++) {
    const ox = f * fw;
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const h = flameHeat(x, y, f / frames, opts);
        const col = flameColor(h, palette);
        if (col) pc.set(ox + x, y, col);
      }
    }
    // Detached spark rising above flame
    const sy = Math.max(1, Math.round(opts.baseY - opts.height - 1 - (f % 4)));
    const sx = Math.round(opts.cx + Math.sin(f * 1.9 + opts.seed) * 2.5);
    if (f % 2 === 0) pc.set(ox + sx, sy, palette[4]);
    if (f % 3 === 1) pc.set(ox + sx + 2, sy + 2, palette[3]);
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

function paintCampfire(seed = 7) {
  const fw = 24, fh = 26, frames = 8;
  const pc = new PixelCanvas(fw * frames, fh);
  for (let f = 0; f < frames; f++) {
    const ox = f * fw;
    const drawLog = (x0, y0, x1, y1, thick) => {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = Math.round(lerp(x0, x1, t));
        const y = Math.round(lerp(y0, y1, t));
        for (let k = 0; k < thick; k++) pc.set(ox + x, y + k, WOOD[k === 0 ? 4 : k === thick - 1 ? 0 : 2]);
      }
      pc.set(ox + x0, y0, FIRE[3]);
      pc.set(ox + x0, y0 + 1, FIRE[2]);
    };
    drawLog(4, 18, 17, 22, 3);
    drawLog(19, 18, 6, 22, 3);
    drawLog(7, 21, 17, 21, 3);
    const stones = [[2, 22], [5, 23], [9, 24], [14, 24], [18, 23], [21, 22]];
    for (const [sx, sy] of stones) {
      pc.set(ox + sx, sy, STONE[4]);
      pc.set(ox + sx + 1, sy, STONE[3]);
      pc.set(ox + sx, sy + 1, STONE[2]);
      pc.set(ox + sx + 1, sy + 1, STONE[1]);
    }
    for (let i = 0; i < 7; i++) {
      const ex = 7 + ((i * 5 + seed) % 11);
      const ey = 20 + (i % 3);
      pc.set(ox + ex, ey, (i + f) % 3 !== 0 ? FIRE[4] : FIRE[2]);
    }
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const h = flameHeat(x, y, f / frames, { cx: fw / 2, baseY: 21, height: 17, halfW: 5.4, seed, tongues: 3 });
        const col = flameColor(h, FIRE);
        if (col) pc.set(ox + x, y, col);
      }
    }
    const sy = 4 - (f % 4);
    const sx = 11 + ((f * 3) % 4) - 1;
    if (f % 2 === 0) pc.set(ox + sx, sy, FIRE[4]);
    if (f % 4 === 1) pc.set(ox + sx + 2, sy + 2, FIRE[3]);
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

function paintArcStrip(framesSpec, withFangs = false) {
  const fw = 64, fh = 32, frames = framesSpec.length;
  const pc = new PixelCanvas(fw * frames, fh);
  for (let i = 0; i < frames; i++) {
    const pen = makeGreyPen(pc, i * fw, 0, fw, fh);
    const P = framesSpec[i];
    const cx = 32, cy = 30.5, rx = 31, ry = 29;
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (cy - (y + 0.5)) / ry;
        const r = Math.hypot(dx, dy);
        const a = Math.atan2(dy, dx);
        if (a < P.a0 || a > P.a1 || dy < -0.05) continue;
        const u = (a - P.a0) / Math.max(1e-6, P.a1 - P.a0);
        const toLead = u;
        let t = P.thick * (0.35 + 0.65 * (1 - toLead));
        if (withFangs) {
          const teeth = Math.pow(Math.abs(Math.sin(a * 6)), 3) * 0.16;
          t += teeth;
        }
        if (r > 1 || r < 1 - t) continue;
        const edge = r > 1 - t * 0.34;
        pen.set(x, y, edge ? (toLead < 0.35 ? W : L) : (toLead < 0.55 ? MID : D));
      }
    }
    // Speed lines inside the arc (Lumina heroGale signature!)
    const lines = [[0.78, 0.25, L], [0.64, 0.52, MID], [0.50, 0.80, D]];
    for (const [k, lag, v] of lines) {
      const a1 = P.a1 - lag;
      const a0 = Math.max(P.a0 + 0.1, i === 3 ? P.a0 + 0.4 : P.a0);
      if (a1 <= a0) continue;
      for (let s = 0; s <= 40; s++) {
        if ((s + i * 2) % 6 >= 4) continue;
        const a = lerp(a0, a1, s / 40);
        pen.max(cx + Math.cos(a) * rx * k, cy - Math.sin(a) * ry * k, v);
      }
    }
    // Sparks flung off outer rim
    if (i >= 1) {
      for (let k = 0; k < 7; k++) {
        const a = P.a0 + 0.2 + k * 0.42;
        if (a > P.a1 - 0.1) break;
        const r = 1.03 + 0.04 * ((k + i) % 2);
        pen.max(cx + Math.cos(a) * rx * r, cy - Math.sin(a) * ry * r, W);
      }
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

function paintDragonFireball() {
  const fw = 24, fh = 24, frames = 4;
  const pc = new PixelCanvas(fw * frames, fh);
  for (let i = 0; i < frames; i++) {
    const ox = i * fw;
    const cx = 16.5, cy = 12;
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const back = Math.max(0, -dx);
        const flick = valueNoise2(x * 0.45 - i * 1.7, y * 0.5 + 3.1) - 0.5;
        const half = back > 0 ? (5.6 - back * 0.32) + flick * 3.4 : Math.sqrt(Math.max(0, 31 - dx * dx));
        if (Math.abs(dy) > half) continue;
        const r = Math.hypot(dx * 1.15, dy);
        const t = back / 16;
        let col = FIRE[1];
        if (r < 2.6) col = FIRE[5];
        else if (r < 4.3 && t < 0.32) col = FIRE[4];
        else if (t < 0.46 && Math.abs(dy) < half * 0.58) col = FIRE[4];
        else if (t < 0.72) col = FIRE[3];
        else col = FIRE[2];
        pc.set(ox + x, y, col);
      }
    }
    for (let k = 0; k < 5; k++) {
      const sx = 1 + Math.floor(hash2(k + 1, i + 7) * 7);
      const sy = 4 + Math.floor(hash2(k + 5, i + 9) * 16);
      pc.set(ox + sx, sy, k & 1 ? FIRE[4] : FIRE[3]);
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

function paintDragonBlast() {
  // Higher-res 72x72 6-step fiery pixel-art explosion so texel density stays razor-crisp at peak expansion!
  const fw = 72, fh = 72, frames = 6;
  const pc = new PixelCanvas(fw * frames, fh);
  const c = 36;
  const SOOT = '#2a1816';
  const SMOKE = '#564642';
  for (let i = 0; i < frames; i++) {
    const ox = i * fw;
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const dx = x + 0.5 - c;
        const dy = y + 0.5 - c;
        const r = Math.hypot(dx, dy);
        const a = Math.atan2(dy, dx);
        const n = valueNoise2(x * 0.19 + i * 3.1, y * 0.19 + 5.3);
        if (i === 0) {
          const ray = Math.pow(Math.abs(Math.cos(a * 4)), 5) * 14;
          if (r < 9.5) pc.set(ox + x, y, FIRE[5]);
          else if (r < 9.5 + ray) pc.set(ox + x, y, r < 14 ? FIRE[4] : FIRE[3]);
        } else if (i <= 2) {
          const Rmax = (i === 1 ? 21 : 27.5) + (n - 0.5) * 11 + Math.sin(a * 5 + i) * 2.4;
          if (r > Rmax) continue;
          const k = r / Rmax;
          const col = k < (i === 1 ? 0.34 : 0.20) ? FIRE[5]
            : k < 0.52 ? FIRE[4]
              : k < 0.72 ? FIRE[3]
                : k < 0.87 ? FIRE[2]
                  : (i === 2 ? SOOT : FIRE[1]);
          pc.set(ox + x, y, col);
        } else if (i === 3) {
          const Rmax = 30 + (n - 0.5) * 9;
          if (r > Rmax) continue;
          if (r > Rmax - 6.0) pc.set(ox + x, y, n > 0.48 ? FIRE[3] : FIRE[2]);
          else if (n > 0.56) pc.set(ox + x, y, SMOKE);
          else if (n > 0.45) pc.set(ox + x, y, SOOT);
        } else if (i === 4) {
          const Rmax = 32 + (n - 0.5) * 10;
          if (r > Rmax) continue;
          const m = valueNoise2(x * 0.24, y * 0.24 - 4);
          if (m > 0.55) pc.set(ox + x, y, m > 0.69 ? SMOKE : SOOT);
          else if (hash2(x + 17, y) > 0.976) pc.set(ox + x, y, FIRE[4]);
        } else {
          if (r > 34) continue;
          const m = valueNoise2(x * 0.28, y * 0.28 - 8);
          if (m > 0.66) setA(pc, ox + x, y, SMOKE, 0.72);
          else if (hash2(x + 19, y) > 0.988) pc.set(ox + x, y, FIRE[3]);
        }
      }
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

/** Crisp 4-frame 48x128 pixel-art forked jagged Storm Call lightning bolt! */
function paintStormBolt() {
  const fw = 48, fh = 128, frames = 4;
  const pc = new PixelCanvas(fw * frames, fh);
  const drawBoltSeg = (ox, x0, y0, x1, y1, thick, coreCol, glowCol) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let s = 0; s <= steps; s++) {
      const t = s / Math.max(1, steps);
      const px0 = Math.round(lerp(x0, x1, t));
      const py0 = Math.round(lerp(y0, y1, t));
      for (let dx = -thick - 1; dx <= thick + 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const adx = Math.abs(dx);
          if (adx <= thick && dy === 0) pc.set(ox + px0 + dx, py0 + dy, coreCol);
          else if (adx <= thick + 1 && Math.abs(dy) <= 1) {
            // Only paint outer glow if not already white core
            const ix = ox + px0 + dx;
            const iy = py0 + dy;
            if (ix >= ox && ix < ox + fw && iy >= 0 && iy < fh) {
              const cur = pc.data[(iy * pc.width + ix) * 4];
              if (cur < 240) pc.set(ix, iy, glowCol);
            }
          }
        }
      }
    }
  };

  for (let f = 0; f < frames; f++) {
    const ox = f * fw;
    const nodes = [];
    let cx = 24;
    for (let k = 0; k <= 8; k++) {
      const y = Math.round((k / 8) * (fh - 8)) + 2;
      if (k > 0 && k < 8) {
        cx = clamp(24 + Math.round((hash2(k + f * 7, f + 3) - 0.5) * 18), 10, 38);
      } else {
        cx = 24;
      }
      nodes.push([cx, y]);
    }
    const thick = f === 0 ? 2 : f === 1 ? 1 : 0;
    const core = f < 2 ? '#ffffff' : '#b8fbff';
    const glow = f < 3 ? '#38d8ff' : '#1e90d4';

    // Main jagged trunk
    for (let k = 0; k < nodes.length - 1; k++) {
      drawBoltSeg(ox, nodes[k][0], nodes[k][1], nodes[k + 1][0], nodes[k + 1][1], thick, core, glow);
    }
    // 3 crisp forked side branches
    for (let b = 0; b < 3; b++) {
      const [bx, by] = nodes[2 + b * 2];
      const dir = (b + f) % 2 === 0 ? 1 : -1;
      const mx = clamp(bx + dir * (6 + (b * 3)), 4, fw - 5);
      const my = Math.min(fh - 6, by + 12);
      const ex = clamp(mx + dir * 5, 3, fw - 4);
      const ey = Math.min(fh - 4, my + 11);
      drawBoltSeg(ox, bx, by, mx, my, 0, '#d8fdff', '#1058b8');
      drawBoltSeg(ox, mx, my, ex, ey, 0, '#78ecff', '#0c4098');
    }
    // Electric impact sparks around bottom tip
    for (let s = 0; s < 6; s++) {
      const sx = clamp(24 + Math.round((hash2(s + f * 3, 19) - 0.5) * 20), 4, fw - 5);
      const sy = fh - 4 - Math.floor(hash2(s, f + 11) * 12);
      pc.set(ox + sx, sy, s % 2 === 0 ? '#ffffff' : '#68f2ff');
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

/** Lumina heroSigil (160x160) — ornate concentric mystic rune band + hexagram + 24 pixel runes */
function paintHeroSigil() {
  const S = 160, c = 80;
  const pc = new PixelCanvas(S, S);
  const pen = makeGreyPen(pc, 0, 0, S, S);
  const drawLine = (x0, y0, x1, y1, v) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      pen.max(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, v);
    }
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const r = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      if (r >= 76 && r < 78.2) pen.set(x, y, L);
      else if (r >= 78.2 && r < 79.4) pen.set(x, y, MID);
      else if (r >= 70 && r < 71.2) pen.set(x, y, MID);
      else if (r >= 56.2 && r < 57.8) pen.set(x, y, L);
      else if (r >= 27 && r < 28.2) pen.set(x, y, MID);
      else if (r < 3.6) pen.set(x, y, r < 2 ? W : L);
    }
  }
  const RUNES = [
    ['#.#', '###', '.#.', '.#.', '.#.'],
    ['##.', '#.#', '##.', '#.#', '##.'],
    ['.#.', '#.#', '###', '#.#', '#.#'],
    ['###', '..#', '.#.', '#..', '###'],
    ['#..', '#..', '###', '#.#', '###'],
    ['.#.', '###', '.#.', '###', '.#.'],
  ];
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2 + 0.13;
    const rx = Math.round(c + Math.cos(a) * 73.6 - 1);
    const ry = Math.round(c - Math.sin(a) * 73.6 - 2);
    const tpl = RUNES[k % RUNES.length];
    const v = k % 4 === 0 ? L : MID;
    for (let r = 0; r < tpl.length; r++) {
      for (let col = 0; col < tpl[r].length; col++) {
        if (tpl[r][col] === '#') pen.max(rx + col, ry + r, v);
      }
    }
  }
  const pts = [];
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 2 + (k / 6) * Math.PI * 2;
    pts.push([c + Math.cos(a) * 56, c - Math.sin(a) * 56]);
  }
  for (const tri of [[0, 2, 4], [1, 3, 5]]) {
    for (let k = 0; k < 3; k++) {
      const [x0, y0] = pts[tri[k]];
      const [x1, y1] = pts[tri[(k + 1) % 3]];
      drawLine(x0, y0, x1, y1, L);
    }
  }
  for (const [px0, py0] of pts) {
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
      const r = Math.hypot(x, y);
      if (r <= 3.2) pen.max(px0 + x, py0 + y, r < 1.5 ? W : r < 2.5 ? L : MID);
    }
  }
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const r1 = k % 2 ? 16 : 24;
    drawLine(c + Math.cos(a) * 6, c - Math.sin(a) * 6, c + Math.cos(a) * r1, c - Math.sin(a) * r1, k % 2 ? MID : W);
  }
  return { texture: makeTex(pc), frames: 1, fw: S, fh: S };
}

/** Lumina heroCrack (96x96) — jagged radiating glowing seismic fissures for slams & vortex impacts */
function paintHeroCrack() {
  const S = 96, c = 48;
  const pc = new PixelCanvas(S, S);
  const pen = makeGreyPen(pc, 0, 0, S, S);
  const drawSeg = (x0, y0, x1, y1, v, w = 1) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      for (let dy = -w; dy <= w; dy++) for (let dx = -w; dx <= w; dx++) {
        if (Math.abs(dx) + Math.abs(dy) <= w) pen.max(x + dx, y + dy, v);
      }
    }
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const r = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      if (r >= 8.5 && r < 10.5) pen.set(x, y, (x + y) % 3 ? MID : D);
      else if (r < 8.5 && hash2(x, y) < 0.16) pen.set(x, y, D);
    }
  }
  const branches = 11;
  for (let k = 0; k < branches; k++) {
    let a = (k / branches) * Math.PI * 2 + (hash2(k, 1) - 0.5) * 0.35;
    const maxLen = 26 + hash2(k, 2) * 19;
    let x = c + Math.cos(a) * 9.5;
    let y = c - Math.sin(a) * 9.5;
    let r = 9.5;
    let seg = 0;
    while (r < maxLen) {
      a += (hash2(k + 3, 10 + seg) - 0.5) * 0.68;
      const step = 3.2 + hash2(k + 5, 30 + seg) * 2.2;
      const nx = x + Math.cos(a) * step;
      const ny = y - Math.sin(a) * step;
      const hot = r < 20;
      drawSeg(x, y, nx, ny, hot ? W : r < 32 ? L : MID, hot ? 1 : 0);
      if (seg === 2 && k % 2 === 0) {
        const ba = a + (k % 4 === 0 ? 0.65 : -0.65);
        drawSeg(nx, ny, nx + Math.cos(ba) * 9, ny - Math.sin(ba) * 9, MID, 0);
      }
      x = nx; y = ny; r += step; seg++;
    }
  }
  return { texture: makeTex(pc), frames: 1, fw: S, fh: S };
}

/** Lumina heroCyclone (96x96 x 4) — 3-band rotating wind vortex with swept motes */
function paintHeroCyclone() {
  const fw = 96, fh = 96, frames = 4, c = 48;
  const pc = new PixelCanvas(fw * frames, fh);
  const bands = [
    [41.5, 46.5, 4, Math.PI / 8, 1.25],
    [32.5, 36.0, 2, Math.PI / 4, 1.9],
    [23.5, 26.0, 4, Math.PI / 8, 0.95],
  ];
  for (let i = 0; i < frames; i++) {
    const pen = makeGreyPen(pc, i * fw, 0, fw, fh);
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const dx = x + 0.5 - c, dy = y + 0.5 - c;
        const r = Math.hypot(dx, dy);
        const a = Math.atan2(-dy, dx);
        for (let b = 0; b < bands.length; b++) {
          const [r0, r1, heads, turn, trail] = bands[b];
          if (r < r0 || r > r1) continue;
          const spacing = (Math.PI * 2) / heads;
          const head = turn * i + b * 0.7;
          let d = (head - a) % spacing;
          if (d < 0) d += spacing;
          if (d > trail) continue;
          const u = d / trail;
          const outer = r > r1 - 1.3;
          if (u > 0.55 && ((x + y + i) & 1)) continue;
          if (u > 0.8 && ((x * 3 + y) % 4)) continue;
          pen.max(x, y, u < 0.12 ? (outer ? W : L) : u < 0.4 ? (outer ? L : MID) : u < 0.7 ? MID : D);
        }
      }
    }
    for (let k = 0; k < 10; k++) {
      const a = k * 0.63 + (Math.PI / 8) * i + hash2(k, 7) * 0.4;
      const r = 28 + hash2(k, 3) * 18;
      pen.max(c + Math.cos(a) * r, c - Math.sin(a) * r, k % 3 ? D : MID);
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

/** Lumina bruteCleave (80x44 x 4) — heavy sawtooth-edged sweeping crimson dragon crescent */
function paintBruteCleave() {
  const fw = 80, fh = 44, frames = 4;
  const pc = new PixelCanvas(fw * frames, fh);
  const cx = fw / 2, cy = fh - 2.5, rx = fw / 2 - 1.5, ry = fh - 4;
  const P = [
    { a0: 0.1, a1: 1.15 }, { a0: 0.08, a1: 2.3 }, { a0: 0.35, a1: 3.05 }, { a0: 1.7, a1: 3.08 },
  ];
  for (let i = 0; i < frames; i++) {
    const pen = makeGreyPen(pc, i * fw, 0, fw, fh);
    const { a0, a1 } = P[i];
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (cy - (y + 0.5)) / ry;
        const r = Math.hypot(dx, dy);
        const a = Math.atan2(dy, dx);
        if (a < a0 || a > a1 || dy < -0.04) continue;
        const u = (a - a0) / Math.max(1e-6, a1 - a0);
        const thick = (0.2 + 0.36 * u) * (i === 3 ? 0.6 : 1);
        const tooth = ((a * 22) % 1) < 0.5 ? 0.05 : 0;
        if (r > 1 || r < 1 - thick + tooth) continue;
        if (i === 3 && hash2(x, y) < 0.35) continue;
        const edge = r > 1 - thick * 0.3;
        pen.set(x, y, edge ? (u > 0.7 ? W : L) : u > 0.55 ? MID : u > 0.25 ? D : S);
      }
    }
    if (i >= 1) {
      for (let k = 0; k < 7; k++) {
        const d = 1.05 + 0.09 * k + 0.05 * i;
        const aa = a1 - 0.14 * (k % 3) + 0.08 * i;
        pen.max(cx + Math.cos(aa) * rx * d, cy - Math.sin(aa) * ry * d, k < 2 ? W : L);
      }
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

/** Lumina brutePillar (24x56 x 4) — twisting erupting column of fire from mortar/fire impacts */
function paintFirePillar() {
  const fw = 24, fh = 56, frames = 4;
  const pc = new PixelCanvas(fw * frames, fh);
  for (let i = 0; i < frames; i++) {
    const ox = i * fw;
    for (let y = 0; y < fh; y++) {
      const up = (fh - 1 - y) / (fh - 1); // 0 at base -> 1 at top
      const sway = Math.sin(up * 5.2 - i * Math.PI * 0.5) * (2.2 + up * 2.5);
      const half = (1 - up * 0.58) * (7.2 + Math.sin(up * 8 + i * 1.5) * 1.6);
      for (let x = 0; x < fw; x++) {
        const d = Math.abs(x + 0.5 - (12 + sway));
        if (d > half) continue;
        const n = valueNoise2(x * 0.45, y * 0.35 + i * 4.1);
        const h = (1 - d / Math.max(0.5, half)) * (1.1 - up * 0.42) + (n - 0.4) * 0.4;
        const col = flameColor(h, FIRE);
        if (col) pc.set(ox + x, y, col);
      }
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

/** Lumina partyRockSpike (16x24 x 4) — rising, standing, cracking & crumbling stone slam spike */
function paintRockSpike() {
  const fw = 16, fh = 24, frames = 4;
  const pc = new PixelCanvas(fw * frames, fh);
  const heights = [10, 21, 20, 12];
  for (let i = 0; i < frames; i++) {
    const ox = i * fw;
    const H = heights[i];
    for (let y = 0; y < H; y++) {
      const t = y / Math.max(1, H - 1); // 0 top tip -> 1 base
      const hw = Math.max(0.5, t * 6.5);
      const py = fh - H + y;
      for (let x = 0; x < fw; x++) {
        const dx = x + 0.5 - 8;
        if (Math.abs(dx) > hw) continue;
        if (i === 3 && ((x * 5 + y * 3) % 4 === 0)) continue; // crumbling chunks
        const edge = Math.abs(dx) > hw - 1.1;
        const crack = i >= 2 && Math.abs(dx - Math.sin(y * 0.7) * 1.4) < 0.7;
        const col = crack ? '#ffaa44' : edge ? STONE[0] : dx < 0 ? STONE[4] : dx < 2.2 ? STONE[3] : STONE[1];
        pc.set(ox + x, py, col);
      }
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

/** Lumina partyDome (64x40 x 2) — shimmering hex-light protective ward dome for Sea Dash & Heal */
function paintWardDome() {
  const fw = 64, fh = 40, frames = 2;
  const pc = new PixelCanvas(fw * frames, fh);
  const cx = 32, cy = 38, rx = 29, ry = 34;
  for (let i = 0; i < frames; i++) {
    const pen = makeGreyPen(pc, i * fw, 0, fw, fh);
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (cy - (y + 0.5)) / ry;
        if (dy < 0) continue;
        const r = Math.hypot(dx, dy);
        if (r > 1.0) continue;
        const rim = r > 0.85;
        const base = y >= cy - 3;
        const hexGrid = ((Math.floor(x / 6) + Math.floor((y + i * 2) / 5)) % 2 === 0)
          && (x % 6 === 0 || (y + i * 2) % 5 === 0);
        if (rim) pen.set(x, y, r > 0.93 ? W : L);
        else if (base) pen.set(x, y, L);
        else if (hexGrid) pen.set(x, y, i === 0 ? L : W);
        else if (r > 0.68 && ((x + y + i) % 2 === 0)) pen.set(x, y, D);
      }
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

/** Lumina swarmBurst (32x32 x 4) — racing ground ring of flame tongues */
function paintSwarmBurst() {
  const fw = 32, fh = 32, frames = 4, c = 16;
  const pc = new PixelCanvas(fw * frames, fh);
  const Rs = [5.5, 9, 12, 14.5];
  const bands = [3.2, 2.8, 2.2, 1.5];
  for (let i = 0; i < frames; i++) {
    const pen = makeGreyPen(pc, i * fw, 0, fw, fh);
    const R = Rs[i], band = bands[i];
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const dx = x + 0.5 - c, dy = y + 0.5 - c;
        const r = Math.hypot(dx, dy);
        const a = Math.atan2(dy, dx);
        const tongues = 1.1 * Math.max(0, Math.sin(9 * a + i * 0.9)) + 0.6 * Math.max(0, Math.sin(5 * a - i * 1.3));
        const outer = R + tongues * (1.2 + i * 0.35);
        const inner = R - band;
        if (r <= outer && r >= inner) {
          if (i >= 2 && ((x * 7 + y * 3 + i) % 5 === 0)) continue;
          const t = (r - inner) / Math.max(0.5, outer - inner);
          pen.set(x, y, i === 0 ? (t < 0.6 ? W : L) : t > 0.75 ? D : t > 0.35 ? (i < 2 ? L : MID) : i < 3 ? MID : D);
        }
      }
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

/** Pixel-art coastal beach pebbles / shells & stone moss accents to break up ground repetition */
function paintShoreDecal(kind = 'pebbles') {
  const S = 32;
  const pc = new PixelCanvas(S, S);
  const rng = new RNG(kind === 'moss' ? 401 : 509);
  if (kind === 'moss') {
    for (let i = 0; i < 42; i++) {
      const a = rng.float() * Math.PI * 2;
      const r = Math.sqrt(rng.float()) * 12;
      const x = Math.round(16 + Math.cos(a) * r);
      const y = Math.round(16 + Math.sin(a) * r);
      const col = rng.pick(['#2d5834', '#3f763d', '#5d9646', '#1e3c26']);
      setA(pc, x, y, col, 0.85);
      if (rng.float() < 0.5) setA(pc, x + 1, y, col, 0.72);
    }
  } else {
    // Pebbles, small driftwood twig & ivory scallop shell
    for (let i = 0; i < 12; i++) {
      const x = rng.int(4, 26), y = rng.int(4, 26);
      const col = rng.pick(['#8d7b66', '#b8a288', '#685b4c', '#e6d8be']);
      pc.set(x, y, col); pc.set(x + 1, y, col);
      pc.set(x, y + 1, '#4c4034');
    }
    // Small driftwood stick
    for (let i = 0; i < 10; i++) {
      pc.set(10 + i, 18 + Math.floor(i * 0.2), i % 3 === 0 ? '#5c3f28' : '#7a563a');
      pc.set(10 + i, 19 + Math.floor(i * 0.2), '#3e2919');
    }
  }
  return makeTex(pc);
}

function paintDragonRing() {
  const fw = 64, fh = 64, frames = 4;
  const pc = new PixelCanvas(fw * frames, fh);
  const c = 32;
  const Rs = [11, 19, 25.5, 30];
  const ws = [2.8, 3.6, 3.2, 2.4];
  const breaks = [0.1, 0.24, 0.38, 0.52];
  for (let i = 0; i < frames; i++) {
    const pen = makeGreyPen(pc, i * fw, 0, fw, fh);
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const dx = x + 0.5 - c;
        const dy = y + 0.5 - c;
        const r = Math.hypot(dx, dy);
        const d = Math.abs(r - Rs[i]);
        if (d > ws[i]) continue;
        const a = Math.atan2(dy, dx);
        const n = valueNoise2(Math.cos(a) * 6 + 10, Math.sin(a) * 6 + 10 + i * 2.3);
        if (n < breaks[i]) continue;
        pen.set(x, y, d < ws[i] * 0.42 ? (i < 2 ? W : L) : d < ws[i] * 0.78 ? (i < 2 ? L : MID) : D);
      }
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

function paintDragonScorch() {
  const fw = 48, fh = 48;
  const pc = new PixelCanvas(fw, fh);
  const c = 24;
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      const dx = x + 0.5 - c;
      const dy = y + 0.5 - c;
      const r = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx);
      const n = valueNoise2(x * 0.18 + 7.1, y * 0.18 + 3.4);
      const streak = Math.pow(Math.abs(Math.sin(a * 7)), 8) * 7;
      const Rmax = 14 + (n - 0.5) * 10 + streak;
      if (r > Rmax) continue;
      const k = r / Rmax;
      if (k > 0.80 && hash2(x, y) > 1.5 - k * 1.2) continue;
      const col = k < 0.35 ? '#160d0b' : k < 0.65 ? '#281713' : '#3d241c';
      setA(pc, x, y, col, k < 0.5 ? 0.85 : 0.62);
    }
  }
  return { texture: makeTex(pc), frames: 1, fw, fh };
}

function paintImpactStar() {
  const fw = 24, fh = 24, frames = 4;
  const pc = new PixelCanvas(fw * frames, fh);
  const c = 12;
  for (let i = 0; i < frames; i++) {
    const pen = makeGreyPen(pc, i * fw, 0, fw, fh);
    const maxR = [6, 10.5, 11.5, 9][i];
    const inner = [0, 2.5, 5.5, 6.5][i];
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const dx = x + 0.5 - c;
        const dy = y + 0.5 - c;
        const r = Math.hypot(dx, dy);
        if (r < inner || r > maxR) continue;
        const a = Math.atan2(dy, dx);
        const star = Math.pow(Math.abs(Math.cos(a * 2 + i * 0.35)), 4);
        const diag = Math.pow(Math.abs(Math.cos(a * 2 + Math.PI / 4)), 6) * 0.7;
        const reach = maxR * (0.38 + 0.62 * Math.max(star, diag));
        if (r <= reach) {
          pen.set(x, y, r < reach * 0.45 ? W : r < reach * 0.78 ? L : MID);
        }
      }
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

function paintCritCross() {
  const fw = 32, fh = 32, frames = 3;
  const pc = new PixelCanvas(fw * frames, fh);
  for (let i = 0; i < frames; i++) {
    const pen = makeGreyPen(pc, i * fw, 0, fw, fh);
    const len = [10, 14, 15][i];
    const w = [2.4, 2.0, 1.1][i];
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const dx = x - 15.5;
        const dy = y - 15.5;
        const d1 = Math.abs(dx - dy) * 0.707;
        const d2 = Math.abs(dx + dy) * 0.707;
        const r = Math.hypot(dx, dy);
        if (r > len) continue;
        const taper = w * (1 - r / (len + 2));
        if (d1 < taper || d2 < taper) {
          const core = Math.min(d1, d2) < taper * 0.45;
          pen.set(x, y, core ? W : L);
        }
      }
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

function paintJadeCharm() {
  const fw = 18, fh = 22, frames = 2;
  const pc = new PixelCanvas(fw * frames, fh);
  for (let f = 0; f < frames; f++) {
    const ox = f * fw;
    // Gold knot at top
    pc.set(ox + 8, 2, '#ffd855'); pc.set(ox + 9, 2, '#ffd855');
    pc.set(ox + 7, 3, '#c89226'); pc.set(ox + 10, 3, '#c89226');
    // Emerald bi-disc
    for (let y = 4; y <= 16; y++) {
      for (let x = 2; x <= 15; x++) {
        const d = Math.hypot(x - 8.5, y - 10);
        if (d > 6.2 || d < 2.0) continue;
        const hi = f === 1 && (x + y) % 5 === 0;
        const col = hi ? '#e8fff4' : d > 5.1 ? '#127a4c' : d < 3.4 ? '#98ffc8' : '#32ee92';
        pc.set(ox + x, y, col);
      }
    }
    // Crimson silk tassel swaying
    const sway = f === 0 ? 0 : 1;
    for (let y = 17; y <= 20; y++) {
      pc.set(ox + 8 + sway, y, '#e63442');
      pc.set(ox + 9 + sway, y, '#ff6870');
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

function paintWindBlade() {
  const fw = 32, fh = 16, frames = 2;
  const pc = new PixelCanvas(fw * frames, fh);
  for (let f = 0; f < frames; f++) {
    const ox = f * fw;
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const nx = (x - 16) / 14;
        const ny = (y - 8) / 7;
        const curve = ny - (nx * nx * 0.65 - 0.35);
        if (Math.abs(nx) > 0.95) continue;
        const thick = (1 - Math.abs(nx)) * 0.48;
        if (Math.abs(curve) < thick) {
          const core = Math.abs(curve) < thick * 0.42;
          pc.set(ox + x, y, core ? '#e8fff9' : (f ? '#68ffe6' : '#32d8c2'));
        }
      }
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

function paintSerpentSprite() {
  const fw = 28, fh = 14, frames = 4;
  const pc = new PixelCanvas(fw * frames, fh);
  for (let f = 0; f < frames; f++) {
    const ox = f * fw;
    for (let x = 2; x <= 25; x++) {
      const t = (x - 2) / 23;
      const cy = 7 + Math.sin(t * Math.PI * 2.4 - f * Math.PI * 0.5) * 2.6;
      const r = t > 0.78 ? 3.0 : lerp(1.0, 2.5, t);
      for (let dy = -3; dy <= 3; dy++) {
        if (Math.abs(dy) <= r) {
          const y = Math.round(cy + dy);
          const col = t > 0.82 && Math.abs(dy) < 1.2 ? '#e0ffff' : (dy < 0 ? '#52f8ff' : '#18b4c4');
          pc.set(ox + x, y, col);
        }
      }
    }
    // Glowing golden eye at head (right side)
    pc.set(ox + 23, 6, '#ffe844');
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

function paintPearl(core, mid, rim) {
  const S = 14;
  const pc = new PixelCanvas(S, S);
  const c = 6.5;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const d = Math.hypot(x - c, y - c);
      if (d > 5.8) continue;
      if (d > 4.9) pc.set(x, y, OUT);
      else if (d > 3.8) pc.set(x, y, rim);
      else if (x < 6 && y < 6) pc.set(x, y, '#ffffff');
      else pc.set(x, y, d < 2.5 ? core : mid);
    }
  }
  return { texture: makeTex(pc), frames: 1, fw: S, fh: S };
}

function paintSmokePuff() {
  const S = 24;
  const pc = new PixelCanvas(S, S);
  const lobes = [[12, 13, 7], [8.5, 11, 5], [15.5, 10.5, 5.5], [12, 8, 5], [9, 15, 4.5], [16, 15, 4.5]];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let a = 0, light = 0;
      for (const [cx, cy, r] of lobes) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
        if (d < 1) {
          const v = 1 - d * d;
          a = Math.max(a, v);
          light = Math.max(light, v * (1 - ((x - cx) * 0.4 + (y - cy) * 0.7) / r * 0.5));
        }
      }
      if (a <= 0.02) continue;
      const n = valueNoise2(x * 0.35 + 2.1, y * 0.35 + 4.7) * 0.35;
      a = smoothstep(0.0, 0.75, a) * (0.75 + n);
      const tone = clamp(0.45 + light * 0.45 + n * 0.2, 0, 1);
      setA(pc, x, y, mixColor('#7a7e8a', '#f2efea', tone), a * 0.88);
    }
  }
  return makeTex(pc, { smooth: true });
}

function paintSparkleStar() {
  const S = 13, c = 6;
  const pc = new PixelCanvas(S, S);
  for (let i = 1; i <= 6; i++) {
    const a = 1 - (i - 1) / 6;
    const col = i <= 2 ? '#ffffff' : i <= 4 ? '#fff6d0' : '#ffd36a';
    for (const [dx, dy] of [[i, 0], [-i, 0], [0, i], [0, -i]]) setA(pc, c + dx, c + dy, col, Math.min(1, a * 1.2));
  }
  for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) setA(pc, c + dx, c + dy, '#fff6d0', 0.65);
  setA(pc, c, c, '#ffffff', 1);
  return makeTex(pc);
}

function paintStreak() {
  const W = 16, H = 6;
  const pc = new PixelCanvas(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1);
      const v = Math.abs(y - (H - 1) * 0.5) / (H * 0.5);
      const a = Math.pow(u, 0.8) * Math.max(0, 1 - v * 1.1);
      if (a > 0.05) setA(pc, x, y, u > 0.7 ? '#ffffff' : '#ffcf80', a);
    }
  }
  return makeTex(pc, { smooth: true });
}

function paintPetal() {
  const pc = new PixelCanvas(7, 6);
  const P = ['#9e3a5c', '#d85c84', '#f495b4', '#ffc8da', '#fff2f6'];
  const rows = ['..34..', '.3443.', '23432.', '.232..', '..1...'];
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < rows[r].length; c++) {
      const ch = rows[r][c];
      if (ch !== '.') pc.set(c, r, P[Number(ch)]);
    }
  }
  return makeTex(pc);
}

function paintGrassTuft(seed = 11, withFlowers = false) {
  // Vibrant olive-emerald multi-tone coastal grass blades + sunlit tips so tufts pop cleanly on golden sand!
  const W = 16, H = 14;
  const pc = new PixelCanvas(W, H);
  const rng = new RNG(seed);
  const COAST_G = ['#2c5834', '#3f783e', '#62a24a', '#92c458', '#c6de74', '#e4ee9a'];
  for (let i = 0; i < 14; i++) {
    const u = (i / 13) * 2 - 1;
    const bx = Math.round(7.5 + u * 4.5);
    const bh = Math.round((11 - Math.abs(u) * 4.5) * rng.range(0.72, 1.05));
    const lean = u * rng.range(2.2, 4.2);
    for (let k = 0; k <= bh; k++) {
      const t = k / Math.max(1, bh);
      const x = Math.round(bx + lean * t * t);
      const y = H - 1 - k;
      const s = t < 0.22 ? 0 : t < 0.45 ? 1 : t < 0.72 ? 2 : t < 0.9 ? 3 : 4;
      pc.set(x, y, COAST_G[s]);
    }
  }
  if (withFlowers) {
    const heads = [[4, 4], [11, 3], [8, 6]];
    for (const [hx, hy] of heads) {
      pc.set(hx, hy, '#ffe082');
      pc.set(hx - 1, hy, RED[4]); pc.set(hx + 1, hy, RED[4]);
      pc.set(hx, hy - 1, RED[5]); pc.set(hx, hy + 1, RED[3]);
    }
  }
  return makeTex(pc);
}

/** Lumina PropSprites: Tall Coastal Meadow Grass (16x24) with sunlit golden seed tips */
function paintGrassTall(seed = 43) {
  const W = 16, H = 24;
  const pc = new PixelCanvas(W, H);
  const rng = new RNG(seed);
  const G = ['#22482c', '#356c38', '#529446', '#84ba54', '#bad870', '#e8df8e'];
  for (let i = 0; i < 13; i++) {
    const u = (i / 12) * 2 - 1;
    const bx = Math.round(7.5 + u * 4.2);
    const bh = Math.round((20 - Math.abs(u) * 7.5) * rng.range(0.75, 1.06));
    const lean = u * rng.range(2.6, 4.8) + rng.range(-0.9, 0.9);
    for (let k = 0; k <= bh; k++) {
      const t = k / Math.max(1, bh);
      const x = Math.round(bx + lean * t * t);
      const y = H - 1 - k;
      const s = t < 0.2 ? 0 : t < 0.45 ? 1 : t < 0.72 ? 2 : t < 0.9 ? 3 : 4;
      pc.set(x, y, G[s]);
    }
    if (bh >= 16) {
      const tx = Math.round(bx + lean);
      const ty = H - 1 - bh;
      pc.set(tx, ty, G[5]); pc.set(tx, ty + 1, G[5]);
    }
  }
  return makeTex(pc);
}

/** Lumina PropSprites: Multi-Color Wildflower Clump (16x16 x 4 frames: crimson, gold, jasmine, coastal blue) */
function paintFlowerStrip() {
  const fw = 16, fh = 16, frames = 4;
  const pc = new PixelCanvas(fw * frames, fh);
  const palettes = [
    ['#a61c28', '#eb4248', '#ff9e90', '#ffe678'],
    ['#b86812', '#f2aa28', '#ffe468', '#fff8c8'],
    ['#98a6b2', '#dde6ee', '#ffffff', '#ffe066'],
    ['#224a9c', '#4888e8', '#98ccff', '#fff29c'],
  ];
  const G = ['#26502e', '#3e7a3c', '#6ab04c'];
  for (let f = 0; f < frames; f++) {
    const ox = f * fw;
    const P = palettes[f];
    const stems = [[4, 7], [8, 5], [12, 8], [6, 10]];
    for (const [sx, topY] of stems) {
      for (let y = fh - 1; y >= topY; y--) {
        const lean = y < topY + 3 ? (sx < 8 ? -1 : 1) : 0;
        pc.set(ox + sx + lean, y, y > fh - 4 ? G[0] : G[1]);
      }
      pc.set(ox + sx - 1, fh - 3, G[2]); pc.set(ox + sx + 1, fh - 2, G[2]);
      const hx = sx + (sx < 8 ? -1 : 1);
      pc.set(ox + hx, topY, P[3]);
      pc.set(ox + hx - 1, topY, P[1]); pc.set(ox + hx + 1, topY, P[1]);
      pc.set(ox + hx, topY - 1, P[2]); pc.set(ox + hx, topY + 1, P[0]);
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

/** Lumina PropSprites: Woodland Fern & Flowering Coastal Bush (20x16) */
function paintFernBush() {
  const W = 20, H = 16;
  const pc = new PixelCanvas(W, H);
  const G = ['#193824', '#285832', '#3f8040', '#68ab4e', '#a4d468'];
  const fronds = [[-7, 6], [-5, 4], [0, 3], [5, 4], [7, 6]];
  for (const [lx, topY] of fronds) {
    const steps = H - 1 - topY;
    for (let k = 0; k <= steps; k++) {
      const t = k / Math.max(1, steps);
      const x = Math.round(10 + lx * t * t);
      const y = H - 1 - k;
      const s = t < 0.25 ? 0 : t < 0.55 ? 1 : t < 0.8 ? 2 : 3;
      pc.set(x, y, G[s]);
      if (k > 2 && k < steps - 1 && k % 2 === 0) {
        pc.set(x - 1, y, G[Math.min(4, s + 1)]);
        pc.set(x + 1, y, G[Math.min(4, s + 1)]);
      }
    }
  }
  for (let x = 6; x <= 14; x++) { pc.set(x, H - 1, G[0]); pc.set(x, H - 2, G[1]); }
  return makeTex(pc);
}

/** Lumina PropSprites: Lotus Pond Reeds & Cattails (16x24) */
function paintReeds() {
  const W = 16, H = 24;
  const pc = new PixelCanvas(W, H);
  const G = ['#1b4230', '#2c6642', '#4c9254', '#7cc06c'];
  const stalks = [[3, 6, false], [6, 3, true], [9, 5, false], [12, 4, true], [14, 9, false]];
  for (const [sx, ty, hasHead] of stalks) {
    for (let y = H - 1; y >= ty; y--) {
      const bend = y < ty + 5 ? (sx < 8 ? -1 : 1) : 0;
      pc.set(sx + bend, y, y > H - 6 ? G[0] : y > ty + 5 ? G[1] : G[2]);
    }
    if (hasHead) {
      const hx = sx + (sx < 8 ? -1 : 1);
      for (let y = ty + 1; y <= ty + 5; y++) {
        pc.set(hx, y, y === ty + 1 ? '#8a5230' : '#583018');
        pc.set(hx + 1, y, '#6e3c20');
      }
    }
  }
  return makeTex(pc);
}

/** Floating Jade Lily Pad & Pink Lotus Blossom (24x24) */
function paintLotusPad(withFlower = true) {
  const S = 24;
  const pc = new PixelCanvas(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = x - 11.5, dy = y - 11.5;
      const r = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx);
      if (r > 9.5 || (a > 0.25 && a < 0.72 && r > 1.5)) continue;
      const rim = r > 8.2;
      const vein = Math.abs(Math.sin(a * 6)) < 0.08 && r > 2;
      pc.set(x, y, rim ? '#1a5638' : vein ? '#6ac070' : (r < 4 ? '#4ea65a' : '#2e7d48'));
    }
  }
  if (withFlower) {
    const petals = [[0, -3], [3, -1], [2, 3], [-2, 3], [-3, -1]];
    for (const [px, py] of petals) {
      pc.set(11 + px, 11 + py, '#ff8eb8');
      pc.set(12 + px, 11 + py, '#ffc4dc');
      pc.set(11 + px, 12 + py, '#e0588c');
    }
    pc.set(11, 11, '#ffe468'); pc.set(12, 11, '#fff6b0');
  }
  return makeTex(pc);
}

/** Living Critter: 2-Frame Flapping Coastal Seagull (24x12 x 2) */
function paintSeagull() {
  const fw = 24, fh = 12, frames = 2;
  const pc = new PixelCanvas(fw * frames, fh);
  for (let f = 0; f < frames; f++) {
    const ox = f * fw;
    for (let x = 9; x <= 14; x++) { pc.set(ox + x, 6, '#ffffff'); pc.set(ox + x, 7, '#cfdce6'); }
    pc.set(ox + 15, 6, '#f4b842');
    for (let dx = 1; dx <= 8; dx++) {
      const wy = f === 0
        ? Math.round(6 - Math.sin((dx / 8) * Math.PI * 0.85) * 4.5)
        : Math.round(6 + Math.sin((dx / 8) * Math.PI * 0.85) * 3.2);
      const col = dx >= 6 ? '#3a4858' : '#eef4fa';
      pc.set(ox + 11 - dx, wy, col);
      pc.set(ox + 12 + dx, wy, col);
      pc.set(ox + 11 - dx, wy + 1, '#b8c8d8');
      pc.set(ox + 12 + dx, wy + 1, '#b8c8d8');
    }
  }
  return { texture: makeTex(pc), frames, fw, fh };
}

/**
 * Shared procedural Lumina-style FX, Flame, Particle & Foliage Texture Bank.
 */
export class FxAtlas {
  constructor() {
    this.campfire = paintCampfire(7);
    this.flameFire = paintFlameStrip(16, 24, 8, { cx: 8, baseY: 22, height: 18, halfW: 5.5, seed: 3, tongues: 3 }, FIRE);
    this.flameAbyss = paintFlameStrip(
      16, 24, 8,
      { cx: 8, baseY: 22, height: 19, halfW: 5.6, seed: 19, tongues: 3 },
      ['#1e0634', '#581296', '#9a2be2', '#d258ff', '#ff8ce6', '#fff0ff']
    );

    const SLASH_FRAMES = [
      { a0: 0.12, a1: 1.35, thick: 0.28 },
      { a0: 0.08, a1: 2.45, thick: 0.34 },
      { a0: 0.32, a1: 3.05, thick: 0.30 },
      { a0: 1.65, a1: 3.08, thick: 0.16 },
    ];
    this.slashArc = paintArcStrip(SLASH_FRAMES, false);
    this.waveArc = paintArcStrip(SLASH_FRAMES, true);

    this.dragonFireball = paintDragonFireball();
    this.dragonBlast = paintDragonBlast();
    this.stormBolt = paintStormBolt();
    this.dragonRing = paintDragonRing();
    this.dragonScorch = paintDragonScorch();
    this.heroSigil = paintHeroSigil();
    this.heroCrack = paintHeroCrack();
    this.heroCyclone = paintHeroCyclone();
    this.bruteCleave = paintBruteCleave();
    this.firePillar = paintFirePillar();
    this.rockSpike = paintRockSpike();
    this.wardDome = paintWardDome();
    this.swarmBurst = paintSwarmBurst();
    this.decalPebbles = paintShoreDecal('pebbles');
    this.decalMoss = paintShoreDecal('moss');
    this.impactStar = paintImpactStar();
    this.critCross = paintCritCross();
    this.jadeCharm = paintJadeCharm();
    this.windBlade = paintWindBlade();
    this.serpentSprite = paintSerpentSprite();

    this.pearlBlue = paintPearl('#e8ffff', '#48dcff', '#1674a8');
    this.pearlJade = paintPearl('#e8fff4', '#4cf29a', '#168450');
    this.pearlGold = paintPearl('#fffbe0', '#ffd855', '#b87616');
    this.pickupHeal = paintPearl('#ffe6ee', '#ff6488', '#a81c3a');
    this.pickupMagnet = paintPearl('#e8f4ff', '#6cb8ff', '#2458b8');

    this.smokePuff = paintSmokePuff();
    this.sparkle = paintSparkleStar();
    this.streak = paintStreak();
    this.petal = paintPetal();
    this.grassTuft = paintGrassTuft(11, false);
    this.grassFlowers = paintGrassTuft(29, true);
    this.grassTall = paintGrassTall(43);
    this.flowerStrip = paintFlowerStrip();
    this.fernBush = paintFernBush();
    this.reeds = paintReeds();
    this.lotusPad = paintLotusPad(true);
    this.lilyPad = paintLotusPad(false);
    this.seagull = paintSeagull();
  }

  dispose() {
    for (const v of Object.values(this)) {
      if (v?.dispose) v.dispose();
      else if (v?.texture?.dispose) v.texture.dispose();
    }
  }
}
