/**
 * Rise of the Red Dragon 2 — Game Data, Heroes, Weapons, Passives, Enemies, Waves & Boss Tuning.
 * All spatial units are in 3D world units (1 unit ≈ 26 legacy px; island radius = 42 units).
 */

export const SPRITE_KEYS = [
  'liwei', 'chung', 'zhang', 'hua', 'feng',
  'blackfang', 'blackfang_p2', 'guo', 'serpent',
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
  { id: 'cutthroat', sprite: 'cutthroat', name: 'Cutthroat',      hp: 18,   spd: 2.75, dmg: 7,  r: 0.60, h: 2.25, xp: 1 },
  { id: 'marine',    sprite: 'marine',    name: 'Qing Marine',    hp: 34,   spd: 3.25, dmg: 12, r: 0.62, h: 2.30, xp: 2 },
  { id: 'mutineer',  sprite: 'mutineer',  name: 'Mutineer',       hp: 96,   spd: 2.25, dmg: 17, r: 0.72, h: 2.55, xp: 4 },
  { id: 'jiangshi',  sprite: 'jiangshi',  name: 'Jiangshi',       hp: 56,   spd: 3.70, dmg: 14, r: 0.62, h: 2.35, xp: 3, hop: true },
  { id: 'spirit',    sprite: 'spirit',    name: 'Drowned Spirit', hp: 24,   spd: 4.35, dmg: 11, r: 0.56, h: 2.25, xp: 2, drift: true },
  { id: 'archer',    sprite: 'archer',    name: 'Qing Archer',    hp: 28,   spd: 2.85, dmg: 11, r: 0.58, h: 2.28, xp: 3, ranged: { range: 13.5, cd: 2.7, speed: 11.5 } },
  { id: 'corsair',   sprite: 'corsair',   name: 'Mad Corsair',    hp: 68,   spd: 2.55, dmg: 16, r: 0.68, h: 2.40, xp: 4, charges: true },
  { id: 'serpent',   sprite: 'serpent',   name: 'Sea Serpent',    hp: 440,  spd: 3.15, dmg: 20, r: 1.05, h: 3.15, xp: 14, elite: true },
  { id: 'guo',       sprite: 'guo',       name: 'Commander Guo',  hp: 2800, spd: 3.20, dmg: 24, r: 1.25, h: 3.55, xp: 40, miniBoss: true },
  { id: 'blackfang', sprite: 'blackfang', name: 'Black Fang',     hp: 11500, spd: 3.35, dmg: 30, r: 1.55, h: 4.25, xp: 0, boss: true },
];

// Spawn pool per minute (0..7)
export const WAVES = [
  [0, 0, 0, 4],           // 0:00 — Cutthroats & stray Drowned Spirits
  [0, 1, 4, 5],           // 1:00 — Qing Marines & Archers join
  [1, 3, 5, 0, 4],        // 2:00 — Jiangshi & mixed Qing patrols
  [1, 3, 6, 5, 2],        // 3:00 — Mad Corsairs & Mutineers arrive
  [2, 3, 4, 5, 6],        // 4:00 — Commander Guo + full dusk assault
  [2, 3, 4, 6, 1, 5],     // 5:00 — Moonlit undead surge
  [2, 3, 4, 6, 5],        // 6:00 — Final gauntlet before Black Fang
  [2, 3, 4, 6, 5],        // 7:00 — Typhoon Boss Arena
];

export const ANNOUNCE = [
  { t: 2,   txt: "Black Fang's cutthroats emerge from the cove mist", boss: false },
  { t: 60,  txt: 'The Qing Navy lands upon Dragon’s Cove', boss: false },
  { t: 95,  txt: 'Qing Archers nock their arrows — keep moving!', boss: false },
  { t: 135, txt: 'A Sea Serpent coils out of the reef!', boss: false },
  { t: 180, txt: 'Crimson Dusk — Jiangshi rise along the shore', boss: false },
  { t: 210, txt: 'Mad Corsairs howl — watch for their red charge!', boss: false },
  { t: 240, txt: '郭統領 — COMMANDER GUO OF THE QING IMPERIAL NAVY', boss: true },
  { t: 345, txt: 'Moonlit Reef — the mutiny gathers its strongest', boss: false },
  { t: 420, txt: '黑牙 — THE SEA GOES STILL · BLACK FANG HAS COME', boss: true },
];

export const BAL = {
  miniBossAt: 240,        // 4:00 — Commander Guo!
  bossAt: 420,            // 7:00 — Black Fang Typhoon Arena!
  eliteEvery: 120,        // Sea Serpent elites at 2:00, 5:30
  bossPhase2At: 0.50,
  arenaR: 23.5,           // Clean unobstructed central storm-altar arena inside the 36u cove!
  arenaDot: 8,
  bossSpawnDist: 14.0,
  bossPowerCd: 4.0,
  bossWindup: 1.05,
  bossSlamR: 8.6,
  bossSlamDmg: 26,
  bossCannonN: 14,
  bossCannonDmg: 15,
  bossCannonSpd: 10.2,
  bossVortexR: 13.5,
  bossVortexCoreR: 4.8,
  bossVortexWindup: 1.55,
  bossVortexDmg: 36,
  bossBroadsideTime: 3.1,
  bossBroadsideSpin: 1.12,
  bossBroadsideSpokes: 5,
  bossBroadsideRate: 0.14,
  bossBroadsideSpd: 9.2,
  bossBroadsideDmg: 12,
  bossMortarN: 4,
  bossMortarR: 4.6,
  bossMortarDmg: 26,
  bossSweepSpd: 10.5,
  bossSweepDmg: 22,
  bossBeamWindup: 1.30,
  bossBeamTime: 4.0,
  bossBeamArc: 1.95,
  bossBeamLen: 30.0,
  bossBeamHalfW: 1.55,
  bossBeamDmg: 20,
  bossSpiralTime: 3.0,
  bossSpiralSpin: 1.65,
  bossSpiralSpokes: 6,
  bossSpiralRate: 0.17,
  maxEnemies: 150,
  spawnBase: 1.15,
  spawnGrowth: 0.016,
  hpGrowth: 0.20,
  maxWeapons: 4,
  maxPassives: 4,
  weaponMax: 8,
  passiveMax: 5,
};

export function xpNext(lvl) {
  return Math.floor(4 + lvl * 2.8 + Math.pow(lvl, 1.52));
}
