'use strict';
/*
  EXPLODED UNIVERSE v2 — by Chris and Adam
  Zero-dependency Node HTTP + WebSocket + WebRTC signalling server.
  Run:  node server.js        (serves index.html next to this file)
  Env:  PORT, ADMIN_CODE, DATA_FILE
*/
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const DEFAULT_CODE = '201645';
const ADMIN_CODE = String(process.env.ADMIN_CODE || DEFAULT_CODE);
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const HTML_FILE = fs.existsSync(path.join(__dirname, 'index.html'))
  ? path.join(__dirname, 'index.html')
  : path.join(process.cwd(), 'index.html');
const TICK = 50;
const DT = TICK / 1000;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OWNER = 'chris2016';
const VOICE_MAX = 8;

/* ============================ GAME DATA ============================ */
const TIERS = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic', 'Divine', 'Secret'];
// [id, name, emoji, tier, power, price, currency(c=coins d=drapkins x=not for sale)]
const PETS = [
  ['chick', 'Chick', '🐥', 'Common', 2, 50],
  ['cat', 'Cat', '🐱', 'Common', 4, 120],
  ['dog', 'Dog', '🐶', 'Common', 6, 200],
  ['otter', 'River Otter', '🦦', 'Common', 7, 260],
  ['bunny', 'Bunny', '🐰', 'Common', 8, 320],
  ['duck', 'Duck', '🦆', 'Common', 10, 450],
  ['fox', 'Fox', '🦊', 'Rare', 14, 700],
  ['wolf', 'Wolf', '🐺', 'Rare', 20, 1200],
  ['panda', 'Panda', '🐼', 'Rare', 26, 2000],
  ['owl', 'Night Owl', '🦉', 'Rare', 30, 2600],
  ['cub', 'Lion Cub', '🦁', 'Rare', 34, 3200],
  ['frog', 'Pond Frog', '🐸', 'Rare', 40, 4200],
  ['unicorn', 'Unicorn', '🦄', 'Epic', 60, 8000],
  ['eagle', 'Thunder Eagle', '🦅', 'Epic', 85, 14000],
  ['croc', 'Swamp Croc', '🐊', 'Epic', 100, 18000],
  ['shark', 'Land Shark', '🦈', 'Epic', 125, 26000],
  ['tiger', 'Tiger', '🐯', 'Epic', 160, 42000],
  ['dragon', 'Dragon', '🐲', 'Legendary', 260, 40, 'd'],
  ['kraken', 'Kraken', '🐙', 'Legendary', 380, 70, 'd'],
  ['phoenix', 'Phoenix', '🔥', 'Legendary', 520, 110, 'd'],
  ['mammoth', 'Mammoth', '🦣', 'Legendary', 700, 160, 'd'],
  ['bear', 'Frost Bear', '🐻‍❄️', 'Legendary', 820, 190, 'd'],
  ['alien', 'Alien', '👽', 'Mythic', 1100, 300, 'd'],
  ['mecha', 'Mecha Guardian', '🤖', 'Mythic', 1600, 450, 'd'],
  ['genie', 'Pocket Genie', '🧞', 'Mythic', 2000, 560, 'd'],
  ['trex', 'T-Rex', '🦖', 'Mythic', 2400, 700, 'd'],
  ['angel', 'Archangel', '😇', 'Divine', 4000, 1500, 'd'],
  ['stag', 'Starlight Stag', '🦌', 'Divine', 5200, 2000, 'd'],
  ['whale', 'Cosmic Whale', '🐋', 'Divine', 6500, 2500, 'd'],
  ['bean', 'Brainrot Bean', '🫘', 'Secret', 15000, 0, 'x'],
  ['cube', 'Glitch Cube', '🧊', 'Secret', 26000, 0, 'x'],
  ['goose', 'Golden Swan', '🦢', 'Secret', 40000, 0, 'x'],
  ['pixel', 'Arcade Sprite', '🕹️', 'Secret', 60000, 0, 'x']
].map(a => ({ id: a[0], n: a[1], e: a[2], tier: a[3], p: a[4], price: a[5], cur: a[6] || 'c' }));

const TRAIT = {
  chick: 'regen', cat: 'crit', dog: 'guard', otter: 'xp', bunny: 'haste', duck: 'coin',
  fox: 'crit', wolf: 'ls', panda: 'guard', owl: 'xp', cub: 'haste', frog: 'regen',
  unicorn: 'ult', eagle: 'crit', croc: 'guard', shark: 'ls', tiger: 'haste',
  dragon: 'crit', kraken: 'ls', phoenix: 'regen', mammoth: 'guard', bear: 'guard',
  alien: 'ult', mecha: 'guard', genie: 'coin', trex: 'ls',
  angel: 'regen', stag: 'ult', whale: 'xp', bean: 'crit', cube: 'haste', goose: 'coin', pixel: 'ult'
};
for (const p of PETS) { p.tr = TRAIT[p.id] || 'crit'; p.tv = 0.012 * (TIERS.indexOf(p.tier) + 1); }
function petById(id) { return PETS.find(p => p.id === id) || null; }

const REALMS = [
  { id: 0, n: 'Verdant Hollow', e: '🌿', hue: 130, tag: 'Where every swamp has a king.' },
  { id: 1, n: 'Cinder Wastes', e: '🔥', hue: 18, tag: 'The sand is glass. The wind is fire.' },
  { id: 2, n: 'Frostbite Reach', e: '❄️', hue: 195, tag: 'Silence, snow, and something awake beneath it.' },
  { id: 3, n: 'Static City', e: '🌆', hue: 300, tag: 'Neon rain. Hostile machines.' },
  { id: 4, n: 'Gloomspire', e: '🦇', hue: 265, tag: 'A tower of unquiet dead.' },
  { id: 5, n: 'The Exploded Core', e: '💥', hue: 45, tag: 'Where the universe went off.' }
];

// [id, name, emoji, title, attack kit, realm, hue offset]
const BD = [
  ['gloop', 'Mossback Gloop', '🟢', 'The Gelatinous Gatekeeper', 'strike,strike,heal', 0, 0],
  ['grimtooth', 'Grimtooth the Chief', '👺', 'Warlord of Scrap Hollow', 'strike,slam', 0, 15],
  ['regent', 'Boneclatter Regent', '💀', 'Rattler of the Crypt', 'strike,barrage,summon', 0, -20],
  ['tadwick', 'Tadwick the Bog Emperor', '🐸', 'Croaker of the Murk', 'strike,poison,slam', 0, 25],
  ['blob', 'Glutton Blob', '🫠', 'Devourer of Snacks', 'strike,drain,heal', 0, -35],
  ['verdana', 'Verdana, Heart of the Hollow', '🌳', 'The Grove Remembers', 'barrage,nova,poison,summon', 0, 40],
  ['stinger', 'Dune Stinger', '🦂', 'Sting of the Dunes', 'strike,barrage,poison', 1, 0],
  ['ashkhet', 'Pharaoh Ashkhet', '🏺', 'Sandbound Sovereign', 'slam,summon,curse', 1, 20],
  ['cerberon', 'Cerberon', '🐺', 'Hound of the Caldera', 'barrage,burn,slam', 1, -15],
  ['djinn', 'Mirage Djinn', '🧞', 'Lord of Hollow Wishes', 'curse,nova,strike', 1, 30],
  ['obsidian', 'Obsidian Colossus', '🗿', 'Wall of Black Glass', 'slam,slam,nova', 1, -30],
  ['vexalor', 'Vexalor the Infernowyrm', '🐉', 'Inferno of Caldera Peak', 'burn,nova,barrage,slam', 1, 45],
  ['pippa', 'Pippa Flurry', '☃️', 'The Snowglobe Menace', 'strike,freeze,barrage', 2, 0],
  ['yeti', 'Warden Yeti', '🐻‍❄️', 'Warden of White Silence', 'slam,freeze,strike', 2, 18],
  ['brrgus', 'Admiral Brrgus', '🐧', 'Admiral of the Frost', 'freeze,nova,poison', 2, -18],
  ['leviathan', 'Glacial Leviathan', '🐋', 'The Sleeper Beneath', 'nova,slam,drain', 2, 28],
  ['wraith', 'Winter Wraith', '👻', 'Harvester of Last Breaths', 'drain,curse,barrage', 2, -32],
  ['sylvaine', 'Queen Sylvaine', '🥶', 'Sovereign of Absolute Zero', 'freeze,nova,barrage,summon', 2, 42],
  ['rex', 'Rustbucket Rex', '🤖', 'Janitor of the Grid', 'strike,barrage,slam', 3, 0],
  ['dash', 'Dash the Neon Bandit', '🦝', 'Bandit of Neon Alley', 'barrage,freeze,summon', 3, 22],
  ['hydra', 'Overclock Hydra', '🐍', 'Seven Heads, Zero Patience', 'barrage,drain,nova', 3, -22],
  ['strobe', 'Phantom DJ Strobe', '🎧', 'Lord of the Midnight Rave', 'nova,curse,burn', 3, 32],
  ['chrome', 'Chrome Colossus', '🦾', 'Steel Judgment', 'slam,nova,barrage', 3, -28],
  ['algo', 'The Algorithm', '🧠', 'Architect of the Feed', 'barrage,nova,freeze,drain,summon,curse', 3, 44],
  ['sovereign', 'The Crypt Sovereign', '⚰️', 'Lord of Unquiet Graves', 'summon,curse,drain', 4, 0],
  ['lilith', 'Countess Lilith', '🧛', 'Vampire of the Spire', 'drain,barrage,curse', 4, 16],
  ['mordrath', 'Mordrath the Ruinous', '🧙', 'Archmage of Ruin', 'burn,nova,curse,freeze', 4, -16],
  ['reaper', 'The Shadow Reaper', '☠️', 'Harvester of Souls', 'slam,drain,nova,curse', 4, 30],
  ['masque', 'The Hollow Masquerade', '🎭', 'Face Behind the Faces', 'barrage,summon,curse,nova', 4, -30],
  ['eye', 'Eye of the Spire', '👁️', 'It Sees You Back', 'nova,nova,drain,freeze', 4, 44],
  ['nova', 'Supernova Sprite', '🌟', 'Spark That Shattered Worlds', 'barrage,nova,burn', 5, 0],
  ['ringer', 'Ringbearer Quasar', '🪐', 'Warden of the Orbit', 'slam,nova,freeze,summon', 5, 18],
  ['mammoth', 'Meteor Mammoth', '☄️', 'Rockfall Titan', 'slam,slam,nova,burn', 5, -18],
  ['devourer', 'Cosmic Devourer', '👾', 'Eater of Galaxies', 'drain,nova,curse,barrage', 5, 30],
  ['unbothered', 'Chris the Unbothered', '🧔', 'Master of Zero Stress', 'slam,nova,curse,barrage,poison,freeze', 5, -30],
  ['king', 'BRAINROT KING', '👑', 'Final Ruler of the Exploded Universe', 'slam,nova,barrage,freeze,drain,curse,burn,poison,summon,heal', 5, 44],
  ['architects', 'Chris & Adam, The Architects', '🛠️', 'They Built This. They Can Break It.', 'slam,nova,barrage,freeze,drain,curse,burn,poison,summon,heal,nova', 5, 0]
];

function dropTiers(i) {
  if (i < 3) return ['Common'];
  if (i < 6) return ['Common', 'Rare'];
  if (i < 10) return ['Rare', 'Epic'];
  if (i < 14) return ['Epic', 'Legendary'];
  if (i < 18) return ['Legendary', 'Mythic'];
  if (i < 26) return ['Mythic', 'Divine'];
  if (i < 30) return ['Divine'];
  return ['Divine', 'Secret'];
}

const BOSSES = BD.map((b, i) => ({
  idx: i,
  id: b[0],
  n: b[1],
  e: b[2],
  sub: b[3],
  atk: b[4].split(','),
  realm: b[5],
  hue: (REALMS[b[5]].hue + b[6] + 360) % 360,
  hp: Math.round(220 * Math.pow(1.38, i)),
  dmg: Math.round(9 * Math.pow(1.12, i)),
  rate: Math.max(1.0, 2.6 - i * 0.04),
  coin: Math.round(55 * Math.pow(1.42, i)),
  xp: Math.round(45 * Math.pow(1.38, i)),
  drop: dropTiers(i),
  chance: i >= 30 ? 0.5 : 0.35,
  big: i % 6 === 5 || i === 36
}));
const LAST = BOSSES.length - 1;
const MAIN_END = 35;

const ATK = {
  strike: { tele: 1.0, m: 1.0, par: true, l: 'STRIKE' },
  slam: { tele: 1.5, m: 2.0, par: true, stun: 0.8, l: 'SLAM' },
  barrage: { tele: 0.9, m: 0.55, par: true, hits: 3, l: 'BARRAGE' },
  nova: { tele: 1.7, m: 1.5, par: false, aoe: true, l: 'NOVA' },
  poison: { tele: 1.1, m: 0.6, par: true, dot: 'pois', l: 'VENOM' },
  burn: { tele: 1.1, m: 0.6, par: true, dot: 'burn', l: 'INFERNO' },
  drain: { tele: 1.2, m: 1.0, par: true, drain: true, l: 'LIFE DRAIN' },
  curse: { tele: 1.2, m: 0.4, par: false, curse: 6, l: 'HEX' },
  freeze: { tele: 1.3, m: 0.7, par: false, stun: 1.3, l: 'FLASH FREEZE' },
  summon: { tele: 1.4, none: true, l: 'SUMMON' },
  heal: { tele: 1.5, none: true, l: 'REGROW' }
};

const SKILLS = [
  { id: 'power', n: 'Power Strike', e: '💥', lvl: 1, cd: 5, d: '4.5x damage to target' },
  { id: 'heal', n: 'Heal', e: '💚', lvl: 1, cd: 12, d: 'Restore 45% HP' },
  { id: 'shield', n: 'Barrier', e: '🛡️', lvl: 1, cd: 11, d: 'Absorb 40% max HP of damage for 6s' },
  { id: 'fireball', n: 'Fireball', e: '🔥', lvl: 3, cd: 7, d: '3.2x AoE + burn' },
  { id: 'lightning', n: 'Lightning', e: '⚡', lvl: 5, cd: 8, d: '3.8x shock damage' },
  { id: 'chain', n: 'Chain Bolt', e: '⛓️', lvl: 7, cd: 9, d: '2.6x to up to 3 enemies' },
  { id: 'freeze', n: 'Freeze', e: '🧊', lvl: 9, cd: 13, d: 'Stuns all enemies 3s' },
  { id: 'poison', n: 'Venom', e: '☠️', lvl: 11, cd: 9, d: '2.4x + heavy poison' },
  { id: 'cleanse', n: 'Cleanse', e: '🌀', lvl: 13, cd: 12, d: 'Purge debuffs, +20% HP, brief dodge' },
  { id: 'lifesteal', n: 'Vampire Bite', e: '🧛', lvl: 15, cd: 10, d: '4x damage, heal 50% of it' },
  { id: 'rage', n: 'Rage', e: '😡', lvl: 17, cd: 16, d: 'Double damage for 8s' },
  { id: 'phase', n: 'Phase Shift', e: '💨', lvl: 19, cd: 14, d: 'Invulnerable for 2s' },
  { id: 'frenzy', n: 'Pet Frenzy', e: '🐾', lvl: 21, cd: 18, d: '5x pet burst damage' },
  { id: 'execute', n: 'Executioner', e: '🗡️', lvl: 24, cd: 15, d: '6x dmg, 15x vs enemies under 25% HP' },
  { id: 'meteor', n: 'Meteor', e: '☄️', lvl: 28, cd: 22, d: '12x damage to ALL enemies' },
  { id: 'overdrive', n: 'Overdrive', e: '⚙️', lvl: 32, cd: 24, d: 'Attack twice as fast for 10s' }
];
const SK = Object.fromEntries(SKILLS.map(s => [s.id, s]));

const QUESTS = [
  { k: 'kills', n: 3, coins: 250, drap: 1, txt: 'Defeat 3 bosses' },
  { k: 'wins', n: 2, coins: 300, drap: 2, txt: 'Win 2 PvP matches' },
  { k: 'eggs', n: 3, coins: 200, drap: 3, txt: 'Open 3 mystery eggs' },
  { k: 'parries', n: 10, coins: 300, drap: 2, txt: 'Parry 10 attacks' }
];

const RELICS = [
  { id: 'blade', n: 'Edge of Ruin', e: '🗡️', rar: 'Common', w: 20, d: '+12% damage per level', fx: (m, L) => { m.dmg += 0.12 * L; } },
  { id: 'heart', n: 'Titan Heart', e: '❤️‍🔥', rar: 'Common', w: 20, d: '+15% max HP per level', fx: (m, L) => { m.hp += 0.15 * L; } },
  { id: 'clover', n: 'Lucky Clover', e: '🍀', rar: 'Common', w: 18, d: '+6% crit chance per level', fx: (m, L) => { m.crit += 0.06 * L; } },
  { id: 'boots', n: 'Windstep Boots', e: '👟', rar: 'Common', w: 18, d: '+20% stamina regen per level', fx: (m, L) => { m.stamR += 0.2 * L; } },
  { id: 'magnet', n: 'Coin Magnet', e: '🧲', rar: 'Common', w: 16, d: '+15% coins per level', fx: (m, L) => { m.coin += 0.15 * L; } },
  { id: 'sage', n: "Sage's Eye", e: '🧿', rar: 'Common', w: 16, d: '+15% XP per level', fx: (m, L) => { m.xp += 0.15 * L; } },
  { id: 'fang', n: 'Vampire Fang', e: '🦷', rar: 'Rare', w: 10, d: '+3% lifesteal per level', fx: (m, L) => { m.ls += 0.03 * L; } },
  { id: 'tome', n: 'Tome of Haste', e: '📖', rar: 'Rare', w: 10, d: '-7% skill cooldowns per level', fx: (m, L) => { m.cdr += 0.07 * L; } },
  { id: 'aegis', n: 'Aegis Plate', e: '🪖', rar: 'Rare', w: 10, d: '-6% damage taken per level', fx: (m, L) => { m.dr += 0.06 * L; } },
  { id: 'thorns', n: 'Thorn Mantle', e: '🌵', rar: 'Epic', w: 6, d: 'Reflect 15% of damage taken per level', fx: (m, L) => { m.thorns += 0.15 * L; } },
  { id: 'bomb', n: 'Starcore', e: '💫', rar: 'Epic', w: 6, d: '+20% ultimate charge per level', fx: (m, L) => { m.ult += 0.2 * L; m.ultStart += 8 * L; } },
  { id: 'feather', n: 'Phoenix Feather', e: '🪶', rar: 'Legendary', w: 3, d: 'Revive once per fight at 30% +10%/level HP', fx: (m, L) => { m.revive = Math.max(m.revive, 0.2 + 0.1 * L); } }
];
const RELIC = Object.fromEntries(RELICS.map(r => [r.id, r]));

const BLESSINGS = [
  { id: 'might', n: 'Might', e: '💪', d: '+25% damage', fx: m => { m.dmg += 0.25; } },
  { id: 'vigor', n: 'Vigor', e: '❤️', d: '+20% max HP and heal 20%', fx: m => { m.hp += 0.2; }, heal: 0.2 },
  { id: 'eagle', n: 'Eagle Eye', e: '🎯', d: '+12% crit chance', fx: m => { m.crit += 0.12; } },
  { id: 'leech', n: 'Leech', e: '🩸', d: '+6% lifesteal', fx: m => { m.ls += 0.06; } },
  { id: 'swift', n: 'Swiftness', e: '💨', d: '+35% stamina regen', fx: m => { m.stamR += 0.35; } },
  { id: 'focus', n: 'Focus', e: '⏳', d: '-15% skill cooldowns', fx: m => { m.cdr += 0.15; } },
  { id: 'bulwark', n: 'Bulwark', e: '🛡️', d: '-12% damage taken', fx: m => { m.dr += 0.12; } },
  { id: 'ember', n: 'Ember Rebirth', e: '🔥', d: 'Revive once at 40% HP', fx: m => { m.revive = Math.max(m.revive, 0.4); } },
  { id: 'charge', n: 'Overcharge', e: '⚡', d: '+25% ult gain, ult starts at 50', fx: m => { m.ult += 0.25; }, ult: 50 },
  { id: 'thorn', n: 'Thorns', e: '🌵', d: 'Reflect 20% of damage taken', fx: m => { m.thorns += 0.2; } },
  { id: 'greed', n: 'Greed', e: '💰', d: '+30% coins this run', fx: m => { m.coin += 0.3; } },
  { id: 'mend', n: 'Mending Light', e: '💚', d: 'Heal 45% HP now', fx: () => {}, heal: 0.45 }
];
const BL = Object.fromEntries(BLESSINGS.map(b => [b.id, b]));

const MUT = {
  swift: { n: 'Swift', e: '💨', d: 'Enemies attack 30% faster' },
  titan: { n: 'Titan', e: '🗿', d: 'Enemy HP x1.5' },
  brutal: { n: 'Brutal', e: '🩸', d: 'Enemy damage x1.35' },
  frail: { n: 'Frail', e: '🥀', d: 'Your max HP -30%' },
  hex: { n: 'Hexed', e: '🔮', d: 'Skill cooldowns +40%' },
  swarm: { n: 'Swarm', e: '🐝', d: 'Minions keep arriving' },
  vampiric: { n: 'Vampiric', e: '🧛', d: 'Enemies heal when they hit you' },
  bloodmoon: { n: 'Blood Moon', e: '🌕', d: 'Boss starts enraged' }
};
const MUT_IDS = Object.keys(MUT);
const DIFF = [
  { n: 'Normal', hp: 1, dmg: 1, tele: 1, rew: 1, mut: 0 },
  { n: 'Hard', hp: 1.8, dmg: 1.4, tele: 0.85, rew: 1.7, mut: 1 },
  { n: 'Nightmare', hp: 3.2, dmg: 2.0, tele: 0.7, rew: 3.2, mut: 2 }
];

const EVENTS = {
  happyhour: { label: '🎉 Happy Hour (2x coins & XP)', m: { coins: 2, xp: 2 } },
  x2coins: { label: '🪙 2x Coins', m: { coins: 2 } },
  x5coins: { label: '🪙 5x Coins', m: { coins: 5 } },
  x2xp: { label: '⭐ 2x XP', m: { xp: 2 } },
  halfprice: { label: '🏷️ Half-price shop', m: { shop: 0.5 } },
  bigdmg: { label: '💪 2x Player Damage', m: { dmg: 2 } },
  bossweak: { label: '🥀 Weak Bosses (half HP)', m: { bhp: 0.5 } },
  hardmode: { label: '💀 Bosses hit 50% harder', m: { bdmg: 1.5 } }
};
const AVATARS = [['🧙', 1], ['🥷', 3], ['🦸', 6], ['🧛', 10], ['🤺', 14], ['👸', 18], ['🧝', 24], ['🤴', 30], ['🧑‍🚀', 40], ['🦹', 50], ['🐲', 65], ['👑', 80]];

const ACH = [
  { id: 'first', n: 'First Blood', d: 'Defeat a boss', t: u => u.kills >= 1, c: 100, dr: 1 },
  { id: 'hunter', n: 'Hunter', d: 'Defeat 25 bosses', t: u => u.kills >= 25, c: 800, dr: 3 },
  { id: 'slayer', n: 'Boss Slayer', d: 'Defeat 100 bosses', t: u => u.kills >= 100, c: 5000, dr: 10 },
  { id: 'duelist', n: 'Duelist', d: 'Win 5 PvP matches', t: u => u.wins >= 5, c: 500, dr: 2 },
  { id: 'champ', n: 'Arena Champion', d: 'Win 25 PvP matches', t: u => u.wins >= 25, c: 4000, dr: 8 },
  { id: 'coll10', n: 'Collector', d: 'Own 10 different pets', t: u => Object.keys(u.pets).length >= 10, c: 800, dr: 3 },
  { id: 'coll25', n: 'Zookeeper', d: 'Own 25 different pets', t: u => Object.keys(u.pets).length >= 25, c: 8000, dr: 15 },
  { id: 'parry10', n: 'Sharp Reflexes', d: 'Parry 10 attacks', t: u => u.st.parries >= 10, c: 300, dr: 2 },
  { id: 'parry100', n: 'Untouchable', d: 'Parry 100 attacks', t: u => u.st.parries >= 100, c: 3000, dr: 8 },
  { id: 'dodge50', n: 'Matrix Mode', d: 'Dodge 50 attacks', t: u => u.st.dodges >= 50, c: 1000, dr: 3 },
  { id: 'combo25', n: 'Combo Maniac', d: 'Reach a 25 combo', t: u => u.st.maxCombo >= 25, c: 800, dr: 3 },
  { id: 'crit100', n: 'Critical Mass', d: 'Land 100 crits', t: u => u.st.crits >= 100, c: 1500, dr: 4 },
  { id: 'tower10', n: 'Tower Climber', d: 'Reach Tower floor 10', t: u => u.tb >= 10, c: 1000, dr: 4 },
  { id: 'tower25', n: 'Sky Piercer', d: 'Reach Tower floor 25', t: u => u.tb >= 25, c: 6000, dr: 12 },
  { id: 'tower50', n: 'Heaven Breaker', d: 'Reach Tower floor 50', t: u => u.tb >= 50, c: 30000, dr: 30 },
  { id: 'horde10', n: 'Survivor', d: 'Survive 10 Horde waves', t: u => u.hb >= 10, c: 1000, dr: 4 },
  { id: 'horde25', n: 'Unkillable', d: 'Survive 25 Horde waves', t: u => u.hb >= 25, c: 8000, dr: 15 },
  { id: 'rush', n: 'Rush Hour', d: 'Win a Boss Rush', t: u => u.st.rush >= 1, c: 2500, dr: 6 },
  { id: 'egg20', n: 'Egg Hunter', d: 'Hatch 20 eggs', t: u => u.st.eggs >= 20, c: 800, dr: 3 },
  { id: 'fuse5', n: 'Mad Scientist', d: 'Fuse 5 times', t: u => u.st.fuses >= 5, c: 800, dr: 3 },
  { id: 'lvl20', n: 'Rising Star', d: 'Reach level 20', t: u => u.level >= 20 || u.stars > 0, c: 1500, dr: 5 },
  { id: 'lvl50', n: 'Conqueror', d: 'Reach level 50', t: u => u.level >= 50 || u.stars > 0, c: 12000, dr: 20 },
  { id: 'star1', n: 'Reborn', d: 'Rebirth for the first time', t: u => u.stars >= 1, c: 5000, dr: 15 },
  { id: 'realm1', n: 'Hollow Cleared', d: 'Beat Verdana', t: u => u.stage > 5, c: 600, dr: 3 },
  { id: 'realm3', n: 'Cyber Punk', d: 'Beat The Algorithm', t: u => u.stage > 23, c: 12000, dr: 15 },
  { id: 'king', n: 'Regicide', d: 'Defeat the BRAINROT KING', t: u => u.stage > MAIN_END, c: 50000, dr: 40 },
  { id: 'flawless', n: 'Flawless', d: 'Beat a boss without being hit', t: u => u.st.flawless >= 1, c: 1500, dr: 5 },
  { id: 'daily', n: 'Daily Grinder', d: 'Clear a Daily Challenge', t: u => u.st.daily >= 1, c: 1200, dr: 5 },
  { id: 'nightmare', n: 'Nightmare Fuel', d: 'Beat any boss on Nightmare', t: u => Object.values(u.bd || {}).some(v => v >= 2), c: 10000, dr: 20 }
];

const activeEvents = [];
function evMult(k) {
  let m = 1;
  for (const e of activeEvents) {
    const ev = EVENTS[e.name];
    if (ev && ev.m && ev.m[k]) m *= ev.m[k];
  }
  return m;
}

/* ============================ UTILS ============================ */
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function key(n) { return String(n || '').toLowerCase().trim(); }
function needXp(l) { return 100 * l; }
function today() { return new Date().toDateString(); }
function clampN(v, lo, hi) {
  const num = Number(v);
  const clean = Number.isFinite(num) ? Math.trunc(num) : 0;
  return Math.min(hi, Math.max(lo, clean));
}
function clampF(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function weighted(items, wf) {
  let total = 0;
  for (const it of items) total += wf(it);
  let r = Math.random() * total;
  for (const it of items) { r -= wf(it); if (r <= 0) return it; }
  return items[items.length - 1];
}
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function seeded(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function sha(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }

function weaponDmg(u) {
  return Math.round((8 + u.weapon * 6 + u.level * 2) * (1 + 0.15 * (u.stars || 0)) * evMult('dmg'));
}
function upgCost(u) { return Math.round(50 * Math.pow(1.4, u.weapon)); }
function petMult(u, id) {
  return (1 + 0.1 * Math.min(9, (u.pets[id] || 1) - 1)) * (u.sh && u.sh[id] ? 1.5 : 1);
}
function petPower(u) {
  let total = 0;
  for (const id of (u.equip || [])) {
    const p = petById(id);
    if (p && u.pets[id]) total += p.p * petMult(u, id);
  }
  return Math.round(total);
}
function skillOK(u, id) {
  return Boolean(SK[id]) && (u.level >= SK[id].lvl || u.allSkills || u.admin);
}
function titleOf(u) {
  if (key(u.name) === OWNER && u.creator) return 'Creator & Supreme Admin';
  if (u.admin) return 'Admin';
  if (u.stars >= 5) return 'Eternal';
  if (u.stage > MAIN_END) return 'Universe Breaker';
  if (u.level >= 50) return 'Universe Conqueror';
  if (u.tb >= 25) return 'Sky Piercer';
  if (u.kills >= 50) return 'Boss Slayer';
  if (u.kills >= 15) return 'Hunter';
  if (u.wins >= 10) return 'Duelist';
  if (u.level >= 5) return 'Star Fighter';
  return 'Space Cadet';
}
function price(p) { return Math.max(1, Math.ceil(p.price * evMult('shop'))); }
function addXp(u, n) {
  u.xp += n;
  let g = 0;
  while (u.xp >= needXp(u.level) && u.level < 999) { u.xp -= needXp(u.level); u.level += 1; u.sp += 1; g += 1; }
  return g;
}
function traitVal(u, p) { return p.tv * (u.sh && u.sh[p.id] ? 1.5 : 1) * (1 + 0.03 * Math.min(9, (u.pets[p.id] || 1) - 1)); }

function calcMods(u) {
  const m = { dmg: 0, hp: 0, crit: 0, ls: 0, stamR: 0, cdr: 0, coin: 0, xp: 0, dr: 0, revive: 0, ult: 0, ultStart: 0, thorns: 0, regen: 0, haste: 0 };
  for (const id of (u.rl || [])) {
    const L = (u.relics || {})[id] || 0;
    if (L && RELIC[id]) RELIC[id].fx(m, L);
  }
  for (const id of (u.equip || [])) {
    const p = petById(id);
    if (!p || !u.pets[id]) continue;
    const v = traitVal(u, p);
    if (p.tr === 'crit') m.crit += v;
    else if (p.tr === 'regen') m.regen += v * 0.3;
    else if (p.tr === 'ls') m.ls += v * 0.6;
    else if (p.tr === 'guard') m.dr += v;
    else if (p.tr === 'coin') m.coin += v * 4;
    else if (p.tr === 'xp') m.xp += v * 4;
    else if (p.tr === 'haste') m.haste += v * 0.5;
    else if (p.tr === 'ult') m.ult += v * 5;
  }
  m.coin += 0.1 * (u.stars || 0);
  m.dr = clampF(m.dr, 0, 0.6);
  m.ls = clampF(m.ls, 0, 0.5);
  m.crit = clampF(m.crit, 0, 0.75);
  m.cdr = clampF(m.cdr, 0, 0.5);
  m.haste = clampF(m.haste, 0, 0.16);
  return m;
}

/* ============================ DATABASE ============================ */
const DB = { users: Object.create(null), bans: [], mutes: [], tempbans: {}, motd: '', tokens: {} };

function ensureUser(u) {
  const defaults = {
    coins: 150, drapkins: 5, pets: {}, sh: {}, equip: [], weapon: 0, level: 1, xp: 0, sp: 0, sl: {},
    kills: 0, wins: 0, losses: 0, stage: 0, mmr: 1000, tb: 0, hb: 0, stars: 0,
    friends: [], pending: [], admin: false, creator: false, lastDaily: '', streak: 0, allSkills: false,
    lastSeen: 0, lastWheel: '', lastChallenge: '', av: '🧙', relics: {}, rl: [], ach: [], bd: {}, bk: {},
    st: { crits: 0, parries: 0, dodges: 0, maxCombo: 0, eggs: 0, fuses: 0, rush: 0, flawless: 0, daily: 0, ults: 0, dmg: 0 },
    q: { d: '', kills: 0, wins: 0, eggs: 0, parries: 0, claimed: [false, false, false, false] }
  };
  for (const k in defaults) {
    if (u[k] === undefined) u[k] = JSON.parse(JSON.stringify(defaults[k]));
  }
  for (const k in defaults.st) if (typeof u.st[k] !== 'number') u.st[k] = 0;
  if (!u.q || typeof u.q !== 'object' || u.q.d !== today()) {
    u.q = { d: today(), kills: 0, wins: 0, eggs: 0, parries: 0, claimed: [false, false, false, false] };
  }
  if (typeof u.q.parries !== 'number') u.q.parries = 0;
  while (u.q.claimed.length < QUESTS.length) u.q.claimed.push(false);
  if (u.creator && key(u.name) === OWNER) grantAll(u);
  return u;
}

function grantAll(u) {
  u.admin = true;
  u.allSkills = true;
  u.coins = Math.max(u.coins, 999999999);
  u.drapkins = Math.max(u.drapkins, 99999999);
  u.level = Math.max(u.level, 99);
  u.weapon = Math.max(u.weapon, 50);
  for (const p of PETS) u.pets[p.id] = Math.max(u.pets[p.id] || 0, 5);
  for (const r of RELICS) u.relics[r.id] = Math.max(u.relics[r.id] || 0, 5);
  u.equip = ['pixel', 'goose', 'cube'];
  if (!u.rl.length) u.rl = ['blade', 'feather'];
  u.stage = Math.max(u.stage, LAST);
}

try {
  if (fs.existsSync(DATA_FILE)) {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (raw && raw.users) {
      for (const k in raw.users) {
        if (Object.prototype.hasOwnProperty.call(raw.users, k)) {
          const u = raw.users[k];
          if (key(u.name) === OWNER && u.creator === undefined) u.creator = true; // legacy owner account
          DB.users[k] = ensureUser(u);
        }
      }
    }
    DB.bans = Array.isArray(raw.bans) ? raw.bans : [];
    DB.mutes = Array.isArray(raw.mutes) ? raw.mutes : [];
    DB.tempbans = raw.tempbans && typeof raw.tempbans === 'object' ? raw.tempbans : {};
    DB.motd = typeof raw.motd === 'string' ? raw.motd : '';
    DB.tokens = raw.tokens && typeof raw.tokens === 'object' ? raw.tokens : {};
  }
} catch (err) {
  console.warn('Starting with fresh data store:', err.message);
}

let saveTimer = null;
function saveNow() {
  try {
    const tmp = DATA_FILE + '.tmp';
    const now = Date.now();
    for (const h in DB.tokens) if (DB.tokens[h].exp < now) delete DB.tokens[h];
    fs.writeFileSync(tmp, JSON.stringify(DB));
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) {
    console.error('Save failed:', err.message);
  }
}
function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; saveNow(); }, 800);
}
process.on('SIGINT', () => { saveNow(); process.exit(0); });
process.on('SIGTERM', () => { saveNow(); process.exit(0); });
setInterval(saveNow, 60000).unref();

function find(n) { return DB.users[key(n)] || null; }
function hashPw(pw, salt) { return crypto.scryptSync(String(pw), salt, 32).toString('hex'); }
function checkPw(u, pw) {
  if (!u || !u.salt || !u.hash) return false;
  const a = Buffer.from(hashPw(pw, u.salt), 'hex');
  const b = Buffer.from(u.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function newUser(name, pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return ensureUser({ name, salt, hash: hashPw(pw, salt), created: Date.now() });
}
function codeOK(code) {
  const a = crypto.createHash('sha256').update(String(code || '').slice(0, 64)).digest();
  const b = crypto.createHash('sha256').update(ADMIN_CODE).digest();
  return crypto.timingSafeEqual(a, b);
}
function clampUser(u) {
  u.coins = clampN(u.coins, 0, 1e12);
  u.drapkins = clampN(u.drapkins, 0, 1e9);
  u.level = clampN(u.level, 1, 999);
  u.weapon = clampN(u.weapon, 0, 999);
  u.xp = clampN(u.xp, 0, 1e12);
  u.sp = clampN(u.sp, 0, 1e6);
  u.kills = clampN(u.kills, 0, 1e9);
  u.wins = clampN(u.wins, 0, 1e9);
  u.losses = clampN(u.losses, 0, 1e9);
  u.stage = clampN(u.stage, 0, LAST);
  u.mmr = clampN(u.mmr, 0, 9999);
}
function profile(u) {
  return {
    name: u.name, av: u.av, coins: u.coins, drapkins: u.drapkins, pets: u.pets, sh: u.sh, equip: u.equip,
    weapon: u.weapon, level: u.level, xp: u.xp, need: needXp(u.level), sp: u.sp, sl: u.sl,
    kills: u.kills, wins: u.wins, losses: u.losses, stage: u.stage, mmr: u.mmr, tb: u.tb, hb: u.hb, stars: u.stars,
    friends: u.friends, pending: u.pending, admin: u.admin, lastDaily: u.lastDaily, streak: u.streak,
    wdmg: weaponDmg(u), pp: petPower(u), upg: upgCost(u),
    sk: SKILLS.filter(s => skillOK(u, s.id)).map(s => s.id),
    q: u.q, wheelOk: u.lastWheel !== today(), dailyOk: u.lastDaily !== today(), chOk: u.lastChallenge !== today(),
    title: titleOf(u), shopM: evMult('shop'), relics: u.relics, rl: u.rl, ach: u.ach, bd: u.bd, bk: u.bk, st: u.st,
    mods: calcMods(u)
  };
}

/* ============================ ACHIEVEMENTS + EDITING ============================ */
function checkAch(u) {
  const got = [];
  for (const a of ACH) {
    if (!u.ach.includes(a.id) && a.t(u)) {
      u.ach.push(a.id);
      u.coins += a.c;
      u.drapkins += a.dr;
      got.push({ id: a.id, n: a.n, c: a.c, dr: a.dr });
    }
  }
  return got;
}
function editUser(u, fn) {
  fn(u);
  clampUser(u);
  const got = checkAch(u);
  clampUser(u);
  saveSoon();
  const c = online.get(key(u.name));
  if (c) {
    sendMe(c);
    if (got.length) c.send({ t: 'ach', list: got });
  }
}

/* ============================ POLLS ============================ */
let currentPoll = null;
let pollSeq = 0;
function serializePoll() {
  if (!currentPoll) return null;
  return {
    id: currentPoll.id,
    question: currentPoll.question,
    by: currentPoll.by,
    options: currentPoll.options,
    counts: currentPoll.options.map((_, idx) => {
      let c = 0;
      for (const v of currentPoll.votes.values()) if (v === idx) c++;
      return c;
    }),
    total: currentPoll.votes.size
  };
}

/* ============================ WEBSOCKET ============================ */
function buildFrame(op, payload) {
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x80 | op, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | op;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | op;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

const online = new Map();
const rooms = new Map();
const queues = { pvp1: [], pvp2: [], coop: [] };
const godSet = new Set();
const onehitSet = new Set();
const voiceUsers = new Set();
const loginFails = new Map();
const regLog = new Map();
const codeFails = new Map();
const chatHist = [];
let roomSeq = 0;
let chatLock = false;
let slowMode = 0;
let maintenance = false;

class Conn {
  constructor(socket, req) {
    this.s = socket;
    this.buf = Buffer.alloc(0);
    this.frag = [];
    this.user = null;
    this.room = null;
    this.queue = null;
    // true only for a direct loopback connection (no proxy headers) — i.e. the machine running the server
    this.local = !req.headers['x-forwarded-for'] && !req.headers['x-real-ip'] && /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '');
    this.ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?').split(',')[0].trim();
    this.where = 'play';
    this.count = 0;
    this.cT = Date.now();
    this.lastChat = 0;
    this.closed = false;

    if (typeof socket.setNoDelay === 'function') socket.setNoDelay(true);
    this.pingTimer = setInterval(() => {
      if (this.s.destroyed) return;
      try { this.s.write(buildFrame(9, Buffer.alloc(0))); } catch (_) { /* ignore */ }
    }, 25000);

    socket.on('data', d => this.onData(d));
    socket.on('close', () => this.onClose());
    socket.on('error', () => { /* ignore socket reset */ });
  }

  onData(d) {
    this.buf = Buffer.concat([this.buf, d]);
    if (this.buf.length > 1048576) { this.s.destroy(); return; }
    while (this.buf.length >= 2) {
      const b = this.buf;
      const op = b[0] & 15;
      const fin = Boolean(b[0] & 128);
      const masked = Boolean(b[1] & 128);
      let len = b[1] & 127;
      let off = 2;

      if (len === 126) {
        if (b.length < 4) return;
        len = b.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (b.length < 10) return;
        len = Number(b.readBigUInt64BE(2));
        off = 10;
      }

      if (len > 65536 || !masked) { this.s.destroy(); return; }
      if (b.length < off + 4 + len) return;

      const mask = b.subarray(off, off + 4);
      const payload = Buffer.from(b.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
      this.buf = b.subarray(off + 4 + len);

      if (op === 8) {
        try { this.s.end(buildFrame(8, Buffer.alloc(0))); } catch (_) { /* ignore */ }
        return;
      }
      if (op === 9) {
        try { this.s.write(buildFrame(10, payload)); } catch (_) { /* ignore */ }
        continue;
      }
      if (op === 10) continue;
      if (op === 1) this.frag = [payload];
      else if (op === 0) this.frag.push(payload);
      else continue;

      if (fin) {
        const text = Buffer.concat(this.frag).toString('utf8');
        this.frag = [];
        this.onMessage(text);
      }
    }
  }

  raw(str) {
    if (this.s.destroyed || this.s.writableLength > 2000000) return;
    try { this.s.write(buildFrame(1, Buffer.from(str, 'utf8'))); } catch (_) { /* ignore */ }
  }
  send(obj) { this.raw(JSON.stringify(obj)); }
  close() {
    try { this.s.end(buildFrame(8, Buffer.alloc(0))); } catch (_) { /* ignore */ }
    setTimeout(() => { if (!this.s.destroyed) this.s.destroy(); }, 200);
  }

  onMessage(text) {
    const now = Date.now();
    if (now - this.cT > 1000) { this.cT = now; this.count = 0; }
    this.count += 1;
    if (this.count > 90) { this.s.destroy(); return; }

    let m;
    try { m = JSON.parse(text); } catch (_) { return; }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;

    try {
      if (!this.user) {
        if (m.t === 'register' || m.t === 'login' || m.t === 'resume') H[m.t](this, m);
        return;
      }
      if (Object.prototype.hasOwnProperty.call(H, m.t) && !['register', 'login', 'resume'].includes(m.t)) {
        H[m.t](this, m);
      }
    } catch (err) {
      console.error('Handler error for', m.t, err.stack || err.message);
    }
  }

  onClose() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.pingTimer);
    leaveAll(this);
    if (this.user) {
      this.user.lastSeen = Date.now();
      const k = key(this.user.name);
      if (voiceUsers.delete(k)) all({ t: 'voice_leave', name: this.user.name });
      if (online.get(k) === this) {
        online.delete(k);
        broadcastOnline();
      }
    }
  }
}

/* ============================ HELPERS ============================ */
function sendMe(c) { if (c && c.user) c.send({ t: 'me', me: profile(c.user) }); }
function toast(c, text, kind) { if (c) c.send({ t: 'toast', text, kind: kind || '' }); }
function all(obj) {
  const s = JSON.stringify(obj);
  for (const c of online.values()) c.raw(s);
}
function onlineList() {
  return [...online.values()].filter(c => c.user).map(c => ({
    name: c.user.name,
    av: c.user.av,
    lv: c.user.level,
    where: c.room ? 'battle' : c.where,
    admin: c.user.admin,
    voice: voiceUsers.has(key(c.user.name)),
    title: titleOf(c.user)
  }));
}
function broadcastOnline() { all({ t: 'online', list: onlineList() }); }
function banned(k) {
  if (DB.bans.includes(k)) return 'This account is banned.';
  const until = DB.tempbans[k];
  if (until) {
    if (Date.now() < until) return 'Temporarily banned for ' + Math.ceil((until - Date.now()) / 60000) + ' more minute(s).';
    delete DB.tempbans[k];
  }
  return null;
}
function eventList() { return activeEvents.map(e => ({ name: e.name, label: EVENTS[e.name].label, until: e.until })); }

function issueToken(k) {
  const tok = crypto.randomBytes(24).toString('hex');
  DB.tokens[sha(tok)] = { k, exp: Date.now() + 30 * 86400000 };
  saveSoon();
  return tok;
}

function login(c, u) {
  // ADMIN_LOCAL=0 disables. Anyone logging in from the server's own machine (localhost) is always admin.
  if (c.local && process.env.ADMIN_LOCAL !== '0' && !u.admin) editUser(u, x => { grantAll(x); });
  const k = key(u.name);
  const old = online.get(k);
  if (old && old !== c) {
    old.send({ t: 'kicked', reason: 'You logged in somewhere else.' });
    leaveAll(old);
    online.delete(k);
    old.user = null;
    old.close();
  }
  c.user = u;
  online.set(k, c);
  u.lastSeen = Date.now();
  const tok = issueToken(k);

  c.send({
    t: 'welcome',
    me: profile(u),
    PETS, SKILLS, QUESTS, TIERS, RELICS: RELICS.map(r => ({ id: r.id, n: r.n, e: r.e, rar: r.rar, d: r.d })),
    ACH: ACH.map(a => ({ id: a.id, n: a.n, d: a.d, c: a.c, dr: a.dr })),
    REALMS, AVATARS, MUT, DIFF, BLESS: BLESSINGS.map(b => ({ id: b.id, n: b.n, e: b.e, d: b.d })),
    ATK: Object.fromEntries(Object.entries(ATK).map(([k2, v]) => [k2, { l: v.l, par: Boolean(v.par), tele: v.tele }])),
    BOSSES: BOSSES.map(b => ({
      idx: b.idx, id: b.id, n: b.n, e: b.e, sub: b.sub, hp: b.hp, dmg: b.dmg, coin: b.coin, xp: b.xp,
      drop: b.drop, realm: b.realm, hue: b.hue, atk: b.atk, big: b.big
    })),
    poll: serializePoll(),
    events: eventList(),
    daily: dailyInfo(),
    voice: [...voiceUsers],
    tok
  });
  c.send({ t: 'online', list: onlineList() });
  c.send({ t: 'chathist', list: chatHist.slice(-40) });
  broadcastOnline();
  if (DB.motd) c.send({ t: 'bc', text: DB.motd, from: 'MOTD' });
  if (k === OWNER && u.creator) toast(c, '👑 Welcome back, Creator! Full Admin & all pets/items unlocked.');
}
function ipBlocked(ip) {
  const f = loginFails.get(ip);
  return Boolean(f && f.n >= 8 && Date.now() - f.t < 60000);
}
function ipFail(ip) {
  const f = loginFails.get(ip);
  if (!f || Date.now() - f.t > 60000) loginFails.set(ip, { n: 1, t: Date.now() });
  else { f.n += 1; f.t = Date.now(); }
}
function addPet(u, id, n) {
  u.pets[id] = (u.pets[id] || 0) + (n || 1);
  if (u.pets[id] <= 0) {
    delete u.pets[id];
    delete u.sh[id];
    u.equip = u.equip.filter(x => x !== id);
  }
}
function giveRelic(u, id) {
  const cur = u.relics[id] || 0;
  if (cur >= 5) { u.drapkins += 6; return { id, up: false, dupe: true }; }
  u.relics[id] = cur + 1;
  return { id, up: cur > 0, lvl: cur + 1 };
}
function rollRelic() { return weighted(RELICS, r => r.w); }

function dailyInfo() {
  const rnd = seeded(hashStr(today()));
  const idx = Math.floor(rnd() * MAIN_END);
  const mods = [];
  while (mods.length < 2) { const m = MUT_IDS[Math.floor(rnd() * MUT_IDS.length)]; if (!mods.includes(m)) mods.push(m); }
  return { boss: idx, mods, date: today() };
}

/* ============================ ROOMS ============================ */
function leaveAll(c) {
  if (c.queue) {
    queues[c.queue] = queues[c.queue].filter(entry => entry.c !== c);
    c.queue = null;
  }
  if (c.room) {
    const r = c.room;
    c.room = null;
    const me = r.units.find(u => u.conn === c);
    if (me) { me.conn = null; me.left = true; if (r.pvp) me.hp = 0; else me.hp = 0; }
    const humans = r.units.filter(u => u.conn);
    if (r.pvp) {
      // remaining human on the team that has no one left wins
      if (me) {
        const stillTeam = r.units.some(u => u.team === me.team && u.hp > 0);
        if (!stillTeam) {
          for (const u of humans) u.conn.send({ t: 'over', win: true, msg: '🏆 Opponent forfeited! You win!', rew: {}, mode: r.mode });
          for (const u of humans) u.conn.room = null;
          rooms.delete(r.id);
          return;
        }
      }
    }
    if (!humans.length) rooms.delete(r.id);
  }
}

function broadcastRoom(r, ev) {
  const base = { t: 'state', u: r.units.map(serUnit), ev: ev || [], f: r.floor, w: r.wave, tm: Math.round(r.time * 10) / 10 };
  for (const u of r.units) {
    if (!u.conn) continue;
    base.you = {
      cd: Object.fromEntries(Object.entries(u.cd).map(([k, v]) => [k, Math.round(v * 10) / 10])),
      stam: Math.round(u.stam), ult: Math.round(u.ult), combo: u.combo, atkCd: Math.round(u.atkCd * 100) / 100, parryCd: Math.round(u.parryCd * 100) / 100, od: u.od > 0
    };
    u.conn.send(base);
  }
}
function serUnit(u) {
  return {
    id: u.id, name: u.name, e: u.e, team: u.team, k: u.kind,
    hp: Math.ceil(Math.max(0, u.hp)), max: u.max,
    bar: Math.round(u.barrier || 0),
    ult: u.kind === 'player' ? Math.round(u.ult) : 0,
    shield: u.inv > 0 ? 1 : 0, rage: u.rage > 0 ? 1 : 0, stun: u.stun > 0 ? Math.round(u.stun * 10) / 10 : 0,
    dodge: u.dodge > 0 ? 1 : 0, parry: u.parry > 0 ? 1 : 0, curse: u.curse > 0 ? 1 : 0,
    pois: u.pois > 0 ? 1 : 0, burn: u.burn > 0 ? 1 : 0,
    ph: u.ph || 1, pets: u.pets || [], hue: u.hue, big: u.big ? 1 : 0, bi: u.bossIdx, left: u.left ? 1 : 0,
    tele: u.tele ? { k: u.tele.k, t: Math.round(u.tele.t * 100) / 100, tot: u.tele.tot, tg: u.tele.tg, par: u.tele.par ? 1 : 0 } : null
  };
}
function serRoom(r, meId) {
  return {
    id: r.id, title: r.title, mode: r.mode, pvp: Boolean(r.pvp), realm: r.realm, bossIdx: r.bossIdx, diff: r.diff,
    mods: r.mods, floor: r.floor, wave: r.wave, enc: r.enc, you: meId, bl: r.units.find(u => u.id === meId)?.bl || []
  };
}
function sendRoom(r) {
  for (const u of r.units) {
    if (u.conn) u.conn.send({ t: 'room', room: serRoom(r, u.id), u: r.units.map(serUnit) });
  }
}

function mkPlayerUnit(c, team, r) {
  const u = c.user;
  const mods = calcMods(u);
  const mo = r && r.mods ? r.mods : [];
  const max = Math.round((120 + u.level * 22) * (1 + mods.hp) * (mo.includes('frail') ? 0.7 : 1) * evMult('php'));
  const cd = {};
  SKILLS.forEach(s => { cd[s.id] = 0; });
  return {
    id: 'u:' + key(u.name), kind: 'player', name: u.name, e: u.av || '🧙', team,
    hp: max, max, dmg: weaponDmg(u), pp: petPower(u),
    pets: u.equip.filter(id => u.pets[id]).map(id => { const p = petById(id); return p ? p.e : '🐾'; }),
    conn: c, cd, mods, bl: [], stam: 100, ult: Math.min(100, mods.ultStart), combo: 0, comboT: 0, atkCd: 0, parryCd: 0,
    dodge: 0, parry: 0, inv: 0, barrier: 0, barT: 0, rage: 0, stun: 0, curse: 0, pois: 0, poisD: 0, burn: 0, burnD: 0, od: 0,
    dotAcc: 0, dotT: 0, revived: false, taken: 0, dealt: 0, crit: 0, parried: 0, dodged: 0, acc: { coins: 0, xp: 0, pets: [], relics: [], lv: 0 },
    hurtCount: 0, ph: 1
  };
}

function mkBotUnit(refUser, team, label) {
  const pow = weaponDmg(refUser) + petPower(refUser);
  const max = Math.round((110 + refUser.level * 18) * evMult('php'));
  return {
    id: 'bot:' + (++roomSeq), kind: 'bot', name: label || 'Cyber Rival', e: '🤖', team, hp: max, max,
    dmg: 0, pp: 0, pow, pets: ['🤖'], conn: null, kit: ['strike', 'strike', 'barrage', 'slam'], rate: 1.7, t: 1.6,
    mods: { dr: 0, dmg: 0 }, stun: 0, inv: 0, dodge: 0, parry: 0, barrier: 0, rage: 0, curse: 0, pois: 0, poisD: 0, burn: 0, burnD: 0,
    dotAcc: 0, dotT: 0, tele: null, ph: 1, hue: 200
  };
}

function mkBoss(i, team, o) {
  const b = BOSSES[i] || BOSSES[0];
  const hp = Math.max(1, Math.round((o.hp != null ? o.hp : b.hp * (o.hpMul || 1)) * evMult('bhp')));
  const dmg = Math.max(1, Math.round((o.dmg != null ? o.dmg : b.dmg * (o.dmgMul || 1)) * evMult('bdmg')));
  const kit = b.atk.slice();
  return {
    id: 'boss:' + (++roomSeq), kind: 'boss', name: o.name || b.n, e: b.e, team, hp, max: hp, dmg,
    rate: b.rate * (o.rateMul || 1), t: 1.8, kit, bossIdx: i, hue: b.hue, big: b.big || o.elite,
    teleMul: o.teleMul || 1, vamp: Boolean(o.vamp), mods: { dr: 0, dmg: 0 }, stun: 0, inv: 0, dodge: 0, parry: 0, barrier: 0,
    rage: 0, curse: 0, pois: 0, poisD: 0, burn: 0, burnD: 0, dotAcc: 0, dotT: 0, tele: null, ph: o.enrage ? 3 : 1, elite: Boolean(o.elite)
  };
}

function mkMinion(boss, team, o) {
  const hp = Math.max(30, Math.round((o && o.hp) || boss.max * 0.05));
  const dmg = Math.max(1, Math.round((o && o.dmg) || boss.dmg * 0.35));
  const emos = ['👹', '🦇', '🕷️', '👻', '🐛', '💀', '🧟'];
  return {
    id: 'min:' + (++roomSeq), kind: 'minion', name: 'Minion', e: (o && o.e) || pick(emos), team, hp, max: hp, dmg,
    rate: 2.8, t: 1.5 + Math.random(), kit: ['strike'], mods: { dr: 0, dmg: 0 }, stun: 0, inv: 0, dodge: 0, parry: 0, barrier: 0,
    rage: 0, curse: 0, pois: 0, poisD: 0, burn: 0, burnD: 0, dotAcc: 0, dotT: 0, tele: null, ph: 1, hue: boss ? boss.hue : 0,
    teleMul: boss ? boss.teleMul : 1
  };
}

function baseRoom(mode, title, o) {
  return Object.assign({
    id: 'r_' + (++roomSeq), mode, title, units: [], over: false, time: 0, pause: null, ev: [], floor: 0, wave: 0, enc: 0,
    diff: 0, mods: [], realm: 0, bossIdx: 0, tickN: 0, swarmT: 12, rushList: null, hits: 0
  }, o || {});
}

function mutScale(r) {
  const m = { hp: 1, dmg: 1, rate: 1, vamp: false, enrage: false };
  if (r.mods.includes('titan')) m.hp *= 1.5;
  if (r.mods.includes('brutal')) m.dmg *= 1.35;
  if (r.mods.includes('swift')) m.rate *= 0.7;
  if (r.mods.includes('vampiric')) m.vamp = true;
  if (r.mods.includes('bloodmoon')) m.enrage = true;
  return m;
}

function rollMods(n, exclude) {
  const out = [];
  while (out.length < n) { const m = pick(MUT_IDS); if (!out.includes(m) && !(exclude || []).includes(m)) out.push(m); }
  return out;
}

// Build the enemy team for the room's current encounter
function spawnEncounter(r) {
  r.units = r.units.filter(u => u.team === 1);
  r.enc += 1;
  const D = DIFF[r.diff] || DIFF[0];
  const ms = mutScale(r);
  const players = r.units.filter(u => u.kind === 'player' && !u.left).length || 1;
  const coopMul = 1 + 0.9 * (players - 1);
  let enemies = [];
  if (r.mode === 'campaign' || r.mode === 'boss' || r.mode === 'coop' || r.mode === 'daily') {
    const idx = r.bossIdx;
    enemies.push(mkBoss(idx, 2, {
      hpMul: D.hp * ms.hp * (r.mode === 'coop' ? coopMul : 1), dmgMul: D.dmg * ms.dmg,
      rateMul: ms.rate, teleMul: D.tele, vamp: ms.vamp, enrage: ms.enrage
    }));
    r.realm = BOSSES[idx].realm;
    r.title = (r.mode === 'campaign' ? '🚀 Stage ' + (idx + 1) + ': ' : r.mode === 'coop' ? '🤝 Raid: ' : r.mode === 'daily' ? '📅 Daily: ' : '') + BOSSES[idx].e + ' ' + BOSSES[idx].n;
  } else if (r.mode === 'rush') {
    const idx = r.rushList[r.floor];
    r.bossIdx = idx;
    enemies.push(mkBoss(idx, 2, { hpMul: 0.9, dmgMul: 0.95, teleMul: 1 }));
    r.realm = BOSSES[idx].realm;
    r.title = '⚡ Boss Rush ' + (r.floor + 1) + '/' + r.rushList.length + ': ' + BOSSES[idx].n;
  } else if (r.mode === 'tower') {
    const f = r.floor;
    const idx = (f * 7) % LAST;
    const elite = f % 5 === 0;
    r.bossIdx = idx;
    enemies.push(mkBoss(idx, 2, {
      hp: Math.round(300 * Math.pow(1.12, f) * (elite ? 1.6 : 1)), dmg: Math.round(8 * Math.pow(1.06, f) * (elite ? 1.2 : 1)),
      rateMul: Math.max(0.65, 1 - f * 0.008), teleMul: Math.max(0.7, 1 - f * 0.005), elite, name: (elite ? 'Elite ' : '') + BOSSES[idx].n
    }));
    r.realm = BOSSES[idx].realm;
    r.title = '🗼 Floor ' + f + ': ' + BOSSES[idx].n;
  } else if (r.mode === 'horde') {
    const w = r.wave;
    const n = Math.min(8, 3 + Math.floor(w / 2));
    const hp = 60 * Math.pow(1.18, w);
    const dmg = 5 * Math.pow(1.1, w);
    const fake = { hue: REALMS[w % 6].hue, teleMul: Math.max(0.7, 1 - w * 0.01) };
    for (let i = 0; i < n; i++) enemies.push(mkMinion(fake, 2, { hp, dmg }));
    if (w % 5 === 0) {
      const idx = (w * 7) % LAST;
      enemies.unshift(mkBoss(idx, 2, { hp: 300 * Math.pow(1.12, w) * 0.7, dmg: 8 * Math.pow(1.06, w), rateMul: 0.9 }));
      r.bossIdx = idx;
    }
    r.realm = (Math.floor((w - 1) / 3)) % 6;
    r.title = '🌊 Horde — Wave ' + w;
  }
  r.units.push(...enemies);
  sendRoom(r);
}

function startRoom(mode, conns, o) {
  o = o || {};
  const r = baseRoom(mode, o.title || '', { diff: o.diff || 0, mods: o.mods || [], bossIdx: o.bossIdx || 0, rushList: o.rushList || null });
  r.floor = (mode === 'tower' || mode === 'rush') ? (mode === 'tower' ? 1 : 0) : 0;
  r.wave = mode === 'horde' ? 1 : 0;
  for (const c of conns) r.units.push(mkPlayerUnit(c, 1, r));
  rooms.set(r.id, r);
  for (const c of conns) { c.room = r; c.queue = null; }
  spawnEncounter(r);
  return r;
}

function startPvp(mode, p1, p2) {
  const r = baseRoom(mode, mode === 'pvp2' ? '⚔️ 2v2 Cosmic Arena' : '🥊 1v1 Cosmic Duel', { pvp: true, realm: 4 });
  r.units.push(mkPlayerUnit(p1, 1, r));
  if (mode === 'pvp2') r.units.push(mkBotUnit(p1.user, 1, 'Wingman AI'));
  if (p2) {
    r.units.push(mkPlayerUnit(p2, 2, r));
    if (mode === 'pvp2') r.units.push(mkBotUnit(p2.user, 2, 'Shadow AI'));
  } else {
    r.units.push(mkBotUnit(p1.user, 2, 'Arena Challenger'));
    if (mode === 'pvp2') r.units.push(mkBotUnit(p1.user, 2, 'Arena Defender'));
  }
  r.aiMatch = !p2;
  rooms.set(r.id, r);
  p1.room = r; p1.queue = null;
  if (p2) { p2.room = r; p2.queue = null; }
  sendRoom(r);
}

/* ============================ COMBAT ============================ */
function foesOf(r, u) { return r.units.filter(x => x.team !== u.team && x.hp > 0); }
function pvpBase(me, t) {
  const myPow = (me.dmg + me.pp) || 1;
  const tp = (t.kind === 'bot' ? t.pow : (t.dmg + t.pp)) || 1;
  const rel = clampF(myPow / tp, 0, 4);
  return t.max * 0.045 * clampF(0.6 + 0.4 * rel, 0.6, 1.8);
}

function afterDamage(r, t, src) {
  if (t.hp > 0 || t.dead) return;
  if (t.kind === 'player' && !t.revived && t.mods.revive > 0) {
    t.revived = true;
    t.hp = Math.round(t.max * t.mods.revive);
    t.inv = 2.5;
    t.pois = 0; t.burn = 0; t.stun = 0;
    r.ev.push({ type: 'revive', to: t.id });
    return;
  }
  t.dead = true;
  t.hp = 0;
  t.tele = null;
  r.ev.push({ type: 'die', to: t.id, from: src ? src.id : null });
}

// Applies damage to a unit through every defensive layer. Returns {res, val}
function hurt(r, t, amt, src, o) {
  o = o || {};
  if (t.hp <= 0) return { res: 'dead', val: 0 };
  if (t.kind === 'player' && godSet.has(key(t.name))) return { res: 'god', val: 0 };
  if (t.dodge > 0) {
    if (t.kind === 'player') { t.dodged += 1; if (t.conn) { t.conn.user.st.dodges += 1; } }
    return { res: 'dodge', val: 0 };
  }
  if (t.inv > 0) return { res: 'shield', val: 0 };
  if (t.parry > 0 && o.par !== false) {
    t.parry = 0;
    t.parryCd = 0.3;
    t.parried += 1;
    t.ult = Math.min(100, t.ult + 22);
    if (t.conn) { t.conn.user.st.parries += 1; t.conn.user.q.parries += 1; }
    if (src && src.hp > 0) {
      src.stun = Math.max(src.stun, src.kind === 'boss' ? 1.4 : 1.1);
      src.tele = null;
      src.burst = null;
      const counter = Math.max(1, Math.round(((t.dmg + t.pp) || 10) * 2 * (1 + t.mods.dmg) * (r.pvp ? 0 : 1)));
      if (!r.pvp) { src.hp -= counter; t.dealt += counter; r.ev.push({ type: 'counter', from: t.id, to: src.id, val: counter }); afterDamage(r, src, t); }
      else r.ev.push({ type: 'counter', from: t.id, to: src.id, val: 0 });
    }
    r.ev.push({ type: 'parry', to: t.id, from: src ? src.id : null });
    return { res: 'parry', val: 0 };
  }
  let dmg = amt * (1 - (t.mods.dr || 0));
  if (o.par === false && t.parry > 0) dmg *= 0.8;
  dmg = Math.max(1, dmg);
  if (t.barrier > 0) {
    const ab = Math.min(t.barrier, dmg);
    t.barrier -= ab;
    dmg -= ab;
  }
  dmg = Math.round(dmg);
  if (dmg > 0) {
    t.hp -= dmg;
    if (t.kind === 'player') {
      t.taken += dmg; t.hurtCount += 1; t.combo = 0; t.comboT = 0;
      t.ult = Math.min(100, t.ult + 2.5 * (1 + t.mods.ult));
      if (src && src.hp > 0 && t.mods.thorns > 0 && src.team !== t.team) {
        const th = Math.round(dmg * t.mods.thorns);
        if (th > 0) { src.hp -= th; t.dealt += th; r.ev.push({ type: 'thorn', from: t.id, to: src.id, val: th }); afterDamage(r, src, t); }
      }
    }
  }
  afterDamage(r, t, src);
  return { res: dmg > 0 ? 'hit' : 'shield', val: dmg };
}

function playerHit(r, me, t, mult, o) {
  o = o || {};
  const base = r.pvp ? pvpBase(me, t) : (me.dmg + me.pp);
  let d = base * mult * (1 + me.mods.dmg) * (1 + Math.min(me.combo, 40) * 0.025);
  if (me.rage > 0) d *= 2;
  if (me.curse > 0) d *= 0.7;
  const crit = Math.random() < 0.07 + me.mods.crit + (o.crit || 0);
  if (crit) d *= 2;
  d *= 0.93 + Math.random() * 0.14;
  if (onehitSet.has(key(me.name)) && !r.pvp) d = 999999999;
  if (o.execMul && t.hp / t.max < 0.25) d *= o.execMul;
  const res = hurt(r, t, Math.max(1, d), me, {});
  if (res.res === 'hit') {
    me.dealt += res.val;
    if (crit) { me.crit += 1; if (me.conn) me.conn.user.st.crits += 1; }
    if (me.mods.ls > 0) me.hp = Math.min(me.max, me.hp + Math.min(me.max * 0.06, res.val * me.mods.ls));
    if (o.heal) me.hp = Math.min(me.max, me.hp + res.val * o.heal);
  }
  r.ev.push({ type: o.type || 'atk', from: me.id, to: t.id, val: res.val, res: res.res, crit, sk: o.sk || null, aoe: Boolean(o.aoe) });
  return res;
}

function buildActs(c, m, r, me) {
  const enemies = foesOf(r, me);
  if (!enemies.length) return;
  const target = enemies.find(u => u.id === m.target) || enemies[0];
  const u = c.user;
  const rank = s => (u.sl[s] || 0);
  const comboHit = () => { me.combo += 1; me.comboT = 2.6; if (me.combo > u.st.maxCombo) u.st.maxCombo = me.combo; };
  const ultGain = v => { me.ult = Math.min(100, me.ult + v * (1 + me.mods.ult)); };

  if (m.a === 'atk') {
    if (me.atkCd > 0) return;
    const cdBase = me.od > 0 ? 0.22 : Math.max(0.2, 0.42 - me.mods.haste);
    me.atkCd = cdBase;
    const res = playerHit(r, me, target, 1, {});
    if (res.res === 'hit' || res.res === 'shield') comboHit();
    ultGain(3.2);
    return;
  }
  if (m.a === 'parry') {
    if (me.parryCd > 0 || me.parry > 0) return;
    me.parry = 0.38;
    me.parryCd = 1.0;
    r.ev.push({ type: 'parrywin', to: me.id });
    return;
  }
  if (m.a === 'dodge') {
    if (me.stam < 30 || me.dodge > 0) return;
    me.stam -= 30;
    me.dodge = 0.55;
    r.ev.push({ type: 'dodgeroll', to: me.id });
    return;
  }
  if (m.a === 'ult') {
    if (me.ult < 100) return;
    me.ult = 0;
    me.inv = Math.max(me.inv, 1.4);
    u.st.ults += 1;
    r.ev.push({ type: 'ultcast', from: me.id });
    for (const t of enemies) playerHit(r, me, t, r.pvp ? 5 : 14, { type: 'ult', sk: 'ult', aoe: true, crit: 0.3 });
    return;
  }
  if (m.a === 'skill') {
    const s = String(m.s || '');
    const S = SK[s];
    if (!S || !skillOK(u, s)) return;
    if ((me.cd[s] || 0) > 0 && !u.admin) return toast(c, `${S.n} cooling down`);
    if (me.stun > 0) return;
    const hexed = r.mods.includes('hex') ? 1.4 : 1;
    me.cd[s] = u.admin ? 0 : S.cd * (1 - 0.04 * rank(s)) * (1 - me.mods.cdr) * hexed * evMult('cd');
    me.atkCd = Math.max(me.atkCd, 0.25);
    const pw = 1 + 0.1 * rank(s);
    const mx = me.max;
    const fx = (type, extra) => r.ev.push(Object.assign({ type, from: me.id, to: me.id, sk: s }, extra));
    if (s === 'heal') { const v = Math.round(mx * 0.45 * pw); me.hp = Math.min(mx, me.hp + v); fx('heal', { val: v }); return; }
    if (s === 'shield') { me.barrier = mx * 0.4 * pw; me.barT = 6; fx('barrier'); return; }
    if (s === 'phase') { me.inv = Math.max(me.inv, 2 * pw); fx('phase'); return; }
    if (s === 'rage') { me.rage = 8; fx('rage'); return; }
    if (s === 'overdrive') { me.od = 10; fx('overdrive'); return; }
    if (s === 'cleanse') {
      me.pois = 0; me.burn = 0; me.curse = 0; me.stun = 0; me.dodge = Math.max(me.dodge, 1);
      const v = Math.round(mx * 0.2 * pw); me.hp = Math.min(mx, me.hp + v);
      fx('heal', { val: v, cleanse: true });
      return;
    }
    let hits = false;
    const list = [];
    const dmgOf = (t, mult, o) => playerHit(r, me, t, mult * pw, Object.assign({ sk: s, type: 'skill' }, o));
    if (s === 'power') list.push(dmgOf(target, 4.5));
    else if (s === 'lightning') list.push(dmgOf(target, 3.8, { crit: 0.1 }));
    else if (s === 'poison') { const x = dmgOf(target, 2.4); list.push(x); if (x.res === 'hit') { target.pois = 6; target.poisD = Math.max(target.poisD, (me.dmg + me.pp) * 0.35 * pw); } }
    else if (s === 'lifesteal') list.push(dmgOf(target, 4, { heal: 0.5 }));
    else if (s === 'execute') list.push(dmgOf(target, 6, { execMul: 2.5 }));
    else if (s === 'frenzy') { const t = target; const fz = (me.dmg + Math.max(20, me.pp) * 5); const res = hurt(r, t, fz * pw * (r.pvp ? 0.1 : 1) * (1 + me.mods.dmg), me, {}); if (res.res === 'hit') me.dealt += res.val; r.ev.push({ type: 'skill', sk: s, from: me.id, to: t.id, val: res.val, res: res.res, crit: false }); list.push(res); }
    else if (s === 'fireball') { for (const t of enemies) { const x = dmgOf(t, 3.2, { aoe: true }); if (x.res === 'hit') { t.burn = 4; t.burnD = Math.max(t.burnD, (me.dmg + me.pp) * 0.25); } list.push(x); } }
    else if (s === 'meteor') { for (const t of enemies) list.push(dmgOf(t, 12, { aoe: true })); }
    else if (s === 'freeze') { for (const t of enemies) { t.stun = Math.max(t.stun, 3); t.tele = null; list.push(dmgOf(t, 1.5, { aoe: true })); } }
    else if (s === 'chain') { const order = [target, ...enemies.filter(e => e !== target)].slice(0, 3); order.forEach((t, i) => list.push(dmgOf(t, 2.6 * (1 - i * 0.15), { aoe: i > 0 }))); }
    hits = list.some(x => x.res === 'hit');
    if (hits) { me.combo += 1; me.comboT = 2.6; if (me.combo > u.st.maxCombo) u.st.maxCombo = me.combo; }
    me.ult = Math.min(100, me.ult + 6 * (1 + me.mods.ult));
  }
}

/* ----- Enemy AI ----- */
function pickAttack(r, e) {
  const kit = e.kit.slice();
  if (e.kind === 'boss') {
    if (e.ph >= 3 && !kit.includes('nova')) kit.push('nova');
    // don't heal when healthy / don't over-summon
    for (let i = kit.length - 1; i >= 0; i--) {
      if (kit[i] === 'heal' && e.hp / e.max > 0.7) kit.splice(i, 1);
      if (kit[i] === 'summon' && r.units.filter(x => x.team === e.team && x.kind === 'minion' && x.hp > 0).length >= 4) kit.splice(i, 1);
    }
    if (!kit.length) kit.push('strike');
  }
  if (e.lastAtk && kit.length > 1) { const j = kit.indexOf(e.lastAtk); if (j >= 0 && Math.random() < 0.7) kit.splice(j, 1); }
  return pick(kit);
}

function startTele(r, e) {
  const foes = foesOf(r, e);
  if (!foes.length) return;
  const k = pickAttack(r, e);
  e.lastAtk = k;
  const A = ATK[k];
  const tm = (e.teleMul || 1) * (e.ph >= 3 ? 0.9 : 1) * (e.kind === 'bot' ? 1.2 : 1);
  let tg = [];
  if (A.aoe) tg = foes.map(f => f.id);
  else if (!A.none) tg = [pick(foes).id];
  e.tele = { k, t: A.tele * tm, tot: A.tele * tm, tg, par: A.par };
  r.ev.push({ type: 'tele', from: e.id, k, dur: A.tele * tm, tg, par: Boolean(A.par), l: A.l });
}

function enemyDamage(r, e, target, m) {
  if (e.kind === 'bot') return target.max * 0.05 * m * (0.7 + 0.3 * Math.min(2, e.pow / Math.max(1, (target.dmg + target.pp))));
  let d = e.dmg * m;
  if (e.ph >= 3) d *= 1.2;
  if (e.rage > 0) d *= 1.5;
  if (e.curse > 0) d *= 0.7;
  return d;
}

function resolveTele(r, e) {
  const T = e.tele;
  e.tele = null;
  const A = ATK[T.k];
  const targets = T.tg.map(id => r.units.find(u => u.id === id)).filter(u => u && u.hp > 0);
  if (A.none) {
    if (T.k === 'summon') {
      const n = e.kind === 'boss' ? (e.ph >= 2 ? 3 : 2) : 1;
      for (let i = 0; i < n; i++) {
        if (r.units.filter(x => x.team === e.team && x.hp > 0).length >= 7) break;
        r.units.push(mkMinion(e, e.team));
      }
      r.ev.push({ type: 'summon', from: e.id });
    } else if (T.k === 'heal') {
      const v = Math.round(e.max * 0.08);
      e.hp = Math.min(e.max, e.hp + v);
      r.ev.push({ type: 'eheal', from: e.id, to: e.id, val: v });
    }
    e.t = e.rate;
    return;
  }
  if (A.hits) {
    e.burst = { left: A.hits, t: 0, tg: T.tg, m: A.m };
    return;
  }
  for (const t of targets) enemyHit(r, e, t, A);
  e.t = e.rate * (e.ph >= 3 ? 0.78 : e.ph === 2 ? 0.9 : 1);
}

function enemyHit(r, e, t, A, mOverride) {
  const m = mOverride != null ? mOverride : A.m;
  const res = hurt(r, t, enemyDamage(r, e, t, m), e, { par: A.par });
  r.ev.push({ type: 'ehit', from: e.id, to: t.id, val: res.val, res: res.res, k: A.l });
  if (res.res === 'hit') {
    if (A.stun) t.stun = Math.max(t.stun, A.stun);
    if (A.dot === 'pois') { t.pois = 5; t.poisD = Math.max(t.poisD, Math.max(1, e.dmg * 0.18)); }
    if (A.dot === 'burn') { t.burn = 5; t.burnD = Math.max(t.burnD, Math.max(1, e.dmg * 0.18)); }
    if (A.drain) { const v = Math.round(res.val * 0.8); e.hp = Math.min(e.max, e.hp + v); }
    if (e.vamp) e.hp = Math.min(e.max, e.hp + Math.round(res.val * 0.5));
    if (A.curse) t.curse = Math.max(t.curse, A.curse);
  }
  if (res.res === 'hit' || res.res === 'shield') { if (A.curse && res.res === 'hit') t.curse = Math.max(t.curse, A.curse); }
}

function tickUnit(r, u, dt) {
  if (u.cd) for (const k in u.cd) if (u.cd[k] > 0) u.cd[k] = Math.max(0, u.cd[k] - dt);
  if (u.hp <= 0) return;
  if (u.kind === 'player') {
    u.stam = Math.min(100, u.stam + 20 * (1 + u.mods.stamR) * dt);
    if (u.atkCd > 0) u.atkCd -= dt;
    if (u.parryCd > 0) u.parryCd -= dt;
    if (u.comboT > 0) { u.comboT -= dt; if (u.comboT <= 0) u.combo = 0; }
    if (u.mods.regen > 0) u.hp = Math.min(u.max, u.hp + u.max * u.mods.regen * 0.01 * dt * 8);
    if (u.od > 0) u.od -= dt;
    if (u.barT > 0) { u.barT -= dt; if (u.barT <= 0) u.barrier = 0; }
  }
  for (const k of ['dodge', 'parry', 'inv', 'rage', 'curse', 'stun']) if (u[k] > 0) u[k] = Math.max(0, u[k] - dt);
  let dot = 0;
  if (u.pois > 0) { u.pois -= dt; dot += u.poisD; }
  if (u.burn > 0) { u.burn -= dt; dot += u.burnD; }
  if (dot > 0) {
    u.dotAcc += dot * dt;
    u.dotT += dt;
    if (u.dotT >= 1) {
      const v = Math.round(u.dotAcc);
      u.hp -= v; u.dotAcc = 0; u.dotT = 0;
      if (v > 0) r.ev.push({ type: 'dot', to: u.id, val: v });
      afterDamage(r, u, null);
    }
  }
}

function thinkEnemy(r, e, dt) {
  if (e.hp <= 0) return;
  if (e.kind === 'boss') {
    const ratio = e.hp / e.max;
    const ph = ratio < 0.3 ? 3 : ratio < 0.6 ? 2 : 1;
    if (ph > e.ph) {
      e.ph = ph;
      e.stun = Math.max(e.stun, 0.9);
      e.tele = null; e.burst = null;
      r.ev.push({ type: 'phase', from: e.id, ph });
      if (ph === 2 && !r.pvp) {
        for (let i = 0; i < 2; i++) if (r.units.filter(x => x.team === e.team && x.hp > 0).length < 6) r.units.push(mkMinion(e, e.team));
        r.ev.push({ type: 'summon', from: e.id });
      }
      e.t = Math.min(e.t, 1.0);
      return;
    }
  }
  if (e.stun > 0) return;
  if (e.burst) {
    e.burst.t -= dt;
    if (e.burst.t <= 0) {
      const B = e.burst;
      const t = r.units.find(u => u.id === B.tg[0] && u.hp > 0) || pick(foesOf(r, e) || []);
      if (t) enemyHit(r, e, t, ATK.barrage, B.m);
      B.left -= 1; B.t = 0.33;
      if (B.left <= 0 || !t) { e.burst = null; e.t = e.rate * (e.ph >= 3 ? 0.78 : e.ph === 2 ? 0.9 : 1); }
    }
    return;
  }
  if (e.tele) {
    e.tele.t -= dt;
    if (e.tele.t <= 0) resolveTele(r, e);
    return;
  }
  e.t -= dt;
  if (e.t <= 0) { startTele(r, e); if (!e.tele) e.t = 0.5; }
}

/* ----- room stepping ----- */
function aliveTeam(r, team) { return r.units.some(u => u.team === team && u.hp > 0); }

function stepPause(r, dt) {
  const P = r.pause;
  P.t -= dt;
  for (const u of r.units) if (u.kind === 'player') { u.parry = 0; u.dodge = 0; }
  if (P.type === 'pick') {
    const pending = P.opts ? [...P.opts.keys()].filter(id => !P.chosen.has(id)) : [];
    if (!pending.length || P.t <= 0) {
      for (const id of pending) {
        const opts = P.opts.get(id);
        const u = r.units.find(x => x.id === id);
        if (u && opts && opts.length) applyBlessing(u, pick(opts));
      }
      r.pause = null;
      spawnEncounter(r);
    }
  } else if (P.t <= 0) {
    r.pause = null;
    spawnEncounter(r);
  }
}

function applyBlessing(u, id) {
  const b = BL[id];
  if (!b) return;
  u.bl.push(id);
  const before = u.max;
  b.fx(u.mods);
  const base = (120 + (u.conn ? u.conn.user.level : 1) * 22);
  u.max = Math.round(base * (1 + u.mods.hp));
  if (u.max > before) u.hp += u.max - before;
  if (b.heal) u.hp = Math.min(u.max, u.hp + u.max * b.heal);
  if (b.ult) u.ult = Math.max(u.ult, b.ult);
}

function stepRoom(r, dt) {
  if (r.over) return;
  r.tickN += 1;
  if (r.pause) {
    stepPause(r, dt);
    if (r.tickN % 4 === 0) broadcastRoom(r, []);
    return;
  }
  r.time += dt;
  for (const u of r.units) tickUnit(r, u, dt);

  if (r.mods.includes('swarm') && !r.pvp) {
    r.swarmT -= dt;
    const boss = r.units.find(u => u.kind === 'boss' && u.hp > 0);
    if (r.swarmT <= 0 && boss) {
      r.swarmT = 12;
      if (r.units.filter(x => x.team === 2 && x.hp > 0).length < 5) r.units.push(mkMinion(boss, 2));
    }
  }
  for (const u of r.units) {
    if (u.team === 2 || u.kind === 'bot') {
      if (u.kind !== 'player') thinkEnemy(r, u, dt);
    }
  }
  // outcomes
  const t1 = aliveTeam(r, 1);
  const t2 = aliveTeam(r, 2);
  if (!t1 || !t2) {
    broadcastRoom(r, r.ev);
    r.ev = [];
    onTeamDown(r, t1 ? 1 : 2);
    return;
  }
  if (r.ev.length || r.tickN % 2 === 0) broadcastRoom(r, r.ev);
  r.ev = [];
}

/* ============================ REWARDS ============================ */
function payout(unit, coin, xp, o) {
  o = o || {};
  const c = unit.conn;
  if (!c || !c.user) return { coin: 0, xp: 0, lv: 0 };
  const u = c.user;
  const m = unit.mods;
  coin = Math.round(coin * (1 + (m.coin || 0)) * evMult('coins'));
  xp = Math.round(xp * (1 + (m.xp || 0)) * evMult('xp'));
  let lv = 0;
  editUser(u, x => { x.coins += coin; lv = addXp(x, xp); });
  unit.acc.coins += coin; unit.acc.xp += xp; unit.acc.lv += lv;
  return { coin, xp, lv };
}

function dropRoll(unit, idx, mult, diff) {
  const c = unit.conn;
  if (!c || !c.user) return;
  const u = c.user;
  const b = BOSSES[idx];
  if (Math.random() < b.chance * (mult || 1)) {
    const pool = PETS.filter(p => b.drop.includes(p.tier));
    const lo = pool.filter(p => p.tier === b.drop[0]);
    const hi = pool.filter(p => p.tier !== b.drop[0]);
    const p = pick(hi.length && Math.random() < 0.18 ? hi : (lo.length ? lo : PETS));
    editUser(u, x => addPet(x, p.id, 1));
    unit.acc.pets.push(p.id);
  }
  if (Math.random() < (0.05 + 0.04 * (diff || 0)) * (mult || 1)) {
    const rel = rollRelic();
    let info;
    editUser(u, x => { info = giveRelic(x, rel.id); });
    unit.acc.relics.push(info);
  }
}

function bossReward(r, unit, idx, o) {
  o = o || {};
  const c = unit.conn;
  if (!c || !c.user) return;
  const u = c.user;
  const b = BOSSES[idx];
  const D = DIFF[r.diff] || DIFF[0];
  const flawless = unit.hurtCount === 0 && !r.pvp;
  const mod = (o.mult || 1) * D.rew * (1 + 0.1 * r.mods.length);
  let coin = b.coin * mod * (flawless ? 1.5 : 1);
  const xp = b.xp * mod;
  payout(unit, coin, xp);
  editUser(u, x => {
    x.kills += 1;
    x.q.kills += 1;
    x.bk[b.id] = (x.bk[b.id] || 0) + 1;
    x.bd[b.id] = Math.max(x.bd[b.id] === undefined ? -1 : x.bd[b.id], r.diff);
    if (flawless) x.st.flawless += 1;
    x.st.dmg += unit.dealt;
  });
  dropRoll(unit, idx, o.dropMul || 1, r.diff);
  if (flawless) unit.acc.flawless = true;
}

function onTeamDown(r, winTeam) {
  const players = r.units.filter(u => u.kind === 'player');
  if (r.pvp) return finishRoom(r, winTeam);
  if (winTeam === 2) return finishRoom(r, 2);
  // players won this encounter
  const b = BOSSES[r.bossIdx] || BOSSES[0];
  const live = players.filter(u => u.conn);
  if (r.mode === 'campaign' || r.mode === 'boss' || r.mode === 'coop' || r.mode === 'daily') {
    const n = live.length;
    for (const u of live) {
      bossReward(r, u, r.bossIdx, { mult: r.mode === 'coop' ? 1 + 0.1 * (n - 1) : 1 });
      editUser(u.conn.user, x => {
        if (r.mode === 'campaign' || r.mode === 'boss') {
          if (r.bossIdx >= x.stage && r.bossIdx + 1 <= LAST) x.stage = r.bossIdx + 1;
        } else if (r.mode === 'coop' && r.bossIdx >= x.stage && r.bossIdx + 1 <= LAST) x.stage = r.bossIdx + 1;
      });
    }
    if (r.mode === 'daily') {
      for (const u of live) {
        const first = u.conn.user.lastChallenge !== today();
        if (first) {
          editUser(u.conn.user, x => { x.lastChallenge = today(); x.coins += 3000; x.drapkins += 12; x.st.daily += 1; });
          u.acc.coins += 3000;
          const rel = rollRelic();
          let info;
          editUser(u.conn.user, x => { info = giveRelic(x, rel.id); });
          u.acc.relics.push(info);
          u.acc.daily = true;
        }
      }
    }
    return finishRoom(r, 1);
  }
  if (r.mode === 'rush') {
    for (const u of live) bossReward(r, u, r.bossIdx, { mult: 1.2, dropMul: 0.5 });
    r.floor += 1;
    if (r.floor >= r.rushList.length) {
      for (const u of live) {
        editUser(u.conn.user, x => { x.st.rush += 1; });
        payout(u, BOSSES[r.rushList[r.rushList.length - 1]].coin * 4, BOSSES[r.rushList[r.rushList.length - 1]].xp * 3);
        const rel = rollRelic();
        let info;
        editUser(u.conn.user, x => { info = giveRelic(x, rel.id); });
        u.acc.relics.push(info);
      }
      return finishRoom(r, 1);
    }
    for (const u of live) u.hp = Math.min(u.max, u.hp + u.max * 0.25);
    r.pause = { type: 'wait', t: 2.5, text: 'Next challenger: ' + BOSSES[r.rushList[r.floor]].n };
    for (const u of live) u.conn.send({ t: 'pause', k: 'wait', sec: 2.5, text: r.pause.text, sub: 'Rush ' + (r.floor + 1) + '/' + r.rushList.length });
    return;
  }
  if (r.mode === 'tower') {
    const f = r.floor;
    for (const u of live) {
      payout(u, 80 * Math.pow(1.13, f), 60 * Math.pow(1.12, f));
      editUser(u.conn.user, x => { if (f > x.tb) x.tb = f; x.kills += 1; x.q.kills += 1; });
      if (f % 5 === 0) dropRoll(u, r.bossIdx, 1.5, 0);
      u.hp = Math.min(u.max, u.hp + u.max * 0.25);
    }
    r.floor += 1;
    const opts = new Map();
    for (const u of live) {
      const o2 = [];
      while (o2.length < 3) { const bl = pick(BLESSINGS); if (!o2.includes(bl.id)) o2.push(bl.id); }
      opts.set(u.id, o2);
      u.conn.send({ t: 'pause', k: 'pick', sec: 18, floor: f, text: 'Floor ' + f + ' cleared!', opts: o2.map(id => ({ id, n: BL[id].n, e: BL[id].e, d: BL[id].d })) });
    }
    r.pause = { type: 'pick', t: 18, opts, chosen: new Set() };
    return;
  }
  if (r.mode === 'horde') {
    const w = r.wave;
    for (const u of live) {
      payout(u, 30 * Math.pow(1.15, w), 25 * Math.pow(1.12, w));
      editUser(u.conn.user, x => { if (w > x.hb) x.hb = w; });
      u.hp = Math.min(u.max, u.hp + u.max * 0.2);
      if (w % 5 === 0) { dropRoll(u, r.bossIdx, 1, 0); editUser(u.conn.user, x => { x.q.kills += 1; x.kills += 1; }); }
    }
    r.wave += 1;
    r.pause = { type: 'wait', t: 2.2 };
    for (const u of live) u.conn.send({ t: 'pause', k: 'wait', sec: 2.2, text: 'Wave ' + w + ' cleared', sub: 'Wave ' + r.wave + ' incoming' });
  }
}

function finishRoom(r, winTeam) {
  r.over = true;
  rooms.delete(r.id);
  const D = DIFF[r.diff] || DIFF[0];
  if (r.pvp) {
    for (const u of r.units) {
      if (!u.conn || !u.conn.user) continue;
      u.conn.room = null;
      const humanFoe = r.units.some(x => x.team !== u.team && x.conn);
      if (u.team === winTeam) {
        const coinGain = Math.round(180 * evMult('coins') * (1 + (u.mods.coin || 0)));
        const xpGain = Math.round(120 * evMult('xp'));
        let lv = 0;
        const dm = humanFoe ? 18 : 8;
        editUser(u.conn.user, x => { x.coins += coinGain; x.wins += 1; x.q.wins += 1; x.mmr += dm; lv = addXp(x, xpGain); });
        u.conn.send({ t: 'over', win: true, mode: r.mode, msg: `🏆 Victory in ${r.title}!`, rew: { coins: coinGain, xp: xpGain, lv, mmr: dm }, stats: stats(r, u) });
      } else {
        const dm = humanFoe ? 14 : 6;
        editUser(u.conn.user, x => { x.losses += 1; x.mmr = Math.max(0, x.mmr - dm); });
        u.conn.send({ t: 'over', win: false, mode: r.mode, msg: `💀 Defeated in ${r.title}!`, rew: { mmr: -dm }, stats: stats(r, u) });
      }
    }
    return;
  }
  const b = BOSSES[r.bossIdx] || BOSSES[0];
  for (const u of r.units) {
    if (u.kind !== 'player' || !u.conn || !u.conn.user) continue;
    u.conn.room = null;
    const win = winTeam === 1;
    let msg;
    if (r.mode === 'tower') msg = win ? '' : `💀 The climb ends on Floor ${r.floor}. Best: ${u.conn.user.tb}`;
    else if (r.mode === 'horde') msg = `💀 You survived ${Math.max(0, r.wave - 1)} wave(s). Best: ${u.conn.user.hb}`;
    else if (r.mode === 'rush') msg = win ? '🏆 BOSS RUSH CLEARED!' : `💀 Rush ended at boss ${r.floor + 1}/${r.rushList.length}`;
    else msg = win ? `🏆 Defeated ${b.n}!` : `💀 Defeated by ${b.n}. Upgrade your weapon, relics or pets, and watch the warnings!`;
    if (r.mode === 'tower' && !win && u.conn.user.tb < r.floor - 1) editUser(u.conn.user, x => { x.tb = Math.max(x.tb, r.floor - 1); });
    u.conn.send({
      t: 'over', win, mode: r.mode, msg,
      nextStage: r.mode === 'campaign' && win ? Math.min(LAST, r.bossIdx + 1) : null,
      rew: u.acc, stats: stats(r, u), diff: D.n, floor: r.floor, wave: r.wave
    });
  }
}
function stats(r, u) { return { dealt: u.dealt, taken: u.taken, crits: u.crit, parries: u.parried, dodges: u.dodged, time: Math.round(r.time) }; }

/* ============================ MATCHMAKING ============================ */
function qStatus(k) {
  const q = queues[k];
  for (const e of q) if (e.c && e.c.user) e.c.send({ t: 'qs', k, n: q.length, w: Math.round((Date.now() - e.t0) / 1000) });
}
let mmT = 0;
function matchmake() {
  const now = Date.now();
  for (const k of ['pvp1', 'pvp2']) {
    const q = queues[k] = queues[k].filter(e => e.c && e.c.user && !e.c.room && !e.c.closed);
    while (q.length >= 2) {
      const a = q.shift().c, b = q.shift().c;
      startPvp(k, a, b);
    }
    if (q.length === 1 && now - q[0].t0 > 7000) {
      const a = q.shift().c;
      startPvp(k, a, null);
    }
  }
  let q = queues.coop = queues.coop.filter(e => e.c && e.c.user && !e.c.room && !e.c.closed);
  const groups = new Map();
  for (const e of q) { const g = e.code || '*'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(e); }
  for (const [g, list] of groups) {
    const oldest = Math.min(...list.map(e => e.t0));
    const go = list.length >= 3 || (g === '*' && now - oldest > 9000) || list.some(e => e.go);
    if (!go) continue;
    const grp = list.slice(0, 3);
    const lead = grp[0];
    const lo = Math.min(...grp.map(e => e.c.user.stage));
    const idx = clampN(lead.i, 0, Math.max(lo, grp[0].c.user.stage));
    startRoom('coop', grp.map(e => e.c), { bossIdx: Math.min(idx, LAST), diff: clampN(lead.diff, 0, 2), mods: lead.diff >= 1 ? rollMods(DIFF[clampN(lead.diff, 0, 2)].mut) : [] });
  }
  queues.coop = queues.coop.filter(e => !e.c.room);
}

/* ============================ MESSAGE HANDLERS ============================ */
const H = {
  register(c, m) {
    const name = String(m.name || '').trim();
    const pw = String(m.pass || '');
    if (ipBlocked(c.ip)) return c.send({ t: 'err', text: 'Too many attempts. Wait a minute.' });
    if (maintenance) return c.send({ t: 'err', text: 'Server is in maintenance. Try again later.' });
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name) || name.startsWith('__')) {
      return c.send({ t: 'err', text: 'Username must be 3-16 letters, numbers or _' });
    }
    if (pw.length < 4 || pw.length > 64) return c.send({ t: 'err', text: 'Password needs 4-64 characters' });
    if (find(name)) return c.send({ t: 'err', text: 'That username is taken' });
    const rl = regLog.get(c.ip) || [];
    const fresh = rl.filter(t => Date.now() - t < 3600000);
    if (fresh.length >= 6 && !c.local) return c.send({ t: 'err', text: 'Too many accounts from this network. Try later.' });
    const reserved = key(name) === OWNER;
    if (reserved && !codeOK(m.code)) {
      ipFail(c.ip);
      return c.send({ t: 'err', text: 'That name is reserved for the Creator. Pick another.' });
    }
    fresh.push(Date.now());
    regLog.set(c.ip, fresh);
    const u = newUser(name, pw);
    if (reserved) { u.creator = true; ensureUser(u); }
    DB.users[key(name)] = u;
    saveSoon();
    login(c, u);
  },

  login(c, m) {
    if (ipBlocked(c.ip)) return c.send({ t: 'err', text: 'Too many attempts. Wait a minute.' });
    const u = find(m.name || '');
    const pw = String(m.pass || '').slice(0, 64);
    if (!u || !checkPw(u, pw)) {
      ipFail(c.ip);
      return c.send({ t: 'err', text: 'Wrong username or password' });
    }
    const banMsg = banned(key(u.name));
    if (banMsg) return c.send({ t: 'err', text: banMsg });
    if (maintenance && !u.admin) return c.send({ t: 'err', text: 'Server is in maintenance. Try again later.' });
    login(c, u);
  },

  resume(c, m) {
    const rec = DB.tokens[sha(String(m.tok || ''))];
    const k = rec && rec.exp > Date.now() ? rec.k : null;
    const u = k && find(k);
    if (!u || banned(k) || (maintenance && !u.admin)) return c.send({ t: 'err', text: '', silent: true });
    delete DB.tokens[sha(String(m.tok))];
    login(c, u);
  },

  ping(c) { c.send({ t: 'pong' }); },
  where(c, m) {
    if (['play', 'pets', 'shop', 'gear', 'quests', 'friends', 'chat', 'ranks', 'admin', 'settings'].includes(m.tab)) c.where = m.tab;
  },

  logout(c) {
    leaveAll(c);
    if (c.user) {
      const k = key(c.user.name);
      if (voiceUsers.delete(k)) all({ t: 'voice_leave', name: c.user.name });
      online.delete(k);
    }
    c.user = null;
    broadcastOnline();
  },

  daily(c) {
    const u = c.user;
    if (u.lastDaily === today()) return toast(c, 'Already claimed today');
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    const streak = u.lastDaily === yesterday ? u.streak + 1 : 1;
    const day = ((streak - 1) % 7) + 1;
    const reward = 150 + streak * 35;
    let bonus = '';
    editUser(u, x => {
      x.streak = streak; x.lastDaily = today(); x.coins += reward;
      if (day === 7) { x.drapkins += 15; const rel = rollRelic(); const info = giveRelic(x, rel.id); bonus = ` + 15 🎃 + relic ${RELIC[info.id].e}`; }
      else if (day === 4) { x.drapkins += 4; bonus = ' + 4 🎃'; }
    });
    toast(c, `🎁 Day ${day}: +${reward} coins${bonus}! Streak ${streak}`, 'good');
  },

  wheel(c) {
    const u = c.user;
    if (u.lastWheel === today()) return toast(c, 'You already spun today!');
    const r = Math.random();
    let msg = '';
    let idx = 0;
    editUser(u, x => {
      x.lastWheel = today();
      if (r < 0.45) { const n = 100 + Math.floor(Math.random() * 500); x.coins += n; msg = '🎡 You won ' + n + ' coins!'; idx = 0; }
      else if (r < 0.7) { const n = 2 + Math.floor(Math.random() * 6); x.drapkins += n; msg = '🎡 You won ' + n + ' drapkins!'; idx = 1; }
      else if (r < 0.9) {
        const p = pick(PETS.filter(item => ['Common', 'Rare', 'Epic'].includes(item.tier)));
        addPet(x, p.id, 1); msg = '🎡 You won a pet: ' + p.e + ' ' + p.n + '!'; idx = 2;
      } else if (r < 0.975) {
        const rel = rollRelic(); const info = giveRelic(x, rel.id); msg = '🎡 You won a relic: ' + RELIC[info.id].e + ' ' + RELIC[info.id].n + '!'; idx = 3;
      } else { x.coins += 5000; msg = '🎡 JACKPOT!!! 5000 coins!'; idx = 4; }
    });
    c.send({ t: 'wheel', idx, msg });
    toast(c, msg, 'good');
  },

  qclaim(c, m) {
    const u = c.user;
    const i = Math.floor(Number(m.i));
    const d = QUESTS[i];
    if (!d || u.q.claimed[i] || u.q[d.k] < d.n) return toast(c, 'Quest not complete');
    editUser(u, x => { x.q.claimed[i] = true; x.coins += d.coins; x.drapkins += d.drap; });
    toast(c, '✅ Quest reward: 🪙' + d.coins + (d.drap ? ' + 🎃' + d.drap : ''), 'good');
  },

  upg(c, m) {
    const u = c.user;
    const times = clampN(m.n || 1, 1, 10);
    let done = 0;
    editUser(u, x => {
      for (let i = 0; i < times; i++) {
        const cost = upgCost(x);
        if (x.coins < cost) break;
        x.coins -= cost; x.weapon += 1; done += 1;
      }
    });
    if (!done) return toast(c, 'Not enough coins');
    toast(c, '🗡️ Weapon upgraded to +' + u.weapon + '!', 'good');
  },

  equip(c, m) {
    const u = c.user;
    const id = String(m.id || '');
    if (!u.pets[id]) return;
    editUser(u, x => {
      const idx = x.equip.indexOf(id);
      if (idx >= 0) x.equip.splice(idx, 1);
      else if (x.equip.length < 3) x.equip.push(id);
      else toast(c, 'Max 3 pets equipped');
    });
  },

  buy(c, m) {
    const u = c.user;
    const p = petById(String(m.id || ''));
    if (!p || p.cur === 'x') return;
    const currencyKey = p.cur === 'd' ? 'drapkins' : 'coins';
    const pr = price(p);
    if (u[currencyKey] < pr) return toast(c, 'Not enough ' + currencyKey);
    editUser(u, x => {
      x[currencyKey] -= pr;
      addPet(x, p.id, 1);
      if (x.equip.length < 3 && !x.equip.includes(p.id)) x.equip.push(p.id);
    });
    toast(c, 'Bought ' + p.e + ' ' + p.n + '!', 'good');
  },

  egg(c, m) {
    const u = c.user;
    const n = [1, 5, 10].includes(Number(m.n)) ? Number(m.n) : 1;
    const each = Math.max(1, Math.ceil(300 * evMult('shop')));
    const total = each * n;
    if (u.coins < total) return toast(c, 'Not enough coins');
    const results = [];
    editUser(u, x => {
      x.coins -= total;
      for (let i = 0; i < n; i++) {
        const r = Math.random();
        const tier = r < 0.45 ? 'Common' : r < 0.75 ? 'Rare' : r < 0.91 ? 'Epic' : r < 0.98 ? 'Legendary' : r < 0.996 ? 'Mythic' : r < 0.9992 ? 'Divine' : 'Secret';
        const pool = PETS.filter(p => p.tier === tier);
        const p = pick(pool.length ? pool : PETS);
        const shiny = Math.random() < 0.04;
        addPet(x, p.id, 1);
        if (shiny) x.sh[p.id] = true;
        x.q.eggs += 1; x.st.eggs += 1;
        results.push({ id: p.id, tier, shiny });
      }
    });
    c.send({ t: 'hatch', list: results });
  },

  fuse(c, m) {
    const u = c.user;
    const p = petById(String(m.id || ''));
    if (!p || (u.pets[p.id] || 0) < 3) return toast(c, 'You need 3 of the same pet');
    const ti = TIERS.indexOf(p.tier);
    const up = Math.random() < 0.75 && ti < TIERS.length - 1 ? TIERS[ti + 1] : p.tier;
    const out = pick(PETS.filter(x => x.tier === up && x.id !== p.id)) || pick(PETS.filter(x => x.tier === up)) || p;
    editUser(u, x => { addPet(x, p.id, -3); addPet(x, out.id, 1); x.st.fuses += 1; });
    c.send({ t: 'hatch', list: [{ id: out.id, tier: out.tier, shiny: false, fused: p.id }] });
  },

  convert(c, m) {
    const u = c.user;
    const n = Math.floor(Number(m.n));
    if (!(n > 0) || n > 1000000 || u.coins < n * 10) return toast(c, 'Not enough coins');
    editUser(u, x => { x.coins -= n * 10; x.drapkins += n; });
    toast(c, 'Converted! +' + n + ' 🎃', 'good');
  },

  crate(c, m) {
    const u = c.user;
    const n = [1, 5].includes(Number(m.n)) ? Number(m.n) : 1;
    const cost = Math.ceil(20 * evMult('shop')) * n;
    if (u.drapkins < cost) return toast(c, 'Not enough drapkins');
    const out = [];
    editUser(u, x => {
      x.drapkins -= cost;
      for (let i = 0; i < n; i++) { const r = rollRelic(); out.push(giveRelic(x, r.id)); }
      if (!x.rl.length) x.rl = [out[0].id];
    });
    c.send({ t: 'crate', list: out });
  },

  releq(c, m) {
    const u = c.user;
    const id = String(m.id || '');
    if (!u.relics[id]) return;
    editUser(u, x => {
      const i = x.rl.indexOf(id);
      if (i >= 0) x.rl.splice(i, 1);
      else if (x.rl.length < 2) x.rl.push(id);
      else toast(c, 'Max 2 relics equipped');
    });
  },

  skup(c, m) {
    const u = c.user;
    const id = String(m.id || '');
    if (!SK[id] || !skillOK(u, id)) return;
    const rank = u.sl[id] || 0;
    if (rank >= 5) return toast(c, 'Skill already mastered');
    const cost = rank + 1;
    if (u.sp < cost) return toast(c, `Need ${cost} skill point(s)`);
    editUser(u, x => { x.sp -= cost; x.sl[id] = rank + 1; });
    toast(c, `${SK[id].e} ${SK[id].n} mastery ${rank + 1}/5`, 'good');
  },

  rebirth(c) {
    const u = c.user;
    if (u.level < 30) return toast(c, 'Reach level 30 to Rebirth');
    editUser(u, x => {
      x.stars += 1; x.level = 1; x.xp = 0; x.weapon = 0; x.coins = 150 + x.stars * 500; x.drapkins += 25; x.sp += 5;
      x.allSkills = Boolean(x.admin && x.allSkills);
    });
    toast(c, `⭐ REBIRTH! Star ${u.stars}: +15% damage, +10% coins forever`, 'good');
  },

  avatar(c, m) {
    const u = c.user;
    const a = AVATARS.find(x => x[0] === m.id);
    if (!a || (u.level < a[1] && !u.stars && !u.admin)) return toast(c, 'Avatar locked');
    editUser(u, x => { x.av = a[0]; });
    broadcastOnline();
  },

  fadd(c, m) {
    const u = c.user;
    const t = find(m.name || '');
    if (!t) return toast(c, 'No such user');
    if (t === u) return toast(c, "That's you!");
    if (u.friends.includes(t.name)) return toast(c, 'Already friends');
    if (!t.pending.includes(u.name)) editUser(t, x => x.pending.push(u.name));
    const tc = online.get(key(t.name));
    if (tc) toast(tc, '👋 Friend request from ' + u.name);
    toast(c, 'Request sent to ' + t.name);
  },
  facc(c, m) {
    const u = c.user;
    const t = find(m.name || '');
    if (!t || !u.pending.includes(t.name)) return;
    editUser(u, x => {
      x.pending = x.pending.filter(n => n !== t.name);
      if (!x.friends.includes(t.name)) x.friends.push(t.name);
    });
    editUser(t, x => { if (!x.friends.includes(u.name)) x.friends.push(u.name); });
  },
  fdec(c, m) { editUser(c.user, x => { x.pending = x.pending.filter(n => n !== m.name); }); },
  funf(c, m) {
    const t = find(m.name || '');
    editUser(c.user, x => { x.friends = x.friends.filter(n => n !== m.name); });
    if (t) editUser(t, x => { x.friends = x.friends.filter(n => n !== c.user.name); });
  },

  prof(c, m) {
    const t = find(m.name || '');
    if (!t) return;
    c.send({
      t: 'prof',
      p: {
        name: t.name, av: t.av, level: t.level, stars: t.stars, title: titleOf(t), kills: t.kills, wins: t.wins, losses: t.losses,
        mmr: t.mmr, tb: t.tb, hb: t.hb, pets: Object.keys(t.pets).length, ach: t.ach.length, stage: t.stage, equip: t.equip,
        online: online.has(key(t.name))
      }
    });
  },

  chat(c, m) {
    const text = String(m.text || '').trim().slice(0, 200);
    const u = c.user;
    const gap = Math.max(500, slowMode * 1000);
    if (!text || Date.now() - c.lastChat < gap) return;
    if (DB.mutes.includes(key(u.name))) return toast(c, 'You are muted.');
    if (chatLock && !u.admin) return toast(c, 'Chat is locked by an admin.');
    c.lastChat = Date.now();
    const w = text.match(/^\/w(?:hisper)?\s+(\S+)\s+([\s\S]+)/i);
    if (w) {
      const tc = online.get(key(w[1]));
      if (!tc) return toast(c, w[1] + ' is not online');
      const msg = { t: 'chat', from: u.name, text: w[2], admin: u.admin, title: titleOf(u), av: u.av, whisper: tc.user.name };
      tc.send(msg); c.send(msg);
      return;
    }
    const msg = { t: 'chat', from: u.name, text, admin: u.admin, title: titleOf(u), av: u.av };
    chatHist.push(msg); if (chatHist.length > 80) chatHist.shift();
    all(msg);
  },

  emote(c, m) {
    const r = c.room;
    const e = String(m.e || '');
    if (!r || !['😂', '😎', '🔥', '💀', '👍', '😡', '❤️', 'GG'].includes(e)) return;
    const me = r.units.find(u => u.conn === c);
    if (!me) return;
    if (Date.now() - (c.lastEmote || 0) < 1200) return;
    c.lastEmote = Date.now();
    r.ev.push({ type: 'emote', from: me.id, e });
  },

  ranks(c, m) {
    const cat = ['level', 'kills', 'tower', 'horde', 'pvp'].includes(m.cat) ? m.cat : 'level';
    const score = {
      level: u => (u.stars * 1000 + u.level) * 1e6 + u.kills,
      kills: u => u.kills,
      tower: u => u.tb,
      horde: u => u.hb,
      pvp: u => u.mmr * 1e3 + u.wins
    }[cat];
    const top = Object.values(DB.users).sort((a, b) => score(b) - score(a)).slice(0, 25).map(u => ({
      name: u.name, av: u.av, level: u.level, stars: u.stars, kills: u.kills, wins: u.wins, tb: u.tb, hb: u.hb, mmr: u.mmr, admin: u.admin, title: titleOf(u)
    }));
    c.send({ t: 'ranks', cat, list: top });
  },

  queue(c, m) {
    const u = c.user;
    if (m.k === 'coopgo') {
      const e = queues.coop.find(x => x.c === c);
      if (e) e.go = true;
      return;
    }
    if (c.room) leaveAll(c);
    if (c.queue) leaveAll(c);
    const diff = clampN(m.diff, 0, 2);
    const stage = clampN(u.stage, 0, LAST);
    const ensureUnlocked = (i, d) => {
      if (i > stage && !u.admin) return 'Boss not unlocked yet';
      if (d >= 1 && (u.bd[BOSSES[i].id] === undefined) && !u.admin) return 'Beat this boss on Normal first';
      if (d >= 2 && (u.bd[BOSSES[i].id] || 0) < 1 && !u.admin) return 'Beat this boss on Hard first';
      return null;
    };
    if (m.k === 'campaign') {
      startRoom('campaign', [c], { bossIdx: stage });
    } else if (m.k === 'boss') {
      const i = clampN(m.i, 0, LAST);
      const err = ensureUnlocked(i, diff);
      if (err) return toast(c, err);
      startRoom('boss', [c], { bossIdx: i, diff, mods: rollMods(DIFF[diff].mut) });
    } else if (m.k === 'tower') {
      startRoom('tower', [c], { title: '🗼 Floor 1' });
    } else if (m.k === 'horde') {
      startRoom('horde', [c], {});
    } else if (m.k === 'rush') {
      if (stage < 5 && !u.admin) return toast(c, 'Beat Verdana (Stage 6) to unlock Boss Rush');
      const hi = Math.min(stage, MAIN_END);
      const list = [];
      const step = hi / 4;
      for (let i = 0; i < 5; i++) list.push(clampN(Math.round(step * i + (i === 4 ? 0 : Math.random() * Math.min(2, step))), 0, hi));
      list[4] = hi;
      for (let i = 1; i < 5; i++) if (list[i] <= list[i - 1]) list[i] = Math.min(hi, list[i - 1] + 1);
      startRoom('rush', [c], { rushList: list, bossIdx: list[0] });
    } else if (m.k === 'daily') {
      const d = dailyInfo();
      startRoom('daily', [c], { bossIdx: d.boss, diff: 1, mods: d.mods });
    } else if (m.k === 'pvp1' || m.k === 'pvp2') {
      c.queue = m.k;
      queues[m.k].push({ c, t0: Date.now() });
      c.send({ t: 'qs', k: m.k, n: queues[m.k].length, w: 0 });
    } else if (m.k === 'coop') {
      const i = clampN(m.i, 0, LAST);
      if (i > stage && !u.admin) return toast(c, 'Boss not unlocked yet');
      c.queue = 'coop';
      const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      queues.coop.push({ c, t0: Date.now(), code, i, diff, go: false });
      c.send({ t: 'qs', k: 'coop', n: queues.coop.length, w: 0, code });
    }
  },

  leave(c) {
    if (c.queue || c.room) {
      leaveAll(c);
      c.send({ t: 'left' });
    }
  },

  act(c, m) {
    const r = c.room;
    if (!r || r.over || r.pause) return;
    const me = r.units.find(u => u.conn === c);
    if (!me || me.hp <= 0) return;
    if (me.stun > 0 && m.a !== 'dodge') return;
    buildActs(c, m, r, me);
  },

  pickb(c, m) {
    const r = c.room;
    if (!r || !r.pause || r.pause.type !== 'pick') return;
    const me = r.units.find(u => u.conn === c);
    if (!me || r.pause.chosen.has(me.id)) return;
    const opts = r.pause.opts.get(me.id);
    if (!opts || !opts.includes(m.id)) return;
    applyBlessing(me, m.id);
    r.pause.chosen.add(me.id);
  },

  vote(c, m) {
    if (!currentPoll) return;
    const idx = Math.floor(Number(m.opt));
    if (!(idx >= 0) || idx >= currentPoll.options.length) return;
    currentPoll.votes.set(key(c.user.name), idx);
    all({ t: 'poll', poll: serializePoll() });
  },

  /* ---- WebRTC voice chat signalling (mesh, max 8) ---- */
  voice_join(c) {
    const k = key(c.user.name);
    if (voiceUsers.has(k)) return;
    if (voiceUsers.size >= VOICE_MAX) { c.send({ t: 'voice_full' }); return; }
    const peers = [...voiceUsers].map(x => (online.get(x) ? online.get(x).user.name : x));
    voiceUsers.add(k);
    c.send({ t: 'voice_peers', list: peers });
    broadcastOnline();
    all({ t: 'voice_join', name: c.user.name });
  },
  voice_leave(c) {
    const k = key(c.user.name);
    if (voiceUsers.delete(k)) {
      broadcastOnline();
      all({ t: 'voice_leave', name: c.user.name });
    }
  },
  voice_sig(c, m) {
    if (!voiceUsers.has(key(c.user.name))) return;
    const toK = key(m.to || '');
    if (!voiceUsers.has(toK)) return;
    const to = online.get(toK);
    if (to && to !== c) to.send({ t: 'voice_sig', from: c.user.name, data: m.data });
  },

  acode(c, m) {
    const u = c.user;
    if (u.admin) return toast(c, 'You are already an admin');
    const fk = key(u.name) + '|' + c.ip;
    const f = codeFails.get(fk) || { n: 0, until: 0 };
    if (Date.now() < f.until) return toast(c, 'Too many wrong codes. Try again later.');
    if (codeOK(m.code)) {
      codeFails.delete(fk);
      editUser(u, x => { grantAll(x); });
      toast(c, '🛡️ Admin + All Pets & Items unlocked!', 'good');
      broadcastOnline();
    } else {
      f.n += 1;
      if (f.n >= 5) { f.until = Date.now() + 600000; f.n = 0; }
      codeFails.set(fk, f);
      toast(c, 'Wrong code');
    }
  },

  cmd(c, m) {
    if (!c.user.admin) return c.send({ t: 'clog', text: 'Admins only.' });
    const line = String(m.line || '').slice(0, 400).trim();
    if (!line) return;
    const parts = line.split(/\s+/);
    const name = (parts[0] || '').toLowerCase();
    const fn = CM[name];
    if (!fn) return c.send({ t: 'clog', text: 'Unknown command. Type: help' });
    c.send({ t: 'clog', text: String(fn(c, parts.slice(1), line)) });
  }
};

/* ============================ MAIN LOOP ============================ */
let mmTick = 0;
setInterval(() => {
  for (let i = activeEvents.length - 1; i >= 0; i--) {
    if (activeEvents[i].until && activeEvents[i].until < Date.now()) { activeEvents.splice(i, 1); all({ t: 'events', list: eventList() }); }
  }
  if (++mmTick % 4 === 0) { try { matchmake(); } catch (e) { console.error('matchmake', e); } }
  if (mmTick % 20 === 0) { qStatus('pvp1'); qStatus('pvp2'); qStatus('coop'); }
  for (const [id, r] of rooms.entries()) {
    try { stepRoom(r, DT); } catch (err) {
      console.error('Room error', err.stack || err);
      rooms.delete(id);
      for (const u of r.units) if (u.conn) { u.conn.room = null; u.conn.send({ t: 'over', win: false, msg: 'The battle glitched out. Sorry!', rew: {}, mode: r.mode }); }
    }
  }
}, TICK);

/* ============================ ADMIN COMMANDS ============================ */
const CM = {
  help: () => [
    'Commands:',
    '  poll <Q> | <Opt1> | <Opt2> ...   endpoll',
    '  unlockall [user]  coins <user> <amt>  drapkins <user> <amt>  level <user> <n>  stage <user> <n>',
    '  relic <user> <id>  (ids: ' + RELICS.map(r => r.id).join(',') + ')',
    '  motd <text>  say <text>  god [user]  onehit [user]',
    '  ban/unban/mute/unmute/kick <user>   tempban <user> <minutes>',
    '  lock  slow <sec>  maint',
    '  event <' + Object.keys(EVENTS).join('|') + '> [minutes]   endevent   events'
  ].join('\n'),
  poll: (c, a, rawLine) => {
    const body = rawLine.replace(/^poll\s*/i, '').trim();
    const segments = body.split('|').map(s => s.trim()).filter(Boolean);
    if (segments.length < 3) return 'Usage: poll Which boss next? | Slime King | Fire Dragon | Brainrot King';
    currentPoll = {
      id: ++pollSeq, question: segments[0].slice(0, 140), options: segments.slice(1, 6).map(o => o.slice(0, 60)),
      by: c.user.name, votes: new Map()
    };
    all({ t: 'poll', poll: serializePoll() });
    return `📊 Live poll launched: "${currentPoll.question}"`;
  },
  endpoll: () => {
    if (!currentPoll) return 'No active poll.';
    currentPoll = null;
    all({ t: 'poll', poll: null });
    return 'Poll closed.';
  },
  unlockall: (c, a) => {
    const t = find(a[0]) || c.user;
    editUser(t, x => { grantAll(x); });
    return `Unlocked all ${PETS.length} pets, relics, skills, max coins, and admin for ${t.name}.`;
  },
  coins: (c, a) => {
    const t = find(a[0]) || c.user;
    const n = clampN(a[1] || 10000, -1e9, 1e12);
    editUser(t, x => { x.coins += n; });
    return `Updated ${t.name}'s coins by ${n} (now ${t.coins}).`;
  },
  drapkins: (c, a) => {
    const t = find(a[0]) || c.user;
    const n = clampN(a[1] || 100, -1e9, 1e9);
    editUser(t, x => { x.drapkins += n; });
    return `${t.name} now has ${t.drapkins} drapkins.`;
  },
  level: (c, a) => {
    const t = find(a[0]) || c.user;
    editUser(t, x => { x.level = clampN(a[1] || 10, 1, 999); x.xp = 0; });
    return `${t.name} is now level ${t.level}.`;
  },
  stage: (c, a) => {
    const t = find(a[0]) || c.user;
    editUser(t, x => { x.stage = clampN(a[1] || 0, 0, LAST); });
    return `${t.name} stage set to ${t.stage}.`;
  },
  relic: (c, a) => {
    const t = find(a[0]);
    if (!t || !RELIC[a[1]]) return 'Usage: relic <user> <id>';
    editUser(t, x => { giveRelic(x, a[1]); });
    return `Gave ${a[1]} to ${t.name}.`;
  },
  motd: (c, a) => {
    DB.motd = a.join(' ');
    saveSoon();
    all({ t: 'bc', from: c.user.name, text: DB.motd });
    return 'MOTD broadcast sent.';
  },
  say: (c, a) => {
    const txt = a.join(' ');
    if (!txt) return 'Usage: say <text>';
    all({ t: 'chat', from: c.user.name, text: txt, admin: true, title: 'Admin', av: c.user.av });
    return 'Sent.';
  },
  god: (c, a) => {
    const k = key(a[0] || c.user.name);
    if (godSet.has(k)) { godSet.delete(k); return `God mode OFF for ${k}`; }
    godSet.add(k);
    return `God mode ON for ${k}`;
  },
  onehit: (c, a) => {
    const k = key(a[0] || c.user.name);
    if (onehitSet.has(k)) { onehitSet.delete(k); return `One-hit OFF for ${k}`; }
    onehitSet.add(k);
    return `One-hit ON for ${k}`;
  },
  ban: (c, a) => {
    const k = key(a[0]); const t = find(k);
    if (!t) return 'No such user';
    if (t.admin) return 'Cannot ban an admin';
    if (!DB.bans.includes(k)) DB.bans.push(k);
    const tc = online.get(k); if (tc) { tc.send({ t: 'kicked', reason: 'You were banned.' }); tc.close(); }
    saveSoon();
    return `Banned ${k}`;
  },
  tempban: (c, a) => {
    const k = key(a[0]); const t = find(k);
    if (!t || t.admin) return 'No such user (or admin)';
    DB.tempbans[k] = Date.now() + clampN(a[1] || 10, 1, 100000) * 60000;
    const tc = online.get(k); if (tc) { tc.send({ t: 'kicked', reason: 'You were temporarily banned.' }); tc.close(); }
    saveSoon();
    return `Temp-banned ${k}`;
  },
  mute: (c, a) => { const k = key(a[0]); if (!find(k)) return 'No such user'; if (!DB.mutes.includes(k)) DB.mutes.push(k); saveSoon(); return `Muted ${k}`; },
  unmute: (c, a) => { const k = key(a[0]); DB.mutes = DB.mutes.filter(x => x !== k); saveSoon(); return `Unmuted ${k}`; },
  kick: (c, a) => {
    const tc = online.get(key(a[0]));
    if (!tc) return 'Not online';
    tc.send({ t: 'kicked', reason: 'You were kicked by an admin.' }); tc.close();
    return 'Kicked.';
  },
  lock: () => { chatLock = !chatLock; return 'Chat lock ' + (chatLock ? 'ON' : 'OFF'); },
  slow: (c, a) => { slowMode = clampN(a[0] || 0, 0, 60); return 'Slow mode ' + slowMode + 's'; },
  maint: () => { maintenance = !maintenance; return 'Maintenance ' + (maintenance ? 'ON (new logins blocked)' : 'OFF'); },
  event: (c, a) => {
    const n = a[0];
    if (!EVENTS[n]) return 'Events: ' + Object.keys(EVENTS).join(', ');
    activeEvents.push({ name: n, until: Date.now() + clampN(a[1] || 30, 1, 1440) * 60000 });
    all({ t: 'events', list: eventList() });
    for (const x of online.values()) sendMe(x);
    return 'Started ' + EVENTS[n].label;
  },
  endevent: () => { activeEvents.length = 0; all({ t: 'events', list: [] }); for (const x of online.values()) sendMe(x); return 'All events ended.'; },
  events: () => activeEvents.length ? activeEvents.map(e => EVENTS[e.name].label).join(', ') : 'No active events.'
};
CM.unban = (c, a) => {
  const k = key(a[0]);
  DB.bans = DB.bans.filter(x => x !== k);
  delete DB.tempbans[k];
  saveSoon();
  return `Unbanned ${k}`;
};

/* ============================ HTTP + WS SERVER ============================ */
const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('ok');
  }
  if (urlPath === '/' || urlPath === '/index.html') {
    fs.readFile(HTML_FILE, (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Failed to load index.html');
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      res.end(data);
    });
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.on('upgrade', (req, socket) => {
  const keyHeader = req.headers['sec-websocket-key'];
  if (!keyHeader) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(keyHeader + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  new Conn(socket, req);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`EXPLODED UNIVERSE v2 listening on port ${PORT}`);
  if (ADMIN_CODE === DEFAULT_CODE) console.warn('⚠️  ADMIN_CODE is the default from the source file. Set the ADMIN_CODE env var before going public!');
});
