'use strict';
/*
  EXPLODED UNIVERSE v9 — by Chris and Adam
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
const TIERS = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic', 'Divine', 'Secret', 'OG'];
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
].map(a => ({ id: a[0], n: a[1], e: a[2], b: a[2], g: '', tier: a[3], p: a[4], price: a[5], cur: a[6] || 'c' }));

/* ---------- v7: 200 fantasy pets (invented creatures that are not real animals) + the OG tier ----------
   'Name|body|badge': the body emoji is the creature, the badge is what it carries or is made of.
   Power climbs inside each tier; the pets are not for sale (eggs, boss drops, fusing and the crafting machine). */
const FANTASY = {
  Common: ['Floofle|🐹|🌸', 'Snorp|🐷|💤', 'Wibble Worm|🐛|🎀', 'Gumdrop Slug|🐌|🍬', 'Puddle Pup|🐶|💧', 'Blip Bunny|🐰|⚡', 'Tootle Toad|🐸|🎺', 'Mimble Mouse|🐭|🧀', 'Crumbs Crow|🐦|🍪',
    'Jellybean Gecko|🦎|🍇', 'Muffin Mole|🦫|🧁', 'Pickle Piglet|🐖|🥒', 'Boop Bat|🦇|🔔', 'Sprinkle Sparrow|🐤|🍭', 'Noodle Eel|🐍|🍜', 'Waffle Wombat|🐨|🧇', 'Dizzy Duckling|🐥|💫',
    'Pogo Possum|🦝|🎈', 'Tuftail|🐿️|🍂', 'Cottonpaw|🐱|☁️', 'Mochi Mew|😺|🍡', 'Bubblefin|🐠|💧', 'Peppermint Pup|🐩|❄️', 'Lint Lizard|🦎|🧶', 'Nibblet|🐹|🌰', 'Sock Sloth|🦥|🧦',
    'Pancake Pika|🐁|🥞', 'Button Beetle|🪲|🔘', 'Clickety Cricket|🦗|🎻', 'Honeydew Hopper|🐸|🍈', 'Sunny Snail|🐌|🌻', 'Raindrop Robin|🐦|☔', 'Tumble Tortle|🐢|🍃', 'Marshmallow Mutt|🐕|🍥',
    'Buzzle Bee|🐝|🍯', 'Pebble Pup|🦮|🪨'],
  Rare: ['Bakooka Bird|🦜|🌴', 'Zibbit Frog|🐸|💎', 'Glimmer Gecko|🦎|✨', 'Thundermuffin|🐹|⚡', 'Frostfluff|🐰|❄️', 'Embertail Fox|🦊|🔥', 'Moonmoth|🦋|🌙', 'Starfin|🐟|⭐', 'Cactus Kitty|🐱|🌵',
    'Shroomkin|🍄|🌿', 'Candyfloss Camel|🐪|🍭', 'Pixel Parrot|🦜|🕹️', 'Gloop Gator|🐊|🧪', 'Sparkle Seal|🦭|💫', 'Tidal Turtle|🐢|🌊', 'Cloudcub|🐻|☁️', 'Lava Llama|🦙|🌋', 'Crystal Crab|🦀|💎',
    'Whisperwolf|🐺|🍃', 'Jazz Jackalope|🐇|🎷', 'Disco Dodo|🦤|🕺', 'Nimbus Newt|🦎|⛈️', 'Zestra|🦓|🍋', 'Bubblegum Bat|🦇|🍓', 'Prism Pigeon|🕊️|🌈', 'Rumblehorn|🦏|💥', 'Sugarwing|🦋|🍬',
    'Cinder Cat|🐈‍⬛|🔥', 'Mossback Mouse|🐭|🌿', 'Spindle Spider|🕷️|🧵', 'Wobblewick|🐙|🕯️', 'Sparkletail|🐿️|⭐', 'Gizmo Gopher|🦫|⚙️', 'Tangle Tiger|🐅|🧶', 'Honk Hippo|🦛|📣', 'Polkapaw|🐼|🔴'],
  Epic: ['Voltwing Drake|🐲|⚡', 'Glacier Griffin|🦅|🧊', 'Jabberwing|🐉|🌴', 'Inkbeast|🦑|🖋️', 'Nebulacorn|🦄|🌌', 'Thornback|🦔|🌹', 'Phantom Peacock|🦚|👻', 'Rocketpaw|🦝|🚀', 'Squatchling|🦍|🍃',
    'Magmaantler|🦌|🌋', 'Auroralpaca|🦙|🌈', 'Sphinxling|🐈|🏜️', 'Clockwork Crow|🐦|⚙️', 'Gloomwing|🦇|💀', 'Tempesttern|🕊️|🌪️', 'Jellynaut|🦑|🍮', 'Boulderback|🐗|🪨', 'Wispfox|🦊|👻',
    'Cosmicobra|🐍|🌠', 'Mirage Mantis|🦗|🌫️', 'Stormstag|🦌|⛈️', 'Ironclad|🦔|🔩', 'Plasmalin|🦔|⚛️', 'Hexhare|🐇|🔮', 'Rubyhorn|🦏|♦️', 'Quillcaster|🦔|🪄', 'Midnight Marmot|🐿️|🌑',
    'Dunewing|🦋|🏜️', 'Hypno Hippo|🦛|🌀', 'Crimson Cockatrice|🐓|🩸', 'Blizzbison|🦬|❄️', 'Lantern Lynx|🐈|🏮', 'Glitch Hog|🐗|👾', 'Bramblebear|🐻|🌿'],
  Legendary: ['Solarion|🦁|☀️', 'Anglerking|🐡|💡', 'Titanshell|🐢|🏔️', 'Cloudserpent|🐉|☁️', 'Phantherra|🐈‍⬛|👻', 'Emberdrake|🐲|🔥', 'Frostfang|🐺|🥶', 'Stormroc|🦅|🌩️', 'Pyrovulture|🦅|🌋',
    'Lambathan|🐑|🌊', 'Shellgod|🐌|👑', 'Chronocat|🐆|⏳', 'Dreamwhale|🐋|💭', 'Meteorth|🦣|☄️', 'Thunderyak|🐃|⚡', 'Lunarch|🦋|🌕', 'Obsidorca|🐳|🖤', 'Spectergriff|🦅|👻', 'Candykraken|🦑|🍭',
    'Sandwyrm|🐍|🏜️', 'Dawnraven|🐦|🌅', 'Briarhorn|🦏|🌿', 'Galecer|🦌|💨', 'Chimeragem|🦁|💎', 'Warpwalrus|🦭|🌀', 'Prismhorn|🦄|🔷', 'Sunkenking|🐠|👑', 'Rainbowroc|🦚|🌈'],
  Mythic: ['Starstallion|🐎|⭐', 'Voidfox|🦊|🕳️', 'Chronomeleon|🦎|⏳', 'Galaxigor|🦍|🌌', 'Solarphoenix|🦅|☀️', 'Doomhound|🐕|💀', 'Aetherlotl|🦎|💠', 'Timetiger|🐅|⏰', 'Capybarion|🐹|🌠',
    'Dragonfruit Drake|🐉|🍓', 'Mechamoth|🦋|🤖', 'Eclipseel|🐍|🌑', 'Ibisinfinity|🦩|♾️', 'Ragnarat|🐀|⚔️', 'Quasarokka|🦘|💫', 'Holohawk|🦅|📡', 'Slothularity|🦥|⚫', 'Zenzebra|🦓|☯️',
    'Tsunamapir|🐗|🌊', 'Vortexviper|🐍|🌪️', 'Boltarsier|🐒|⚡', 'Obsidotter|🦦|🖤', 'Mirrorfang|🦡|🪞', 'Regalcobra|🐍|👑'],
  Divine: ['Seraphswan|🦢|😇', 'Celestaur|🐎|🌟', 'Halogehog|🦔|😇', 'Sunsphinx|🦁|🌞', 'Heavenhound|🐕|👼', 'Ascendolotl|🦎|🕊️', 'Selenemoth|🦋|🌕', 'Radiantram|🐏|☀️', 'Pearlpegasus|🦄|🦪',
    'Dawndragon|🐉|🌅', 'Aurorabeast|🦌|🌈', 'Spiritstag|🦌|🕊️', 'Cometkoi|🐠|☄️', 'Zephyrzebu|🐂|💨', 'Lotuslion|🦁|🌸', 'Crystalcrane|🦢|💠'],
  Secret: ['Spaghetti Sloth|🦥|🍝', 'Cappuccino Croc|🐊|☕', 'Sneezeman|⛄|🤧', 'Ballerina Banana|🍌|🩰', 'Hotdog Hydra|🌭|🐉', 'Toastitan|🍞|👑', 'Pizzadactyl|🦖|🍕', 'Burgerlisk|🐍|🍔',
    'Tacotula|🕷️|🌮', 'Sushiark|🦈|🍣', 'Donutsaurus|🦕|🍩', 'Pancake Phantom|👻|🥞', 'Ramenhorn|🦏|🍜', 'Pickle Pharaoh|🥒|👑'],
  OG: ['OG Bakooka Bird|🦜|👑', 'OG Floofle|🐹|👑', 'OG Snorp|🐷|👑', 'OG Zibbit|🐸|👑', 'OG Wibble|🐛|👑', 'OG Gloop Gator|🐊|👑', 'OG Moonmoth|🦋|👑', 'OG Embertail|🦊|👑', 'OG Cactus Kitty|🐱|👑',
    'OG Disco Dodo|🦤|👑', 'OG Rumblehorn|🦏|👑', 'OG Spaghetti Sloth|🦥|👑']
};
const FAN_POW = { Common: [3, 12], Rare: [16, 48], Epic: [70, 210], Legendary: [300, 900], Mythic: [1200, 3200], Divine: [4500, 8500], Secret: [12000, 75000], OG: [90000, 400000] };
const FAN_TRAITS = ['crit', 'regen', 'ls', 'guard', 'coin', 'xp', 'haste', 'ult'];
for (const tier of TIERS) {
  const list = FANTASY[tier] || [], lo = FAN_POW[tier][0], hi = FAN_POW[tier][1];
  list.forEach((s, i) => {
    const [n, b, g] = s.split('|');
    const id = n.toLowerCase().replace(/[^a-z0-9]/g, '');
    PETS.push({ id, n, e: b + g, b, g, tier, p: Math.round(lo * Math.pow(hi / lo, list.length > 1 ? i / (list.length - 1) : 0)), price: 0, cur: 'x', fan: 1, tr: FAN_TRAITS[(i + tier.length) % 8] });
  });
}
/* ---------- v8: Cerberus, Verity, the Hydra and 20 kinds of dragon ----------
   [name, body glyph, badge, tier, power, trait, look, group]
   `look` is the key of the hand-built 3D model in the client (PDR in pets3d7.js), `group` lets the Dragon Egg and the dragon filter find the dragons.
   Like every invented pet they are not sold: eggs (the new Dragon Egg hatches only dragons), boss drops, fusing and the crafting machine. */
const MYTH = [
  ['Hatchling Drake', '🐉', '🥚', 'Common', 11, 'regen', 'hatch', 'dragon'],
  ['Candy Dragon', '🐉', '🍭', 'Common', 12, 'coin', 'candy', 'dragon'],
  ['Ember Dragon', '🐉', '🔥', 'Rare', 40, 'crit', 'ember', 'dragon'],
  ['Forest Dragon', '🐉', '🌿', 'Rare', 44, 'regen', 'forest', 'dragon'],
  ['Desert Wyvern', '🐲', '🏜️', 'Rare', 47, 'haste', 'wyvern', 'dragon'],
  ['Frost Dragon', '🐉', '❄️', 'Epic', 150, 'guard', 'frost', 'dragon'],
  ['Storm Dragon', '🐉', '⚡', 'Epic', 175, 'haste', 'storm', 'dragon'],
  ['Tide Dragon', '🐲', '🌊', 'Epic', 195, 'ls', 'tide', 'dragon'],
  ['Venom Dragon', '🐉', '☠️', 'Epic', 208, 'ls', 'venom', 'dragon'],
  ['Magma Dragon', '🐉', '🌋', 'Legendary', 640, 'crit', 'magma', 'dragon'],
  ['Crystal Dragon', '🐉', '💎', 'Legendary', 740, 'guard', 'crystal', 'dragon'],
  ['Shadow Dragon', '🐉', '🌑', 'Legendary', 840, 'ls', 'shadow', 'dragon'],
  ['Jade Dragon', '🐲', '🍃', 'Legendary', 895, 'xp', 'jade', 'dragon'],
  ['Hydra', '🐍', '🐉', 'Legendary', 780, 'ls', 'hydra', 'beast'],
  ['Bone Dragon', '🐉', '💀', 'Mythic', 1900, 'ls', 'bone', 'dragon'],
  ['Mecha Dragon', '🐉', '⚙️', 'Mythic', 2500, 'ult', 'mecha', 'dragon'],
  ['Cerberus', '🐕', '🔥', 'Mythic', 2850, 'guard', 'cerb', 'beast'],
  ['Gemini Dragon', '🐉', '♊', 'Mythic', 3150, 'crit', 'gemini', 'dragon'],
  ['Celestial Dragon', '🐉', '✨', 'Divine', 6400, 'regen', 'celestial', 'dragon'],
  ['Verity', '🐈', '😇', 'Divine', 7000, 'ult', 'verity', 'beast'],
  ['Rainbow Dragon', '🐉', '🌈', 'Divine', 8300, 'coin', 'rainbow', 'dragon'],
  ['Cosmic Dragon', '🐉', '🌌', 'Secret', 52000, 'ult', 'cosmic', 'dragon'],
  ['OG Dragon', '🐉', '👑', 'OG', 390000, 'crit', 'og', 'dragon']
];
for (const [n, b, g, tier, p, tr, dr, grp] of MYTH) PETS.push({ id: n.toLowerCase().replace(/[^a-z0-9]/g, ''), n, e: b + g, b, g, tier, p, price: 0, cur: 'x', fan: 1, tr, dr, grp });
for (const p of PETS) if (!p.b) { p.b = p.e; p.g = ''; }
const PET_MAP = Object.create(null);
for (const p of PETS) { if (PET_MAP[p.id]) throw new Error('duplicate pet id ' + p.id); PET_MAP[p.id] = p; }
if (PETS.length !== 256) throw new Error('pet table should hold 256 pets, has ' + PETS.length);
const FAN_TOTAL = PETS.filter(p => p.fan).length; // 200 fantasy pets + the 23 mythical creatures


const TRAIT = {
  chick: 'regen', cat: 'crit', dog: 'guard', otter: 'xp', bunny: 'haste', duck: 'coin',
  fox: 'crit', wolf: 'ls', panda: 'guard', owl: 'xp', cub: 'haste', frog: 'regen',
  unicorn: 'ult', eagle: 'crit', croc: 'guard', shark: 'ls', tiger: 'haste',
  dragon: 'crit', kraken: 'ls', phoenix: 'regen', mammoth: 'guard', bear: 'guard',
  alien: 'ult', mecha: 'guard', genie: 'coin', trex: 'ls',
  angel: 'regen', stag: 'ult', whale: 'xp', bean: 'crit', cube: 'haste', goose: 'coin', pixel: 'ult'
};
for (const p of PETS) { p.tr = p.tr || TRAIT[p.id] || 'crit'; p.tv = 0.012 * (TIERS.indexOf(p.tier) + 1); }
const OG_PETS = PETS.filter(p => p.tier === 'OG');
const BY_TIER = {};
for (const t of TIERS) BY_TIER[t] = PETS.filter(p => p.tier === t);
const baseCount = u => Object.keys(u.pets).filter(id => PET_MAP[id]).length; // how many different NORMAL pets (Neon / Mega / hybrids are not counted twice)

/* ---------- v7 dynamic pets ----------
   Neon / Mega Neon pets and Fusing-Machine hybrids are NOT stored in PETS. They are derived from their id, so nothing has to be
   saved besides the id (trading, equipping, the profile and every admin command just work):
     neon_<pet>   mega_<pet>   fz_<petA>_<petB>   (A < B, letters/digits only so the underscores are unambiguous)
   The client has a mirror of this resolver (petOf) and a test checks both give identical pets. */
const VARS = { neon: { n: 'Neon', pm: 3, tm: 1.5, dm: 4 }, mega: { n: 'Mega Neon', pm: 10, tm: 2.5, dm: 16 } };
const HYB = { pm: 1, tm: 0.8 };
const DYN = new Map();
const nameCore = s => String(s).replace(/^OG /, '');
function hybHi(a, b) { // the stronger of two pets: higher tier, then power, then id
  const d = TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier);
  return d > 0 || (d === 0 && (a.p > b.p || (a.p === b.p && a.id < b.id))) ? a : b;
}
function hybName(a, b) { // the stronger pet lends its first word, the other its last: Dragon + Fox = "Dragon Fox"
  const hi = hybHi(a, b), lo = hi === a ? b : a;
  const w1 = nameCore(hi.n).split(' ')[0], w2 = nameCore(lo.n).split(' ').pop();
  if (w1 === w2) return nameCore(lo.n) + ' Twin';
  const n = w1 + ' ' + w2;   // two dragons would give back one of their own names (Frost + Ember = "Frost Dragon"): make it "Frost-Ember Dragon" instead
  return n === nameCore(hi.n) || n === nameCore(lo.n) ? w1 + '-' + nameCore(lo.n).split(' ')[0] + ' ' + w2 : n;
}
function mkVariant(b, kind) {
  const V = VARS[kind];
  return { id: kind + '_' + b.id, n: V.n + ' ' + b.n, e: b.e, b: b.b, g: b.g, tier: b.tier, p: Math.round(b.p * V.pm), price: 0, cur: 'x', v: kind, base: b.id, tr: b.tr, tv: b.tv * V.tm, fan: b.fan ? 1 : 0 };
}
function mkHybrid(a, b) {
  const hi = hybHi(a, b), lo = hi === a ? b : a;
  return { id: 'fz_' + a.id + '_' + b.id, n: hybName(a, b), e: hi.b + lo.b, b: hi.b, g: lo.b, tier: hi.tier, p: Math.round((a.p + b.p) * HYB.pm), price: 0, cur: 'x', hy: [a.id, b.id], tr: hi.tr, tr2: lo.tr, tv: hi.tv * HYB.tm, fan: 0 };
}
function petById(id) {
  if (typeof id !== 'string' || id.length > 64) return null;
  const hit = PET_MAP[id];
  if (hit) return hit;
  let d = DYN.get(id);
  if (d) return d;
  let m;
  if ((m = /^(neon|mega)_([a-z0-9]+)$/.exec(id))) { const b = PET_MAP[m[2]]; if (b) d = mkVariant(b, m[1]); }
  else if ((m = /^fz_([a-z0-9]+)_([a-z0-9]+)$/.exec(id))) { const a = PET_MAP[m[1]], b = PET_MAP[m[2]]; if (a && b && m[1] < m[2]) d = mkHybrid(a, b); }
  if (d) DYN.set(id, d);
  return d || null;
}

const REALMS = [
  { id: 0, n: 'Verdant Hollow', e: '🌿', hue: 130, tag: 'Where every swamp has a king.' },
  { id: 1, n: 'Cinder Wastes', e: '🔥', hue: 18, tag: 'The sand is glass. The wind is fire.' },
  { id: 2, n: 'Frostbite Reach', e: '❄️', hue: 195, tag: 'Silence, snow, and something awake beneath it.' },
  { id: 3, n: 'Static City', e: '🌆', hue: 300, tag: 'Neon rain. Hostile machines.' },
  { id: 4, n: 'Gloomspire', e: '🦇', hue: 265, tag: 'A tower of unquiet dead.' },
  { id: 5, n: 'The Exploded Core', e: '💥', hue: 45, tag: 'Where the universe went off.' },
  { id: 6, n: 'The Silly Dimension', e: '🎩', hue: 330, tag: 'Nobody here takes this seriously. The bosses do.' },
  { id: 7, n: 'Abyssal Trench', e: '🌊', hue: 210, tag: 'Pressure, bubbles, and things with too many teeth.', dim: 1 },
  { id: 8, n: 'Candy Cataclysm', e: '🍭', hue: 350, tag: 'Everything is delicious. Everything wants you gone.', dim: 1 },
  { id: 9, n: 'Mushroom Mire', e: '🍄', hue: 85, tag: 'The whole forest is one very angry organism.', dim: 1 },
  { id: 10, n: 'Clockwork Citadel', e: '⚙️', hue: 38, tag: 'Every second is a trap. Every trap is on time.', dim: 1 },
  { id: 11, n: 'Thunder Peaks', e: '⛈️', hue: 250, tag: 'Mountains that argue with the sky.', dim: 1 },
  { id: 12, n: 'Pixel Plains', e: '🕹️', hue: 160, tag: 'Texture not found. Boss found.', dim: 1 },
  { id: 13, n: 'The Galactic Core', e: '🌌', hue: 280, tag: 'The center of everything. It noticed you.', dim: 1, core: 1 }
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
  ['architects', 'Chris & Adam, The Architects', '🛠️', 'They Built This. They Can Break It.', 'slam,nova,barrage,freeze,drain,curse,burn,poison,summon,heal,nova', 5, 0],
  ['adam', 'Adam Primemin', '🎩', 'Prime Minister of Chaos', 'strike,confuse,leap,summon,heal', 6, 0],
  ['kai', 'Kai Tini', '🍸', 'The Nini With the Confusion Rays', 'confuse,confuse,barrage,blink,nova', 6, 25],
  ['lagsalot', 'Sir Lagsalot', '🐌', 'Knight of Eternal Buffering', 'charge,slam,freeze,shockwave', 6, -25],
  ['gigawatt', 'Grandma Gigawatt', '👵', 'Knits With Lightning', 'barrage,nova,rain,drain,confuse', 6, 50],
  ['calamari', 'Captain Calamari', '🦑', 'Terror of the Bathtub Seas', 'poison,charge,leap,curse,rain', 6, -50],
  ['nini', 'The Final Nini', '🥸', 'Chief of Confusion, Lord of Nini', 'confuse,confuse,rain,leap,blink,shockwave,nova', 6, 80]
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

// ---- New dimensions (realms 7-12) + the Galactic Core (13). Each has custom bosses (4 per dimension, in order of difficulty).
// [id, name, emoji, title, attack kit, realm, hue offset]
const GD = [
  ['jellyfinn', 'Dr. Jellyfinn', '🪼', 'Zapper of the Shallows', 'poison,nova,confuse', 7, 0],
  ['lantern', 'Lady Lanternjaw', '🐟', 'The Light at the End of the Tunnel', 'blink,drain,barrage', 7, 25],
  ['brineclaw', 'Baron Brineclaw', '🦀', 'Crab King of the Crushing Deep', 'slam,shockwave,charge', 7, -20],
  ['maelstrom', 'Madame Maelstrom', '🌀', 'Whirlpool in High Heels', 'rain,nova,freeze,summon', 7, 45],
  ['sprinkles', 'Sergeant Sprinkles', '🧁', 'Drill Instructor of Frosting', 'barrage,strike,summon', 8, 0],
  ['gobstop', 'Gobstopper Gus', '🍬', 'Sticks To Everything', 'freeze,poison,slam', 8, 22],
  ['lollipopa', 'Lady Lollipopa', '🍭', 'Sweet Tooth, Sour Temper', 'leap,rain,burn', 8, -22],
  ['cavity', 'King Cavity', '🦷', 'Nightmare of Every Dentist', 'drain,curse,nova,shockwave', 8, 40],
  ['puffball', 'Puffball Pete', '🍄', 'Cloud of Regret', 'poison,nova,confuse', 9, 0],
  ['mycelia', 'Mycelia the Mother Root', '🕸️', 'The Network Beneath Your Feet', 'summon,heal,drain', 9, 20],
  ['truffle', 'Truffle Tyrant', '🐗', 'Pig of the Fungal Court', 'charge,slam,leap', 9, -25],
  ['fungulus', 'The Grand Fungulus', '🧫', 'The Fun Guy Gone Wrong', 'confuse,curse,nova,rain', 9, 40],
  ['tickerton', 'Tickerton', '🤖', 'Keeper of the Seconds', 'strike,barrage,blink', 10, 0],
  ['gearhart', 'Gearhart the Grinder', '⚙️', 'Teeth All The Way Down', 'slam,shockwave,charge', 10, 20],
  ['pendulum', 'Professor Pendulum', '🕰️', 'Swings Both Ways', 'rain,leap,freeze', 10, -20],
  ['overtime', 'Old Man Overtime', '⏳', 'Always Working Late', 'freeze,curse,heal,nova', 10, 35],
  ['voltvulture', 'Volt Vulture', '🦅', 'Scavenger of Static', 'barrage,blink,strike', 11, 0],
  ['cumulo', 'Cumulo the Cranky', '☁️', 'A Cloud With Opinions', 'rain,nova,poison', 11, 25],
  ['thundra', 'Stormcaller Thundra', '🌩️', 'Lightning in a Bottle (Cracked)', 'nova,confuse,burn', 11, -25],
  ['gale', 'Gale Force Gertrude', '🌪️', 'Blows Your Mind and Everything Else', 'charge,rain,shockwave,confuse', 11, 45],
  ['glitchy', 'Glitchy Gus', '👾', 'Texture Not Found', 'blink,confuse,strike', 12, 0],
  ['lowpoly', 'Lord Low-Poly', '🔷', 'Has Exactly Six Triangles', 'slam,charge,shockwave', 12, 25],
  ['pixelle', 'Princess Pixelle', '👸', 'Her Castle Is In Another Game', 'summon,heal,barrage', 12, -25],
  ['savefile', 'The Corrupted Save File', '💾', 'Lost 100 Hours of Progress', 'curse,drain,nova,confuse', 12, 40],
  ['zorgon', 'Warlord Zorgon-9', '👽', 'Conqueror of the Seventh Arm', 'barrage,nova,charge,burn', 13, 0],
  ['galaxybrain', 'The Galaxy Brain', '🧠', 'Big Brain, Bigger Problems', 'confuse,nova,drain,rain,curse', 13, 40],
  ['bertha', 'Black Hole Bertha', '🕳️', 'Eats Light For Breakfast', 'drain,shockwave,nova,freeze,summon', 13, -40],
  ['ninipr', 'Nini Prime', '🥸', 'Devourer of Dimensions', 'confuse,confuse,rain,leap,blink,shockwave,nova,curse', 13, 80]
];
// ---- ADMIN-ABUSE bosses (v5): 24 bosses that ONLY an admin can summon (summon_<id> [me|all|name]).
// They never appear in the campaign, Galaxy, rifts, tower, horde, rush, daily, INDEX or bestiary, and are tuned to the fighters' real power.
// [id, name, emoji, title, signature attacks, hue, hp x, dmg x, attack-delay x, telegraph x, power tier, bounty x, arena realm, flags]
const AD = [
  ['adminbot', 'Admin Bot 3000', '🤖', 'Ban Hammer Included', 'strike,barrage,blink,shockwave', 205, 1.3, 1.0, 1.0, 1.0, 5, 4, 5, ''],
  ['banhammer', 'The Ban Hammer', '🔨', 'Bonk. Session Over.', 'slam,shockwave,charge,leap', 18, 1.6, 1.5, 1.15, 1.15, 5, 5, 1, ''],
  ['lagdemon', 'Lag Demon', '📶', 'Teleports Because Ping', 'blink,blink,barrage,confuse', 160, 1.0, 0.9, 0.8, 0.7, 5, 5, 3, ''],
  ['nullptr', 'Null Pointer', '🕳️', 'Segfault In Human Form', 'confuse,curse,drain,nova', 270, 1.2, 1.1, 1.0, 0.9, 6, 5, 12, ''],
  ['glassgary', 'Glass Cannon Gary', '💎', 'One Hit From Retirement', 'barrage,charge,nova,blink', 185, 0.2, 2.4, 0.75, 0.8, 5, 5, 8, ''],
  ['titanterry', 'Titan Terry', '🗿', 'Ten Times The Health', 'slam,shockwave,rain,heal', 35, 9, 0.8, 1.35, 1.3, 5, 8, 2, 'big'],
  ['sleepysam', 'Sleepy Sam', '😴', 'Zzz... Attack... Zzz', 'heal,summon,freeze,slam', 230, 2.5, 1.0, 2.4, 1.7, 5, 6, 9, ''],
  ['frenzyfred', 'Frenzy Fred', '🌪️', 'Does Everything At Once', 'strike,barrage,blink,charge', 130, 1.5, 0.65, 0.42, 0.7, 6, 6, 11, ''],
  ['vladvamp', 'Vampire Vlad', '🧛', 'Heals When He Hits', 'drain,curse,blink,strike', 350, 1.4, 1.1, 1.0, 1.0, 6, 6, 4, 'vamp'],
  ['rageraul', 'Rage-Quit Raul', '😡', 'Starts At Maximum Anger', 'strike,charge,slam,barrage', 0, 1.3, 1.3, 0.85, 0.9, 6, 6, 1, 'enrage'],
  ['dopedave', 'Doppel Dave', '👥', 'There Are Two Of Him', 'summon,summon,blink,strike', 290, 1.2, 0.9, 1.0, 1.0, 5, 5, 6, ''],
  ['nukenick', 'Nuke Nick', '☢️', 'Nova Enthusiast', 'nova,nova,shockwave,rain', 75, 1.5, 1.2, 1.1, 1.0, 7, 6, 5, ''],
  ['frostfiona', 'Frostbite Fiona', '🥶', 'Freezes Your Browser Too', 'freeze,curse,nova,rain', 195, 1.4, 1.0, 1.0, 1.0, 6, 6, 2, ''],
  ['infernoian', 'Inferno Ian', '🔥', 'Lights Up Every Server', 'burn,nova,leap,charge', 20, 1.4, 1.1, 0.95, 1.0, 6, 6, 1, ''],
  ['venomvera', 'Venom Vera', '🐍', 'Bites. Then Bites Again.', 'poison,drain,curse,confuse', 105, 1.3, 1.0, 0.9, 0.95, 6, 6, 9, ''],
  ['thunderthad', 'Thunder Thad', '⚡', 'Shocked You Logged In', 'barrage,blink,charge,shockwave', 55, 1.3, 1.15, 0.85, 0.85, 6, 6, 11, ''],
  ['maxwell', 'Maxwell The Server Cat', '🐱', 'Owns The Server. Knocks Things Off.', 'confuse,blink,leap,strike', 25, 1.6, 1.0, 1.0, 0.9, 7, 7, 8, ''],
  ['cannonball', 'Captain Cannonball', '🏴‍☠️', 'Fires Everything He Owns', 'barrage,rain,nova,shockwave', 215, 1.5, 1.1, 0.95, 1.0, 7, 7, 7, ''],
  ['cheesechad', 'Cheese Chad', '🧀', 'Dangerously Dairy', 'slam,summon,heal,charge', 48, 2.0, 1.0, 1.1, 1.1, 6, 6, 8, ''],
  ['chaosclown', 'Chaos Clown', '🤡', 'Honk. Honk. Hit.', 'confuse,leap,rain,blink', 320, 1.4, 1.0, 0.9, 0.85, 7, 7, 6, ''],
  ['ghostgordon', 'Ghost Gordon', '👻', "Can't Hit What Isn't There", 'blink,curse,drain,confuse', 255, 1.5, 1.1, 0.9, 0.8, 7, 7, 4, ''],
  ['robotrick', 'Roboto Rick', '🦾', 'Never Skips Leg Day', 'charge,shockwave,barrage,heal', 195, 1.8, 1.1, 1.0, 1.0, 7, 7, 10, ''],
  ['omegaadmin', 'Omega Admin', '😈', 'Absolute Power. Absolutely.', 'nova,confuse,drain,rain,curse,shockwave', 285, 3.0, 1.5, 0.7, 0.8, 9, 15, 13, 'big,vamp,enrage'],
  ['godmode', 'God Mode Gerald', '😇', 'Cannot Be Stopped. Can Be Beaten.', 'heal,nova,summon,blink,freeze,leap', 50, 5, 1.3, 0.85, 0.9, 9, 12, 13, 'big']
];
const ADM0 = BD.length + GD.length; // first admin-boss index (right after the dimension bosses)
const CAMP = BD.length; // campaign roster is boss 0 .. CAMP-1; everything after is a dimension / galaxy boss (admin bosses sit at the very end)
const BOSSES = BD.concat(GD).map((b, i) => {
  const gal = i >= CAMP;
  const gi = i - CAMP;
  const tier = gal ? gi % 4 : 0;
  const dimN = gal ? Math.floor(gi / 4) : 0;
  const ei = gal ? (dimN >= 6 ? 38 + tier : 14 + dimN * 3 + tier * 2) : i; // "equivalent campaign index": used for display stats and drop tiers
  const o = {
    idx: i, id: b[0], n: b[1], e: b[2], sub: b[3], atk: b[4].split(','), realm: b[5],
    hue: (REALMS[b[5]].hue + b[6] + 360) % 360,
    hp: Math.round(220 * Math.pow(1.38, ei)),
    dmg: Math.round(9 * Math.pow(1.12, ei)),
    rate: Math.max(1.0, 2.6 - ei * 0.04),
    coin: Math.round(55 * Math.pow(1.42, ei)),
    xp: Math.round(45 * Math.pow(1.38, ei)),
    drop: dropTiers(ei),
    chance: ei >= 30 ? 0.5 : 0.35,
    big: gal ? tier === 3 : (i % 6 === 5 || i === 36)
  };
  if (gal) { o.gal = true; o.tier = tier; }
  return o;
}).concat(AD.map((a, k) => {
  const ei = 38 + a[10];
  return {
    idx: ADM0 + k, id: a[0], n: a[1], e: a[2], sub: a[3], atk: a[4].split(','), realm: a[12], hue: a[5],
    hp: Math.round(220 * Math.pow(1.38, ei) * a[6]), dmg: Math.round(9 * Math.pow(1.12, ei) * a[7]), rate: 1.0,
    coin: Math.round(55 * Math.pow(1.42, ei) * a[11]), xp: Math.round(45 * Math.pow(1.38, ei) * a[11]),
    drop: ['Divine', 'Secret'], chance: 0.6, big: /big/.test(a[13]),
    adm: true, hm: a[6], dm: a[7], rm: a[8], tm: a[9], at: a[10], bounty: a[11], vamp: /vamp/.test(a[13]), enrage: /enrage/.test(a[13])
  };
}));
if (BOSSES[ADM0] && BOSSES[ADM0].id !== AD[0][0]) throw new Error('admin boss index mismatch');
const LAST = CAMP - 1; // last CAMPAIGN boss index
const DIM_BOSSES = {}; // realm -> dimension boss indexes (7..13)
const OLD_BOSSES = {}; // realm -> campaign boss indexes (0..6)
for (const bb of BOSSES) { if (bb.adm) continue; const T = bb.gal ? DIM_BOSSES : OLD_BOSSES; (T[bb.realm] = T[bb.realm] || []).push(bb.idx); }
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
  heal: { tele: 1.5, none: true, l: 'REGROW' },
  leap: { tele: 2.2, m: 1.9, par: false, l: 'METEOR LEAP', shape: 'circle', r: 3.4 },
  charge: { tele: 1.5, m: 1.5, par: false, l: 'BULL RUSH', shape: 'line', w: 2.6 },
  rain: { tele: 1.7, m: 0.9, par: false, l: 'SKYFALL', shape: 'multi', r: 2.0 },
  confuse: { tele: 1.4, m: 0.45, par: false, l: 'CONFUSION RAYS', shape: 'cone', half: 0.42, len: 12, conf: 5 },
  shockwave: { tele: 1.5, m: 1.5, par: false, l: 'STOMP WAVE', shape: 'circle', r: 6.8, self: true },
  blink: { tele: 0.75, m: 1.2, par: true, l: 'SHADOW BLINK', shape: 'blink' }
};
// Every boss gets exactly 10 distinct attacks: signature moves first, then the Kirby-style leap, then a seeded fill.
const ATK_POOL = ['strike', 'slam', 'barrage', 'nova', 'poison', 'burn', 'drain', 'curse', 'freeze', 'summon', 'heal', 'leap', 'charge', 'rain', 'confuse', 'shockwave', 'blink'];
for (const b of BOSSES) {
  const kit = [...new Set(b.atk)];
  if (!kit.includes('leap')) kit.push('leap');
  const rn = seeded(hashStr(b.id));
  const rest = ATK_POOL.filter(a => !kit.includes(a)).map(a => [rn(), a]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
  while (kit.length < 10 && rest.length) kit.push(rest.shift());
  b.atk = kit.slice(0, 10);
}
const ARENA_R = 11;

/* ---------- Galaxy Conquest constants ---------- */
const GAL_JUMPS = 6;
const WARPS = [
  { n: 'Drift', e: '🚀', hp: 1.0, dmg: 1.0, rew: 1.0, tele: 1.0 },
  { n: 'Cruise', e: '🛸', hp: 1.5, dmg: 1.25, rew: 1.6, tele: 0.95 },
  { n: 'Hyperdrive', e: '⚡', hp: 2.2, dmg: 1.55, rew: 2.4, tele: 0.88 },
  { n: 'Ludicrous Speed', e: '☄️', hp: 3.2, dmg: 1.9, rew: 3.6, tele: 0.8 },
  { n: 'Nini Speed', e: '🥸', hp: 4.8, dmg: 2.4, rew: 5.5, tele: 0.72 }
];
const RISKS = [
  { n: 'SAFE', e: '🟢', hp: 0.85, dmg: 0.9, rew: 0.9, drop: 0.8 },
  { n: 'STANDARD', e: '🟡', hp: 1, dmg: 1, rew: 1.15, drop: 1 },
  { n: 'RISKY', e: '🔴', hp: 1.3, dmg: 1.25, rew: 1.9, drop: 1.8 }
];
// Boss strength for dimension / galaxy fights, scaled to the player's campaign progress (base = campaign stage).
// t = how deep into the run / dimension (0 = about a boss below your stage, 8 = a few bosses beyond it).
function galStats(base, t, warp) {
  const vi = Math.max(0, base - 1 + t * 0.5);
  const W = WARPS[clampN(warp, 0, WARPS.length - 1)];
  return {
    vi, hp: 220 * Math.pow(1.38, vi) * W.hp, dmg: 9 * Math.pow(1.12, vi) * W.dmg,
    coin: 55 * Math.pow(1.42, vi) * 0.85 * W.rew, xp: 45 * Math.pow(1.38, vi) * 0.85 * W.rew,
    rate: Math.max(0.95, 2.6 - vi * 0.04)
  };
}
function riftLock(u, i, d) {
  const b = BOSSES[i];
  if (!b || !b.gal) return 'That boss does not live in a dimension';
  if (u.admin) return null;
  if (u.stage < 6) return 'Beat Verdana (Stage 6) to unlock Dimension Rifts';
  const beat = bb => u.bd[bb.id] !== undefined;
  if (b.realm === 13 && u.gal.wins < 1) return 'Conquer the Galaxy once to unlock the Galactic Core';
  if (b.realm >= 8 && b.realm <= 12) { const prev = BOSSES[DIM_BOSSES[b.realm - 1][3]]; if (!beat(prev)) return 'Defeat ' + prev.n + ' to unlock ' + REALMS[b.realm].n; }
  if (b.tier > 0) { const prev = BOSSES[DIM_BOSSES[b.realm][b.tier - 1]]; if (!beat(prev)) return 'Defeat ' + prev.n + ' first'; }
  if (d >= 1 && u.bd[b.id] === undefined) return 'Beat this boss on Normal first';
  if (d >= 2 && (u.bd[b.id] || 0) < 1) return 'Beat this boss on Hard first';
  return null;
}
function riftT(b) { return b.realm === 13 ? 6 + b.tier * 1.2 : (b.realm - 7) * 0.9 + b.tier * 1.2; }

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
// ---- ADMIN ABUSE events (v5): 57 extra timed events.  m = multipliers, a = extra hero stats, rain = a gift that pours on everyone online.
// [id, label, multipliers, hero stats, rain kind]
const ABUSE = [
  // drops
  ['drop2', '🎁 2x Drops', { drops: 2, rdrops: 2 }],
  ['drop3', '🎁 3x Drops', { drops: 3, rdrops: 3 }],
  ['drop5', '🎁 5x Drops', { drops: 5, rdrops: 5 }],
  ['drop10', '🎁 10x Drops', { drops: 10, rdrops: 10 }],
  ['dropmax', '💎 DROP APOCALYPSE (50x drops)', { drops: 50, rdrops: 25 }],
  ['relicstorm', '🏺 Relic Storm (5x relic drops)', { rdrops: 5 }],
  ['luckyeggs', '🥚 Lucky Eggs (rare hatches)', { luck: 3 }],
  ['shinyfever', '✨ Shiny Fever (10x shiny chance)', { shiny: 10 }],
  // drapkins
  ['drap2', '🎃 2x Drapkins', { drap: 2 }],
  ['drap3', '🎃 3x Drapkins', { drap: 3 }],
  ['drap5', '🎃 5x Drapkins', { drap: 5 }],
  // coins & xp
  ['x3coins', '🪙 3x Coins', { coins: 3 }],
  ['x10coins', '🪙 10x Coins', { coins: 10 }],
  ['x100coins', '💰 100x Coins', { coins: 100 }],
  ['x3xp', '⭐ 3x XP', { xp: 3 }],
  ['x5xp', '⭐ 5x XP', { xp: 5 }],
  ['x10xp', '⭐ 10x XP', { xp: 10 }],
  ['bountyhour', '🏆 Bounty Hour (3x boss rewards)', { brew: 3 }],
  // galaxy + shop
  ['stars2', '🌟 2x Galaxy Stars', { gstars: 2 }],
  ['stars3', '🌟 3x Galaxy Stars', { gstars: 3 }],
  ['sale90', '🏷️ 90% OFF Shop', { shop: 0.1 }],
  ['freeshop', '🆓 Everything costs 1', { shop: 0.0001 }],
  // combos
  ['megahappy', '🎉 MEGA Happy Hour (3x coins/XP, 2x drops/drapkins)', { coins: 3, xp: 3, drops: 2, drap: 2 }],
  ['godhour', '👑 GOD HOUR (5x everything)', { coins: 5, xp: 5, drops: 5, rdrops: 5, drap: 5, gstars: 2, dmg: 2 }],
  ['adminabuse', '😈 ADMIN ABUSE (everything is broken)', { coins: 10, xp: 10, drops: 10, rdrops: 5, drap: 5, gstars: 3, dmg: 5, php: 2 }, { ult: 1, cdr: 0.4, crit: 0.3, ls: 0.15 }],
  // bosses
  ['bossglass', '🔮 Glass Bosses (10% HP)', { bhp: 0.1 }],
  ['bosstitan', '🗿 Titan Bosses (3x HP, 3x rewards)', { bhp: 3, brew: 3 }],
  ['bosshell', '🔥 Hell Bosses (3x HP, 3x damage, 5x rewards)', { bhp: 3, bdmg: 3, brew: 5 }],
  ['bossfrenzy', '🌪️ Frenzy Bosses (attack twice as fast)', { brate: 0.5, btele: 0.8, brew: 2 }],
  ['bosssleepy', '😴 Sleepy Bosses (very slow)', { brate: 2.5, btele: 1.6 }],
  ['bossgentle', '🧸 Gentle Bosses (10% damage)', { bdmg: 0.1 }],
  // heroes
  ['powersurge', '⚡ Power Surge (3x player damage)', { dmg: 3 }],
  ['onepunch', '👊 One-Punch Hour (20x player damage)', { dmg: 20 }],
  ['ironskin', '🛡️ Iron Skin (3x player HP)', { php: 3 }],
  ['vampire', '🧛 Vampire Hour (heal when you hit)', {}, { ls: 0.35 }],
  ['ultcharge', '💥 Ult Overcharge (full ult, 3x charge)', {}, { ult: 2, ultStart: 100 }],
  ['coolchaos', '❄️ Cooldown Chaos (skills recharge 4x faster)', { cd: 0.25 }],
  ['critfest', '🎯 Crit Fest (+50% crit chance)', {}, { crit: 0.5 }],
  ['staminaparty', '🏃 Stamina Party (dodge all day)', {}, { stamR: 3 }],
  ['regenboom', '💚 Regen Boom (heal 8% HP every second)', {}, { regen: 1 }],
  ['thornsday', '🌵 Thorns Day (reflect all damage)', {}, { thorns: 1 }],
  // rain
  ['drapkinrain', '🎃 DRAPKIN RAIN', {}, {}, 'drap'],
  ['drapkinstorm', '🎃🎃 DRAPKIN STORM', {}, {}, 'drapstorm'],
  ['coinrain', '🪙 COIN RAIN', {}, {}, 'coin'],
  ['moneystorm', '💰 MONEY STORM', {}, {}, 'money'],
  ['xprain', '⭐ XP RAIN', {}, {}, 'xp'],
  ['petrain', '🐾 PET RAIN', {}, {}, 'pet'],
  ['rarepetrain', '💎 RARE PET RAIN', {}, {}, 'rarepet'],
  ['eggrain', '🥚 EGG RAIN', {}, {}, 'egg'],
  ['fanrain', '🦄 FANTASY EGG RAIN', {}, {}, 'fegg'],
  ['cosmicrain', '🌌 COSMIC EGG RAIN', {}, {}, 'cegg'],
  ['relicrain', '🏺 RELIC RAIN', {}, {}, 'relic'],
  ['starrain', '🌟 GALAXY STAR RAIN', {}, {}, 'star'],
  ['giftrain', '🎁 GIFT RAIN', {}, {}, 'gift'],
  ['levelrain', '📈 LEVEL RAIN', {}, {}, 'level'],
  ['skillrain', '🧠 SKILL POINT RAIN', {}, {}, 'skill'],
  ['shinyrain', '✨ SHINY RAIN', {}, {}, 'shiny'],
  ['itemrain', '🧪 ITEM RAIN', {}, {}, 'item'],
  ['cosrain', '👑 COSMETIC RAIN', {}, {}, 'cos']
];
for (const [id, label, m, a, rain] of ABUSE) EVENTS[id] = { label, m: m || {}, a: a || {}, rain: rain || '', abuse: 1 };
const AVATARS = [['🧙', 1], ['🥷', 3], ['🦸', 6], ['🧛', 10], ['🤺', 14], ['👸', 18], ['🧝', 24], ['🤴', 30], ['🧑‍🚀', 40], ['🦹', 50], ['🐲', 65], ['👑', 80]];

const ACH = [
  { id: 'first', n: 'First Blood', d: 'Defeat a boss', t: u => u.kills >= 1, c: 100, dr: 1 },
  { id: 'hunter', n: 'Hunter', d: 'Defeat 25 bosses', t: u => u.kills >= 25, c: 800, dr: 3 },
  { id: 'slayer', n: 'Boss Slayer', d: 'Defeat 100 bosses', t: u => u.kills >= 100, c: 5000, dr: 10 },
  { id: 'duelist', n: 'Duelist', d: 'Win 5 PvP matches', t: u => u.wins >= 5, c: 500, dr: 2 },
  { id: 'champ', n: 'Arena Champion', d: 'Win 25 PvP matches', t: u => u.wins >= 25, c: 4000, dr: 8 },
  { id: 'coll10', n: 'Collector', d: 'Own 10 different pets', t: u => baseCount(u) >= 10, c: 800, dr: 3 },
  { id: 'coll25', n: 'Zookeeper', d: 'Own 25 different pets', t: u => baseCount(u) >= 25, c: 8000, dr: 15 },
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
  { id: 'nightmare', n: 'Nightmare Fuel', d: 'Beat any boss on Nightmare', t: u => Object.values(u.bd || {}).some(v => v >= 2), c: 10000, dr: 20 },
  { id: 'gal1', n: 'Star Sailor', d: 'Clear 3 jumps in Galaxy Conquest', t: u => u.gal.best >= 3, c: 2500, dr: 6 },
  { id: 'gal2', n: 'Galaxy Conquered', d: 'Win a Galaxy Conquest run', t: u => u.gal.wins >= 1, c: 25000, dr: 25 },
  { id: 'gal3', n: 'Cartographer', d: 'Collect Star Shards from 10 dimensions', t: u => Object.keys(u.gal.shards).length >= 10, c: 15000, dr: 20 },
  { id: 'gal4', n: 'Star Hoarder', d: 'Earn 50 Galaxy Stars', t: u => u.gal.stars >= 50, c: 30000, dr: 30 },
  { id: 'gal5', n: 'Nini Speed', d: 'Win Galaxy Conquest on Warp 4', t: u => u.gal.top >= 4, c: 120000, dr: 60 },
  { id: 'rift1', n: 'Rift Walker', d: 'Defeat a boss in every new dimension', t: u => [7, 8, 9, 10, 11, 12].every(rid => (DIM_BOSSES[rid] || []).some(i => u.bd[BOSSES[i].id] !== undefined)), c: 20000, dr: 20 },
  { id: 'neon1', n: 'Glow Up', d: 'Make a Neon pet in the Neon Machine', t: u => mkN(u, 'neon') >= 1, c: 3000, dr: 10 },
  { id: 'neon10', n: 'Neon Nights', d: 'Make 10 Neon pets', t: u => mkN(u, 'neon') >= 10, c: 20000, dr: 30 },
  { id: 'mega1', n: 'Mega Moment', d: 'Make a Mega Neon pet', t: u => mkN(u, 'mega') >= 1, c: 40000, dr: 60 },
  { id: 'hyb1', n: 'Mix Master', d: 'Fuse a hybrid pet in the Fusing Machine', t: u => mkN(u, 'hyb') >= 1, c: 3000, dr: 10 },
  { id: 'hyb10', n: 'Chimera Keeper', d: 'Fuse 10 hybrid pets', t: u => mkN(u, 'hyb') >= 10, c: 20000, dr: 30 },
  { id: 'craft1', n: 'Crafty', d: 'Craft something in the Crafting Machine', t: u => mkN(u, 'craft') >= 1, c: 2000, dr: 6 },
  { id: 'rec100', n: 'Dust Collector', d: 'Recycle 100 pets', t: u => mkN(u, 'rec') >= 100, c: 8000, dr: 15 },
  { id: 'fan50', n: 'Fantasy Fan', d: 'Own 50 different fantasy pets', t: u => fanCount(u) >= 50, c: 30000, dr: 40 },
  { id: 'fan200', n: 'Fantasy Master', d: 'Own all ' + FAN_TOTAL + ' fantasy pets', t: u => fanCount(u) >= FAN_TOTAL, c: 500000, dr: 300 },
  { id: 'og1', n: 'OG Status', d: 'Own an OG pet', t: u => Object.keys(u.pets).some(id => PET_MAP[id] && PET_MAP[id].tier === 'OG'), c: 100000, dr: 120 }
];
const mkN = (u, k) => (u.mk && u.mk[k]) || 0;
const fanCount = u => { let n = 0; for (const id in u.pets) if (PET_MAP[id] && PET_MAP[id].fan) n += 1; return n; };


/* ---------- Hero classes ---------- */
const CLASSES = {
  knight: { id: 'knight', n: 'Knight', e: '🛡️', d: 'Tanky. Big sword, wide parry window. Slow but sturdy.', hp: 0.25, dmg: 0, dr: 0.08, crit: 0, spd: 6.2, range: 4.8, parry: 0.5, dodgeCost: 30 },
  archer: { id: 'archer', n: 'Archer', e: '🏹', d: 'Shoots from across the arena. Fast and deadly, but fragile.', hp: -0.12, dmg: 0.1, dr: 0, crit: 0.12, spd: 7.6, range: 18, parry: 0.34, dodgeCost: 24 },
  rider: { id: 'rider', n: 'Rodeo Rider', e: '🤠', d: 'An American cowboy on a charging bull. Fastest of all, hits hard up close.', hp: 0.1, dmg: 0.15, dr: 0.03, crit: 0.04, spd: 9.8, range: 5.8, parry: 0.38, dodgeCost: 22 }
};

/* ---------- Cosmetics ---------- */
const RARS = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic', 'Divine', 'Secret'];
const COSMETICS = [];
const cpr = (r, c) => c === 'd' ? [0, 6, 14, 30, 70, 150, 400][r] : [200, 900, 3500, 12000, 40000, 150000, 600000][r];
function cadd(id, n, e, slot, rar, o) {
  const x = Object.assign({ id, n, e, slot, rar: RARS[rar], price: cpr(rar, 'c'), cur: 'c' }, o || {});
  if (x.cur === 'd') x.price = cpr(rar, 'd') || 5;
  COSMETICS.push(x);
}
[['skin_crimson', 'Crimson Dye', '🟥', 0], ['skin_ocean', 'Ocean Dye', '🟦', 0], ['skin_forest', 'Forest Dye', '🟩', 0], ['skin_sun', 'Sunbeam Dye', '🟨', 1],
  ['skin_violet', 'Violet Dye', '🟪', 1], ['skin_shadow', 'Shadow Dye', '⬛', 2], ['skin_gold', 'Solid Gold', '🥇', 3], ['skin_neon', 'Neon Glow', '💚', 4],
  ['skin_ice', 'Frozen Skin', '🧊', 3], ['skin_lava', 'Lava Skin', '🌋', 4]].forEach(a => cadd(a[0], a[1], a[2], 'skin', a[3], a[3] >= 3 ? { cur: 'd' } : {}));
[['hat_party', 'Party Hat', '🥳', 0], ['hat_tophat', 'Top Hat', '🎩', 1], ['hat_wizard', 'Wizard Hat', '🧙', 1], ['hat_viking', 'Viking Helm', '🪓', 2], ['hat_pirate', 'Pirate Hat', '🏴‍☠️', 2],
  ['hat_horns', 'Demon Horns', '😈', 2], ['hat_bunny', 'Bunny Ears', '🐰', 1], ['hat_antenna', 'Alien Antenna', '👽', 2], ['hat_halo', 'Holy Halo', '😇', 3], ['hat_crown', 'Golden Crown', '👑', 4], ['hat_plume', 'Knight Plume', '🪶', 2], ['hat_goldcowboy', 'Golden Stetson', '🤠', 3]]
  .forEach(a => cadd(a[0], a[1], a[2], 'hat', a[3], a[3] >= 3 ? { cur: 'd' } : {}));
[['cape_red', 'Hero Cape', '🟥', 0], ['cape_royal', 'Royal Cape', '🟪', 1], ['cape_stars', 'Stars & Stripes', '🇺🇸', 2], ['cape_flame', 'Flame Cape', '🔥', 3], ['cape_bat', 'Bat Wings', '🦇', 2],
  ['cape_angel', 'Angel Wings', '🪽', 4], ['cape_dragon', 'Dragon Wings', '🐉', 4], ['cape_galaxy', 'Galaxy Cape', '🌌', 5]].forEach(a => cadd(a[0], a[1], a[2], 'cape', a[3], a[3] >= 3 ? { cur: 'd' } : {}));
[['aura_ember', 'Ember Aura', '🔥', 1], ['aura_frost', 'Frost Aura', '❄️', 1], ['aura_toxic', 'Toxic Aura', '☢️', 2], ['aura_electric', 'Storm Aura', '⚡', 2], ['aura_sakura', 'Sakura Aura', '🌸', 3],
  ['aura_holy', 'Holy Aura', '✨', 4], ['aura_void', 'Void Aura', '🕳️', 5], ['aura_rainbow', 'Rainbow Aura', '🌈', 5]].forEach(a => cadd(a[0], a[1], a[2], 'aura', a[3], a[3] >= 2 ? { cur: 'd' } : {}));
// 24 animations: each unlocked by defeating a boss (rarity rises with the boss)
const ANIM_SLOTS = ['trail', 'victory', 'entry'];
const ANIMS = [
  ['trail_spark', 'Spark Slash', '✨'], ['victory_spin', 'Victory Spin', '🌀'], ['entry_smoke', 'Smoke Bomb Entry', '💨'],
  ['trail_ember', 'Ember Slash', '🔥'], ['victory_flex', 'Mighty Flex', '💪'], ['entry_lightning', 'Lightning Entry', '⚡'],
  ['trail_frost', 'Frost Slash', '❄️'], ['victory_flip', 'Backflip', '🤸'], ['entry_rise', 'Rise From Below', '⛏️'],
  ['trail_shadow', 'Shadow Slash', '🌑'], ['victory_dance', 'Disco Dance', '🕺'], ['entry_portal', 'Portal Entry', '🌀'],
  ['trail_sakura', 'Sakura Slash', '🌸'], ['victory_moon', 'Moonwalk', '🌙'], ['entry_confetti', 'Confetti Entry', '🎉'],
  ['trail_thunder', 'Thunder Slash', '🌩️'], ['victory_rocket', 'Rocket Jump', '🚀'], ['entry_meteor', 'Meteor Entry', '☄️'],
  ['trail_rainbow', 'Rainbow Slash', '🌈'], ['victory_salute', 'Hero Salute', '🫡'], ['entry_ice', 'Ice Shatter Entry', '🧊'],
  ['trail_galaxy', 'Galaxy Slash', '🌌'], ['victory_lasso', 'Lasso Twirl', '🤠'], ['entry_star', 'Starburst Entry', '🌟']
];
const ANIM_BOSS = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 35, 36, 37, 38, 40, 42];
ANIMS.forEach((a, i) => {
  const bi = ANIM_BOSS[i];
  cadd(a[0], a[1], a[2], ANIM_SLOTS[i % 3], Math.min(6, Math.floor(bi / 6)), { boss: BD[bi][0], bossIdx: bi, cur: 'x', price: 0 });
});
// Soccer-legend rewards
const LEGENDS = [
  { id: 'magic', n: 'Matteo Magic-Boots', e: '🧙‍♂️', sub: 'Wizard of the Wing', base: 0.00, reward: 'victory_stadium', kit: '#e53935' },
  { id: 'kaiser', n: 'Kaiser Karl Blitz', e: '🦾', sub: 'Never Misses From The Spot', base: 0.05, reward: 'trail_golden', kit: '#212121' },
  { id: 'samba', n: 'Samba Sol Oliveira', e: '🕺', sub: 'Dances Past Everyone', base: 0.09, reward: 'entry_samba', kit: '#fdd835' },
  { id: 'cannon', n: 'Captain Cannon Okafor', e: '💥', sub: 'The Shot That Breaks Nets', base: 0.13, reward: 'aura_trophy', kit: '#2e7d32' },
  { id: 'dragan', n: 'Wall of Stone Dragan', e: '🧤', sub: 'The Keeper Nobody Beats', base: 0.18, reward: 'hat_goldglove', kit: '#1565c0' }
];
cadd('victory_stadium', 'Stadium Roar', '🏟️', 'victory', 3, { cur: 'x', price: 0, legend: 'magic' });
cadd('trail_golden', 'Golden Boot Trail', '👟', 'trail', 4, { cur: 'x', price: 0, legend: 'kaiser' });
cadd('entry_samba', 'Samba Entrance', '🕺', 'entry', 5, { cur: 'x', price: 0, legend: 'samba' });
cadd('aura_trophy', 'Trophy Glow', '🏆', 'aura', 5, { cur: 'x', price: 0, legend: 'cannon' });
cadd('hat_goldglove', 'Golden Glove Crown', '🧤', 'hat', 6, { cur: 'x', price: 0, legend: 'dragan' });
// Dimension rewards (unlocked by beating a boss from that dimension) and Galaxy rewards (unlocked by Galaxy Stars / warp wins)
const bidx = id => BOSSES.findIndex(b => b.id === id);
[['aura_bubbles', 'Bubble Aura', '🫧', 'aura', 3, 'maelstrom'], ['hat_gumdrop', 'Gumdrop Crown', '🍬', 'hat', 3, 'cavity'], ['cape_spore', 'Spore Cloak', '🍄', 'cape', 3, 'fungulus'],
  ['hat_gearhead', 'Gearhead Helm', '⚙️', 'hat', 4, 'overtime'], ['aura_thunder', 'Thunderhead Aura', '⛈️', 'aura', 4, 'gale'], ['skin_pixel', '8-Bit Skin', '🟩', 'skin', 4, 'savefile'],
  ['trail_bubble', 'Bubble Slash', '🫧', 'trail', 2, 'lantern'], ['entry_sugar', 'Sugar Rush Entry', '🍭', 'entry', 2, 'lollipopa'], ['victory_spore', 'Spore Pop', '🍄', 'victory', 2, 'mycelia'],
  ['trail_gear', 'Gear Slash', '⚙️', 'trail', 3, 'pendulum'], ['entry_thunder', 'Thunderclap Entry', '🌩️', 'entry', 3, 'thundra'], ['victory_glitch', 'Glitch Dance', '👾', 'victory', 3, 'pixelle']]
  .forEach(a => cadd(a[0], a[1], a[2], a[3], a[4], { cur: 'x', price: 0, boss: a[5], bossIdx: bidx(a[5]) }));
[['hat_astro', 'Astro Helmet', '🧑‍🚀', 'hat', 3, 5], ['trail_comet', 'Comet Slash', '☄️', 'trail', 4, 15], ['cape_nebula', 'Nebula Cape', '🌌', 'cape', 4, 10], ['aura_pulsar', 'Pulsar Aura', '💫', 'aura', 4, 25],
  ['victory_orbit', 'Orbit Spin', '🪐', 'victory', 4, 30], ['entry_warp', 'Warp Drive Entry', '🚀', 'entry', 5, 40], ['skin_cosmic', 'Cosmic Skin', '🌠', 'skin', 5, 60]]
  .forEach(a => cadd(a[0], a[1], a[2], a[3], a[4], { cur: 'x', price: 0, gs: a[5] }));
cadd('hat_ninicrown', 'Nini Prime Crown', '🥸', 'hat', 6, { cur: 'x', price: 0, gw: 4 });
const COSM = Object.fromEntries(COSMETICS.map(c => [c.id, c]));
const LOOK_SLOTS = ['skin', 'hat', 'cape', 'aura', 'trail', 'victory', 'entry'];

/* ---------- Shop items (boosters & consumables) ---------- */
const ITEMS = [
  { id: 'xp30', n: 'XP Elixir', e: '⭐', d: 'Double XP for 30 minutes', price: 12, cur: 'd' },
  { id: 'coin30', n: 'Gold Rush Potion', e: '💰', d: 'Double coins for 30 minutes', price: 12, cur: 'd' },
  { id: 'tonic', n: 'Giant Tonic', e: '🧪', d: '+35% damage for your next 3 boss fights', price: 4000, cur: 'c' },
  { id: 'ward', n: 'Guardian Ward', e: '🔰', d: 'Start your next 3 fights with a 25% HP barrier', price: 6000, cur: 'c' },
  { id: 'phoenix', n: 'Phoenix Token', e: '🪙', d: 'Revive once at 50% HP in one fight (stackable)', price: 8, cur: 'd' },
  { id: 'respec', n: 'Respec Scroll', e: '📜', d: 'Refund every skill rank as skill points', price: 3000, cur: 'c' }
];
const ITEM = Object.fromEntries(ITEMS.map(i => [i.id, i]));

const activeEvents = [];
function evMult(k) {
  let m = 1;
  for (const e of activeEvents) {
    const ev = EVENTS[e.name];
    if (ev && ev.m && ev.m[k]) m *= ev.m[k];
  }
  return m;
}
// extra hero stats granted by events (vampire hour, crit fest, ...)
function evAdd(k) {
  let v = 0;
  for (const e of activeEvents) {
    const ev = EVENTS[e.name];
    if (ev && ev.a && ev.a[k]) v += ev.a[k];
  }
  return v;
}
// drapkin gains pass through here so the 2x/3x/5x drapkin events work on every source
const drapx = n => Math.max(0, Math.round(n * evMult('drap')));

/* ============================ UTILS ============================ */
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function key(n) { return String(n || '').toLowerCase().trim(); }
function shuf(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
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
  if (u.custTitle) return u.custTitle;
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
/* level shown in the online list (trade screen needs it fresh) — one broadcast per burst of level changes */
let lvT = null;
function lvlDirty() { if (lvT) return; lvT = setTimeout(() => { lvT = null; broadcastOnline(); }, 700); }
function addXp(u, n) {
  u.xp += n;
  let g = 0;
  while (u.xp >= needXp(u.level) && u.level < 999) { u.xp -= needXp(u.level); u.level += 1; u.sp += 1; g += 1; }
  if (g) lvlDirty();
  return g;
}
function traitVal(u, p) { return p.tv * (u.sh && u.sh[p.id] ? 1.5 : 1) * (1 + 0.03 * Math.min(9, (u.pets[p.id] || 1) - 1)); }

function applyTrait(m, tr, v) {
  if (tr === 'crit') m.crit += v;
  else if (tr === 'regen') m.regen += v * 0.3;
  else if (tr === 'ls') m.ls += v * 0.6;
  else if (tr === 'guard') m.dr += v;
  else if (tr === 'coin') m.coin += v * 4;
  else if (tr === 'xp') m.xp += v * 4;
  else if (tr === 'haste') m.haste += v * 0.5;
  else if (tr === 'ult') m.ult += v * 5;
}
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
    applyTrait(m, p.tr, v);
    if (p.tr2) applyTrait(m, p.tr2, v);
  }
  m.coin += 0.1 * (u.stars || 0);
  const cl = CLASSES[u.cls];
  if (cl) { m.hp += cl.hp; m.dmg += cl.dmg; m.dr += cl.dr; m.crit += cl.crit; }
  if ((u.boostXp || 0) > Date.now()) m.xp += 1;
  if ((u.boostCoin || 0) > Date.now()) m.coin += 1;
  m.dr = clampF(m.dr, 0, 0.6);
  m.ls = clampF(m.ls, 0, 0.5);
  m.crit = clampF(m.crit, 0, 0.75);
  m.cdr = clampF(m.cdr, 0, 0.5);
  m.haste = clampF(m.haste, 0, 0.16);
  return m;
}

/* ============================ DATABASE ============================ */
const DB = { users: Object.create(null), bans: [], mutes: [], tempbans: {}, motd: '', tokens: {}, news: '', feedback: [], trades: [], tradeOff: false };

function ensureUser(u) {
  const defaults = {
    coins: 150, drapkins: 5, pets: {}, sh: {}, equip: [], weapon: 0, level: 1, xp: 0, sp: 0, sl: {},
    kills: 0, wins: 0, losses: 0, stage: 0, mmr: 1000, tb: 0, hb: 0, stars: 0,
    friends: [], pending: [], admin: false, creator: false, lastDaily: '', streak: 0, allSkills: false,
    lastSeen: 0, lastWheel: '', lastChallenge: '', av: '🧙', relics: {}, rl: [], ach: [], bd: {}, bk: {},
    gal: { stars: 0, runs: 0, wins: 0, top: -1, best: 0, shards: {} },
    cls: '', clsPicked: false, cos: {}, look: {}, inv: { tonic: 0, ward: 0, phoenix: 0 }, lg: {}, played: 0, boostXp: 0, boostCoin: 0, custTitle: '',
    st: { crits: 0, parries: 0, dodges: 0, maxCombo: 0, eggs: 0, fuses: 0, rush: 0, flawless: 0, daily: 0, ults: 0, dmg: 0 },
    q: { d: '', kills: 0, wins: 0, eggs: 0, parries: 0, claimed: [false, false, false, false] },
    dust: 0, mk: { neon: 0, mega: 0, hyb: 0, rec: 0, craft: 0, cpet: 0 }
  };
  for (const k in defaults) {
    if (u[k] === undefined) u[k] = JSON.parse(JSON.stringify(defaults[k]));
  }
  for (const k in defaults.st) if (typeof u.st[k] !== 'number') u.st[k] = 0;
  if (!u.gal || typeof u.gal !== 'object') u.gal = JSON.parse(JSON.stringify(defaults.gal));
  for (const k of ['stars', 'runs', 'wins', 'best']) if (typeof u.gal[k] !== 'number') u.gal[k] = 0;
  if (typeof u.gal.top !== 'number') u.gal.top = -1;
  if (!u.gal.shards || typeof u.gal.shards !== 'object') u.gal.shards = {};
  if (!u.mk || typeof u.mk !== 'object') u.mk = { neon: 0, mega: 0, hyb: 0, rec: 0, craft: 0, cpet: 0 };
  for (const k of ['neon', 'mega', 'hyb', 'rec', 'craft', 'cpet']) if (typeof u.mk[k] !== 'number') u.mk[k] = 0;
  if (typeof u.dust !== 'number' || !(u.dust >= 0)) u.dust = 0;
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
  u.dust = Math.max(u.dust || 0, 999999);
  u.level = Math.max(u.level, 99);
  u.weapon = Math.max(u.weapon, 50);
  for (const p of PETS) u.pets[p.id] = Math.max(u.pets[p.id] || 0, 5);
  for (const r of RELICS) u.relics[r.id] = Math.max(u.relics[r.id] || 0, 5);
  u.equip = ['pixel', 'goose', 'cube'];
  if (!u.rl.length) u.rl = ['blade', 'feather'];
  u.stage = Math.max(u.stage, LAST);
  for (const c of COSMETICS) u.cos[c.id] = 1;
  if (!u.cls) u.cls = 'knight';
}

let bootFresh = true, saveOK = true, lastBak = 0;
function loadRaw() { // the save file, or its last backup when the file itself is unreadable (the broken file is kept, never overwritten)
  for (const f of [DATA_FILE, DATA_FILE + '.bak']) {
    if (!fs.existsSync(f)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (!raw || typeof raw !== 'object' || !raw.users) throw new Error('no accounts table in it');
      if (f !== DATA_FILE) console.warn(`⚠️  ${DATA_FILE} could not be read, so the backup ${f} was loaded instead.`);
      return raw;
    } catch (err) {
      console.warn(`⚠️  Could not read ${f}: ${err.message}`);
      if (f === DATA_FILE) { try { fs.renameSync(f, f + '.broken-' + Date.now()); console.warn('   The unreadable file was kept next to it as .broken-… so nothing is lost.'); } catch (_) { /* ignore */ } }
    }
  }
  return null;
}
try {
  const raw = loadRaw();
  if (raw) {
    bootFresh = false;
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
    DB.news = typeof raw.news === 'string' ? raw.news : '';
    DB.tokens = raw.tokens && typeof raw.tokens === 'object' ? raw.tokens : {};
    DB.feedback = Array.isArray(raw.feedback) ? raw.feedback.filter(f => f && typeof f.text === 'string' && Array.isArray(f.votes)) : [];
    DB.trades = Array.isArray(raw.trades) ? raw.trades.filter(x => x && typeof x.a === 'string' && typeof x.b === 'string').slice(-300) : [];
    DB.tradeOff = Boolean(raw.tradeOff);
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
    if (now - lastBak > 300000 && fs.existsSync(DATA_FILE)) { try { fs.copyFileSync(DATA_FILE, DATA_FILE + '.bak'); lastBak = now; } catch (_) { /* a missing backup is not fatal */ } }
    fs.renameSync(tmp, DATA_FILE);
    if (!saveOK) { saveOK = true; console.log('Saving works again.'); }
  } catch (err) {
    if (saveOK) console.error('⚠️  SAVING FAILED — accounts will be lost when the server stops. Put DATA_FILE on a folder that can be written and is kept. (' + err.message + ')');
    saveOK = false;
  }
}
function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; saveNow(); }, 800);
}
process.on('SIGINT', () => { saveNow(); process.exit(0); });
process.on('SIGTERM', () => { saveNow(); process.exit(0); });
process.on('SIGHUP', () => { saveNow(); process.exit(0); });
process.on('exit', saveNow);
process.on('uncaughtException', err => { console.error('Uncaught exception:', err && err.stack || err); saveNow(); process.exit(1); });
saveNow(); // writes the file right away: proves the disk works and makes the first backup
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
  u.dust = clampN(u.dust, 0, 1e12);
  u.level = clampN(u.level, 1, 999);
  u.weapon = clampN(u.weapon, 0, 999);
  u.xp = clampN(u.xp, 0, 1e12);
  u.sp = clampN(u.sp, 0, 1e6);
  u.kills = clampN(u.kills, 0, 1e9);
  u.wins = clampN(u.wins, 0, 1e9);
  u.losses = clampN(u.losses, 0, 1e9);
  u.stage = clampN(u.stage, 0, LAST);
  u.mmr = clampN(u.mmr, 0, 9999);
  u.gal.stars = clampN(u.gal.stars, 0, 1e7);
  u.gal.top = clampN(u.gal.top, -1, WARPS.length - 1);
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
    gal: u.gal, mods: calcMods(u), cls: u.cls, clsPicked: Boolean(u.clsPicked), cos: u.cos, look: u.look, inv: u.inv, lg: u.lg, boostXp: u.boostXp, boostCoin: u.boostCoin, played: u.played, dust: u.dust, mk: u.mk
  };
}

/* ============================ ACHIEVEMENTS + EDITING ============================ */
function checkAch(u) {
  const got = [];
  for (const a of ACH) {
    if (!u.ach.includes(a.id) && a.t(u)) {
      u.ach.push(a.id);
      u.coins += a.c;
      u.drapkins += drapx(a.dr);
      got.push({ id: a.id, n: a.n, c: a.c, dr: a.dr });
    }
  }
  return got;
}
function editUser(u, fn) {
  const lv0 = u.level;
  fn(u);
  clampUser(u);
  if (u.level !== lv0) lvlDirty();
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
    if (!saveOK) this.send({ t: 'srv', save: false }); // the login screen warns when this server cannot write its save file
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
    if (this.user) tradeDrop(this, `${this.user.name} left the game.`);
    leaveAll(this);
    if (this.user) {
      this.user.lastSeen = Date.now();
      if (this.since) { this.user.played = (this.user.played || 0) + Math.round((Date.now() - this.since) / 1000); this.since = 0; saveSoon(); }
      if (this.spec) { this.spec.specs && this.spec.specs.delete(this); this.spec = null; }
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

const TOK_TTL = 30 * 86400000, TOK_MAX = 10;
function issueToken(k, reuse) {
  const now = Date.now();
  if (reuse) { // "stay signed in": the same token keeps working (and its 30 days start over), so a lost reply, a second tab or a reconnect can never use it up
    const rec = DB.tokens[sha(reuse)];
    if (rec && rec.k === k) { if (now - (rec.exp - TOK_TTL) > 3600000) { rec.exp = now + TOK_TTL; saveSoon(); } return reuse; }
  }
  const tok = crypto.randomBytes(24).toString('hex');
  DB.tokens[sha(tok)] = { k, exp: now + TOK_TTL, t: now };
  const mine = Object.keys(DB.tokens).filter(h => DB.tokens[h].k === k).sort((a, b) => (DB.tokens[a].t || 0) - (DB.tokens[b].t || 0));
  while (mine.length > TOK_MAX) delete DB.tokens[mine.shift()]; // at most 10 remembered devices per account
  saveSoon();
  return tok;
}
function revokeTokens(k, keepTok) { // sign an account out everywhere (except the device that asked, when keepTok is given)
  const keepH = keepTok ? sha(String(keepTok)) : null;
  for (const h of Object.keys(DB.tokens)) if (DB.tokens[h].k === k && h !== keepH) delete DB.tokens[h];
  saveSoon();
}
// "Dog 123", "dog-123" and " dog123 " all find the account dog123
function findLoose(n) { const s0 = String(n || '').trim(); return find(s0) || find(s0.replace(/\s+/g, '')) || find(s0.replace(/[\s-]+/g, '_')) || null; }

function login(c, u, reuseTok) {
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
  c.since = Date.now();
  const tok = issueToken(k, reuseTok);

  c.send({
    t: 'welcome',
    me: profile(u),
    PETS, SKILLS, QUESTS, TIERS, EGGS, MACH: MACH_PUB, RELICS: RELICS.map(r => ({ id: r.id, n: r.n, e: r.e, rar: r.rar, d: r.d })),
    ACH: ACH.map(a => ({ id: a.id, n: a.n, d: a.d, c: a.c, dr: a.dr })),
    REALMS, AVATARS, MUT, DIFF, BLESS: BLESSINGS.map(b => ({ id: b.id, n: b.n, e: b.e, d: b.d })),
    ATK: Object.fromEntries(Object.entries(ATK).map(([k2, v]) => [k2, { l: v.l, par: Boolean(v.par), tele: v.tele, sh: v.shape || null }])),
    BOSSES: BOSSES.map(b => ({
      idx: b.idx, id: b.id, n: b.n, e: b.e, sub: b.sub, hp: b.hp, dmg: b.dmg, coin: b.coin, xp: b.xp,
      drop: b.drop, realm: b.realm, hue: b.hue, atk: b.atk, big: b.big, gal: b.gal ? 1 : 0, tier: b.tier || 0, adm: b.adm ? 1 : 0
    })),
    CAMP, WARPS, RISKS, GAL_JUMPS,
    CLASSES, COSMETICS, ITEMS, LEGENDS: LEGENDS.map(l => ({ id: l.id, n: l.n, e: l.e, sub: l.sub, base: l.base, reward: l.reward, kit: l.kit })), LOOK_SLOTS,
    ARENA_R,
    poll: serializePoll(),
    fbNew: u.admin ? DB.feedback.filter(f => f.st === 'new').length : 0,
    events: eventList(),
    daily: dailyInfo(),
    voice: [...voiceUsers],
    tok
  });
  c.send({ t: 'online', list: onlineList() });
  c.send({ t: 'summons', list: summonsFor(c) });
  c.send({ t: 'chathist', list: chatHist.slice(-40) });
  broadcastOnline();
  if (DB.motd) c.send({ t: 'bc', text: DB.motd, from: 'MOTD' });
  if (DB.news) c.send({ t: 'news', text: DB.news });
  if (u.admin) c.send({ t: 'cmdlist', list: cmdList() });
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
  if (cur >= 5) { u.drapkins += drapx(6); return { id, up: false, dupe: true }; }
  u.relics[id] = cur + 1;
  return { id, up: cur > 0, lvl: cur + 1 };
}
function rollRelic() { return weighted(RELICS, r => r.w); }

/* ---------- EGGS (v7): four kinds. w = chance in % for [Common, Rare, Epic, Legendary, Mythic, Divine, Secret, OG] ---------- */
const EGGS = {
  basic: { n: 'Pet Egg', e: '🥚', cost: 300, cur: 'c', w: [45, 30, 16, 7, 1.6, 0.32, 0.08, 0], d: 'Every pet in the game, real and fantasy.' },
  fantasy: { n: 'Fantasy Egg', e: '🦄', cost: 900, cur: 'c', w: [34, 32, 20, 9, 3.4, 1.2, 0.4, 0], fan: 1, d: 'Only invented fantasy creatures. Better odds.' },
  cosmic: { n: 'Cosmic Egg', e: '🌌', cost: 60, cur: 'd', w: [0, 0, 55, 30, 11.5, 3, 0.5, 0], d: 'Epic or better, every time.' },
  og: { n: 'OG Egg', e: '👑', cost: 300, cur: 'd', w: [0, 0, 0, 38, 36, 19, 5.5, 1.5], d: 'Legendary or better. The only egg that can hatch an OG pet.' },
  dragon: { n: 'Dragon Egg', e: '🐉', cost: 2500, cur: 'c', w: [10, 24, 30, 21, 10, 3.5, 1, 0.5], grp: 'dragon', d: 'Hatches only dragons: 20 kinds, from tiny hatchlings to the OG Dragon.' }
};
for (const k in EGGS) { const s = EGGS[k].w.reduce((a, b) => a + b, 0); if (Math.abs(s - 100) > 1e-6) throw new Error('egg odds for ' + k + ' sum to ' + s); }

const eggKind = k => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(EGGS, k) ? k : 'basic');
// One egg roll (the shop eggs, egg rain, crafted eggs and the egg commands all use this). Events: luck = rarer pets, shiny = shiny odds.
function rollEgg(kind) {
  const E = Object.prototype.hasOwnProperty.call(EGGS, kind) ? EGGS[kind] : EGGS.basic;
  const luck = evMult('luck');
  const r = (luck > 1 ? 1 - Math.pow(Math.random(), luck) : Math.random()) * 100;
  let acc = 0, ti = -1, last = 0;
  for (let i = 0; i < TIERS.length; i++) { if (E.w[i] > 0) last = i; acc += E.w[i]; if (ti < 0 && r < acc && E.w[i] > 0) ti = i; }
  if (ti < 0) ti = last;
  let pool = BY_TIER[TIERS[ti]];
  if (E.fan) pool = pool.filter(p => p.fan);
  if (E.grp) pool = pool.filter(p => p.grp === E.grp);
  const p = pick(pool.length ? pool : E.grp ? PETS.filter(q => q.grp === E.grp) : PETS);
  return { p, tier: p.tier, shiny: Math.random() < Math.min(1, 0.04 * evMult('shiny')) };
}

/* ---------- RAIN events: a gift pours on everyone online (ticked once a second from the main loop) ---------- */
const rainPet = (x, tiers) => { const p = pick(PETS.filter(q => tiers.includes(q.tier))); addPet(x, p.id, 1); return p.e + ' ' + p.n; };
const eggGift = (x, kind) => { const e = rollEgg(kind); addPet(x, e.p.id, 1); if (e.shiny) x.sh[e.p.id] = true; x.q.eggs += 1; x.st.eggs += 1; return `🥚 Egg rain: ${e.p.e} ${e.p.n}${e.shiny ? ' ✨' : ''}`; };
const RAINS = {
  drap: { em: ['🎃', '🧡', '🎃'], every: 4, gift: x => { x.drapkins += drapx(3); } },
  drapstorm: { em: ['🎃', '🎃', '🔥'], every: 3, gift: x => { x.drapkins += drapx(25); } },
  coin: { em: ['🪙', '💰', '🪙'], every: 3, gift: x => { x.coins += 80 * x.level + 300; } },
  money: { em: ['💰', '💎', '💵'], every: 2, gift: x => { x.coins += 900 * x.level + 9000; } },
  xp: { em: ['⭐', '✨', '⭐'], every: 3, gift: x => { addXp(x, 60 * x.level + 150); } },
  pet: { em: ['🐾', '🐶', '🐱', '🐰'], every: 20, gift: x => '🐾 Pet rain: ' + rainPet(x, ['Common', 'Rare', 'Epic']) },
  rarepet: { em: ['💎', '🐉', '🦄'], every: 30, gift: x => '💎 Rare pet rain: ' + rainPet(x, ['Epic', 'Legendary', 'Mythic']) },
  egg: { em: ['🥚', '🐣', '🥚'], every: 10, gift: x => eggGift(x, 'basic') },
  fegg: { em: ['🥚', '✨', '🦄'], every: 12, gift: x => eggGift(x, 'fantasy') },
  cegg: { em: ['🌌', '🥚', '🌠'], every: 20, gift: x => eggGift(x, 'cosmic') },
  relic: { em: ['🏺', '🔮', '📿'], every: 30, gift: x => { const i = giveRelic(x, rollRelic().id); return `🏺 Relic rain: ${RELIC[i.id].e} ${RELIC[i.id].n}`; } },
  star: { em: ['🌟', '⭐', '🌠'], every: 15, gift: x => { x.gal.stars += 1; } },
  gift: {
    em: ['🎁', '🎀', '🎁'], every: 10,
    gift: x => {
      const r = Math.random();
      if (r < 0.4) { const n = 400 * x.level + 2000; x.coins += n; return '🎁 Gift: ' + n + ' coins'; }
      if (r < 0.65) { const n = drapx(5 + Math.floor(Math.random() * 10)); x.drapkins += n; return '🎁 Gift: ' + n + ' 🎃'; }
      if (r < 0.9) return '🎁 Gift: ' + rainPet(x, ['Common', 'Rare', 'Epic', 'Legendary']);
      const i = giveRelic(x, rollRelic().id); return `🎁 Gift: ${RELIC[i.id].e} ${RELIC[i.id].n}`;
    }
  },
  level: { em: ['📈', '⬆️'], every: 20, gift: x => { addXp(x, Math.max(1, needXp(x.level) - x.xp)); return '📈 Level rain: LEVEL UP!'; } },
  skill: { em: ['🧠', '💡'], every: 10, gift: x => { x.sp += 1; } },
  shiny: { em: ['✨', '🌈', '✨'], every: 30, gift: x => { const ids = Object.keys(x.pets).filter(id => !x.sh[id]); if (!ids.length) return null; const id = pick(ids); x.sh[id] = true; const p = petById(id); return `✨ Shiny rain: ${p ? p.e + ' ' + p.n : id} is now shiny!`; } },
  item: { em: ['🧪', '🛡️', '🪙'], every: 20, gift: x => { const k = pick(['tonic', 'ward', 'phoenix']); x.inv[k] = (x.inv[k] || 0) + 1; return '🧪 Item rain: +1 ' + k; } },
  cos: { em: ['👑', '🎩', '🕶️'], every: 45, gift: x => { const z = pick(COSMETICS.filter(q => !x.cos[q.id])); if (!z) return null; x.cos[z.id] = 1; if (!x.look[z.slot]) x.look[z.slot] = z.id; return `👑 Cosmetic rain: ${z.n}`; } }
};
let rainAt = 0;
function tickRain() {
  const now = Date.now();
  if (now - rainAt < 1000) return;
  rainAt = now;
  for (const e of activeEvents) {
    const ev = EVENTS[e.name], R = ev && ev.rain ? RAINS[ev.rain] : null;
    if (!R) continue;
    if (!e.fx || now - e.fx > 20000) { e.fx = now; all({ t: 'fx', k: 'rain', sec: 22, em: R.em }); } // keep the screen effect pouring for the whole event
    if (e.last && now - e.last < R.every * 1000) continue;
    e.last = now;
    for (const c of online.values()) {
      if (!c.user) continue;
      let msg = null;
      editUser(c.user, x => { msg = R.gift(x) || null; });
      if (msg) toast(c, msg, 'good');
    }
  }
}

function dailyInfo() {
  const rnd = seeded(hashStr(today()));
  const idx = Math.floor(rnd() * MAIN_END);
  const mods = [];
  while (mods.length < 2) { const m = MUT_IDS[Math.floor(rnd() * MUT_IDS.length)]; if (!mods.includes(m)) mods.push(m); }
  return { boss: idx, mods, date: today() };
}

/* ============================ ROOMS ============================ */
function endRoom(r) {
  rooms.delete(r.id);
  if (r.specs) { for (const sc of r.specs) { sc.spec = null; sc.send({ t: 'left' }); } r.specs.clear(); }
}
function leaveAll(c) {
  if (c.pen) { c.pen = null; }
  c.galPre = null;
  if (c.spec) { if (c.spec.specs) c.spec.specs.delete(c); c.spec = null; }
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
          endRoom(r);
          return;
        }
      }
    }
    if (!humans.length) endRoom(r);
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
  if (r.specs && r.specs.size) { delete base.you; for (const sc of r.specs) sc.send(base); }
}
function serUnit(u, full) {
  return {
    id: u.id, name: u.name, e: u.e, team: u.team, k: u.kind,
    hp: Math.ceil(Math.max(0, u.hp)), max: u.max,
    bar: Math.round(u.barrier || 0),
    ult: u.kind === 'player' ? Math.round(u.ult) : 0,
    shield: u.inv > 0 ? 1 : 0, rage: u.rage > 0 ? 1 : 0, stun: u.stun > 0 ? Math.round(u.stun * 10) / 10 : 0,
    dodge: u.dodge > 0 ? 1 : 0, parry: u.parry > 0 ? 1 : 0, curse: u.curse > 0 ? 1 : 0,
    pois: u.pois > 0 ? 1 : 0, burn: u.burn > 0 ? 1 : 0,
    ph: u.ph || 1, pets: u.pets || [], pids: full ? u.pids : undefined, hue: u.hue, big: u.big ? 1 : 0, bi: u.bossIdx, left: u.left ? 1 : 0,
    x: Math.round((u.x || 0) * 100) / 100, z: Math.round((u.z || 0) * 100) / 100, conf: u.conf > 0 ? 1 : 0,
    cls: u.cls || null, lk: full ? u.look || null : undefined, rec: u.recover > 0 ? 1 : 0,
    tele: u.tele ? {
      k: u.tele.k, t: Math.round(u.tele.t * 100) / 100, tot: Math.round(u.tele.tot * 100) / 100, tg: u.tele.tg, par: u.tele.par ? 1 : 0,
      c: u.tele.c ? u.tele.c.map(v => Math.round(v * 100) / 100) : undefined, l: u.tele.l ? u.tele.l.map(v => Math.round(v * 100) / 100) : undefined,
      cs: u.tele.cs ? u.tele.cs.map(a => a.map(v => Math.round(v * 100) / 100)) : undefined, cn: u.tele.cn ? u.tele.cn.map(v => Math.round(v * 100) / 100) : undefined
    } : null
  };
}
function serRoom(r, meId) {
  return {
    id: r.id, title: r.title, mode: r.mode, pvp: Boolean(r.pvp), realm: r.realm, bossIdx: r.bossIdx, diff: r.diff,
    mods: r.mods, floor: r.floor, wave: r.wave, enc: r.enc, gal: r.gal ? { j: r.gal.j, J: r.gal.J, warp: r.gal.warp, seq: r.gal.seq } : undefined, you: meId, bl: r.units.find(u => u.id === meId)?.bl || []
  };
}
function sendRoom(r) {
  const list = r.units.map(u => serUnit(u, true));
  for (const u of r.units) {
    if (u.conn) u.conn.send({ t: 'room', room: serRoom(r, u.id), u: list });
  }
  if (r.specs) for (const sc of r.specs) sc.send({ t: 'room', room: Object.assign(serRoom(r, null), { spec: true }), u: list });
}

function mkPlayerUnit(c, team, r) {
  const u = c.user;
  const mods = calcMods(u);
  if (activeEvents.length) { // events can add hero stats (vampire hour, crit fest, ult overcharge ...)
    for (const k of ['ls', 'crit', 'cdr', 'dr', 'ult', 'ultStart', 'regen', 'haste', 'stamR', 'thorns']) { const v = evAdd(k); if (v) mods[k] += v; }
    mods.ls = Math.min(0.9, mods.ls); mods.crit = Math.min(0.95, mods.crit); mods.cdr = Math.min(0.9, mods.cdr); mods.dr = Math.min(0.9, mods.dr);
  }
  const mo = r && r.mods ? r.mods : [];
  const max = Math.round((120 + u.level * 22) * (1 + mods.hp) * (mo.includes('frail') ? 0.7 : 1) * evMult('php'));
  const cd = {};
  SKILLS.forEach(s => { cd[s.id] = 0; });
  const cl = CLASSES[u.cls] || CLASSES.knight;
  let tok = false;
  if (!r || !r.pvp) {
    if ((u.inv.tonic || 0) > 0) { mods.dmg += 0.35; u.inv.tonic -= 1; }
    if ((u.inv.phoenix || 0) > 0 && mods.revive < 0.5) { mods.revive = 0.5; tok = true; }
  }
  const wardBar = (!r || !r.pvp) && (u.inv.ward || 0) > 0 ? (u.inv.ward -= 1, 0.25) : 0;
  return {
    cls: cl.id, look: u.look || {}, range: cl.range, spd: cl.spd, parryWin: cl.parry, dodgeCost: cl.dodgeCost, tok, x: 0, z: 0,
    id: 'u:' + key(u.name), kind: 'player', name: u.name, e: u.av || '🧙', team,
    hp: max, max, dmg: weaponDmg(u), pp: petPower(u),
    pets: u.equip.filter(id => u.pets[id]).map(id => { const p = petById(id); return p ? p.e : '🐾'; }),
    pids: u.equip.filter(id => u.pets[id]).slice(0, 3), // ids, so the client can draw each companion as a 3D model
    conn: c, cd, mods, bl: [], stam: 100, ult: Math.min(100, mods.ultStart), combo: 0, comboT: 0, atkCd: 0, parryCd: 0,
    dodge: 0, parry: 0, inv: 0, barrier: wardBar * max, barT: wardBar ? 12 : 0, rage: 0, stun: 0, curse: 0, pois: 0, poisD: 0, burn: 0, burnD: 0, od: 0, conf: 0, dash: 0,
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
    dotAcc: 0, dotT: 0, tele: null, ph: 1, hue: 200, x: 5, z: 0, conf: 0
  };
}

function mkBoss(i, team, o) {
  const b = BOSSES[i] || BOSSES[0];
  const hp = Math.max(1, Math.round((o.hp != null ? o.hp : b.hp * (o.hpMul || 1)) * evMult('bhp')));
  const dmg = Math.max(1, Math.round((o.dmg != null ? o.dmg : b.dmg * (o.dmgMul || 1)) * evMult('bdmg')));
  const kit = b.atk.slice();
  return {
    id: 'boss:' + (++roomSeq), kind: 'boss', name: o.name || b.n, e: b.e, team, hp, max: hp, dmg,
    rate: b.rate * (o.rateMul || 1) * evMult('brate'), t: 1.8, kit, bossIdx: i, hue: b.hue, big: b.big || o.elite,
    teleMul: (o.teleMul || 1) * evMult('btele'), vamp: Boolean(o.vamp), adm: Boolean(b.adm), spdMul: b.adm ? clampF(1 / Math.sqrt(b.rm || 1), 0.6, 1.5) : 1, mods: { dr: 0, dmg: 0 }, stun: 0, inv: 0, dodge: 0, parry: 0, barrier: 0,
    rage: 0, curse: 0, pois: 0, poisD: 0, burn: 0, burnD: 0, dotAcc: 0, dotT: 0, tele: null, ph: o.enrage ? 3 : 1, elite: Boolean(o.elite),
    x: 5.4, z: -1.6, conf: 0, orb: 1, orbT: 3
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
    teleMul: boss ? boss.teleMul : 1, x: 0, z: 0, conf: 0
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
    const bb = BOSSES[idx];
    if (bb.adm) {
      // Admin-abuse boss: tuned to the fighters' real hit size and health, so it is a fair fight at any level
      const ps = r.units.filter(u => u.kind === 'player');
      const np = ps.length || 1;
      const hit = ps.reduce((t2, u) => t2 + (u.dmg + u.pp) * (1 + (u.mods.dmg || 0)), 0) / np;
      const hpv = ps.reduce((t2, u) => t2 + u.max, 0) / np;
      const sc = galStats(galBase(r), bb.at, 0);
      enemies.push(mkBoss(idx, 2, {
        hp: Math.max(60, hit * 150 * bb.hm) * D.hp * ms.hp * (r.mode === 'coop' ? coopMul : 1), dmg: Math.max(3, hpv * 0.07 * bb.dm) * D.dmg * ms.dmg,
        rateMul: (sc.rate / bb.rate) * bb.rm * ms.rate, teleMul: D.tele * bb.tm, vamp: bb.vamp || ms.vamp, enrage: bb.enrage || ms.enrage
      }));
      r.sc = { coin: sc.coin * bb.bounty, xp: sc.xp * bb.bounty };
    } else if (bb.gal) {
      // Dimension Rift: custom boss scaled to the player's progress
      const sc = galStats(galBase(r), riftT(bb), 0);
      enemies.push(mkBoss(idx, 2, {
        hp: sc.hp * D.hp * ms.hp * (r.mode === 'coop' ? coopMul : 1), dmg: sc.dmg * D.dmg * ms.dmg,
        rateMul: (sc.rate / bb.rate) * ms.rate, teleMul: D.tele, vamp: ms.vamp, enrage: ms.enrage
      }));
      r.sc = { coin: sc.coin, xp: sc.xp };
    } else {
      enemies.push(mkBoss(idx, 2, {
        hpMul: D.hp * ms.hp * (r.mode === 'coop' ? coopMul : 1), dmgMul: D.dmg * ms.dmg,
        rateMul: ms.rate, teleMul: D.tele, vamp: ms.vamp, enrage: ms.enrage
      }));
    }
    r.realm = bb.realm;
    r.title = (r.mode === 'campaign' ? '🚀 Stage ' + (idx + 1) + ': ' : r.mode === 'coop' ? '🤝 Raid: ' : r.mode === 'daily' ? '📅 Daily: ' : bb.gal ? '🌀 Rift: ' : '') + bb.e + ' ' + bb.n;
  } else if (r.mode === 'galaxy') {
    const G = r.gal, W = WARPS[G.warp], nx = G.next, RK = RISKS[nx.risk];
    const fin = G.j >= G.J;
    const sc = galStats(G.base, fin ? 8 : G.j, G.warp);
    const gb = BOSSES[nx.bi];
    enemies.push(mkBoss(nx.bi, 2, {
      hp: sc.hp * RK.hp * ms.hp * coopMul, dmg: sc.dmg * RK.dmg * ms.dmg, rateMul: (sc.rate / gb.rate) * ms.rate, teleMul: W.tele,
      vamp: ms.vamp, enrage: ms.enrage || (fin && G.warp >= 3), elite: fin, name: (fin ? '⭐ ' : '') + gb.n
    }));
    r.sc = { coin: sc.coin * RK.rew, xp: sc.xp * RK.rew, drop: RK.drop };
    r.realm = gb.realm; r.bossIdx = nx.bi; r.floor = G.j + 1;
    r.title = fin ? '🌌 FINAL · The Galactic Core: ' + gb.n : `🌌 Jump ${G.j + 1}/${G.J} · ${REALMS[gb.realm].n}: ${gb.n}`;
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
  placeAll(r);
  sendRoom(r);
}

function placeAll(r) {
  const ps = r.units.filter(u => u.team === 1), es = r.units.filter(u => u.team === 2);
  ps.forEach((u, i) => {
    if (r.pvp) { u.x = -5; u.z = (i - (ps.length - 1) / 2) * 2.4; } else { u.x = -6.2 + i * 1.6; u.z = 1.6 + (i - (ps.length - 1) / 2) * 2.2; }
    if (u.kind === 'player') u.fresh = true;
  });
  let mi = 0;
  es.forEach((u, i) => {
    if (r.pvp) { u.x = 5; u.z = (i - (es.length - 1) / 2) * 2.4; }
    else if (u.kind === 'boss') { u.x = 5.4; u.z = -1.6; }
    else { const j = mi++; u.x = 1.5 + (j % 3) * 1.8 + (j > 2 ? 0.9 : 0); u.z = -2.4 + (((j * 5) % 7) - 3) * 0.7 + (j % 2 ? 2.4 : 0); }
  });
}
function startRoom(mode, conns, o) {
  for (const cn of conns) if (cn && cn.user) tradeDrop(cn, `${cn.user.name} was pulled into a battle — trade cancelled.`);
  o = o || {};
  const r = baseRoom(mode, o.title || '', { diff: o.diff || 0, mods: o.mods || [], bossIdx: o.bossIdx || 0, rushList: o.rushList || null, gal: o.gal || null, base: o.base != null ? o.base : null });
  r.floor = (mode === 'tower' || mode === 'rush') ? (mode === 'tower' ? 1 : 0) : 0;
  r.wave = mode === 'horde' ? 1 : 0;
  for (const c of conns) r.units.push(mkPlayerUnit(c, 1, r));
  if (mode === 'galaxy' && r.gal && r.gal.next) for (const pu of r.units) if (pu.kind === 'player') applyBlessing(pu, r.gal.next.bless);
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
  placeAll(r);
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
    if (t.tok && t.conn) editUser(t.conn.user, x => { x.inv.phoenix = Math.max(0, (x.inv.phoenix || 0) - 1); });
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
  let res;
  if (t.kind === 'boss' && !r.pvp && t.ph >= 3 && t.stun <= 0 && !t.tele && !t.burst && !onehitSet.has(key(me.name)) && Math.random() < (t.big ? 0.18 : 0.27)) {
    const a = Math.random() * 6.28;
    t.x += Math.cos(a) * 2.4; t.z += Math.sin(a) * 2.4;
    const rr = Math.hypot(t.x, t.z); if (rr > ARENA_R - 1.5) { t.x *= (ARENA_R - 1.5) / rr; t.z *= (ARENA_R - 1.5) / rr; }
    t.t = Math.min(t.t, 0.45);
    res = { res: 'bdodge', val: 0 };
  } else res = hurt(r, t, Math.max(1, d), me, {});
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
    let tgt = target;
    if (!r.pvp) {
      const reach = t2 => Math.hypot(me.x - t2.x, me.z - t2.z) - (t2.kind === 'boss' ? (t2.big ? 2.2 : 1.5) : 0.6);
      if (reach(tgt) > me.range) {
        const near = enemies.filter(e2 => reach(e2) <= me.range).sort((a, b) => reach(a) - reach(b))[0];
        if (!near) { me.atkCd = 0.14; r.ev.push({ type: 'oor', to: me.id }); return; }
        tgt = near;
      }
    }
    me.atkCd = cdBase;
    r.ev.push({ type: 'swing', from: me.id, to: tgt.id });
    const res = playerHit(r, me, tgt, 1, {});
    if (res.res === 'hit' || res.res === 'shield') comboHit();
    ultGain(3.2);
    return;
  }
  if (m.a === 'parry') {
    if (me.parryCd > 0 || me.parry > 0) return;
    me.parry = me.parryWin || 0.38;
    me.parryCd = 1.0;
    r.ev.push({ type: 'parrywin', to: me.id });
    return;
  }
  if (m.a === 'dodge') {
    const dc = me.dodgeCost || 30;
    if (me.stam < dc || me.dodge > 0) return;
    me.stam -= dc;
    me.dodge = 0.55; me.dash = 0.3;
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
  let kit = e.kind === 'boss' ? e.kit.slice(0, e.ph >= 3 ? 10 : e.ph === 2 ? 7 : 4) : e.kit.slice();
  if (e.kind === 'boss') {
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

function clampArena(o, pad) { const m = ARENA_R - (pad || 0.8); const rr = Math.hypot(o.x, o.z); if (rr > m) { o.x *= m / rr; o.z *= m / rr; } }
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
  const T = { k, t: A.tele * tm, tot: A.tele * tm, tg, par: A.par };
  if (A.shape) {
    const tgt = r.units.find(u => u.id === tg[0]) || foes[0];
    const cl = (x, z) => { const o = { x, z }; clampArena(o, 0.5); return [o.x, o.z]; };
    if (A.shape === 'circle') T.c = A.self ? [e.x, e.z, A.r] : [...cl(tgt.x, tgt.z), A.r];
    else if (A.shape === 'line') { const dx = tgt.x - e.x, dz = tgt.z - e.z, d = Math.hypot(dx, dz) || 1, len = Math.min(16, d + 4); T.l = [e.x, e.z, e.x + dx / d * len, e.z + dz / d * len, A.w]; }
    else if (A.shape === 'multi') {
      T.cs = [];
      for (const f of foes.slice(0, 3)) for (let i = 0; i < 2; i++) T.cs.push([...cl(f.x + (Math.random() - 0.5) * 3.6, f.z + (Math.random() - 0.5) * 3.6), A.r]);
      for (let i = 0; i < 2; i++) { const a = Math.random() * 6.28, rad = Math.random() * 8; T.cs.push([Math.cos(a) * rad, Math.sin(a) * rad, A.r]); }
    } else if (A.shape === 'cone') T.cn = [e.x, e.z, Math.atan2(tgt.z - e.z, tgt.x - e.x), A.half, A.len];
    else if (A.shape === 'blink') { const d = Math.hypot(tgt.x, tgt.z) || 1; T.c = [...cl(tgt.x + tgt.x / d * 1.8, tgt.z + tgt.z / d * 1.8), 1.6]; }
    if (k === 'leap') T.lock = 0.6;
  }
  e.tele = T;
  r.ev.push({ type: 'tele', from: e.id, k, dur: T.tot, tg, par: Boolean(A.par), l: A.l, sh: A.shape || null });
}

function enemyDamage(r, e, target, m) {
  if (e.kind === 'bot') return target.max * 0.05 * m * (0.7 + 0.3 * Math.min(2, e.pow / Math.max(1, (target.dmg + target.pp))));
  let d = e.dmg * m;
  if (e.ph >= 3) d *= 1.2;
  if (e.rage > 0) d *= 1.5;
  if (e.curse > 0) d *= 0.7;
  return d;
}

function inCone(cn, u) {
  const dx = u.x - cn[0], dz = u.z - cn[1], d = Math.hypot(dx, dz);
  if (d > cn[4]) return false;
  let a = Math.atan2(dz, dx) - cn[2];
  while (a > Math.PI) a -= 6.2832;
  while (a < -Math.PI) a += 6.2832;
  return Math.abs(a) <= cn[3];
}
function distSeg(l, u) {
  const dx = l[2] - l[0], dz = l[3] - l[1];
  const t = Math.max(0, Math.min(1, ((u.x - l[0]) * dx + (u.z - l[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(u.x - (l[0] + t * dx), u.z - (l[1] + t * dz));
}
function resolveShape(r, e, T, A) {
  const foes = foesOf(r, e);
  let hit = [];
  if (T.k === 'leap') {
    e.x = T.c[0]; e.z = T.c[1];
    hit = foes.filter(f => Math.hypot(f.x - T.c[0], f.z - T.c[1]) <= T.c[2]);
    r.ev.push({ type: 'impact', k: 'leap', x: T.c[0], z: T.c[1], r: T.c[2], from: e.id });
    e.stun = Math.max(e.stun, 1.0); e.recover = 1.0;
  } else if (T.k === 'shockwave') {
    hit = foes.filter(f => Math.hypot(f.x - e.x, f.z - e.z) <= T.c[2]);
    r.ev.push({ type: 'impact', k: 'shockwave', x: e.x, z: e.z, r: T.c[2], from: e.id });
  } else if (T.k === 'charge') {
    hit = foes.filter(f => distSeg(T.l, f) <= T.l[4] / 2 + 0.5);
    r.ev.push({ type: 'impact', k: 'charge', l: T.l, from: e.id });
    e.x = T.l[2]; e.z = T.l[3]; clampArena(e, 1);
  } else if (T.k === 'rain') {
    hit = foes.filter(f => T.cs.some(c => Math.hypot(f.x - c[0], f.z - c[1]) <= c[2]));
    r.ev.push({ type: 'impact', k: 'rain', cs: T.cs, from: e.id });
  } else if (T.k === 'confuse') {
    hit = foes.filter(f => inCone(T.cn, f));
    r.ev.push({ type: 'impact', k: 'confuse', cn: T.cn, from: e.id });
  } else if (T.k === 'blink') {
    e.x = T.c[0]; e.z = T.c[1];
    const t = r.units.find(u => u.id === T.tg[0] && u.hp > 0);
    r.ev.push({ type: 'impact', k: 'blink', x: e.x, z: e.z, r: 1.6, from: e.id });
    if (t && Math.hypot(t.x - e.x, t.z - e.z) <= 3.6) hit = [t];
  }
  for (const f of hit) enemyHit(r, e, f, A);
  e.t = e.rate * (e.ph >= 3 ? 0.78 : e.ph === 2 ? 0.9 : 1);
}

function resolveTele(r, e) {
  const T = e.tele;
  e.tele = null;
  const A = ATK[T.k];
  if (A.shape) return resolveShape(r, e, T, A);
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
    if (A.conf) t.conf = Math.max(t.conf || 0, A.conf);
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
  for (const k of ['dodge', 'parry', 'inv', 'rage', 'curse', 'stun', 'conf', 'dash', 'recover']) if (u[k] > 0) u[k] = Math.max(0, u[k] - dt);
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

function moveEnemy(r, e, dt) {
  if (r.pvp || e.kind === 'bot') return;
  const foes = foesOf(r, e);
  if (!foes.length) return;
  let n = foes[0], nd = 1e9;
  for (const f of foes) { const d = Math.hypot(f.x - e.x, f.z - e.z); if (d < nd) { nd = d; n = f; } }
  const want = e.kind === 'boss' ? (e.big ? 5.4 : 4.4) : 1.7;
  const spd = (e.kind === 'boss' ? Math.min(3.4, 1.5 + (e.adm ? 30 : (e.bossIdx || 0)) * 0.035) * (e.spdMul || 1) * (e.ph >= 3 ? 1.35 : 1) : 2.3) * (e.curse > 0 ? 0.7 : 1);
  const dx = n.x - e.x, dz = n.z - e.z, d = Math.hypot(dx, dz) || 1;
  let mx = 0, mz = 0;
  if (nd > want + 0.6) { mx = dx / d; mz = dz / d; } else if (nd < want - 1.4) { mx = -dx / d * 0.8; mz = -dz / d * 0.8; }
  if (e.kind === 'boss' && e.ph >= 2 && nd <= want + 3) {
    e.orbT -= dt; if (e.orbT <= 0) { e.orb = -e.orb; e.orbT = 2.5 + Math.random() * 3; }
    mx += -dz / d * 0.7 * e.orb; mz += dx / d * 0.7 * e.orb;
  }
  e.x += mx * spd * dt; e.z += mz * spd * dt;
  clampArena(e, 1);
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
    const T = e.tele;
    T.t -= dt;
    if (T.k === 'leap' && T.t > T.lock) {
      const tgt = r.units.find(u => u.id === T.tg[0] && u.hp > 0) || foesOf(r, e)[0];
      if (tgt) { const dx = tgt.x - T.c[0], dz = tgt.z - T.c[1], d = Math.hypot(dx, dz), st = Math.min(d, 7 * dt); if (d > 0.01) { T.c[0] += dx / d * st; T.c[1] += dz / d * st; } }
    } else if (T.k === 'confuse' && T.t > T.tot * 0.4) {
      const tgt = r.units.find(u => u.id === T.tg[0] && u.hp > 0);
      if (tgt) T.cn[2] = Math.atan2(tgt.z - e.z, tgt.x - e.x);
    }
    if (T.t <= 0) resolveTele(r, e);
    return;
  }
  moveEnemy(r, e, dt);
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
    if (r.mode === 'galaxy' && r.gal && !r.gal.next && P.t <= 0 && r.gal.opts && r.gal.opts.length) galChoose(r, Math.floor(Math.random() * r.gal.opts.length));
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

/* ============================ GALAXY CONQUEST ============================ */
function galBase(r) {
  if (r.gal && r.gal.base != null) return r.gal.base;
  if (r.base != null) return r.base;
  let b = 0;
  for (const u of r.units) if (u.kind === 'player' && u.conn && u.conn.user) b = Math.max(b, u.conn.user.stage);
  return clampN(b, 0, LAST);
}
function galOptView(o, k) {
  const b = BOSSES[o.bi], R = REALMS[o.realm], RK = RISKS[o.risk], bl = BL[o.bless];
  return {
    id: 'g' + k, n: R.n, e: R.e, rl: o.realm, bn: b.n, be: b.e, bh: b.hue, rk: o.risk, bt: bl ? bl.n : '', bd: bl ? bl.d : '', bi: bl ? bl.e : '', rw: RK.rew,
    d: `${RK.e} ${RK.n} · Boss: ${b.n} · Blessing: ${bl ? bl.n + ' (' + bl.d + ')' : '-'} · Rewards x${RK.rew}`
  };
}
// Three destinations per jump: one SAFE, one STANDARD, one RISKY. Each has a boss from that dimension and a blessing.
function galRoutes(g) {
  const used = new Set(g.seq || []);
  const pool = [];
  for (let id = 0; id <= 12; id++) if (!used.has(id)) pool.push(id);
  const picks = [];
  const fresh = pool.filter(x => x >= 7);
  if (fresh.length) picks.push(fresh[Math.floor(Math.random() * fresh.length)]);
  const rest = shuf(pool.filter(x => !picks.includes(x)));
  while (picks.length < 3 && rest.length) picks.push(rest.shift());
  const order = shuf(picks);
  const risks = shuf([0, 1, 2]);
  const bls = shuf(BLESSINGS.map(b => b.id));
  const j = g.j || 0;
  return order.map((realm, k) => {
    const want = clampN(Math.round(j * 0.6 + Math.random()), 0, 3);
    const list = realm >= 7 ? DIM_BOSSES[realm] : OLD_BOSSES[realm];
    const bi = list[realm >= 7 ? Math.min(list.length - 1, want) : Math.round(want * (list.length - 1) / 3)];
    return { realm, bi, bless: bls[k], risk: risks[k] };
  });
}
function galFinalBoss(warp) {
  const core = DIM_BOSSES[13];
  return warp >= 4 ? core[3] : core[Math.floor(Math.random() * 3)];
}
function galChoose(r, k) {
  const G = r.gal, o = G && G.opts && G.opts[k];
  if (!o || G.next) return;
  G.next = o; G.seq.push(o.realm);
  for (const u of r.units) if (u.kind === 'player' && u.hp > 0) applyBlessing(u, o.bless);
  if (r.pause && r.pause.chosen) for (const u of r.units) if (u.kind === 'player') r.pause.chosen.add(u.id);
}
function galWin(r, live) {
  const G = r.gal, nx = G.next, sc = r.sc;
  const fin = G.j >= G.J;
  const deep = 1 + 0.12 * G.j;
  for (const u of live) {
    bossReward(r, u, r.bossIdx, { coin: sc.coin * deep * (fin ? 3 : 1), xp: sc.xp * deep * (fin ? 3 : 1), dropMul: sc.drop * (fin ? 1.8 : 0.7) });
    editUser(u.conn.user, x => { x.gal.shards[nx.realm] = (x.gal.shards[nx.realm] || 0) + 1; x.gal.best = Math.max(x.gal.best, Math.min(G.J, G.j + 1)); });
    if (!fin) u.hp = Math.min(u.max, u.hp + u.max * 0.25);
  }
  G.cleared += 1;
  G.shards[nx.realm] = (G.shards[nx.realm] || 0) + 1;
  if (fin) return finishRoom(r, 1);
  G.j += 1;
  G.next = null; G.opts = null;
  if (G.j >= G.J) {
    const fb = galFinalBoss(G.warp);
    G.next = { realm: 13, bi: fb, bless: null, risk: 1 };
    G.seq.push(13);
    r.pause = { type: 'wait', t: 4, text: '' };
    for (const u of live) u.conn.send({ t: 'pause', k: 'wait', sec: 4, text: '🌌 The Galactic Core awaits…', sub: BOSSES[fb].n + ' is waiting for you' });
    return;
  }
  G.opts = galRoutes(G);
  const view = G.opts.map((o, k) => galOptView(o, k));
  const opts = new Map();
  for (const u of live) {
    opts.set(u.id, G.opts.map((_, k) => 'g' + k));
    u.conn.send({ t: 'pause', k: 'pick', sec: 20, floor: G.j, gal: 1, text: `Jump ${G.j}/${G.J} cleared! Choose your next destination.`, opts: view });
  }
  r.pause = { type: 'pick', t: 20, opts, chosen: new Set() };
}
// End of a run (win or loss): galaxy stars, shards summary, warp unlocks, cosmetics
function galFinish(r, u, win) {
  const G = r.gal;
  const stars = Math.round((Math.floor(G.cleared / 2) + (win ? 3 + 2 * G.warp : 0)) * evMult('gstars'));
  const info = { stars, cleared: G.cleared, J: G.J, warp: G.warp, win, shards: G.shards, drap: 0, cos: [] };
  let rel = null;
  editUser(u.conn.user, x => {
    x.gal.runs += 1; x.gal.stars += stars;
    if (win) {
      x.gal.wins += 1;
      x.gal.top = Math.max(x.gal.top, G.warp);
      info.drap = drapx(8 + 6 * G.warp); x.drapkins += info.drap;
      rel = giveRelic(x, rollRelic().id);
    }
    for (const cz of COSMETICS) {
      if (x.cos[cz.id]) continue;
      if ((cz.gs && x.gal.stars >= cz.gs) || (cz.gw && win && G.warp >= cz.gw)) { x.cos[cz.id] = 1; if (!x.look[cz.slot]) x.look[cz.slot] = cz.id; info.cos.push(cz.id); (u.acc.cos = u.acc.cos || []).push(cz.id); }
    }
  });
  if (rel) u.acc.relics.push(rel);
  u.acc.gal = info;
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
  // drop events multiply the NUMBER of drops: 3.5x = three guaranteed pets plus a 50% fourth
  const np = Math.min(1, b.chance * (mult || 1)) * evMult('drops');
  let nPets = Math.floor(np); if (Math.random() < np - nPets) nPets += 1;
  for (let k = 0; k < Math.min(nPets, 12); k++) {
    const pool = PETS.filter(p => b.drop.includes(p.tier));
    const lo = pool.filter(p => p.tier === b.drop[0]);
    const hi = pool.filter(p => p.tier !== b.drop[0]);
    let p = pick(hi.length && Math.random() < 0.18 ? hi : (lo.length ? lo : PETS));
    if (b.chance >= 0.5 && Math.random() < 0.002 * evMult('luck')) p = pick(OG_PETS); // the late bosses can very rarely drop an OG pet
    editUser(u, x => addPet(x, p.id, 1));
    unit.acc.pets.push(p.id);
  }
  const nr0 = Math.min(1, (0.05 + 0.04 * (diff || 0)) * (mult || 1)) * evMult('rdrops');
  let nRel = Math.floor(nr0); if (Math.random() < nr0 - nRel) nRel += 1;
  for (let k = 0; k < Math.min(nRel, 8); k++) {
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
  const mod = (o.mult || 1) * D.rew * (1 + 0.1 * r.mods.length) * evMult('brew');
  let coin = (o.coin != null ? o.coin : b.coin) * mod * (flawless ? 1.5 : 1);
  const xp = (o.xp != null ? o.xp : b.xp) * mod;
  payout(unit, coin, xp);
  editUser(u, x => {
    x.kills += 1;
    x.q.kills += 1;
    if (!b.adm) { // admin-only bosses never enter the player's bestiary / index
      x.bk[b.id] = (x.bk[b.id] || 0) + 1;
      x.bd[b.id] = Math.max(x.bd[b.id] === undefined ? -1 : x.bd[b.id], r.diff);
    }
    if (flawless) x.st.flawless += 1;
    x.st.dmg += unit.dealt;
    for (const cz of COSMETICS) {
      if (cz.boss === b.id && !x.cos[cz.id]) { x.cos[cz.id] = 1; if (!x.look[cz.slot]) x.look[cz.slot] = cz.id; (unit.acc.cos = unit.acc.cos || []).push(cz.id); }
    }
  });
  dropRoll(unit, idx, o.dropMul || 1, r.diff);
  if (b.adm) { // admin bosses pay a drapkin bounty on top
    const dn = drapx(Math.round(10 * b.bounty * (1 + r.diff * 0.5)));
    editUser(u, x => { x.drapkins += dn; });
    unit.acc.drap = (unit.acc.drap || 0) + dn; unit.acc.adm = true;
  }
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
      bossReward(r, u, r.bossIdx, { mult: r.mode === 'coop' ? 1 + 0.1 * (n - 1) : 1, coin: r.sc ? r.sc.coin : null, xp: r.sc ? r.sc.xp : null });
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
          editUser(u.conn.user, x => { x.lastChallenge = today(); x.coins += 3000; x.drapkins += drapx(12); x.st.daily += 1; });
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
  if (r.mode === 'galaxy') return galWin(r, live);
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
  endRoom(r);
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
    if (r.mode === 'galaxy') galFinish(r, u, win);
    if (r.mode === 'galaxy') msg = win ? '🌌 GALAXY CONQUERED!' : `💀 Your ship went down after ${r.gal.cleared} jump(s) — ${r.gal.cleared >= 3 ? 'nice run!' : 'the stars remember.'}`;
    else if (r.mode === 'tower') msg = win ? '' : `💀 The climb ends on Floor ${r.floor}. Best: ${u.conn.user.tb}`;
    else if (r.mode === 'horde') msg = `💀 You survived ${Math.max(0, r.wave - 1)} wave(s). Best: ${u.conn.user.hb}`;
    else if (r.mode === 'rush') msg = win ? '🏆 BOSS RUSH CLEARED!' : `💀 Rush ended at boss ${r.floor + 1}/${r.rushList.length}`;
    else msg = win ? `🏆 Defeated ${b.n}!` : `💀 Defeated by ${b.n}. Upgrade your weapon, relics or pets, and watch the warnings!`;
    if (r.mode === 'tower' && !win && u.conn.user.tb < r.floor - 1) editUser(u.conn.user, x => { x.tb = Math.max(x.tb, r.floor - 1); });
    u.conn.send({
      t: 'over', win, mode: r.mode, msg,
      nextStage: r.mode === 'campaign' && win ? Math.min(LAST, r.bossIdx + 1) : null,
      rew: u.acc, stats: stats(r, u), diff: D.n, floor: r.floor, wave: r.wave, gal: r.mode === 'galaxy' ? u.acc.gal : undefined
    });
  }
}
function stats(r, u) { return { dealt: u.dealt, taken: u.taken, crits: u.crit, parries: u.parried, dodges: u.dodged, time: Math.round(r.time) }; }


/* ============================ PENALTY SHOOTOUT vs SOCCER LEGENDS ============================ */
// The stronger your hero, the sharper the legend plays: keeper reads and shot accuracy scale with your power.
function penSkill(u, L) {
  const pow = weaponDmg(u) + petPower(u);
  return clampF(0.30 + 0.1 * Math.log10(1 + pow / 40) + 0.0035 * Math.min(u.level, 150) + 0.03 * (u.stars || 0) + L.base, 0.3, 0.93);
}
function penView(P) {
  return {
    t: 'pen', i: P.i, legend: { id: P.L.id, n: P.L.n, e: P.L.e, sub: P.L.sub, kit: P.L.kit }, round: P.round, you: P.score[0], opp: P.score[1], phase: P.phase,
    skill: Math.round(P.skill * 100), last: P.last, log: P.log.slice(-10), over: P.over, win: P.win, rew: P.rew, sd: P.round > 5, kicks: P.kicks
  };
}
function penCheckEnd(P) {
  const [a, b] = P.score, [ka, kb] = P.kicks;
  if (ka < 5 || kb < 5) { const ra = 5 - ka, rb = 5 - kb; if (a > b + rb) return 1; if (b > a + ra) return 2; return 0; }
  if (ka === kb && a !== b) return a > b ? 1 : 2;
  return 0;
}
function penFinish(c, P, winner) {
  P.over = true; P.win = winner === 1;
  const u = c.user, L = P.L, li = LEGENDS.indexOf(L);
  const base = Math.round(1200 * Math.pow(1.9, li) * (0.6 + P.skill));
  const rew = { coins: P.win ? base : Math.round(base * 0.15), xp: P.win ? Math.round(base * 0.5) : 30, drap: P.win ? drapx(4 + li * 3) : 0 };
  editUser(u, x => {
    x.coins += rew.coins; x.drapkins += rew.drap; addXp(x, rew.xp);
    if (P.win) {
      x.lg[L.id] = (x.lg[L.id] || 0) + 1;
      if (L.reward && !x.cos[L.reward]) { x.cos[L.reward] = 1; rew.cos = L.reward; }
    }
  });
  P.rew = rew;
  c.send(penView(P));
  c.pen = null;
}
function penKickDone(c, P) {
  const e = penCheckEnd(P);
  if (e) return penFinish(c, P, e);
  c.send(penView(P));
}
function penHandler(c, m) {
  const P = c.pen;
  if (!P || P.over) return;
  const sk = P.skill;
  if (P.phase === 'shoot' && m.a === 'shoot') {
    const dir = clampN(m.dir, 0, 2), hi = m.h ? 1 : 0, pw = clampF(Number(m.pow) || 0, 0, 1);
    const keeperRead = Math.random() < sk * 0.85;
    const kdir = keeperRead ? dir : Math.floor(Math.random() * 3);
    let miss = pw > 0.95 ? 0.65 : 0.06 + (hi ? 0.05 : 0);
    if (pw < 0.15) miss = 0.2;
    const missed = Math.random() < miss;
    const cornerTop = hi && dir !== 1 && pw > 0.6;
    const saveP = pw < 0.35 ? 0.95 : cornerTop ? 0.3 * sk : 0.75 * sk + 0.1;
    const saved = !missed && kdir === dir && Math.random() < saveP;
    const goal = !missed && !saved;
    P.kicks[0] += 1;
    if (goal) P.score[0] += 1;
    P.last = { who: 'you', dir, h: hi, kdir, goal, saved, miss: missed };
    P.log.push(`${goal ? '⚽ GOAL!' : saved ? '🧤 Saved by ' + P.L.n : '💨 Missed!'}`);
    P.phase = 'save';
    return penKickDone(c, P);
  }
  if (P.phase === 'save' && m.a === 'dive') {
    const dive = clampN(m.dir, 0, 2);
    const hist = P.dives;
    let dir;
    if (Math.random() < sk * 0.8) { const min = Math.min(...hist); const opts = [0, 1, 2].filter(d => hist[d] === min); dir = pick(opts); } else dir = Math.floor(Math.random() * 3);
    hist[dive] += 1;
    const hi = Math.random() < 0.5 ? 1 : 0;
    const missed = Math.random() < 0.03 + 0.08 * (1 - sk);
    const saveP = clampF(0.88 - 0.55 * sk, 0.25, 0.8);
    const saved = !missed && dive === dir && Math.random() < saveP;
    const goal = !missed && !saved;
    P.kicks[1] += 1;
    if (goal) P.score[1] += 1;
    P.last = { who: 'opp', dir, h: hi, kdir: dive, goal, saved, miss: missed };
    P.log.push(`${goal ? '😬 ' + P.L.n + ' scores!' : saved ? '🧤 YOU SAVED IT!' : '🎉 ' + P.L.n + ' missed!'}`);
    P.round = P.kicks[1] + 1;
    P.phase = 'shoot';
    return penKickDone(c, P);
  }
}
function startPen(c, li) {
  const u = c.user, i = clampN(li, 0, LEGENDS.length - 1), L = LEGENDS[i];
  if (i > 0 && !u.lg[LEGENDS[i - 1].id] && !u.admin) return toast(c, `Beat ${LEGENDS[i - 1].n} first!`);
  leaveAll(c);
  c.pen = { i, L, skill: penSkill(u, L), round: 1, score: [0, 0], kicks: [0, 0], phase: 'shoot', last: null, log: [`🏟️ ${L.n} steps up. Shootout!`], dives: [0, 0, 0], over: false };
  c.send(penView(c.pen));
}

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
    login(c, u);
    saveNow(); // a new account is written to disk at once (not 1 second later), so stopping the server right after never loses it
  },

  login(c, m) {
    if (ipBlocked(c.ip)) return c.send({ t: 'err', text: 'Too many wrong tries. Wait a minute, then try again.' });
    const typed = String(m.name || '').trim();
    const u = findLoose(typed);
    const pw = String(m.pass || '').slice(0, 64);
    if (!u) {
      ipFail(c.ip);
      return c.send({ t: 'err', code: 'nouser', text: `There is no player called "${typed.slice(0, 16)}" on this server. Check the spelling, or tap NEW PLAYER to make it.` + (bootFresh && process.uptime() < 7 * 86400 ? ' (This server started with an empty save file. If you had an account before, the host did not keep data.json.)' : '') });
    }
    if (!checkPw(u, pw)) {
      ipFail(c.ip);
      return c.send({ t: 'err', code: 'badpw', text: `Wrong password for ${u.name}. Try again.` });
    }
    const banMsg = banned(key(u.name));
    if (banMsg) return c.send({ t: 'err', text: banMsg });
    if (maintenance && !u.admin) return c.send({ t: 'err', text: 'Server is in maintenance. Try again later.' });
    login(c, u);
  },

  resume(c, m) {
    const tok = String(m.tok || '').slice(0, 100);
    const rec = tok ? DB.tokens[sha(tok)] : null;
    const k = rec && rec.exp > Date.now() ? rec.k : null;
    const u = k && find(k);
    if (!u) return c.send({ t: 'err', text: '', silent: true });
    const bm = banned(k);
    if (bm) return c.send({ t: 'err', text: bm, silent: true });
    if (maintenance && !u.admin) return c.send({ t: 'err', text: 'The server is in maintenance. Try again in a moment.', keep: true });
    login(c, u, tok);
  },

  chpass(c, m) { // Settings -> change password
    const u = c.user; if (!u || !m) return;
    if (ipBlocked(c.ip)) return toast(c, 'Too many wrong tries. Wait a minute.', 'bad');
    const oldPw = String(m.old || '').slice(0, 64), nw = String(m.pw || '');
    if (!checkPw(u, oldPw)) { ipFail(c.ip); return toast(c, 'Your current password is wrong.', 'bad'); }
    if (nw.length < 4 || nw.length > 64) return toast(c, 'The new password needs 4-64 characters.', 'bad');
    if (nw === oldPw) return toast(c, 'That is the same password.', 'bad');
    u.salt = crypto.randomBytes(16).toString('hex'); u.hash = hashPw(nw, u.salt);
    revokeTokens(key(u.name), m.tok); // every other device has to sign in again with the new password
    saveNow();
    c.send({ t: 'chpass', ok: true });
    toast(c, '🔑 Password changed. Other devices must sign in again.', 'good');
  },

  ping(c) { c.send({ t: 'pong' }); },
  where(c, m) {
    if (['play', 'pets', 'shop', 'gear', 'quests', 'friends', 'chat', 'ranks', 'admin', 'settings', 'trade'].includes(m.tab)) c.where = m.tab;
  },

  logout(c, m) {
    if (c.user && m && m.tok) { const h = sha(String(m.tok).slice(0, 100)); const rec = DB.tokens[h]; if (rec && rec.k === key(c.user.name)) { delete DB.tokens[h]; saveSoon(); } } // this device is signed out for good
    if (c.user) tradeDrop(c, `${c.user.name} logged out.`);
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
      if (day === 7) { const n = drapx(15); x.drapkins += n; const rel = rollRelic(); const info = giveRelic(x, rel.id); bonus = ` + ${n} 🎃 + relic ${RELIC[info.id].e}`; }
      else if (day === 4) { const n = drapx(4); x.drapkins += n; bonus = ` + ${n} 🎃`; }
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
      else if (r < 0.7) { const n = drapx(2 + Math.floor(Math.random() * 6)); x.drapkins += n; msg = '🎡 You won ' + n + ' drapkins!'; idx = 1; }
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
    const dq = drapx(d.drap);
    editUser(u, x => { x.q.claimed[i] = true; x.coins += d.coins; x.drapkins += dq; });
    toast(c, '✅ Quest reward: 🪙' + d.coins + (dq ? ' + 🎃' + dq : ''), 'good');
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
    if (!petById(id) || !u.pets[id]) return;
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
    const kind = eggKind(m.kind);
    const E = EGGS[kind];
    const n = [1, 5, 10].includes(Number(m.n)) ? Number(m.n) : 1;
    const each = Math.max(1, Math.ceil(E.cost * evMult('shop')));
    const total = each * n;
    const cur = E.cur === 'd' ? 'drapkins' : 'coins';
    if (u[cur] < total) return toast(c, 'Not enough ' + cur);
    const results = [];
    editUser(u, x => {
      x[cur] -= total;
      for (let i = 0; i < n; i++) {
        const egg = rollEgg(kind);
        addPet(x, egg.p.id, 1);
        if (egg.shiny) x.sh[egg.p.id] = true;
        x.q.eggs += 1; x.st.eggs += 1;
        results.push({ id: egg.p.id, tier: egg.tier, shiny: egg.shiny });
      }
    });
    c.send({ t: 'hatch', list: results, kind });
  },

  fuse(c, m) {
    const u = c.user;
    const p = PET_MAP[String(m.id || '')]; // only normal pets: Neon, Mega and hybrid pets have their own machines
    if (!p || (u.pets[p.id] || 0) < 3) return toast(c, 'You need 3 of the same pet');
    if (p.tier === 'OG') return toast(c, 'OG is the top rarity. Nothing is higher.');
    const ti = TIERS.indexOf(p.tier);
    let out;
    if (p.tier === 'Secret') out = Math.random() < 0.08 ? pick(OG_PETS) : (pick(PETS.filter(x => x.tier === 'Secret' && x.id !== p.id)) || p); // 8% for an OG pet
    else {
      const up = Math.random() < 0.75 ? TIERS[ti + 1] : p.tier;
      out = pick(PETS.filter(x => x.tier === up && x.id !== p.id)) || pick(PETS.filter(x => x.tier === up)) || p;
    }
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
        mmr: t.mmr, tb: t.tb, hb: t.hb, pets: baseCount(t), ach: t.ach.length, stage: t.stage, equip: t.equip,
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
    } else if (m.k === 'galaxy') {
      const warp = clampN(m.warp, 0, WARPS.length - 1);
      if (warp > u.gal.top + 1 && !u.admin) return toast(c, 'Win the previous warp level first');
      const base = clampN(u.stage, 0, LAST);
      if (m.pick === undefined || m.pick === null) {
        const opts = galRoutes({ seq: [], j: 0 });
        c.galPre = { warp, opts, base };
        return c.send({ t: 'galroute', warp, J: GAL_JUMPS, opts: opts.map((o, k) => galOptView(o, k)) });
      }
      const pre = c.galPre;
      if (!pre || pre.warp !== warp) return toast(c, 'Route expired. Launch again.');
      const k = clampN(m.pick, 0, pre.opts.length - 1);
      c.galPre = null;
      const first = pre.opts[k];
      startRoom('galaxy', [c], {
        gal: { warp, base: pre.base, J: GAL_JUMPS, j: 0, seq: [first.realm], opts: null, next: first, cleared: 0, shards: {} },
        mods: rollMods(Math.max(0, warp - 1))
      });
    } else if (m.k === 'rift') {
      const i = clampN(m.i, 0, BOSSES.length - 1);
      const err = riftLock(u, i, diff);
      if (err) return toast(c, err);
      startRoom('boss', [c], { bossIdx: i, diff, mods: rollMods(DIFF[diff].mut), base: stage });
    } else if (m.k === 'pen') {
      startPen(c, m.i);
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

  class(c, m) {
    const id = String(m.id || '');
    if (!CLASSES[id]) return;
    editUser(c.user, x => { x.cls = id; x.clsPicked = true; });
    toast(c, `${CLASSES[id].e} You are now a ${CLASSES[id].n}!`, 'good');
  },

  cbuy(c, m) {
    const it = COSM[String(m.id || '')];
    const u = c.user;
    if (!it) return;
    if (it.cur === 'x') return toast(c, 'Not for sale. Earn it by defeating its boss!');
    if (u.cos[it.id]) return toast(c, 'You already own that');
    const pr = Math.max(1, Math.ceil(it.price * evMult('shop')));
    if (it.cur === 'd') { if (u.drapkins < pr) return toast(c, 'Not enough drapkins'); editUser(u, x => { x.drapkins -= pr; x.cos[it.id] = 1; x.look[it.slot] = it.id; }); }
    else { if (u.coins < pr) return toast(c, 'Not enough coins'); editUser(u, x => { x.coins -= pr; x.cos[it.id] = 1; x.look[it.slot] = it.id; }); }
    toast(c, `Bought and equipped ${it.n}!`, 'good');
  },

  ceq(c, m) {
    const slot = String(m.slot || '');
    if (!LOOK_SLOTS.includes(slot)) return;
    if (!m.id) return editUser(c.user, x => { delete x.look[slot]; });
    const it = COSM[String(m.id)];
    if (!it || it.slot !== slot || !c.user.cos[it.id]) return;
    editUser(c.user, x => { x.look[slot] = it.id; });
  },

  ibuy(c, m) {
    const it = ITEM[String(m.id || '')];
    const u = c.user;
    if (!it) return;
    const pr = Math.max(1, Math.ceil(it.price * evMult('shop')));
    if ((it.cur === 'd' ? u.drapkins : u.coins) < pr) return toast(c, it.cur === 'd' ? 'Not enough drapkins' : 'Not enough coins');
    editUser(u, x => {
      if (it.cur === 'd') x.drapkins -= pr; else x.coins -= pr;
      if (it.id === 'xp30') x.boostXp = Math.max(Date.now(), x.boostXp || 0) + 30 * 60000;
      else if (it.id === 'coin30') x.boostCoin = Math.max(Date.now(), x.boostCoin || 0) + 30 * 60000;
      else if (it.id === 'tonic') x.inv.tonic = (x.inv.tonic || 0) + 3;
      else if (it.id === 'ward') x.inv.ward = (x.inv.ward || 0) + 3;
      else if (it.id === 'phoenix') x.inv.phoenix = (x.inv.phoenix || 0) + 1;
      else if (it.id === 'respec') { for (const k in x.sl) x.sp += x.sl[k]; x.sl = {}; }
    });
    toast(c, `${it.e} ${it.n} activated!`, 'good');
  },

  mv(c, m) {
    const r = c.room;
    if (!r || r.over || r.pause) return;
    const me = r.units.find(u => u.conn === c);
    if (!me || me.hp <= 0 || me.stun > 0) return;
    const nx = Number(m.x), nz = Number(m.z);
    if (!Number.isFinite(nx) || !Number.isFinite(nz)) return;
    const now = Date.now();
    const dt = Math.min(0.4, (now - (me.mvT || now - 66)) / 1000);
    me.mvT = now;
    const allow = (me.spd || 7) * dt * 1.4 + 0.35 + (me.dash > 0 ? 6 : 0);
    let dx = nx - me.x, dz = nz - me.z;
    const d = Math.hypot(dx, dz);
    if (d > allow) { dx *= allow / d; dz *= allow / d; }
    me.x += dx; me.z += dz;
    clampArena(me, 0.8);
  },

  leave(c) {
    if (c.spec || c.pen) { leaveAll(c); return c.send({ t: 'left' }); }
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
    if (r.mode === 'galaxy') {
      const mm = /^g([0-2])$/.exec(String(m.id || ''));
      if (!mm || !r.gal || !r.gal.opts || r.gal.next) return;
      return galChoose(r, Number(mm[1]));
    }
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
      c.send({ t: 'cmdlist', list: cmdList() });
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
    let fn = Object.prototype.hasOwnProperty.call(CM, name) ? CM[name] : null;
    let args = parts.slice(1);
    // forgiving console: an event's bare id (x10coins, godhour, drapkinrain ...) runs that event; "<id> off" stops it
    if (!fn && Object.prototype.hasOwnProperty.call(EVENTS, name)) {
      if (key(args[0] || '') === 'off') fn = CM['stop_' + name]; else fn = CM['ev_' + name];
    }
    if (!fn) return c.send({ t: 'clog', text: `Unknown command "${name.slice(0, 40)}".` + (suggestCmds(name).length ? ' Did you mean: ' + suggestCmds(name).join(', ') + ' ?' : '') + '\nType "cmds <word>" to search all ' + Object.keys(CM).length + ' commands.' });
    c.send({ t: 'clog', text: String(fn(c, args, line)) });
  }
};

H.pen = penHandler;

// "did you mean" for the admin console (typos are easy when typing fast)
function suggestCmds(name) {
  const names = Object.keys(CM).concat(Object.keys(EVENTS).filter(id => !CM[id])), flat = x => x.replace(/[_\-]/g, '');
  const q = flat(name);
  if (!q) return [];
  const hit = names.filter(n => flat(n).includes(q)).sort((a, b) => a.length - b.length);
  if (hit.length) return hit.slice(0, 6);
  const lev = (a, b) => {
    if (Math.abs(a.length - b.length) > 3) return 9;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  };
  const lim = q.length > 6 ? 3 : 2;
  return names.map(n => [Math.min(lev(flat(n), q), lev(flat(n.replace(/^(ev|stop|summon|boss|fight|pet|relic|cos|give|petsall|pettier)_/, '')), q) + 1), n]).filter(x => x[0] <= lim).sort((a, b) => a[0] - b[0] || a[1].length - b[1].length).slice(0, 6).map(x => x[1]);
}

/* ============================ IDEAS / FEEDBACK BOARD ============================ */
const FB_CATS = ['idea', 'boss', 'item', 'mode', 'bug', 'other'];
const FB_ST = ['new', 'planned', 'doing', 'done', 'rejected'];
let fbSeq = DB.feedback.reduce((m, f) => Math.max(m, f.id || 0), 0);
function fbView(f, c) {
  const me = c && c.user ? key(c.user.name) : '';
  return { id: f.id, by: f.by, av: f.av, text: f.text, cat: f.cat, t: f.t, v: f.votes.length, me: f.votes.includes(me) ? 1 : 0, mine: key(f.by) === me ? 1 : 0, st: f.st, note: f.note || '' };
}
function fbList(c) {
  const adm = c.user.admin, me = key(c.user.name);
  return DB.feedback.filter(f => adm || f.st !== 'rejected' || key(f.by) === me)
    .sort((a, b) => (b.votes.length - a.votes.length) || (b.t - a.t)).slice(0, 300).map(f => fbView(f, c));
}
function fbPushList(c) { c.send({ t: 'fblist', list: fbList(c), fbNew: c.user.admin ? DB.feedback.filter(f => f.st === 'new').length : 0 }); }
H.fblist = c => fbPushList(c);
H.fb = (c, m) => {
  const u = c.user;
  const text = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  const cat = FB_CATS.includes(m.cat) ? m.cat : 'idea';
  if (text.length < 6) return c.send({ t: 'fbok', ok: false, msg: 'Write a little more (at least 6 characters).' });
  const now = Date.now();
  if (c.fbT && now - c.fbT < 12000) return c.send({ t: 'fbok', ok: false, msg: 'Slow down a little, then send your next idea.' });
  const day = DB.feedback.filter(f => key(f.by) === key(u.name) && now - f.t < 86400000).length;
  if (day >= 15 && !u.admin) return c.send({ t: 'fbok', ok: false, msg: 'That is plenty of ideas for today. Come back tomorrow!' });
  if (DB.feedback.some(f => key(f.by) === key(u.name) && f.text.toLowerCase() === text.toLowerCase())) return c.send({ t: 'fbok', ok: false, msg: 'You already sent that one.' });
  if (DB.mutes.includes(key(u.name))) return c.send({ t: 'fbok', ok: false, msg: 'You are muted.' });
  c.fbT = now;
  const f = { id: ++fbSeq, by: u.name, av: u.av, text, cat, t: now, votes: [], st: 'new', note: '' };
  DB.feedback.push(f);
  if (DB.feedback.length > 600) { const i = DB.feedback.findIndex(x => x.st === 'rejected' || x.st === 'done'); DB.feedback.splice(i >= 0 ? i : 0, 1); }
  saveSoon();
  c.send({ t: 'fbok', ok: true, msg: 'Sent! Thank you. The creators can see it.', item: fbView(f, c) });
  for (const o of online.values()) {
    if (o.user && o.user.admin) { o.send({ t: 'fbnew', item: fbView(f, o), fbNew: DB.feedback.filter(x => x.st === 'new').length }); toast(o, `💡 New ${cat} from ${u.name}: ${text.slice(0, 70)}`, 'ach'); }
  }
};
H.fbvote = (c, m) => {
  const f = DB.feedback.find(x => x.id === Number(m.id));
  if (!f || (f.st === 'rejected' && !c.user.admin)) return;
  const me = key(c.user.name);
  if (key(f.by) === me) return toast(c, 'You cannot vote on your own idea');
  const i = f.votes.indexOf(me);
  if (i >= 0) f.votes.splice(i, 1); else f.votes.push(me);
  saveSoon();
  c.send({ t: 'fbitem', item: fbView(f, c) });
};
H.fbset = (c, m) => {
  if (!c.user.admin) return;
  const f = DB.feedback.find(x => x.id === Number(m.id));
  if (!f) return;
  if (FB_ST.includes(m.st)) f.st = m.st;
  if (typeof m.note === 'string') f.note = m.note.slice(0, 200);
  saveSoon();
  c.send({ t: 'fbitem', item: fbView(f, c), fbNew: DB.feedback.filter(x => x.st === 'new').length });
  const au = online.get(key(f.by));
  if (au && m.st && FB_ST.includes(m.st) && m.st !== 'new') toast(au, `💡 Your idea "${f.text.slice(0, 40)}" is now ${m.st.toUpperCase()}${f.note ? ' — ' + f.note : ''}!`, 'ach');
};
H.fbdel = (c, m) => {
  const i = DB.feedback.findIndex(x => x.id === Number(m.id));
  if (i < 0) return;
  const f = DB.feedback[i];
  if (!c.user.admin && key(f.by) !== key(c.user.name)) return;
  DB.feedback.splice(i, 1);
  saveSoon();
  fbPushList(c);
};

/* ============================ MAIN LOOP ============================ */
let mmTick = 0;
setInterval(() => {
  for (let i = activeEvents.length - 1; i >= 0; i--) {
    if (activeEvents[i].until && activeEvents[i].until < Date.now()) { const was = EVENTS[activeEvents[i].name]; activeEvents.splice(i, 1); all({ t: 'events', list: eventList() }); if (was && was.rain) all({ t: 'fx', k: 'stop' }); }
  }
  try { tickRain(); } catch (e) { console.error('rain', e); }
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
  endevent: () => { activeEvents.length = 0; all({ t: 'events', list: [] }); all({ t: 'fx', k: 'stop' }); for (const x of online.values()) sendMe(x); return 'All events ended.'; },
  events: () => activeEvents.length ? activeEvents.map(e => EVENTS[e.name].label + ' (' + Math.max(0, Math.round((e.until - Date.now()) / 60000)) + 'm left)').join('\n') : 'No active events.'
};
CM.unban = (c, a) => {
  const k = key(a[0]);
  DB.bans = DB.bans.filter(x => x !== k);
  delete DB.tempbans[k];
  saveSoon();
  return `Unbanned ${k}`;
};


/* ============================ ADMIN COMMAND CENTER (300+) ============================ */
const CMETA = Object.create(null); // name -> [usage, category]
function def(name, usage, cat, fn) { if (CM[name] && process.env.DEBUG_DEF) console.warn('DUP CMD', name); CM[name] = fn; CMETA[name] = [usage, cat]; }
const num = (v, d, lo, hi) => clampN(Number.isFinite(Number(v)) ? Number(v) : d, lo == null ? -1e12 : lo, hi == null ? 1e12 : hi);
// Resolve "<user> rest..." (or just "rest..." for yourself)
function uv(c, a) { const t = a.length ? find(a[0]) : null; return t ? [t, a.slice(1)] : [c.user, a]; }
const mine = c => online.get(key(c.user.name));
const ago = ts => { if (!ts) return 'never'; const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? 'now' : m < 90 ? m + 'm ago' : m < 2880 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'; };
const hrs = s => ((s || 0) / 3600).toFixed(1) + 'h';
function userRow(u) {
  const oc = online.get(key(u.name));
  return { n: u.name, lv: u.level, st: u.stars || 0, stage: u.stage, kills: u.kills, wins: u.wins, pets: baseCount(u), coins: u.coins, tb: u.tb, hb: u.hb, mmr: u.mmr, cls: u.cls || '', seen: u.lastSeen || 0, played: u.played || 0, on: Boolean(oc), battle: Boolean(oc && oc.room), adm: Boolean(u.admin), created: u.created || 0 };
}
// ---- Galaxy progress tracker (admin only): one row per player who has touched the galaxy, with their live run if they are flying one
const GAL_REALMS = [7, 8, 9, 10, 11, 12, 13];
function galRow(u) {
  const oc = online.get(key(u.name)), rm = oc && oc.room && oc.room.mode === 'galaxy' ? oc.room : null, G = rm && rm.gal;
  const g = u.gal || {};
  const dims = GAL_REALMS.map(rid => (DIM_BOSSES[rid] || []).filter(i => u.bd[BOSSES[i].id] !== undefined).length);
  return {
    n: u.name, av: u.av, lv: u.level, stage: u.stage, stars: g.stars || 0, runs: g.runs || 0, wins: g.wins || 0, top: g.top == null ? -1 : g.top, best: g.best || 0,
    shards: Object.values(g.shards || {}).reduce((t2, v) => t2 + (v || 0), 0), kinds: Object.keys(g.shards || {}).length, sh: g.shards || {},
    rifts: dims.reduce((t2, v) => t2 + v, 0), dims, on: Boolean(oc), seen: u.lastSeen || 0,
    live: G ? { warp: G.warp, j: G.j, J: G.J, cleared: G.cleared, title: rm.title || '', hp: Math.round(100 * (() => { const b = rm.units.find(x => x.kind === 'boss'); return b ? Math.max(0, b.hp / b.max) : 0; })()) } : null
  };
}
function galRows(everyone) { return Object.values(DB.users).map(galRow).filter(r => everyone || r.runs || r.stars || r.rifts || r.live); }
H.galtrack = (c, m) => {
  if (!c.user.admin) return;
  const rows = galRows(Boolean(m && m.all)).sort((a, b) => (Number(Boolean(b.live)) - Number(Boolean(a.live))) || (b.stars - a.stars) || (b.wins - a.wins));
  c.send({ t: 'galtrack', list: rows.slice(0, 400), total: Object.keys(DB.users).length, J: GAL_JUMPS, warps: WARPS.map(w => w.e + ' ' + w.n), at: Date.now() });
};
H.plist = (c) => { if (!c.user.admin) return; c.send({ t: 'plist', list: Object.values(DB.users).map(userRow).sort((a, b) => (b.on - a.on) || (b.seen - a.seen)) }); };

// ---- numeric stat families: add<f> set<f> take<f> max<f> zero<f>
const STATS = [['coins', 1e12], ['drapkins', 1e9], ['level', 999], ['xp', 1e12], ['sp', 1e6], ['weapon', 999], ['stage', LAST], ['mmr', 9999], ['kills', 1e9], ['wins', 1e9], ['losses', 1e9], ['tb', 9999], ['hb', 9999], ['stars', 99], ['streak', 9999]];
for (const [f, max] of STATS) {
  const lo = f === 'level' ? 1 : 0;
  def('add' + f, `add${f} [user] <n>`, 'Economy & Stats', (c, a) => { const [t, r] = uv(c, a); editUser(t, x => { x[f] += num(r[0], 100); }); return `${t.name}: ${f} = ${t[f]}`; });
  def('set' + f, `set${f} [user] <n>`, 'Economy & Stats', (c, a) => { const [t, r] = uv(c, a); editUser(t, x => { x[f] = clampN(num(r[0], 0), lo, max); if (f === 'level') x.xp = 0; }); return `${t.name}: ${f} = ${t[f]}`; });
  def('take' + f, `take${f} [user] <n>`, 'Economy & Stats', (c, a) => { const [t, r] = uv(c, a); editUser(t, x => { x[f] = Math.max(lo, x[f] - num(r[0], 100)); }); return `${t.name}: ${f} = ${t[f]}`; });
  def('max' + f, `max${f} [user]`, 'Economy & Stats', (c, a) => { const [t] = uv(c, a); editUser(t, x => { x[f] = f === 'coins' ? 999999999 : f === 'drapkins' ? 99999999 : Math.min(max, f === 'level' ? 99 : f === 'stage' ? LAST : f === 'stars' ? 10 : 9999); }); return `${t.name}: ${f} = ${t[f]}`; });
  def('zero' + f, `zero${f} [user]`, 'Economy & Stats', (c, a) => { const [t] = uv(c, a); editUser(t, x => { x[f] = lo; }); return `${t.name}: ${f} = ${t[f]}`; });
}

// ---- per-ID families
for (const p of PETS) {
  def('pet_' + p.id, `pet_${p.id} [user] [n]`, 'Pets', (c, a) => { const [t, r] = uv(c, a); editUser(t, x => { addPet(x, p.id, num(r[0], 1, 1, 99)); }); return `Gave ${p.n} to ${t.name}`; });
  def('shiny_' + p.id, `shiny_${p.id} [user]`, 'Pets', (c, a) => { const [t] = uv(c, a); editUser(t, x => { if (!x.pets[p.id]) addPet(x, p.id, 1); x.sh[p.id] = true; }); return `Shiny ${p.n} for ${t.name}`; });
  def('unpet_' + p.id, `unpet_${p.id} [user]`, 'Pets', (c, a) => { const [t] = uv(c, a); editUser(t, x => { delete x.pets[p.id]; delete x.sh[p.id]; x.equip = x.equip.filter(q => q !== p.id); }); return `Removed ${p.n} from ${t.name}`; });
}
for (const r of RELICS) {
  def('relic_' + r.id, `relic_${r.id} [user]`, 'Relics', (c, a) => { const [t] = uv(c, a); editUser(t, x => { giveRelic(x, r.id); }); return `Relic ${r.n} -> ${t.name} (Lv${t.relics[r.id]})`; });
  def('relicmax_' + r.id, `relicmax_${r.id} [user]`, 'Relics', (c, a) => { const [t] = uv(c, a); editUser(t, x => { x.relics[r.id] = 5; }); return `Relic ${r.n} maxed for ${t.name}`; });
  def('unrelic_' + r.id, `unrelic_${r.id} [user]`, 'Relics', (c, a) => { const [t] = uv(c, a); editUser(t, x => { delete x.relics[r.id]; x.rl = x.rl.filter(q => q !== r.id); }); return `Relic ${r.n} removed from ${t.name}`; });
}
for (const z of COSMETICS) {
  def('cos_' + z.id, `cos_${z.id} [user]`, 'Cosmetics', (c, a) => { const [t] = uv(c, a); editUser(t, x => { x.cos[z.id] = 1; }); return `Gave ${z.n} (${z.rar} ${z.slot}) to ${t.name}`; });
}
for (const b of BOSSES) {
  if (!b.adm) def('boss_' + b.id, `boss_${b.id} [user]`, 'Bosses', (c, a) => { const [t] = uv(c, a); editUser(t, x => { if (b.gal) x.bd[b.id] = Math.max(x.bd[b.id] === undefined ? -1 : x.bd[b.id], 0); else x.stage = Math.max(x.stage, b.idx); }); return b.gal ? `${t.name} has now beaten ${b.n} (dimension unlocked up to it)` : `${t.name} can now fight ${b.n} (stage ${b.idx + 1})`; });
  def('fight_' + b.id, `fight_${b.id} [diff 0-2]`, 'Bosses', (c, a) => {
    const cn = mine(c); if (!cn) return 'Not online';
    if (cn.room) leaveAll(cn);
    const d = num(a[0], 0, 0, 2);
    startRoom('boss', [cn], { bossIdx: b.idx, diff: d, mods: rollMods(DIFF[d].mut) });
    return `Fighting ${b.n} on ${DIFF[d].n}`;
  });
}
function startEvent(n, min, quiet) {
  for (let i = activeEvents.length - 1; i >= 0; i--) if (activeEvents[i].name === n) activeEvents.splice(i, 1); // restarting refreshes the timer instead of stacking
  activeEvents.push({ name: n, until: Date.now() + min * 60000 });
  all({ t: 'events', list: eventList() }); for (const x of online.values()) sendMe(x);
  if (EVENTS[n].abuse && !quiet) all({ t: 'announce', text: `${EVENTS[n].label} — for ${min} minute${min === 1 ? '' : 's'}!`, from: 'EVENT', sec: 6, style: 'gold' });
}
for (const n of Object.keys(EVENTS)) {
  def('ev_' + n, `ev_${n} [minutes] [quiet]`, 'Events', (c, a) => { startEvent(n, num(a[0], 30, 1, 1440), key(a[1]) === 'quiet'); return 'Started ' + EVENTS[n].label; });
  def('stop_' + n, `stop_${n}`, 'Events', () => { for (let i = activeEvents.length - 1; i >= 0; i--) if (activeEvents[i].name === n) activeEvents.splice(i, 1); all({ t: 'events', list: eventList() }); for (const x of online.values()) sendMe(x); if (EVENTS[n].rain) all({ t: 'fx', k: 'stop' }); return 'Stopped ' + n; });
}
for (const s2 of SKILLS) {
  def('skill_' + s2.id, `skill_${s2.id} [user]`, 'Skills', (c, a) => { const [t] = uv(c, a); editUser(t, x => { x.sl[s2.id] = 5; }); return `${s2.n} rank 5 for ${t.name}`; });
  def('unskill_' + s2.id, `unskill_${s2.id} [user]`, 'Skills', (c, a) => { const [t] = uv(c, a); editUser(t, x => { delete x.sl[s2.id]; }); return `${s2.n} reset for ${t.name}`; });
}
for (const id of Object.keys(CLASSES)) def('class_' + id, `class_${id} [user]`, 'Players', (c, a) => { const [t] = uv(c, a); editUser(t, x => { x.cls = id; }); return `${t.name} is now a ${CLASSES[id].n}`; });
for (const it of ITEMS) def('item_' + it.id, `item_${it.id} [user]`, 'Items', (c, a) => { const [t] = uv(c, a); editUser(t, x => { if (it.id === 'xp30') x.boostXp = Math.max(Date.now(), x.boostXp || 0) + 1800000; else if (it.id === 'coin30') x.boostCoin = Math.max(Date.now(), x.boostCoin || 0) + 1800000; else if (it.id === 'respec') { for (const k in x.sl) x.sp += x.sl[k]; x.sl = {}; } else x.inv[it.id] = (x.inv[it.id] || 0) + 3; }); return `${it.n} -> ${t.name}`; });
for (const L of LEGENDS) def('legend_' + L.id, `legend_${L.id} [user]`, 'Cosmetics', (c, a) => { const [t] = uv(c, a); editUser(t, x => { x.lg[L.id] = (x.lg[L.id] || 0) + 1; if (L.reward) x.cos[L.reward] = 1; }); return `${t.name} beat ${L.n} (reward granted)`; });

// ---- Galaxy & Dimensions
def('galaxy', 'galaxy [warp 0-4]   (start a Galaxy Conquest run right now)', 'Galaxy', (c, a) => {
  const cn = mine(c); if (!cn) return 'Not online';
  if (cn.room) leaveAll(cn);
  const warp = num(a[0], 0, 0, WARPS.length - 1);
  const first = galRoutes({ seq: [], j: 0 })[0];
  startRoom('galaxy', [cn], { gal: { warp, base: clampN(c.user.stage, 0, LAST), J: GAL_JUMPS, j: 0, seq: [first.realm], opts: null, next: first, cleared: 0, shards: {} }, mods: rollMods(Math.max(0, warp - 1)) });
  return `Galaxy Conquest started on Warp ${warp} (${WARPS[warp].n})`;
});
def('addgalstars', 'addgalstars [user] <n>', 'Galaxy', (c, a) => { const [t, r] = uv(c, a); editUser(t, x => { x.gal.stars += num(r[0], 10, -1e6, 1e6); }); return `${t.name}: ${t.gal.stars} galaxy stars`; });
def('setgalstars', 'setgalstars [user] <n>', 'Galaxy', (c, a) => { const [t, r] = uv(c, a); editUser(t, x => { x.gal.stars = num(r[0], 0, 0, 1e7); }); return `${t.name}: ${t.gal.stars} galaxy stars`; });
def('galwarp', 'galwarp [user] <-1..4>   (highest warp beaten; unlocks the next one)', 'Galaxy', (c, a) => { const [t, r] = uv(c, a); editUser(t, x => { x.gal.top = num(r[0], 4, -1, WARPS.length - 1); }); return `${t.name}: warp ${Math.min(WARPS.length - 1, t.gal.top + 1)} is now selectable`; });
def('galshards', 'galshards [user]   (one Star Shard from every dimension)', 'Galaxy', (c, a) => { const [t] = uv(c, a); editUser(t, x => { for (let i = 0; i <= 12; i++) x.gal.shards[i] = (x.gal.shards[i] || 0) + 1; }); return `${t.name} collected a shard from all 13 dimensions`; });
def('galreset', 'galreset [user]', 'Galaxy', (c, a) => { const [t] = uv(c, a); editUser(t, x => { x.gal = { stars: 0, runs: 0, wins: 0, top: -1, best: 0, shards: {} }; }); return `Galaxy progress reset for ${t.name}`; });
def('galwin', 'galwin [user]   (count as a Galaxy win, unlock the Core)', 'Galaxy', (c, a) => { const [t] = uv(c, a); editUser(t, x => { x.gal.wins += 1; x.gal.best = GAL_JUMPS; x.gal.top = Math.max(x.gal.top, 0); }); return `${t.name} now has ${t.gal.wins} galaxy win(s)`; });
def('galstats', 'galstats [user]', 'Galaxy', (c, a) => { const [t] = uv(c, a); const g = t.gal; return `${t.name}: ${g.stars} stars, ${g.runs} runs, ${g.wins} wins, best jump ${g.best}/${GAL_JUMPS}, top warp ${g.top}, shards from ${Object.keys(g.shards).length}/13 dimensions`; });
def('dimall', 'dimall [user]   (mark every dimension boss beaten)', 'Galaxy', (c, a) => { const [t] = uv(c, a); editUser(t, x => { for (const b of BOSSES) if (b.gal && x.bd[b.id] === undefined) x.bd[b.id] = 0; }); return `${t.name} has beaten every dimension boss`; });
for (const R of REALMS.filter(q => q.dim)) {
  def('dim_' + R.id, `dim_${R.id} [user]   (mark every boss of ${R.n} as beaten)`, 'Galaxy', (c, a) => { const [t] = uv(c, a); editUser(t, x => { for (const i of DIM_BOSSES[R.id]) if (x.bd[BOSSES[i].id] === undefined) x.bd[BOSSES[i].id] = 0; }); return `${t.name} cleared ${R.n}`; });
  def('fightdim_' + R.id, `fightdim_${R.id} [diff 0-2]   (fight a random boss of ${R.n})`, 'Galaxy', (c, a) => {
    const cn = mine(c); if (!cn) return 'Not online';
    if (cn.room) leaveAll(cn);
    const d = num(a[0], 0, 0, 2); const i = pick(DIM_BOSSES[R.id]);
    startRoom('boss', [cn], { bossIdx: i, diff: d, mods: rollMods(DIFF[d].mut), base: clampN(c.user.stage, 0, LAST) });
    return `Fighting ${BOSSES[i].n} in ${R.n}`;
  });
}

// ---- ideas / feedback inbox
def('ideas', 'ideas [new|planned|doing|done|rejected|all] [n]   (latest ideas from players)', 'Ideas', (c, a) => {
  const st = FB_ST.includes(a[0]) ? a[0] : null;
  const n = num(a.find(x => /^\d+$/.test(x)), 10, 1, 40);
  const list = DB.feedback.filter(f => !st || f.st === st).sort((x, y) => y.t - x.t).slice(0, n);
  if (!list.length) return 'No ideas here yet.';
  return list.map(f => `#${f.id} [${f.st}] ${f.cat} · ${f.by} · ▲${f.votes.length}  ${f.text.slice(0, 90)}`).join('\n');
});
def('ideas_top', 'ideas_top [n]   (most upvoted)', 'Ideas', (c, a) => DB.feedback.slice().sort((x, y) => y.votes.length - x.votes.length).slice(0, num(a[0], 10, 1, 40)).map(f => `#${f.id} ▲${f.votes.length} [${f.st}] ${f.by}: ${f.text.slice(0, 90)}`).join('\n') || 'No ideas yet.');
def('idea', 'idea <id>   (read one idea in full)', 'Ideas', (c, a) => { const f = DB.feedback.find(x => x.id === Number(a[0])); return f ? `#${f.id} from ${f.by} (${f.cat}, ${new Date(f.t).toLocaleString()}) ▲${f.votes.length} [${f.st}]\n${f.text}${f.note ? '\nNote: ' + f.note : ''}` : 'No idea with that id'; });
def('idea_set', 'idea_set <id> <new|planned|doing|done|rejected> [note...]', 'Ideas', (c, a) => {
  const f = DB.feedback.find(x => x.id === Number(a[0]));
  if (!f || !FB_ST.includes(a[1])) return 'Usage: idea_set <id> <new|planned|doing|done|rejected> [note]';
  H.fbset(c, { id: f.id, st: a[1], note: a.slice(2).join(' ') || f.note });
  return `#${f.id} is now ${f.st}`;
});
for (const st of FB_ST) def('idea_' + st, `idea_${st} <id> [note...]`, 'Ideas', (c, a) => { const f = DB.feedback.find(x => x.id === Number(a[0])); if (!f) return 'No idea with that id'; H.fbset(c, { id: f.id, st, note: a.slice(1).join(' ') || f.note }); return `#${f.id} marked ${st}`; });
def('idea_del', 'idea_del <id>', 'Ideas', (c, a) => { const i = DB.feedback.findIndex(x => x.id === Number(a[0])); if (i < 0) return 'No idea with that id'; DB.feedback.splice(i, 1); saveSoon(); return 'Deleted.'; });
def('ideas_clear', 'ideas_clear [status]   (delete every idea with that status; default: done + rejected)', 'Ideas', (c, a) => { const before = DB.feedback.length; DB.feedback = DB.feedback.filter(f => a[0] ? f.st !== a[0] : !(f.st === 'done' || f.st === 'rejected')); saveSoon(); return `Deleted ${before - DB.feedback.length} idea(s).`; });
def('idea_announce', 'idea_announce <id>   (show an idea on everyone\'s screen)', 'Ideas', (c, a) => { const f = DB.feedback.find(x => x.id === Number(a[0])); if (!f) return 'No idea with that id'; all({ t: 'announce', text: `💡 Idea from ${f.by}: ${f.text.slice(0, 160)}`, from: c.user.name, sec: 9, style: 'gold' }); return 'Announced.'; });
def('ideas_count', 'ideas_count', 'Ideas', () => FB_ST.map(st => `${st}: ${DB.feedback.filter(f => f.st === st).length}`).join(' · ') + ` · total ${DB.feedback.length}`);
def('ideas_mine', 'ideas_mine <user>   (everything one player has sent)', 'Ideas', (c, a) => DB.feedback.filter(f => key(f.by) === key(a[0])).map(f => `#${f.id} [${f.st}] ${f.text.slice(0, 90)}`).join('\n') || 'Nothing from that player.');

// ---- screen / messaging (everyone sees these)
const FX = ['confetti', 'shake', 'flash', 'rain', 'party', 'darkness', 'glitch', 'hearts', 'fireworks', 'spin', 'zoom', 'rainbow'];
for (const f of FX) def('fx_' + f, `fx_${f} [seconds]`, 'Screen Effects', (c, a) => { all({ t: 'fx', k: f, sec: num(a[0], 6, 1, 60) }); return `Effect ${f} sent to ${online.size} player(s)`; });
const txt = (a) => a.join(' ').slice(0, 300);
def('broadcast', 'broadcast <text>', 'Messaging', (c, a) => { if (!a.length) return 'Usage: broadcast <text>'; all({ t: 'bc', from: c.user.name, text: txt(a) }); return 'Broadcast sent.'; });
CM.bc = CM.broadcast; CMETA.bc = ['bc <text>', 'Messaging'];
def('announce', 'announce <text>', 'Messaging', (c, a) => { if (!a.length) return 'Usage: announce <text>'; all({ t: 'announce', text: txt(a), from: c.user.name, sec: 8 }); return 'Big announcement shown to everyone.'; });
def('announce_red', 'announce_red <text>', 'Messaging', (c, a) => { all({ t: 'announce', text: txt(a), from: c.user.name, sec: 8, style: 'red' }); return 'Sent.'; });
def('announce_gold', 'announce_gold <text>', 'Messaging', (c, a) => { all({ t: 'announce', text: txt(a), from: c.user.name, sec: 8, style: 'gold' }); return 'Sent.'; });
def('announce_long', 'announce_long <seconds> <text>', 'Messaging', (c, a) => { all({ t: 'announce', text: txt(a.slice(1)), from: c.user.name, sec: num(a[0], 15, 2, 120) }); return 'Sent.'; });
def('popup', 'popup <user|all> <text>', 'Messaging', (c, a) => {
  const body = txt(a.slice(1)); if (!body) return 'Usage: popup <user|all> <text>';
  if (a[0] === 'all') { all({ t: 'popup', text: body, from: c.user.name }); return 'Popup sent to all.'; }
  const tc = online.get(key(a[0])); if (!tc) return 'Not online'; tc.send({ t: 'popup', text: body, from: c.user.name }); return 'Popup sent.';
});
def('toastall', 'toastall <text>', 'Messaging', (c, a) => { all({ t: 'toast', text: txt(a), kind: 'ach' }); return 'Toast sent to all.'; });
def('toast', 'toast <user> <text>', 'Messaging', (c, a) => { const tc = online.get(key(a[0])); if (!tc) return 'Not online'; toast(tc, txt(a.slice(1)), 'ach'); return 'Sent.'; });
def('news', 'news <text>   (scrolling news bar for everyone)', 'Messaging', (c, a) => { DB.news = txt(a); saveSoon(); all({ t: 'news', text: DB.news }); return 'News ticker set.'; });
def('clearnews', 'clearnews', 'Messaging', () => { DB.news = ''; saveSoon(); all({ t: 'news', text: '' }); return 'News ticker cleared.'; });
def('whisper', 'whisper <user> <text>   (system whisper)', 'Messaging', (c, a) => { const tc = online.get(key(a[0])); if (!tc) return 'Not online'; tc.send({ t: 'chat', from: '📣 ' + c.user.name, text: txt(a.slice(1)), admin: true, title: 'Admin', av: c.user.av, whisper: tc.user.name }); return 'Sent.'; });
def('clearchat', 'clearchat', 'Messaging', () => { chatHist.length = 0; all({ t: 'chathist', list: [] }); all({ t: 'toast', text: '🧹 Chat cleared by an admin' }); return 'Chat cleared.'; });
def('countdown', 'countdown <seconds> <text>', 'Messaging', (c, a) => { const n = num(a[0], 10, 1, 60); for (let i = 0; i <= n; i++) setTimeout(() => all({ t: 'announce', text: i === n ? txt(a.slice(1)) || 'GO!' : String(n - i), from: 'Countdown', sec: 1.2, style: 'gold' }), i * 1000); return 'Countdown started.'; });

// ---- player info / progress / spectating
def('players', 'players [page|name-filter]   (everyone who has ever played)', 'Players', (c, a) => {
  let list = Object.values(DB.users).map(userRow);
  const f = a[0] && !/^\d+$/.test(a[0]) ? key(a[0]) : '';
  if (f) list = list.filter(x => key(x.n).includes(f));
  list.sort((x, y) => (y.on - x.on) || (y.seen - x.seen));
  const page = /^\d+$/.test(a[0] || '') ? Number(a[0]) : 1, per = 25, pages = Math.max(1, Math.ceil(list.length / per));
  const rows = list.slice((page - 1) * per, page * per).map(x => `${x.on ? '🟢' : '⚪'} ${x.n.padEnd(16)} LV${String(x.lv).padEnd(4)} stage ${String(x.stage + 1).padEnd(3)} kills ${String(x.kills).padEnd(5)} pets ${String(x.pets).padEnd(3)} ${hrs(x.played).padEnd(6)} ${x.on ? (x.battle ? 'IN BATTLE' : 'online') : ago(x.seen)}`);
  return `PLAYERS ${list.length} total · ${list.filter(x => x.on).length} online · page ${page}/${pages}\n` + (rows.join('\n') || '(none)');
});
def('who', 'who', 'Players', () => { const l = [...online.values()].filter(c => c.user).map(c => `${c.user.name} (LV${c.user.level}${c.room ? ', in battle' : ''})`); return `${l.length} online: ` + l.join(', '); });
def('progress', 'progress <user>   (full progress report)', 'Players', (c, a) => {
  const t = find(a[0]); if (!t) return 'No such player';
  const best = Object.entries(t.bd || {}).map(([k, v]) => `${k}:${DIFF[v] ? DIFF[v].n[0] : '?'}`).join(' ');
  return [`${t.name} ${t.admin ? '[ADMIN] ' : ''}(${CLASSES[t.cls] ? CLASSES[t.cls].n : 'no class yet'})`,
    `Level ${t.level} ★${t.stars || 0} · XP ${t.xp}/${needXp(t.level)} · SP ${t.sp}`, `Campaign stage ${t.stage + 1}/${CAMP} · kills ${t.kills} · PvP ${t.wins}W/${t.losses}L MMR ${t.mmr}`,
    `Tower ${t.tb} · Horde ${t.hb} · coins ${fmtN(t.coins)} · drapkins ${fmtN(t.drapkins)} · weapon +${t.weapon}`,
    `Pets ${baseCount(t)}/${PETS.length} (shiny ${Object.keys(t.sh).length}) · relics ${Object.keys(t.relics).length}/${RELICS.length} · cosmetics ${Object.keys(t.cos).length}/${COSMETICS.length} · achievements ${t.ach.length}/${ACH.length}`,
    `Legends beaten: ${Object.keys(t.lg).join(', ') || 'none'}`, `Best difficulty per boss: ${best || 'none'}`,
    `Playtime ${hrs(t.played)} · last seen ${online.has(key(t.name)) ? 'ONLINE NOW' : ago(t.lastSeen)} · joined ${t.created ? new Date(t.created).toDateString() : '?'}`].join('\n');
});
function fmtN(n) { n = Math.round(n); return n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : String(n); }
def('spectate', 'spectate <user>   (watch their battle live)', 'Players', (c, a) => {
  const tc = online.get(key(a[0] || ''));
  if (!tc || !tc.room) return 'That player is not in a battle right now. Try: who';
  if (c.room) leaveAll(c);
  leaveAll(c);
  const r = tc.room;
  r.specs = r.specs || new Set(); r.specs.add(c); c.spec = r;
  c.send({ t: 'room', room: Object.assign(serRoom(r, null), { spec: true, watching: tc.user.name }), u: r.units.map(u => serUnit(u, true)) });
  return `👁️ Spectating ${tc.user.name}. Press LEAVE to stop.`;
});
CM.watch = CM.spectate; CMETA.watch = ['watch <user>', 'Players'];
def('unspectate', 'unspectate', 'Players', (c) => { if (!c.spec) return 'You are not spectating.'; leaveAll(c); c.send({ t: 'left' }); return 'Stopped spectating.'; });
def('rooms', 'rooms', 'Players', () => { const l = [...rooms.values()].map(r => `${r.mode} "${r.title}" — ${r.units.filter(u => u.conn).map(u => u.name).join(', ') || 'bots only'}${r.specs && r.specs.size ? ' 👁️' + r.specs.size : ''}`); return l.length ? l.join('\n') : 'No active battles.'; });
def('top', 'top [level|kills|coins|tower|horde|mmr|playtime]', 'Players', (c, a) => {
  const k = { level: 'level', kills: 'kills', coins: 'coins', tower: 'tb', horde: 'hb', mmr: 'mmr', playtime: 'played' }[a[0] || 'level'] || 'level';
  return Object.values(DB.users).sort((x, y) => (y[k] || 0) - (x[k] || 0)).slice(0, 15).map((x, i) => `${i + 1}. ${x.name} — ${k === 'played' ? hrs(x.played) : fmtN(x[k] || 0)}`).join('\n');
});
def('count', 'count', 'Server', () => `${Object.keys(DB.users).length} accounts · ${online.size} online · ${rooms.size} battles`);
def('recent', 'recent', 'Players', () => Object.values(DB.users).sort((x, y) => (y.lastSeen || 0) - (x.lastSeen || 0)).slice(0, 20).map(x => `${x.name} — ${online.has(key(x.name)) ? 'online' : ago(x.lastSeen)}`).join('\n'));
def('uptime', 'uptime', 'Server', () => `Up ${Math.round(process.uptime() / 60)} min · RSS ${Math.round(process.memoryUsage().rss / 1048576)} MB`);
def('savedata', 'savedata', 'Server', () => { saveNow(); return 'Saved.'; });
def('findpet', 'findpet <id>   (who owns it)', 'Players', (c, a) => Object.values(DB.users).filter(x => x.pets[a[0]]).map(x => `${x.name} ×${x.pets[a[0]]}`).join(', ') || 'Nobody (or bad id)');

// ---- admin / moderation / account
def('makeadmin', 'makeadmin <user>', 'Moderation', (c, a) => { const t = find(a[0]); if (!t) return 'No such user'; editUser(t, x => { x.admin = true; x.allSkills = true; }); broadcastOnline(); return `${t.name} is now an admin.`; });
def('unadmin', 'unadmin <user>', 'Moderation', (c, a) => { const t = find(a[0]); if (!t) return 'No such user'; if (key(t.name) === OWNER) return 'Cannot demote the creator'; editUser(t, x => { x.admin = false; }); broadcastOnline(); return `${t.name} is no longer an admin.`; });
def('settitle', 'settitle <user> <text>', 'Players', (c, a) => { const t = find(a[0]); if (!t) return 'No such user'; editUser(t, x => { x.custTitle = txt(a.slice(1)).slice(0, 24); }); broadcastOnline(); return 'Title set.'; });
def('cleartitle', 'cleartitle <user>', 'Players', (c, a) => { const t = find(a[0]); if (!t) return 'No such user'; editUser(t, x => { x.custTitle = ''; }); return 'Title cleared.'; });
def('resetuser', 'resetuser <user>   (wipes progress, keeps password)', 'Moderation', (c, a) => {
  const t = find(a[0]); if (!t || t.admin) return 'No such user (or admin)';
  const keep = { name: t.name, salt: t.salt, hash: t.hash, created: t.created };
  for (const k of Object.keys(t)) delete t[k];
  Object.assign(t, keep); ensureUser(t); saveSoon(); sendMe(online.get(key(t.name))); return `Reset ${t.name}.`;
});
def('deleteuser', 'deleteuser <user>', 'Moderation', (c, a) => {
  const k = key(a[0]), t = find(k); if (!t || t.admin) return 'No such user (or admin)';
  const tc = online.get(k); if (tc) { tc.send({ t: 'kicked', reason: 'Account deleted.' }); tc.close(); }
  delete DB.users[k]; saveSoon(); return `Deleted ${k}.`;
});
def('banip', 'banip <user>   (bans + kicks)', 'Moderation', (c, a) => CM.ban(c, a));
def('heal', 'heal [user]   (full HP in battle)', 'Battle', (c, a) => { const [t] = uv(c, a); const tc = online.get(key(t.name)); if (!tc || !tc.room) return 'Not in battle'; const u = tc.room.units.find(x => x.conn === tc); if (u) { u.hp = u.max; u.dead = false; u.stam = 100; } return 'Healed.'; });
def('healall', 'healall   (everyone in battle)', 'Battle', () => { let n = 0; for (const r of rooms.values()) for (const u of r.units) if (u.kind === 'player') { u.hp = u.max; n++; } return `Healed ${n} fighter(s).`; });
def('ultfull', 'ultfull [user]', 'Battle', (c, a) => { const [t] = uv(c, a); const tc = online.get(key(t.name)); const u = tc && tc.room && tc.room.units.find(x => x.conn === tc); if (!u) return 'Not in battle'; u.ult = 100; return 'Ult charged.'; });
def('killboss', 'killboss [user]   (instantly defeat the enemy)', 'Battle', (c, a) => { const [t] = uv(c, a); const tc = online.get(key(t.name)); if (!tc || !tc.room) return 'Not in battle'; for (const u of tc.room.units) if (u.team === 2 && u.hp > 0) { u.hp = 0; afterDamage(tc.room, u, null); } return 'Enemies defeated.'; });
def('bosshp', 'bosshp <percent> [user]', 'Battle', (c, a) => { const pc = num(a[0], 50, 1, 100); const [t] = uv(c, a.slice(1)); const tc = online.get(key(t.name)); if (!tc || !tc.room) return 'Not in battle'; for (const u of tc.room.units) if (u.kind === 'boss' && u.hp > 0) u.hp = Math.max(1, Math.round(u.max * pc / 100)); return 'Boss HP set.'; });
def('stunboss', 'stunboss [seconds] [user]', 'Battle', (c, a) => { const sec = num(a[0], 5, 1, 60); const [t] = uv(c, a.slice(1)); const tc = online.get(key(t.name)); if (!tc || !tc.room) return 'Not in battle'; for (const u of tc.room.units) if (u.team === 2) { u.stun = sec; u.tele = null; } return 'Enemies stunned.'; });
def('enrage', 'enrage [user]', 'Battle', (c, a) => { const [t] = uv(c, a); const tc = online.get(key(t.name)); if (!tc || !tc.room) return 'Not in battle'; for (const u of tc.room.units) if (u.kind === 'boss') { u.ph = 3; u.rage = 60; } return 'Boss enraged!'; });
def('summon', 'summon [n] [user]   (spawn minions)', 'Battle', (c, a) => { const n = num(a[0], 3, 1, 8); const [t] = uv(c, a.slice(1)); const tc = online.get(key(t.name)); if (!tc || !tc.room) return 'Not in battle'; const r = tc.room; const b = r.units.find(u => u.kind === 'boss'); for (let i = 0; i < n; i++) r.units.push(mkMinion(b, 2)); placeAll(r); sendRoom(r); return 'Minions spawned.'; });
def('winfight', 'winfight [user]', 'Battle', (c, a) => CM.killboss(c, a));
def('losefight', 'losefight [user]', 'Battle', (c, a) => { const [t] = uv(c, a); const tc = online.get(key(t.name)); if (!tc || !tc.room) return 'Not in battle'; for (const u of tc.room.units) if (u.team === 1 && u.hp > 0) { u.hp = 0; u.dead = true; } return 'Players defeated.'; });
def('fightme', 'fightme <bossid> [diff]', 'Battle', (c, a) => { const b = BOSSES.find(x => x.id === a[0]); if (!b) return 'Boss ids: ' + BOSSES.map(x => x.id).join(', '); return CM['fight_' + b.id](c, a.slice(1)); });
def('tower', 'tower [floor]   (start the tower at a floor)', 'Battle', (c, a) => { const cn = mine(c); if (cn.room) leaveAll(cn); const r = startRoom('tower', [cn], { title: '🗼 Floor 1' }); r.floor = num(a[0], 1, 1, 500); spawnEncounter(r); return 'Tower started.'; });
def('legendfight', 'legendfight <0-4>   (penalty shootout)', 'Battle', (c, a) => { const cn = mine(c); startPen(cn, num(a[0], 0, 0, 4)); return 'Shootout!'; });

// ---- global economy
def('giveall', 'giveall <coins>   (every online player)', 'Economy & Stats', (c, a) => { const n = num(a[0], 1000); for (const cn of online.values()) if (cn.user) editUser(cn.user, x => { x.coins += n; }); return `Gave ${n} coins to ${online.size} player(s).`; });
def('drapall', 'drapall <n>', 'Economy & Stats', (c, a) => { const n = num(a[0], 10); for (const cn of online.values()) if (cn.user) editUser(cn.user, x => { x.drapkins += n; }); return `Gave ${n} drapkins to all online.`; });
def('xpall', 'xpall <n>', 'Economy & Stats', (c, a) => { const n = num(a[0], 500); for (const cn of online.values()) if (cn.user) editUser(cn.user, x => { addXp(x, n); }); return `Gave ${n} XP to all online.`; });
def('petall', 'petall <petid>', 'Pets', (c, a) => { if (!petById(a[0])) return 'Bad pet id'; for (const cn of online.values()) if (cn.user) editUser(cn.user, x => { addPet(x, a[0], 1); }); return 'Gave a pet to everyone online.'; });
def('relicall', 'relicall <relicid>', 'Relics', (c, a) => { if (!RELIC[a[0]]) return 'Bad relic id'; for (const cn of online.values()) if (cn.user) editUser(cn.user, x => { giveRelic(x, a[0]); }); return 'Relic sent to everyone online.'; });
def('cosall', 'cosall <cosmeticid>', 'Cosmetics', (c, a) => { if (!COSM[a[0]]) return 'Bad cosmetic id'; for (const cn of online.values()) if (cn.user) editUser(cn.user, x => { x.cos[a[0]] = 1; }); return 'Cosmetic sent to everyone online.'; });
def('unlockcos', 'unlockcos [user]   (every cosmetic)', 'Cosmetics', (c, a) => { const [t] = uv(c, a); editUser(t, x => { for (const z of COSMETICS) x.cos[z.id] = 1; }); return `All ${COSMETICS.length} cosmetics unlocked for ${t.name}`; });
def('unlockpets', 'unlockpets [user]', 'Pets', (c, a) => { const [t] = uv(c, a); editUser(t, x => { for (const p of PETS) if (!x.pets[p.id]) x.pets[p.id] = 1; }); return 'All pets unlocked.'; });
def('shinyall', 'shinyall [user]', 'Pets', (c, a) => { const [t] = uv(c, a); editUser(t, x => { for (const p of PETS) { if (!x.pets[p.id]) x.pets[p.id] = 1; x.sh[p.id] = true; } }); return 'Every pet is shiny.'; });
def('unlockbosses', 'unlockbosses [user]', 'Bosses', (c, a) => { const [t] = uv(c, a); editUser(t, x => { x.stage = LAST; }); return 'All bosses unlocked.'; });
def('maxrelics', 'maxrelics [user]', 'Relics', (c, a) => { const [t] = uv(c, a); editUser(t, x => { for (const r of RELICS) x.relics[r.id] = 5; }); return 'All relics maxed.'; });
def('maxskills', 'maxskills [user]', 'Skills', (c, a) => { const [t] = uv(c, a); editUser(t, x => { for (const s2 of SKILLS) x.sl[s2.id] = 5; x.allSkills = true; }); return 'All skills maxed.'; });
def('rain', 'rain <coins> <seconds>   (coin shower for everyone)', 'Economy & Stats', (c, a) => { const n = num(a[0], 100), s2 = num(a[1], 10, 1, 60); for (let i = 1; i <= s2; i++) setTimeout(() => { for (const cn of online.values()) if (cn.user) editUser(cn.user, x => { x.coins += n; }); }, i * 1000); all({ t: 'fx', k: 'rain', sec: s2 }); return 'Coin rain started.'; });
def('daily_reset', 'daily_reset [user]   (reset daily reward + wheel)', 'Economy & Stats', (c, a) => { const [t] = uv(c, a); editUser(t, x => { x.lastDaily = ''; x.lastWheel = ''; x.lastChallenge = ''; }); return 'Daily reward, wheel and challenge reset.'; });
def('questreset', 'questreset [user]', 'Economy & Stats', (c, a) => { const [t] = uv(c, a); editUser(t, x => { x.q = { d: today(), kills: 0, wins: 0, eggs: 0, parries: 0, claimed: [false, false, false, false] }; }); return 'Quests reset.'; });
def('shopsale', 'shopsale <minutes>', 'Events', (c, a) => CM.ev_halfprice(c, a));
def('events_off', 'events_off', 'Events', () => CM.endevent());

/* ============================ ADMIN ABUSE TOOLKIT (v5) ============================ */
const ABOSS = BOSSES.filter(b => b.adm);
const onlineConns = () => [...online.values()].filter(c => c.user);
function pickConn(name) {
  const k = key(name); if (!k) return null;
  if (online.has(k)) return online.get(k);
  const hits = onlineConns().filter(c => key(c.user.name).startsWith(k));
  return hits.length === 1 ? hits[0] : null;
}
const isAll = spec => ['all', 'everyone'].includes(key(spec));
const userArg = n2 => find(n2) || ((pickConn(n2) || {}).user) || null;
// "me" | "all" | "name" | "name1,name2"
function targetConns(c, spec) {
  const sp = key(spec || 'me');
  if (sp === 'me' || sp === 'self') { const m = mine(c); return m ? [m] : []; }
  if (isAll(sp)) return onlineConns();
  return [...new Set(sp.split(',').map(pickConn).filter(Boolean))];
}
// start an admin boss fight for a group of players (they are pulled out of whatever they were doing)
function launchBoss(group, b, d) {
  for (const cn of group) if (cn.room || cn.queue || cn.pen || cn.spec) leaveAll(cn);
  startRoom(group.length > 1 ? 'coop' : 'boss', group, { bossIdx: b.idx, diff: d, mods: rollMods(DIFF[d].mut) });
  for (const cn of group) toast(cn, `😈 An admin summoned ${b.e} ${b.n}!`, 'ach');
}
/* ---- v6: SUMMONED BOSS CARDS. An admin summon shows up on the FRONT PAGE (PLAY tab) of the players it is for, with a FIGHT button.
   Friends who press FIGHT within a few seconds are pulled into the same co-op raid. Cards expire (default 10 min) or can be removed with "endsummon". ---- */
const summons = new Map();
let summonSeq = 0;
const SUMMON_MIN = 10, SUMMON_LOBBY_MS = 6000;
const summonVisible = (s, c) => Boolean(c && c.user && (s.aud === 'all' || s.aud.has(key(c.user.name))));
function summonView(s, c) {
  const L = s.lobby;
  return { id: s.id, boss: s.b.id, n: s.b.n, e: s.b.e, sub: s.b.sub, d: s.d, by: s.by, left: Math.max(0, s.until - Date.now()), max: s.max, fights: s.fights, aud: s.aud === 'all' ? 0 : s.aud.size, hm: s.b.hm, dm: s.b.dm, bounty: s.b.bounty, vamp: s.b.vamp ? 1 : 0, enrage: s.b.enrage ? 1 : 0, lobby: L ? { n: L.list.length, left: Math.max(0, L.until - Date.now()), mine: L.list.includes(c) } : null };
}
const summonsFor = c => [...summons.values()].filter(s => summonVisible(s, c)).map(s => summonView(s, c));
function pushSummons() { for (const c of onlineConns()) c.send({ t: 'summons', list: summonsFor(c) }); }
function postSummon(by, b, aud, d, mins, max, quiet) {
  const s = { id: ++summonSeq, b, d, by: by.user.name, t0: Date.now(), until: Date.now() + mins * 60000, aud, max: max || 4, lobby: null, fights: 0 };
  summons.set(s.id, s);
  if (!quiet) pushSummons();
  return s;
}
function endSummon(s, quiet) {
  if (s.lobby) { clearTimeout(s.lobby.timer); s.lobby = null; }
  summons.delete(s.id);
  if (!quiet) pushSummons();
}
function runSummonLobby(s) {
  const L = s.lobby; if (!L) return;
  clearTimeout(L.timer); s.lobby = null;
  const grp = L.list.filter(cn => cn.user && !cn.closed && !cn.room && online.get(key(cn.user.name)) === cn);
  if (grp.length) {
    s.fights += 1;
    for (const cn of grp) if (cn.queue || cn.pen || cn.spec) leaveAll(cn);
    startRoom(grp.length > 1 ? 'coop' : 'boss', grp, { bossIdx: s.b.idx, diff: s.d, mods: rollMods(DIFF[s.d].mut) });
    for (const cn of grp) toast(cn, `⚔️ ${s.b.e} ${s.b.n}${grp.length > 1 ? ' — raid team of ' + grp.length : ''}. Good luck!`, 'ach');
  }
  pushSummons();
}
H.summonfight = function (c, m) {
  const s = summons.get(Number(m && m.sid));
  if (!s || s.until < Date.now()) return toast(c, 'That boss has already left.', 'bad');
  if (!summonVisible(s, c)) return toast(c, 'That boss was not summoned for you.', 'bad');
  if (c.room) return toast(c, 'Finish or leave your current battle first.', 'bad');
  let L = s.lobby;
  if (L && L.list.includes(c)) { if (m.now) runSummonLobby(s); return; }
  if (!L) { L = s.lobby = { list: [], until: Date.now() + SUMMON_LOBBY_MS, timer: null }; L.timer = setTimeout(() => runSummonLobby(s), SUMMON_LOBBY_MS); }
  if (L.list.length >= s.max) return toast(c, 'That raid is full — hop in the next one.', 'bad');
  L.list.push(c);
  const alone = s.aud !== 'all' && s.aud.size === 1;
  if (alone || (m.solo && L.list.length === 1) || L.list.length >= s.max) return runSummonLobby(s);
  toast(c, `🤝 Raid lobby open — friends can still join (${Math.round(SUMMON_LOBBY_MS / 1000)}s)…`);
  pushSummons();
};
setInterval(() => { const now = Date.now(); let ch = false; for (const s of [...summons.values()]) if (s.until <= now) { endSummon(s, true); ch = true; } if (ch) pushSummons(); }, 2000).unref();

// summon_<id> [me|all|name,name2] [diff 0-2] [minutes] [now]
function summonBoss(c, b, spec, rest) {
  let sp = spec, fl = (rest || []).map(x => String(x == null ? '' : x));
  if (['now', 'force'].includes(key(sp))) { fl.unshift(sp); sp = 'me'; }
  const now = fl.some(x => ['now', 'force'].includes(key(x)));
  const nums = fl.filter(x => /^\d+$/.test(x)).map(Number);
  const d = num(nums[0], 0, 0, 2), mins = num(nums[1], SUMMON_MIN, 1, 240);
  const conns = targetConns(c, sp);
  if (!conns.length) return 'Nobody to fight it. Use: me, all, or an online player name (name1,name2 for a team).';
  const every = isAll(sp);
  if (now) { // old behaviour: throw them straight into the fight
    const pool = every ? shuf(conns) : conns, size = every ? 3 : 4;
    let fights = 0;
    for (let i = 0; i < pool.length; i += size) { launchBoss(pool.slice(i, i + size), b, d); fights += 1; }
    if (every) all({ t: 'announce', text: `😈 ADMIN ABUSE: ${b.e} ${b.n} has been unleashed!`, from: c.user.name, sec: 6, style: 'red' });
    return `Forced ${b.e} ${b.n} (${DIFF[d].n}) onto ${conns.length} player(s) in ${fights} fight(s).`;
  }
  const s = postSummon(c, b, every ? 'all' : new Set(conns.map(cn => key(cn.user.name))), d, mins, 4);
  for (const cn of conns) toast(cn, `😈 ${b.e} ${b.n} has been summoned! Press FIGHT on the front page.`, 'ach');
  if (every) all({ t: 'announce', text: `😈 ADMIN ABUSE: ${b.e} ${b.n} has been summoned! Press FIGHT on the front page!`, from: c.user.name, sec: 7, style: 'red' });
  return `Summoned ${b.e} ${b.n} (${DIFF[d].n}). It is on the FRONT PAGE of ${every ? 'everyone online' : conns.length + ' player(s)'} for ${mins} min (card #${s.id}). Add "now" to force the fight, or type: endsummon ${s.id}`;
}
for (const b of ABOSS) def('summon_' + b.id, `summon_${b.id} [me|all|name,name2] [diff 0-2] [minutes] [now]   (${b.e} ${b.n} — shows on the front page with a FIGHT button)`, 'Admin Bosses', (c, a) => summonBoss(c, b, a[0], a.slice(1)));
def('summon_random', 'summon_random [me|all|name,..] [diff 0-2] [minutes] [now]', 'Admin Bosses', (c, a) => summonBoss(c, pick(ABOSS), a[0], a.slice(1)));
def('summon_chaos', 'summon_chaos [diff 0-2] [now]   (every online player gets their OWN random admin boss on their front page; "now" throws them straight in)', 'Admin Bosses', (c, a) => {
  const now = a.some(x => key(x) === 'now'); const d = num(a.find(x => /^\d+$/.test(String(x))), 0, 0, 2); const conns = onlineConns();
  for (const cn of conns) {
    const b = pick(ABOSS);
    if (now) launchBoss([cn], b, d);
    else { postSummon(c, b, new Set([key(cn.user.name)]), d, SUMMON_MIN, 1, true); toast(cn, `😈 ${b.e} ${b.n} wants a fight! Check the front page.`, 'ach'); }
  }
  if (!now) pushSummons();
  all({ t: 'announce', text: '😈 ADMIN ABUSE: CHAOS! Everyone gets a boss!', from: c.user.name, sec: 6, style: 'red' });
  return `Chaos: ${conns.length} different admin boss ${now ? 'fight(s) started' : 'card(s) posted'}.`;
});
def('summon_team', 'summon_team <name,name,...> <bossid> [diff 0-2] [minutes] [now]   (one co-op raid card for a team)', 'Admin Bosses', (c, a) => {
  const b = ABOSS.find(x => x.id === key(a[1]));
  if (!b) return 'Unknown admin boss. Type: abosses';
  return summonBoss(c, b, a[0], a.slice(2));
});
def('summons', 'summons   (list the bosses currently on players\' front pages)', 'Admin Bosses', () => {
  if (!summons.size) return 'No summoned bosses are waiting right now.';
  return [...summons.values()].map(s => `#${s.id} ${s.b.e} ${s.b.n} (${DIFF[s.d].n}) by ${s.by} · for ${s.aud === 'all' ? 'EVERYONE' : [...s.aud].join(', ')} · ${Math.max(0, Math.round((s.until - Date.now()) / 1000))}s left · ${s.fights} fight(s) so far`).join('\n');
});
def('endsummon', 'endsummon [id|all]   (take a summoned boss off the front page)', 'Admin Bosses', (c, a) => {
  if (!summons.size) return 'No summoned bosses are waiting.';
  const k = key(a[0] || 'all'); let n = 0;
  for (const s of [...summons.values()]) if (k === 'all' || String(s.id) === k) { endSummon(s, true); n += 1; }
  pushSummons();
  return n ? `Removed ${n} summoned boss card(s).` : 'No summoned boss with that id. Type: summons';
});
/* ============================ PLAYER TRADING (v6) ============================
   Request -> shared window -> both LOCK -> short cooldown -> both CONFIRM -> one atomic swap.
   Anything that changes an offer unlocks both sides and bumps a revision number, so a stale click can never confirm something that was swapped at the last second.
   Offers are rebuilt from what each player REALLY owns on every change and again right before the swap. */
const TRADE_MIN_LEVEL = 3, TRADE_REQ_MS = 45000, TRADE_CONFIRM_MS = 4000, TRADE_IDLE_MS = 240000;
const TRADE_ITEMS = ['tonic', 'ward', 'phoenix'];
const tradeReqs = new Map(); // id -> { id, from, to, timer }
const tradesBy = new Map();  // user key -> session
let tradeSeq = 0;
const tradableCos = z => Boolean(z && z.cur !== 'x' && z.price > 0);
const emptyOffer = () => ({ pets: [], coins: 0, drap: 0, items: {}, cos: [] });
const offerEmpty = o => !o.pets.length && !o.coins && !o.drap && !Object.keys(o.items).length && !o.cos.length;
const offerSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function cleanOffer(u, raw) {
  const o = emptyOffer(); raw = raw && typeof raw === 'object' ? raw : {};
  const seen = new Set();
  for (const p of (Array.isArray(raw.pets) ? raw.pets : []).slice(0, 24)) {
    if (!p || typeof p.id !== 'string' || seen.has(p.id)) continue;
    const pet = petById(p.id); if (!pet) continue;
    const have = u.pets[pet.id] || 0; if (have < 1) continue;
    const n = Math.max(1, Math.min(have, Math.floor(Number(p.n)) || 1));
    let sh = Boolean(p.sh && u.sh[pet.id]);
    if (u.sh[pet.id] && n >= have) sh = true; // the shiny always travels with the last copy
    seen.add(pet.id); o.pets.push({ id: pet.id, n, sh });
  }
  o.pets.sort((x, y) => (x.id < y.id ? -1 : 1));
  o.coins = Math.max(0, Math.min(Math.floor(u.coins), Math.floor(Number(raw.coins)) || 0));
  o.drap = Math.max(0, Math.min(Math.floor(u.drapkins), Math.floor(Number(raw.drap)) || 0));
  for (const k of TRADE_ITEMS) { const n = Math.floor(Number(raw.items && raw.items[k])) || 0, have = (u.inv && u.inv[k]) || 0; if (n > 0 && have > 0) o.items[k] = Math.min(n, have); }
  const cs = new Set();
  for (const id of (Array.isArray(raw.cos) ? raw.cos : []).slice(0, 16)) { const z = COSM[id]; if (z && tradableCos(z) && u.cos[z.id] && !cs.has(z.id)) { cs.add(z.id); o.cos.push(z.id); } }
  o.cos.sort();
  return o;
}
function offerText(o) {
  const out = [];
  for (const p of o.pets) { const pt = petById(p.id); out.push(`${pt.e} ${pt.n}${p.n > 1 ? ' x' + p.n : ''}${p.sh ? ' ✨' : ''}`); }
  for (const id of o.cos) out.push(`${COSM[id].e} ${COSM[id].n}`);
  for (const k of TRADE_ITEMS) if (o.items[k]) out.push(`${ITEM[k].e} ${ITEM[k].n} x${o.items[k]}`);
  if (o.coins) out.push(`${o.coins.toLocaleString('en-US')}\u00a0🪙`);
  if (o.drap) out.push(`${o.drap.toLocaleString('en-US')}\u00a0🎃`);
  return out.join(', ') || 'nothing';
}
const tradeOf = c => (c && c.user ? tradesBy.get(key(c.user.name)) || null : null);
const tradeSide = (T, c) => (T.a.c === c ? 'a' : T.b.c === c ? 'b' : null);
function tradeBlock(c, other) {
  const u = c.user; if (!u) return 'Not logged in.';
  if (DB.tradeOff) return 'Trading is switched off right now.';
  if (u.level < TRADE_MIN_LEVEL && !u.admin) return other ? `${u.name} needs to reach level ${TRADE_MIN_LEVEL} first.` : `Reach level ${TRADE_MIN_LEVEL} to trade.`;
  if ((u.tbn || 0) > Date.now()) return other ? `${u.name} can't trade right now.` : 'You are banned from trading for now.';
  if (c.room || c.spec || c.queue || c.pen) return other ? `${u.name} is busy in a battle.` : 'Finish your battle first.';
  if (other && c.tradeDnd) return `${u.name} is not accepting trade requests.`;
  return '';
}
function tradeView(T, side) {
  const me = T[side], them = T[side === 'a' ? 'b' : 'a'], U = them.c.user || {};
  return { t: 'trade', k: 'state', tid: T.id, rev: T.rev, phase: T.phase, confirmLeft: T.phase === 'confirm' ? Math.max(0, T.confirmAt - Date.now()) : 0,
    other: { name: U.name, av: U.av, lv: U.level }, mine: { offer: me.offer, locked: me.locked, ok: me.ok }, theirs: { offer: them.offer, locked: them.locked, ok: them.ok }, say: T.say.slice(-14) };
}
function tradePush(T) { T.last = Date.now(); for (const sd of ['a', 'b']) if (T[sd].c && !T[sd].c.closed) T[sd].c.send(tradeView(T, sd)); }
function tradeEnd(T, byConn, text) {
  clearInterval(T.timer);
  for (const sd of ['a', 'b']) {
    const cn = T[sd].c; if (!cn || !cn.user) continue;
    if (tradesBy.get(key(cn.user.name)) === T) tradesBy.delete(key(cn.user.name));
    if (!cn.closed) cn.send({ t: 'trade', k: 'closed', tid: T.id, why: byConn === cn ? 'You cancelled the trade.' : text });
  }
}
function tradeDrop(c, text) {
  const T = tradeOf(c); if (T) tradeEnd(T, null, text || 'The trade was cancelled.');
  for (const r of [...tradeReqs.values()]) if (r.from === c || r.to === c) {
    clearTimeout(r.timer); tradeReqs.delete(r.id);
    const other = r.from === c ? r.to : r.from;
    if (other && other.user && !other.closed) other.send({ t: 'trade', k: 'reqend', id: r.id, why: 'cancelled' });
  }
}
function startTrade(a, b) {
  const T = { id: ++tradeSeq, a: { c: a, offer: emptyOffer(), locked: false, ok: false }, b: { c: b, offer: emptyOffer(), locked: false, ok: false }, phase: 'edit', rev: 1, confirmAt: 0, say: [], last: Date.now(), timer: null };
  tradesBy.set(key(a.user.name), T); tradesBy.set(key(b.user.name), T);
  T.timer = setInterval(() => { if (Date.now() - T.last > TRADE_IDLE_MS) tradeEnd(T, null, 'The trade timed out.'); }, 5000);
  tradePush(T);
  return T;
}
function tradeReset(T) { T.a.locked = T.b.locked = T.a.ok = T.b.ok = false; T.phase = 'edit'; T.rev += 1; }
function execTrade(T) {
  const A = T.a.c, B = T.b.c, ua = A.user, ub = B.user;
  const abort = msg => { tradeReset(T); tradePush(T); for (const cn of [A, B]) toast(cn, msg, 'bad'); };
  if (!ua || !ub || A.closed || B.closed) return tradeEnd(T, null, 'A player disconnected.');
  if (DB.tradeOff) return tradeEnd(T, null, 'Trading was switched off.');
  const oa = cleanOffer(ua, T.a.offer), ob = cleanOffer(ub, T.b.offer);
  if (!offerSame(oa, T.a.offer) || !offerSame(ob, T.b.offer)) { T.a.offer = oa; T.b.offer = ob; return abort('Something in an offer changed, so nothing was swapped. Check it and lock again.'); }
  if (offerEmpty(oa) && offerEmpty(ob)) return abort('Both offers are empty.');
  for (const [to, off] of [[ub, oa], [ua, ob]]) for (const id of off.cos) if (to.cos[id]) return abort(`${to.name} already owns ${COSM[id].n}.`);
  const mv = (from, to, off) => {
    for (const p of off.pets) { addPet(from, p.id, -p.n); addPet(to, p.id, p.n); if (p.sh) { delete from.sh[p.id]; to.sh[p.id] = true; } }
    from.coins -= off.coins; to.coins += off.coins;
    from.drapkins -= off.drap; to.drapkins += off.drap;
    for (const k of TRADE_ITEMS) if (off.items[k]) { from.inv[k] = (from.inv[k] || 0) - off.items[k]; to.inv[k] = (to.inv[k] || 0) + off.items[k]; }
    for (const id of off.cos) { const z = COSM[id]; delete from.cos[id]; if (from.look && from.look[z.slot] === id) delete from.look[z.slot]; to.cos[id] = 1; }
  };
  mv(ua, ub, oa); mv(ub, ua, ob);
  ua.tc = (ua.tc || 0) + 1; ub.tc = (ub.tc || 0) + 1;
  DB.trades.push({ t: Date.now(), a: ua.name, b: ub.name, ga: offerText(oa), gb: offerText(ob) });
  if (DB.trades.length > 300) DB.trades.splice(0, DB.trades.length - 300);
  editUser(ua, () => {}); editUser(ub, () => {});
  clearInterval(T.timer);
  for (const sd of ['a', 'b']) { const cn = T[sd].c; tradesBy.delete(key(cn.user.name)); }
  A.send({ t: 'trade', k: 'done', tid: T.id, with: ub.name, gave: offerText(oa), got: offerText(ob) });
  B.send({ t: 'trade', k: 'done', tid: T.id, with: ua.name, gave: offerText(ob), got: offerText(oa) });
}
H.trade = function (c, m) {
  const u = c.user; if (!u || !m || typeof m.k !== 'string') return;
  const T = tradeOf(c), sd = T ? tradeSide(T, c) : null;
  switch (m.k) {
    case 'req': {
      const bad = tradeBlock(c, false); if (bad) return toast(c, bad, 'bad');
      if (T) return toast(c, 'Finish your current trade first.', 'bad');
      const to = pickConn(String(m.to || ''));
      if (!to || to === c || !to.user) return toast(c, 'That player is not online.', 'bad');
      const bad2 = tradeBlock(to, true); if (bad2) return toast(c, bad2, 'bad');
      if (tradeOf(to)) return toast(c, `${to.user.name} is already trading.`, 'bad');
      const cross = [...tradeReqs.values()].find(r => r.from === to && r.to === c);
      if (cross) { clearTimeout(cross.timer); tradeReqs.delete(cross.id); return void startTrade(to, c); }
      if (Date.now() - (c.tradeReqAt || 0) < 2500) return toast(c, 'Slow down a little…', 'bad');
      c.tradeReqAt = Date.now();
      const mine = [...tradeReqs.values()].filter(r => r.from === c);
      if (mine.some(r => r.to === to)) return toast(c, `You already asked ${to.user.name}.`, 'bad');
      if (mine.length >= 3) return toast(c, 'You have too many open requests.', 'bad');
      const id = ++tradeSeq; const r = { id, from: c, to, timer: null };
      r.timer = setTimeout(() => { tradeReqs.delete(id); for (const cn of [c, to]) if (cn.user && !cn.closed) cn.send({ t: 'trade', k: 'reqend', id, why: 'expired' }); }, TRADE_REQ_MS);
      tradeReqs.set(id, r);
      to.send({ t: 'trade', k: 'req', id, from: { name: u.name, av: u.av, lv: u.level }, left: TRADE_REQ_MS });
      c.send({ t: 'trade', k: 'sent', id, to: to.user.name, left: TRADE_REQ_MS });
      return;
    }
    case 'accept': case 'decline': case 'cancelreq': {
      const r = tradeReqs.get(Number(m.id));
      if (!r || (m.k === 'cancelreq' ? r.from !== c : r.to !== c)) return toast(c, 'That request has expired.', 'bad');
      clearTimeout(r.timer); tradeReqs.delete(r.id);
      if (m.k === 'cancelreq') { if (r.to.user && !r.to.closed) r.to.send({ t: 'trade', k: 'reqend', id: r.id, why: 'cancelled' }); return; }
      if (m.k === 'decline') { if (r.from.user && !r.from.closed) { toast(r.from, `${u.name} declined your trade request.`, 'bad'); r.from.send({ t: 'trade', k: 'reqend', id: r.id, why: 'declined' }); } return; }
      const bad = tradeBlock(c, false) || (r.from.user && !r.from.closed ? tradeBlock(r.from, true) : 'They left.');
      if (bad) { toast(c, bad, 'bad'); r.from.send({ t: 'trade', k: 'reqend', id: r.id, why: 'cancelled' }); return; }
      if (tradeOf(c) || tradeOf(r.from)) return toast(c, 'One of you is already in a trade.', 'bad');
      r.from.send({ t: 'trade', k: 'reqend', id: r.id, why: 'accepted' });
      return void startTrade(r.from, c);
    }
    case 'dnd': { c.tradeDnd = Boolean(m.on); return toast(c, c.tradeDnd ? '🔕 Trade requests are off.' : '🔔 Trade requests are on.'); }
    case 'hist': {
      const k0 = key(u.name);
      return c.send({ t: 'trade', k: 'hist', list: DB.trades.filter(x => key(x.a) === k0 || key(x.b) === k0).slice(-20).reverse().map(x => ({ t: x.t, with: key(x.a) === k0 ? x.b : x.a, gave: key(x.a) === k0 ? x.ga : x.gb, got: key(x.a) === k0 ? x.gb : x.ga })), count: u.tc || 0 });
    }
  }
  if (!T || !sd || T.id !== Number(m.tid)) return;
  const me = T[sd], them = T[sd === 'a' ? 'b' : 'a'];
  switch (m.k) {
    case 'set': {
      if (me.locked) return toast(c, 'Unlock your offer first.', 'bad');
      const nx = cleanOffer(u, m.offer);
      if (offerSame(nx, me.offer)) return tradePush(T);          // nothing really changed: keep everybody's locks
      me.offer = nx; tradeReset(T); tradePush(T); return;
    }
    case 'lock': {
      if (Number(m.rev) !== T.rev) { tradePush(T); return toast(c, 'The trade just changed — take another look.', 'bad'); }
      const fresh = cleanOffer(u, me.offer);
      if (!offerSame(fresh, me.offer)) { me.offer = fresh; tradeReset(T); tradePush(T); return toast(c, 'Your offer changed because you no longer own something in it.', 'bad'); }
      if (offerEmpty(me.offer) && offerEmpty(them.offer)) return toast(c, 'Add something to the trade first.', 'bad');
      me.locked = true;
      if (me.locked && them.locked) { T.phase = 'confirm'; T.rev += 1; T.confirmAt = Date.now() + TRADE_CONFIRM_MS; me.ok = them.ok = false; }
      tradePush(T); return;
    }
    case 'unlock': { tradeReset(T); tradePush(T); return; }
    case 'ok': {
      if (T.phase !== 'confirm' || Number(m.rev) !== T.rev) { tradePush(T); return toast(c, 'The trade just changed — take another look.', 'bad'); }
      if (Date.now() < T.confirmAt) return toast(c, 'Read both offers first — confirm unlocks in a moment.', 'bad');
      me.ok = true;
      if (me.ok && them.ok) return execTrade(T);
      tradePush(T); return;
    }
    case 'cancel': return tradeEnd(T, c, `${u.name} cancelled the trade.`);
    case 'say': {
      const text = String(m.text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 100);
      if (!text || DB.mutes.includes(key(u.name))) return;
      if (Date.now() - (c.tradeSayAt || 0) < 700) return; c.tradeSayAt = Date.now();
      T.say.push({ n: u.name, text }); if (T.say.length > 30) T.say.shift();
      return tradePush(T);
    }
  }
};
def('trades', 'trades   (live trades + the most recent finished ones)', 'Trading', () => {
  const act = [...new Set(tradesBy.values())].map(T => `#${T.id} ${T.a.c.user.name} <-> ${T.b.c.user.name} [${T.phase}${T.a.locked ? ' A🔒' : ''}${T.b.locked ? ' B🔒' : ''}] A: ${offerText(T.a.offer)} | B: ${offerText(T.b.offer)}`);
  const rec = DB.trades.slice(-8).reverse().map(x => `${new Date(x.t).toISOString().slice(11, 19)} ${x.a} gave [${x.ga}] ⇄ ${x.b} gave [${x.gb}]`);
  return `Trading is ${DB.tradeOff ? 'OFF' : 'ON'} · ${act.length} live · ${DB.trades.length} finished (kept)\n` + (act.length ? 'LIVE:\n  ' + act.join('\n  ') + '\n' : '') + (rec.length ? 'RECENT:\n  ' + rec.join('\n  ') : 'No finished trades yet.');
});
def('tradelog', 'tradelog [user] [n]   (finished trades, optionally for one player)', 'Trading', (c, a) => {
  const k0 = a[0] && !/^\d+$/.test(a[0]) ? key(a[0]) : '', n = num(/^\d+$/.test(a[0] || '') ? a[0] : a[1], 15, 1, 100);
  const list = DB.trades.filter(x => !k0 || key(x.a) === k0 || key(x.b) === k0).slice(-n).reverse();
  return list.length ? list.map(x => `${new Date(x.t).toISOString().replace('T', ' ').slice(0, 19)}  ${x.a} gave [${x.ga}]  ⇄  ${x.b} gave [${x.gb}]`).join('\n') : 'No trades found.';
});
def('canceltrade', 'canceltrade <user|all>   (stop live trades)', 'Trading', (c, a) => {
  const k0 = key(a[0] || 'all'); let n = 0;
  for (const T of [...new Set(tradesBy.values())]) if (k0 === 'all' || key(T.a.c.user.name) === k0 || key(T.b.c.user.name) === k0) { tradeEnd(T, null, 'An admin cancelled the trade.'); n += 1; }
  return n ? `Cancelled ${n} trade(s).` : 'No live trade matched.';
});
def('tradeban', 'tradeban <user> [minutes 1-100000]   (stop a player from trading)', 'Trading', (c, a) => {
  const t = userArg(a[0]); if (!t) return 'Unknown player.';
  const mins = num(a[1], 1440, 1, 100000); t.tbn = Date.now() + mins * 60000; saveSoon();
  const cn = online.get(key(t.name)); if (cn) tradeDrop(cn, 'An admin cancelled the trade.');
  return `${t.name} can't trade for ${mins} minute(s).`;
});
def('tradeunban', 'tradeunban <user>', 'Trading', (c, a) => { const t = userArg(a[0]); if (!t) return 'Unknown player.'; t.tbn = 0; saveSoon(); return `${t.name} can trade again.`; });
def('tradeoff', 'tradeoff   (switch trading off for everyone and cancel live trades)', 'Trading', () => { DB.tradeOff = true; saveSoon(); let n = 0; for (const T of [...new Set(tradesBy.values())]) { tradeEnd(T, null, 'Trading was switched off by an admin.'); n += 1; } return `Trading is OFF (${n} live trade(s) cancelled).`; });
def('tradeon', 'tradeon   (switch trading back on)', 'Trading', () => { DB.tradeOff = false; saveSoon(); return 'Trading is ON.'; });

/* ============================ v7: THE MACHINES ============================
   Neon Machine     4 of the same pet          -> 1 Neon pet   (3x power, stronger traits)
   Mega Neon        4 Neon of the same pet     -> 1 Mega Neon  (10x power, strongest traits)
   Fusing Machine   2 different pets + coins   -> 1 hybrid with BOTH pets' traits   (and the old 3-of-a-kind tier-up fuse)
   Crafting Machine recycle spare pets into dust, spend dust on potions, eggs, or any pet up to Divine
   The server decides everything; the client only asks. Every step is checked against what the player really owns,
   a shiny pet's glow moves to the new pet when its last copy goes into a machine, and the machines never take your LAST copy
   of a pet when recycling. */
const DUST = [1, 4, 16, 64, 256, 1024, 4096, 16384]; // dust for recycling one spare copy of a normal pet, by tier
const CRAFT_PET = { Common: 5, Rare: 20, Epic: 80, Legendary: 320, Mythic: 1280, Divine: 5120 }; // dust to craft one pet (Secret and OG can only be found)
const dustOf = p => { const d = DUST[TIERS.indexOf(p.tier)] || 1; return p.v ? d * VARS[p.v].dm : p.hy ? d * 2 : d; };
const hybCost = (a, b) => 200 * Math.pow(1 + TIERS.indexOf(a.tier) + TIERS.indexOf(b.tier), 2);
const giveInv = (k, n) => x => { x.inv[k] = (x.inv[k] || 0) + n; };
const RECIPES = [
  { id: 'tonic', n: 'Giant Tonic x3', e: '🧪', dust: 24, give: giveInv('tonic', 3) },
  { id: 'ward', n: 'Guardian Ward x3', e: '🔰', dust: 24, give: giveInv('ward', 3) },
  { id: 'phoenix', n: 'Phoenix Token', e: '🪙', dust: 60, give: giveInv('phoenix', 1) },
  { id: 'xp30', n: 'XP Elixir (30 min)', e: '⭐', dust: 90, give: x => { x.boostXp = Math.max(Date.now(), x.boostXp || 0) + 1800000; } },
  { id: 'coin30', n: 'Gold Rush Potion (30 min)', e: '💰', dust: 90, give: x => { x.boostCoin = Math.max(Date.now(), x.boostCoin || 0) + 1800000; } },
  { id: 'egg_fantasy', n: 'Fantasy Egg', e: '🦄', dust: 150, egg: 'fantasy' },
  { id: 'egg_cosmic', n: 'Cosmic Egg', e: '🌌', dust: 700, egg: 'cosmic' },
  { id: 'egg_og', n: 'OG Egg', e: '👑', dust: 9000, egg: 'og' }
];
const MACH_PUB = { DUST, CPET: CRAFT_PET, VARS, HYB, HYBC: 200, RECIPES: RECIPES.map(r => ({ id: r.id, n: r.n, e: r.e, dust: r.dust, egg: r.egg || '' })) };

H.mach = function (c, m) {
  const u = c.user, k = String(m.k || '');
  const bad = msg => { c.send({ t: 'mach', k: 'fail', msg }); toast(c, msg); };
  const baseOf = id => PET_MAP[String(id || '')] || null; // only normal pets go into the machines
  const owned = id => u.pets[id] || 0;
  const fmtN = n => Math.round(n).toLocaleString('en-US');

  if (k === 'neon' || k === 'mega') {
    const bp = baseOf(m.id);
    if (!bp) return bad('That pet cannot go in this machine.');
    const from = k === 'neon' ? bp.id : 'neon_' + bp.id, to = (k === 'neon' ? 'neon_' : 'mega_') + bp.id;
    if (owned(from) < 4) return bad(`You need 4 x ${petById(from).n} (you have ${owned(from)}).`);
    let sh = false;
    editUser(u, x => {
      const was = x.equip.includes(from), wasSh = Boolean(x.sh[from]);
      addPet(x, from, -4); addPet(x, to, 1);
      if (wasSh && !x.pets[from]) { x.sh[to] = true; sh = true; }
      if (was && !x.pets[from] && x.equip.length < 3 && !x.equip.includes(to)) x.equip.push(to);
      x.mk[k] += 1;
    });
    return c.send({ t: 'mach', k, id: to, from, shiny: sh });
  }

  if (k === 'hyb') {
    let a = baseOf(m.a), b = baseOf(m.b);
    if (!a || !b || a.id === b.id) return bad('Pick two different pets.');
    if (a.id > b.id) { const t = a; a = b; b = t; }
    if (!owned(a.id) || !owned(b.id)) return bad('You need to own both pets.');
    const cost = hybCost(a, b);
    if (u.coins < cost) return bad(`The Fusing Machine needs ${fmtN(cost)} coins.`);
    const to = 'fz_' + a.id + '_' + b.id;
    let sh = false;
    editUser(u, x => {
      const wa = x.equip.includes(a.id), wb = x.equip.includes(b.id), sa = Boolean(x.sh[a.id]), sb = Boolean(x.sh[b.id]);
      x.coins -= cost;
      addPet(x, a.id, -1); addPet(x, b.id, -1); addPet(x, to, 1);
      if ((sa && !x.pets[a.id]) || (sb && !x.pets[b.id])) { x.sh[to] = true; sh = true; }
      if (((wa && !x.pets[a.id]) || (wb && !x.pets[b.id])) && x.equip.length < 3 && !x.equip.includes(to)) x.equip.push(to);
      x.mk.hyb += 1;
    });
    return c.send({ t: 'mach', k, id: to, a: a.id, b: b.id, shiny: sh, cost });
  }

  if (k === 'rec') {
    const seen = new Set(), got = [];
    let dust = 0, total = 0;
    for (const it of (Array.isArray(m.list) ? m.list : []).slice(0, 400)) {
      if (!it || typeof it.id !== 'string' || seen.has(it.id)) continue;
      const p = petById(it.id); if (!p) continue;
      const spare = owned(p.id) - 1; if (spare < 1) continue; // the last copy always stays
      const n = Math.max(1, Math.min(spare, Math.floor(Number(it.n)) || 1));
      seen.add(p.id); got.push({ id: p.id, n }); dust += dustOf(p) * n; total += n;
    }
    if (!got.length) return bad('Nothing to recycle. The machine always keeps your last copy of every pet.');
    editUser(u, x => { for (const g of got) addPet(x, g.id, -g.n); x.dust += dust; x.mk.rec += total; });
    return c.send({ t: 'mach', k, dust, total, list: got.slice(0, 12) });
  }

  if (k === 'craft') {
    const r = RECIPES.find(q => q.id === String(m.id || ''));
    if (!r) return bad('Unknown recipe.');
    if (u.dust < r.dust) return bad(`You need ${r.dust} dust (you have ${u.dust}).`);
    let hatch = null;
    editUser(u, x => {
      x.dust -= r.dust; x.mk.craft += 1;
      if (r.give) r.give(x);
      if (r.egg) { const e = rollEgg(r.egg); addPet(x, e.p.id, 1); if (e.shiny) x.sh[e.p.id] = true; x.q.eggs += 1; x.st.eggs += 1; hatch = { id: e.p.id, tier: e.tier, shiny: e.shiny, crafted: r.id }; }
    });
    c.send({ t: 'mach', k, id: r.id, dust: r.dust });
    if (hatch) c.send({ t: 'hatch', list: [hatch], kind: r.egg });
    return;
  }

  if (k === 'cpet') {
    const p = baseOf(m.id);
    if (!p || !CRAFT_PET[p.tier]) return bad('That pet cannot be crafted.');
    const cost = CRAFT_PET[p.tier];
    if (u.dust < cost) return bad(`You need ${cost} dust (you have ${u.dust}).`);
    editUser(u, x => { x.dust -= cost; addPet(x, p.id, 1); x.mk.craft += 1; x.mk.cpet += 1; });
    c.send({ t: 'mach', k, id: p.id, dust: cost });
    c.send({ t: 'hatch', list: [{ id: p.id, tier: p.tier, shiny: false, crafted: 'pet' }] });
    return;
  }
  bad('Unknown machine.');
};

// ---- machine admin commands
const baseArg = s2 => { const p = petArg(s2); return p && !p.v && !p.hy ? p : null; };
def('dust', 'dust [user] <n>   (add crafting dust, negative takes it)', 'Machines', (c, a) => { const [t, r] = uv(c, a); const n = num(r[0], 100, -1e9, 1e9); editUser(t, x => { x.dust = Math.max(0, x.dust + n); }); return `${t.name}: ${t.dust} dust`; });
def('setdust', 'setdust [user] <n>', 'Machines', (c, a) => { const [t, r] = uv(c, a); editUser(t, x => { x.dust = clampN(num(r[0], 0, 0, 1e12), 0, 1e12); }); return `${t.name}: ${t.dust} dust`; });
def('dustall', 'dustall <n>   (dust for everyone online)', 'Machines', (c, a) => { const n = num(a[0], 100, 1, 1e8); return `Gave ${n} dust to ${eachOnline(u => editUser(u, x => { x.dust += n; }))} player(s).`; });
def('neon', 'neon <user> <pet> [n]   (give Neon pets; pet = a normal pet id)', 'Machines', (c, a) => {
  const t = userArg(a[0]), p = baseArg(a[1]); if (!t) return 'Unknown player'; if (!p) return 'Give a normal pet id (petlist)';
  const n = num(a[2], 1, 1, 99); editUser(t, x => addPet(x, 'neon_' + p.id, n)); return `Gave ${n}x Neon ${p.n} to ${t.name}`;
});
def('mega', 'mega <user> <pet> [n]   (give Mega Neon pets)', 'Machines', (c, a) => {
  const t = userArg(a[0]), p = baseArg(a[1]); if (!t) return 'Unknown player'; if (!p) return 'Give a normal pet id (petlist)';
  const n = num(a[2], 1, 1, 99); editUser(t, x => addPet(x, 'mega_' + p.id, n)); return `Gave ${n}x Mega Neon ${p.n} to ${t.name}`;
});
def('hybrid', 'hybrid <user> <petA> <petB>   (give the hybrid the Fusing Machine would make)', 'Machines', (c, a) => {
  const t = userArg(a[0]); let p1 = baseArg(a[1]), p2 = baseArg(a[2]); if (!t) return 'Unknown player'; if (!p1 || !p2 || p1.id === p2.id) return 'Give two different normal pet ids';
  if (p1.id > p2.id) { const z = p1; p1 = p2; p2 = z; }
  const id = 'fz_' + p1.id + '_' + p2.id; editUser(t, x => addPet(x, id, 1)); return `Gave ${petById(id).n} (${id}) to ${t.name}`;
});
def('takepet', 'takepet <user> <pet> [n]   (remove pets, Neon / Mega / hybrid ids too; no n = every copy)', 'Pets', (c, a) => {
  const t = userArg(a[0]), p = petArg(a[1]); if (!t) return 'Unknown player'; if (!p) return 'Unknown pet. Type: petlist';
  const have = t.pets[p.id] || 0; if (!have) return `${t.name} does not own ${p.n}`;
  const n = a[2] ? num(a[2], 1, 1, 9999) : have; editUser(t, x => addPet(x, p.id, -Math.min(n, have))); return `Took ${Math.min(n, have)}x ${p.n} from ${t.name}`;
});
// ---- deleting pets from a player's inventory (admins only): console commands + the 🐾 button in the ADMIN player list
const petTier = id => { const p = petById(id); return p ? p.tier : null; };
function removePets(t, how) { // how: {id, n} | {mode: 'all' | 'dupes' | 'tier', tier}; returns how many pets were removed
  let gone = 0;
  editUser(t, x => {
    if (how.id) { const have = x.pets[how.id] || 0, n = how.n === 'all' ? have : Math.min(have, Math.max(1, Math.floor(Number(how.n) || 1))); if (n > 0) { addPet(x, how.id, -n); gone += n; } return; }
    for (const id of Object.keys(x.pets)) {
      const have = x.pets[id];
      if (how.mode === 'all') { gone += have; delete x.pets[id]; delete x.sh[id]; }
      else if (how.mode === 'dupes') { if (have > 1) { gone += have - 1; x.pets[id] = 1; } }
      else if (how.mode === 'tier' && petTier(id) === how.tier) { gone += have; delete x.pets[id]; delete x.sh[id]; }
    }
    if (how.mode === 'all' || how.mode === 'tier') x.equip = x.equip.filter(id => x.pets[id]);
  });
  return gone;
}
def('delpet', 'delpet <user> <pet> [n]   (same as takepet: delete pets from a player; no n = every copy)', 'Pets', (c, a) => CM.takepet(c, a));
def('clearpets', 'clearpets <user>   (delete EVERY pet the player owns)', 'Pets', (c, a) => { const t = userArg(a[0]); if (!t) return 'Unknown player'; const n = removePets(t, { mode: 'all' }); console.log(`[admin] ${c.user.name} cleared all pets of ${t.name} (${n})`); return `Deleted ${n} pet(s) from ${t.name}. Their pet collection is now empty.`; });
def('takedupes', 'takedupes <user>   (keep one copy of each pet and delete the extras)', 'Pets', (c, a) => { const t = userArg(a[0]); if (!t) return 'Unknown player'; const n = removePets(t, { mode: 'dupes' }); return `Deleted ${n} extra copies from ${t.name}.`; });
def('takepets', 'takepets <user> <rarity>   (delete every pet of one rarity: Common, Rare, Epic, Legendary, Mythic, Divine, Secret, OG)', 'Pets', (c, a) => {
  const t = userArg(a[0]), tier = TIERS.find(x => key(x) === key(a[1])); if (!t) return 'Unknown player'; if (!tier) return 'Give a rarity: ' + TIERS.join(', ');
  const n = removePets(t, { mode: 'tier', tier }); return `Deleted ${n} ${tier} pet(s) from ${t.name}.`;
});
def('takepetall', 'takepetall <pet> [n]   (take a pet away from EVERY player; no n = every copy)', 'Pets', (c, a) => {
  const p = petArg(a[0]); if (!p) return 'Unknown pet. Type: petlist';
  let total = 0, who = 0; for (const u of Object.values(DB.users)) { if (!u.pets[p.id]) continue; const g = removePets(u, { id: p.id, n: a[1] ? num(a[1], 1, 1, 9999) : 'all' }); if (g) { total += g; who += 1; } }
  console.log(`[admin] ${c.user.name} took ${p.id} from everyone (${total})`); return `Took ${total}x ${p.n} from ${who} player(s).`;
});
const apetsPayload = t => ({ t: 'apets', name: t.name, pets: t.pets, sh: t.sh, equip: t.equip });
H.apets = (c, m) => { // an admin opens a player's pet list
  if (!c.user || !c.user.admin) return;
  const t = find(String((m && m.name) || '')); if (!t) return toast(c, 'Unknown player', 'bad');
  c.send(apetsPayload(t));
};
H.adelpet = (c, m) => { // an admin deletes pets from that list
  if (!c.user || !c.user.admin || !m) return;
  const t = find(String(m.name || '')); if (!t) return toast(c, 'Unknown player', 'bad');
  let how;
  if (m.id) { const id = String(m.id).slice(0, 80); if (!petById(id) && !t.pets[id]) return toast(c, 'Unknown pet', 'bad'); how = { id, n: m.n === 'all' ? 'all' : m.n }; }
  else if (m.mode === 'all' || m.mode === 'dupes') how = { mode: m.mode };
  else if (m.mode === 'tier' && TIERS.includes(m.tier)) how = { mode: 'tier', tier: m.tier };
  else return;
  const n = removePets(t, how);
  console.log(`[admin] ${c.user.name} deleted ${n} pet(s) from ${t.name} (${JSON.stringify(how)})`);
  toast(c, n ? `🗑️ Deleted ${n} pet${n === 1 ? '' : 's'} from ${t.name}` : 'Nothing to delete', n ? 'ach' : 'bad');
  c.send(apetsPayload(t));
};
def('setpass', 'setpass <user> <new password>   (reset a forgotten password; the player is signed out on every device)', 'Players', (c, a) => {
  const t = userArg(a[0]), pw = a.slice(1).join(' ');
  if (!t) return 'Unknown player'; if (pw.length < 4 || pw.length > 64) return 'The new password needs 4-64 characters';
  t.salt = crypto.randomBytes(16).toString('hex'); t.hash = hashPw(pw, t.salt); revokeTokens(key(t.name)); saveNow();
  const oc = online.get(key(t.name)); if (oc) oc.send({ t: 'kicked', reason: 'Your password was changed by an admin. Please sign in again.' });
  return `Password for ${t.name} changed. They are signed out everywhere and use the new one next time.`;
});
def('petinfo', 'petinfo <pet>   (tier, power, traits and the ids of its Neon / Mega versions)', 'Machines', (c, a) => {
  const p = petArg(a[0]); if (!p) return 'Unknown pet. Type: petlist';
  const tn = id => ({ crit: 'critical chance', regen: 'regeneration', ls: 'life steal', guard: 'damage guard', coin: 'coin bonus', xp: 'XP bonus', haste: 'haste', ult: 'ultimate charge' }[id] || id);
  return `${p.e} ${p.n}  [${p.id}]  ${p.tier}${p.fan ? ' · fantasy' : ''}\n  power ${p.p.toLocaleString('en-US')} · trait ${tn(p.tr)}${p.tr2 ? ' + ' + tn(p.tr2) : ''} (${(p.tv * 100).toFixed(1)}%)\n  ` +
    (p.v || p.hy ? (p.v ? `made from ${p.base} in the ${p.v === 'neon' ? 'Neon' : 'Mega Neon'} Machine` : `hybrid of ${p.hy.join(' + ')}`) : `neon_${p.id} · mega_${p.id} · dust ${dustOf(p)}${CRAFT_PET[p.tier] ? ' · craft ' + CRAFT_PET[p.tier] + ' dust' : ' · cannot be crafted'}`);
});
def('unlockfantasy', 'unlockfantasy [user]   (all fantasy pets below OG)', 'Machines', (c, a) => { const [t] = uv(c, a); let n = 0; editUser(t, x => { for (const p of PETS) if (p.fan && p.tier !== 'OG' && !x.pets[p.id]) { x.pets[p.id] = 1; n += 1; } }); return `${t.name} got ${n} new fantasy pets.`; });
def('unlockog', 'unlockog [user]   (all OG pets)', 'Machines', (c, a) => { const [t] = uv(c, a); let n = 0; editUser(t, x => { for (const p of OG_PETS) if (!x.pets[p.id]) { x.pets[p.id] = 1; n += 1; } }); return `${t.name} got ${n} new OG pets.`; });
def('machines', 'machines [user]   (dust and how much they used each machine)', 'Machines', (c, a) => { const [t] = uv(c, a); return `${t.name}: ${t.dust} dust · neon ${t.mk.neon} · mega ${t.mk.mega} · hybrids ${t.mk.hyb} · recycled ${t.mk.rec} · crafted ${t.mk.craft}`; });
for (const k2 of Object.keys(EGGS)) {
  def('egg_' + k2, `egg_${k2} <user> [n]   (free ${EGGS[k2].n} hatches, they see the animation)`, 'Machines', (c, a) => { const t = userArg(a[0]); if (!t) return 'Unknown player'; const out = hatchFor(t, num(a[1], 1, 1, 10), k2); return `${t.name} hatched ${out.map(o => (petById(o.id) || {}).e + (o.shiny ? '✨' : '')).join(' ')}`; });
}

def('abosses', 'abosses   (list every admin-only boss)', 'Admin Bosses', () => `${ABOSS.length} admin-only bosses (summon_<id> [me|all|name]):\n` + ABOSS.map(b => `  ${b.e} ${b.id.padEnd(12)} ${b.n} — ${b.sub}`).join('\n'));
def('abinfo', 'abinfo <bossid>   (stats + attack kit of an admin boss)', 'Admin Bosses', (c, a) => {
  const b = ABOSS.find(x => x.id === key(a[0])); if (!b) return 'Unknown admin boss. Type: abosses';
  return `${b.e} ${b.n} — ${b.sub}\n  HP x${b.hm} · damage x${b.dm} · attack delay x${b.rm} · telegraph x${b.tm} · reward x${b.bounty}${b.vamp ? ' · VAMPIRIC' : ''}${b.enrage ? ' · STARTS ENRAGED' : ''}${b.big ? ' · HUGE' : ''}\n  10 attacks: ${b.atk.map(k => (ATK[k] || {}).l || k).join(', ')}`;
});
def('abosses_off', 'abosses_off   (end every fight that has an admin boss; players win)', 'Admin Bosses', () => {
  let n = 0;
  for (const r of rooms.values()) for (const u of r.units) if (u.kind === 'boss' && u.adm && u.hp > 0) { u.hp = 0; afterDamage(r, u, null); n += 1; }
  return `Defeated ${n} admin boss(es).`;
});

// ---- give people pets
const petArg = s2 => { const k = key(s2); if (!k) return null; return petById(k) || PETS.find(p => p.id === k) || PETS.find(p => key(p.n) === k) || PETS.find(p => key(p.n).startsWith(k)) || PETS.find(p => p.id.startsWith(k)) || null; };
const tierArg = s2 => TIERS.find(t2 => key(t2) === key(s2)) || null;
const rndPet = tiers => pick(tiers ? PETS.filter(p => tiers.includes(p.tier)) : PETS);
function petGive(t, p, n) { editUser(t, x => addPet(x, p.id, n)); }
def('givepet', 'givepet <user|all> <pet> [n]   (pet = id or name, e.g. dragon)', 'Pets', (c, a) => {
  if (isAll(a[0])) { const p0 = petArg(a[1]); if (!p0) return 'Unknown pet. Type: petlist'; const n0 = num(a[2], 1, 1, 99); const cnt = eachOnline(u => petGive(u, p0, n0)); return `Gave ${n0}x ${p0.e} ${p0.n} to ${cnt} online player(s)`; }
  const t = userArg(a[0]), p = petArg(a[1]);
  if (!t) return 'Usage: givepet <user> <pet> [n] — unknown player';
  if (!p) return 'Unknown pet. Type: petlist';
  const n = num(a[2], 1, 1, 99); petGive(t, p, n);
  return `Gave ${n}x ${p.e} ${p.n} (${p.tier}) to ${t.name}`;
});
def('givepets', 'givepets <user> <pet,pet,...>   (several different pets at once)', 'Pets', (c, a) => {
  const t = userArg(a[0]); if (!t) return 'Unknown player';
  const list = String(a[1] || '').split(',').map(petArg).filter(Boolean);
  if (!list.length) return 'No valid pets. Type: petlist';
  for (const p of list) petGive(t, p, 1);
  return `Gave ${list.map(p => p.e).join(' ')} to ${t.name}`;
});
def('givepet_random', 'givepet_random <user> [n]   (n random pets of any tier)', 'Pets', (c, a) => {
  const t = userArg(a[0]); if (!t) return 'Unknown player';
  const n = num(a[1], 1, 1, 50), got = [];
  for (let i = 0; i < n; i++) { const p = rndPet(); petGive(t, p, 1); got.push(p.e); }
  return `${t.name} got ${got.join(' ')}`;
});
def('givepet_tier', 'givepet_tier <user> <tier> [n]   (n random pets of a tier: Common..Secret)', 'Pets', (c, a) => {
  const t = userArg(a[0]), tr = tierArg(a[1]); if (!t) return 'Unknown player'; if (!tr) return 'Tiers: ' + TIERS.join(', ');
  const n = num(a[2], 1, 1, 50), got = [];
  for (let i = 0; i < n; i++) { const p = rndPet([tr]); petGive(t, p, 1); got.push(p.e); }
  return `${t.name} got ${got.join(' ')} (${tr})`;
});
def('givepet_alltier', 'givepet_alltier <user> <tier>   (one of EVERY pet of that tier)', 'Pets', (c, a) => {
  const t = userArg(a[0]), tr = tierArg(a[1]); if (!t) return 'Unknown player'; if (!tr) return 'Tiers: ' + TIERS.join(', ');
  const list = PETS.filter(p => p.tier === tr); for (const p of list) petGive(t, p, 1);
  return `${t.name} got all ${list.length} ${tr} pets: ${list.map(p => p.e).join(' ')}`;
});
def('givepet_shiny', 'givepet_shiny <user|all> <pet> [n]   (shiny copies)', 'Pets', (c, a) => {
  if (isAll(a[0])) { const p0 = petArg(a[1]); if (!p0) return 'Unknown pet. Type: petlist'; const cnt = eachOnline(u => editUser(u, x => { addPet(x, p0.id, num(a[2], 1, 1, 99)); x.sh[p0.id] = true; })); return `✨ Shiny ${p0.e} ${p0.n} for ${cnt} online player(s)`; }
  const t = userArg(a[0]), p = petArg(a[1]); if (!t) return 'Unknown player'; if (!p) return 'Unknown pet. Type: petlist';
  editUser(t, x => { addPet(x, p.id, num(a[2], 1, 1, 99)); x.sh[p.id] = true; });
  return `✨ Shiny ${p.e} ${p.n} for ${t.name}`;
});
def('givepet_max', 'givepet_max <user|all> <pet>   (10 copies = max mastery)', 'Pets', (c, a) => {
  if (isAll(a[0])) { const p0 = petArg(a[1]); if (!p0) return 'Unknown pet. Type: petlist'; const cnt = eachOnline(u => editUser(u, x => { x.pets[p0.id] = Math.max(x.pets[p0.id] || 0, 10); })); return `${p0.e} ${p0.n} x10 for ${cnt} online player(s)`; }
  const t = userArg(a[0]), p = petArg(a[1]); if (!t) return 'Unknown player'; if (!p) return 'Unknown pet. Type: petlist';
  editUser(t, x => { x.pets[p.id] = Math.max(x.pets[p.id] || 0, 10); });
  return `${t.name} now has ${p.e} ${p.n} x10`;
});
def('maxpets', 'maxpets [user]   (every pet x10 and shiny)', 'Pets', (c, a) => {
  const [t] = uv(c, a);
  editUser(t, x => { for (const p of PETS) { x.pets[p.id] = Math.max(x.pets[p.id] || 0, 10); x.sh[p.id] = true; } });
  return `${t.name} owns every pet x10, all shiny.`;
});
def('equippet', 'equippet <user> <pet>   (put a pet in their party, max 3)', 'Pets', (c, a) => {
  const t = userArg(a[0]), p = petArg(a[1]); if (!t) return 'Unknown player'; if (!p) return 'Unknown pet. Type: petlist';
  editUser(t, x => { if (!x.pets[p.id]) addPet(x, p.id, 1); x.equip = x.equip.filter(q => q !== p.id); x.equip.unshift(p.id); x.equip = x.equip.slice(0, 3); });
  return `${p.e} ${p.n} is now in ${t.name}'s party`;
});
def('petlist', 'petlist [tier]   (every pet id)', 'Pets', (c, a) => {
  const tr = tierArg(a[0]);
  return (tr ? [tr] : TIERS).map(t2 => `${t2}: ` + PETS.filter(p => p.tier === t2).map(p => `${p.e}${p.id}`).join(' ')).join('\n');
});
def('pets_of', 'pets_of <user>   (what pets does a player own?)', 'Pets', (c, a) => {
  const t = userArg(a[0]); if (!t) return 'Unknown player';
  const own = PETS.filter(p => t.pets[p.id]);
  return `${t.name} owns ${own.length}/${PETS.length} pets` + (own.length ? ': ' + own.map(p => `${p.e}${t.pets[p.id] > 1 ? 'x' + t.pets[p.id] : ''}${t.sh[p.id] ? '✨' : ''}`).join(' ') : '');
});
for (const tr of TIERS) {
  def('pettier_' + tr.toLowerCase(), `pettier_${tr.toLowerCase()} [user] [n]   (n random ${tr} pets)`, 'Pets', (c, a) => {
    const [t, r2] = uv(c, a); const n = num(r2[0], 1, 1, 50), got = [];
    for (let i = 0; i < n; i++) { const p = rndPet([tr]); petGive(t, p, 1); got.push(p.e); }
    return `${t.name} got ${got.join(' ')}`;
  });
  def('petsall_' + tr.toLowerCase(), `petsall_${tr.toLowerCase()} [n]   (every online player gets n random ${tr} pets)`, 'Pets', (c, a) => {
    const n = num(a[0], 1, 1, 20); let cnt = 0;
    for (const cn of onlineConns()) { for (let i = 0; i < n; i++) petGive(cn.user, rndPet([tr]), 1); toast(cn, `🐾 ${n} ${tr} pet(s) from the admins!`, 'good'); cnt += 1; }
    return `Gave ${n} ${tr} pet(s) to ${cnt} player(s).`;
  });
}
def('petsall_random', 'petsall_random [n]   (every online player gets n random pets)', 'Pets', (c, a) => {
  const n = num(a[0], 1, 1, 20); let cnt = 0;
  for (const cn of onlineConns()) { for (let i = 0; i < n; i++) petGive(cn.user, rndPet(), 1); toast(cn, `🐾 ${n} surprise pet(s) from the admins!`, 'good'); cnt += 1; }
  return `Gave ${n} random pet(s) to ${cnt} player(s).`;
});
def('unlockpets_all', 'unlockpets_all   (every online player gets every pet)', 'Pets', () => { let n = 0; for (const cn of onlineConns()) { editUser(cn.user, x => { for (const p of PETS) if (!x.pets[p.id]) x.pets[p.id] = 1; }); n += 1; } return `Every pet unlocked for ${n} player(s).`; });
def('shinyall_online', 'shinyall_online   (every pet of every online player turns shiny)', 'Pets', () => { let n = 0; for (const cn of onlineConns()) { editUser(cn.user, x => { for (const id of Object.keys(x.pets)) x.sh[id] = true; }); n += 1; } return `All pets shiny for ${n} player(s).`; });
function hatchFor(t, n, kind) {
  const out = [];
  editUser(t, x => { for (let i = 0; i < n; i++) { const e = rollEgg(kind); addPet(x, e.p.id, 1); if (e.shiny) x.sh[e.p.id] = true; x.q.eggs += 1; x.st.eggs += 1; out.push({ id: e.p.id, tier: e.tier, shiny: e.shiny }); } });
  const cn = online.get(key(t.name)); if (cn) cn.send({ t: 'hatch', list: out, kind: kind || 'basic' });
  return out;
}
def('eggs_give', 'eggs_give <user> [n] [basic|fantasy|cosmic|og]   (free egg hatches, they see the animation)', 'Pets', (c, a) => { const t = userArg(a[0]); if (!t) return 'Unknown player'; const out = hatchFor(t, num(a[1], 1, 1, 10), eggKind(key(a[2]))); return `${t.name} hatched ${out.map(o => (petById(o.id) || {}).e + (o.shiny ? '✨' : '')).join(' ')}`; });
def('eggsall', 'eggsall [n] [basic|fantasy|cosmic|og]   (free eggs for everyone online)', 'Pets', (c, a) => { const n = num(a[0], 1, 1, 10); let cnt = 0; for (const cn of onlineConns()) { hatchFor(cn.user, n, eggKind(key(a[1]))); cnt += 1; } return `${n} free egg(s) hatched for ${cnt} player(s).`; });

// ---- give everyone online
const eachOnline = fn => { let n = 0; for (const cn of onlineConns()) { fn(cn.user, cn); n += 1; } return n; };
def('starsall', 'starsall <n>   (galaxy stars for everyone online)', 'Give Everyone', (c, a) => { const n = num(a[0], 10, -1e6, 1e6); return `Gave ${n} galaxy stars to ${eachOnline(u => editUser(u, x => { x.gal.stars = Math.max(0, x.gal.stars + n); }))} player(s).`; });
def('levelsall', 'levelsall <n>   (levels for everyone online)', 'Give Everyone', (c, a) => { const n = num(a[0], 1, 1, 200); return `Gave ${n} level(s) to ${eachOnline(u => editUser(u, x => { for (let i = 0; i < n; i++) addXp(x, Math.max(1, needXp(x.level) - x.xp)); }))} player(s).`; });
def('spall', 'spall <n>   (skill points for everyone online)', 'Give Everyone', (c, a) => { const n = num(a[0], 5, 1, 1000); return `Gave ${n} skill point(s) to ${eachOnline(u => editUser(u, x => { x.sp += n; }))} player(s).`; });
def('weaponall', 'weaponall <n>   (weapon levels for everyone online)', 'Give Everyone', (c, a) => { const n = num(a[0], 1, 1, 100); return `+${n} weapon level(s) for ${eachOnline(u => editUser(u, x => { x.weapon += n; }))} player(s).`; });
def('itemsall', 'itemsall [n]   (tonic + ward + phoenix token for everyone online)', 'Give Everyone', (c, a) => { const n = num(a[0], 1, 1, 50); return `Items sent to ${eachOnline(u => editUser(u, x => { for (const k of ['tonic', 'ward', 'phoenix']) x.inv[k] = (x.inv[k] || 0) + n; }))} player(s).`; });
def('relicsall_random', 'relicsall_random [n]   (n random relics for everyone online)', 'Give Everyone', (c, a) => { const n = num(a[0], 1, 1, 20); return `Relics sent to ${eachOnline(u => editUser(u, x => { for (let i = 0; i < n; i++) giveRelic(x, rollRelic().id); }))} player(s).`; });
def('cosall_random', 'cosall_random [n]   (n random cosmetics for everyone online)', 'Give Everyone', (c, a) => { const n = num(a[0], 1, 1, 20); return `Cosmetics sent to ${eachOnline(u => editUser(u, x => { for (let i = 0; i < n; i++) { const z = pick(COSMETICS.filter(q => !x.cos[q.id])); if (z) x.cos[z.id] = 1; } }))} player(s).`; });
def('streakall', 'streakall <n>   (set everyone\'s login streak)', 'Give Everyone', (c, a) => { const n = num(a[0], 7, 0, 9999); return `Streak ${n} for ${eachOnline(u => editUser(u, x => { x.streak = n; }))} player(s).`; });
def('megagift', 'megagift   (coins + drapkins + a pet + a relic for everyone online)', 'Give Everyone', () => {
  const n = eachOnline((u, cn) => { editUser(u, x => { x.coins += 5000 + 500 * x.level; x.drapkins += drapx(25); addPet(x, rndPet(['Rare', 'Epic', 'Legendary']).id, 1); giveRelic(x, rollRelic().id); }); toast(cn, '🎁 MEGA GIFT from the admins!', 'good'); });
  all({ t: 'fx', k: 'confetti', sec: 8 });
  return `Mega gift sent to ${n} player(s).`;
});
// in-battle help for everyone who is fighting right now
const fighters = fn => { let n = 0; for (const r of rooms.values()) for (const u of r.units) if (u.kind === 'player' && u.conn) { fn(u, r); n += 1; } return n; };
def('ultall', 'ultall   (full ultimate for everyone in a fight)', 'Give Everyone', () => `Charged ${fighters(u => { u.ult = 100; })} fighter(s).`);
def('shieldall', 'shieldall   (a barrier for everyone in a fight)', 'Give Everyone', () => `Shielded ${fighters(u => { if (u.hp > 0) { u.barrier = u.max; u.barT = 15; } })} fighter(s).`);
def('reviveall', 'reviveall   (get every fallen fighter back up)', 'Give Everyone', () => `Revived ${fighters(u => { if (u.hp <= 0 && u.conn) { u.dead = false; u.hp = Math.round(u.max * 0.6); u.inv = 2.5; } })} fighter(s).`);

// ---- drops, drapkins & rain: friendly names for the events (<name> [minutes|off]) + instant showers
const EV_ALIAS = {
  drops2x: 'drop2', drops3x: 'drop3', drops5x: 'drop5', drops10x: 'drop10', drops50x: 'dropmax', relicdrops5x: 'relicstorm',
  drapkins2x: 'drap2', drapkins3x: 'drap3', drapkins5x: 'drap5',
  coins3x: 'x3coins', coins10x: 'x10coins', coins100x: 'x100coins', xp3x: 'x3xp', xp5x: 'x5xp', xp10x: 'x10xp', stars2x: 'stars2', stars3x: 'stars3',
  rain_drapkins: 'drapkinrain', rain_drapkin_storm: 'drapkinstorm', rain_coins: 'coinrain', rain_money: 'moneystorm', rain_xp: 'xprain',
  rain_pets: 'petrain', rain_rarepets: 'rarepetrain', rain_eggs: 'eggrain', rain_relics: 'relicrain', rain_stars: 'starrain',
  rain_gifts: 'giftrain', rain_levels: 'levelrain', rain_skillpoints: 'skillrain', rain_shiny: 'shinyrain', rain_items: 'itemrain', rain_cosmetics: 'cosrain'
};
for (const [al, ev] of Object.entries(EV_ALIAS)) def(al, `${al} [minutes|off]   (${EVENTS[ev].label})`, 'Drops & Rain', (c, a) => key(a[0]) === 'off' ? CM['stop_' + ev](c, []) : CM['ev_' + ev](c, a));
function pour(secs, em, each) {
  secs = clampN(secs, 1, 300);
  for (let k = 0; k < secs; k += 55) setTimeout(() => all({ t: 'fx', k: 'rain', sec: Math.min(58, secs - k), em }), k * 1000);
  for (let i = 1; i <= secs; i++) setTimeout(() => { for (const cn of onlineConns()) editUser(cn.user, x => each(x, cn)); }, i * 1000);
}
def('drapkinshower', 'drapkinshower <per-second> <seconds>   (drapkins pour on everyone)', 'Drops & Rain', (c, a) => { const n = num(a[0], 2, 1, 1000), s3 = num(a[1], 15, 1, 300); pour(s3, ['🎃', '🧡', '🎃'], x => { x.drapkins += n; }); return `Drapkin shower: ${n}/s for ${s3}s.`; });
def('coinshower', 'coinshower <per-second> <seconds>', 'Drops & Rain', (c, a) => { const n = num(a[0], 500, 1, 1e9), s3 = num(a[1], 15, 1, 300); pour(s3, ['🪙', '💰', '🪙'], x => { x.coins += n; }); return `Coin shower: ${n}/s for ${s3}s.`; });
def('xpshower', 'xpshower <per-second> <seconds>', 'Drops & Rain', (c, a) => { const n = num(a[0], 500, 1, 1e9), s3 = num(a[1], 15, 1, 300); pour(s3, ['⭐', '✨', '⭐'], x => { addXp(x, n); }); return `XP shower: ${n}/s for ${s3}s.`; });
def('starshower', 'starshower <per-second> <seconds>   (galaxy stars)', 'Drops & Rain', (c, a) => { const n = num(a[0], 1, 1, 1000), s3 = num(a[1], 15, 1, 300); pour(s3, ['🌟', '⭐', '🌠'], x => { x.gal.stars += n; }); return `Galaxy-star shower: ${n}/s for ${s3}s.`; });
def('skillshower', 'skillshower <per-second> <seconds>   (skill points)', 'Drops & Rain', (c, a) => { const n = num(a[0], 1, 1, 100), s3 = num(a[1], 15, 1, 300); pour(s3, ['🧠', '💡'], x => { x.sp += n; }); return `Skill-point shower: ${n}/s for ${s3}s.`; });
def('petshower', 'petshower <seconds>   (a random pet every 2 seconds for everyone)', 'Drops & Rain', (c, a) => { const s3 = num(a[0], 20, 2, 300); pour(s3, ['🐾', '🐶', '🐱', '🐰'], (x, cn) => { if (Math.random() < 0.5) return; const p = rndPet(['Common', 'Rare', 'Epic', 'Legendary']); addPet(x, p.id, 1); toast(cn, `🐾 Pet shower: ${p.e} ${p.n}`, 'good'); }); return `Pet shower for ${s3}s.`; });
def('eventstorm', 'eventstorm [minutes]   (every RAIN event at the same time!)', 'Events', (c, a) => { const m2 = num(a[0], 5, 1, 120); const ids = Object.keys(EVENTS).filter(k => EVENTS[k].rain); for (const k of ids) startEvent(k, m2, true); all({ t: 'announce', text: `🌧️ EVERYTHING IS RAINING for ${m2} minute(s)!`, from: 'EVENT', sec: 6, style: 'gold' }); return `Started ${ids.length} rain events.`; });
def('ev_random', 'ev_random [minutes]   (a random admin-abuse event)', 'Events', (c, a) => { const ids = Object.keys(EVENTS).filter(k => EVENTS[k].abuse); const k = pick(ids); startEvent(k, num(a[0], 10, 1, 1440), false); return 'Started ' + EVENTS[k].label; });
def('ev_chaos', 'ev_chaos [minutes]   (FIVE random admin-abuse events at once)', 'Events', (c, a) => { const ids = shuf(Object.keys(EVENTS).filter(k => EVENTS[k].abuse)).slice(0, 5); const m2 = num(a[0], 5, 1, 1440); for (const k of ids) startEvent(k, m2, true); all({ t: 'announce', text: '🌀 EVENT CHAOS: ' + ids.map(k => EVENTS[k].label.split(' (')[0]).join(' + '), from: 'EVENT', sec: 8, style: 'gold' }); return 'Started: ' + ids.join(', '); });
def('evlist', 'evlist [search]   (every event id)', 'Events', (c, a) => { const q2 = key(a[0]); const ids = Object.keys(EVENTS).filter(k => !q2 || k.includes(q2) || EVENTS[k].label.toLowerCase().includes(q2)); return `${ids.length} events (start with ev_<id> [minutes], stop with stop_<id>):\n` + ids.map(k => `  ${k.padEnd(14)} ${EVENTS[k].label}`).join('\n'); });
def('stop_abuse', 'stop_abuse   (end every admin-abuse event, keep the classic ones)', 'Events', () => { let n = 0; for (let i = activeEvents.length - 1; i >= 0; i--) if (EVENTS[activeEvents[i].name].abuse) { activeEvents.splice(i, 1); n += 1; } all({ t: 'events', list: eventList() }); all({ t: 'fx', k: 'stop' }); for (const x of online.values()) sendMe(x); return `Stopped ${n} event(s).`; });

// ---- galaxy progress tracking
const WN = i => (i >= 0 && WARPS[i]) ? WARPS[i].e + ' ' + WARPS[i].n : '—';
const galLine = r => `${r.on ? '🟢' : '⚪'} ${r.n.slice(0, 14).padEnd(14)} ⭐${String(r.stars).padStart(5)}  runs ${String(r.runs).padStart(3)}  wins ${String(r.wins).padStart(3)}  best ${r.best}/${GAL_JUMPS}  top ${WN(r.top).padEnd(18)} rifts ${String(r.rifts).padStart(2)}/28  shards ${r.shards}${r.live ? `   ▶ LIVE jump ${r.live.j + 1}/${r.live.J} on ${WARPS[r.live.warp].n}` : ''}`;
def('galboard', 'galboard [n]   (top players by galaxy stars)', 'Galaxy', (c, a) => { const rows = galRows(false).sort((x, y) => y.stars - x.stars || y.wins - x.wins).slice(0, num(a[0], 15, 1, 60)); return rows.length ? `🌌 GALAXY LEADERBOARD\n` + rows.map((r, i) => `${String(i + 1).padStart(2)}. ` + galLine(r)).join('\n') : 'Nobody has played Galaxy Conquest yet.'; });
def('galall', 'galall   (every player who has touched the galaxy)', 'Galaxy', () => { const rows = galRows(false).sort((x, y) => y.stars - x.stars); return rows.length ? `${rows.length} galaxy player(s):\n` + rows.map(galLine).join('\n') : 'Nobody has played Galaxy Conquest yet.'; });
def('galruns', 'galruns   (everyone flying a galaxy run right now)', 'Galaxy', () => { const rows = galRows(false).filter(r => r.live); return rows.length ? `🚀 ${rows.length} live run(s):\n` + rows.map(r => `  ${r.n} — ${WARPS[r.live.warp].e} ${WARPS[r.live.warp].n} · jump ${r.live.j + 1}/${r.live.J} · ${r.live.cleared} cleared · boss at ${r.live.hp}% · ${r.live.title}`).join('\n') : 'No one is flying a galaxy run right now.'; });
def('galtrack', 'galtrack <user>   (full galaxy progress report for one player)', 'Galaxy', (c, a) => {
  const u = userArg(a[0]); if (!u) return 'Usage: galtrack <user> — unknown player';
  const r = galRow(u);
  const dimLine = GAL_REALMS.map((rid, i) => `${REALMS[rid].e} ${REALMS[rid].n} ${r.dims[i]}/4`).join('\n    ');
  const shLine = Object.keys(r.sh).sort((x, y) => x - y).map(k => `${REALMS[k] ? REALMS[k].e : k}x${r.sh[k]}`).join(' ') || 'none';
  return `👤 ${u.name} — Lv ${u.level}${u.stars ? ' ★' + u.stars : ''} · campaign ${Math.min(u.stage, LAST)}/${LAST} · ${r.on ? 'ONLINE' : 'seen ' + ago(u.lastSeen)}\n🌌 ${r.stars} galaxy stars · ${r.runs} runs · ${r.wins} win(s) · best ${r.best}/${GAL_JUMPS} jumps · top warp ${WN(r.top)} (next: ${WN(Math.min(WARPS.length - 1, r.top + 1))})\n🔷 Star shards (${r.kinds} kinds): ${shLine}\n🌀 Dimensions beaten ${r.rifts}/28:\n    ${dimLine}` + (r.live ? `\n▶ LIVE RIGHT NOW: ${WARPS[r.live.warp].e} ${WARPS[r.live.warp].n} · jump ${r.live.j + 1}/${r.live.J} · ${r.live.cleared} cleared · boss at ${r.live.hp}%\n   ${r.live.title}` : '');
});
def('galtop', 'galtop <stars|wins|runs|best|rifts|shards|warp> [n]', 'Galaxy', (c, a) => {
  const f = { stars: 'stars', wins: 'wins', runs: 'runs', best: 'best', rifts: 'rifts', shards: 'shards', warp: 'top' }[key(a[0]) || 'stars'];
  if (!f) return 'Usage: galtop <stars|wins|runs|best|rifts|shards|warp> [n]';
  const rows = galRows(false).sort((x, y) => y[f] - x[f]).slice(0, num(a[1], 10, 1, 50));
  return rows.length ? rows.map((r, i) => `${String(i + 1).padStart(2)}. ${r.n.padEnd(14)} ${f === 'top' ? WN(r.top) : r[f]}`).join('\n') : 'Nobody has played Galaxy Conquest yet.';
});
def('galsummary', 'galsummary   (server-wide galaxy numbers)', 'Galaxy', () => {
  const rows = galRows(false);
  const sum = k => rows.reduce((t2, r) => t2 + r[k], 0);
  const byWarp = WARPS.map((w, i) => `${w.e}${rows.filter(r => r.top >= i).length}`).join('  ');
  return `🌌 ${rows.length} galaxy player(s) of ${Object.keys(DB.users).length} · ${sum('runs')} runs · ${sum('wins')} wins · ${sum('stars')} stars earned\n   players who beat each warp: ${byWarp}\n   live runs right now: ${rows.filter(r => r.live).length}`;
});
def('galdims', 'galdims <user>   (dimension-by-dimension boss progress)', 'Galaxy', (c, a) => {
  const u = userArg(a[0]); if (!u) return 'Unknown player';
  return GAL_REALMS.map(rid => `${REALMS[rid].e} ${REALMS[rid].n}: ` + (DIM_BOSSES[rid] || []).map(i => (u.bd[BOSSES[i].id] !== undefined ? '✅' : '⬜') + BOSSES[i].e).join(' ')).join('\n');
});
def('galwatch', 'galwatch <user>   (spectate their galaxy run)', 'Galaxy', (c, a) => CM.spectate(c, a));

// ---- help & command search
def('cmds', 'cmds [category|search]   (list commands)', 'Help', (c, a) => {
  const f = key(a[0] || '');
  const cats = {};
  for (const n of Object.keys(CM)) { const cat = (CMETA[n] || ['', 'Core'])[1]; (cats[cat] = cats[cat] || []).push(n); }
  if (!f) return `${Object.keys(CM).length} commands in ${Object.keys(cats).length} categories. Type "cmds <category>" or "cmds <search>":\n` + Object.entries(cats).map(([k, v]) => `  ${k} (${v.length})`).join('\n');
  const catHit = Object.keys(cats).find(k => key(k) === f);
  const list = catHit ? cats[catHit] : Object.keys(CM).filter(n => n.includes(f));
  return list.length ? list.map(n => '  ' + ((CMETA[n] || [n])[0])).join('\n') : 'No match.';
});
CM.help = (c, a) => a.length ? CM.cmds(c, a) : [
  'ADMIN COMMAND CENTER — ' + Object.keys(CM).length + ' commands',
  '  announce <text> · broadcast <text> · popup all <text> · news <text> · fx_confetti/fx_shake/...',
  '  players · progress <user> · who · spectate <user> · rooms · top <stat>',
  '  addcoins/setlevel/maxstars... · pet_<id> · relic_<id> · cos_<id> · boss_<id> · fight_<id> · ev_<event>',
  '  heal · killboss · enrage · summon · bosshp <pct> · ban/tempban/mute/kick/resetuser',
  '  😈 ABUSE TOOLKIT: evlist · ev_<event> [min] (64 events: ev_drop2 ev_drapkinrain ev_godhour ev_adminabuse …) · eventstorm · ev_chaos',
  '     abosses · summon_<boss> [me|all|name] [diff] · summon_chaos · givepet <user> <pet> · petsall_<tier> · eggsall · megagift',
  '     drops2x · drops10x · drapkins2x · rain_drapkins · drapkinshower <n> <sec> · galboard · galtrack <user> · galruns',
  '  cmds            list every category    cmds <category|text>   search'
].join('\n');
CMETA.help = ['help [category]', 'Help'];
for (const n of Object.keys(CM)) if (!CMETA[n]) CMETA[n] = [n, n.match(/^(ban|unban|tempban|mute|unmute|kick)$/) ? 'Moderation' : n.match(/^(poll|endpoll|motd|say)$/) ? 'Messaging' : n.match(/^(event|endevent|events)$/) ? 'Events' : n.match(/^(lock|slow|maint)$/) ? 'Server' : 'Players'];
function cmdList() { return Object.keys(CM).map(n => [n, CMETA[n][0], CMETA[n][1]]); }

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
  console.log(`EXPLODED UNIVERSE v9 listening on port ${PORT}`);
  console.log(`Accounts: ${Object.keys(DB.users).length} · saved in ${DATA_FILE}${saveOK ? '' : '   (⚠️ CANNOT WRITE THERE — see the warning above)'}`);
  if (ADMIN_CODE === DEFAULT_CODE) console.warn('⚠️  ADMIN_CODE is the default from the source file. Set the ADMIN_CODE env var before going public!');
});
