/**
 * Rise of the Red Dragon II — Sprite-Stacking Dragon's Cove World
 * Matches the 104u 6-district island geography & collision interface of DioramaWorld:
 *  - Pre-renders a crisp pixel-art island ground texture (1024x1024) for smooth 360° camera rotation
 *  - Populates 175+ true 3D sprite-stacked world props (Pagoda, Paifangs, Junk Ships, Watchtowers,
 *    Harbor Village Houses, Market Stalls, Sakura/Palm/Pine Trees, Bamboo, Lanterns, Braziers, Cannons)
 *  - Exposes `resolvePosition(x, z, r)`, `landmarks`, `pond`, and `props`
 */
import { RNG, clamp } from '../engine/utils/math.js';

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

export class StackWorld {
  constructor() {
    this.islandRadius = 104.0;
    this.pond = { x: 58.0, z: -6.0, r: 12.2, bridgeHalfW: 2.8 };
    this.colliders = []; // { x, z, r }
    this.props = [];     // { id, x, z, rotDeg, scale, swayAmp, swayPhase, bobAmp, lightColor, lightRadius }
    this.bossArena = null;

    this.landmarks = [
      { kind: 'plaza', x: 0, z: 0, r: 15.0 },
      { kind: 'shrine', x: 0, z: -68, r: 8.5 },
      { kind: 'pond', x: this.pond.x, z: this.pond.z, r: this.pond.r },
      { kind: 'fort', x: -64, z: -8, r: 12.0 },
      { kind: 'village', x: 0, z: 58, r: 16.0 },
      { kind: 'pier', x: -12, z: 108, r: 5.5 },
      { kind: 'pier', x: 12, z: 108, r: 5.5 },
    ];

    this.groundHalfWorld = 128.0; // Ground map spans [-128..+128] world units
    this.groundCanvas = this._bakeGroundMap(768);
    this._populateWorldProps();
  }

  setBossArena(arena) {
    this.bossArena = arena;
  }

  _addProp(id, x, z, {
    rotDeg = 0,
    scale = 1.0,
    collideR = 0,
    swayAmp = 0,
    bobAmp = 0,
    lightColor = null,
    lightRadius = 0,
  } = {}) {
    this.props.push({
      id,
      x,
      z,
      rotDeg,
      scale,
      swayAmp,
      swayPhase: (x * 0.37 + z * 0.53) % (Math.PI * 2),
      bobAmp,
      lightColor,
      lightRadius,
    });
    if (collideR > 0) {
      this.colliders.push({ x, z, r: collideR });
    }
  }

  _populateWorldProps() {
    const rng = new RNG(180904);

    // 1. CENTRAL DRAGON ALTAR PLAZA (clean combat center, landmarks at perimeter!)
    // Twin ceremonial Paifang Archways north & south of the altar
    this._addProp('paifang', 0, -18.5, { rotDeg: 0, scale: 1.05, lightColor: '#ffba52', lightRadius: 5.5 });
    this._addProp('paifang', 0, 18.5, { rotDeg: 180, scale: 1.05, lightColor: '#ffba52', lightRadius: 5.5 });
    // 4 Cardinal Dragon Braziers + Pirate Banners around the plaza rim
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      this._addProp('brazier', Math.cos(a) * 14.5, Math.sin(a) * 14.5, {
        rotDeg: i * 90, scale: 1.05, collideR: 1.15, lightColor: '#ff9638', lightRadius: 6.2,
      });
      this._addProp('banner', Math.cos(a) * 17.5, Math.sin(a) * 17.5, {
        rotDeg: i * 90, scale: 1.0, swayAmp: 1.3,
      });
    }

    // 2. NORTH IMPERIAL SANCTUARY (z = -68) — Towering 3-tier Red Dragon Pagoda!
    this._addProp('pagoda', 0, -68, {
      rotDeg: 0, scale: 1.25, collideR: 5.8, lightColor: '#ffbe58', lightRadius: 12.0,
    });
    this._addProp('paifang', 0, -52, { rotDeg: 0, scale: 1.0, lightColor: '#ffba52', lightRadius: 5.5 });
    // Flanking Sakura Blossom Grove & Sanctuary Lanterns
    const sakuraSpots = [
      [-15, -66], [15, -66], [-18, -56], [18, -56], [-12, -79], [12, -79],
      [-26, -62], [26, -62], [-22, -46], [22, -46], [-8, -42], [8, -42],
    ];
    for (const [sx, sz] of sakuraSpots) {
      this._addProp('sakura_tree', sx, sz, {
        rotDeg: rng.range(0, 360), scale: rng.range(0.92, 1.16), collideR: 1.5, swayAmp: 0.45,
      });
    }
    for (const lx of [-6.5, 6.5]) {
      for (const lz of [-28, -40, -58]) {
        this._addProp('lantern_post', lx, lz, {
          rotDeg: lx < 0 ? 90 : 270, scale: 1.0, collideR: 0.65, lightColor: '#ffc25c', lightRadius: 5.0,
        });
      }
    }

    // 3. SOUTH HARBOR VILLAGE & TWIN PIERS (z = +54..+116)
    const villageHouses = [
      [-18, 52, 18], [18, 52, -18], [-24, 64, 30], [24, 64, -30],
      [-16, 74, 8], [16, 74, -8], [-32, 56, 42], [32, 56, -42],
    ];
    for (const [hx, hz, rot] of villageHouses) {
      this._addProp('house', hx, hz, {
        rotDeg: rot, scale: 1.02, collideR: 3.4, lightColor: '#ffbe64', lightRadius: 5.5,
      });
    }
    const stalls = [
      [-9, 44, 90], [9, 44, 270], [-10, 62, 75], [10, 62, 285], [-8, 82, 0], [8, 82, 0],
    ];
    for (const [mx, mz, rot] of stalls) {
      this._addProp('market_stall', mx, mz, {
        rotDeg: rot, scale: 1.0, collideR: 2.1, lightColor: '#ffc462', lightRadius: 4.5,
      });
    }
    for (const [cx, cz] of [[-14, 94], [14, 94], [-6, 98], [6, 98], [-22, 78], [22, 78]]) {
      this._addProp('crate_stack', cx, cz, { rotDeg: rng.range(0, 360), scale: 1.0, collideR: 1.25 });
    }
    for (const lx of [-7, 7]) {
      for (const lz of [32, 48, 68, 88, 102]) {
        this._addProp('lantern_post', lx, lz, {
          rotDeg: lx < 0 ? 90 : 270, scale: 1.0, collideR: 0.65, lightColor: '#ffbe58', lightRadius: 5.0,
        });
      }
    }

    // 3 Colossal Red Dragon Pirate Junk Ships anchored in the Southern Bay & Eastern Reef!
    this._addProp('junk_ship', -24, 114, { rotDeg: 22, scale: 1.15, bobAmp: 1.4, lightColor: '#ffba52', lightRadius: 7.0 });
    this._addProp('junk_ship', 24, 114, { rotDeg: -24, scale: 1.15, bobAmp: 1.4, lightColor: '#ffba52', lightRadius: 7.0 });
    this._addProp('junk_ship', 92, 68, { rotDeg: -52, scale: 1.08, bobAmp: 1.6, lightColor: '#ffba52', lightRadius: 7.0 });

    // 4. EAST JADE LOTUS POND & BAMBOO GROVE (x = +58, z = -6)
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + rng.range(-0.1, 0.1);
      // Leave clear entry openings on East/West for the footbridge!
      if (Math.abs(Math.sin(a)) < 0.28) continue;
      const dist = this.pond.r + rng.range(3.5, 11.5);
      const bx = this.pond.x + Math.cos(a) * dist;
      const bz = this.pond.z + Math.sin(a) * dist;
      const isSakura = i % 4 === 0;
      this._addProp(isSakura ? 'sakura_tree' : 'bamboo', bx, bz, {
        rotDeg: rng.range(0, 360),
        scale: rng.range(0.95, 1.18),
        collideR: isSakura ? 1.5 : 1.1,
        swayAmp: isSakura ? 0.45 : 1.15,
      });
    }
    this._addProp('lantern_post', this.pond.x - this.pond.r - 2.5, this.pond.z - 3.6, {
      rotDeg: 0, scale: 1.0, collideR: 0.65, lightColor: '#76ffe0', lightRadius: 5.5,
    });
    this._addProp('lantern_post', this.pond.x + this.pond.r + 2.5, this.pond.z + 3.6, {
      rotDeg: 180, scale: 1.0, collideR: 0.65, lightColor: '#76ffe0', lightRadius: 5.5,
    });
    for (const lx of [26, 38]) {
      this._addProp('lantern_post', lx, -6, {
        rotDeg: 0, scale: 0.98, collideR: 0.65, lightColor: '#ffc25c', lightRadius: 4.8,
      });
    }

    // 5. WEST SEA FORTRESS (x = -64, z = -8)
    this._addProp('watchtower', -68, -20, { rotDeg: 15, scale: 1.1, collideR: 3.6, lightColor: '#ff9638', lightRadius: 7.0 });
    this._addProp('watchtower', -68, 6, { rotDeg: -15, scale: 1.1, collideR: 3.6, lightColor: '#ff9638', lightRadius: 7.0 });
    this._addProp('brazier', -56, -8, { rotDeg: 0, scale: 1.1, collideR: 1.1, lightColor: '#ff8e30', lightRadius: 6.5 });
    for (const cz of [-22, -13, -3, 7]) {
      this._addProp('cannon', -80, cz, { rotDeg: 270, scale: 1.05, collideR: 1.3 });
    }
    this._addProp('banner', -56, -18, { rotDeg: 90, scale: 1.05, swayAmp: 1.35 });
    this._addProp('banner', -56, 2, { rotDeg: 90, scale: 1.05, swayAmp: 1.35 });
    for (const [rx, rz] of [[-78, -32], [-82, 18], [-58, -30], [-52, 16]]) {
      this._addProp('rock', rx, rz, { rotDeg: rng.range(0, 360), scale: rng.range(0.95, 1.25), collideR: 2.0 });
    }
    for (const lx of [-28, -42]) {
      this._addProp('lantern_post', lx, -13, {
        rotDeg: 180, scale: 0.98, collideR: 0.65, lightColor: '#ffba52', lightRadius: 4.8,
      });
    }

    // 6. OUTER COASTAL RIM & SCATTERED MEADOW TREES (Palms on beach, Pines & Sakura inland!)
    const ringCount = 54;
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2 + rng.range(-0.04, 0.04);
      const shore = getIslandShoreRadius(a);
      // Skip southern harbor pier entrance so ships & docks have clean sightlines
      if (Math.sin(a) > 0.85 && Math.abs(Math.cos(a)) < 0.25) continue;
      const dist = shore - rng.range(7.5, 17.5);
      const px = Math.cos(a) * dist;
      const pz = Math.sin(a) * dist;
      if (this._isBlockedSpot(px, pz, 5.2)) continue;
      const pick = rng.range(0, 1);
      if (dist > shore - 13.0) {
        this._addProp(pick < 0.72 ? 'palm_tree' : 'rock', px, pz, {
          rotDeg: rng.range(0, 360),
          scale: rng.range(0.92, 1.18),
          collideR: pick < 0.72 ? 1.25 : 2.1,
          swayAmp: pick < 0.72 ? 0.95 : 0,
        });
      } else {
        const kind = pick < 0.48 ? 'pine_tree' : (pick < 0.78 ? 'sakura_tree' : 'rock');
        this._addProp(kind, px, pz, {
          rotDeg: rng.range(0, 360),
          scale: rng.range(0.90, 1.15),
          collideR: kind === 'rock' ? 2.0 : 1.4,
          swayAmp: kind === 'rock' ? 0 : 0.45,
        });
      }
    }

    // Scenic mid-field clusters (keeping generous 24u combat avenues open!)
    const midClusters = [
      [-34, -36, 'pine_tree'], [-40, -32, 'sakura_tree'], [-36, -42, 'rock'],
      [34, -38, 'sakura_tree'], [42, -34, 'pine_tree'], [38, -44, 'bamboo'],
      [-38, 32, 'pine_tree'], [-46, 28, 'palm_tree'], [-42, 38, 'rock'],
      [38, 32, 'bamboo'], [46, 26, 'sakura_tree'], [44, 38, 'palm_tree'],
      [-26, -68, 'pine_tree'], [28, -68, 'pine_tree'],
      [-52, 56, 'palm_tree'], [52, 56, 'palm_tree'],
      [-80, -48, 'rock'], [80, -48, 'rock'],
    ];
    for (const [mx, mz, kind] of midClusters) {
      if (this._isBlockedSpot(mx, mz, 3.5)) continue;
      this._addProp(kind, mx, mz, {
        rotDeg: rng.range(0, 360),
        scale: rng.range(0.95, 1.18),
        collideR: kind === 'rock' ? 2.0 : 1.4,
        swayAmp: kind === 'bamboo' ? 1.1 : (kind === 'palm_tree' ? 0.9 : (kind === 'rock' ? 0 : 0.4)),
      });
    }
  }

  _isBlockedSpot(x, z, pad = 4.0) {
    // Keep central plaza & cardinal roads open
    if (Math.hypot(x, z) < 22.0) return true;
    if (Math.abs(x) < 6.5 && z > -50 && z < 96) return true;
    if (Math.abs(z + 6) < 5.5 && x > -56 && x < 46) return true;
    if (Math.hypot(x - this.pond.x, z - this.pond.z) < this.pond.r + 3.0) return true;
    for (const c of this.colliders) {
      if (Math.hypot(x - c.x, z - c.z) < c.r + pad) return true;
    }
    return false;
  }

  /**
   * Bake a crisp 768x768 pixel-art top-down island ground texture covering [-128..+128] world units.
   * Drawn rotated + squashed by the camera every frame so terrain & 3D stacks lock 1:1!
   */
  _bakeGroundMap(size) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(size, size);
    const d = img.data;

    const halfW = this.groundHalfWorld;
    const pond = this.pond;

    // Spatial pixel hash for crisp organic pixel-art dithering (no blurry noise!)
    const hash = (ix, iy) => {
      let n = (ix * 374761393 + iy * 668265263) | 0;
      n = ((n ^ (n >> 13)) * 1274126177) | 0;
      return ((n ^ (n >> 16)) >>> 0) / 4294967295;
    };

    for (let py = 0; py < size; py++) {
      const wz = ((py / size) * 2 - 1) * halfW;
      for (let px = 0; px < size; px++) {
        const wx = ((px / size) * 2 - 1) * halfW;
        const r = Math.hypot(wx, wz);
        const ang = Math.atan2(wz, wx);
        const shore = getIslandShoreRadius(ang);

        const idx = (py * size + px) * 4;
        const hVal = hash(px, py);

        // Twin Southern Harbor Wooden Piers extending over the water!
        const onPier =
          (wz > 88 && wz < 114 && (Math.abs(wx + 12) < 3.6 || Math.abs(wx - 12) < 3.6)) ||
          (wz > 94 && wz < 100 && Math.abs(wx) < 16);
        if (onPier) {
          const plank = ((Math.floor(wz * 2.2) + Math.floor(wx * 0.4)) & 1) === 0;
          d[idx] = plank ? 152 : 128;
          d[idx + 1] = plank ? 104 : 84;
          d[idx + 2] = plank ? 64 : 50;
          d[idx + 3] = 255;
          continue;
        }

        // Shallow turquoise water shelf just outside beach (transparent beyond so animated ocean shows!)
        if (r > shore + 5.0) {
          d[idx + 3] = 0;
          continue;
        }
        if (r > shore) {
          // Animated-ready shallow turquoise surf rim
          const t = (r - shore) / 5.0;
          const foam = t < 0.24 && (hVal > 0.35 || t < 0.12);
          d[idx] = foam ? 216 : 48;
          d[idx + 1] = foam ? 246 : 158;
          d[idx + 2] = foam ? 248 : 172;
          d[idx + 3] = foam ? 235 : Math.round((1 - t) * 210);
          continue;
        }

        // Default lush South China Sea island grass (with crisp pixel grass tufts & coastal meadow tone)
        let cr = 76, cg = 136, cb = 74;
        const meadowWave = Math.sin(wx * 0.08) * Math.cos(wz * 0.08);
        if (meadowWave > 0.25) {
          cr = 86; cg = 148; cb = 78;
        } else if (meadowWave < -0.28) {
          cr = 66; cg = 122; cb = 68;
        }
        if (hVal > 0.90) {
          cr += 14; cg += 16; cb += 6;
        } else if (hVal < 0.08) {
          cr -= 10; cg -= 12; cb -= 8;
        }
        // Subtle wildflower / sakura petal pixels near North Sanctuary
        if (wz < -38 && wz > -84 && Math.abs(wx) < 34 && hVal > 0.965) {
          cr = 246; cg = 178; cb = 204;
        }

        // Sandy Coastal Beach Rim (outer 12u)
        const distFromShore = shore - r;
        if (distFromShore < 11.5) {
          const wet = distFromShore < 2.6;
          if (distFromShore < 9.2 || hVal > 0.45) {
            cr = wet ? 178 : 222;
            cg = wet ? 152 : 196;
            cb = wet ? 108 : 142;
            if (!wet && hVal > 0.84) { cr += 12; cg += 10; cb += 8; }
          }
        }

        // West Sea Fortress Stone Plateau
        if (Math.hypot(wx + 64, wz + 8) < 17.5) {
          const tile = ((Math.floor(wx * 0.8) + Math.floor(wz * 0.8)) & 1) === 0;
          cr = tile ? 132 : 118;
          cg = tile ? 130 : 116;
          cb = tile ? 128 : 118;
        }

        // South Harbor Village Cobblestone Plaza
        if (wz > 42 && wz < 92 && Math.abs(wx) < 22 + (wz - 42) * 0.16) {
          const cob = ((Math.floor(wx * 1.1) + Math.floor(wz * 1.1)) & 1) === 0;
          cr = cob ? 168 : 152;
          cg = cob ? 152 : 136;
          cb = cob ? 124 : 112;
        }

        // North Sanctuary Temple Courtyard
        if (Math.hypot(wx, wz + 66) < 15.5) {
          const flag = ((Math.floor(wx * 0.8) ^ Math.floor(wz * 0.8)) & 1) === 0;
          cr = flag ? 176 : 162;
          cg = flag ? 164 : 150;
          cb = flag ? 142 : 130;
        }

        // 4 Cardinal Stone Avenues linking Plaza to Sanctuary, Harbor, Pond & Fortress
        const onNorthSouth = Math.abs(wx) < 4.4 && wz > -64 && wz < 96;
        const onEastWest = Math.abs(wz + 6) < 4.0 && wx > -60 && wx < 50;
        if (onNorthSouth || onEastWest) {
          const edge = Math.abs(wx) > 3.6 || (onEastWest && Math.abs(wz + 6) > 3.2);
          const st = ((Math.floor(wx * 0.9) + Math.floor(wz * 0.9)) & 1) === 0;
          cr = edge ? 132 : (st ? 178 : 164);
          cg = edge ? 124 : (st ? 166 : 154);
          cb = edge ? 112 : (st ? 144 : 134);
        }

        // East Jade Lotus Pond + Wooden Footbridge!
        const pondDist = Math.hypot(wx - pond.x, wz - pond.z);
        if (pondDist < pond.r + 1.8) {
          const onBridge = Math.abs(wz - pond.z) < pond.bridgeHalfW && Math.abs(wx - pond.x) < pond.r + 2.2;
          if (onBridge) {
            const plank = (Math.floor(wx * 2.0) & 1) === 0;
            cr = plank ? 164 : 138;
            cg = plank ? 92 : 72;
            cb = plank ? 54 : 42;
          } else if (pondDist > pond.r - 0.6) {
            // Stone pond border
            cr = 148; cg = 148; cb = 140;
          } else {
            // Glowing Jade Lotus Water + Lily Pads!
            const deep = pondDist < pond.r * 0.55;
            cr = deep ? 24 : 38;
            cg = deep ? 138 : 172;
            cb = deep ? 126 : 148;
            if (hVal > 0.96 && pondDist > 3.5) {
              cr = 74; cg = 196; cb = 98; // Lily pad!
            }
          }
        }

        // GRAND CENTRAL DRAGON ALTAR PLAZA (radius 15u)
        if (r < 15.6) {
          if (r > 14.2) {
            // Outer stone ring border
            cr = 196; cg = 182; cb = 152;
          } else if (r > 12.2 && r < 13.0) {
            // Crimson & Gold Imperial inlay ring
            cr = 186; cg = 44; cb = 48;
          } else if (r < 4.8 && r > 3.9) {
            // Inner gold Dragon Seal circle
            cr = 232; cg = 188; cb = 74;
          } else if (r < 3.9 && Math.abs(Math.sin(ang * 4)) > 0.85) {
            cr = 182; cg = 44; cb = 48;
          } else {
            const radSeg = ((Math.floor(r * 0.65) + Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 16)) & 1) === 0;
            cr = radSeg ? 184 : 168;
            cg = radSeg ? 172 : 158;
            cb = radSeg ? 148 : 136;
          }
        }

        d[idx] = clamp(cr, 0, 255);
        d[idx + 1] = clamp(cg, 0, 255);
        d[idx + 2] = clamp(cb, 0, 255);
        d[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  /** Collision resolution matching DioramaWorld's exact signature for GameSim */
  resolvePosition(x, z, r = 0.5) {
    let rx = x;
    let rz = z;

    // 1. Keep inside the organic island coastline
    const ang = Math.atan2(rz, rx);
    const maxR = getIslandShoreRadius(ang) - 2.6 - r;
    const dist = Math.hypot(rx, rz);
    if (dist > maxR && dist > 0.001) {
      const k = maxR / dist;
      rx *= k;
      rz *= k;
    }

    // 2. Keep out of the East Jade Lotus Pond (except across the East-West wooden footbridge!)
    const pdx = rx - this.pond.x;
    const pdz = rz - this.pond.z;
    const pdist = Math.hypot(pdx, pdz);
    const pondBlockR = this.pond.r - 0.6 + r;
    if (pdist < pondBlockR && Math.abs(pdz) > this.pond.bridgeHalfW - 0.25) {
      if (pdist > 0.001) {
        const k = pondBlockR / pdist;
        rx = this.pond.x + pdx * k;
        rz = this.pond.z + pdz * k;
      }
    }

    // 3. Push cleanly out of circular prop colliders (Pagoda, houses, watchtowers, trees, rocks)
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      const dx = rx - c.x;
      const dz = rz - c.z;
      const minD = c.r + r;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const push = (minD - d) / d;
        rx += dx * push;
        rz += dz * push;
      }
    }

    return { x: rx, z: rz };
  }
}
