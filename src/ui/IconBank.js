/**
 * Hand-crafted 24x24 Pixel-Art Icon Bank for Rise of the Red Dragon II.
 * Generates crisp, bold-outlined, Megabonk-style readable icons (cached as data URLs)
 * for all 8 Coastal Arts, 8 Pirate Boons, Harbor Feast heal, and HUD stats.
 */

const SIZE = 24;
const _cache = new Map();

function makeIcon(drawFn) {
  const c = document.createElement('canvas');
  c.width = SIZE;
  c.height = SIZE;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  drawFn(g);

  // Add crisp 1px dark ink outline around every opaque pixel so icons pop cleanly against any background
  const img = g.getImageData(0, 0, SIZE, SIZE);
  const src = new Uint8ClampedArray(img.data);
  const out = img.data;
  const isOpaque = (x, y) => {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return false;
    return src[(y * SIZE + x) * 4 + 3] > 20;
  };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      if (src[i + 3] > 20) continue;
      if (isOpaque(x - 1, y) || isOpaque(x + 1, y) || isOpaque(x, y - 1) || isOpaque(x, y + 1)) {
        out[i] = 12;
        out[i + 1] = 8;
        out[i + 2] = 14;
        out[i + 3] = 245;
      }
    }
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

const px = (g, x, y, w, h, col) => {
  g.fillStyle = col;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};

const circ = (g, cx, cy, r, col) => {
  g.fillStyle = col;
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      if (x * x + y * y <= r * r + 0.35) g.fillRect(Math.round(cx + x), Math.round(cy + y), 1, 1);
    }
  }
};

const ICONS = {
  // === 8 COASTAL ARTS (WEAPONS) ===
  tide: (g) => {
    // Crashing cyan ocean wave crescent with bright white foam curl
    circ(g, 12, 13, 8, '#1288a8');
    circ(g, 13, 12, 7, '#2ad4e8');
    circ(g, 15, 13, 5, '#00000000');
    g.clearRect(11, 10, 8, 7);
    px(g, 5, 16, 14, 4, '#1488a8');
    px(g, 6, 15, 12, 2, '#4cf2ff');
    // Curling foam crest
    px(g, 8, 4, 6, 3, '#c8ffff');
    px(g, 13, 5, 4, 3, '#ffffff');
    px(g, 15, 8, 3, 2, '#9cf8ff');
    px(g, 5, 10, 3, 5, '#42e8f8');
    px(g, 17, 17, 2, 2, '#ffffff');
    px(g, 4, 7, 2, 2, '#ffffff');
  },

  sword: (g) => {
    // Curved crimson-trimmed Qing Dao sabre with golden guard & tassel
    for (let i = 0; i < 12; i++) {
      const x = 18 - i;
      const y = 4 + i;
      px(g, x, y, 3, 2, '#dce6f2');
      px(g, x + 2, y, 1, 2, '#ff4858');
      if (i < 4) px(g, x - 1, y - 1, 2, 2, '#ffffff');
    }
    // Golden crossguard
    px(g, 5, 14, 6, 2, '#f5c84c');
    px(g, 6, 13, 2, 4, '#ffd966');
    // Hilt & crimson pommel tassel
    px(g, 4, 17, 3, 3, '#7a2228');
    px(g, 3, 19, 2, 2, '#f5c84c');
    px(g, 2, 16, 2, 3, '#ff3848');
  },

  cannon: (g) => {
    // Heavy iron naval cannon on wooden carriage with fiery muzzle spark
    px(g, 4, 16, 14, 3, '#8a542e');
    circ(g, 7, 18, 2.5, '#59361e');
    circ(g, 14, 18, 2.5, '#59361e');
    // Iron barrel angled slightly up-right
    for (let i = 0; i < 11; i++) {
      const x = 5 + i;
      const y = 12 - Math.floor(i * 0.45);
      px(g, x, y, 3, 5, '#3a3d4a');
      px(g, x, y, 3, 1, '#7c8296');
    }
    px(g, 4, 12, 2, 4, '#242630');
    // Fiery blast burst at muzzle
    circ(g, 18, 7, 3, '#ff6a1a');
    circ(g, 18, 7, 1.8, '#ffe666');
    px(g, 20, 4, 2, 2, '#fff4a0');
    px(g, 20, 9, 2, 2, '#ff8828');
  },

  fire: (g) => {
    // Blazing fire talisman paper + roaring flame
    px(g, 7, 11, 10, 10, '#f2c85b');
    px(g, 8, 12, 8, 8, '#ffe48c');
    px(g, 10, 14, 4, 1, '#c82428');
    px(g, 11, 13, 2, 6, '#c82428');
    px(g, 9, 17, 6, 1, '#c82428');
    // Roaring flame crown above talisman
    circ(g, 12, 10, 6, '#ff4818');
    circ(g, 12, 9, 4, '#ff9c28');
    px(g, 11, 3, 2, 5, '#ff7a18');
    px(g, 10, 7, 4, 4, '#fff27a');
    px(g, 7, 6, 2, 3, '#ff6220');
    px(g, 16, 6, 2, 3, '#ff6220');
  },

  wind: (g) => {
    // Twin slicing jade-white wind blade crescents
    for (let i = 0; i < 13; i++) {
      const t = i / 12;
      const x1 = 4 + i;
      const y1 = 15 - Math.sin(t * Math.PI) * 9 - i * 0.25;
      px(g, x1, y1, 3, 2, '#42e8c8');
      px(g, x1 + 1, y1, 2, 1, '#e0fff8');

      const x2 = 7 + i * 0.9;
      const y2 = 19 - Math.sin(t * Math.PI) * 7 - i * 0.15;
      px(g, x2, y2, 3, 2, '#28bfa8');
      px(g, x2 + 1, y2, 1, 1, '#c8fff2');
    }
    px(g, 18, 5, 2, 2, '#ffffff');
    px(g, 4, 18, 2, 2, '#88ffe6');
  },

  storm: (g) => {
    // Jagged glowing electric lightning bolt
    const segs = [
      [13, 3, 5, 2], [11, 5, 5, 2], [9, 7, 5, 2],
      [7, 9, 10, 3], [11, 12, 5, 2], [9, 14, 5, 2],
      [8, 16, 4, 2], [7, 18, 3, 3],
    ];
    for (const [x, y, w, h] of segs) px(g, x, y, w, h, '#38d8ff');
    for (const [x, y, w, h] of segs) px(g, x + 1, y, Math.max(1, w - 2), h, '#e8fbff');
    px(g, 10, 10, 4, 2, '#ffe868');
    px(g, 5, 6, 2, 2, '#88f4ff');
    px(g, 18, 14, 2, 2, '#88f4ff');
  },

  jade: (g) => {
    // Radiant emerald Chinese jade bi-disc charm with golden knot
    px(g, 11, 3, 2, 4, '#f5c84c');
    px(g, 9, 4, 6, 2, '#d49a2a');
    circ(g, 12, 13, 7, '#189e64');
    circ(g, 12, 13, 5.5, '#38f09c');
    px(g, 9, 9, 3, 2, '#b8ffe0');
    // Center hole of jade disc
    g.clearRect(10, 11, 4, 4);
    px(g, 11, 19, 2, 3, '#e53844');
  },

  serpent: (g) => {
    // Coiling cyan-emerald spirit sea serpent head with glowing yellow eyes
    circ(g, 11, 16, 5, '#189888');
    circ(g, 14, 13, 4, '#24c8b8');
    circ(g, 12, 9, 5, '#34e8d4');
    // Snout & crest
    px(g, 14, 8, 5, 4, '#34e8d4');
    px(g, 16, 11, 3, 2, '#ffffff'); // fangs
    px(g, 8, 4, 2, 4, '#ffe066');  // horn
    px(g, 12, 4, 2, 3, '#ffe066');
    // Glowing eye
    px(g, 13, 8, 2, 2, '#ffe838');
    px(g, 6, 17, 4, 3, '#58fff0');
  },

  // === 8 PIRATE BOONS (PASSIVES) ===
  legs: (g) => {
    // Swift winged pirate boot with cyan speed lines
    px(g, 8, 6, 6, 10, '#7a4424');
    px(g, 9, 6, 4, 2, '#d49b3c'); // gold cuff
    px(g, 8, 14, 11, 5, '#8f522c');
    px(g, 8, 18, 12, 2, '#3d2214'); // sole
    // Bright cyan wing on heel
    px(g, 3, 8, 5, 2, '#58f4ff');
    px(g, 4, 10, 4, 2, '#c8ffff');
    px(g, 5, 12, 3, 2, '#38d2e8');
  },

  code: (g) => {
    // Golden Pirate's Code scroll with crimson seal
    px(g, 5, 5, 14, 3, '#c98e2c');
    px(g, 6, 7, 12, 10, '#f5e2b8');
    px(g, 5, 16, 14, 3, '#c98e2c');
    px(g, 8, 9, 8, 1, '#6e4e2a');
    px(g, 8, 11, 7, 1, '#6e4e2a');
    px(g, 8, 13, 6, 1, '#6e4e2a');
    circ(g, 15, 14, 2.2, '#d82834');
  },

  scale: (g) => {
    // Armored crimson-and-gold Dragon Scale shield
    px(g, 5, 4, 14, 7, '#b8242e');
    px(g, 6, 11, 12, 4, '#9a1c26');
    px(g, 8, 15, 8, 3, '#7a141c');
    px(g, 10, 18, 4, 2, '#5c0e14');
    // Gold rim & scale chevron highlight
    px(g, 5, 4, 14, 2, '#f5c84c');
    px(g, 8, 8, 8, 2, '#ff6268');
    px(g, 9, 12, 6, 2, '#f5c84c');
  },

  coin: (g) => {
    // Gleaming antique gold Chinese coin with square center hole
    circ(g, 12, 12, 8, '#c88c1e');
    circ(g, 12, 12, 6.5, '#ffd84d');
    px(g, 8, 7, 4, 2, '#fff6b0');
    g.clearRect(10, 10, 4, 4);
    px(g, 18, 4, 2, 2, '#ffffff');
    px(g, 19, 3, 1, 4, '#fff8c0');
  },

  tonic: (g) => {
    // Glowing ruby-emerald Ginseng Elixir bottle
    px(g, 10, 4, 4, 3, '#b87c44'); // cork
    px(g, 9, 7, 6, 2, '#d8e8f2');  // neck
    circ(g, 12, 14, 6.5, '#24a86e');
    circ(g, 12, 14, 5, '#4cf09e');
    px(g, 9, 11, 3, 3, '#c8ffe6'); // glass shine
    px(g, 10, 14, 4, 2, '#ff4868'); // red ginseng heart inside
    px(g, 11, 13, 2, 4, '#ff4868');
  },

  powder: (g) => {
    // Black powder keg barrel with sparkling orange fuse
    px(g, 6, 8, 12, 12, '#6b3e22');
    px(g, 7, 7, 10, 14, '#8c5430');
    px(g, 6, 10, 12, 2, '#343844'); // iron bands
    px(g, 6, 16, 12, 2, '#343844');
    // Fuse & bright spark
    px(g, 12, 5, 2, 3, '#d8c49a');
    px(g, 14, 4, 2, 2, '#d8c49a');
    circ(g, 17, 4, 2.2, '#ff6818');
    px(g, 16, 3, 2, 2, '#fff478');
  },

  fan: (g) => {
    // Ornate open crimson-and-gold Silk Fan
    circ(g, 12, 15, 9, '#c82430');
    g.clearRect(2, 15, 20, 9);
    // Gold edge trim & ribs
    for (let a = -1.3; a <= 1.3; a += 0.43) {
      for (let r = 2; r <= 9; r++) {
        const x = 12 + Math.sin(a) * r;
        const y = 16 - Math.cos(a) * r;
        px(g, x, y, 1, 1, r >= 8 ? '#ffe066' : '#f0b848');
      }
    }
    px(g, 10, 15, 4, 4, '#8a5228');
    px(g, 11, 16, 2, 2, '#ffe066');
  },

  compass: (g) => {
    // Golden Luopan Compass with red-white spinning needle
    circ(g, 12, 12, 8.5, '#c48b24');
    circ(g, 12, 12, 6.8, '#1e2436');
    circ(g, 12, 12, 5.2, '#2a344c');
    // Compass needle (red North, silver South)
    for (let i = 0; i < 5; i++) {
      px(g, 12 + i * 0.7, 11 - i, 2, 2, '#ff3a48');
      px(g, 11 - i * 0.7, 12 + i, 2, 2, '#d8e8f8');
    }
    px(g, 11, 11, 2, 2, '#ffe066');
  },

  // === HEAL / RESPITE ===
  heal: (g) => {
    // Steaming Harbor Feast bowl of bao dumplings
    circ(g, 9, 11, 3, '#fff4dc');
    circ(g, 15, 11, 3, '#fff4dc');
    circ(g, 12, 9, 3.2, '#ffffff');
    // Crimson lacquer bowl
    px(g, 4, 12, 16, 4, '#c8242e');
    px(g, 6, 16, 12, 3, '#941820');
    px(g, 5, 12, 14, 1, '#f5c84c');
    // Steam wisps
    px(g, 8, 4, 1, 3, '#d8f6ff');
    px(g, 12, 3, 1, 3, '#d8f6ff');
    px(g, 16, 4, 1, 3, '#d8f6ff');
  },

  // === HUD STAT ICONS ===
  stat_clock: (g) => {
    px(g, 10, 3, 4, 2, '#f5c84c');
    circ(g, 12, 13, 7.5, '#d49a2a');
    circ(g, 12, 13, 5.8, '#f6ebd4');
    px(g, 11, 8, 2, 6, '#1a1418');
    px(g, 12, 12, 4, 2, '#c8242e');
  },

  stat_pearl: (g) => {
    circ(g, 12, 12, 7, '#28b8d8');
    circ(g, 12, 12, 5.5, '#6cf4ff');
    px(g, 9, 8, 3, 3, '#ffffff');
    px(g, 17, 5, 2, 2, '#ffe875');
  },

  stat_kills: (g) => {
    // Crisp white skull icon (classic Survivors kill counter!)
    circ(g, 12, 10, 6.5, '#f2ede4');
    px(g, 8, 15, 8, 4, '#e0d8cc');
    px(g, 9, 17, 1, 2, '#1a1216');
    px(g, 12, 17, 1, 2, '#1a1216');
    px(g, 14, 17, 1, 2, '#1a1216');
    // Eye sockets & nose
    px(g, 8, 9, 3, 3, '#1a1216');
    px(g, 13, 9, 3, 3, '#1a1216');
    px(g, 11, 13, 2, 2, '#1a1216');
  },
};

export function getIconUrl(id) {
  if (_cache.has(id)) return _cache.get(id);
  const fn = ICONS[id] || ICONS.coin;
  const url = makeIcon(fn);
  _cache.set(id, url);
  return url;
}

export function iconImgHtml(id, cls = 'px-ico', alt = '') {
  return `<img class="${cls}" src="${getIconUrl(id)}" alt="${alt || id}" />`;
}
