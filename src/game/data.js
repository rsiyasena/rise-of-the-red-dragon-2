/**
 * Rise of the Red Dragon 2 — Game Data, Heroes, Weapons, Passives, Enemies, Waves & Boss Tuning.
 * All spatial units are in 3D world units (1 unit ≈ 26 legacy px; island radius = 42 units).
 */

export const SPRITE_KEYS = [
  'liwei', 'chung', 'zhang', 'hua', 'feng',
  'blackfang', 'blackfang_p2', 'guo', 'leviathan', 'ironclad', 'serpent',
  'cutthroat', 'marine', 'archer', 'mutineer', 'corsair', 'jiangshi', 'spirit',
];

export const HEROES = [
  {
    id: 'liwei',
    name: 'Li Wei',
    zh: '李威',
    title: 'Orphan of the Tide',
    desc: '"The river spirits chose this one." Agile wave-caller with sweeping reach.',
    color: '#3fd8c8',
    weapon: 'tide',
    hp: 65,
    speed: 7.4,
    bonus: { areaMul: 1.16, speedMul: 1.04 },
    note: '+16% area · swift stride',
  },
  {
    id: 'chung',
    name: 'Madam Chung',
    zh: '鄭夫人',
    title: 'Captain of the Red Dragon',
    desc: '"The sea obeys those who do not beg." Her crimson dao cleaves every debt.',
    color: '#e53e48',
    weapon: 'sword',
    hp: 72,
    speed: 6.8,
    bonus: { dmgMul: 1.20, critAdd: 0.06 },
    note: '+20% damage · +6% crit',
  },
  {
    id: 'zhang',
    name: 'Old Zhang',
    zh: '老張',
    title: 'The Old Sea Wolf',
    desc: '"Powder, patience, and a short memory." Forty winters before the mast.',
    color: '#9aa8b8',
    weapon: 'cannon',
    hp: 90,
    speed: 6.2,
    bonus: { armor: 2.5, dmgMul: 1.08 },
    note: '+2.5 armor · ironclad',
  },
  {
    id: 'hua',
    name: 'Lady Yan',
    zh: '燕娘',
    title: 'Fire-Caller of Min',
    desc: '"Everything burns, given courtesy." Blazing charm-caster of the southern coves.',
    color: '#f28438',
    weapon: 'fire',
    hp: 64,
    speed: 7.0,
    bonus: { cdMul: 0.86 },
    note: '−14% cooldowns',
  },
  {
    id: 'feng',
    name: 'Master Feng',
    zh: '風師',
    title: 'Wind Mystic of Penglai',
    desc: '"Strike like the monsoon; leave only spray." Gale-master of the outer isles.',
    color: '#7ef2c8',
    weapon: 'wind',
    hp: 64,
    speed: 7.6,
    bonus: { speedMul: 1.08, pierceAdd: 1 },
    note: '+8% speed · +1 pierce',
  },
];

export const WEAPONS = {
  tide: {
    ch: '潮',
    name: 'Tide Whip',
    kind: 'arc',
    sfx: 'tide_whip',
    color: 0x4ef2ea,
    desc: 'A glowing crescent of seawater lashes where you stride.',
    up: 'Wider wave, heavier knockback & fiercer tide.',
    stats: (l) => ({
      dmg: 14 + 7 * l,
      cd: 0.96 * Math.pow(0.94, l - 1),
      range: 4.4 + 0.42 * l,
      arc: 1.85 + 0.1 * l,
      kb: 5.5,
    }),
  },
  sword: {
    ch: '劍',
    name: 'Dragon Sword',
    kind: 'sweep',
    sfx: 'dragon_sword',
    color: 0xff4652,
    desc: 'Madam Chung’s crimson arc of tempered steel.',
    up: 'Broader crimson sweep; cuts deeper into the horde.',
    stats: (l) => ({
      dmg: 18 + 8 * l,
      cd: 1.24 * Math.pow(0.93, l - 1),
      range: 3.9 + 0.34 * l,
      arc: Math.PI * (1.1 + 0.1 * l),
      kb: 4.0,
    }),
  },
  cannon: {
    ch: '炮',
    name: 'Iron Cannon',
    kind: 'shot',
    sfx: 'cannon_fire',
    color: 0xff9c38,
    desc: 'A naval iron shot that punches clean through pirate ranks.',
    up: 'Heavier iron ball; pierces more foes with explosive shock.',
    stats: (l) => ({
      dmg: 28 + 10 * l,
      cd: 1.58 * Math.pow(0.92, l - 1),
      speed: 22.0,
      pierce: 2 + Math.ceil(l / 2),
      r: 0.45 + 0.05 * l,
      kb: 7.5,
    }),
  },
  fire: {
    ch: '符',
    name: 'Fire Talisman',
    kind: 'bomb',
    sfx: 'fire_talisman',
    color: 0xff6b22,
    desc: 'A blazing paper charm that erupts into scorching ground fire.',
    up: 'Larger inferno blast; flames linger and sear longer.',
    stats: (l) => ({
      dmg: 24 + 9 * l,
      cd: 2.25 * Math.pow(0.93, l - 1),
      r: 3.0 + 0.36 * l,
      dps: 11 + 4 * l,
      burn: 2.6 + 0.18 * l,
      range: 11.5,
    }),
  },
  wind: {
    ch: '風',
    name: 'Wind Blades',
    kind: 'fan',
    sfx: 'wind_blade',
    color: 0x98ffe8,
    desc: 'Coastal gale art — a razor fan of cutting wind.',
    up: 'Additional air blades join the slashing fan.',
    stats: (l) => ({
      dmg: 11 + 5.5 * l,
      cd: 0.90 * Math.pow(0.93, l - 1),
      n: 2 + Math.ceil(l / 2.5),
      speed: 20.5,
      pierce: 1 + Math.floor(l / 3),
      r: 0.38,
    }),
  },
  storm: {
    ch: '雷',
    name: 'Storm Call',
    kind: 'storm',
    sfx: 'storm_thunder',
    color: 0x8ef2ff,
    desc: 'Call down jagged typhoon lightning upon surrounding foes.',
    up: 'More bolts strike from the heavens with thunderous shock.',
    stats: (l) => ({
      dmg: 32 + 14 * l,
      cd: 2.85 * Math.pow(0.91, l - 1),
      n: 1 + Math.ceil(l / 2),
      radius: 16.0,
      splash: 2.2,
    }),
  },
  jade: {
    ch: '玉',
    name: 'Jade Charms',
    kind: 'orbit',
    sfx: 'heal_chime',
    color: 0x4effa6,
    desc: 'Blessed emerald talismans orbit you, warding off the dead.',
    up: 'Another jade charm joins the protective ring.',
    stats: (l) => ({
      dmg: 11 + 5 * l,
      n: 1 + l,
      radius: 3.1 + 0.22 * l,
      rot: 2.8 + 0.2 * l,
      tick: 0.45,
      r: 0.55,
      kb: 4.5,
    }),
  },
  serpent: {
    ch: '蛇',
    name: 'River Serpent',
    kind: 'homing',
    sfx: 'serpent_cast',
    color: 0x3ce8ff,
    desc: 'A glowing delta spirit weaves and hunts through the horde.',
    up: 'Longer spirit hunt with deeper fangs and swifter pursuit.',
    stats: (l) => ({
      dmg: 16 + 7 * l,
      cd: 2.0 * Math.pow(0.93, l - 1),
      speed: 13.5,
      pierce: 4 + l,
      life: 4.2,
      turn: 4.8,
      r: 0.48,
    }),
  },
};

export const WEAPON_IDS = Object.keys(WEAPONS);

export const PASSIVES = {
  legs:    { ch: '速', name: 'Sea Legs',       desc: 'Move +9% faster & shorter Sea Dash cooldown per rank.', apply: (s, l) => { s.speedMul += 0.09 * l; s.dashCdMul *= Math.pow(0.92, l); } },
  code:    { ch: '典', name: "Pirate's Code",  desc: 'Gain +15% Pearl XP per rank.',                          apply: (s, l) => { s.xpMul += 0.15 * l; } },
  scale:   { ch: '鱗', name: 'Dragon Scale',   desc: '+1.5 armor per rank.',                                  apply: (s, l) => { s.armor += 1.5 * l; } },
  coin:    { ch: '錢', name: 'Lucky Coin',     desc: 'Pearls magnetize from +30% further & +4% crit.',        apply: (s, l) => { s.pickupMul += 0.30 * l; s.crit += 0.04 * l; } },
  tonic:   { ch: '蔘', name: 'Ginseng Tonic',  desc: '+14 max health and steady mending per rank.',           apply: (s, l) => { s.maxhpAdd += 14 * l; s.regen += 0.65 * l; } },
  powder:  { ch: '爆', name: 'Black Powder',   desc: 'All weapon damage +12% per rank.',                      apply: (s, l) => { s.dmgMul += 0.12 * l; } },
  fan:     { ch: '扇', name: 'Silk Fan',       desc: 'Weapon area & reach +10% per rank.',                    apply: (s, l) => { s.areaMul += 0.10 * l; } },
  compass: { ch: '羅', name: 'Luopan Compass', desc: 'Weapons strike 7% faster per rank.',                    apply: (s, l) => { s.cdMul *= Math.pow(0.93, l); } },
};

export const PASSIVE_IDS = Object.keys(PASSIVES);

export const ENEMIES = [
  { id: 'cutthroat', sprite: 'cutthroat', name: 'Cutthroat',      hp: 18,    spd: 2.75, dmg: 7,  r: 0.60, h: 2.25, xp: 1 },
  { id: 'marine',    sprite: 'marine',    name: 'Qing Marine',    hp: 34,    spd: 3.25, dmg: 12, r: 0.62, h: 2.30, xp: 2 },
  { id: 'mutineer',  sprite: 'mutineer',  name: 'Mutineer',       hp: 96,    spd: 2.25, dmg: 17, r: 0.72, h: 2.55, xp: 4 },
  { id: 'jiangshi',  sprite: 'jiangshi',  name: 'Jiangshi',       hp: 56,    spd: 3.70, dmg: 14, r: 0.62, h: 2.35, xp: 3, hop: true },
  { id: 'spirit',    sprite: 'spirit',    name: 'Drowned Spirit', hp: 24,    spd: 4.35, dmg: 11, r: 0.56, h: 2.25, xp: 2, drift: true },
  { id: 'archer',    sprite: 'archer',    name: 'Qing Archer',    hp: 28,    spd: 2.85, dmg: 11, r: 0.58, h: 2.28, xp: 3, ranged: { range: 13.5, cd: 2.7, speed: 11.5 } },
  { id: 'corsair',   sprite: 'corsair',   name: 'Mad Corsair',    hp: 68,    spd: 2.55, dmg: 16, r: 0.68, h: 2.40, xp: 4, charges: true },
  { id: 'serpent',   sprite: 'serpent',   name: 'Sea Serpent',    hp: 460,   spd: 3.15, dmg: 20, r: 1.05, h: 3.35, xp: 14, elite: true },
  // 4 Colossal Boss Encounters across the 50-minute South China Sea Voyage!
  {
    id: 'guo', sprite: 'guo', name: 'Commander Guo',
    titleZh: '郭統領 · COMMANDER GUO', sub: 'QING IMPERIAL ADMIRAL', duelLabel: 'IMPERIAL SIEGE',
    hp: 4200, spd: 3.25, dmg: 26, r: 1.55, h: 5.20, xp: 50,
    miniBoss: true, bossKind: 'guo', ringHex: 0xffb838, auraHex: 0xffa832, mood: 1,
  },
  {
    id: 'leviathan', sprite: 'leviathan', name: 'Ao-Qing, Reef Leviathan',
    titleZh: '敖青 · REEF LEVIATHAN', sub: 'SOVEREIGN OF THE DEEP', duelLabel: 'EMERALD MAELSTROM',
    hp: 9400, spd: 3.55, dmg: 30, r: 1.90, h: 6.40, xp: 80,
    miniBoss: true, bossKind: 'leviathan', ringHex: 0x26ffd8, auraHex: 0x26ffd8, mood: 4, drift: true,
  },
  {
    id: 'ironclad', sprite: 'ironclad', name: 'General Yin, Blood-Moon Ironclad',
    titleZh: '陰將軍 · GENERAL YIN', sub: 'BLOOD-MOON IRONCLAD', duelLabel: 'BLOOD-MOON ECLIPSE',
    hp: 15800, spd: 3.45, dmg: 34, r: 1.75, h: 6.00, xp: 120,
    miniBoss: true, bossKind: 'ironclad', ringHex: 0xff2848, auraHex: 0xff2848, mood: 5,
  },
  {
    id: 'blackfang', sprite: 'blackfang', name: 'Black Fang',
    titleZh: '黑牙 · BLACK FANG', sub: 'PHASE I · PIRATE LORD', duelLabel: 'TYPHOON ABYSS',
    hp: 26000, spd: 3.45, dmg: 38, r: 2.15, h: 7.00, hPhase2: 8.00, xp: 0,
    boss: true, bossKind: 'blackfang', ringHex: 0xc855ff, auraHex: 0xb24cff, mood: 3,
  },
];

// Spawn pools escalating across a 15-minute run (indexed by Math.floor(t / 90) = every 1:30)
export const WAVES = [
  [0, 0, 0, 4],           // 00:00 — Cutthroats & stray Drowned Spirits
  [0, 1, 4, 5],           // 01:30 — Qing Marines & Archers join
  [1, 3, 5, 0, 4],        // 03:00 — Jiangshi & Commander Guo's vanguard
  [1, 3, 6, 5, 2],        // 04:30 — Mad Corsairs & Mutineers arrive
  [2, 3, 4, 5, 6],        // 06:00 — Rising Emerald Maelstrom
  [2, 3, 4, 6, 1, 5],     // 07:30 — Deep Reef Surge (Reef Leviathan)
  [2, 3, 6, 5, 4],        // 09:00 — Moonlit Undead Tide
  [3, 6, 2, 5, 4],        // 10:30 — Blood-Moon Sunken Fleet (General Yin)
  [2, 3, 6, 5, 4, 6],     // 12:00 — Tempest Gauntlet
  [2, 3, 6, 5, 3, 6],     // 13:30 — Eye of the Red Dragon
  [2, 3, 4, 6, 5],        // 15:00 — Black Fang Typhoon Arena
];

export const ANNOUNCE = [
  { t: 2,   txt: "Cutthroats emerge from the Dragon's Cove mist", boss: false },
  { t: 65,  txt: 'The Qing Imperial Navy lands upon the shore', boss: false },
  { t: 120, txt: 'Qing Archers nock their arrows — keep moving!', boss: false },
  { t: 170, txt: 'Crimson Dusk — Jiangshi rise along the reef', boss: false },
  { t: 210, txt: '郭統領 — COMMANDER GUO SOUNDS THE IMPERIAL HORN!', boss: true },
  { t: 340, txt: 'The sea glows emerald — currents twist around Dragon’s Cove', boss: false },
  { t: 450, txt: '敖青 — THE REEF LEVIATHAN RISES FROM THE ABYSS!', boss: true },
  { t: 580, txt: 'A crimson eclipse bleeds across the South China Sea...', boss: false },
  { t: 675, txt: '陰將軍 — GENERAL YIN MARCHES FROM THE SUNKEN FLEET!', boss: true },
  { t: 810, txt: 'The wind howls black and violet — the final storm gathers!', boss: false },
  { t: 900, txt: '黑牙 — THE SEA GOES STILL · BLACK FANG HAS COME', boss: true },
];

export const BAL = {
  guoAt: 210,             // 03:30 — Boss 1: Commander Guo (Qing Siege)
  leviathanAt: 450,       // 07:30 — Boss 2: Ao-Qing, Reef Leviathan (Emerald Maelstrom)
  ironcladAt: 675,        // 11:15 — Boss 3: General Yin, Blood-Moon Ironclad (Crimson Eclipse)
  bossAt: 900,            // 15:00 — Final Boss: Black Fang Typhoon Abyss (2 Phases!)
  miniBossAt: 210,
  eliteEvery: 120,        // Sea Serpent elites every 2:00
  bossPhase2At: 0.50,
  arenaR: 25.0,           // Grand unobstructed central storm-altar arena!
  arenaDot: 8,
  bossSpawnDist: 15.0,
  bossPowerCd: 3.8,
  bossWindup: 1.05,
  bossSlamR: 9.2,
  bossSlamDmg: 28,
  bossCannonN: 14,
  bossCannonDmg: 15,
  bossCannonSpd: 10.4,
  bossVortexR: 14.0,
  bossVortexCoreR: 5.0,
  bossVortexWindup: 1.50,
  bossVortexDmg: 36,
  bossBroadsideTime: 3.0,
  bossBroadsideSpin: 1.15,
  bossBroadsideSpokes: 5,
  bossBroadsideRate: 0.14,
  bossBroadsideSpd: 9.4,
  bossBroadsideDmg: 12,
  bossMortarN: 5,
  bossMortarR: 4.8,
  bossMortarDmg: 26,
  bossSweepSpd: 10.8,
  bossSweepDmg: 22,
  bossBeamWindup: 1.35,
  bossBeamTime: 4.2,
  bossBeamArc: 1.95,
  bossBeamLen: 32.0,
  bossBeamHalfW: 1.70,
  bossBeamDmg: 22,
  bossSpiralTime: 3.0,
  bossSpiralSpin: 1.65,
  bossSpiralSpokes: 6,
  bossSpiralRate: 0.17,
  maxEnemies: 150,
  spawnBase: 1.15,
  spawnGrowth: 0.011,
  hpGrowth: 0.16,
  maxWeapons: 4,
  maxPassives: 4,
  weaponMax: 8,
  passiveMax: 5,
};

export function xpNext(lvl) {
  return Math.floor(4 + lvl * 2.8 + Math.pow(lvl, 1.52));
}
