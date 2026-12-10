'use strict';
/*
  EXPLODED UNIVERSE v16 — by Chris and Adam
  Zero-dependency Node HTTP + WebSocket + WebRTC signalling server.
  Run:  node server.js        (serves index.html next to this file)
  Env:  PORT, ADMIN_CODE, OWNER_CODE, DATA_FILE (where accounts are saved), PASSPORT_KEY (optional), NO_MIRROR=1
*/
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const os = require('os');

const PORT = Number(process.env.PORT) || 3000;
const DEFAULT_CODE = '201645';
const ADMIN_CODE = String(process.env.ADMIN_CODE || DEFAULT_CODE);
const DEFAULT_OWNER_CODE = '095321';   // the OWNER code: everything an admin has + the 120 owner-only pets + owner powers (ban anyone, nobody can take your pets)
const OWNER_CODE = String(process.env.OWNER_CODE || DEFAULT_OWNER_CODE);
const WIN_ENV = ['on', 'off', 'auto'].includes(String(process.env.WINTER || '').toLowerCase()) ? String(process.env.WINTER).toLowerCase() : 'auto';   // the winter event: auto = open every Dec 1 - Jan 6; an admin can force it on or off (winter on|off|auto)
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const BK_DIR = DATA_FILE + '.backups';   // one dated copy a day, next to the save file (the last 14 are kept)
// a second copy in the home folder. Only when DATA_FILE is not set (tests and hosts that set it handle their own disk); NO_MIRROR=1 switches it off
const MIRROR_FILE = (process.env.DATA_FILE || process.env.NO_MIRROR === '1') ? '' : (() => { try { return path.join(os.homedir(), '.exploded-universe', 'data.json'); } catch (_) { return ''; } })();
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
/* ---------- v13: KABOOM KITTENS — 24 invented kitten pets that the Kaboom Kitten Egg hatches (like every invented pet they also drop from boss crates and can be fused, made Neon or Mega) ----------
   [name, badge, tier, power, trait]. The body is always a cat; the client picks the colours from the name (PTHEMES in pets3d4.js). All names are original. */
const KITTENS = [
  ['Sparkle Whisker', '✨', 'Common', 4, 'crit'], ['Popcorn Pounce', '🍿', 'Common', 6, 'coin'], ['Fizzy Paws', '🫧', 'Common', 9, 'regen'], ['Match Mittens', '🕯️', 'Common', 12, 'haste'],
  ['Fuse Kitten', '🧨', 'Rare', 20, 'crit'], ['Confetti Cat', '🎉', 'Rare', 28, 'xp'], ['Pepper Pop', '🌶️', 'Rare', 38, 'haste'], ['Gumdrop Boom', '🍬', 'Rare', 47, 'coin'],
  ['Kaboom Kitten', '💥', 'Epic', 85, 'crit'], ['Thunderpaw', '⚡', 'Epic', 125, 'haste'], ['Magma Meow', '🌋', 'Epic', 165, 'ls'], ['Cannon Cub', '💣', 'Epic', 205, 'guard'],
  ['Rocket Whiskers', '🚀', 'Legendary', 340, 'haste'], ['Dynamite Duchess', '👑', 'Legendary', 520, 'crit'], ['Firework Fluff', '🎆', 'Legendary', 700, 'xp'], ['Nova Nibbles', '☄️', 'Legendary', 890, 'ult'],
  ['Supernova Sphinx', '🌟', 'Mythic', 1500, 'ult'], ['Reactor Cat', '☢️', 'Mythic', 2300, 'ls'], ['Blast Baron', '🎩', 'Mythic', 3100, 'crit'],
  ['Phoenix Purr', '🔥', 'Divine', 5200, 'regen'], ['Halo Kaboom', '😇', 'Divine', 8200, 'ult'],
  ['Singularity Kitten', '🕳️', 'Secret', 20000, 'ult'], ['Glitter Bomb Gremlin', '🪩', 'Secret', 62000, 'coin'],
  ['OG Kaboom Kitten', '👑', 'OG', 360000, 'crit']
];
for (const [n, g, tier, p, tr] of KITTENS) PETS.push({ id: n.toLowerCase().replace(/[^a-z0-9]/g, ''), n, e: '🐱' + g, b: '🐱', g, tier, p, price: 0, cur: 'x', fan: 1, tr, grp: 'kitten' });
for (const p of PETS) if (!p.b) { p.b = p.e; p.g = ''; }
const PET_MAP = Object.create(null);
for (const p of PETS) { if (PET_MAP[p.id]) throw new Error('duplicate pet id ' + p.id); PET_MAP[p.id] = p; }
if (PETS.length !== 280) throw new Error('pet table should hold 280 pets, has ' + PETS.length);
const FAN_TOTAL = PETS.filter(p => p.fan).length; // 200 fantasy pets + the 23 mythical creatures + the 24 Kaboom Kittens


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

/* ---------- v10: the 120 OWNER pets ----------
   Only owners (the owner code) can have them. They are NOT in PETS, so no egg, shop, boss drop, wheel, quest, machine or carpet can ever hand one out,
   and they are NOT in PET_MAP (the "normal pets" table the machines and fusing read), so they have no Neon, Mega or hybrid versions and cannot be traded.
   Eight courts of fifteen pets: five Divine, five Secret and five OG strength in each. The 3D look comes from the same engine as every fantasy pet
   (animal body + badge accessory + colour from the name) plus a golden and violet owner halo.  Entry: 'Name|body animal|badge'. */
const OWN_COURTS = [
  ['Golden Crown Cat|🐈|👑', 'Regal Stag Duke|🦌|👑', 'Solar Prince Fox|🦊|🌞', 'Dawn Herald Eagle|🦅|🌅', 'Honey Baron Bear|🐻|🍯',
    'Golden Throne Lion|🦁|👑', 'Regal Sovereign Wolf|🐺|👑', 'Solar Emperor Tiger|🐯|☀', 'Golden Peacock Queen|🦚|✨', 'Lantern King Panda|🐼|🏮',
    'Solar Pharaoh Cat|😺|🌞', 'Golden Monarch Dragon|🐉|👑', 'Regal Empress Phoenix|🔥|👑', 'Solar Titan Mammoth|🦣|☀', 'Golden Emperor Dodo|🦤|👑'],
  ['Frost Prince Bunny|🐰|❄', 'Glacier Duke Otter|🦦|💎', 'Snow Baron Owl|🦉|🥶', 'Polar Count Seal|🦭|💧', 'Blizzard Squire Husky|🐕|🌪',
    'Glacier Monarch Bear|🐻|❄', 'Cryo Sovereign Wolf|🐺|🧊', 'Polar Emperor Mammoth|🦣|❄', 'Crystal Queen Swan|🦢|💎', 'Blizzard Yeti Warlord|🦍|🏔',
    'Frost Titan Dragon|🐲|❄', 'Glacier Empress Whale|🐋|🧊', 'Cryo Emperor Stag|🦌|❄', 'Blizzard Queen Phoenix|🔥|❄', 'Crystal Overlord Shark|🦈|💎'],
  ['Ember Squire Fox|🦊|🔥', 'Cinder Duke Pup|🐶|🔥', 'Blaze Baron Rooster|🐓|🔥', 'Pyro Prince Lizard|🦎|🌋', 'Lava Count Frog|🐸|🔥',
    'Magma King Bull|🐂|🌋', 'Inferno Hound King|🐕|🔥', 'Blaze Emperor Lion|🦁|🔥', 'Pyro Sovereign Phoenix|🔥|🌋', 'Ember Warlord Rhino|🦏|☄',
    'Inferno Titan Dragon|🐲|🔥', 'Magma Overlord Rex|🦖|🌋', 'Blaze Empress Peacock|🦚|🔥', 'Cinder Monarch Wyrm|🐍|🔥', 'Pyro Emperor Wolf|🐺|💥'],
  ['Volt Prince Cat|🐈|⚡', 'Thunder Squire Hare|🐇|⚡', 'Spark Baron Mouse|🐭|⚡', 'Plasma Duke Bee|🐝|⚡', 'Nimbus Herald Falcon|🐦|⛈',
    'Thunder King Eagle|🦅|⚡', 'Tempest Lord Stallion|🐎|🌩', 'Volt Emperor Tiger|🐅|⚡', 'Storm Sovereign Whale|🐳|⛈', 'Plasma Mecha Warlord|🤖|⚡',
    'Thunder Titan Dragon|🐉|⚡', 'Tempest Empress Swan|🦢|🌩', 'Volt Overlord Stag|🦌|⚡', 'Storm Monarch Shark|🦈|⛈', 'Bolt Emperor Leopard|🐆|⚡'],
  ['Void Prince Cat|🐈|🌑', 'Shadow Duke Crow|🐦|🖤', 'Eclipse Baron Bat|🦇|🌙', 'Midnight Squire Wolf|🐺|🌙', 'Obsidian Count Snake|🐍|🖤',
    'Cosmic King Whale|🐋|🌌', 'Nebula Lord Fox|🦊|🌠', 'Galaxy Emperor Owl|🦉|🌌', 'Quasar Sovereign Octopus|🐙|☄', 'Void Warlord Gorilla|🦍|🕳',
    'Cosmic Titan Dragon|🐲|🌌', 'Eclipse Empress Moth|🦋|🌙', 'Nebula Overlord Lion|🦁|🌠', 'Void Monarch Kraken|🐙|🕳', 'Astro Emperor Alien|👽|🚀'],
  ['Clover Prince Bunny|🐇|🍃', 'Moss Duke Turtle|🐢|🌿', 'Leaf Baron Deer|🦌|🍃', 'Bramble Squire Hedgehog|🦔|🌿', 'Mint Count Frog|🐸|🍃',
    'Lotus Sovereign Mammoth|🦣|🌸', 'Honeydew Lord Panda|🐼|🌿', 'Moss Emperor Bear|🐻|🌴', 'Aurora Queen Deer|🦌|✨', 'Briar Warlord Boar|🐗|🌹',
    'Leaf Titan Dragon|🐲|🌿', 'Aurora Empress Swan|🦢|🌸', 'Clover Overlord Rhino|🦏|🍃', 'Moss Monarch Tortoise|🐢|🌴', 'Bramble Emperor Wolf|🐺|🌹'],
  ['Tidal Prince Otter|🦦|💧', 'Puddle Duke Duck|🦆|💧', 'Raindrop Baron Frog|🐸|☔', 'Bubblefin Squire Fish|🐠|💧', 'Tsunami Count Crab|🦀|🌊',
    'Tidal King Whale|🐳|🌊', 'Aether Lord Shark|🦈|💫', 'Tsunami Emperor Octopus|🐙|🌊', 'Raindrop Sovereign Swan|🦢|☔', 'Dreamwhale Warlord|🐋|💭',
    'Tidal Titan Dragon|🐲|🌊', 'Lambathan Empress|🐋|👑', 'Tsunami Overlord Croc|🐊|🌊', 'Aether Monarch Squid|🦑|💫', 'Cometkoi Emperor|🐟|☄'],
  ['Candy Prince Unicorn|🦄|🍭', 'Sugar Duke Bunny|🐰|🍬', 'Sprinkle Baron Hamster|🐹|🧁', 'Bubblegum Squire Piglet|🐷|🎈', 'Gumdrop Count Chick|🐥|🍩',
    'Rainbow King Unicorn|🦄|🌈', 'Prism Lord Peacock|🦚|💎', 'Disco Emperor Flamingo|🦩|🕺', 'Jelly Sovereign Octopus|🐙|🍥', 'Confetti Warlord Parrot|🦜|🎀',
    'Rainbow Titan Dragon|🐲|🌈', 'Prism Empress Butterfly|🦋|🌈', 'Disco Overlord Llama|🦙|🕺', 'Pixel Monarch Cat|😺|👾', 'Jazz Emperor Gorilla|🦍|🎷']
];
const OWN_PETS = [], OWN_MAP = Object.create(null);
{
  const POW = { Divine: [15000, 60000], Secret: [100000, 450000], OG: [800000, 4000000] };
  OWN_COURTS.forEach((court, ci) => court.forEach((s, i) => {
    const [n, b0, g0] = s.split('|'), tier = i < 5 ? 'Divine' : i < 10 ? 'Secret' : 'OG', j = i % 5, k = j * 8 + ci;   // k: 0..39, so every court has weak and strong pets
    const id = n.toLowerCase().replace(/[^a-z0-9]/g, ''), b = b0.replace(/️/g, ''), g = g0.replace(/️/g, '');
    if (PET_MAP[id] || OWN_MAP[id]) throw new Error('duplicate owner pet id ' + id);
    const [lo, hi] = POW[tier];
    const p = { id, n, e: b + g, b, g, tier, p: Math.round(lo * Math.pow(hi / lo, k / 39)), price: 0, cur: 'x', fan: 1, own: 1, court: ci, tr: FAN_TRAITS[(k + tier.length) % 8], tv: 0.012 * (TIERS.indexOf(tier) + 1) };
    OWN_PETS.push(p); OWN_MAP[id] = p;
  }));
  OWN_PETS.sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || a.p - b.p);
}
if (OWN_PETS.length !== 120) throw new Error('the owner pet table should hold 120 pets, has ' + OWN_PETS.length);
const baseCount = u => Object.keys(u.pets).filter(id => PET_MAP[id]).length; // how many different NORMAL pets (Neon / Mega / hybrids are not counted twice)

/* ---------- v11: WINTER WONDERLAND — 64 limited winter pets (8 per rarity) ----------
   Like the owner pets they live in their own table (PETS must stay at exactly 280). They hatch from the winter eggs, come out of the
   advent calendar, Snow Siege and the winter bosses, and an admin can hand them out. 'Name|body|badge' like the fantasy pets. */
const WIN_ROSTER = {
  Common: ['Snowball Pup|🐶|❄️', 'Mitten Kitten|🐱|🧤', 'Cocoa Cub|🐻|🍫', 'Candycane Chick|🐥|🍬', 'Frostbite Mouse|🐭|🧊', 'Scarf Sheep|🐑|🧣', 'Flurry Bunny|🐰|❄️', 'Cookie Critter|🐹|🍪'],
  Rare: ['Icicle Fox|🦊|🧊', 'Tinsel Cat|🐈|✨', 'Pinecone Porcupine|🦔|🌲', 'Ornament Owl|🦉|🎄', 'Frost Fawn|🦌|❄️', 'Gingerbread Hound|🐕|🍪', 'Skate Seal|🦭|⛸️', 'Wreath Wren|🐦|🌿'],
  Epic: ['Blizzard Wolf|🐺|🥶', 'Elfwing Dove|🕊️|🎅', 'Yule Yak|🦬|🎄', 'Present Panda|🐼|🎁', 'Aurora Lynx|🐈|🌠', 'Hollyhorn Stag|🦌|🌿', 'Snowglobe Turtle|🐢|💠', 'Mistletoe Moth|🦋|🍃'],
  Legendary: ['Frostmane Lion|🦁|❄️', 'Glacier Mammoth|🦣|🧊', 'Northpole Narwhal|🐋|⭐', 'Starlight Reindeer|🦌|🌟', 'Icebreaker Yeti|🦍|🥶', 'Candycane Dragon|🐲|🍬', 'Snowstorm Roc|🦅|🌫️', 'Wintermoon Wolf|🐺|🌙'],
  Mythic: ['Frostfire Phoenix|🦅|🔥', 'Crystal Stag|🦌|💎', 'Blizzard Wyvern|🐲|🌪️', 'Tinselwing Dragon|🐉|✨', 'Elf-King Elk|🦌|👑', 'Polar Titan|🐻‍❄️|🏔️', 'Glittersnow Leopard|🐆|❄️', 'Nutcracker Knight|🤖|⚔️'],
  Divine: ['Seraph Snowdove|🕊️|😇', 'Aurora Stag|🦌|🌈', 'Halo Polar Bear|🐻‍❄️|😇', 'Starborn Sleigh Elk|🦌|⭐', 'Crystal Swan|🦢|💠', 'Yuletide Unicorn|🦄|🎄', 'Celestial Snow Fox|🦊|🌟', 'Glacial Genie|🧞|🧊'],
  Secret: ['Snowman Supreme|⛄|👑', 'Hot Cocoa Hydra|🐍|☕', 'Gingerbread Golem|🤖|🍪', 'Candycane Kraken|🐙|🍬', 'Peppermint Phantom|👻|🍬', 'Fruitcake Fiend|🍞|🎄', 'Giftwrap Gorilla|🦍|🎁', 'Sleighbell Sloth|🦥|🔔'],
  OG: ['Ice King Reindeer|🦌|👑', 'Santa Paws|🐶|🎅', 'Father Frost Mammoth|🦣|👑', 'Yule Lord Dragon|🐉|🎄', 'Aurora Overlord Wolf|🐺|🌠', 'Winter Crown Swan|🦢|👑', 'Noel Nova Unicorn|🦄|✨', 'Blizzard Emperor Bear|🐻‍❄️|👑']
};
const WIN_POW = { Common: [4, 15], Rare: [22, 62], Epic: [95, 270], Legendary: [400, 1150], Mythic: [1600, 4200], Divine: [5600, 11000], Secret: [16000, 90000], OG: [110000, 520000] };
const WIN_PETS = [], WIN_MAP = Object.create(null);
for (const tier of TIERS) {
  const list = WIN_ROSTER[tier] || [], lo = WIN_POW[tier][0], hi = WIN_POW[tier][1];
  list.forEach((sx, i) => {
    const [n, b, g] = sx.split('|');
    const id = n.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (PET_MAP[id] || OWN_MAP[id] || WIN_MAP[id]) throw new Error('duplicate winter pet id ' + id);
    const p = { id, n, e: b + g, b, g, tier, p: Math.round(lo * Math.pow(hi / lo, list.length > 1 ? i / (list.length - 1) : 0)), price: 0, cur: 'x', fan: 1, win: 1, tr: FAN_TRAITS[(i * 3 + tier.length) % 8], tv: 0.0144 * (TIERS.indexOf(tier) + 1) };
    WIN_PETS.push(p); WIN_MAP[id] = p;
  });
}
if (WIN_PETS.length !== 64) throw new Error('the winter pet table should hold 64 pets, has ' + WIN_PETS.length);
const WIN_BY_TIER = {};
for (const t of TIERS) WIN_BY_TIER[t] = WIN_PETS.filter(p => p.tier === t);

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
  const hit = PET_MAP[id] || OWN_MAP[id] || WIN_MAP[id];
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
  { id: 13, n: 'The Galactic Core', e: '🌌', hue: 280, tag: 'The center of everything. It noticed you.', dim: 1, core: 1 },
  { id: 14, n: 'Frostmas Peak', e: '🎄', hue: 205, tag: 'Snow, string lights, and something that checks the naughty list twice.', win: 1 }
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
  ['godmode', 'God Mode Gerald', '😇', 'Cannot Be Stopped. Can Be Beaten.', 'heal,nova,summon,blink,freeze,leap', 50, 5, 1.3, 0.85, 0.9, 9, 12, 13, 'big'],
  // ---- v11 WINTER bosses (flag "winter"): admins summon them (summon_<id>), they also lead the waves of Snow Siege, and they drop limited winter pets + snowflakes
  ['snowbro', 'Snowbro Sam', '⛄', 'Melts Under Pressure', 'strike,freeze,barrage,heal', 200, 1.0, 0.9, 1.0, 1.0, 3, 3, 14, 'winter'],
  ['icicleivan', 'Icicle Ivan', '🧊', 'Sharp Dressed Frost', 'barrage,blink,freeze,charge', 195, 1.1, 1.0, 0.9, 0.9, 4, 4, 14, 'winter'],
  ['gingerbrute', 'Gingerbrute the Giant', '🍪', 'Crumbles Last', 'slam,charge,summon,heal', 30, 2.0, 1.0, 1.1, 1.1, 4, 4, 14, 'winter,big'],
  ['jinglejack', 'Jingle Jack, Elf Gone Rogue', '🧝', 'Naughty List Enforcer', 'blink,barrage,confuse,leap', 130, 1.2, 1.0, 0.85, 0.9, 5, 5, 14, 'winter'],
  ['krampus', 'Krampus Klaus', '👹', 'Collector of the Naughty', 'charge,curse,drain,slam', 355, 1.5, 1.2, 1.0, 1.0, 6, 6, 14, 'winter,vamp'],
  ['yuleyeti', 'Yule Yeti', '🦍', 'Frozen Fur, Frozen Heart', 'slam,shockwave,freeze,rain', 205, 2.2, 1.1, 1.2, 1.2, 6, 6, 14, 'winter,big'],
  ['nutcracker', 'Nutcracker King Crunch', '💂', 'Cracks Anything. Including You.', 'charge,slam,shockwave,barrage', 5, 1.6, 1.2, 0.95, 0.9, 6, 6, 14, 'winter'],
  ['blitzen', 'Blitzen the Berserk', '🦌', 'Red Nose, Red Eyes', 'charge,leap,shockwave,nova', 10, 1.4, 1.3, 0.8, 0.8, 7, 7, 14, 'winter,enrage'],
  ['borealis', 'Blizzard Queen Borealis', '👸', 'Rules Every Snowflake', 'freeze,nova,rain,summon,curse', 215, 1.8, 1.1, 0.9, 0.9, 7, 7, 14, 'winter'],
  ['blizzara', 'Glacier Wyrm Blizzara', '🐉', 'Breath Like a Cold Front', 'nova,freeze,rain,charge,shockwave', 190, 2.5, 1.3, 0.85, 0.9, 8, 9, 14, 'winter,big'],
  ['oldwinter', 'Old Man Winter', '🥶', 'The Year Ends With Him', 'freeze,curse,drain,nova,heal', 220, 3.0, 1.4, 0.8, 0.9, 8, 10, 14, 'winter,big,vamp'],
  ['fathermax', 'Father Frostmas', '🎅', 'Delivers Everything. Everything.', 'barrage,nova,rain,summon,shockwave,leap,drain', 355, 4.0, 1.5, 0.7, 0.8, 9, 14, 14, 'winter,big,enrage']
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
    adm: true, hm: a[6], dm: a[7], rm: a[8], tm: a[9], at: a[10], bounty: a[11], vamp: /vamp/.test(a[13]), enrage: /enrage/.test(a[13]), win: /winter/.test(a[13])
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
  ['kittenrain', '🧨 KABOOM KITTEN EGG RAIN', {}, {}, 'kegg'],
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
// ---- v11 WINTER events: [id, label, multipliers, hero stats, rain kind]
const WIN_EV = [
  ['snowday', '⛄ Snow Day (2x XP, 2x snowflakes)', { xp: 2, flakes: 2 }],
  ['cookietime', '🍪 Cookie Time (3x coins)', { coins: 3 }],
  ['frostluck', '🧊 Frost Luck (rarer hatches, 2x drops)', { luck: 3, drops: 2 }],
  ['blizzard', '🌨️ BLIZZARD (weak bosses, 2x XP, 3x snowflakes)', { bhp: 0.6, xp: 2, flakes: 3 }],
  ['santasworkshop', "🎅 SANTA'S WORKSHOP (3x coins, XP, drops and snowflakes)", { coins: 3, xp: 3, drops: 3, flakes: 3 }],
  ['flakestorm', '❄️ SNOWFLAKE STORM (snowflakes pour on everyone)', {}, {}, 'flake'],
  ['presentrain', '🎁 PRESENT RAIN', {}, {}, 'present'],
  ['winterpetrain', '⛄ WINTER PET RAIN', {}, {}, 'wpet'],
  ['wintereggrain', '🥚 WINTER EGG RAIN', {}, {}, 'wegg']
];
for (const [id, label, m, a, rain] of WIN_EV) EVENTS[id] = { label, m: m || {}, a: a || {}, rain: rain || '', win: 1 };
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
  { id: 'og1', n: 'OG Status', d: 'Own an OG pet', t: u => Object.keys(u.pets).some(id => PET_MAP[id] && PET_MAP[id].tier === 'OG'), c: 100000, dr: 120 },
  // v12: soccer
  { id: 'sc_pen1', n: 'Penalty Taker', d: 'Win a penalty shootout', t: u => u.soc.pw >= 1, c: 400, dr: 2 },
  { id: 'sc_gk', n: 'Safe Hands', d: 'Save 20 penalties as the keeper', t: u => u.soc.sv >= 20, c: 1000, dr: 3 },
  { id: 'sc_legend', n: 'Legend Beater', d: 'Beat all 5 soccer legends', t: u => LEGENDS.every(L => u.lg[L.id]), c: 6000, dr: 12 },
  { id: 'sc_win', n: 'Stadium Winner', d: 'Win a Stadium match', t: u => u.soc.mw >= 1, c: 500, dr: 2 },
  { id: 'sc_win10', n: 'Stadium Legend', d: 'Win 10 Stadium matches', t: u => u.soc.mw >= 10, c: 4000, dr: 10 },
  { id: 'sc_g25', n: 'Golden Boot', d: 'Score 25 goals in Soccer', t: u => u.soc.g + u.soc.mg >= 25, c: 1500, dr: 5 },
  { id: 'sc_hat', n: 'Hat-Trick Hero', d: 'Score 3 goals in one Stadium match', t: u => u.soc.hat >= 1, c: 1200, dr: 4 },
  { id: 'sc_cs', n: 'Brick Wall', d: 'Keep a clean sheet in a Stadium match', t: u => u.soc.cs >= 1, c: 800, dr: 3 },
  // v13: the Arcade (mini games)
  { id: 'ar_first', n: 'Player One', d: 'Finish a game in the Arcade', t: u => arcA(u).p >= 1, c: 300, dr: 1 },
  { id: 'ar_win1', n: 'First Win', d: 'Win a mini game', t: u => arcA(u).w >= 1, c: 500, dr: 2 },
  { id: 'ar_win10', n: 'Arcade Regular', d: 'Win 10 mini games', t: u => arcA(u).w >= 10, c: 3000, dr: 8 },
  { id: 'ar_win50', n: 'Arcade Champion', d: 'Win 50 mini games', t: u => arcA(u).w >= 50, c: 15000, dr: 25 },
  { id: 'ar_types10', n: 'Game Explorer', d: 'Play 10 different kinds of mini games', t: u => arcTypes(u) >= 10, c: 2500, dr: 6 },
  { id: 'ar_types25', n: 'Game Collector', d: 'Play 25 different kinds of mini games', t: u => arcTypes(u) >= 25, c: 12000, dr: 20 },
  { id: 'ar_chess', n: 'Checkmate!', d: 'Win a game of Chess Universe', t: u => arcWins(u, 'chess') >= 1, c: 1500, dr: 5 },
  { id: 'ar_race', n: 'Speed Runner', d: 'Win a score race (Snake Rush, Flappy Flight, Type Racer…)', t: u => arcRaceWins(u) >= 1, c: 800, dr: 3 },
  { id: 'ar_friend', n: 'Friendly Rival', d: 'Beat a real player in a mini game', t: u => arcA(u).hw >= 1, c: 1000, dr: 4 },
  { id: 'ar_house', n: 'Beat the House', d: 'Win coins at a casino table (play coins only)', t: u => arcA(u).cb >= 1, c: 600, dr: 2 }
];
// read-only helpers for the Arcade achievements (function declarations, so they exist even while the file is still loading)
function arcA(u) { return u.arc && typeof u.arc === 'object' ? u.arc : {}; }
function arcTypes(u) { const t = arcA(u).ty; return t && typeof t === 'object' ? Object.keys(t).length : 0; }
function arcWins(u, id) { const t = arcA(u).ty; return t && Array.isArray(t[id]) ? Number(t[id][1]) || 0 : 0; }
function arcRaceWins(u) {
  const t = arcA(u).ty; if (!t || typeof t !== 'object') return 0;
  let n = 0;
  try { for (const id in t) { const ty = ARC_TYPES.find(q => q.id === id); if (ty && ty.m === 'r' && Array.isArray(t[id])) n += Number(t[id][1]) || 0; } } catch (e) { return 0; }   // ARC_TYPES is built further down the file
  return n;
}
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
// v11 WINTER cosmetics: [id, name, glyph, slot, rarity, price in snowflakes]  (cur 'f'; bought in the Winter hub while the event is open)
[['hat_beanie', 'Pom-Pom Beanie', '🧶', 'hat', 0, 60], ['hat_earmuffs', 'Snow Ear Muffs', '🎧', 'hat', 0, 60], ['hat_santa', 'Santa Hat', '🎅', 'hat', 1, 120], ['hat_elf', 'Elf Hat', '🧝', 'hat', 1, 120],
  ['hat_antlers', 'Reindeer Antlers', '🦌', 'hat', 2, 250], ['hat_wreath', 'Holly Wreath Crown', '🎄', 'hat', 2, 300], ['cape_scarf', 'Candy Scarf', '🧣', 'cape', 1, 150], ['cape_snowcloak', 'Snow Cloak', '⛄', 'cape', 2, 300],
  ['aura_snowfall', 'Snowfall Aura', '❄️', 'aura', 2, 400], ['aura_candy', 'Candy Cane Aura', '🍬', 'aura', 2, 400], ['skin_snowman', 'Snowman Skin', '⛄', 'skin', 3, 700], ['skin_gingerbread', 'Gingerbread Skin', '🍪', 'skin', 3, 700],
  ['trail_snow', 'Snowflake Slash', '❄️', 'trail', 2, 350], ['trail_candy', 'Candy Cane Slash', '🍬', 'trail', 2, 350], ['victory_snowangel', 'Snow Angel', '👼', 'victory', 2, 350], ['entry_snowburst', 'Snowburst Entry', '⛄', 'entry', 2, 400]]
  .forEach(a => cadd(a[0], a[1], a[2], a[3], a[4], { cur: 'f', price: a[5], win: 1 }));
// earned by beating a winter boss (the first kill gives it), or from the advent calendar / Snow Siege (how = text shown in the Winter hub)
[['hat_nutcracker', 'Nutcracker Shako', '💂', 'hat', 3, 'nutcracker'], ['cape_krampus', 'Krampus Cloak', '👹', 'cape', 4, 'krampus'], ['aura_aurora', 'Aurora Aura', '🌌', 'aura', 5, 'borealis'],
  ['cape_icewings', 'Ice Wings', '🧊', 'cape', 5, 'blizzara'], ['hat_frostcrown', 'Frost King Crown', '👑', 'hat', 5, 'oldwinter'], ['victory_present', 'Present Pop', '🎁', 'victory', 5, 'fathermax']]
  .forEach(a => cadd(a[0], a[1], a[2], a[3], a[4], { cur: 'x', price: 0, win: 1, boss: a[5], bossIdx: bidx(a[5]) }));
[['skin_elf', 'Elf Green Skin', '🧝', 'skin', 2, 'Advent calendar, door 15'], ['hat_snowcrown', 'Snow Queen Tiara', '❄️', 'hat', 4, 'Advent calendar, door 22'], ['entry_sleigh', 'Sleigh Ride Entry', '🛷', 'entry', 5, 'Advent calendar, door 25'],
  ['hat_siegehelm', 'Siege Breaker Helm', '⛑️', 'hat', 4, 'Win a Snow Siege']]
  .forEach(a => cadd(a[0], a[1], a[2], a[3], a[4], { cur: 'x', price: 0, win: 1, how: a[5] }));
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
const flx = n => Math.max(0, Math.round(n * evMult('flakes')));   // snowflakes (the winter currency), boosted by winter events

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
  if (u.owner) return 'Owner';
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
const DB = { users: Object.create(null), bans: [], mutes: [], tempbans: {}, motd: '', tokens: {}, news: '', feedback: [], trades: [], tradeOff: false, stlOpen: false, winter: { mode: WIN_ENV, day: 0, set: false }, xl: { b: {}, r: {} } };

/* ============================ v10: STEAL A PET — the numbers (pet values, the account data) ============================
   The world itself (bases, red carpet, stealing, admin abuse events) is further down in this file. This first block only holds what
   the account loader needs: how much each pet costs / earns, and the sanity check for a player's saved base. */
const SP = {
  W: 112, D: 76, HW: 12, FRONT: 8, BACK: 30, GATE: 4, BELT: 54, BELT_HW: 3.6, R: 0.55,   // world size, base half-width, gate half-width, carpet length / half-width, player radius (metres)
  MAXP: 8, CAP0: 6, CAPMAX: 10, START: 500,                                             // players per world, starting / max pedestals, starting cash
  SPEED: 9.5, STEAL_T: 1.8, STEAL_R: 3.8, BAT_R: 3.9, BAT_CD: 1.0, STUN: 1.1, LOCK_T: 40, LOCK_CD: 90, PROT: 4, // walk speed, steal time, steal reach, bat reach / cooldown, stun, lock length / cooldown, spawn protection
  BELT_V: 3.4, SPAWN: 2.4, BELT_MAX: 40                                                  // carpet speed (m/s), seconds between pets, pets on the carpet at once
};
const SP_TIER = [[90, 22], [450, 28], [2200, 36], [11000, 46], [60000, 58], [380000, 72], [3000000, 90], [40000000, 120]]; // [price, payback seconds] for Common ... OG
const SP_WT = [60, 24, 10, 4, 1.4, 0.4, 0.07, 0.01];                                    // how often each rarity rides the carpet
const SP_UP = [2500, 12000, 60000, 300000];                                             // cost of the 7th, 8th, 9th and 10th pedestal
const SP_VAL = new Map();
const spRound = n => { if (n < 100) return Math.max(1, Math.round(n)); const d = Math.pow(10, Math.floor(Math.log10(n)) - 1); return Math.round(n / d) * d; };
function spVal(pid) { // what a pet costs on the carpet and how much cash it earns per second in a base (cached)
  let v = SP_VAL.get(pid);
  if (v) return v;
  const p = petById(pid);
  if (!p) return null;
  let b = p, pm = 1, im = 1;
  if (p.v) { b = PET_MAP[p.base] || p; pm = p.v === 'mega' ? 10 : 3; im = p.v === 'mega' ? 13 : 3.6; }
  else if (p.hy) { b = hybHi(PET_MAP[p.hy[0]] || p, PET_MAP[p.hy[1]] || p); pm = 1.6; im = 1.8; }
  const ti = Math.max(0, TIERS.indexOf(b.tier)), peers = BY_TIER[b.tier] || [b];
  let rank = 0; for (const q of peers) if (q.p < b.p || (q.p === b.p && q.id < b.id)) rank++;
  const mult = 0.75 + 0.5 * (peers.length > 1 ? rank / (peers.length - 1) : 0.5);     // the weakest pet of a rarity costs 0.75x, the strongest 1.25x
  const base = SP_TIER[ti][0] * mult;
  v = { price: spRound(base * pm), cps: Math.max(1, Math.round(base / SP_TIER[ti][1] * im * 10) / 10), ti, n: p.n };
  SP_VAL.set(pid, v);
  return v;
}
function spUser(u) { // makes sure the Steal a Pet data on an account is sane (cash, the pets on the pedestals, how many pedestals)
  let s = u.stl;
  const fresh = !s || typeof s !== 'object';
  if (fresh) s = u.stl = {};
  s.cash = Number.isFinite(s.cash) ? Math.min(9e15, Math.max(0, s.cash)) : (fresh || s.cash === undefined ? SP.START : 0);
  if (!Array.isArray(s.slots)) s.slots = [];
  s.slots = s.slots.slice(0, SP.CAPMAX).map(x => (x && typeof x.p === 'string' && petById(x.p) ? { p: x.p } : null));
  while (s.slots.length < SP.CAPMAX) s.slots.push(null);
  s.cap = clampN(s.cap == null ? SP.CAP0 : s.cap, SP.CAP0, SP.CAPMAX);
  for (const k of ['seen', 'bought', 'sold', 'steals', 'stolen', 'bonks', 'earned', 'best', 'crabs', 'orbs']) if (!(s[k] >= 0)) s[k] = 0;
  return s;
}
const spCps = u => { let n = 0; const s = u.stl; if (s) for (let i = 0; i < SP.CAPMAX; i++) { const q = s.slots[i]; if (q) { const v = spVal(q.p); if (v) n += v.cps; } } return n; };
const spCount = u => { let n = 0; const s = u.stl; if (s) for (const q of s.slots) if (q) n++; return n; };

function winUser(u) {   // v11: snowflakes, the advent calendar and Snow Siege records are always well-formed numbers / lists
  u.flakes = Math.max(0, Math.min(1e9, Math.floor(Number(u.flakes) || 0)));
  if (!u.adv || typeof u.adv !== 'object') u.adv = { y: 0, d: [] };
  u.adv.y = Math.floor(Number(u.adv.y) || 0);
  u.adv.d = Array.isArray(u.adv.d) ? [...new Set(u.adv.d.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 25))].sort((a, b) => a - b) : [];
  if (!u.ws || typeof u.ws !== 'object') u.ws = { best: 0, wins: 0, boss: 0 };
  for (const k of ['best', 'wins', 'boss']) u.ws[k] = Math.max(0, Math.min(1e9, Math.floor(Number(u.ws[k]) || 0)));
}
const SOC_KEYS = ['pen', 'pw', 'g', 'sv', 'top', 'st', 'mp', 'mw', 'ml', 'md', 'mg', 'as', 'hat', 'cs', 'tk'];   // v12: soccer record (shootouts + Stadium matches)
function socUser(u) {
  if (!u.soc || typeof u.soc !== 'object') u.soc = {};
  for (const k of SOC_KEYS) u.soc[k] = Math.max(0, Math.min(1e9, Math.floor(Number(u.soc[k]) || 0)));
}
function arcUser(u) {   // v13: the arcade record (games played / won, per game type, best scores in score races, rewarded games today)
  const a = u.arc && typeof u.arc === 'object' && !Array.isArray(u.arc) ? u.arc : (u.arc = {});
  for (const k of ['p', 'w', 'd', 'l', 'dn', 'hw']) a[k] = Math.max(0, Math.min(1e9, Math.floor(Number(a[k]) || 0)));
  if (typeof a.day !== 'string') a.day = '';
  for (const k of ['esc', 'cp', 'cb']) a[k] = Math.max(0, Math.min(1e9, Math.floor(Number(a[k]) || 0)));
  for (const k of ['cl', 'cw']) a[k] = Math.max(-1e9, Math.min(1e9, Math.floor(Number(a[k]) || 0)));
  if (a.day !== today()) { a.day = today(); a.dn = 0; a.cl = 0; a.cw = 0; }
  if (!a.ty || typeof a.ty !== 'object' || Array.isArray(a.ty)) a.ty = {};
  if (!a.hs || typeof a.hs !== 'object' || Array.isArray(a.hs)) a.hs = {};
  const okk = k => /^[a-z0-9]{2,12}$/.test(k);
  let n = 0;
  for (const k of Object.keys(a.ty)) { const v = a.ty[k]; if (!okk(k) || !Array.isArray(v) || ++n > 120) { delete a.ty[k]; continue; } a.ty[k] = [Math.max(0, Math.floor(Number(v[0]) || 0)), Math.max(0, Math.floor(Number(v[1]) || 0))]; }
  n = 0;
  for (const k of Object.keys(a.hs)) { if (!okk(k) || !(Number(a.hs[k]) >= 0) || ++n > 120) delete a.hs[k]; else a.hs[k] = Math.min(1e9, Math.floor(Number(a.hs[k]))); }
  return a;
}
function ensureUser(u) {
  const defaults = {
    coins: 150, drapkins: 5, pets: {}, sh: {}, equip: [], weapon: 0, level: 1, xp: 0, sp: 0, sl: {},
    kills: 0, wins: 0, losses: 0, stage: 0, mmr: 1000, tb: 0, hb: 0, stars: 0,
    friends: [], pending: [], admin: false, owner: false, creator: false, lastDaily: '', streak: 0, allSkills: false,
    lastSeen: 0, lastWheel: '', lastChallenge: '', av: '🧙', relics: {}, rl: [], ach: [], bd: {}, bk: {},
    gal: { stars: 0, runs: 0, wins: 0, top: -1, best: 0, shards: {} },
    cls: '', clsPicked: false, cos: {}, look: {}, inv: { tonic: 0, ward: 0, phoenix: 0 }, lg: {}, played: 0, boostXp: 0, boostCoin: 0, custTitle: '',
    st: { crits: 0, parries: 0, dodges: 0, maxCombo: 0, eggs: 0, fuses: 0, rush: 0, flawless: 0, daily: 0, ults: 0, dmg: 0 },
    q: { d: '', kills: 0, wins: 0, eggs: 0, parries: 0, claimed: [false, false, false, false] },
    dust: 0, mk: { neon: 0, mega: 0, hyb: 0, rec: 0, craft: 0, cpet: 0 },
    flakes: 0, adv: { y: 0, d: [] }, ws: { best: 0, wins: 0, boss: 0 }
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
  spUser(u);
  winUser(u);
  socUser(u);
  arcUser(u);
  if (u.creator && key(u.name) === OWNER) { grantAll(u); u.owner = true; }   // the creator account is an owner too
  if (u.owner) { u.admin = true; for (const p of OWN_PETS) if (!(u.pets[p.id] > 0)) u.pets[p.id] = 1; }   // an owner always has every owner pet
  else { // owner pets belong to owners only: an account that is not (or no longer) an owner does not keep them
    let lost = false;
    for (const id of Object.keys(u.pets)) if (OWN_MAP[id]) { delete u.pets[id]; delete u.sh[id]; lost = true; }
    if (lost) u.equip = u.equip.filter(id => u.pets[id]);
  }
  return u;
}

function grantOwner(u) {   // the owner code: all admin powers + owner status + every owner-only pet (5 copies each, like the normal pets an admin gets)
  grantAll(u);
  u.owner = true;
  for (const p of OWN_PETS) u.pets[p.id] = Math.max(u.pets[p.id] || 0, 5);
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

let bootFresh = true, saveOK = true, lastBak = 0, recoveredFrom = '', lastSaveAt = 0;
const DAILY_RE = /^data-\d{4}-\d{2}-\d{2}\.json$/;
function loadRaw() { // the save file; when it is missing or unreadable: its backup, the daily copies, then the home-folder mirror (a broken file is kept, never overwritten)
  const list = [DATA_FILE, DATA_FILE + '.bak'];
  try { for (const n of fs.readdirSync(BK_DIR).filter(x => DAILY_RE.test(x)).sort().reverse()) list.push(path.join(BK_DIR, n)); } catch (_) { /* no daily copies yet */ }
  if (MIRROR_FILE) list.push(MIRROR_FILE);
  const had = fs.existsSync(DATA_FILE);
  for (const f of list) {
    if (!fs.existsSync(f)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (!raw || typeof raw !== 'object' || !raw.users) throw new Error('no accounts table in it');
      if (f !== DATA_FILE) {
        if (!Object.keys(raw.users).length) continue; // an empty copy is no help
        recoveredFrom = f;
        console.warn(`⚠️  ${had ? DATA_FILE + ' could not be read' : 'There is no save file at ' + DATA_FILE}, so ${Object.keys(raw.users).length} accounts were loaded from the copy ${f} instead.`);
      }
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
    DB.stlOpen = raw.stlOpen === true;
    if (raw.xl && typeof raw.xl === 'object') DB.xl = { b: raw.xl.b && typeof raw.xl.b === 'object' ? raw.xl.b : {}, r: raw.xl.r && typeof raw.xl.r === 'object' ? raw.xl.r : {} };   // v16: the WORLDS leaderboards
    if (raw.winter && typeof raw.winter === 'object' && raw.winter.set === true) DB.winter = { mode: ['on', 'off', 'auto'].includes(raw.winter.mode) ? raw.winter.mode : WIN_ENV, day: Math.max(0, Math.min(25, Math.floor(Number(raw.winter.day) || 0))), set: true };   // an admin's choice is kept across restarts; until an admin chooses, the WINTER env var decides
  }
} catch (err) {
  console.warn('Starting with fresh data store:', err.message);
}

let saveTimer = null, lastMirror = 0, lastDailyDay = '';
function extraCopies(now) { // never fatal: these are extras on top of data.json and its .bak
  if (!Object.keys(DB.users).length) return; // an empty file must never replace a copy that has accounts in it
  try {
    const day = new Date(now).toISOString().slice(0, 10);
    if (day !== lastDailyDay) {
      fs.mkdirSync(BK_DIR, { recursive: true });
      fs.copyFileSync(DATA_FILE, path.join(BK_DIR, `data-${day}.json`));
      lastDailyDay = day;
      const olds = fs.readdirSync(BK_DIR).filter(x => DAILY_RE.test(x)).sort();
      while (olds.length > 14) { try { fs.unlinkSync(path.join(BK_DIR, olds.shift())); } catch (_) { break; } }
    }
  } catch (_) { /* a missing extra copy is not fatal */ }
  try {
    if (MIRROR_FILE && now - lastMirror > 300000) { fs.mkdirSync(path.dirname(MIRROR_FILE), { recursive: true }); fs.copyFileSync(DATA_FILE, MIRROR_FILE); lastMirror = now; }
  } catch (_) { /* the home folder may not be writable */ }
}
function saveNow() {
  try {
    const tmp = DATA_FILE + '.tmp';
    const now = Date.now();
    for (const h in DB.tokens) if (DB.tokens[h].exp < now) delete DB.tokens[h];
    fs.writeFileSync(tmp, JSON.stringify(DB));
    if (now - lastBak > 300000 && fs.existsSync(DATA_FILE)) { try { fs.copyFileSync(DATA_FILE, DATA_FILE + '.bak'); lastBak = now; } catch (_) { /* a missing backup is not fatal */ } }
    fs.renameSync(tmp, DATA_FILE);
    lastSaveAt = now;
    extraCopies(now);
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
function ownerCodeOK(code) {
  const a = crypto.createHash('sha256').update(String(code || '').slice(0, 64)).digest();
  const b = crypto.createHash('sha256').update(OWNER_CODE).digest();
  return crypto.timingSafeEqual(a, b);
}
function clampUser(u) {
  u.coins = clampN(u.coins, 0, 1e12);
  u.drapkins = clampN(u.drapkins, 0, 1e9);
  u.flakes = clampN(u.flakes, 0, 1e9);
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
    friends: u.friends, pending: u.pending, admin: u.admin, owner: Boolean(u.owner), lastDaily: u.lastDaily, streak: u.streak,
    wdmg: weaponDmg(u), pp: petPower(u), upg: upgCost(u),
    sk: SKILLS.filter(s => skillOK(u, s.id)).map(s => s.id),
    q: u.q, wheelOk: u.lastWheel !== today(), dailyOk: u.lastDaily !== today(), chOk: u.lastChallenge !== today(),
    title: titleOf(u), shopM: evMult('shop'), relics: u.relics, rl: u.rl, ach: u.ach, bd: u.bd, bk: u.bk, st: u.st,
    stl: { cash: Math.floor(u.stl ? u.stl.cash : 0), n: spCount(u), cps: Math.round(spCps(u) * 10) / 10, cap: u.stl ? u.stl.cap : SP.CAP0 },
    gal: u.gal, mods: calcMods(u), cls: u.cls, clsPicked: Boolean(u.clsPicked), cos: u.cos, look: u.look, inv: u.inv, lg: u.lg, boostXp: u.boostXp, boostCoin: u.boostCoin, played: u.played, dust: u.dust, mk: u.mk,
    fl: u.flakes, adv: u.adv.y === winYear() ? u.adv : { y: winYear(), d: [] }, ws: u.ws, soc: u.soc, arc: u.arc, sq: u.sq, xw: xwBrief(u)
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

// "Best pet? dog, cat, dragon" · "Best pet | dog | cat" · "Best boss: Slime, Ghost" · "Do you like winter?" (yes / no) · "dog or cat?" · "dog, cat, bird"
function parsePoll(body) {
  const b = String(body || '').replace(/\s+/g, ' ').trim();
  if (!b) return null;
  const split = t => t.split(/\s*(?:\||,|;|\/|\s+or\s+)\s*/i).map(x => x.replace(/^(?:[-•*]|\d+[.)])\s+/, '').replace(/[?!.]+$/, '').trim()).filter(Boolean);
  let q = '', opts = [], m;
  if (b.includes('|')) { const seg = b.split('|').map(x => x.trim()).filter(Boolean); q = seg[0]; opts = seg.slice(1); }
  else if ((m = b.match(/^(.*?[?？])\s*(.+)$/)) || (m = b.match(/^([^:：]{3,}):\s*(.+)$/))) { q = m[1].trim(); opts = split(m[2]); if (!/[?？]$/.test(q)) q += '?'; }
  else if (/[?？]$/.test(b)) {
    const parts = b.replace(/[?？]+$/, '').split(/\s+or\s+/i);
    if (parts.length >= 2 && parts.length <= 6 && parts.every(x => x.trim().split(' ').length <= 4)) { q = 'Which one?'; opts = parts; } else { q = b; opts = ['Yes', 'No']; }
  } else if (/\s+or\s+|,/i.test(b)) { q = 'Pick your favorite!'; opts = split(b); }
  else { q = b + '?'; opts = ['Yes', 'No']; }
  opts = [...new Set(opts.map(o => o.slice(0, 60)).filter(Boolean))].slice(0, 6);
  return opts.length >= 2 && q ? { question: q.slice(0, 140), options: opts } : null;
}
function pollText(title) {
  const p = serializePoll(); if (!p) return '';
  const best = Math.max(0, ...p.counts);
  return `${title}: "${p.question}" — ${p.total} vote${p.total === 1 ? '' : 's'}\n` + p.options.map((o, i) => `  ${best > 0 && p.counts[i] === best ? '🏆' : '  '} ${o}: ${p.counts[i]}${p.total ? ' (' + Math.round(p.counts[i] / p.total * 100) + '%)' : ''}`).join('\n');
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
    owner: Boolean(c.user.owner),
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
  let arcBack = 0;   // v13: a casino stake that was still in escrow (the server restarted in the middle of a game) goes back to the player
  { const a0 = arcUser(u); if (a0.esc > 0) { arcBack = a0.esc; editUser(u, x => { x.coins += arcBack; arcUser(x).esc = 0; }); } }
  if (arcBack) setTimeout(() => { if (c.user === u) c.send({ t: 'toast', text: `🎰 Your casino stake of ${arcBack} coins was given back.` }); }, 1500);

  c.send({
    t: 'welcome',
    me: profile(u),
    PETS, OP: OWN_PETS, WP: WIN_PETS, W: winState(), ADV: ADV_PUB, WSHOP: WIN_SHOP, SIEGE: SIEGE_WAVES, SKILLS, QUESTS, TIERS, EGGS, MACH: MACH_PUB, RELICS: RELICS.map(r => ({ id: r.id, n: r.n, e: r.e, rar: r.rar, d: r.d })),
    ACH: ACH.map(a => ({ id: a.id, n: a.n, d: a.d, c: a.c, dr: a.dr })),
    REALMS, AVATARS, MUT, DIFF, BLESS: BLESSINGS.map(b => ({ id: b.id, n: b.n, e: b.e, d: b.d })),
    ATK: Object.fromEntries(Object.entries(ATK).map(([k2, v]) => [k2, { l: v.l, par: Boolean(v.par), tele: v.tele, sh: v.shape || null }])),
    BOSSES: BOSSES.map(b => ({
      idx: b.idx, id: b.id, n: b.n, e: b.e, sub: b.sub, hp: b.hp, dmg: b.dmg, coin: b.coin, xp: b.xp,
      drop: b.drop, realm: b.realm, hue: b.hue, atk: b.atk, big: b.big, gal: b.gal ? 1 : 0, tier: b.tier || 0, adm: b.adm ? 1 : 0, win: b.win ? 1 : 0
    })),
    CAMP, WARPS, RISKS, GAL_JUMPS,
    ARC: arcPublic(),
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
  c.send(spInfoMsg());
  c.ppH = ''; c.ppAt = 0; setTimeout(() => ppSend(c, true), 4000); // the browser keeps a signed copy of this account
  c.send({ t: 'chathist', list: chatHist.slice(-40) });
  broadcastOnline();
  if (DB.motd) c.send({ t: 'bc', text: DB.motd, from: 'MOTD' });
  if (DB.news) c.send({ t: 'news', text: DB.news });
  if (u.admin) c.send({ t: 'cmdlist', list: cmdList(u) });
  if (k === OWNER && u.creator) toast(c, '👑 Welcome back, Creator! Full Admin & all pets/items unlocked.');
  else if (u.owner) toast(c, '👑 Welcome back, Owner! Every admin power and all ' + OWN_PETS.length + ' owner pets are yours.');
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
  if ((n === undefined || n > 0) && OWN_MAP[id] && !u.owner) return false;   // owner pets: owners only, whatever the source (egg, gift, command, trade ...)
  u.pets[id] = (u.pets[id] || 0) + (n || 1);
  if (u.pets[id] <= 0) {
    delete u.pets[id];
    delete u.sh[id];
    u.equip = u.equip.filter(x => x !== id);
  }
  return true;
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
  dragon: { n: 'Dragon Egg', e: '🐉', cost: 2500, cur: 'c', w: [10, 24, 30, 21, 10, 3.5, 1, 0.5], grp: 'dragon', d: 'Hatches only dragons: 20 kinds, from tiny hatchlings to the OG Dragon.' },
  // v13: the Kaboom Kitten Egg hatches only the 24 Kaboom Kittens
  kitten: { n: 'Kaboom Kitten Egg', e: '🧨', cost: 1200, cur: 'c', w: [32, 28, 19, 11, 5.5, 2.5, 1.7, 0.3], grp: 'kitten', d: 'Hatches only Kaboom Kittens: 24 explosive little cats, from Sparkle Whisker to the OG Kaboom Kitten.' },
  // v11 winter eggs: they hatch limited WINTER pets only, and only while the winter event is open (snowflakes = the winter currency)
  snow: { n: 'Snowball Egg', e: '⛄', cost: 700, cur: 'c', w: [38, 30, 18, 9, 3.5, 1, 0.45, 0.05], win: 1, d: 'Limited winter pets. Cheap, and a little bit of everything.' },
  ever: { n: 'Evergreen Egg', e: '🎄', cost: 90, cur: 'f', w: [0, 22, 34, 24, 13, 5, 1.8, 0.2], win: 1, d: 'Rare or better winter pets. Costs snowflakes.' },
  gift: { n: 'Gift Egg', e: '🎁', cost: 120, cur: 'd', w: [0, 0, 32, 32, 21, 10, 4.5, 0.5], win: 1, d: 'Epic or better winter pets. Costs drapkins.' },
  aurora: { n: 'Aurora Egg', e: '🌠', cost: 600, cur: 'f', w: [0, 0, 0, 34, 32, 22, 10, 2], win: 1, d: 'Legendary or better winter pets, and the best chance at a winter OG.' }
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
  let pool = E.win ? WIN_BY_TIER[TIERS[ti]] : BY_TIER[TIERS[ti]];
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
  kegg: { em: ['🧨', '🐱', '💥'], every: 12, gift: x => eggGift(x, 'kitten') },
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
const winPetPick = tiers => { const pool = WIN_PETS.filter(p => tiers.includes(p.tier)); return pick(pool.length ? pool : WIN_PETS); };
const winPetGift = (x, tiers) => { const p = winPetPick(tiers); addPet(x, p.id, 1); return p.e + ' ' + p.n; };
Object.assign(RAINS, {   // v11: winter rains
  flake: { em: ['❄️', '🌨️', '❄️'], every: 3, gift: x => { x.flakes += flx(8); } },
  wegg: { em: ['⛄', '🥚', '🎄'], every: 10, gift: x => eggGift(x, 'snow') },
  wpet: { em: ['⛄', '🎅', '🎁'], every: 25, gift: x => '⛄ Winter pet rain: ' + winPetGift(x, ['Common', 'Rare', 'Epic', 'Legendary']) },
  present: {
    em: ['🎁', '🎄', '🎁'], every: 12,
    gift: x => {
      const r = Math.random();
      if (r < 0.35) { const n = flx(20 + Math.floor(Math.random() * 30)); x.flakes += n; return '🎁 Present: ' + n + ' ❄️'; }
      if (r < 0.6) { const n = 300 * x.level + 1500; x.coins += n; return '🎁 Present: ' + n + ' coins'; }
      if (r < 0.8) return '🎁 Present: ' + eggGift(x, 'snow').replace('🥚 Egg rain: ', '');
      return '🎁 Present: ' + winPetGift(x, ['Rare', 'Epic', 'Legendary', 'Mythic']);
    }
  }
});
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
  if (c.sp) spLeave(c, true);
  if (c.wd) wdLeave(c, true);
  if (c.sq) sqLeave(c, true);
  if (c.xw) xwLeave(c, true);
  if (c.pen) { c.pen = null; }
  if (c.soc) socLeave(c, true);
  if (c.arc) arcLeave(c, true);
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
    teleMul: (o.teleMul || 1) * evMult('btele'), vamp: Boolean(o.vamp), adm: Boolean(b.adm), win: Boolean(b.win), spdMul: b.adm ? clampF(1 / Math.sqrt(b.rm || 1), 0.6, 1.5) : 1, mods: { dr: 0, dmg: 0 }, stun: 0, inv: 0, dodge: 0, parry: 0, barrier: 0,
    rage: 0, curse: 0, pois: 0, poisD: 0, burn: 0, burnD: 0, dotAcc: 0, dotT: 0, tele: null, ph: o.enrage ? 3 : 1, elite: Boolean(o.elite),
    x: 5.4, z: -1.6, conf: 0, orb: 1, orbT: 3
  };
}

function mkMinion(boss, team, o) {
  const hp = Math.max(30, Math.round((o && o.hp) || boss.max * 0.05));
  const dmg = Math.max(1, Math.round((o && o.dmg) || boss.dmg * 0.35));
  const emos = boss && boss.win ? ['⛄', '🧊', '🧝', '🎁'] : ['👹', '🦇', '🕷️', '👻', '🐛', '💀', '🧟'];
  return {
    id: 'min:' + (++roomSeq), kind: 'minion', name: boss && boss.win ? 'Snow Minion' : 'Minion', e: (o && o.e) || pick(emos), team, hp, max: hp, dmg,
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
  } else if (r.mode === 'winter') {
    // ❄️ SNOW SIEGE: 15 waves of snow minions, a winter boss on every third wave, Father Frostmas on the last. Everything is tuned to the fighter's real hit size and health, like the admin bosses.
    const w = r.wave, ps = r.units.filter(u => u.kind === 'player'), np = ps.length || 1;
    const hit = ps.reduce((t2, u) => t2 + (u.dmg + u.pp) * (1 + (u.mods.dmg || 0)), 0) / np;
    const hpv = ps.reduce((t2, u) => t2 + u.max, 0) / np;
    const isBoss = w % 3 === 0, sc = galStats(galBase(r), 0.5 + w * 0.4, 0);
    const n = isBoss ? Math.min(3, 1 + Math.floor(w / 6)) : Math.min(7, 3 + Math.floor(w / 3));
    for (let i = 0; i < n; i++) {
      const k = SIEGE_MIN[(w + i * 2) % SIEGE_MIN.length];
      const m = mkMinion({ hue: k.hue, teleMul: Math.max(0.7, 1 - w * 0.012), win: true }, 2, { hp: Math.max(40, hit * (4 + 0.9 * w) * k.hp) * ms.hp, dmg: Math.max(2, hpv * (0.012 + 0.001 * w) * k.dmg) * ms.dmg, e: k.e });
      m.name = k.n; m.rate = k.rate * ms.rate; enemies.push(m);
    }
    if (isBoss) {
      const bi = SIEGE_BOSSES(w / 3 - 1, r), bb = BOSSES[bi];
      enemies.unshift(mkBoss(bi, 2, {
        hp: Math.max(60, hit * (50 + 6 * w) * Math.min(bb.hm, 3)) * ms.hp, dmg: Math.max(3, hpv * (0.04 + 0.002 * w) * bb.dm) * ms.dmg,
        rateMul: sc.rate * bb.rm * ms.rate, teleMul: Math.max(0.75, bb.tm) * (1 - w * 0.006), vamp: bb.vamp || ms.vamp, enrage: bb.enrage || ms.enrage
      }));
      r.bossIdx = bi;
      r.sc = { coin: sc.coin * 0.4, xp: sc.xp * 0.4 };
    }
    r.realm = 14;
    r.title = isBoss ? `❄️ Snow Siege — Wave ${w}/${SIEGE_WAVES}: ${BOSSES[r.bossIdx].e} ${BOSSES[r.bossIdx].n}` : `❄️ Snow Siege — Wave ${w}/${SIEGE_WAVES}`;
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
  for (const cn of conns) if (cn && cn.sp) spLeave(cn, true);
  for (const cn of conns) if (cn && cn.wd) wdLeave(cn, true);
  for (const cn of conns) if (cn && cn.user) tradeDrop(cn, `${cn.user.name} was pulled into a battle — trade cancelled.`);
  o = o || {};
  const r = baseRoom(mode, o.title || '', { diff: o.diff || 0, mods: o.mods || [], bossIdx: o.bossIdx || 0, rushList: o.rushList || null, gal: o.gal || null, base: o.base != null ? o.base : null });
  r.floor = (mode === 'tower' || mode === 'rush') ? (mode === 'tower' ? 1 : 0) : 0;
  r.wave = mode === 'horde' || mode === 'winter' ? 1 : 0;
  for (const c of conns) r.units.push(mkPlayerUnit(c, 1, r));
  if (mode === 'galaxy' && r.gal && r.gal.next) for (const pu of r.units) if (pu.kind === 'player') applyBlessing(pu, r.gal.next.bless);
  rooms.set(r.id, r);
  for (const c of conns) { c.room = r; c.queue = null; }
  spawnEncounter(r);
  return r;
}

function startPvp(mode, p1, p2) {
  if (p1 && p1.sp) spLeave(p1, true);
  if (p2 && p2.sp) spLeave(p2, true);
  if (p1 && p1.wd) wdLeave(p1, true);
  if (p2 && p2.wd) wdLeave(p2, true);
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
    if (b.win) { const wp = winBossPet(b); editUser(u, x => addPet(x, wp.id, 1)); unit.acc.pets.push(wp.id); continue; }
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
  if (b.win) {   // v11: winter bosses pay snowflakes too
    const fl = flx(Math.round((8 + 5 * b.at) * (1 + r.diff * 0.5) * (o.flk || 1)));
    editUser(u, x => { x.flakes += fl; x.ws.boss += 1; });
    unit.acc.flakes = (unit.acc.flakes || 0) + fl;
  }
  if (flawless) unit.acc.flawless = true;
}
// the limited winter pet a winter boss drops: its own rarity most of the time, a better one now and then (the last bosses can drop a winter OG)
function winBossPet(b) {
  const T = b.at >= 9 ? ['Divine', 'Secret', 'OG'] : b.at >= 8 ? ['Mythic', 'Divine', 'Secret'] : b.at >= 6 ? ['Legendary', 'Mythic', 'Divine'] : b.at >= 4 ? ['Epic', 'Legendary', 'Mythic'] : ['Rare', 'Epic', 'Legendary'];
  const r0 = Math.random(), luck = evMult('luck');
  const tier = T[r0 < 0.72 / Math.sqrt(luck) ? 0 : r0 < 0.95 ? 1 : 2];
  const og = b.at >= 9 && Math.random() < 0.03 * luck;
  return winPetPick([og ? 'OG' : tier]);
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
  if (r.mode === 'winter') {
    const w = r.wave, isBoss = w % 3 === 0, last = w >= SIEGE_WAVES, sc = galStats(galBase(r), 0.5 + w * 0.4, 0);
    for (const u of live) {
      payout(u, sc.coin * 0.1 * (isBoss ? 3 : 1), sc.xp * 0.1 * (isBoss ? 3 : 1));
      const fl = flx(Math.round((3 + w * 1.2) * (isBoss ? 3 : 1)));
      editUser(u.conn.user, x => { x.flakes += fl; if (w > x.ws.best) x.ws.best = w; });
      u.acc.flakes = (u.acc.flakes || 0) + fl;
      u.hp = Math.min(u.max, u.hp + u.max * 0.25);
      if (isBoss) bossReward(r, u, r.bossIdx, { mult: 0.6, flk: 0.6, dropMul: 0.7, coin: r.sc ? r.sc.coin : null, xp: r.sc ? r.sc.xp : null });
    }
    if (last) {   // THE SIEGE IS BROKEN
      for (const u of live) {
        const bonus = flx(150);
        editUser(u.conn.user, x => {
          x.ws.wins += 1; x.flakes += bonus; x.q.kills += 1;
          if (!x.cos.hat_siegehelm) { x.cos.hat_siegehelm = 1; if (!x.look.hat) x.look.hat = 'hat_siegehelm'; (u.acc.cos = u.acc.cos || []).push('hat_siegehelm'); }
          const egg = rollEgg('aurora'); addPet(x, egg.p.id, 1); if (egg.shiny) x.sh[egg.p.id] = true; x.q.eggs += 1; x.st.eggs += 1; u.acc.pets.push(egg.p.id);
        });
        u.acc.flakes = (u.acc.flakes || 0) + bonus; u.acc.siege = true;
      }
      return finishRoom(r, 1);
    }
    r.wave += 1;
    if (w % 2 === 0) {   // every second wave: pick a blessing, like in the Tower
      const opts = new Map();
      for (const u of live) {
        const o2 = [];
        while (o2.length < 3) { const bl = pick(BLESSINGS); if (!o2.includes(bl.id)) o2.push(bl.id); }
        opts.set(u.id, o2);
        u.conn.send({ t: 'pause', k: 'pick', sec: 18, floor: w, text: 'Wave ' + w + ' cleared!', opts: o2.map(id => ({ id, n: BL[id].n, e: BL[id].e, d: BL[id].d })) });
      }
      r.pause = { type: 'pick', t: 18, opts, chosen: new Set() };
    } else {
      r.pause = { type: 'wait', t: 2.2 };
      for (const u of live) u.conn.send({ t: 'pause', k: 'wait', sec: 2.2, text: 'Wave ' + w + ' cleared', sub: 'Wave ' + r.wave + ' incoming' });
    }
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
    else if (r.mode === 'winter') msg = win ? '🎄 THE SIEGE IS BROKEN! Father Frostmas is beaten.' : `❄️ The siege held at wave ${r.wave}. Best: ${u.conn.user.ws.best}/${SIEGE_WAVES}`;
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


/* ============================ PENALTY SHOOTOUT vs SOCCER LEGENDS ============================
   v12: you aim ANYWHERE in the goal (aim x / y), pick the power (a moving meter) and a curve; the keeper reads you according to how strong you are,
   and when YOU keep goal the legend's body language gives a "tell" (not always true). Everything is decided here; the 3D client replays exactly what
   happened. Old clients (dir 0-2 + high / low) still work. Goal coordinates: x -1..1 = post to post (7.32 m), y 0..1 = grass to crossbar (2.44 m). */
const PEN_ZX = [-0.7, 0, 0.7];
const penZone = x => (x < -0.34 ? 0 : x > 0.34 ? 2 : 1);
const gauss = () => { let s = 0; for (let i = 0; i < 4; i++) s += Math.random(); return (s - 2) * 1.2247; };   // roughly N(0, 1)
// The stronger your hero, the sharper the legend plays: keeper reads and shot accuracy scale with your power.
function penSkill(u, L) {
  const pow = weaponDmg(u) + petPower(u);
  return clampF(0.30 + 0.1 * Math.log10(1 + pow / 40) + 0.0035 * Math.min(u.level, 150) + 0.03 * (u.stars || 0) + L.base, 0.3, 0.93);
}
function penView(P) {
  const nx = P.phase === 'save' && !P.over ? P.next : null;
  return {
    t: 'pen', i: P.i, legend: { id: P.L.id, n: P.L.n, e: P.L.e, sub: P.L.sub, kit: P.L.kit }, round: P.round, you: P.score[0], opp: P.score[1], phase: P.phase,
    skill: Math.round(P.skill * 100), last: P.last, log: P.log.slice(-10), over: P.over, win: P.win, rew: P.rew, sd: P.round > 5, kicks: P.kicks,
    tell: nx ? nx.tell : 0, th: nx ? nx.th : 0, pwr: nx ? Math.round(nx.pw * 100) / 100 : 0, streak: P.streak, st: P.stats, seq: P.seq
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
  const u = c.user, L = P.L, li = LEGENDS.indexOf(L), S = P.stats;
  const base = Math.round(1200 * Math.pow(1.9, li) * (0.6 + P.skill));
  const bonus = Math.round(base * 0.04 * (S.tops + S.perfect) + base * 0.02 * S.saves + (P.win ? base * 0.06 * Math.max(0, P.best - 1) : 0));
  const rew = { coins: (P.win ? base : Math.round(base * 0.15)) + bonus, xp: P.win ? Math.round(base * 0.5) : 30, drap: P.win ? drapx(4 + li * 3) : 0, bonus };
  editUser(u, x => {
    x.coins += rew.coins; x.drapkins += rew.drap; addXp(x, rew.xp);
    socUser(x); x.soc.pen += 1; if (P.win) x.soc.pw += 1; x.soc.g += S.goals; x.soc.sv += S.saves; x.soc.top += S.tops; x.soc.st = Math.max(x.soc.st, P.best);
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
  P.seq += 1;
  const e = penCheckEnd(P);
  if (e) return penFinish(c, P, e);
  c.send(penView(P));
}
// the next shot of the legend (rolled when the phase starts, so the tell and the result always agree)
function penOppShot(P) {
  const sk = P.skill, hist = P.dives, L = P.L;
  let zone;
  if (Math.random() < sk * 0.8) { const min = Math.min(...hist); zone = pick([0, 1, 2].filter(d => hist[d] === min)); } else zone = Math.floor(Math.random() * 3);
  const hi = Math.random() < 0.45;
  const ax = zone === 0 ? -(0.52 + 0.42 * Math.random()) : zone === 2 ? 0.52 + 0.42 * Math.random() : (Math.random() - 0.5) * 0.5;
  const ay = hi ? 0.6 + 0.34 * Math.random() : 0.1 + 0.34 * Math.random();
  const pw = clampF(0.58 + 0.28 * Math.random() + L.base * 0.9, 0.4, 0.97);
  const trueTell = clampF(0.8 - 0.55 * sk, 0.22, 0.7);
  const tell = Math.random() < trueTell ? zone - 1 : pick([-1, 0, 1].filter(d => d !== zone - 1));
  const th = Math.random() < trueTell ? (hi ? 1 : -1) : (Math.random() < 0.5 ? 1 : -1);
  const mr = Math.random();
  const miss = mr < 0.035 + 0.07 * (1 - sk) ? (Math.random() < 0.5 ? 'wide' : 'over') : mr < 0.07 + 0.07 * (1 - sk) ? 'post' : '';
  return { ax, ay, pw, cv: (Math.random() - 0.5) * 0.7, tell, th, miss, postIn: Math.random() < 0.35 };
}
// YOUR kick against the legend's keeper
function penShot(P, m) {
  const sk = P.skill;
  let ax, ay;
  if (Number.isFinite(Number(m.ax))) { ax = clampF(Number(m.ax), -1.6, 1.6); ay = clampF(Number(m.ay), -0.25, 1.6); }
  else { const dir = clampN(m.dir, 0, 2); ax = PEN_ZX[dir] * 1.1; ay = m.h ? 0.78 : 0.28; }
  const pw = clampF(Number(m.pow) || 0, 0, 1), cv = clampF(Number(m.cv) || 0, -1, 1);
  const pressure = (P.round > 5 || (P.kicks[0] >= 4 && P.score[0] <= P.score[1])) ? 1.18 : 1;       // sudden death and last kicks shake the hand a little
  const wild = pw > 0.9 ? (pw - 0.9) * 10 : 0;                                                      // 0..1 above the sweet spot of the meter
  const sg = (0.04 + 0.28 * wild * wild + 0.045 * Math.abs(cv) + (pw < 0.3 ? 0.04 : 0)) * pressure;
  const bx = ax + gauss() * sg, by = clampF(ay + gauss() * sg * 0.8, 0.02, 2);
  const read = Math.random() < sk * 0.82;
  let kx, ky;
  if (read) { const e = 0.2 * (1 - sk) + 0.08; kx = bx + gauss() * e * 1.2; ky = by + gauss() * e; }
  else { kx = Math.random() * 1.7 - 0.85; ky = 0.12 + Math.random() * 0.7; }
  kx = clampF(kx, -0.95, 0.95); ky = clampF(ky, 0.05, 0.9);
  const tb = Math.abs(bx) > 0.74 && by > 0.66;                                                      // the top bins: very hard to save
  const rx = (0.3 + 0.22 * sk) * (pw < 0.32 ? 1.5 : pw > 0.8 ? 0.9 : 1) * (tb ? 0.55 : 1), ry = (0.38 + 0.15 * sk) * (tb ? 0.6 : 1);
  let res, goal = false;
  if (by > 1.08) res = 'over';
  else if (Math.abs(bx) > 1.07) res = 'wide';
  else if (Math.abs(bx) > 0.965 || by > 0.95) { res = Math.abs(bx) > 0.965 ? 'post' : 'bar'; goal = Math.random() < 0.38; }
  else { const sv = Math.abs(kx - bx) < rx && Math.abs(ky - by) < ry && Math.random() < 0.97 - 0.2 * Math.max(0, pw - 0.55); res = sv ? 'save' : 'goal'; goal = !sv; }
  const perfect = goal && res === 'goal' && pw >= 0.66 && pw <= 0.9;
  P.kicks[0] += 1; P.stats.shots += 1;
  if (goal) { P.score[0] += 1; P.stats.goals += 1; P.streak += 1; P.best = Math.max(P.best, P.streak); if (tb && res === 'goal') P.stats.tops += 1; if (perfect) P.stats.perfect += 1; } else P.streak = 0;
  if (res === 'save') P.stats.savedBy += 1;
  P.last = { who: 'you', dir: penZone(bx), h: by > 0.55 ? 1 : 0, kdir: penZone(kx), goal, saved: res === 'save', miss: res === 'over' || res === 'wide' || ((res === 'post' || res === 'bar') && !goal), res, bx: r2(bx), by: r2(by), kx: r2(kx), ky: r2(ky), pw: r2(pw), cv: r2(cv), tb, pf: perfect };
  P.log.push(goal ? (res === 'goal' ? (tb ? '⚽ TOP BINS!' : '⚽ GOAL!') : '⚽ OFF THE WOODWORK AND IN!') : res === 'save' ? '🧤 Saved by ' + P.L.n : res === 'post' || res === 'bar' ? '🥅 Hit the ' + (res === 'post' ? 'post' : 'bar') + '!' : '💨 ' + (res === 'over' ? 'Over the bar!' : 'Wide!'));
  P.phase = 'save';
  P.next = penOppShot(P);
  return penKickDone(P.c, P);
}
// the legend's kick: YOU dive
function penDive(P, m) {
  const sk = P.skill, nx = P.next || penOppShot(P);
  let dx, dy;
  if (Number.isFinite(Number(m.dx))) { dx = clampF(Number(m.dx), -1.2, 1.2); dy = clampF(Number(m.dy), 0, 1.2); }
  else { dx = PEN_ZX[clampN(m.dir, 0, 2)] * 1.1; dy = 0.42; }
  P.dives[penZone(dx)] += 1;
  const reach = Math.abs(dx - nx.ax) < 0.52 && Math.abs(dy - nx.ay) < 0.58;
  let res, goal = false;
  if (nx.miss === 'wide' || nx.miss === 'over') res = nx.miss;
  else if (nx.miss === 'post') { res = Math.random() < 0.5 ? 'post' : 'bar'; goal = nx.postIn; }
  else { const sv = reach && Math.random() < clampF(0.9 - 0.55 * sk, 0.28, 0.82); res = sv ? 'save' : 'goal'; goal = !sv; }
  P.kicks[1] += 1;
  if (goal) P.score[1] += 1;
  if (res === 'save') P.stats.saves += 1;
  P.last = { who: 'opp', dir: penZone(nx.ax), h: nx.ay > 0.55 ? 1 : 0, kdir: penZone(dx), goal, saved: res === 'save', miss: res === 'over' || res === 'wide' || ((res === 'post' || res === 'bar') && !goal), res, bx: r2(nx.ax), by: r2(nx.ay), kx: r2(dx), ky: r2(dy), pw: r2(nx.pw), cv: r2(nx.cv) };
  P.log.push(goal ? '😬 ' + P.L.n + ' scores!' : res === 'save' ? '🧤 YOU SAVED IT!' : res === 'post' || res === 'bar' ? '🥅 It hits the ' + (res === 'post' ? 'post' : 'bar') + '!' : '🎉 ' + P.L.n + ' missed!');
  P.round = P.kicks[1] + 1;
  P.phase = 'shoot'; P.next = null;
  return penKickDone(P.c, P);
}
function penHandler(c, m) {
  const P = c.pen;
  if (m.a === 'quit') { if (P) c.pen = null; return; }          // the player closed the shootout screen
  if (!P || P.over) return;
  if (P.phase === 'shoot' && m.a === 'shoot') return penShot(P, m);
  if (P.phase === 'save' && m.a === 'dive') return penDive(P, m);
}
function startPen(c, li) {
  const u = c.user, i = clampN(li, 0, LEGENDS.length - 1), L = LEGENDS[i];
  if (i > 0 && !u.lg[LEGENDS[i - 1].id] && !u.admin) return toast(c, `Beat ${LEGENDS[i - 1].n} first!`);
  leaveAll(c);
  c.pen = { c, i, L, skill: penSkill(u, L), round: 1, score: [0, 0], kicks: [0, 0], phase: 'shoot', last: null, log: [`🏟️ ${L.n} steps up. Shootout!`], dives: [0, 0, 0], over: false, next: null, streak: 0, best: 0, seq: 0, stats: { goals: 0, saves: 0, tops: 0, perfect: 0, shots: 0, savedBy: 0 } };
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
      return c.send({ t: 'err', code: 'nouser', text: `There is no player called "${typed.slice(0, 16)}" on this server. Check the spelling, or tap NEW PLAYER to make it.` + (bootFresh && process.uptime() < 7 * 86400 ? ' This server started with an empty save file, so if you had an account here before it can be restored: tap RESTORE below.' : ''), fresh: bootFresh });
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
    if (!u) return c.send({ t: 'err', text: '', silent: true, fresh: bootFresh && process.uptime() < 7 * 86400 });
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
    if (E.win && !winOpen()) return toast(c, '❄️ The winter event is closed right now. Winter eggs come back with the next winter!', 'bad');
    const each = Math.max(1, Math.ceil(E.cost * evMult('shop')));
    const total = each * n;
    const cur = E.cur === 'd' ? 'drapkins' : E.cur === 'f' ? 'flakes' : 'coins';
    if (u[cur] < total) return toast(c, 'Not enough ' + (cur === 'flakes' ? 'snowflakes' : cur));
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
    const cat = ['level', 'kills', 'tower', 'horde', 'pvp', 'siege'].includes(m.cat) ? m.cat : 'level';
    const score = {
      level: u => (u.stars * 1000 + u.level) * 1e6 + u.kills,
      kills: u => u.kills,
      tower: u => u.tb,
      horde: u => u.hb,
      siege: u => u.ws.best * 1e3 + u.ws.wins,
      pvp: u => u.mmr * 1e3 + u.wins
    }[cat];
    const top = Object.values(DB.users).sort((a, b) => score(b) - score(a)).slice(0, 25).map(u => ({
      name: u.name, av: u.av, level: u.level, stars: u.stars, kills: u.kills, wins: u.wins, tb: u.tb, hb: u.hb, sb: u.ws.best, sw: u.ws.wins, mmr: u.mmr, admin: u.admin, title: titleOf(u)
    }));
    c.send({ t: 'ranks', cat, list: top });
  },

  queue(c, m) {
    const u = c.user;
    if (c.sp && m.k !== 'coopgo') spLeave(c, true);
    if (c.wd && m.k !== 'coopgo') wdLeave(c, true);
    if (c.sq && m.k !== 'coopgo') sqLeave(c, true);
    if (c.xw && m.k !== 'coopgo') xwLeave(c, true);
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
    } else if (m.k === 'winter') {
      if (!winOpen()) return toast(c, '❄️ Snow Siege opens with the winter event.', 'bad');
      startRoom('winter', [c], { diff: 0 });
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
    if (it.cur === 'f') {
      if (!winOpen()) return toast(c, '❄️ The winter shop is closed right now.', 'bad');
      if (u.flakes < pr) return toast(c, 'Not enough snowflakes');
      editUser(u, x => { x.flakes -= pr; x.cos[it.id] = 1; x.look[it.slot] = it.id; });
    } else if (it.cur === 'd') { if (u.drapkins < pr) return toast(c, 'Not enough drapkins'); editUser(u, x => { x.drapkins -= pr; x.cos[it.id] = 1; x.look[it.slot] = it.id; }); }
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
    const fk = key(u.name) + '|' + c.ip;
    const f = codeFails.get(fk) || { n: 0, until: 0 };
    if (Date.now() < f.until) return toast(c, 'Too many wrong codes. Try again later.');
    if (ownerCodeOK(m.code)) { // the OWNER code: everything an admin has, plus the owner pets and the owner powers (works for admins too)
      codeFails.delete(fk);
      if (u.owner) return toast(c, 'You are already an owner');
      editUser(u, x => { grantOwner(x); });
      console.log(`[owner] ${u.name} became an owner (${c.ip})`);
      toast(c, `👑 OWNER unlocked! Every admin power, all ${OWN_PETS.length} owner-only pets, and you can ban anyone.`, 'good');
      c.send({ t: 'cmdlist', list: cmdList(u) });
      broadcastOnline();
    } else if (u.admin) {
      if (codeOK(m.code)) toast(c, 'You are already an admin');
      else { f.n += 1; if (f.n >= 5) { f.until = Date.now() + 600000; f.n = 0; } codeFails.set(fk, f); toast(c, 'Wrong code'); }
    } else if (codeOK(m.code)) {
      codeFails.delete(fk);
      editUser(u, x => { grantAll(x); });
      toast(c, '🛡️ Admin + All Pets & Items unlocked!', 'good');
      c.send({ t: 'cmdlist', list: cmdList(u) });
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
    c.send({ t: 'clog', text: runLine(c, line, true) });
  }
};

H.pen = penHandler;

/* ============================ SIMPLE ADMIN: JUST TYPE IT (v10) ============================
   runLine finds the command even when it is typed with spaces ("happy hour 30", "sp summon dog"), and when there is no such
   command it tries plain phrases ("give me 1000 coins", "announce hello", "Best pet? dog, cat, dragon", "open steal a pet"). */
const normCmd = n => String(n).toLowerCase().replace(/[\s_\-]+/g, '');
let NORMMAP = null;
function normMap() { if (!NORMMAP || NORMMAP.n !== Object.keys(CM).length) { NORMMAP = { n: Object.keys(CM).length, m: Object.create(null) }; for (const k of Object.keys(CM)) if (!NORMMAP.m[normCmd(k)]) NORMMAP.m[normCmd(k)] = k; for (const k of Object.keys(EVENTS)) if (!NORMMAP.m[normCmd(k)]) NORMMAP.m[normCmd(k)] = k; } return NORMMAP.m; }
const AMT = /^(\d[\d,_]*(?:\.\d+)?)([kmb]?)$/i;
const amt = w => { const m = String(w || '').match(AMT); if (!m) return null; return Math.round(Number(m[1].replace(/[,_]/g, '')) * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase()] || 1)); };
function smartGive(c, L) {
  const m0 = L.match(/^(?:please\s+)?(?:give|send|add|grant|gift|hand)\s+(.+)$/i); if (!m0) return null;
  let body = m0[1].trim(), who = '', mm;
  if ((mm = body.match(/^(.*?)\s+to\s+(@?\S+(?:\s+players)?)$/i))) { body = mm[1]; who = mm[2]; }
  else { const t0 = body.split(' ')[0]; if (!AMT.test(t0) && !/^(a|an|the|some|one)$/i.test(t0) && !/^(coins?|money|gold|drapkins?|pumpkins?|dust|cash|xp|exp|levels?)$/i.test(t0)) { who = t0; body = body.slice(t0.length).trim(); } }
  who = who.replace(/^@/, '').replace(/\s+players$/i, '');
  const everyone = /^(everyone|everybody|all|all online|the server|server|players)$/i.test(who);
  const me = !who || /^(me|myself|i|self)$/i.test(who);
  if (body.startsWith('players ')) body = body.slice(8);
  const words = body.split(/\s+/).filter(w => !/^(a|an|the|some|one|of)$/i.test(w));
  let n = null; const rest = [];
  for (const w of words) { if (n === null && amt(w) !== null) n = amt(w); else rest.push(w); }
  const thing = rest.join(' ').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  if (!thing) return null;
  const target = me ? c.user.name : who;
  if (!everyone && !me && !userArg(who)) return [`!I cannot find a player called "${who}". Type  who  to see who is online.`];
  const user = everyone ? 'all' : target;
  const f = (cmdAll, cmdOne, def) => everyone ? `${cmdAll} ${n === null ? def : n}` : `${cmdOne} ${user} ${n === null ? def : n}`;
  if (/^(coins?|money|gold)$/.test(thing)) return [f('giveall', 'addcoins', 1000)];
  if (/^(drapkins?|pumpkins?)$/.test(thing)) return [f('drapkinsall', 'adddrapkins', 100)];
  if (/^dust$/.test(thing)) return [f('dustall', 'dust', 100)];
  if (/^(snowflakes?|flakes?)$/.test(thing)) return [`flakes ${everyone ? 'all' : user} ${n === null ? 100 : n}`];
  if (/^(xp|exp)$/.test(thing)) return everyone ? ['!XP cannot be given to everyone at once. Give it to one player.'] : [`addxp ${user} ${n === null ? 1000 : n}`];
  if (/^levels?$/.test(thing)) return everyone ? ['levelsall ' + (n === null ? 1 : n)] : [`addlevel ${user} ${n === null ? 1 : n}`];
  if (/^cash$/.test(thing)) return [`sp_give ${everyone ? 'all' : me ? 'me' : user} cash ${n === null ? 100000 : n}`];
  const pet = petArg(thing.replace(/\s+/g, '')) || petArg(thing.replace(/\s+/g, '_')) || petArg(thing.replace(/s$/, ''));
  if (pet) return [`givepet ${user} ${pet.id} ${n === null ? 1 : Math.min(99, n)}`];
  return [`!I do not know what "${thing}" is. Try coins, drapkins, dust, cash or a pet name like dragon.`];
}
const SMART_RULES = [
  [/^(?:announce|announcement|shout|yell|tell (?:everyone|everybody|all|the server)|say to everyone)\s*[:,-]?\s+(.+)$/i, m => ['announce ' + m[1]]],
  [/^(?:steal\s*a?\s*pet|stealapet)(?:\s*mode)?\s*(on|off|open|close|yes|no|start|stop)?$/i, m => ['steal ' + (m[1] || '')]],
  [/^(open|close|start|stop|enable|disable|activate|turn on|turn off)\s+(?:the\s+)?steal\s*a?\s*pet(?:\s*mode)?$/i, m => ['steal ' + m[1].replace(/^turn\s+/, '')]],
  [/^turn\s+(on|off)\s+(?:the\s+)?steal\s*a?\s*pet(?:\s*mode)?$/i, m => ['steal ' + m[1]]],
  [/^(?:turn\s+)?(on|off)\s+(?:the\s+)?(?:winter|christmas|xmas)(?:\s+(?:event|mode|wonderland))?$/i, m => ['winter ' + m[1]]],
  [/^(open|close|start|stop|enable|disable|activate)\s+(?:the\s+)?(?:winter|christmas|xmas)(?:\s+(?:event|mode|wonderland))?$/i, m => ['winter ' + m[1]]],
  [/^(?:winter|christmas|xmas)(?:\s+(?:event|mode|wonderland))?\s+(on|off|open|close|auto|start|stop)$/i, m => ['winter ' + m[1]]],
  [/^(?:make\s+it\s+)?snow(?:ing)?(?:\s+for)?(?:\s+(\d+))?(?:\s*min\w*)?$/i, m => ['snow ' + (m[1] || '')]],
  [/^(?:please\s+)?(?:give|send|add|grant|gift|hand)\s+.+$/i, (m, L, c) => smartGive(c, L)],
  [/^(?:end|stop|clear|cancel|finish)\s+(?:all|everything|events?|the events?)$/i, () => ['endevent', 'sp_end all']],
  [/^who(?:'s| is)?(?:\s+(?:online|here|playing|on))?\??$/i, () => ['who']],
  [/^(?:help|\?|examples?|what can i (?:do|type)|how do i.*)$/i, () => ['help']],
  [/^[^?]{2,}[?？]\s*[^?\s][^?]*$/, (m, L) => { const p = parsePoll(L); return p && p.options.length >= 2 ? ['poll ' + L] : null; }]   // "Best pet? dog, cat, dragon" is a poll
];
function smartLine(c, line) {
  const L = String(line || '').replace(/\s+/g, ' ').trim();
  for (const [re, fn] of SMART_RULES) { const m = L.match(re); if (m) { const out = fn(m, L, c); if (out && out.length) return out; } }
  return null;
}
function runLine(c, line, smart) { // → the text the console prints
  const parts = String(line).split(/\s+/), nm = (parts[0] || '').toLowerCase();
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  let fn = own(CM, nm) ? CM[nm] : null, args = parts.slice(1), cname = nm;
  if (!fn && own(EVENTS, nm)) fn = key(args[0] || '') === 'off' ? CM['stop_' + nm] : CM['ev_' + nm];   // an event's bare id (x10coins, godhour, ...) runs it; "<id> off" stops it
  if (!fn) { // "happy hour 30", "sp summon dog": the first two or three words stuck together
    const NM = normMap();
    for (let k = Math.min(3, parts.length); k >= 1 && !fn; k--) {
      const hit = NM[normCmd(parts.slice(0, k).join(''))];
      if (hit) { args = parts.slice(k); cname = hit; if (own(CM, hit)) fn = CM[hit]; else if (own(EVENTS, hit)) fn = key(args[0] || '') === 'off' ? CM['stop_' + hit] : CM['ev_' + hit]; }
    }
  }
  if (!fn && smart) { const alt = smartLine(c, line); if (alt) return alt.map(l => l[0] === '!' ? l.slice(1) : runLine(c, l, false)).join('\n'); }   // a line that starts with ! is just a message
  if (!fn) { const sug = suggestCmds(nm.replace(/[^a-z0-9_]/g, '')); return `I did not understand "${String(line).slice(0, 60)}".` + (sug.length ? ' Did you mean: ' + sug.join(', ') + ' ?' : '') + '\nTry:  poll Best pet? dog, cat, dragon   ·   give me 1000 coins   ·   announce hello   ·   steal on\nType  help  for examples or  cmds <word>  to search all ' + Object.keys(CM).length + ' commands.'; }
  if (REMOVAL_RE.test(cname)) { const tu = args[0] ? userArg(args[0]) : null; if (shielded(c, tu)) return SHIELD_MSG(tu); }   // an owner's pets and relics cannot be taken
  const snaps = ownerSnap(c.user);   // ... and whatever a command (takepetall, a reset ...) did to an owner by accident is undone
  let out;
  try { out = String(fn(c, args, line)); } catch (err) { console.error('console command failed:', line, err && err.stack || err); out = '⚠️ That did not work: ' + (err && err.message || 'unknown problem'); }
  const kept = snaps.length ? ownerRestore(snaps) : [];
  if (kept.length) out += `\n🛡️ Owner inventories are protected: ${kept.join(', ')} kept everything.`;
  return out;
}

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

/* ============================ v12: STADIUM — arcade soccer matches ============================
   Real-time 1v1 .. 4v4 soccer on a walled 3D pitch. Humans and bots share it: bots fill every empty place and give it up the moment a human joins.
     · Move with the stick / WASD, sprint with stamina, KICK (hold to charge, the power is the charge) and a DASH tackle that knocks a rival down.
     · Power-ups spawn on the grass: speed boots, a ball magnet, a freeze wave, a rocket shot and a giant mode.
     · 3 minutes, then a golden-goal overtime. Admins can throw chaos at a match (moon gravity, giant ball, huge goals, multi-ball, golden goals ...).
   The server decides everything (movement, ball, goals); the client predicts only its own running and draws the rest from snapshots (20 per second).
   Team 0 (blue) defends the goal at -x and attacks +x; team 1 (red) the other way round. A heading f means the direction (sin f, cos f) on the (x, z) plane. */
const SC = {
  L: 28, W: 17, GW: 4.2, GH: 2.9, GD: 3.6, BR: 0.62, PR: 0.9, G: 22, REST: 0.6, FRIC: 2.7,
  SPD: 8.6, SPR: 12.2, ACC: 52, KR: 2.0, KCD: 0.36, DASH: 0.36, DV: 19.5, DCD: 2.2, SDR: 36, SRG: 17,
  TIME: 180, OT: 45, CEL: 4.6, CNT: 3.4, END: 15
};
const SC_KO = { 1: [[-7, 0]], 2: [[-15, 0], [-6, 0]], 3: [[-24.5, 0], [-13, 0], [-5.5, 2.4]], 4: [[-24.5, 0], [-13, -5.5], [-5.5, 5], [-5.5, -5]] };   // kick-off spots of team 0 (team 1 is mirrored)
const SC_ROLE = { 1: ['att'], 2: ['def', 'att'], 3: ['gk', 'def', 'att'], 4: ['gk', 'def', 'att', 'att'] };
const SC_PU = ['speed', 'magnet', 'freeze', 'rocket', 'giant'];
const SC_BOTN = ['Bolt', 'Pixel', 'Turbo', 'Zap', 'Rocket', 'Comet', 'Dash', 'Nova', 'Blitz', 'Echo', 'Flare', 'Spike', 'Miko', 'Juno', 'Kiko', 'Rex', 'Tank', 'Ace', 'Sky', 'Max'];
// admin chaos: id -> [label, seconds]
const SOC_FX = {
  lowgrav: ['🌙 MOON GRAVITY', 25], bigball: ['🏀 GIANT BALL', 25], hugegoals: ['🥅 HUGE GOALS', 25], tinygoals: ['🤏 TINY GOALS', 25], turbo: ['⚡ TURBO MODE', 25],
  slowmo: ['🐌 SLOW MOTION', 18], bounce: ['🎾 SUPER BOUNCY BALL', 25], golden: ['🏆 GOLDEN GOALS (worth 3)', 30], giants: ['🦣 EVERYBODY IS A GIANT', 25], multiball: ['⚽ MULTI-BALL', 25], powerrain: ['🎁 POWER-UP RAIN', 1]
};
const socRooms = new Map();
let socSeq = 0;
const socFx = (r, id) => (r.fx[id] || 0) > Date.now();
const socGW = r => SC.GW * (socFx(r, 'hugegoals') ? 1.8 : socFx(r, 'tinygoals') ? 0.55 : 1);
const socBR = r => SC.BR * (socFx(r, 'bigball') ? 1.9 : 1);
const socDir = a => [Math.sin(a), Math.cos(a)];
const socAng = (x, z) => Math.atan2(x, z);
const socTurn = (a, b, k) => { let d = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI; return a + d * Math.min(1, k); };
const socHum = r => { let n = 0; for (const p of r.ps) if (p.c) n++; return n; };
const socEv = (r, ev) => { if (r.evq.length < 60) r.evq.push(ev); };
function socSend(r, obj) { for (const p of r.ps) if (p.c) p.c.send(obj); for (const s of r.specs) s.send(obj); }
const socPub = p => ({ id: p.id, n: p.n, team: p.team, slot: p.slot, role: p.role, cls: p.cls, lk: p.lk, bot: p.bot ? 1 : 0, lv: p.lv || 1 });

function socMkBall(r, extra) { return { id: r.bid++, x: 0, y: SC.BR, z: 0, vx: 0, vy: 0, vz: 0, r: SC.BR, last: -1, prev: -1, fire: 0, fireTeam: -1, extra: extra ? 1 : 0, ttl: extra ? 25 : 0 }; }
function socBotize(r, p) {
  p.c = null; p.bot = true; p.lv = 1 + Math.floor(Math.random() * 40);
  const used = new Set(r.ps.filter(q => q !== p).map(q => q.n));
  let n = '';
  for (let i = 0; i < 30 && (!n || used.has(n)); i++) n = pick(SC_BOTN) + (i > 12 ? Math.floor(Math.random() * 90 + 10) : '');
  p.n = n; p.cls = pick(['knight', 'archer', 'rider']); p.lk = {};
  p.ai = { t: Math.random() * 0.2, sk: 0.4 + Math.random() * 0.35, jit: 0 };
}
function socMkPlayer(r, team, slot) {
  const p = { id: r.nid++, team, slot, role: SC_ROLE[r.size][slot], c: null, n: '', cls: 'knight', lk: {}, bot: true, lv: 1, x: 0, z: 0, vx: 0, vz: 0, f: team ? -Math.PI / 2 : Math.PI / 2, stam: 100, kcd: 0, dash: 0, dashCd: 0, dashF: 0, stun: 0, fr: 0, anim: 0, animT: 0,
    pu: { speed: 0, magnet: 0, giant: 0, rocket: 0 }, in: { x: 0, z: 0, sp: 0 }, kq: null, sq: false, g: 0, as: 0, sv: 0, tk: 0, sh: 0, og: 0, ai: null, touch: 0, mark: 0, pt: 0 };
  socBotize(r, p);
  return p;
}
function socNewRoom(size, o) {
  o = o || {};
  const r = { id: ++socSeq, name: o.name || ('Match ' + socSeq), size: clampN(size || 3, 1, 4), code: o.code || '', ps: [], balls: [], pu: [], specs: new Set(), st: 'wait', t: SC.TIME, cnt: 0, sc: [0, 0], fx: {}, evq: [], tk: 0, ot: false, goalT: 0, endT: 0, puT: 7, nid: 1, bid: 1, clock: 0, over: null, created: Date.now(), played: 0, pid: 1, conceded: [0, 0], lastGoal: 0 };
  for (let team = 0; team < 2; team++) for (let slot = 0; slot < r.size; slot++) r.ps.push(socMkPlayer(r, team, slot));
  r.balls.push(socMkBall(r));
  socReset(r);
  socRooms.set(r.id, r);
  return r;
}
function socReset(r) {   // everybody back to the kick-off spots, one ball in the middle
  const ko = SC_KO[r.size];
  for (const p of r.ps) {
    const s = ko[p.slot], sg = p.team ? 1 : -1;
    p.x = p.team ? -s[0] : s[0]; p.z = p.team ? -s[1] : s[1]; p.vx = p.vz = 0; p.f = p.team ? -Math.PI / 2 : Math.PI / 2; p.stam = 100; p.stun = p.fr = p.dash = p.kcd = 0; p.anim = 0; p.animT = 0; p.kq = null; p.sq = false;
    for (const k in p.pu) p.pu[k] = 0;
    void sg;
  }
  r.balls = [socMkBall(r)];
  r.pu = [];
}
function socInfoMsg() {
  const rooms = [];
  for (const r of socRooms.values()) if (!r.code) rooms.push({ id: r.id, name: r.name, size: r.size, n: socHum(r), st: r.st, tm: Math.round(r.t), sc: r.sc, w: r.specs.size });
  return { t: 'socinfo', rooms, fx: Object.keys(SOC_FX) };
}
function socWorld(r, p) {
  return { t: 'socw', id: r.id, you: p ? p.id : -1, name: r.name, size: r.size, K: { L: SC.L, W: SC.W, GW: socGW(r), GH: SC.GH, GD: SC.GD, BR: socBR(r), PR: SC.PR }, ps: r.ps.map(socPub), st: r.st, sc: r.sc, tm: Math.round(r.t * 10) / 10, ot: r.ot ? 1 : 0, fx: Object.keys(r.fx).filter(k => socFx(r, k)) };
}
function socJoin(c, m) {
  const u = c.user; if (!u) return;
  if (c.soc) { c.send(socWorld(c.soc.r, c.soc.p)); return; }
  if (c.room || c.queue || c.pen || c.spec || c.sp || c.arc || c.wd || c.sq || c.xw) leaveAll(c);
  tradeDrop(c, `${u.name} went to the stadium — trade cancelled.`);
  let r = null;
  if (m && m.id) { r = socRooms.get(Number(m.id)); if (!r) return c.send({ t: 'socdeny', why: 'gone' }); if (r.code && String(m.code || '') !== r.code) return c.send({ t: 'socdeny', why: 'code' }); }
  const free = x => x.ps.some(p => !p.c);
  if (!r && m && m.code) r = [...socRooms.values()].find(x => x.code && x.code === String(m.code));
  if (!r && !(m && (m.fresh || m.code))) r = [...socRooms.values()].filter(x => !x.code && free(x) && x.st !== 'end' && (!m || !m.size || x.size === clampN(m.size, 1, 4))).sort((a, b) => socHum(b) - socHum(a))[0];
  if (!r) r = socNewRoom(clampN(m && m.size || 3, 1, 4), { code: m && m.code ? String(m.code).slice(0, 12) : '' });
  if (!free(r)) return c.send({ t: 'socdeny', why: 'full' });
  const hum = [0, 0];
  for (const p of r.ps) if (p.c) hum[p.team] += 1;
  const team = hum[0] < hum[1] ? 0 : hum[1] < hum[0] ? 1 : (r.sc[0] > r.sc[1] ? 0 : r.sc[1] > r.sc[0] ? 1 : Math.random() < 0.5 ? 0 : 1);
  let p = r.ps.filter(q => !q.c && q.team === team).sort((a, b) => b.slot - a.slot)[0] || r.ps.filter(q => !q.c).sort((a, b) => b.slot - a.slot)[0];
  p.c = c; p.bot = false; p.pt = 0; p.n = u.name; p.cls = u.cls || 'knight'; p.lk = u.look || {}; p.lv = u.level; p.ai = null; p.stam = 100; p.in = { x: 0, z: 0, sp: 0 };
  c.soc = { r, p };
  c.send(socWorld(r, p));
  socSend(r, { t: 'socj', p: socPub(p) });
  if (r.st === 'wait') { r.st = 'count'; r.cnt = 4.5; socEv(r, ['cnt', 4.5]); }
  socEv(r, ['join', p.id, p.n]);
}
function socWatch(c, id) {
  if (!c.user) return;
  const r = socRooms.get(Number(id)); if (!r) return c.send({ t: 'socdeny', why: 'gone' });
  if (c.soc) socLeave(c, false);
  if (c.room || c.queue || c.pen || c.spec || c.sp || c.wd || c.sq || c.xw) leaveAll(c);
  c.soc = { r, p: null }; r.specs.add(c);
  c.send(socWorld(r, null));
}
function socLeave(c, tell) {
  const s = c.soc; if (!s) return;
  c.soc = null;
  const r = s.r;
  if (s.p) {
    const p = s.p; socBotize(r, p); p.in = { x: 0, z: 0, sp: 0 }; p.kq = null; p.sq = false;
    socSend(r, { t: 'socj', p: socPub(p) });
    socEv(r, ['leave', p.id]);
  } else r.specs.delete(c);
  if (tell) c.send({ t: 'socleft' });
  if (!socHum(r) && !r.specs.size) socRooms.delete(r.id);
}

/* ---- the physics ---- */
function socMove(r, p, dt) {
  let mul = (socFx(r, 'turbo') ? 1.55 : 1) * (p.pu.speed > 0 ? 1.4 : 1) * (p.pu.giant > 0 || socFx(r, 'giants') ? 0.88 : 1);
  let ix = p.in.x, iz = p.in.z;
  const m = Math.hypot(ix, iz);
  if (m > 1) { ix /= m; iz /= m; }
  const down = p.stun > 0 || p.fr > 0;
  const sprint = !down && p.in.sp && p.stam > 2 && m > 0.25;
  const max = (sprint ? SC.SPR : SC.SPD) * mul;
  let tx = down ? 0 : ix * max, tz = down ? 0 : iz * max, acc = SC.ACC * (down ? 0.5 : 1);
  if (p.dash > 0) { p.dash -= dt; const d = socDir(p.dashF); tx = d[0] * SC.DV; tz = d[1] * SC.DV; acc = 400; }
  const ax = tx - p.vx, az = tz - p.vz, am = Math.hypot(ax, az), st = acc * dt;
  if (am > st) { p.vx += ax / am * st; p.vz += az / am * st; } else { p.vx = tx; p.vz = tz; }
  p.x += p.vx * dt; p.z += p.vz * dt;
  const lim = SC.L - 0.3;
  if (p.x > lim) { p.x = lim; if (p.vx > 0) p.vx = 0; } else if (p.x < -lim) { p.x = -lim; if (p.vx < 0) p.vx = 0; }
  const zl = SC.W - 0.4;
  if (p.z > zl) { p.z = zl; if (p.vz > 0) p.vz = 0; } else if (p.z < -zl) { p.z = -zl; if (p.vz < 0) p.vz = 0; }
  const sp = Math.hypot(p.vx, p.vz);
  if (sp > 0.8) p.f = socTurn(p.f, socAng(p.vx, p.vz), dt * 16);
  if (sprint) p.stam = Math.max(0, p.stam - SC.SDR * dt); else p.stam = Math.min(100, p.stam + SC.SRG * dt);
}
function socBallStep(r, b, dt) {
  const G = SC.G * (socFx(r, 'lowgrav') ? 0.3 : 1), R = b.r = socBR(r), rest = socFx(r, 'bounce') ? 0.93 : SC.REST, L = SC.L, W = SC.W, gw = socGW(r);
  b.vy -= G * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  if (b.fire > 0) b.fire -= dt;
  if (b.y < R) {
    b.y = R;
    if (b.vy < -1.6) { if (b.vy < -5) socEv(r, ['bnc', b.id, r2(Math.min(1, -b.vy / 14))]); b.vy = -b.vy * rest; b.vx *= 0.93; b.vz *= 0.93; } else b.vy = 0;
  }
  const sp = Math.hypot(b.vx, b.vz);
  if (b.y <= R + 0.03) { if (sp > 0) { const d = Math.min(sp, SC.FRIC * dt); b.vx -= b.vx / sp * d; b.vz -= b.vz / sp * d; } }
  else { const k = 1 - 0.12 * dt; b.vx *= k; b.vz *= k; }
  if (b.y > 11) { b.y = 11; if (b.vy > 0) b.vy = -b.vy * 0.4; }
  // the touch lines and the end walls (a goal mouth is open)
  if (b.z > W - R) { b.z = W - R; if (b.vz > 0) { b.vz = -b.vz * 0.72; if (Math.abs(b.vz) > 4) socEv(r, ['wall', b.id]); } }
  else if (b.z < -W + R) { b.z = -W + R; if (b.vz < 0) { b.vz = -b.vz * 0.72; if (Math.abs(b.vz) > 4) socEv(r, ['wall', b.id]); } }
  const inMouth = Math.abs(b.z) < gw - R * 0.4 && b.y < SC.GH - R * 0.3;
  const ax = Math.abs(b.x);
  if (ax > L - R && !inMouth && ax < L + SC.GD) {
    // the posts, the bar and the end wall beside the goal
    const s = b.x > 0 ? 1 : -1;
    if (Math.abs(b.z) < gw + 0.45 && Math.abs(b.z) > gw - 0.45 && b.y < SC.GH + R) {            // a post
      const pz = (b.z > 0 ? 1 : -1) * gw, dx = b.x - s * L, dz = b.z - pz, d = Math.hypot(dx, dz) || 1e-3;
      if (d < R + 0.22) { const nx = dx / d, nz = dz / d, vn = b.vx * nx + b.vz * nz; if (vn < 0) { b.vx -= 1.75 * vn * nx; b.vz -= 1.75 * vn * nz; socEv(r, ['post', b.id, r2(Math.min(1, -vn / 20))]); } b.x = s * L + nx * (R + 0.22); b.z = pz + nz * (R + 0.22); }
    } else if (Math.abs(b.z) < gw && Math.abs(b.y - SC.GH) < R + 0.12 && Math.abs(b.x - s * L) < R + 0.12) {   // the crossbar
      if (b.y > SC.GH) { b.y = SC.GH + R + 0.12; if (b.vy < 0) b.vy = -b.vy * 0.7; } else { b.y = SC.GH - R - 0.12; if (b.vy > 0) b.vy = -b.vy * 0.5; }
      socEv(r, ['post', b.id, 0.7]);
    } else if (ax > L - R && Math.abs(b.z) >= gw - 0.05) {                                         // the wall
      b.x = s * (L - R); if (b.vx * s > 0) { b.vx = -b.vx * 0.7; if (Math.abs(b.vx) > 4) socEv(r, ['wall', b.id]); }
    }
  }
  // inside the net: it stops the ball, the side nets keep it in
  if (ax > L + SC.GD - R) { b.x = (b.x > 0 ? 1 : -1) * (L + SC.GD - R); b.vx *= -0.12; b.vz *= 0.6; }
  if (ax > L + R * 0.2 && Math.abs(b.z) > gw - R * 0.5 && b.y < SC.GH + 0.2 && Math.abs(b.z) < gw + 0.1) { /* side net */ b.z = Math.sign(b.z) * (gw - R * 0.5); b.vz *= -0.2; }
  if (ax > L + R * 0.3) { const k = 1 - 3.5 * dt; b.vx *= k; b.vz *= k; }
}
function socTouch(r, p, b) {
  if (p.stun > 0.35) return;
  const pr = SC.PR * (p.pu.giant > 0 || socFx(r, 'giants') ? 1.55 : 1), rr = pr + b.r;
  const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz);
  if (d >= rr || b.y > 2.2) return;
  const nx = d > 1e-4 ? dx / d : Math.sin(p.f), nz = d > 1e-4 ? dz / d : Math.cos(p.f);
  b.x = p.x + nx * rr; b.z = p.z + nz * rr;
  const rvx = b.vx - p.vx, rvz = b.vz - p.vz, vn = rvx * nx + rvz * nz;
  if (vn < 0) { b.vx -= 1.22 * vn * nx; b.vz -= 1.22 * vn * nz; }          // a soft touch: running into the ball nudges it just ahead of your feet (dribbling)
  b.vx += p.vx * 0.06; b.vz += p.vz * 0.06;
  if (b.last !== p.id) { b.prev = b.last; b.last = p.id; }
  p.touch = r.clock;
  if (b.fire > 0 && b.fireTeam !== p.team && p.stun <= 0) { p.stun = 1.5; p.vx += nx * -6; p.vz += nz * -6; p.anim = 3; p.animT = 1.5; socEv(r, ['hit', p.id, b.id]); }
  if (p.pu.magnet > 0) { /* the magnet keeps it close: handled in socStep */ }
}
function socKick(r, p, aim, pw, lob) {
  if (p.kcd > 0 || p.stun > 0 || p.fr > 0) return false;
  let best = null, bd = 1e9;
  for (const b of r.balls) { const d = Math.hypot(b.x - p.x, b.z - p.z); if (d < SC.KR + b.r + (p.pu.giant > 0 ? 0.8 : 0) && b.y < 2.3 && d < bd) { bd = d; best = b; } }
  p.kcd = SC.KCD; p.anim = 1; p.animT = 0.3;
  if (!best) { socEv(r, ['whiff', p.id]); return false; }
  pw = clampF(Number.isFinite(pw) ? pw : 0.55, 0.15, 1);
  let speed = (9 + 23 * pw) * (p.pu.giant > 0 ? 1.15 : 1);
  const d = socDir(aim);
  const rocket = p.pu.rocket > 0;
  if (rocket) { speed *= 1.65; p.pu.rocket = 0; best.fire = 2.2; best.fireTeam = p.team; }
  best.vx = d[0] * speed + p.vx * 0.12; best.vz = d[1] * speed + p.vz * 0.12;
  best.vy = lob ? 5 + 9 * pw : 0.4 + 2.4 * pw * pw;
  if (best.last !== p.id) { best.prev = best.last; best.last = p.id; }
  best.lastKick = r.clock; p.touch = r.clock; p.sh += 1;
  socEv(r, ['kick', p.id, r2(pw), rocket ? 1 : 0, lob ? 1 : 0, best.id]);
  return true;
}
function socDash(r, p) {
  if (p.dashCd > 0 || p.stun > 0 || p.fr > 0 || p.dash > 0) return false;
  const m = Math.hypot(p.in.x, p.in.z);
  p.dashF = m > 0.25 ? socAng(p.in.x, p.in.z) : p.f; p.f = p.dashF; p.dash = SC.DASH; p.dashCd = SC.DCD; p.anim = 2; p.animT = SC.DASH + 0.1;
  socEv(r, ['dash', p.id]);
  return true;
}
function socGrab(r, p, q) {
  const k = q.k;
  if (k === 'speed') p.pu.speed = 8;
  else if (k === 'magnet') p.pu.magnet = 10;
  else if (k === 'giant') p.pu.giant = 8;
  else if (k === 'rocket') p.pu.rocket = 14;
  else if (k === 'freeze') { for (const o of r.ps) if (o.team !== p.team && Math.hypot(o.x - p.x, o.z - p.z) < 15) { o.fr = 2.4; o.vx = o.vz = 0; o.anim = 3; o.animT = 2.4; } }
  socEv(r, ['pu', p.id, k]);
}
function socGoal(r, team, b) {
  const val = socFx(r, 'golden') ? 3 : 1;
  const sc = r.ps.find(q => q.id === b.last), as = r.ps.find(q => q.id === b.prev);
  const og = sc && sc.team !== team;
  r.sc[team] += val; r.conceded[1 - team] += val;
  if (sc) { if (og) sc.og += 1; else sc.g += val; }
  if (sc && as && !og && as.team === team && as !== sc && r.clock - (b.lastKick || 0) < 6) as.as += 1;
  const spd = r2(Math.hypot(b.vx, b.vz));
  if (b.extra) { b.dead = 1; socEv(r, ['goalx', team, sc ? sc.id : -1, val]); return; }
  r.st = 'goal'; r.goalT = SC.CEL; r.lastGoal = r.clock;
  socEv(r, ['goal', team, sc ? sc.id : -1, as && as !== sc && !og && as.team === team ? as.id : -1, val, og ? 1 : 0, spd, sc && sc.g >= 3 && !og ? 1 : 0]);
  for (const q of r.ps) { q.anim = q.team === team ? 4 : 5; q.animT = SC.CEL; q.kq = null; q.sq = false; }
  if (r.ot) r.over = 'golden';
}
function socStep(r, dt) {
  const playing = r.st === 'play';
  r.clock += dt;
  for (const p of r.ps) {
    if (p.kcd > 0) p.kcd -= dt;
    if (p.dashCd > 0) p.dashCd -= dt;
    if (p.stun > 0) p.stun -= dt;
    if (p.fr > 0) p.fr -= dt;
    if (p.animT > 0) { p.animT -= dt; if (p.animT <= 0) p.anim = 0; }
    for (const k in p.pu) if (p.pu[k] > 0) p.pu[k] -= dt;
    if (!playing) { p.vx = p.vz = 0; if (r.st !== 'goal' && r.st !== 'end') p.in.x = p.in.z = 0; continue; }
    if (p.c) p.pt += dt;
    if (p.kq) { const q = p.kq; p.kq = null; socKick(r, p, q.a, q.pw, q.lob); }
    if (p.sq) { p.sq = false; socDash(r, p); }
    socMove(r, p, dt);
  }
  // balls
  for (const b of r.balls) {
    if (b.ttl > 0 && (b.ttl -= dt) <= 0) b.dead = 1;
    socBallStep(r, b, dt);
    if (playing || r.st === 'goal') for (const p of r.ps) socTouch(r, p, b);
    if (playing) for (const p of r.ps) if (p.pu.magnet > 0 && p.stun <= 0 && b.y < 1.8) {   // the magnet pulls the ball to a spot in front of the player
      const d = socDir(p.f), tx = p.x + d[0] * 1.55, tz = p.z + d[1] * 1.55, dx = tx - b.x, dz = tz - b.z, dd = Math.hypot(dx, dz);
      if (dd < 4.2 && dd > 0.05) { const k = Math.min(1, 9 * dt); b.vx += dx * k * 2.2 - b.vx * k * 0.5; b.vz += dz * k * 2.2 - b.vz * k * 0.5; }
    }
    // a goal: the whole ball is over the line, inside the posts and under the bar
    if (r.st === 'play' && !b.dead && Math.abs(b.x) > SC.L + b.r * 0.4 && Math.abs(b.z) < socGW(r) - 0.05 && b.y < SC.GH + 0.05) socGoal(r, b.x > 0 ? 0 : 1, b);
  }
  if (r.balls.some(b => b.dead)) { r.balls = r.balls.filter(b => !b.dead); if (!r.balls.length) r.balls.push(socMkBall(r)); }
  if (playing) {
    // dash tackles + players pushing each other
    for (let i = 0; i < r.ps.length; i++) {
      const a = r.ps[i];
      for (let j = i + 1; j < r.ps.length; j++) {
        const b = r.ps[j], ra = SC.PR * (a.pu.giant > 0 || socFx(r, 'giants') ? 1.55 : 1), rb = SC.PR * (b.pu.giant > 0 || socFx(r, 'giants') ? 1.55 : 1);
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), min = ra + rb;
        if (d < min && d > 1e-4) {
          if (a.team !== b.team) {
            for (const [x, y] of [[a, b], [b, a]]) if (x.dash > 0 && y.stun <= 0 && y.dash <= 0) {
              y.stun = 1.05; y.anim = 3; y.animT = 1.05; const f = socDir(x.dashF); y.vx = f[0] * 7; y.vz = f[1] * 7; x.tk += 1;
              for (const bl of r.balls) if (Math.hypot(bl.x - y.x, bl.z - y.z) < 2.8) { bl.vx += f[0] * 9; bl.vz += f[1] * 9; bl.vy = Math.max(bl.vy, 2.5); bl.prev = bl.last; bl.last = x.id; }
              socEv(r, ['tackle', x.id, y.id]);
            }
          }
          const ov = (min - d) / 2, nx = dx / d, nz = dz / d;
          a.x -= nx * ov; a.z -= nz * ov; b.x += nx * ov; b.z += nz * ov;
        }
      }
    }
    // power-ups
    r.puT -= dt;
    if (r.puT <= 0) { r.puT = 9 + Math.random() * 6; if (r.pu.length < 3) socSpawnPU(r); }
    for (const q of r.pu) for (const p of r.ps) if (!q.gone && Math.hypot(p.x - q.x, p.z - q.z) < SC.PR + 1.1 && p.stun <= 0) { socGrab(r, p, q); q.gone = 1; break; }
    if (r.pu.some(q => q.gone)) r.pu = r.pu.filter(q => !q.gone);
    r.t -= dt; r.played += dt;
    if (r.t <= 0 && r.st === 'play') {
      if (r.sc[0] === r.sc[1] && !r.ot) { r.ot = true; r.t = SC.OT; socEv(r, ['ot']); }
      else socEnd(r, r.sc[0] === r.sc[1] ? 'draw' : 'time');
    }
  }
}
function socSpawnPU(r) {
  r.pu.push({ id: r.pid++, k: pick(SC_PU), x: r2((Math.random() * 2 - 1) * (SC.L - 8)), z: r2((Math.random() * 2 - 1) * (SC.W - 4)) });
  socEv(r, ['spawn', r.pu[r.pu.length - 1].id]);
}
function socEnd(r, why) {
  r.st = 'end'; r.endT = SC.END; r.over = why || 'time';
  const w = r.sc[0] === r.sc[1] ? -1 : r.sc[0] > r.sc[1] ? 0 : 1;
  let mvp = null, ms = -1;
  for (const p of r.ps) { const s = p.g * 3 + p.as * 2 + p.sv + p.tk * 0.5 - p.og * 2; if (s > ms) { ms = s; mvp = p; } }
  const list = r.ps.map(q => ({ id: q.id, n: q.n, team: q.team, g: q.g, as: q.as, sv: q.sv, tk: q.tk, og: q.og, bot: q.bot ? 1 : 0 }));
  for (const p of r.ps) if (p.c && p.c.user) {
    const u = p.c.user, res = w < 0 ? 'draw' : w === p.team ? 'win' : 'loss';
    const real = p.pt >= 45;                 // you have to have really played (a minute of the game or so) — joining in the last seconds pays nothing
    const base = Math.round(220 + 26 * Math.min(u.level, 120));
    const rew = real ? { coins: Math.round(base * (res === 'win' ? 1.7 : res === 'draw' ? 1 : 0.6)) + p.g * 140 + p.as * 70 + p.sv * 35 + p.tk * 20, xp: 0, drap: res === 'win' ? drapx(2 + Math.min(4, p.g)) : 0 } : { coins: 0, xp: 0, drap: 0 };
    rew.xp = real ? Math.round(rew.coins * 0.35) : 0;
    const cs = real && r.conceded[p.team] === 0;
    editUser(u, x => {
      x.coins += rew.coins; x.drapkins += rew.drap; addXp(x, rew.xp);
      socUser(x);
      if (real) { x.soc.mp += 1; if (res === 'win') x.soc.mw += 1; else if (res === 'draw') x.soc.md += 1; else x.soc.ml += 1; x.soc.mg += p.g; x.soc.as += p.as; x.soc.sv += p.sv; x.soc.tk += p.tk; x.soc.g += p.g; if (p.g >= 3) x.soc.hat += 1; if (cs) x.soc.cs += 1; }
    });
    p.c.send({ t: 'socend', res, sc: r.sc, you: p.id, rew, ps: list, mvp: mvp ? mvp.id : -1, why: r.over, ot: r.ot ? 1 : 0 });
  }
  const sp = { t: 'socend', res: w < 0 ? 'draw' : w === 0 ? 'blue' : 'red', sc: r.sc, you: -1, rew: null, ps: list, mvp: mvp ? mvp.id : -1, why: r.over, ot: r.ot ? 1 : 0 };
  for (const s of r.specs) s.send(sp);
  socEv(r, ['end', w, mvp ? mvp.id : -1]);
}
function socRematch(r) {
  if (!socHum(r)) { if (r.specs.size) for (const s of [...r.specs]) { s.send({ t: 'socleft' }); s.soc = null; } r.specs.clear(); socRooms.delete(r.id); return; }
  r.sc = [0, 0]; r.t = SC.TIME; r.ot = false; r.over = null; r.played = 0; r.conceded = [0, 0]; r.fx = {};
  for (const p of r.ps) { p.g = p.as = p.sv = p.tk = p.sh = p.og = p.pt = 0; }
  socReset(r);
  r.st = 'count'; r.cnt = 5;
  for (const p of r.ps) if (p.c) { const w = socWorld(r, p); w.again = 1; p.c.send(w); }
  for (const sc of r.specs) { const w = socWorld(r, null); w.again = 1; sc.send(w); }
  socEv(r, ['cnt', 5]);
}

/* ---- the bots ---- */
function socBot(r, p, dt) {
  const ai = p.ai; if (!ai) return;
  ai.t -= dt; if (ai.t > 0) return; ai.t = 0.07 + Math.random() * 0.05;
  p.in.sp = 0;
  if (p.stun > 0 || p.fr > 0) { p.in.x = p.in.z = 0; return; }
  const dir = p.team ? -1 : 1, gx = dir * SC.L, own = -gx, gw = socGW(r);
  let b = r.balls[0], bd = 1e9;
  for (const q of r.balls) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; b = q; } }
  const mates = r.ps.filter(q => q.team === p.team && q !== p), foes = r.ps.filter(q => q.team !== p.team);
  let chaser = p, cd = p.role === 'gk' ? 1e9 : bd;
  for (const q of mates) { if (q.role === 'gk') continue; const d = Math.hypot(b.x - q.x, b.z - q.z) + (q.stun > 0 ? 7 : 0); if (d < cd - 0.8) { cd = d; chaser = q; } }
  let tx, tz, spr = 0;
  const ownThreat = (b.x - own) * dir;                 // how far the ball is from my goal (along the pitch)
  if (p.role === 'gk') {
    tx = own + dir * 2.3; tz = clampF(b.z * 0.55, -gw + 0.7, gw - 0.7);
    const inBox = ownThreat < 10 && Math.abs(b.z) < 9;
    const comes = b.vx * -dir > 4 && ownThreat < 16;
    if (inBox || comes) { const lead = comes ? 0.32 : 0.12; tx = clampF(b.x + b.vx * lead, own + dir * 0.8, own + dir * 7.5); tz = clampF(b.z + b.vz * lead, -gw - 1, gw + 1); spr = 1; }
  } else if (chaser === p) {
    tx = b.x + b.vx * 0.22; tz = b.z + b.vz * 0.22; spr = bd > 5 ? 1 : 0;
    // with the ball at my feet I run at the goal (a little to the side of the nearest rival)
    if (bd < SC.KR + b.r + 0.4) { tx = gx; tz = p.z * 0.6; for (const q of foes) if (Math.hypot(q.x - p.x, q.z - p.z) < 5 && (q.x - p.x) * dir > 0) { tz = p.z + (p.z > q.z ? 3.5 : -3.5); break; } spr = 1; }
  } else if (p.role === 'def') {
    tx = own + dir * clampF(7 + ownThreat * 0.38, 7, 17); tz = clampF(b.z * 0.5 + (p.slot % 2 ? 3 : -3), -SC.W + 3, SC.W - 3);
  } else {
    tx = clampF(b.x + dir * (7 + p.slot * 1.5), -SC.L + 6, SC.L - 5); tz = clampF((p.slot % 2 ? 1 : -1) * 6.5 + b.z * 0.25, -SC.W + 3, SC.W - 3);
  }
  const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
  const sk = ai.sk;
  p.in.x = d > 0.5 ? dx / d : 0; p.in.z = d > 0.5 ? dz / d : 0; p.in.sp = spr && p.stam > 14 ? 1 : 0;
  if (sk < 0.55) { p.in.x *= 0.92; p.in.z *= 0.92; }
  // the ball is in reach: shoot, pass or clear
  if (bd < SC.KR + b.r - 0.1 && b.y < 2 && p.kcd <= 0 && Math.random() < 0.55 + sk * 0.4) {
    const jit = (1 - sk) * 0.3 * gauss();
    let aim, pw = 0.5, lob = false;
    if (p.role === 'gk') { aim = socAng(dir * 10, (b.z > 0 ? -1 : 1) * 8); pw = 0.85; lob = Math.random() < 0.5; }
    else {
      const dg = Math.hypot(gx - p.x, 0);
      let kz = 0; for (const q of foes) if (q.role === 'gk' || foes.length === 1) kz = q.z;
      if (dg < 21) { const tz2 = clampF((kz > 0 ? -1 : 1) * (gw - 1.3) * (0.55 + Math.random() * 0.4), -gw + 1.2, gw - 1.2); aim = socAng(gx - p.x, tz2 - p.z); pw = 0.74 + Math.random() * 0.24; }
      else {
        // find a better placed team-mate in front of me; if none, push the ball ahead
        let tm = null, tb = -1e9;
        for (const q of mates) { const adv = (q.x - p.x) * dir; if (adv > 4 && adv > tb && Math.hypot(q.x - p.x, q.z - p.z) < 22) { let blocked = false; for (const f of foes) { const t = ((f.x - p.x) * (q.x - p.x) + (f.z - p.z) * (q.z - p.z)) / (Math.pow(q.x - p.x, 2) + Math.pow(q.z - p.z, 2) + 1e-6); if (t > 0 && t < 1 && Math.hypot(p.x + (q.x - p.x) * t - f.x, p.z + (q.z - p.z) * t - f.z) < 1.8) blocked = true; } if (!blocked) { tb = adv; tm = q; } } }
        if (tm && Math.random() < 0.6) { aim = socAng(tm.x + tm.vx * 0.4 - p.x, tm.z + tm.vz * 0.4 - p.z); pw = clampF(Math.hypot(tm.x - p.x, tm.z - p.z) / 30 + 0.25, 0.3, 0.8); }
        else { aim = socAng(dir, (tz - p.z) * 0.08); pw = 0.36 + Math.random() * 0.15; }
      }
    }
    p.kq = { a: aim + jit, pw, lob };
  }
  // a tackle when a rival has the ball close to me
  if (p.dashCd <= 0 && p.role !== 'gk' && sk > 0.5) for (const q of foes) { const dd = Math.hypot(q.x - p.x, q.z - p.z); if (dd < 3.6 && dd > 1.4 && Math.hypot(b.x - q.x, b.z - q.z) < 2.6 && Math.random() < 0.2) { p.in.x = (q.x - p.x) / dd; p.in.z = (q.z - p.z) / dd; p.sq = true; break; } }
}
function socTick() {
  if (!socRooms.size) return;
  for (const r of [...socRooms.values()]) {
    try {
      r.tk += 1;
      let dt = DT; if (socFx(r, 'slowmo')) dt *= 0.45;
      for (let k = 0; k < 2; k++) {
        const h = dt / 2;
        if (r.st === 'wait') { if (socHum(r)) { r.st = 'count'; r.cnt = 4.5; } }
        else if (r.st === 'count') { r.cnt -= h; if (r.cnt <= 0) { r.st = 'play'; socEv(r, ['go']); } }
        else if (r.st === 'goal') { r.goalT -= h; if (r.goalT <= 0) { if (r.over) socEnd(r, r.over); else { socReset(r); r.st = 'count'; r.cnt = 2.6; socEv(r, ['cnt', 2.6]); } } }
        else if (r.st === 'end') { r.endT -= h; if (r.endT <= 0) { socRematch(r); if (!socRooms.has(r.id)) break; } }
        if (r.st === 'play') for (const p of r.ps) if (p.bot) socBot(r, p, h);
        socStep(r, h);
      }
      if (!socRooms.has(r.id)) continue;
      socSnap(r);
    } catch (e) { console.error('soccer room', e.stack || e.message); socRooms.delete(r.id); for (const p of r.ps) if (p.c) { p.c.soc = null; p.c.send({ t: 'socleft' }); } for (const s of r.specs) { s.soc = null; s.send({ t: 'socleft' }); } }
  }
}
function socSnap(r) {
  const msg = {
    t: 'socs', k: r.tk, st: r.st, tm: Math.max(0, Math.round(r.t * 10) / 10), cn: r.st === 'count' ? Math.max(0, Math.round(r.cnt * 10) / 10) : 0, sc: r.sc, ot: r.ot ? 1 : 0,
    p: r.ps.map(p => [p.id, r2(p.x), r2(p.z), r2(p.f), r2(Math.hypot(p.vx, p.vz)), p.anim, (p.in.sp && p.stam > 2 && Math.hypot(p.in.x, p.in.z) > 0.25 ? 1 : 0) | (p.dash > 0 ? 2 : 0) | (p.stun > 0 ? 4 : 0) | (p.fr > 0 ? 8 : 0) | (p.pu.giant > 0 || socFx(r, 'giants') ? 16 : 0) | (p.pu.speed > 0 ? 32 : 0) | (p.pu.magnet > 0 ? 64 : 0) | (p.pu.rocket > 0 ? 128 : 0), Math.round(p.stam)]),
    b: r.balls.map(b => [b.id, r2(b.x), r2(b.y), r2(b.z), r2(b.vx), r2(b.vy), r2(b.vz), b.fire > 0 ? 1 : 0, r2(b.r)]),
    u: r.pu.map(q => [q.id, q.k, q.x, q.z]),
    ev: r.evq.length ? r.evq : undefined
  };
  r.evq = [];
  const fxl = Object.keys(r.fx).filter(k => socFx(r, k));
  if (r.tk % 10 === 0) msg.fx = fxl.map(k => [k, Math.max(0, Math.round((r.fx[k] - Date.now()) / 1000))]);
  for (const p of r.ps) if (p.c) p.c.send(msg);
  for (const s of r.specs) s.send(msg);
}
function socFxStart(r, id, secs) {
  const d = SOC_FX[id]; if (!d) return false;
  secs = clampN(secs || d[1], 1, 600);
  if (id === 'multiball') { for (let i = 0; i < 4; i++) { const b = socMkBall(r, true); b.ttl = secs; b.x = (Math.random() * 2 - 1) * 8; b.z = (Math.random() * 2 - 1) * 8; b.y = 4 + Math.random() * 3; b.vx = (Math.random() * 2 - 1) * 6; b.vz = (Math.random() * 2 - 1) * 6; r.balls.push(b); } }
  else if (id === 'powerrain') { for (let i = 0; i < 8; i++) socSpawnPU(r); }
  else r.fx[id] = Date.now() + secs * 1000;
  if (id === 'multiball') r.fx[id] = Date.now() + secs * 1000;
  socEv(r, ['fx', id, d[0], secs]);
  return true;
}

/* ---- messages from the clients ---- */
H.socjoin = (c, m) => socJoin(c, m || {});
H.soclist = c => c.send(socInfoMsg());
H.socwatch = (c, m) => socWatch(c, m && m.id);
H.socleave = c => { if (c.soc) { socLeave(c, true); sendMe(c); } };
H.socin = (c, m) => {
  const s = c.soc; if (!s || !s.p) return;
  const p = s.p, now = Date.now();
  if (now - (s.lastIn || 0) < 20) return; s.lastIn = now;
  const x = Number(m.x), z = Number(m.z);
  p.in.x = Number.isFinite(x) ? clampF(x, -1, 1) : 0; p.in.z = Number.isFinite(z) ? clampF(z, -1, 1) : 0; p.in.sp = m.sp ? 1 : 0;
};
H.sockick = (c, m) => {
  const s = c.soc; if (!s || !s.p) return;
  const p = s.p;
  const a = Number(m.a), pw = Number(m.pw);
  p.kq = { a: Number.isFinite(a) ? a : p.f, pw: Number.isFinite(pw) ? clampF(pw, 0.15, 1) : 0.55, lob: Boolean(m.lob) };
};
H.socdash = c => { const s = c.soc; if (s && s.p) s.p.sq = true; };

/* ============================ MAIN LOOP ============================ */
let mmTick = 0;
setInterval(() => {
  for (let i = activeEvents.length - 1; i >= 0; i--) {
    if (activeEvents[i].until && activeEvents[i].until < Date.now()) { const was = EVENTS[activeEvents[i].name]; activeEvents.splice(i, 1); all({ t: 'events', list: eventList() }); if (was && was.rain) all({ t: 'fx', k: 'stop' }); }
  }
  try { tickRain(); } catch (e) { console.error('rain', e); }
  if (++mmTick % 4 === 0) { try { matchmake(); } catch (e) { console.error('matchmake', e); } }
  if (mmTick % 20 === 0) { qStatus('pvp1'); qStatus('pvp2'); qStatus('coop'); }
  spTick();
  try { wdTick(); } catch (e) { console.error('wonderland', e); }
  try { sqTick(); } catch (e) { console.error('shapegames', e); }
  try { xwTick(); } catch (e) { console.error('worlds', e); }
  try { socTick(); } catch (e) { console.error('stadium', e); }
  try { arcTick(); } catch (e) { console.error('arcade', e); }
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
    'Just type what you want. For example:',
    '  poll Best pet? dog, cat, dragon      start a poll (poll end  shows the winner)',
    '  announce Hello everyone!             a big message on every screen',
    '  give me 1000 coins                   also: give bob 50 drapkins · give everyone 500 coins · give bob a dragon',
    '  steal on   /   steal off             open or close Steal a Pet for everybody (it is free)',
    '  happy hour 30                        start an event for 30 minutes · end events  stops them',
    '  who                                  who is online · kick bob · ban bob · mute bob',
    `  cmds <word>                          search all ${Object.keys(CM).length} commands (try: cmds pet)`
  ].join('\n'),
  poll: (c, a, rawLine) => {
    const body = String(rawLine || '').replace(/^poll\s*/i, '').trim();
    if (/^(end|stop|close|off|cancel|finish|done|results?)$/i.test(body)) return CM.endpoll(c, []);
    if (!body) return currentPoll ? pollText('📊 The poll right now') + '\n(poll end  closes it)' : 'Type it like this:   poll Best pet? dog, cat, dragon\nOr just ask a yes/no question:   poll Do you like winter?';
    const p = parsePoll(body);
    if (!p) return 'A poll needs at least two choices. Try:   poll Best pet? dog, cat, dragon';
    currentPoll = { id: ++pollSeq, question: p.question, options: p.options, by: c.user.name, votes: new Map() };
    all({ t: 'poll', poll: serializePoll() });
    all({ t: 'toast', text: `📊 New poll: ${p.question}  Open PLAY to vote!`, kind: 'good' });
    return `📊 Poll started for everyone: "${p.question}"\n   ${p.options.map((o, i) => (i + 1) + ') ' + o).join('   ')}\n(poll end  closes it and shows the winner)`;
  },
  endpoll: () => {
    if (!currentPoll) return 'There is no poll running.';
    const res = pollText('📊 Poll finished'), p = serializePoll(), best = Math.max(0, ...p.counts);
    const winners = p.options.filter((_, i) => p.counts[i] === best && best > 0);
    currentPoll = null;
    all({ t: 'poll', poll: null });
    all({ t: 'toast', text: winners.length ? `📊 Poll finished: ${winners.join(' & ')} won${winners.length > 1 ? ' (a tie)' : ''}! (${p.total} vote${p.total === 1 ? '' : 's'})` : '📊 Poll finished: nobody voted.', kind: 'good' });
    return res;
  },
  pollresults: () => currentPoll ? pollText('📊 The poll right now') : 'There is no poll running.',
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
    const blk = punishBlock(c, t, true); if (blk) return blk;   // owners can ban anyone (not the creator); admins can ban players
    if (!DB.bans.includes(k)) DB.bans.push(k);
    const tc = online.get(k); if (tc) { tc.send({ t: 'kicked', reason: 'You were banned.' }); tc.close(); }
    saveSoon();
    return `Banned ${k}`;
  },
  tempban: (c, a) => {
    const k = key(a[0]); const t = find(k);
    const blk = punishBlock(c, t, true); if (blk) return blk;
    DB.tempbans[k] = Date.now() + clampN(a[1] || 10, 1, 100000) * 60000;
    const tc = online.get(k); if (tc) { tc.send({ t: 'kicked', reason: 'You were temporarily banned.' }); tc.close(); }
    saveSoon();
    return `Temp-banned ${k}`;
  },
  mute: (c, a) => { const k = key(a[0]); const blk = punishBlock(c, find(k), false); if (blk) return blk; if (!DB.mutes.includes(k)) DB.mutes.push(k); saveSoon(); return `Muted ${k}`; },
  unmute: (c, a) => { const k = key(a[0]); DB.mutes = DB.mutes.filter(x => x !== k); saveSoon(); return `Unmuted ${k}`; },
  kick: (c, a) => {
    const tc = online.get(key(a[0]));
    if (!tc) return 'Not online';
    const blk = punishBlock(c, tc.user, false); if (blk) return blk;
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
  const tu = find(k); if (tu && tu.owner && !c.user.owner) return `👑 ${tu.name} is an owner: only an owner can lift that ban.`;
  DB.bans = DB.bans.filter(x => x !== k);
  delete DB.tempbans[k];
  saveSoon();
  return `Unbanned ${k}`;
};


/* ============================ ADMIN COMMAND CENTER (300+) ============================ */
const CMETA = Object.create(null); // name -> [usage, category]
function def(name, usage, cat, fn) { if (CM[name] && process.env.DEBUG_DEF) console.warn('DUP CMD', name); CM[name] = fn; CMETA[name] = [usage, cat]; }
/* ---------- v10: owner powers ----------
   creator (the reserved account)  >  owners (the owner code)  >  admins (the admin code)  >  players
   · owners can ban, temp-ban, kick and mute anyone except the creator account (and themselves); admins can ban players only; nobody below an owner can touch one
   · nobody can take anything out of an owner's inventory (pets, relics, cosmetics, items): every removing command refuses, and whatever slips through is put back */
const OWNER_ONLY = new Set(['makeowner', 'unowner', 'owners']);
const isCreator = u => Boolean(u && u.creator && key(u.name) === OWNER);
function punishBlock(c, t, ban) { // → the reason it is not allowed, or '' when it is
  const a = c.user;
  if (!t) return 'No such user';
  if (t === a) return 'You cannot do that to yourself.';
  if (isCreator(t) && !isCreator(a)) return `${t.name} is the creator account: nobody can touch it.`;
  if (t.owner && !a.owner) return `👑 ${t.name} is an owner. Only an owner can do that.`;
  if (ban && t.admin && !a.owner) return `${t.name} is an admin. Only an owner can ban an admin.`;
  return '';
}
const ownerOnly = fn => (c, a, line) => c.user && c.user.owner ? fn(c, a, line) : '👑 Owners only. (Enter the owner code in the ADMIN tab.)';
const shielded = (c, t) => Boolean(t && t.owner && (!c || c.user !== t));   // is this player's inventory off limits to the one running the command?
const SHIELD_MSG = t => `🛡️ ${t.name} is an owner: nobody can take anything out of an owner's inventory.`;
const REMOVAL_RE = /^(takepet|delpet|clearpets|takedupes|takepets|unpet_.+|unrelic_.+)$/;   // commands that remove pets / relics from ONE player (the first word after it is the player)
function ownerSnap(except) { // a copy of every owner's inventory, except the account that is running the command
  const out = [];
  for (const u of Object.values(DB.users)) if (u.owner && u !== except) out.push([u, { pets: Object.assign({}, u.pets), sh: Object.assign({}, u.sh), equip: u.equip.slice(), relics: Object.assign({}, u.relics), rl: (u.rl || []).slice(), cos: Object.assign({}, u.cos), look: Object.assign({}, u.look), inv: Object.assign({}, u.inv) }]);
  return out;
}
function ownerRestore(snaps) { // put back anything a command took out of an owner's inventory; → the names of the owners that needed it
  const hit = [];
  for (const [u, s0] of snaps) {
    if (!u.owner || DB.users[key(u.name)] !== u) continue;   // an owner who was just demoted (unowner) or removed on purpose keeps the change
    let lost = false;
    for (const id in s0.pets) if ((u.pets[id] || 0) < s0.pets[id]) { u.pets[id] = s0.pets[id]; lost = true; }
    for (const id in s0.sh) if (!u.sh[id]) { u.sh[id] = s0.sh[id]; lost = true; }
    for (const id in s0.relics) if ((u.relics[id] || 0) < s0.relics[id]) { u.relics[id] = s0.relics[id]; lost = true; }
    for (const id in s0.cos) if (!u.cos[id]) { u.cos[id] = s0.cos[id]; lost = true; }
    for (const k in s0.inv) if ((u.inv[k] || 0) < s0.inv[k]) { u.inv[k] = s0.inv[k]; lost = true; }
    if (!lost) continue;
    u.equip = s0.equip.slice(); u.rl = s0.rl.slice(); u.look = Object.assign({}, s0.look);
    hit.push(u.name); saveSoon(); const oc = online.get(key(u.name)); if (oc) sendMe(oc);
  }
  return hit;
}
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
const STATS = [['coins', 1e12], ['drapkins', 1e9], ['level', 999], ['xp', 1e12], ['sp', 1e6], ['weapon', 999], ['stage', LAST], ['mmr', 9999], ['kills', 1e9], ['wins', 1e9], ['losses', 1e9], ['tb', 9999], ['hb', 9999], ['stars', 99], ['streak', 9999], ['flakes', 1e9]];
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
  if ((EVENTS[n].abuse || EVENTS[n].win) && !quiet) all({ t: 'announce', text: `${EVENTS[n].label} — for ${min} minute${min === 1 ? '' : 's'}!`, from: 'EVENT', sec: 6, style: 'gold' });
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
def('drapkinsall', 'drapkinsall <n>   (drapkins for everyone online)', 'Give Everyone', (c, a) => { const n = num(a[0], 100, 1, 1e8); const cnt = eachOnline(u => editUser(u, x => { x.drapkins += n; })); return `🎃 ${fmtN(n)} drapkins for ${cnt} online player(s).`; });
def('dustall', 'dustall <n>   (dust for everyone online)', 'Give Everyone', (c, a) => { const n = num(a[0], 100, 1, 1e9); const cnt = eachOnline(u => editUser(u, x => { x.dust += n; })); return `✨ ${fmtN(n)} dust for ${cnt} online player(s).`; });
def('findpet', 'findpet <id>   (who owns it)', 'Players', (c, a) => Object.values(DB.users).filter(x => x.pets[a[0]]).map(x => `${x.name} ×${x.pets[a[0]]}`).join(', ') || 'Nobody (or bad id)');

// ---- admin / moderation / account
def('makeadmin', 'makeadmin <user>', 'Moderation', (c, a) => { const t = find(a[0]); if (!t) return 'No such user'; editUser(t, x => { x.admin = true; x.allSkills = true; }); broadcastOnline(); return `${t.name} is now an admin.`; });
def('unadmin', 'unadmin <user>', 'Moderation', (c, a) => { const t = find(a[0]); if (!t) return 'No such user'; if (key(t.name) === OWNER) return 'Cannot demote the creator'; if (t.owner) return c.user.owner ? `${t.name} is an owner. Use  unowner ${t.name}  to take the owner role away.` : '👑 Owners can only be changed by an owner.'; editUser(t, x => { x.admin = false; }); broadcastOnline(); return `${t.name} is no longer an admin.`; });
def('makeowner', 'makeowner <user>   (OWNERS ONLY: gives a player the owner role, all admin powers and the 120 owner pets)', 'Owner', ownerOnly((c, a) => {
  const t = find(a[0]); if (!t) return 'No such user';
  if (t.owner) return `${t.name} is already an owner.`;
  editUser(t, x => { grantOwner(x); });
  const tc = online.get(key(t.name)); if (tc) { tc.send({ t: 'cmdlist', list: cmdList(t) }); toast(tc, '👑 You are now an OWNER! All admin powers and all ' + OWN_PETS.length + ' owner pets.', 'good'); }
  broadcastOnline(); console.log(`[owner] ${c.user.name} made ${t.name} an owner`);
  return `${t.name} is now an owner.`;
}));
def('unowner', 'unowner <user>   (OWNERS ONLY: takes the owner role and the owner pets away again; they stay an admin)', 'Owner', ownerOnly((c, a) => {
  const t = find(a[0]); if (!t) return 'No such user';
  if (!t.owner) return `${t.name} is not an owner.`;
  if (isCreator(t)) return 'The creator account is always an owner.';
  if (t === c.user) return 'You cannot take the owner role away from yourself.';
  editUser(t, x => { x.owner = false; for (const id of Object.keys(x.pets)) if (OWN_MAP[id]) { delete x.pets[id]; delete x.sh[id]; } x.equip = x.equip.filter(id => x.pets[id]); });
  const tc = online.get(key(t.name)); if (tc) { tc.send({ t: 'cmdlist', list: cmdList(t) }); toast(tc, 'You are no longer an owner (you are still an admin).'); }
  broadcastOnline(); console.log(`[owner] ${c.user.name} took the owner role from ${t.name}`);
  return `${t.name} is no longer an owner (still an admin).`;
}));
def('owners', 'owners   (OWNERS ONLY: who the owners are)', 'Owner', ownerOnly(() => { const l = Object.values(DB.users).filter(u => u.owner); return `${l.length} owner(s): ` + l.map(u => u.name + (online.has(key(u.name)) ? ' (online)' : '') + (isCreator(u) ? ' (creator)' : '')).join(', '); }));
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

/* ============================ v11: WINTER WONDERLAND — the event ============================
   One switch (winter on|off|auto): while it is open everybody gets the advent calendar (25 doors), the winter eggs, the snowflake shop,
   Snow Siege (15 waves) and the limited winter pets. Admins can summon the 12 winter bosses on top. */
const SIEGE_WAVES = 15;
const SIEGE_MIN = [   // the snow minions: [glyph, name, hue, hp x, damage x, seconds between hits]
  { e: '⛄', n: 'Snow Gremlin', hue: 200, hp: 1.0, dmg: 1.0, rate: 2.8 },
  { e: '🧊', n: 'Ice Golem', hue: 190, hp: 1.8, dmg: 0.9, rate: 3.4 },
  { e: '🧝', n: 'Rogue Elf', hue: 130, hp: 0.7, dmg: 1.2, rate: 2.2 },
  { e: '🎁', n: 'Mimic Present', hue: 355, hp: 1.2, dmg: 1.4, rate: 3.0 },
  { e: '🦌', n: 'Frost Reindeer', hue: 25, hp: 1.1, dmg: 1.1, rate: 2.5 }
];
const SIEGE_POOLS = [['snowbro', 'icicleivan'], ['gingerbrute', 'jinglejack'], ['krampus', 'yuleyeti', 'nutcracker'], ['blitzen', 'borealis', 'blizzara', 'oldwinter'], ['fathermax']];   // the boss of waves 3, 6, 9, 12, 15
function SIEGE_BOSSES(i, r) { if (!r.sgb) r.sgb = SIEGE_POOLS.map(p => bidx(pick(p))); return r.sgb[clampN(i, 0, SIEGE_POOLS.length - 1)]; }
const WBOSS = BOSSES.filter(b => b.win);

const WIN_DAYS = 25;
function winAuto(now) {   // the real calendar: door number during Dec 1-25, "all open" up to Jan 6, otherwise closed (0)
  const d = new Date(now || Date.now()), m = d.getMonth(), day = d.getDate();
  if (m === 11) return Math.min(WIN_DAYS, day);
  if (m === 0 && day <= 6) return WIN_DAYS;
  return 0;
}
function winYear(now) { const d = new Date(now || Date.now()); return d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear(); }
function winState() {
  const W = DB.winter || { mode: 'auto', day: 0 }, auto = winAuto();
  const open = W.mode === 'on' || (W.mode === 'auto' && auto > 0);
  return { open, mode: W.mode, day: open ? (W.day || auto || WIN_DAYS) : 0, auto, forced: W.day || 0, year: winYear() };
}
const winOpen = () => winState().open;
function advSync(u) { const y = winYear(); if (u.adv.y !== y) u.adv = { y, d: [] }; }
const winCount = u => { let n = 0; for (const p of WIN_PETS) if (u.pets[p.id] > 0) n += 1; return n; };

// the 25 doors. coins x = that many times (400 x level + 2000); fl = snowflakes; dr = drapkins; egg = [kind, n]; pet = a random winter pet of that rarity; cos = a cosmetic
const ADVENT = [null,
  { e: '❄️', fl: 25, egg: ['snow', 1] }, { e: '🪙', coins: 1 }, { e: '🎃', dr: 10 }, { e: '⛄', egg: ['snow', 2] }, { e: '❄️', fl: 40 },
  { e: '🐾', pet: 'Rare' }, { e: '🎅', cos: 'hat_santa' }, { e: '❄️', fl: 60 }, { e: '🎄', egg: ['ever', 1] }, { e: '🪙', coins: 3 },
  { e: '🎃', dr: 25 }, { e: '🐾', pet: 'Epic' }, { e: '❄️', fl: 80 }, { e: '⛄', egg: ['snow', 5] }, { e: '🧝', cos: 'skin_elf' },
  { e: '🪙', coins: 6 }, { e: '🎁', egg: ['gift', 1] }, { e: '❄️', fl: 120 }, { e: '🐾', pet: 'Legendary' }, { e: '🎃', dr: 60 },
  { e: '🌠', egg: ['aurora', 1] }, { e: '👸', cos: 'hat_snowcrown', fl: 50 }, { e: '❄️', fl: 200 }, { e: '🎁', pet: 'Mythic', egg: ['ever', 2] },
  { e: '🎅', pet: 'Divine', fl: 300, egg: ['aurora', 2], cos: 'entry_sleigh' }
];
function advText(a) {
  const t = [];
  if (a.coins) t.push('🪙 coins');
  if (a.fl) t.push('❄️ ' + a.fl);
  if (a.dr) t.push('🎃 ' + a.dr);
  if (a.egg) t.push(EGGS[a.egg[0]].e + ' ' + EGGS[a.egg[0]].n + (a.egg[1] > 1 ? ' x' + a.egg[1] : ''));
  if (a.pet) t.push('🐾 a ' + a.pet + ' winter pet');
  if (a.cos) t.push('👑 ' + COSM[a.cos].n);
  return t.join(' + ');
}
const ADV_PUB = ADVENT.slice(1).map((a, i) => ({ d: i + 1, e: a.e, t: advText(a) }));
for (const a of ADVENT.slice(1)) { if (a.cos && !COSM[a.cos]) throw new Error('advent calendar: unknown cosmetic ' + a.cos); if (a.egg && !EGGS[a.egg[0]]) throw new Error('advent calendar: unknown egg ' + a.egg[0]); }
function advGrant(u, d) {   // → what the door gave (and the pets that hatched, for the hatch screen)
  const sp = ADVENT[d], out = { coins: 0, fl: 0, dr: 0, cos: null, kind: null }, hatch = [];
  editUser(u, x => {
    advSync(x);
    x.adv.d.push(d); x.adv.d.sort((p, q) => p - q);
    if (sp.coins) { out.coins = Math.round(sp.coins * (400 * x.level + 2000)); x.coins += out.coins; }
    if (sp.fl) { out.fl += flx(sp.fl); x.flakes += flx(sp.fl); }
    if (sp.dr) { out.dr = drapx(sp.dr); x.drapkins += out.dr; }
    if (sp.egg) {
      out.kind = sp.egg[0];
      for (let i = 0; i < sp.egg[1]; i++) { const e = rollEgg(sp.egg[0]); addPet(x, e.p.id, 1); if (e.shiny) x.sh[e.p.id] = true; x.q.eggs += 1; x.st.eggs += 1; hatch.push({ id: e.p.id, tier: e.tier, shiny: e.shiny }); }
    }
    if (sp.pet) { const p = winPetPick([sp.pet]); addPet(x, p.id, 1); hatch.push({ id: p.id, tier: p.tier, shiny: false }); }
    if (sp.cos) {
      if (!x.cos[sp.cos]) { x.cos[sp.cos] = 1; const z = COSM[sp.cos]; if (z && !x.look[z.slot]) x.look[z.slot] = sp.cos; out.cos = sp.cos; }
      else { x.flakes += 40; out.fl += 40; }   // already owned: snowflakes instead
    }
  });
  out.hatch = hatch;
  return out;
}
H.advopen = function (c, m) {
  const u = c.user, st = winState();
  if (!st.open) return toast(c, '❄️ The advent calendar opens with the winter event.', 'bad');
  const d = Math.floor(Number(m && m.day));
  if (!(d >= 1 && d <= WIN_DAYS)) return;
  if (d > st.day) return toast(c, `🔒 Door ${d} opens on day ${d}.`, 'bad');
  advSync(u);
  if (u.adv.d.includes(d)) return toast(c, `You already opened door ${d}.`);
  const out = advGrant(u, d);
  c.send({ t: 'advres', day: d, fl: out.fl, coins: out.coins, dr: out.dr, cos: out.cos, kind: out.kind, hatch: out.hatch });
  if (out.hatch.length) c.send({ t: 'hatch', list: out.hatch, kind: out.kind || 'snow' });
  sendMe(c);
};

// the snowflake market (eggs and winter cosmetics are bought with the normal egg / style buttons)
const WIN_SHOP = [
  { id: 'xp30w', n: 'XP Elixir', e: '⭐', d: 'Double XP for 30 minutes', price: 25 },
  { id: 'coin30w', n: 'Gold Rush Potion', e: '💰', d: 'Double coins for 30 minutes', price: 25 },
  { id: 'tonicw', n: 'Tonic x3', e: '🧪', d: 'Three damage tonics for your next fights', price: 30 },
  { id: 'wardw', n: 'Ward x3', e: '🛡️', d: 'Three starting shields', price: 30 },
  { id: 'drapw', n: '10 Drapkins', e: '🎃', d: 'Spend snowflakes, get drapkins', price: 20 },
  { id: 'relicw', n: 'Relic Crate', e: '🏺', d: 'A relic crate, opened for you', price: 40 }
];
H.wbuy = function (c, m) {
  const u = c.user, it = WIN_SHOP.find(x => x.id === String(m && m.id || ''));
  if (!it) return;
  if (!winOpen()) return toast(c, '❄️ The winter shop is closed right now.', 'bad');
  const pr = Math.max(1, Math.ceil(it.price * evMult('shop')));
  if (u.flakes < pr) return toast(c, 'Not enough snowflakes');
  let info = null;
  editUser(u, x => {
    x.flakes -= pr;
    if (it.id === 'xp30w') x.boostXp = Math.max(Date.now(), x.boostXp || 0) + 30 * 60000;
    else if (it.id === 'coin30w') x.boostCoin = Math.max(Date.now(), x.boostCoin || 0) + 30 * 60000;
    else if (it.id === 'tonicw') x.inv.tonic = (x.inv.tonic || 0) + 3;
    else if (it.id === 'wardw') x.inv.ward = (x.inv.ward || 0) + 3;
    else if (it.id === 'drapw') x.drapkins += drapx(10);
    else if (it.id === 'relicw') { info = giveRelic(x, rollRelic().id); if (!x.rl.length) x.rl = [info.id]; }
  });
  if (info) c.send({ t: 'crate', list: [info] });
  toast(c, `${it.e} ${it.n} — done!`, 'good');
};

function winPush() { all({ t: 'winter', W: winState() }); for (const cn of online.values()) sendMe(cn); }
let winSig = JSON.stringify(winState());
setInterval(() => { const sg = JSON.stringify(winState()); if (sg !== winSig) { winSig = sg; winPush(); } }, 30000).unref();   // midnight opens the next door for everybody
function setWinter(c, mode, day) {
  const was = winOpen();
  if (mode) DB.winter.mode = mode;
  if (day !== undefined) DB.winter.day = day;
  DB.winter.set = true;
  saveSoon();
  winSig = JSON.stringify(winState());
  winPush();
  const now = winOpen();
  if (!was && now) all({ t: 'announce', text: '❄️ WINTER WONDERLAND is open! Advent calendar, winter eggs, Snow Siege and limited winter pets — tap the ❄️ WINTER button!', from: c.user.name, sec: 9, style: 'gold' });
  else if (was && !now) all({ t: 'announce', text: '❄️ The winter event has ended. Your winter pets and cosmetics are yours to keep!', from: c.user.name, sec: 6, style: 'gold' });
}
function winStatus() {
  const st = winState(), on = onlineConns().length;
  const own = Object.values(DB.users).filter(u => winCount(u) > 0).length;
  return `❄️ Winter is ${st.open ? 'OPEN' : 'CLOSED'} · switch: ${st.mode}${st.mode === 'auto' ? ' (open Dec 1 - Jan 6, now ' + (st.auto ? 'inside' : 'outside') + ' that window)' : ''} · calendar day ${st.day}/${WIN_DAYS}${st.forced ? ' (forced)' : ''} · ${WIN_PETS.length} winter pets, ${WBOSS.length} winter bosses · ${own} player(s) own winter pets · ${on} online`;
}

// ---- admin commands (category "Winter")
def('winter', 'winter [on|off|auto|status]   (the Winter Wonderland event: advent calendar, winter eggs, Snow Siege, winter shop. auto = every Dec 1 - Jan 6)', 'Winter', (c, a) => {
  const k = key(a.map(key).find(x => x && !['event', 'mode', 'wonderland', 'the', 'is', 'now', 'please'].includes(x)) || 'status');   // "winter event on" works too
  if (['on', 'open', 'start', 'yes', 'enable', 'activate'].includes(k)) setWinter(c, 'on');
  else if (['off', 'close', 'stop', 'no', 'disable'].includes(k)) setWinter(c, 'off');
  else if (k === 'auto') setWinter(c, 'auto');
  else if (k !== 'status') return 'winter on | winter off | winter auto | winter status\n' + winStatus();
  return winStatus();
});
def('winterday', 'winterday <1-25|auto>   (pretend it is that day of the advent calendar)', 'Winter', (c, a) => {
  const k = key(a[0]);
  if (!k) return winStatus();
  if (k === 'auto') setWinter(c, null, 0); else setWinter(c, null, num(k, 1, 1, WIN_DAYS));
  return winStatus();
});
def('snow', 'snow [minutes]   (a snowfall on every screen + snowflakes pour on everyone; default 5 min)', 'Winter', (c, a) => {
  const m2 = num(a[0], 5, 1, 240); startEvent('flakestorm', m2, false);
  return `❄️ It is snowing for ${m2} minute(s): snowflakes pour on everyone online.`;
});
def('winterlist', 'winterlist [rarity]   (the 64 winter pets, by rarity)', 'Winter', (c, a) => {
  const tr = tierArg(a[0]);
  return (tr ? [tr] : TIERS).map(t2 => `${t2}: ` + WIN_BY_TIER[t2].map(p => `${p.e}${p.id}`).join(' ')).join('\n');
});
const winPetArg = k0 => { const k = key(k0).replace(/\s+/g, ''); if (!k) return null; return WIN_MAP[k] || WIN_PETS.find(p => key(p.n).replace(/\s+/g, '') === k) || WIN_PETS.find(p => p.id.startsWith(k)) || WIN_PETS.find(p => p.id.includes(k)) || null; };
def('winterpet', 'winterpet <user|all> [pet|rarity|random] [n]   (give limited winter pets: winterpet bob snowmansupreme · winterpet all Rare 2)', 'Winter', (c, a) => {
  const w = a[1] ? key(a[1]) : 'random', n = num(a[2], 1, 1, 50);
  const one = () => { const tr = tierArg(w); return w === 'random' ? pick(WIN_PETS) : tr ? pick(WIN_BY_TIER[tr]) : winPetArg(w); };
  if (isAll(a[0])) { if (!one()) return 'Unknown winter pet. Type: winterlist'; let got = ''; const cnt = eachOnline(u => { const p = one(); editUser(u, x => addPet(x, p.id, n)); got = p.e + ' ' + p.n; }); return `Gave winter pets (${n} each) to ${cnt} online player(s), e.g. ${got}`; }
  const t = userArg(a[0]); if (!t) return 'Usage: winterpet <user|all> [pet|rarity|random] [n]';
  const got = [];
  for (let i = 0; i < (tierArg(w) || w === 'random' ? n : 1); i++) { const p = one(); if (!p) return 'Unknown winter pet. Type: winterlist'; editUser(t, x => addPet(x, p.id, tierArg(w) || w === 'random' ? 1 : n)); got.push(p.e); }
  return `${t.name} got ${got.join(' ')}`;
});
def('winterpets', 'winterpets <user>   (one of EVERY limited winter pet)', 'Winter', (c, a) => {
  const t = userArg(a[0]) || c.user;
  editUser(t, x => { for (const p of WIN_PETS) if (!(x.pets[p.id] > 0)) addPet(x, p.id, 1); });
  return `${t.name} now has all ${WIN_PETS.length} winter pets.`;
});
def('winteregg', 'winteregg <user|all> [snow|ever|gift|aurora] [n]   (free winter eggs, they see the hatch)', 'Winter', (c, a) => {
  const kind = ['snow', 'ever', 'gift', 'aurora'].includes(key(a[1])) ? key(a[1]) : 'snow', n = num(/^\d+$/.test(String(a[1])) ? a[1] : a[2], 1, 1, 10);
  if (isAll(a[0])) { const cnt = eachOnline(u => { hatchFor(u, n, kind); }); return `${EGGS[kind].e} ${n} ${EGGS[kind].n}(s) hatched for ${cnt} online player(s)`; }
  const t = userArg(a[0]); if (!t) return 'Usage: winteregg <user|all> [snow|ever|gift|aurora] [n]';
  const out = hatchFor(t, n, kind);
  return `${t.name} hatched ${out.map(o => (petById(o.id) || {}).e + (o.shiny ? '✨' : '')).join(' ')}`;
});
def('winterbosses', 'winterbosses   (the 12 winter bosses: summon_<id> [me|all|name] [diff] [minutes] [now])', 'Winter', () => `${WBOSS.length} winter bosses:\n` + WBOSS.map(b => `  ${b.e} ${b.id.padEnd(12)} ${b.n} — ${b.sub}`).join('\n'));
def('summon_winter', 'summon_winter [me|all|name,..] [diff 0-2] [minutes] [now]   (a random winter boss on the front page)', 'Winter', (c, a) => summonBoss(c, pick(WBOSS), a[0], a.slice(1)));
def('flakes', 'flakes <user|all> <n>   (give snowflakes, or take them with a minus: flakes bob -50)', 'Winter', (c, a) => {
  const n = Math.round(num(a[1], 100, -1e9, 1e9));
  if (isAll(a[0])) { const cnt = eachOnline(u => editUser(u, x => { x.flakes = Math.max(0, x.flakes + n); })); return `${n >= 0 ? 'Gave' : 'Took'} ${Math.abs(n)} ❄️ ${n >= 0 ? 'to' : 'from'} ${cnt} online player(s)`; }
  const t = userArg(a[0]) || c.user; editUser(t, x => { x.flakes = Math.max(0, x.flakes + n); });
  return `${t.name} now has ${t.flakes} ❄️`;
});
def('advent', 'advent <user> <open <day>|all|reset|status>   (manage a player\'s advent calendar)', 'Winter', (c, a) => {
  const t = userArg(a[0]) || c.user, k = key(a[1] || 'status');
  if (k === 'reset') { editUser(t, x => { x.adv = { y: winYear(), d: [] }; }); return `${t.name}'s advent calendar is reset.`; }
  if (k === 'all') { let n = 0; for (let d = 1; d <= WIN_DAYS; d++) { advSync(t); if (!t.adv.d.includes(d)) { advGrant(t, d); n += 1; } } const cn = online.get(key(t.name)); if (cn) toast(cn, '🎄 An admin opened all your advent doors!', 'good'); return `Opened ${n} door(s) for ${t.name}.`; }
  if (k === 'open') { const d = num(a[2], 1, 1, WIN_DAYS); advSync(t); if (t.adv.d.includes(d)) return `Door ${d} was already open.`; const o = advGrant(t, d); return `Opened door ${d} for ${t.name}: ${advText(ADVENT[d])}`; }
  advSync(t);
  return `${t.name}: ${t.adv.d.length}/${WIN_DAYS} doors open (${t.adv.d.join(', ') || 'none'}) · ${t.flakes} ❄️ · ${winCount(t)}/${WIN_PETS.length} winter pets · siege best ${t.ws.best}/${SIEGE_WAVES}, ${t.ws.wins} win(s), ${t.ws.boss} winter boss kill(s)`;
});
def('siege', 'siege [user|all]   (start a Snow Siege for a player, or pull everyone online into their own siege)', 'Winter', (c, a) => {
  const conns = a[0] ? targetConns(c, a[0]) : targetConns(c, 'me');
  if (!conns.length) return 'Nobody to fight. Use: me, all, or an online player name.';
  for (const cn of conns) { if (cn.room || cn.queue || cn.pen || cn.spec) leaveAll(cn); startRoom('winter', [cn], { diff: 0 }); toast(cn, '❄️ Snow Siege! Break the siege: 15 waves.', 'ach'); }
  if (isAll(a[0])) all({ t: 'announce', text: '❄️ SNOW SIEGE! Every player is pulled into the snow!', from: c.user.name, sec: 6, style: 'red' });
  return `Started Snow Siege for ${conns.length} player(s).`;
});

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
    const pet = petById(p.id); if (!pet || pet.own) continue;   // owner pets cannot be traded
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
      const p = petById(it.id); if (!p || p.own) continue;   // owner pets are not recycled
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
const baseArg = s2 => { const p = petArg(s2); return p && !p.v && !p.hy && !p.own && !p.win ? p : null; };   // only the 280 normal pets can be Neon / Mega / fused (owner and winter pets cannot)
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
const apetsPayload = (t, viewer) => { // an owner's pet list: other admins only see how many owner pets there are, never the pets themselves
  if (viewer && viewer.owner) return { t: 'apets', name: t.name, pets: t.pets, sh: t.sh, equip: t.equip, hid: 0 };
  const pets = {}, sh = {}; let hid = 0;
  for (const id of Object.keys(t.pets)) { if (OWN_MAP[id]) hid += t.pets[id]; else { pets[id] = t.pets[id]; if (t.sh[id]) sh[id] = t.sh[id]; } }
  return { t: 'apets', name: t.name, pets, sh, equip: t.equip.filter(id => !OWN_MAP[id]), hid };
};
H.apets = (c, m) => { // an admin opens a player's pet list
  if (!c.user || !c.user.admin) return;
  const t = find(String((m && m.name) || '')); if (!t) return toast(c, 'Unknown player', 'bad');
  c.send(apetsPayload(t, c.user));
};
H.adelpet = (c, m) => { // an admin deletes pets from that list
  if (!c.user || !c.user.admin || !m) return;
  const t = find(String(m.name || '')); if (!t) return toast(c, 'Unknown player', 'bad');
  if (shielded(c, t)) return toast(c, SHIELD_MSG(t), 'bad');
  let how;
  if (m.id) { const id = String(m.id).slice(0, 80); if (!petById(id) && !t.pets[id]) return toast(c, 'Unknown pet', 'bad'); how = { id, n: m.n === 'all' ? 'all' : m.n }; }
  else if (m.mode === 'all' || m.mode === 'dupes') how = { mode: m.mode };
  else if (m.mode === 'tier' && TIERS.includes(m.tier)) how = { mode: 'tier', tier: m.tier };
  else return;
  const n = removePets(t, how);
  console.log(`[admin] ${c.user.name} deleted ${n} pet(s) from ${t.name} (${JSON.stringify(how)})`);
  toast(c, n ? `🗑️ Deleted ${n} pet${n === 1 ? '' : 's'} from ${t.name}` : 'Nothing to delete', n ? 'ach' : 'bad');
  c.send(apetsPayload(t, c.user));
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
const petArg = s2 => { const k = key(s2); if (!k) return null; return petById(k) || PETS.find(p => p.id === k) || PETS.find(p => key(p.n) === k) || PETS.find(p => key(p.n).startsWith(k)) || PETS.find(p => p.id.startsWith(k))
  || WIN_PETS.find(p => key(p.n).replace(/\s+/g, '') === k.replace(/\s+/g, '')) || OWN_PETS.find(p => key(p.n).replace(/\s+/g, '') === k.replace(/\s+/g, '')) || OWN_PETS.find(p => p.id.startsWith(k.replace(/\s+/g, ''))) || OWN_PETS.find(p => key(p.n).replace(/\s+/g, '').includes(k.replace(/\s+/g, ''))) || null; };
const tierArg = s2 => TIERS.find(t2 => key(t2) === key(s2)) || null;
const rndPet = tiers => pick(tiers ? PETS.filter(p => tiers.includes(p.tier)) : PETS);
function petGive(t, p, n) { if (p.own && !t.owner) return false; editUser(t, x => addPet(x, p.id, n)); return true; }   // owner pets only ever go to owners
def('givepet', 'givepet <user|all> <pet> [n]   (pet = id or name, e.g. dragon)', 'Pets', (c, a) => {
  if (isAll(a[0])) { const p0 = petArg(a[1]); if (!p0) return 'Unknown pet. Type: petlist'; const n0 = num(a[2], 1, 1, 99); const cnt = eachOnline(u => petGive(u, p0, n0)); return `Gave ${n0}x ${p0.e} ${p0.n} to ${cnt} online player(s)`; }
  const t = userArg(a[0]), p = petArg(a[1]);
  if (!t) return 'Usage: givepet <user> <pet> [n] — unknown player';
  if (!p) return 'Unknown pet. Type: petlist';
  const n = num(a[2], 1, 1, 99);
  if (!petGive(t, p, n)) return `👑 ${p.n} is an OWNER pet: only owners can have it, and ${t.name} is not an owner.`;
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
def('petlist', 'petlist [tier]   (every pet id; owners: petlist owner shows the 120 owner pets)', 'Pets', (c, a) => {
  if (key(a[0]) === 'owner') return c.user.owner ? `👑 ${OWN_PETS.length} owner pets:\n` + OWN_PETS.map(p => `${p.e}${p.id}`).join(' ') : '👑 Owners only.';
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
const eachOnline = fn => { let n = 0; for (const cn of onlineConns()) { if (fn(cn.user, cn) !== false) n += 1; } return n; };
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
  'Just type what you want. For example:',
  '  poll Best pet? dog, cat, dragon      start a poll (poll end  shows the winner)',
  '  announce Hello everyone!             a big message on every screen',
  '  give me 1000 coins                   also: give bob 50 drapkins · give everyone 500 coins · give bob a dragon',
  '  steal on   /   steal off             open or close Steal a Pet for everybody (it is free)',
  '  happy hour 30                        start an event for 30 minutes · end events  stops them',
  '  who                                  who is online · kick bob · ban bob · mute bob',
  `  cmds <word>                          search all ${Object.keys(CM).length} commands (try: cmds pet)  ·  help <category> lists one group`
].join('\n');
CMETA.help = ['help [category]', 'Help'];
for (const n of Object.keys(CM)) if (!CMETA[n]) CMETA[n] = [n, n.match(/^(ban|unban|tempban|mute|unmute|kick)$/) ? 'Moderation' : n.match(/^(poll|endpoll|motd|say)$/) ? 'Messaging' : n.match(/^(event|endevent|events)$/) ? 'Events' : n.match(/^(lock|slow|maint)$/) ? 'Server' : 'Players'];
function cmdList(u) { return Object.keys(CM).filter(n => !OWNER_ONLY.has(n) || (u && u.owner)).map(n => [n, CMETA[n][0], CMETA[n][1]]); }

/* ============================ HTTP + WS SERVER ============================ */
/* ============================ v10: STEAL A PET — the world ============================
   A multiplayer mode in the style of the Roblox "Steal a Brainrot" servers.
     · Up to 8 players share a world: 8 bases around a long red carpet. Random pets ride the carpet, each with a price that depends on its rarity.
     · Run next to one and BUY it (first come, first served): it goes onto a pedestal in your base and earns cash every second.
     · Bases can be robbed: stand at a pedestal in somebody else's base and STEAL (1.8 s), then carry the pet back to your own base.
       Hit a thief with your BAT and they drop it (it flies back to its owner). LOCK your base for 40 s to keep everybody out.
     · Admins summon pets onto the carpet, give cash / coins / drapkins, and start ADMIN ABUSE events (crabs, meteors, cash rain ...).
   The server decides everything (prices, who buys first, who steals, what happens to a carried pet). A pet being stolen never leaves its owner's
   account until the thief has really walked it into their own base, so a crash, a disconnect or a bonk can never lose or duplicate a pet. */
const SP_BX = [-39, -13, 13, 39];
const SP_ORDER = [0, 4, 1, 5, 2, 6, 3, 7];
const spSide = i => (i < 4 ? -1 : 1);
const spBaseC = i => [SP_BX[i % 4], spSide(i) * 19];
const spSlotXZ = (i, s) => [SP_BX[i % 4] + ((s % 5) - 2) * 4.6, spSide(i) * (14 + (s < 5 ? 0 : 6.5))];
const spInBase = (i, x, z) => Math.abs(x - SP_BX[i % 4]) < SP.HW - 0.3 && z * spSide(i) > SP.FRONT + 0.3 && z * spSide(i) < SP.BACK - 0.3;
const spAnyBase = (x, z) => { for (let i = 0; i < 8; i++) if (spInBase(i, x, z)) return i; return -1; };
const SP_WALLS = [];
for (let i = 0; i < 8; i++) {
  const cx = SP_BX[i % 4], sd = spSide(i), hw = SP.HW, t = 0.5, zf = sd * SP.FRONT, zb = sd * SP.BACK, z0 = Math.min(zf, zb), z1 = Math.max(zf, zb);
  SP_WALLS.push({ x0: cx - hw - t, x1: cx - hw + t, z0, z1 }, { x0: cx + hw - t, x1: cx + hw + t, z0, z1 }, { x0: cx - hw, x1: cx + hw, z0: zb - t, z1: zb + t },
    { x0: cx - hw - t, x1: cx - SP.GATE, z0: zf - t, z1: zf + t }, { x0: cx + SP.GATE, x1: cx + hw + t, z0: zf - t, z1: zf + t },
    { x0: cx - SP.GATE, x1: cx + SP.GATE, z0: zf - t, z1: zf + t, gate: i });   // the last piece is the laser gate: it only blocks while the base is locked
}
const r2 = v => Math.round(v * 100) / 100;
function spPush(x, z, lk) { // push a player (a circle) out of every wall; lk(i) says whether the gate of base i is closed for this player
  for (let pass = 0; pass < 2; pass++) {
    for (const w of SP_WALLS) {
      if (w.gate != null && !lk(w.gate)) continue;
      const qx = Math.min(w.x1, Math.max(w.x0, x)), qz = Math.min(w.z1, Math.max(w.z0, z));
      const dx = x - qx, dz = z - qz, d2 = dx * dx + dz * dz;
      if (d2 >= SP.R * SP.R) continue;
      if (d2 > 1e-9) { const d = Math.sqrt(d2), k = (SP.R - d) / d; x += dx * k; z += dz * k; }
      else { const l = x - w.x0, rr = w.x1 - x, tt = z - w.z0, bb = w.z1 - z, m = Math.min(l, rr, tt, bb); if (m === l) x = w.x0 - SP.R; else if (m === rr) x = w.x1 + SP.R; else if (m === tt) z = w.z0 - SP.R; else z = w.z1 + SP.R; }
    }
  }
  return [Math.min(SP.W / 2 - SP.R, Math.max(-SP.W / 2 + SP.R, x)), Math.min(SP.D / 2 - SP.R, Math.max(-SP.D / 2 + SP.R, z))];
}

/* ---------- the admin abuse events (every one is a console command: sp_<id> [seconds]) ----------
   m = rules that change while it runs.  sp = something special the world does (crabs, meteors, falling cash ...). */
const SPE = [], SPE_MAP = Object.create(null);
let spG = 'carpet';   // the group the next events belong to (the admin panel shows them in sections)
const spe = (id, e, name, secs, desc, m, sp) => { const o = { id, e, name, secs, desc, m: m || {}, sp: sp || null, g: spG }; SPE.push(o); SPE_MAP[id] = o; };
// the red carpet
spG = 'carpet';
spe('sale', '🏷️', 'HALF-PRICE CARPET', 120, 'Every pet on the carpet costs half.', { price: 0.5 });
spe('megasale', '🔥', '90% OFF CARPET', 90, 'Every pet costs a tenth. Buy everything!', { price: 0.1 });
spe('free', '🆓', 'FREE PETS', 60, 'Everything on the carpet costs $0.', { price: 0 });
spe('inflation', '📈', 'INFLATION', 120, 'Prices x3 but every pet earns x3 cash.', { price: 3, inc: 3 });
spe('turbo', '🚀', 'TURBO CARPET', 120, 'The carpet is 3x faster and brings 2x more pets.', { belt: 3, spawn: 2.2 });
spe('snail', '🐌', 'SNAIL CARPET', 120, 'The carpet crawls: plenty of time to shop.', { belt: 0.3, spawn: 0.7 });
spe('reverse', '⏪', 'REVERSE CARPET', 120, 'The carpet runs backwards!', { dir: -1 });
spe('stampede', '🐾', 'PET STAMPEDE', 5, '30 pets burst onto the carpet at once.', {}, { k: 'burst', n: 30 });
spe('parade', '🎺', 'RARITY PARADE', 5, 'One pet of every rarity, Common to OG.', {}, { k: 'parade' });
spe('jackpot', '🎰', 'JACKPOT CARPET', 120, 'Only Legendary or better pets spawn.', { floor: 3, spawn: 1.3 });
spe('godpets', '👑', 'GOD PET PARADE', 120, 'Only Mythic or better pets spawn.', { floor: 4, spawn: 1.2 });
spe('secret', '🕵️', 'SECRET GIVEAWAY', 90, 'Secret and OG pets for almost nothing.', { floor: 6, price: 0.02 });
spe('luck5', '🍀', 'LUCKY CARPET x5', 180, 'Rare pets are 5x more likely.', { luck: 5 });
spe('luck25', '🍀', 'SUPER LUCK x25', 120, 'Rare pets are 25x more likely.', { luck: 25 });
spe('neonparade', '🟢', 'NEON PARADE', 150, 'Most pets are glowing Neon or Mega.', { neon: 0.6, mega: 0.1 });
spe('megamania', '🌈', 'MEGA MANIA', 120, 'Every pet is a rainbow Mega Neon.', { megaAll: true });
// cash
spG = 'cash';
spe('income2', '💰', '2x CASH', 300, 'Every pet earns double.', { inc: 2 });
spe('income5', '💰', '5x CASH', 180, 'Every pet earns 5x.', { inc: 5 });
spe('income10', '💸', '10x CASH', 120, 'Every pet earns 10x.', { inc: 10 });
spe('goldhour', '🥇', 'GOLDEN HOUR', 300, '3x cash and half-price pets.', { inc: 3, price: 0.5 });
spe('bonanza', '😈', 'BONANZA (ADMIN ABUSE)', 120, '25x cash, 90% off, lucky and fast. Everything is broken.', { inc: 25, price: 0.1, luck: 5, belt: 2, spawn: 2 });
// fighting and stealing
spG = 'fight';
spe('nolocks', '🔓', 'NO LOCKS', 120, 'Base locks are switched off: every base is open.', { nolock: true });
spe('batfest', '🏏', 'BAT FEST', 120, 'Bats recharge in a flash and send people flying.', { batcd: 0.3, kb: 2 });
spe('ninja', '🥷', 'NINJA HOUR', 120, 'Stealing takes a quarter of the time.', { steal: 0.25 });
spe('fortress', '🧱', 'FORTRESS', 120, 'Stealing takes 4x longer.', { steal: 4 });
spe('heavy', '🎒', 'HEAVY PETS', 120, 'Stolen pets are heavy: carriers move at half speed.', { carry: 0.5 });
spe('zoom', '💨', 'ZOOM', 120, 'Everybody runs 1.8x faster.', { spd: 1.8 });
spe('sloth', '🦥', 'SLOTH HOUR', 120, 'Everybody moves at 60% speed.', { spd: 0.6 });
spe('peace', '🕊️', 'PEACE', 120, 'No bats and no stealing. Just shopping.', { nosteal: true, nobat: true });
// looks
spG = 'looks';
spe('disco', '🪩', 'DISCO FLOOR', 120, 'Disco lights and 2x cash.', { inc: 2, vis: 'disco' });
spe('blackout', '🌑', 'BLACKOUT', 90, 'The lights go out and stealing is twice as fast.', { steal: 0.5, vis: 'dark' });
// hazards
spG = 'hazards';
spe('crabs', '🦀', 'CRAB EVENT', 120, 'Crabs invade! They pinch (stun and drop what you carry). Bonk them for cash.', {}, { k: 'crabs', n: 8, hp: 3 });
spe('crabking', '👑', 'CRAB KINGS', 120, 'Four giant crabs with 10 HP each. Big bounties.', {}, { k: 'crabs', n: 4, hp: 10, big: 1 });
spe('meteors', '☄️', 'METEOR SHOWER', 120, 'Meteors rain down. Move when the ring appears!', {}, { k: 'meteors' });
spe('lightning', '⚡', 'LIGHTNING STORM', 120, 'Lightning hunts players. Run out of the ring!', {}, { k: 'bolts' });
spe('tsunami', '🌊', 'TSUNAMI', 90, 'A giant wave sweeps over the carpet and aisles.', {}, { k: 'wave' });
spe('nyan', '🌈', 'NYAN CAT', 60, 'Nyan Cat flies over the world and drops cash.', {}, { k: 'nyan' });
// falling rewards
spG = 'rain';
spe('cashrain', '💵', 'CASH RAIN', 60, 'Cash falls from the sky: run into it!', {}, { k: 'orb', o: 'cash', r: 5 });
spe('moneystorm', '💰', 'MONEY STORM', 45, 'Big golden cash falls everywhere.', {}, { k: 'orb', o: 'gold', r: 10 });
spe('coinrain', '🪙', 'COIN RAIN', 60, 'Real coins fall (they go to your account).', {}, { k: 'orb', o: 'coin', r: 4 });
spe('drapkinrain', '🎃', 'DRAPKIN RAIN', 60, 'Drapkins fall (they go to your account).', {}, { k: 'orb', o: 'drap', r: 3 });
spe('giftrain', '🎁', 'GIFT RAIN', 60, 'Gift boxes: cash, coins, drapkins or a free pet.', {}, { k: 'orb', o: 'gift', r: 1.6 });

let spEv = [];                         // running events: { id, until (ms), by }
let spModsC = null, spModsT = 0;
const SP_M0 = () => ({ belt: 1, spawn: 1, price: 1, inc: 1, luck: 1, floor: 0, neon: 0.06, mega: 0.012, megaAll: false, dir: 1, nolock: false, nosteal: false, nobat: false, batcd: 1, kb: 1, steal: 1, carry: 1, spd: 1, vis: '' });
function spMods() {
  const now = Date.now();
  if (spModsC && now - spModsT < 250) return spModsC;
  const M = SP_M0();
  for (const e of spEv) {
    const d = SPE_MAP[e.id]; if (!d || e.until <= now) continue;
    for (const k in d.m) {
      const v = d.m[k];
      if (['belt', 'spawn', 'price', 'inc', 'luck', 'batcd', 'kb', 'steal', 'carry', 'spd', 'dir'].includes(k)) M[k] *= v;
      else if (k === 'floor' || k === 'neon' || k === 'mega') M[k] = Math.max(M[k], v);
      else if (typeof v === 'boolean') M[k] = M[k] || v;
      else M[k] = v;
    }
  }
  M.inc = Math.min(1e6, M.inc); M.luck = Math.min(1e4, M.luck);
  spModsC = M; spModsT = now;
  return M;
}
const spActive = k => spEv.filter(e => e.until > Date.now() && SPE_MAP[e.id] && SPE_MAP[e.id].sp && SPE_MAP[e.id].sp.k === k).map(e => SPE_MAP[e.id].sp);
const spEvList = () => spEv.filter(e => e.until > Date.now()).map(e => { const d = SPE_MAP[e.id]; return { id: e.id, e: d.e, n: d.name, d: d.desc, left: Math.max(0, Math.ceil((e.until - Date.now()) / 1000)), vis: d.m.vis || '' }; });
const spPlayers = () => { let n = 0; for (const w of spWorlds.values()) for (const p of w.ps) if (p) n++; return n; };
const spOpen = () => DB.stlOpen === true;
const spInfoMsg = () => ({ t: 'spinfo', n: spPlayers(), worlds: spWorlds.size, ev: spEvList(), open: spOpen() });
function spFmt(n) { n = Math.floor(n); if (n < 1000) return String(n); const u = ['K', 'M', 'B', 'T', 'Qa']; let i = -1, v = n; while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; } return (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(/\.?0+$/, '') + u[i]; }

const spWorlds = new Map();
let spSeq = 0, spQueue = [];
const spSend = (w, obj) => { const s = JSON.stringify(obj); for (const p of w.ps) if (p && p.c) p.c.raw(s); };
const spEmit = (w, ev) => { w.out.push(ev); };
function spNewWorld() {
  const w = { id: ++spSeq, tm: 0, tick: 0, ps: Array(8).fill(null), bases: [], belt: [], orbs: [], crabs: [], hz: [], out: [], spawnT: 0.5, seq: 0, saveT: 0, crabT: 0, metT: 2, boltT: 3, waveT: 1, nyan: null, orbT: {}, orbSeq: 0 };
  for (let i = 0; i < 8; i++) w.bases.push({ i, lockUntil: 0, lockCd: 0, taken: {} });
  spWorlds.set(w.id, w);
  const M = spMods();
  for (let k = 0; k < 7; k++) spAddBelt(w, spRollPid(M), { x: -SP.BELT * M.dir + M.dir * (8 + k * 13) });  // the carpet is not empty when the first player arrives
  for (const q of spQueue) spAddBelt(w, q.pid, q);                                                         // pets an admin summoned while nobody was playing
  spQueue = [];
  return w;
}
function spAddBelt(w, pid, o) {
  o = o || {};
  const M = spMods();
  const e = { id: ++w.seq, pid, x: o.x != null ? o.x : (M.dir > 0 ? -SP.BELT : SP.BELT), z: (Math.random() - 0.5) * 2.6, hot: Boolean(o.hot), fixed: o.fixed != null ? o.fixed : null };
  w.belt.push(e);
  return e;
}
function spRollPid(M, tier) {
  const lo = tier != null ? tier : Math.max(0, M.floor | 0);
  const wts = SP_WT.map((x, i) => (tier != null ? (i === tier ? 1 : 0) : (i < lo ? 0 : x * (i > 0 ? M.luck : 1))));
  let r = Math.random() * wts.reduce((a, b) => a + b, 0), ti = lo;
  for (let i = 0; i < wts.length; i++) { r -= wts[i]; if (r <= 0) { ti = i; break; } }
  const base = pick(BY_TIER[TIERS[ti]] || PETS);
  let id = base.id;
  const q = Math.random();
  if (M.megaAll || q < M.mega) id = 'mega_' + base.id; else if (q < M.mega + M.neon) id = 'neon_' + base.id;
  return petById(id) ? id : base.id;
}
const spPrice = (e, M) => (e.fixed != null ? e.fixed : Math.round((spVal(e.pid) || { price: 1 }).price * M.price));
function spFreeSlot(st) { for (let i = 0; i < st.cap; i++) if (!st.slots[i]) return i; return -1; }
function spBaseMsg(w, i) { // what is on the pedestals of base i (everybody sees it; the cps and price belong to the pet)
  const p = w.ps[i], st = p ? p.c.user.stl : null, tk = [];
  const sl = [];
  for (let s = 0; s < SP.CAPMAX; s++) {
    const q = st && s < st.cap ? st.slots[s] : null, v = q ? spVal(q.p) : null;
    sl.push(q && v ? [q.p, v.cps, v.price] : 0);
    if (q && w.bases[i].taken[s]) tk.push(s);
  }
  return { t: 'spb', i, o: p ? p.n : null, cap: st ? st.cap : SP.CAP0, sl, tk, lk: Math.max(0, Math.ceil((w.bases[i].lockUntil - Date.now()) / 1000)) };
}
const spBaseSync = (w, i) => spSend(w, spBaseMsg(w, i));
function spLiveCps(w, p) { // what the base earns right now (a pet that is being carried away earns nothing)
  const st = p.c.user.stl, tk = w.bases[p.i].taken; let n = 0;
  for (let s = 0; s < st.cap; s++) { const q = st.slots[s]; if (q && !tk[s]) { const v = spVal(q.p); if (v) n += v.cps; } }
  return n;
}
function spInit(w, p) { // everything a player needs to draw this world
  const M = spMods();
  p.c.send({ t: 'spw', id: w.id, you: p.i, tm: r2(w.tm), bv: r2(SP.BELT_V * M.belt * M.dir), ev: spEvList(), pl: w.ps.filter(Boolean).map(q => ({ i: q.i, n: q.n, cls: q.cls, lk: q.lk })), adm: Boolean(p.c.user.admin) });
  for (let i = 0; i < 8; i++) p.c.send(spBaseMsg(w, i));
  spMe(w, p, M);
}
function spMe(w, p, M) {
  const st = p.c.user.stl, now = Date.now(), b = w.bases[p.i];
  p.c.send({
    t: 'spme', cash: Math.floor(st.cash), cps: r2(p.cps * M.inc), cap: st.cap, bi: p.i, up: st.cap < SP.CAPMAX ? SP_UP[st.cap - SP.CAP0] : 0,
    carry: p.carry ? { pid: p.carry.pid, o: p.carry.o, s: p.carry.s } : null, steal: p.steal ? { o: p.steal.o, s: p.steal.s, t: r2(p.steal.t), d: r2(p.steal.d) } : null,
    batCd: r2(Math.max(0, p.batCd)), lockCd: Math.max(0, Math.ceil((b.lockCd - now) / 1000)), lock: Math.max(0, Math.ceil((b.lockUntil - now) / 1000)),
    spd: r2(SP.SPEED * M.spd * (p.carry ? 0.8 * M.carry : 1)), stun: r2(p.stun),
    st: { bought: st.bought, sold: st.sold, steals: st.steals, stolen: st.stolen, bonks: st.bonks, earned: Math.floor(st.earned), best: st.best, crabs: st.crabs, orbs: st.orbs }
  });
}
function spJoin(c) {
  const u = c.user; if (!u) return;
  if (c.sp) { spInit(c.sp.w, c.sp); return; }
  if (!spOpen() && !c.user.admin) { c.send({ t: 'spdeny', why: 'closed' }); return toast(c, '🔒 Steal a Pet is closed right now. The admin opens it for everyone (it is free) when it is time!', 'bad'); }
  if (c.room || c.queue || c.pen || c.spec || c.wd || c.sq || c.xw) leaveAll(c);
  tradeDrop(c, `${u.name} went to Steal a Pet — trade cancelled.`);
  let w = [...spWorlds.values()].filter(x => x.ps.some(q => !q)).sort((a, b) => b.ps.filter(Boolean).length - a.ps.filter(Boolean).length)[0];
  if (!w) w = spNewWorld();
  const i = SP_ORDER.find(k => !w.ps[k]);
  const st = spUser(u);
  const away = st.seen ? Math.min(1800, (Date.now() - st.seen) / 1000) : 0;
  let off = 0;
  if (away > 60) { off = spCps(u) * away * 0.25; if (off >= 1) { st.cash += off; st.earned += off; } else off = 0; }
  const [cx] = spBaseC(i), sd = spSide(i);
  const p = { c, k: key(u.name), n: u.name, w, i, x: cx, z: sd * (SP.FRONT + 3), f: sd < 0 ? 0 : Math.PI, stun: 0, prot: SP.PROT, kv: null, carry: null, steal: null, batCd: 0, batAnim: 0, mvT: Date.now(), cls: u.cls || 'knight', lk: u.look || {}, cps: spCps(u), lastTell: 0 };
  w.ps[i] = p; c.sp = p;
  w.bases[i].taken = {}; w.bases[i].lockUntil = 0; w.bases[i].lockCd = 0;
  spInit(w, p);
  for (const q of w.ps) if (q && q !== p) q.c.send({ t: 'spj', i, n: p.n, cls: p.cls, lk: p.lk });
  spBaseSync(w, i);
  if (off) toast(c, `💵 Welcome back! Your pets earned $${spFmt(off)} while you were away.`, 'good');
  all(spInfoMsg());
}
function spDropCarry(w, p, quiet) { // a carried pet goes back to the base it came from (it never left the owner's account)
  const cr = p.carry; if (!cr) return;
  p.carry = null;
  if (!cr.orphan && w.bases[cr.o]) { delete w.bases[cr.o].taken[cr.s]; spBaseSync(w, cr.o); }
  if (!quiet) spEmit(w, { k: 'drop', i: p.i, o: cr.o, pid: cr.pid, x: r2(p.x), z: r2(p.z) });
}
function spLeave(c, tell) {
  const p = c.sp; if (!p) return;
  const w = p.w;
  c.sp = null;
  spDropCarry(w, p, true);
  p.steal = null;
  for (const q of w.ps) {
    if (!q || q === p) continue;
    if (q.steal && q.steal.o === p.i) q.steal = null;                // the base is gone: nothing left to steal
    if (q.carry && q.carry.o === p.i) q.carry.orphan = true;         // they keep the pet; the deposit goes to the real owner's account
  }
  w.bases[p.i].taken = {}; w.bases[p.i].lockUntil = 0;
  w.ps[p.i] = null;
  const st = p.c.user && p.c.user.stl; if (st) st.seen = Date.now();
  saveSoon();
  spSend(w, { t: 'spq', i: p.i });
  spBaseSync(w, p.i);
  if (!w.ps.some(Boolean)) spWorlds.delete(w.id);
  if (tell) { c.send({ t: 'spleft' }); sendMe(c); }
  all(spInfoMsg());
}
function spLocked(w, i, p) { const b = w.bases[i]; return b.lockUntil > Date.now() && !spMods().nolock && w.ps[i] !== p; }
function spMove(w, p, nx, nz) { // walk from where the player is to (nx, nz) in small steps so nobody slips through a wall
  const dx = nx - p.x, dz = nz - p.z, n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.35)), lk = i => spLocked(w, i, p);
  let x = p.x, z = p.z;
  for (let k = 0; k < n; k++) { x += dx / n; z += dz / n; [x, z] = spPush(x, z, lk); }
  p.x = x; p.z = z;
}
function spStun(w, p, secs, fx, fz, kb) { // stunned: stops whatever the player was doing, and a carried pet is dropped
  const M = spMods();
  p.stun = Math.max(p.stun, secs); p.steal = null;
  if (p.carry) spDropCarry(w, p);
  const dx = p.x - fx, dz = p.z - fz, d = Math.hypot(dx, dz) || 1;
  const v = Math.min(60, (kb || 4.5) * M.kb * 5);
  p.kv = [dx / d * v, dz / d * v];
}
function spOrb(w, k, x, z) {
  if (w.orbs.length > 120) w.orbs.shift();
  w.orbs.push({ id: ++w.orbSeq, k, x: Math.min(SP.W / 2 - 1, Math.max(-SP.W / 2 + 1, x)), z: Math.min(SP.D / 2 - 1, Math.max(-SP.D / 2 + 1, z)), t0: w.tm });
}
function spRandSpot(w) {
  const ps = w.ps.filter(Boolean);
  if (ps.length && Math.random() < 0.6) { const q = pick(ps); return [q.x + (Math.random() - 0.5) * 20, q.z + (Math.random() - 0.5) * 20]; }
  return [(Math.random() - 0.5) * (SP.W - 8), (Math.random() - 0.5) * (SP.D - 8)];
}
function spPlacePet(u, pid) { // put a pet on the first free pedestal of an account (admin gifts, gift boxes); -1 = no room
  const st = spUser(u), s = spFreeSlot(st);
  if (s < 0) return -1;
  st.slots[s] = { p: pid };
  const v = spVal(pid); if (v) st.best = Math.max(st.best, v.price);
  saveSoon();
  const c = online.get(key(u.name));
  if (c && c.sp) { c.sp.cps = spCps(u); spBaseSync(c.sp.w, c.sp.i); }
  return s;
}
function spOrbGet(w, p, o) {
  const u = p.c.user, st = u.stl, M = spMods();
  const unit = Math.max(40, p.cps * M.inc * 6);        // about six seconds of your income, never less than $40: cash rain matters at every stage of the game
  let txt = '', k = o.k;
  const cash = v => { v = Math.round(v); st.cash += v; st.earned += v; txt = '+$' + spFmt(v); };
  if (k === 'cash') cash(unit * (0.7 + Math.random() * 0.6));
  else if (k === 'gold') cash(unit * 6 * (0.7 + Math.random() * 0.6));
  else if (k === 'coin') { const v = 40 + Math.floor(Math.random() * 80); editUser(u, x => { x.coins += v; }); txt = '+' + v + ' 🪙'; }
  else if (k === 'drap') { const v = drapx(1 + Math.floor(Math.random() * 3)); editUser(u, x => { x.drapkins += v; }); txt = '+' + v + ' 🎃'; }
  else { // gift box
    const q = Math.random();
    if (q < 0.4) cash(unit * 20 * (0.7 + Math.random() * 0.6));
    else if (q < 0.65) { const v = 300 + Math.floor(Math.random() * 300); editUser(u, x => { x.coins += v; }); txt = '+' + v + ' 🪙'; }
    else if (q < 0.85) { const v = drapx(3 + Math.floor(Math.random() * 6)); editUser(u, x => { x.drapkins += v; }); txt = '+' + v + ' 🎃'; }
    else { const b = pick(BY_TIER[Math.random() < 0.9 ? 'Rare' : 'Epic']); if (spPlacePet(u, b.id) >= 0) txt = '🐾 ' + b.n + '!'; else cash(unit * 20); }
  }
  st.orbs += 1;
  spEmit(w, { k: 'orb', i: p.i, o: k, x: r2(o.x), z: r2(o.z), txt });
}

/* ---------- the world step (runs 20 times a second for every world that has players) ---------- */
function spStepSteal(w, p, dt, M) {
  const s = p.steal, v = w.ps[s.o];
  if (!v || p.stun > 0 || M.nosteal) { p.steal = null; return; }
  const [sx, sz] = spSlotXZ(s.o, s.s);
  if (Math.hypot(p.x - sx, p.z - sz) > SP.STEAL_R + 0.5) { p.steal = null; return; }           // walked away: the steal is cancelled
  const q = v.c.user.stl.slots[s.s];
  if (!q || q.p !== s.pid || w.bases[s.o].taken[s.s]) { p.steal = null; return; }
  s.t += dt;
  if (s.t < s.d) return;
  p.steal = null;                                                                              // done: the pet is in the thief's hands (still in the owner's account!)
  w.bases[s.o].taken[s.s] = p.k;
  p.carry = { pid: s.pid, o: s.o, s: s.s, ok: v.k };
  spEmit(w, { k: 'grab', i: p.i, o: s.o, pid: s.pid });
  spBaseSync(w, s.o);
}
function spTryDeposit(w, p) { // a thief walked into their own base with a stolen pet: the pet really changes accounts now
  const cr = p.carry, st = p.c.user.stl, vu = find(cr.ok);
  const orig = vu && vu.stl && vu.stl.slots[cr.s];
  if (!orig || orig.p !== cr.pid) { p.carry = null; if (!cr.orphan && w.bases[cr.o]) { delete w.bases[cr.o].taken[cr.s]; spBaseSync(w, cr.o); } toast(p.c, '💨 The pet got away!', 'bad'); return; }
  const fs = spFreeSlot(st);
  if (fs < 0) { if (w.tm - p.lastTell > 4) { p.lastTell = w.tm; toast(p.c, '📦 Your base is full! Sell a pet or buy a pedestal to keep the stolen pet.', 'bad'); } return; }
  vu.stl.slots[cr.s] = null; st.slots[fs] = { p: cr.pid };
  vu.stl.stolen += 1; st.steals += 1;
  const val = spVal(cr.pid); st.best = Math.max(st.best, val ? val.price : 0);
  if (!cr.orphan && w.bases[cr.o]) delete w.bases[cr.o].taken[cr.s];
  p.carry = null; p.cps = spLiveCps(w, p);
  spBaseSync(w, p.i);
  if (!cr.orphan && w.bases[cr.o]) spBaseSync(w, cr.o);
  spEmit(w, { k: 'stolen', i: p.i, o: cr.o, pid: cr.pid, n: p.n, vn: vu.name });
  const vc = online.get(cr.ok);
  if (vc) { toast(vc, `💔 ${p.n} stole your ${val ? val.n : 'pet'}!`, 'bad'); if (vc.sp) { vc.sp.cps = spLiveCps(vc.sp.w, vc.sp); if (vc.sp.w !== w) spBaseSync(vc.sp.w, vc.sp.i); } }
  toast(p.c, `🥷 You stole ${val ? val.n : 'a pet'} from ${vu.name}!`, 'good');
  saveSoon();
}
function spHitCrab(w, p, cr) {
  cr.hp -= 1;
  const dx = cr.x - p.x, dz = cr.z - p.z, d = Math.hypot(dx, dz) || 1;
  cr.kx = dx / d * 18; cr.kz = dz / d * 18; cr.st = 0.7;
  spEmit(w, { k: 'crabhit', id: cr.id, x: r2(cr.x), z: r2(cr.z) });
  if (cr.hp > 0) return;
  w.crabs.splice(w.crabs.indexOf(cr), 1);
  const st = p.c.user.stl, M = spMods(), unit = Math.round(Math.max(100, p.cps * M.inc * 12) * (cr.big ? 8 : 1));
  st.cash += unit; st.earned += unit; st.crabs += 1;
  spOrb(w, 'cash', cr.x, cr.z);
  spEmit(w, { k: 'crabdie', i: p.i, x: r2(cr.x), z: r2(cr.z), txt: '+$' + spFmt(unit), big: cr.big });
}
function spStepCrab(w, c, dt, ps) {
  c.cd = Math.max(0, c.cd - dt);
  if (c.st > 0) { c.st -= dt; const [x, z] = spPush(c.x + c.kx * dt, c.z + c.kz * dt, () => true); c.x = x; c.z = z; const k = Math.exp(-5 * dt); c.kx *= k; c.kz *= k; return; }
  let tg = null, td = 30;
  for (const p of ps) { if (spAnyBase(p.x, p.z) >= 0) continue; const d = Math.hypot(p.x - c.x, p.z - c.z); if (d < td) { td = d; tg = p; } }
  let tx, tz, spd = c.big ? 3.4 : 4.4;
  if (tg) { tx = tg.x; tz = tg.z; }
  else { c.wt -= dt; if (c.wt <= 0) { c.wt = 2 + Math.random() * 3; c.wx = (Math.random() - 0.5) * 100; c.wz = (Math.random() < 0.5 ? -1 : 1) * (4.5 + Math.random() * 2); } tx = c.wx; tz = c.wz; spd *= 0.5; }
  const dx = tx - c.x, dz = tz - c.z, d = Math.hypot(dx, dz);
  if (d > 0.3) { c.f = Math.atan2(dx, dz); const [x, z] = spPush(c.x + dx / d * spd * dt, c.z + dz / d * spd * dt, () => true); c.x = x; c.z = z; }
  if (tg && td < (c.big ? 2.6 : 1.8) && c.cd <= 0 && tg.prot <= 0) {
    c.cd = 2.2; spStun(w, tg, c.big ? 1.8 : 1.3, c.x, c.z, c.big ? 8 : 5); tg.prot = Math.max(tg.prot, 0.5);
    spEmit(w, { k: 'pinch', i: tg.i, x: r2(c.x), z: r2(c.z) });
  }
}
function spStepHaz(w, dt, M, ps) {
  const n = ps.length, now = Date.now();
  const cs = spActive('crabs')[0];
  if (cs) {
    const want = Math.min(16, Math.round(cs.n * (0.6 + 0.2 * n)));
    w.crabT -= dt;
    if (w.crabs.length < want && w.crabT <= 0) {
      w.crabT = 0.5;
      const sd = Math.random() < 0.5 ? -1 : 1;
      w.crabs.push({ id: ++w.orbSeq, x: sd * (SP.BELT - 2 - Math.random() * 6), z: (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 2), hp: cs.hp, mx: cs.hp, cd: 1.5, st: 0, f: 0, kx: 0, kz: 0, wt: 0, wx: 0, wz: 0, big: cs.big ? 1 : 0 });
    }
  } else if (w.crabs.length) w.crabs.length = 0;
  for (const c of w.crabs) spStepCrab(w, c, dt, ps);
  if (spActive('meteors').length && n) {
    w.metT -= dt;
    if (w.metT <= 0) {
      w.metT = 0.8 / (0.7 + 0.15 * n);
      let x, z; if (Math.random() < 0.55) { const q = pick(ps); x = q.x + (Math.random() - 0.5) * 8; z = q.z + (Math.random() - 0.5) * 8; } else [x, z] = spRandSpot(w);
      w.hz.push({ k: 'met', x, z, r: 5, t: 1.5 });
    }
  }
  if (spActive('bolts').length && n) {
    w.boltT -= dt;
    if (w.boltT <= 0) { w.boltT = 1.6 / (0.7 + 0.2 * n); const q = pick(ps); w.hz.push({ k: 'bolt', x: q.x, z: q.z, r: 2.8, t: 1.1 }); }
  }
  if (spActive('wave').length) { w.waveT -= dt; if (w.waveT <= 0) { w.waveT = 13; const dir = Math.random() < 0.5 ? 1 : -1; w.hz.push({ k: 'wave', x: -dir * 62, z: 0, r: 3.2, t: 99, vx: dir * 16 }); } }
  if (spActive('nyan').length) {
    if (!w.nyan) w.nyan = { t0: w.tm, drop: 0, x: -62, z: 0 };
    const ny = w.nyan; ny.x = -62 + ((w.tm - ny.t0) * 14) % 124; ny.z = 14 * Math.sin((w.tm - ny.t0) * 0.7);
    ny.drop -= dt; if (ny.drop <= 0) { ny.drop = 0.35; spOrb(w, 'gold', ny.x + (Math.random() - 0.5) * 3, ny.z + (Math.random() - 0.5) * 6); }
  } else w.nyan = null;
  for (let k = w.hz.length - 1; k >= 0; k--) {
    const h = w.hz[k];
    if (h.k === 'wave') {
      h.x += h.vx * dt;
      if (Math.abs(h.x) > 66) { w.hz.splice(k, 1); continue; }
      for (const p of ps) if (Math.abs(p.x - h.x) < h.r && Math.abs(p.z) < 8 && spAnyBase(p.x, p.z) < 0 && p.stun <= 0.2) spStun(w, p, 0.5, h.x - Math.sign(h.vx) * 2, p.z, 6);
      continue;
    }
    h.t -= dt;
    if (h.t > 0) continue;
    w.hz.splice(k, 1);
    for (const p of ps) if (Math.hypot(p.x - h.x, p.z - h.z) < h.r) spStun(w, p, h.k === 'met' ? 1.5 : 1.6, h.x, h.z, h.k === 'met' ? 8 : 3);
    spEmit(w, { k: h.k === 'met' ? 'boom' : 'zap', x: r2(h.x), z: r2(h.z) });
    if (h.k === 'met') spOrb(w, 'cash', h.x, h.z);
  }
  for (const e of spEv) {
    const d = SPE_MAP[e.id];
    if (!d || e.until <= now || !d.sp || d.sp.k !== 'orb') continue;
    w.orbT[e.id] = (w.orbT[e.id] || 0) + dt * d.sp.r * (0.6 + 0.2 * n);
    while (w.orbT[e.id] >= 1) { w.orbT[e.id] -= 1; const [x, z] = spRandSpot(w); spOrb(w, d.sp.o, x, z); }
  }
}
function spBroadcast(w, M) {
  const now = Date.now(), ps = w.ps.filter(Boolean);
  const o = {
    t: 'sps', tm: r2(w.tm), bv: r2(SP.BELT_V * M.belt * M.dir),
    pl: ps.map(p => ({ i: p.i, x: r2(p.x), z: r2(p.z), f: r2(p.f), s: (p.stun > 0 ? 1 : 0) | (p.steal ? 2 : 0) | (p.batAnim > 0 ? 4 : 0) | (p.kv ? 8 : 0) | (p.prot > 0 ? 16 : 0), c: p.carry ? p.carry.pid : 0, sp: p.steal ? r2(p.steal.t / p.steal.d) : 0 })),
    cp: w.belt.map(e => ({ id: e.id, p: e.pid, x: r2(e.x), z: r2(e.z), pr: spPrice(e, M), h: e.hot ? 1 : 0 })),
    cr: w.crabs.map(c => ({ id: c.id, x: r2(c.x), z: r2(c.z), hp: c.hp, mx: c.mx, f: r2(c.f), st: c.st > 0 ? 1 : 0, big: c.big })),
    or: w.orbs.map(q => ({ id: q.id, k: q.k, x: r2(q.x), z: r2(q.z), a: r2(w.tm - q.t0) })),
    hz: w.hz.map(h => ({ k: h.k, x: r2(h.x), z: r2(h.z), r: h.r, t: r2(h.t) })),
    lk: w.bases.map(b => (b.lockUntil > now && !M.nolock ? Math.ceil((b.lockUntil - now) / 1000) : 0))
  };
  if (w.nyan) o.hz.push({ k: 'nyan', x: r2(w.nyan.x), z: r2(w.nyan.z), r: 0, t: 0 });
  if (w.out.length) { o.ev = w.out; w.out = []; }
  if (w.tick % 10 === 0) o.bd = ps.map(p => [p.i, p.n, Math.floor(p.c.user.stl.cash), r2(p.cps * M.inc), spCount(p.c.user)]);
  spSend(w, o);
}
function spStep(w, dt, M, now) {
  w.tm += dt; w.tick += 1;
  const ps = w.ps.filter(Boolean);
  for (const p of ps) {
    const st = p.c.user.stl;
    if (p.stun > 0) { p.stun = Math.max(0, p.stun - dt); if (p.stun <= 0) p.prot = Math.max(p.prot, 0.6); }
    if (p.prot > 0) p.prot -= dt;
    if (p.batCd > 0) p.batCd -= dt;
    if (p.batAnim > 0) p.batAnim -= dt;
    if (p.kv) { spMove(w, p, p.x + p.kv[0] * dt, p.z + p.kv[1] * dt); const k = Math.exp(-5 * dt); p.kv[0] *= k; p.kv[1] *= k; if (Math.hypot(p.kv[0], p.kv[1]) < 1.2) p.kv = null; }
    p.cps = spLiveCps(w, p);
    const inc = p.cps * M.inc * dt;
    if (inc > 0) { st.cash = Math.min(9e15, st.cash + inc); st.earned += inc; }
    if (p.steal) spStepSteal(w, p, dt, M);
    if (p.carry && spInBase(p.i, p.x, p.z)) spTryDeposit(w, p);
  }
  // the red carpet
  const bv = SP.BELT_V * M.belt * M.dir;
  for (const e of w.belt) e.x += bv * dt;
  w.belt = w.belt.filter(e => Math.abs(e.x) < SP.BELT + 3);
  w.spawnT -= dt * M.spawn;
  if (w.spawnT <= 0) { w.spawnT += SP.SPAWN; if (w.belt.length < SP.BELT_MAX) spAddBelt(w, spRollPid(M)); }
  spStepHaz(w, dt, M, ps);
  for (let k = w.orbs.length - 1; k >= 0; k--) {
    const o = w.orbs[k], age = w.tm - o.t0;
    if (age > 30) { w.orbs.splice(k, 1); continue; }
    if (age < 1.1) continue;
    for (const p of ps) if (Math.hypot(p.x - o.x, p.z - o.z) < 1.9) { spOrbGet(w, p, o); w.orbs.splice(k, 1); break; }
  }
  if (w.tick % 2 === 0) spBroadcast(w, M);
  if (w.tick % 5 === 0) for (const p of ps) spMe(w, p, M);
  if (w.tm - w.saveT > 10) { w.saveT = w.tm; saveSoon(); }
}
function spTick() {
  const now = Date.now();
  if (spEv.length && spEv.some(e => e.until <= now)) {
    const done = spEv.filter(e => e.until <= now);
    spEv = spEv.filter(e => e.until > now); spModsC = null;
    for (const e of done) { const d = SPE_MAP[e.id]; if (d) for (const w of spWorlds.values()) spEmit(w, { k: 'evend', id: d.id, e: d.e, n: d.name }); }
    all(spInfoMsg());
  }
  if (!spWorlds.size) return;
  const M = spMods();
  for (const w of spWorlds.values()) { try { spStep(w, DT, M, now); } catch (e) { console.error('steal world', e.stack || e.message); } }
}

/* ---------- what the players can do ---------- */
H.spinfo = c => c.send(spInfoMsg());
H.spdefs = c => { if (!c.user.admin) return; c.send({ t: 'spdefs', list: SPE.map(d => ({ id: d.id, e: d.e, n: d.name, secs: d.secs, d: d.desc, g: d.g })) }); };   // the admin panel's list of abuse events
H.spjoin = c => { spJoin(c); };
H.spleave = c => { if (c.sp) spLeave(c, true); };
H.spm = (c, m) => { // the client says where it is; the server only lets it walk at walking speed and never through a wall
  const p = c.sp; if (!p || p.stun > 0 || p.kv) return;
  const nx = Number(m.x), nz = Number(m.z), f = Number(m.f);
  if (!Number.isFinite(nx) || !Number.isFinite(nz)) return;
  const now = Date.now(), dt = Math.min(0.5, (now - p.mvT) / 1000); p.mvT = now;
  const M = spMods(), spd = SP.SPEED * M.spd * (p.carry ? 0.8 * M.carry : 1), allow = spd * dt * 1.5 + 0.8;
  let dx = nx - p.x, dz = nz - p.z; const d = Math.hypot(dx, dz);
  if (d > allow) { dx *= allow / d; dz *= allow / d; }
  spMove(p.w, p, p.x + dx, p.z + dz);
  if (Number.isFinite(f)) p.f = f;
};
H.spbuy = (c, m) => {
  const p = c.sp; if (!p || p.stun > 0) return;
  const w = p.w, M = spMods(), st = c.user.stl;
  const e = w.belt.find(x => x.id === (m.id | 0));
  if (!e) return toast(c, '💨 Too late: that pet is gone!', 'bad');
  if (Math.hypot(e.x - p.x, e.z - p.z) > 7) return toast(c, 'Get closer to the pet to buy it.', 'bad');
  const price = spPrice(e, M);
  if (st.cash < price) return toast(c, `Not enough cash: it costs $${spFmt(price)}.`, 'bad');
  const s = spFreeSlot(st);
  if (s < 0) return toast(c, '📦 Your base is full! Sell a pet or buy another pedestal (BASE button).', 'bad');
  st.cash -= price; st.slots[s] = { p: e.pid }; st.bought += 1;
  const v = spVal(e.pid); st.best = Math.max(st.best, v ? v.price : 0);
  w.belt = w.belt.filter(x => x !== e);
  p.cps = spLiveCps(w, p);
  spBaseSync(w, p.i);
  spEmit(w, { k: 'buy', i: p.i, pid: e.pid, pr: price, x: r2(e.x), z: r2(e.z), s, hot: e.hot ? 1 : 0, n: p.n, ti: v ? v.ti : 0 });
  spMe(w, p, M);
  saveSoon();
};
H.spsteal = (c, m) => {
  const p = c.sp; if (!p || p.stun > 0 || p.carry || p.steal) return;
  const w = p.w, M = spMods(), o = m.o | 0, s = m.s | 0;
  if (M.nosteal) return toast(c, '🕊️ Peace time: stealing is switched off.', 'bad');
  if (o < 0 || o > 7 || o === p.i || s < 0 || s >= SP.CAPMAX) return;
  const v = w.ps[o]; if (!v) return;
  if (spLocked(w, o, p)) return toast(c, '🔒 That base is locked!', 'bad');
  const q = s < v.c.user.stl.cap ? v.c.user.stl.slots[s] : null;
  if (!q || w.bases[o].taken[s]) return;
  const [sx, sz] = spSlotXZ(o, s);
  if (Math.hypot(p.x - sx, p.z - sz) > SP.STEAL_R) return toast(c, 'Get closer to the pedestal.', 'bad');
  const val = spVal(q.p);
  p.steal = { o, s, pid: q.p, t: 0, d: (1.2 + 0.2 * (val ? val.ti : 0)) * M.steal };     // rarer pets take longer to grab
  spEmit(w, { k: 'alarm', i: p.i, o, s, pid: q.p });
  toast(v.c, `🚨 ${p.n} is stealing your ${val ? val.n : 'pet'}! Run home and BONK them!`, 'bad');
};
H.spstop = c => { if (c.sp) c.sp.steal = null; };
H.spbat = c => {
  const p = c.sp; if (!p || p.stun > 0 || p.batCd > 0) return;
  const w = p.w, M = spMods();
  if (M.nobat) return toast(c, '🕊️ Peace time: bats are put away.', 'bad');
  p.batCd = SP.BAT_CD * M.batcd; p.batAnim = 0.35;
  let hit = null, bd = 1e9;
  for (const q of w.ps) if (q && q !== p && q.prot <= 0) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d <= SP.BAT_R && d < bd) { bd = d; hit = q; } }
  if (hit) {
    const had = hit.carry ? hit.carry.pid : 0;
    spStun(w, hit, SP.STUN, p.x, p.z, 5);
    p.c.user.stl.bonks += 1;
    spEmit(w, { k: 'bonk', i: p.i, t: hit.i, x: r2(hit.x), z: r2(hit.z), car: had });
    toast(hit.c, `🏏 ${p.n} bonked you!`, 'bad');
  } else spEmit(w, { k: 'swing', i: p.i });
  let nc = 0;
  for (const cr of w.crabs.slice()) { if (nc >= 3) break; if (Math.hypot(cr.x - p.x, cr.z - p.z) <= SP.BAT_R + 0.6) { nc += 1; spHitCrab(w, p, cr); } }
};
H.splock = c => {
  const p = c.sp; if (!p) return;
  const w = p.w, M = spMods(), b = w.bases[p.i], now = Date.now();
  if (M.nolock) return toast(c, '🔓 Locks are switched off right now!', 'bad');
  if (b.lockUntil > now) return toast(c, 'Your base is already locked.', 'bad');
  if (b.lockCd > now) return toast(c, `🔒 The lock is recharging: ${Math.ceil((b.lockCd - now) / 1000)}s`, 'bad');
  b.lockUntil = now + SP.LOCK_T * 1000; b.lockCd = now + SP.LOCK_CD * 1000;
  for (const q of w.ps) {
    if (!q || q === p || !spInBase(p.i, q.x, q.z)) continue;                                  // anybody else inside is thrown out of the gate
    q.steal = null; q.x = SP_BX[p.i % 4] + (Math.random() - 0.5) * 4; q.z = spSide(p.i) * (SP.FRONT - 2.2); q.stun = Math.max(q.stun, 0.8); q.kv = null;
    toast(q.c, '🔒 You were thrown out: the base got locked!', 'bad');
  }
  spEmit(w, { k: 'lock', i: p.i, secs: SP.LOCK_T });
  spBaseSync(w, p.i);
};
H.spsell = (c, m) => {
  const p = c.sp; if (!p) return;
  const w = p.w, st = c.user.stl, s = m.s | 0;
  if (s < 0 || s >= st.cap || !st.slots[s]) return;
  if (w.bases[p.i].taken[s]) return toast(c, 'That pet is being stolen right now!', 'bad');
  const v = spVal(st.slots[s].p), got = Math.floor((v ? v.price : 0) * 0.5);
  st.cash += got; st.slots[s] = null; st.sold += 1;
  p.cps = spLiveCps(w, p);
  spBaseSync(w, p.i); spMe(w, p, spMods());
  toast(c, `💵 Sold ${v ? v.n : 'the pet'} for $${spFmt(got)}`, 'good');
  saveSoon();
};
H.spup = c => {
  const p = c.sp; if (!p) return;
  const st = c.user.stl;
  if (st.cap >= SP.CAPMAX) return toast(c, 'Your base is already at the maximum size.', 'bad');
  const cost = SP_UP[st.cap - SP.CAP0];
  if (st.cash < cost) return toast(c, `A new pedestal costs $${spFmt(cost)}.`, 'bad');
  st.cash -= cost; st.cap += 1;
  spBaseSync(p.w, p.i); spMe(p.w, p, spMods());
  toast(c, '🆕 New pedestal unlocked!', 'good');
  saveSoon();
};

/* ---------- admin: events, summoning pets onto the carpet, giving cash ---------- */
function spSetOpen(on) { // the admin opens Steal a Pet for EVERYONE (free) or closes it again (admins can always go in)
  on = Boolean(on);
  if (on === spOpen()) return false;
  DB.stlOpen = on; saveSoon();
  for (const cn of [...onlineConns()]) {
    if (on) { if (!cn.sp) toast(cn, '🧺 STEAL A PET IS OPEN FOR EVERYONE — FREE! Open PLAY and press JOIN!', 'ach'); }
    else if (cn.sp && !cn.user.admin) { toast(cn, '🧺 Steal a Pet was closed by the admin. Your pets and cash are safe in your base.', 'bad'); spLeave(cn, true); }
  }
  all(spInfoMsg());
  return true;
}
function spAnnounce(d, secs) {
  for (const w of spWorlds.values()) spEmit(w, { k: 'ev', id: d.id, e: d.e, n: d.name, d: d.desc, secs });
  if (spOpen()) for (const cn of onlineConns()) if (!cn.sp) toast(cn, `😈 ADMIN ABUSE in Steal a Pet: ${d.e} ${d.name}! Open PLAY and join!`, 'ach');
  all(spInfoMsg());
}
function spStartEvent(id, secs, by) {
  const d = SPE_MAP[id]; if (!d) return null;
  secs = clampN(secs || d.secs, 3, 3600);
  const until = Date.now() + secs * 1000, ex = spEv.find(e => e.id === id);
  if (ex) ex.until = Math.max(ex.until, until); else spEv.push({ id, until, by: by || '' });
  spModsC = null;
  const M = spMods();
  if (d.sp && d.sp.k === 'burst') for (const w of spWorlds.values()) for (let k = 0; k < d.sp.n && w.belt.length < 90; k++) spAddBelt(w, spRollPid(M), { x: (Math.random() - 0.5) * 2 * (SP.BELT - 6) });
  if (d.sp && d.sp.k === 'parade') for (const w of spWorlds.values()) for (let t = 0; t < 8; t++) spAddBelt(w, spRollPid(M, t), { x: -SP.BELT + 8 + t * 12 });
  spAnnounce(d, secs);
  return d;
}
function spFindPet(q) { // an id (dog, neon_dog) or a name (Golden Swan); a partial id or name works too
  q = key(q).replace(/\s+/g, '');
  if (!q) return null;
  const ex = petById(q); if (ex && ex.own) return null; if (ex && (ex.v || !ex.hy)) return ex;
  return PETS.find(p => key(p.n).replace(/\s+/g, '') === q) || PETS.find(p => p.id.startsWith(q)) || PETS.find(p => key(p.n).replace(/\s+/g, '').includes(q)) || null;
}
function spSummon(pid, o) { // an admin pet rides the carpet in every world (or waits for the next world if nobody is playing)
  o = o || {};
  let n = 0;
  const v = spVal(pid);
  for (const w of spWorlds.values()) {
    const x = o.at === 'start' ? undefined : -4 + (Math.random() - 0.5) * 6;
    spAddBelt(w, pid, { hot: true, fixed: o.price != null ? o.price : null, x });
    spEmit(w, { k: 'summon', pid, pr: o.price != null ? o.price : (v ? v.price : 0), n: v ? v.n : '' });
    n += 1;
  }
  if (!n) spQueue.push({ pid, hot: true, fixed: o.price != null ? o.price : null, x: -4 });
  for (const cn of onlineConns()) if (!cn.sp) toast(cn, `👑 An admin summoned ${v ? v.n : 'a pet'} on the Steal a Pet carpet! Open PLAY and grab it!`, 'ach');
  all(spInfoMsg());
  return n;
}
const spTargets = (c, spec) => {
  const s = key(spec || 'me');
  if (s === 'me' || s === 'self') return [c.user];
  if (isAll(s)) return onlineConns().map(x => x.user);
  return [...new Set(s.split(',').map(userArg).filter(Boolean))];
};
const spNudge = u => { const cn = online.get(key(u.name)); if (cn && cn.sp) { cn.sp.cps = spLiveCps(cn.sp.w, cn.sp); spBaseSync(cn.sp.w, cn.sp.i); spMe(cn.sp.w, cn.sp, spMods()); } };
const SPC = 'Steal a Pet';
const spOpenCmd = (c, a) => {
  const w = key(a[a.length - 1] || 'status');
  if (/^(on|open|start|yes|1|true|go|activate|enable)$/.test(w)) return spSetOpen(true) ? '🟢 Steal a Pet is now OPEN for everyone (free). Everybody was told.' : 'Steal a Pet was already open.';
  if (/^(off|close|closed|stop|no|0|false|disable)$/.test(w)) return spSetOpen(false) ? '🔴 Steal a Pet is CLOSED. Players inside were sent back to the hub (their pets and cash are safe). Admins can still go in.' : 'Steal a Pet was already closed.';
  return `Steal a Pet is ${spOpen() ? '🟢 OPEN for everyone (free)' : '🔴 CLOSED (only admins can go in)'} — ${spPlayers()} playing right now. Type "steal on" or "steal off".`;
};
def('steal', 'steal on|off   (open Steal a Pet for EVERYONE — free — or close it)', SPC, spOpenCmd);
def('stealpet', 'stealpet on|off   (same as steal)', SPC, spOpenCmd);
def('sp_open', 'sp_open on|off   (same as steal)', SPC, spOpenCmd);
def('sp_help', 'sp_help   (everything for Steal a Pet)', SPC, () => 'Steal a Pet admin: steal on|off (OPEN IT FOR EVERYONE, free), sp_list (all abuse events), sp_events (running), sp_end [id], sp_summon <pet> [neon|mega] [xN] [$price|free], sp_summonrand [tier] [n], sp_clear, sp_cash/sp_give <user|all|me> ..., sp_pet, sp_slots, sp_reset, sp_info, sp_lockall, sp_openall, sp_where, sp_kick, sp_chaos, sp_random — plus ' + SPE.length + ' events: sp_<event> [seconds].');
def('sp_list', 'sp_list [search]   (every Steal a Pet abuse event)', SPC, (c, a) => { const q = key(a[0]); return SPE.filter(d => !q || d.id.includes(q) || key(d.name).includes(q)).map(d => `sp_${d.id}  ${d.e} ${d.name} (${d.secs}s): ${d.desc}`).join('\n'); });
def('sp_events', 'sp_events   (running Steal a Pet events)', SPC, () => { const l = spEvList(); return l.length ? l.map(e => `${e.e} ${e.n} — ${e.left}s left`).join('\n') : 'No Steal a Pet event is running.'; });
def('sp_end', 'sp_end [event|all]   (stop abuse events)', SPC, (c, a) => {
  const id = key(a[0] || 'all');
  const had = spEv.filter(e => id === 'all' || e.id === id).length;
  spEv = spEv.filter(e => !(id === 'all' || e.id === id)); spModsC = null;
  for (const w of spWorlds.values()) { if (id === 'all' || !spActive('crabs').length) w.crabs.length = 0; w.hz.length = 0; }
  all(spInfoMsg());
  return had ? `Ended ${had} event(s).` : 'Nothing was running.';
});
for (const d of SPE) {
  def('sp_' + d.id, `sp_${d.id} [seconds]   ${d.e} ${d.name}: ${d.desc}`, 'Steal a Pet — Events', (c, a) => {
    spStartEvent(d.id, num(a[0], d.secs, 3, 3600), c.user.name);
    return `${d.e} ${d.name} started for ${num(a[0], d.secs, 3, 3600)}s. ${spPlayers()} player(s) in Steal a Pet right now.`;
  });
}
def('sp_chaos', 'sp_chaos [n] [seconds]   (n random events at once, default 5)', SPC, (c, a) => {
  const ids = shuf(SPE.filter(d => !d.sp || d.sp.k !== 'burst').map(d => d.id)).slice(0, num(a[0], 5, 1, 12));
  for (const id of ids) spStartEvent(id, a[1] ? num(a[1], 60, 3, 3600) : 0, c.user.name);
  return 'CHAOS: ' + ids.map(id => SPE_MAP[id].e + ' ' + SPE_MAP[id].name).join(', ');
});
def('sp_random', 'sp_random [seconds]   (one random abuse event)', SPC, (c, a) => { const d = pick(SPE); spStartEvent(d.id, a[0] ? num(a[0], d.secs, 3, 3600) : 0, c.user.name); return `${d.e} ${d.name} started.`; });
def('sp_summon', 'sp_summon <pet> [neon|mega] [xN] [$price|free] [start]   (put pets on the red carpet for people to fight over)', SPC, (c, a) => {
  const p = spFindPet(a[0]); if (!p) return 'No such pet. Use an id or a name (cerberus, "golden swan"), then optionally neon / mega, xCOUNT, $PRICE or free.';
  let mu = '', cnt = 1, price = null, at = 'mid';
  for (const t of a.slice(1)) { const s = key(t); if (s === 'neon' || s === 'mega') mu = s; else if (/^x\d+$/.test(s)) cnt = clampN(s.slice(1), 1, 30); else if (s === 'free') price = 0; else if (/^\$\d+$/.test(s)) price = clampN(s.slice(1), 0, 9e15); else if (s === 'start') at = 'start'; }
  let id = p.id; if (mu && !p.v) id = mu + '_' + p.id;
  if (!petById(id)) return 'That pet cannot be neon/mega.';
  let n = 0; for (let k = 0; k < cnt; k++) n = spSummon(id, { price, at });
  const v = spVal(id);
  return `Summoned ${cnt} x ${v.n} on the carpet${price != null ? ' for $' + spFmt(price) : ' (normal price $' + spFmt(v.price) + ')'} in ${n} world(s)${n ? '' : ' (it waits for the next world)'}.`;
});
def('sp_summonrand', 'sp_summonrand [tier] [count]   (random pets of a rarity, e.g. sp_summonrand secret 3)', SPC, (c, a) => {
  const ti = a[0] && isNaN(Number(a[0])) ? TIERS.findIndex(t => key(t) === key(a[0])) : -1;
  const cnt = clampN(isNaN(Number(a[0])) ? a[1] || 1 : a[0], 1, 30), M = spMods(), got = [];
  for (let k = 0; k < cnt; k++) { const id = spRollPid(M, ti >= 0 ? ti : undefined); got.push(spVal(id).n); spSummon(id, {}); }
  return 'Summoned: ' + got.join(', ');
});
def('sp_clear', 'sp_clear   (remove every pet from the carpet)', SPC, () => { let n = 0; for (const w of spWorlds.values()) { n += w.belt.length; w.belt = []; } return `Cleared ${n} pets.`; });
def('sp_cash', 'sp_cash <user|all|me> <amount>   (give Steal a Pet cash; a negative number takes it away)', SPC, (c, a) => {
  const t = spTargets(c, a[0]), n = num(a[1], 1000, -9e15, 9e15);
  if (!t.length) return 'No such player.';
  for (const u of t) { const st = spUser(u); st.cash = Math.max(0, Math.min(9e15, st.cash + n)); const cn = online.get(key(u.name)); if (cn && n > 0) toast(cn, `💵 An admin gave you $${spFmt(n)} Steal a Pet cash!`, 'ach'); spNudge(u); }
  saveSoon();
  return `Gave $${spFmt(n)} Steal a Pet cash to ${t.length} player(s).`;
});
def('sp_give', 'sp_give <user|all|me> <cash|coins|drapkins|dust> <amount>   (hand out any currency)', SPC, (c, a) => {
  const t = spTargets(c, a[0]), what = key(a[1]), n = num(a[2], 1000, -1e12, 1e12);
  if (!t.length) return 'No such player.';
  if (!['cash', 'coins', 'drapkins', 'dust'].includes(what)) return 'Currency must be cash, coins, drapkins or dust.';
  for (const u of t) {
    if (what === 'cash') { const st = spUser(u); st.cash = Math.max(0, Math.min(9e15, st.cash + n)); spNudge(u); saveSoon(); }
    else editUser(u, x => { if (what === 'coins') x.coins += n; else if (what === 'drapkins') x.drapkins += n; else x.dust = (x.dust || 0) + n; });
    const cn = online.get(key(u.name)); if (cn && n > 0) toast(cn, `🎁 An admin gave you ${what === 'cash' ? '$' : ''}${spFmt(n)} ${what === 'cash' ? 'cash' : what === 'coins' ? '🪙 coins' : what === 'drapkins' ? '🎃 drapkins' : '✨ dust'}!`, 'ach');
  }
  return `Gave ${spFmt(n)} ${what} to ${t.length} player(s).`;
});
def('sp_pet', 'sp_pet <user|all|me> <pet> [neon|mega] [count]   (put pets straight into somebody\'s base)', SPC, (c, a) => {
  const t = spTargets(c, a[0]), p = spFindPet(a[1]);
  if (!t.length) return 'No such player.';
  if (!p) return 'No such pet.';
  let mu = '', cnt = 1; for (const x of a.slice(2)) { const s = key(x); if (s === 'neon' || s === 'mega') mu = s; else cnt = clampN(x, 1, 10); }
  const id = mu && !p.v ? mu + '_' + p.id : p.id; if (!petById(id)) return 'That pet cannot be neon/mega.';
  let placed = 0, full = 0;
  for (const u of t) for (let k = 0; k < cnt; k++) { if (spPlacePet(u, id) >= 0) { placed++; const cn = online.get(key(u.name)); if (cn && k === 0) toast(cn, `🐾 An admin put ${spVal(id).n} in your base!`, 'ach'); } else full++; }
  return `Placed ${placed} x ${spVal(id).n}${full ? ` (${full} did not fit: base full)` : ''}.`;
});
def('sp_slots', 'sp_slots <user|all|me> <6-10>   (set how many pedestals a base has)', SPC, (c, a) => {
  const t = spTargets(c, a[0]), n = num(a[1], 10, SP.CAP0, SP.CAPMAX);
  for (const u of t) { spUser(u).cap = n; spNudge(u); }
  saveSoon();
  return `Set ${t.length} base(s) to ${n} pedestals.`;
});
def('sp_reset', 'sp_reset <user>   (wipe a player\'s Steal a Pet progress)', SPC, (c, a) => {
  const u = userArg(a[0] || ''); if (!u) return 'No such player.';
  u.stl = null; spUser(u); spNudge(u); saveSoon();
  return `Reset ${u.name}'s Steal a Pet data (cash $${SP.START}).`;
});
def('sp_info', 'sp_info [user]   (a player\'s Steal a Pet stats)', SPC, (c, a) => {
  const u = a[0] ? userArg(a[0]) : c.user; if (!u) return 'No such player.';
  const s = spUser(u);
  return `${u.name}: cash $${spFmt(s.cash)}, ${spCount(u)}/${s.cap} pets earning $${spFmt(spCps(u))}/s, bought ${s.bought}, sold ${s.sold}, stole ${s.steals}, got robbed ${s.stolen}, bonks ${s.bonks}, crabs ${s.crabs}, orbs ${s.orbs}, best pet $${spFmt(s.best)}.`;
});
def('sp_lockall', 'sp_lockall [seconds]   (lock every base)', SPC, (c, a) => { const s = num(a[0], 60, 1, 3600); for (const w of spWorlds.values()) for (const b of w.bases) { b.lockUntil = Date.now() + s * 1000; } for (const w of spWorlds.values()) for (let i = 0; i < 8; i++) spBaseSync(w, i); return `All bases locked for ${s}s.`; });
def('sp_openall', 'sp_openall   (unlock every base)', SPC, () => { for (const w of spWorlds.values()) { for (const b of w.bases) { b.lockUntil = 0; b.lockCd = 0; } for (let i = 0; i < 8; i++) spBaseSync(w, i); } return 'All bases unlocked.'; });
def('sp_where', 'sp_where   (who is playing Steal a Pet)', SPC, () => { if (!spWorlds.size) return 'Nobody is playing Steal a Pet.'; return [...spWorlds.values()].map(w => `World ${w.id}: ` + w.ps.filter(Boolean).map(p => `${p.n} (base ${p.i + 1}, $${spFmt(p.c.user.stl.cash)}, ${spCount(p.c.user)} pets)`).join(', ') + ` · ${w.belt.length} pets on the carpet, ${w.crabs.length} crabs`).join('\n'); });
def('sp_kick', 'sp_kick <user>   (send a player out of Steal a Pet)', SPC, (c, a) => { const cn = pickConn(a[0] || ''); if (!cn || !cn.sp) return 'That player is not in Steal a Pet.'; spLeave(cn, true); return `${cn.user.name} was sent out.`; });


/* ============================ ACCOUNT RECOVERY (v10) ============================
   Some hosts forget data.json (a new folder, a plan that resets its files). Then everybody's account is "gone"
   although the players still know their passwords. Nothing here needs an admin command:
   1) PASSPORT: every player's browser keeps a signed copy of its own account. If the server forgets it, the player taps
      RESTORE on the login screen, types the same password, and the account is back.
   2) SAVE FILE: an old data.json (or a backup made here) can be put back from the login screen with the admin code.
      It goes over HTTP, so big files are fine, and by default it only ADDS accounts that are missing.
   3) COPIES: a dated copy every day next to data.json, and a mirror in the home folder. Both are read back at start-up.
   The passport signature uses PASSPORT_KEY (or, when that is not set, ADMIN_CODE): keep it the same when you move the server. */
const PP_KEY = crypto.createHash('sha256').update('eu-passport-v1|' + String(process.env.PASSPORT_KEY || ADMIN_CODE)).digest();
const ppSig = b => crypto.createHmac('sha256', PP_KEY).update(b).digest('base64url');
function ppMake(u) { // → { h: fingerprint of the account, pp: 'EUP1.<packed account>.<signature>' }
  const rec = JSON.stringify(u);
  const head = JSON.stringify({ v: 1, at: Date.now(), name: u.name });
  const b = zlib.deflateRawSync(Buffer.from(head.slice(0, -1) + ',"u":' + rec + '}'), { level: 6 }).toString('base64url');
  return { h: sha(rec), pp: 'EUP1.' + b + '.' + ppSig(b) };
}
function ppOpen(pp) { // the packed account, or null when it was not made by a server with this key
  try {
    const parts = String(pp || '').trim().split('.');
    if (parts.length !== 3 || parts[0] !== 'EUP1' || parts[1].length > 4e6) return null;
    const want = Buffer.from(ppSig(parts[1])), got = Buffer.from(parts[2]);
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
    const o = JSON.parse(zlib.inflateRawSync(Buffer.from(parts[1], 'base64url'), { maxOutputLength: 24 * 1024 * 1024 }).toString('utf8'));
    return o && o.v === 1 && o.u && typeof o.u === 'object' && typeof o.name === 'string' ? o : null;
  } catch (_) { return null; }
}
function ppSend(c, force) { // sends the signed copy when the account changed (at most every 2 minutes)
  const u = c.user; if (!u || c.closed) return;
  const now = Date.now();
  if (!force && now - (c.ppAt || 0) < 120000) return;
  const o = ppMake(u);
  if (o.h === c.ppH) return;
  c.ppH = o.h; c.ppAt = now;
  c.send({ t: 'passport', name: u.name, at: now, pp: o.pp });
}
setInterval(() => { for (const c of online.values()) { try { ppSend(c, false); } catch (_) { /* one broken connection must not stop the rest */ } } }, 60000).unref();
H.ppget = c => { // "save my account to a file" asks for a fresh one
  if (!c.user) return;
  if (Date.now() - (c.ppManual || 0) < 3000) return; c.ppManual = Date.now();
  const o = ppMake(c.user); c.ppH = o.h; c.ppAt = Date.now();
  c.send({ t: 'passport', name: c.user.name, at: Date.now(), pp: o.pp, manual: true });
};

const NAME_OK = n => /^[A-Za-z0-9_]{3,16}$/.test(n) && !n.startsWith('__');
function restoreAccount(typed, pass, pp, ip) {
  if (ipBlocked(ip)) return { ok: false, code: 'wait', text: 'Too many wrong tries. Wait a minute, then try again.' };
  const o = ppOpen(pp);
  if (!o) { ipFail(ip); return { ok: false, code: 'ppbad', text: 'That saved copy does not fit this server. It was made by another server, or the admin code (PASSPORT_KEY) was changed since.' }; }
  const nm = String(o.name).trim(), k = key(nm), ty = String(typed || '');
  if (ty.trim() && ![ty, ty.replace(/\s+/g, ''), ty.replace(/[\s-]+/g, '_')].map(key).includes(k)) return { ok: false, code: 'ppname', text: `That saved copy belongs to "${nm}". Type ${nm} in the name box.` };
  if (!NAME_OK(nm) || typeof o.u.salt !== 'string' || typeof o.u.hash !== 'string') return { ok: false, code: 'ppbad', text: 'That saved copy is not usable on this server.' };
  if (find(k)) return { ok: false, code: 'exists', text: `${nm} already exists on this server. Just log in with your password.` };
  if (!checkPw(o.u, String(pass || '').slice(0, 64))) { ipFail(ip); return { ok: false, code: 'badpw', text: `That is not the password ${nm} had. Type the password you used before.` }; }
  const bm = banned(k); if (bm) return { ok: false, code: 'ban', text: bm };
  const raw = JSON.parse(JSON.stringify(o.u));
  if (k !== OWNER) { raw.admin = false; raw.owner = false; raw.creator = false; } // admin / owner powers are given again with the admin / owner code (before ensureUser, so the owner pets go too)
  const rec = ensureUser(raw);
  rec.name = nm;
  clampUser(rec);
  rec.lastSeen = Date.now();
  DB.users[k] = rec;
  saveNow();
  console.log(`🛟 ${nm} was restored from a saved copy on the player's own device.`);
  return { ok: true, name: nm };
}

const bkTok = new Map(); // one-time tickets so an admin does not have to type the code again for a download or an upload: token -> { exp, owner }
H.bkreq = c => {
  if (!c.user || !c.user.admin) return;
  const now = Date.now(); for (const [t, e] of bkTok) if (e.exp < now) bkTok.delete(t);
  const tok = crypto.randomBytes(18).toString('base64url'); bkTok.set(tok, { exp: now + 120000, owner: Boolean(c.user.owner) });
  c.send({ t: 'bktok', tok });
};
function adminAuth(o, ip) { // a ticket from the admin tab, the admin code, or the owner code → { bad: '' | message, owner: true when an owner vouched for it }
  if (ipBlocked(ip)) return { bad: 'Too many wrong tries. Wait a minute.', owner: false };
  const e = o && o.tok ? bkTok.get(String(o.tok)) : null;
  if (e) { bkTok.delete(String(o.tok)); if (e.exp > Date.now()) return { bad: '', owner: e.owner }; }
  if (o && o.code && ownerCodeOK(o.code)) return { bad: '', owner: true };
  if (o && o.code && codeOK(o.code)) return { bad: '', owner: false };
  ipFail(ip); return { bad: 'That admin code is not right.', owner: false };
}
const dbForAdmin = () => { // what a plain admin may download: owner accounts (and their sign-in keys) stay out, the owner code gets the full file
  const users = {}, left = new Set();
  for (const k of Object.keys(DB.users)) { const u = DB.users[k]; if (u.owner || u.creator) left.add(k); else users[k] = u; }
  const tokens = {}; for (const h of Object.keys(DB.tokens || {})) { const t = DB.tokens[h]; if (!(t && left.has(t.k))) tokens[h] = t; }
  return Object.assign({}, DB, { users, tokens, ownersLeftOut: left.size });
};
function restoreDb(o, ip) {
  const au = adminAuth(o, ip); if (au.bad) return { ok: false, text: au.bad };
  let raw = o.db;
  try { if (typeof raw === 'string') raw = JSON.parse(raw); } catch (_) { return { ok: false, text: 'That file is not a save file (it is not readable as JSON).' }; }
  if (!raw || typeof raw !== 'object' || !raw.users || typeof raw.users !== 'object') return { ok: false, text: 'There are no accounts in that file. Pick the data.json (or a backup of it).' };
  const mode = o.mode === 'overwrite' ? 'overwrite' : 'add';
  let added = 0, replaced = 0, skipped = 0; const got = new Set();
  for (const k0 of Object.keys(raw.users)) {
    const u = raw.users[k0];
    if (!u || typeof u !== 'object' || typeof u.name !== 'string' || typeof u.salt !== 'string' || typeof u.hash !== 'string') { skipped++; continue; }
    const nm = u.name.trim(), k = key(nm);
    if (!NAME_OK(nm) || k !== key(k0)) { skipped++; continue; }
    const had = DB.users[k];
    if (had && (mode !== 'overwrite' || online.has(k))) { skipped++; continue; }
    if (had && !au.owner && (had.owner || had.creator)) { skipped++; continue; }   // only the owner code can replace an owner's account
    const src = JSON.parse(JSON.stringify(u));
    if (!au.owner && k !== OWNER) { src.owner = false; src.creator = false; }       // the owner role comes only from the owner code, not from a file
    const rec = ensureUser(src);
    rec.name = nm; clampUser(rec);
    DB.users[k] = rec; got.add(k);
    if (had) replaced++; else added++;
  }
  if (Array.isArray(raw.bans)) for (const b of raw.bans) if (typeof b === 'string' && !DB.bans.includes(b)) DB.bans.push(b);
  if (raw.tokens && typeof raw.tokens === 'object') for (const h of Object.keys(raw.tokens)) { const t = raw.tokens[h]; if (t && got.has(t.k) && t.exp > Date.now() && !DB.tokens[h]) DB.tokens[h] = t; } // devices that were signed in come straight back in
  if (!DB.motd && typeof raw.motd === 'string') DB.motd = raw.motd;
  if (!DB.feedback.length && Array.isArray(raw.feedback)) DB.feedback = raw.feedback.filter(f => f && typeof f.text === 'string' && Array.isArray(f.votes));
  saveNow();
  console.log(`🛟 Save file restored from the login screen / admin tab: ${added} added, ${replaced} replaced, ${skipped} left as they were.`);
  return { ok: true, added, replaced, skipped, total: Object.keys(DB.users).length };
}

function hostHint() { // a plain-words hint when the host is known to forget files
  const e = process.env;
  if (e.RENDER || e.RENDER_SERVICE_ID) return 'Render forgets files when it restarts unless the service has a Disk. Add a Disk (mount path /data) and set DATA_FILE=/data/data.json.';
  if (e.RAILWAY_ENVIRONMENT || e.RAILWAY_PROJECT_ID) return 'Railway forgets files when it redeploys unless the service has a Volume. Add one (mount path /data) and set DATA_FILE=/data/data.json.';
  if (e.FLY_APP_NAME) return 'Fly.io forgets files unless a Volume is attached. Create one, mount it at /data and set DATA_FILE=/data/data.json.';
  if (e.DYNO) return 'Heroku wipes its files at least once a day, so data.json cannot be kept there. Use a host with a disk.';
  if (e.K_SERVICE) return 'Cloud Run has no permanent disk. Mount a volume and set DATA_FILE to it, or use another host.';
  if (e.REPL_ID || e.REPL_SLUG) return 'A Replit deployment may start from a fresh copy of the project, so a data.json written while it runs may not be kept.';
  if (e.GLITCH_DEBUGGER || e.PROJECT_DOMAIN) return 'Glitch may reset a project\'s files. Keep a backup of data.json.';
  return '';
}
function saveReport() {
  let daily = 0; try { daily = fs.readdirSync(BK_DIR).filter(x => DAILY_RE.test(x)).length; } catch (_) { /* none */ }
  let mirror = null; try { if (MIRROR_FILE) mirror = fs.existsSync(MIRROR_FILE); } catch (_) { /* none */ }
  return { accounts: Object.keys(DB.users).length, online: online.size, file: DATA_FILE, ok: saveOK, fresh: bootFresh, recovered: recoveredFrom, lastSave: lastSaveAt, lastBak, daily, dir: BK_DIR, mirror, mirrorFile: MIRROR_FILE, host: hostHint(), uptime: Math.round(process.uptime()) };
}
const saveText = () => {
  const r = saveReport(), ago = t => t ? Math.max(0, Math.round((Date.now() - t) / 1000)) + 's ago' : 'not yet';
  return [`${r.accounts} accounts (${r.online} online). Saved in ${r.file}${r.ok ? '' : '  ⚠️ CANNOT WRITE THERE'}`,
    `Last save ${ago(r.lastSave)} · backup of the file (.bak) ${ago(r.lastBak)} · ${r.daily} daily copies in ${r.dir}`,
    r.mirrorFile ? `Home-folder mirror: ${r.mirror ? 'yes' : 'not yet'} (${r.mirrorFile})` : 'Home-folder mirror: off (DATA_FILE is set)',
    r.recovered ? `This run started from a copy: ${r.recovered}` : (r.fresh ? 'This run started EMPTY (no save file was found).' : 'This run loaded data.json.'),
    r.host].filter(Boolean).join('\n');
};
H.savestat = c => { if (c.user && c.user.admin) c.send(Object.assign({ t: 'savestat' }, saveReport())); };
/* ============================ v12: STADIUM admin commands ============================ */
const SOCC = 'Soccer';
function socRoomArg(c, tok) {   // "all" / a room number / (nothing = the room you are in, otherwise every room)
  const t = key(tok || '');
  if (t === 'all' || t === 'everyone') return [...socRooms.values()];
  if (/^\d+$/.test(t)) { const r = socRooms.get(Number(t)); return r ? [r] : []; }
  if (c && c.soc) return [c.soc.r];
  return [...socRooms.values()];
}
const socRoomWord = rs => rs.length === 1 ? `room ${rs[0].id} (${rs[0].name})` : `${rs.length} matches`;
const socWho = r => r.ps.filter(p => p.c).map(p => p.n).join(', ') || 'bots only';
def('soc', 'soc   (Stadium: the soccer matches — what is going on, and the soccer commands)', SOCC, () => {
  const rs = [...socRooms.values()];
  return `⚽ Stadium: ${rs.length} match${rs.length === 1 ? '' : 'es'} running, ${rs.reduce((n, r) => n + socHum(r), 0)} player(s) inside.\n` +
    'Chaos for a match (a few seconds, optional):  ' + Object.keys(SOC_FX).map(k => 'soc_' + k).join('  ') + '  soc_chaos\n' +
    'Scoreboard:  socgoal <blue|red> [n]   socscore <blue> <red>   soctime <seconds>   socend   soc_clear\n' +
    'Matches:  soclist   socroom <1-4> [name]   socsay <text>   socpower <user|me> <speed|magnet|freeze|rocket|giant>   socstats <user>\n' +
    'Add a room number (or "all") at the end to aim at one match. With nothing, it is the match you are in — or every match.';
});
def('soclist', 'soclist   (every running Stadium match)', SOCC, () => {
  if (!socRooms.size) return 'No Stadium match is running right now. (socroom 3  makes one)';
  return [...socRooms.values()].map(r => `#${r.id} ${r.name}${r.code ? ' 🔒' : ''}  ${r.size}v${r.size}  ${r.st}  ${r.sc[0]}-${r.sc[1]}  ${Math.round(r.t)}s${r.ot ? ' (overtime)' : ''}  ${socHum(r)} human${socHum(r) === 1 ? '' : 's'} (${socWho(r)}), ${r.specs.size} watching${Object.keys(r.fx).filter(k => socFx(r, k)).length ? '  fx: ' + Object.keys(r.fx).filter(k => socFx(r, k)).join(',') : ''}`).join('\n');
});
def('socroom', 'socroom <1-4> [name]   (open a new public Stadium match — bots fill it until people join)', SOCC, (c, a) => {
  const n = clampN(num(a[0], 3), 1, 4), r = socNewRoom(n, { name: a.slice(1).join(' ').slice(0, 24) || '' });
  r.st = 'count'; r.cnt = 4;
  all(socInfoMsg());
  return `⚽ Opened match #${r.id} (${n}v${n}). It is on the PLAY → Stadium list.`;
});
const socFxCmd = id => (c, a) => {
  const secs = a[0] && /^\d+$/.test(a[0]) ? clampN(a[0], 1, 600) : 0, rs = socRoomArg(c, a[secs ? 1 : 0]);
  if (!rs.length) return 'No Stadium match is running. (socroom 3  opens one)';
  for (const r of rs) socFxStart(r, id, secs);
  return `${SOC_FX[id][0]} on ${socRoomWord(rs)}${secs ? ` for ${secs}s` : ''}!`;
};
for (const id of Object.keys(SOC_FX)) def('soc_' + id, `soc_${id} [seconds] [room|all]   (${SOC_FX[id][0]})`, SOCC, socFxCmd(id));
def('soc_chaos', 'soc_chaos [room|all]   (three random chaos effects at once)', SOCC, (c, a) => {
  const rs = socRoomArg(c, a[0]); if (!rs.length) return 'No Stadium match is running.';
  const ids = Object.keys(SOC_FX), got = [];
  for (const r of rs) for (let i = 0; i < 3; i++) { const id = pick(ids); socFxStart(r, id, 0); got.push(SOC_FX[id][0]); }
  return `🌪️ Chaos on ${socRoomWord(rs)}: ${[...new Set(got)].join(' · ')}`;
});
def('soc_clear', 'soc_clear [room|all]   (stop every chaos effect)', SOCC, (c, a) => {
  const rs = socRoomArg(c, a[0]); for (const r of rs) { r.fx = {}; r.balls = r.balls.filter(b => !b.extra); socEv(r, ['fxend']); }
  return `Chaos stopped on ${socRoomWord(rs)}.`;
});
const socTeamWord = w => /^(blue|b|0|left|home)$/.test(key(w)) ? 0 : /^(red|r|1|right|away)$/.test(key(w)) ? 1 : -1;
def('socgoal', 'socgoal <blue|red> [n] [room|all]   (add goals for a team — the crowd goes wild)', SOCC, (c, a) => {
  const t = socTeamWord(a[0]); if (t < 0) return 'Which team? socgoal blue   or   socgoal red 2';
  const n = clampN(num(a[1], 1), 1, 20), rs = socRoomArg(c, a[2]);
  if (!rs.length) return 'No Stadium match is running.';
  for (const r of rs) { r.sc[t] += n; socEv(r, ['adm', 'goal', t, n]); if (r.st === 'play') { r.st = 'goal'; r.goalT = SC.CEL; if (r.ot) r.over = 'golden'; for (const p of r.ps) { p.anim = p.team === t ? 4 : 5; p.animT = SC.CEL; } socEv(r, ['goal', t, -1, -1, n, 0, 0, 0]); } }
  return `⚽ ${t ? 'Red' : 'Blue'} +${n} on ${socRoomWord(rs)}.`;
});
def('socscore', 'socscore <blue> <red> [room|all]   (set the score)', SOCC, (c, a) => {
  const rs = socRoomArg(c, a[2]); if (!rs.length) return 'No Stadium match is running.';
  for (const r of rs) { r.sc = [clampN(num(a[0], 0), 0, 99), clampN(num(a[1], 0), 0, 99)]; socEv(r, ['adm', 'score']); }
  return `Score set to ${clampN(num(a[0], 0), 0, 99)}-${clampN(num(a[1], 0), 0, 99)} on ${socRoomWord(rs)}.`;
});
def('soctime', 'soctime <seconds> [room|all]   (set the clock — soctime 5 = the final seconds)', SOCC, (c, a) => {
  const rs = socRoomArg(c, a[1]); if (!rs.length) return 'No Stadium match is running.';
  const s = clampN(num(a[0], 30), 1, 900); for (const r of rs) if (r.st === 'play' || r.st === 'count') r.t = s;
  return `Clock set to ${s}s on ${socRoomWord(rs)}.`;
});
def('socend', 'socend [room|all]   (end the match right now)', SOCC, (c, a) => {
  const rs = socRoomArg(c, a[0]).filter(r => r.st !== 'end'); if (!rs.length) return 'Nothing to end.';
  for (const r of rs) { if (r.st === 'goal') r.over = r.over || 'time'; socEnd(r, 'admin'); }
  return `🏁 Ended ${socRoomWord(rs)}.`;
});
def('socsay', 'socsay <text>   (the commentator shouts it to everybody in a match)', SOCC, (c, a, line) => {
  const text = String(line || '').replace(/^socsay\s*/i, '').trim().slice(0, 140);
  if (!text) return 'Type what the commentator should say: socsay What a day for football!';
  const rs = socRoomArg(c, 'all'); for (const r of rs) socSend(r, { t: 'soccmt', text });
  return `🎙️ The commentator said it in ${socRoomWord(rs)}.`;
});
def('socpower', 'socpower <user|me> <speed|magnet|freeze|rocket|giant>   (give a match power-up right now)', SOCC, (c, a) => {
  const t = userArg(a[0] === 'me' ? c.user.name : a[0]); if (!t) return 'No such player.';
  const cn = online.get(key(t.name)); if (!cn || !cn.soc || !cn.soc.p) return `${t.name} is not playing a Stadium match.`;
  const k = key(a[1]); if (!SC_PU.includes(k)) return 'Power-ups: ' + SC_PU.join(', ');
  socGrab(cn.soc.r, cn.soc.p, { k }); return `🎁 ${t.name} got ${k}.`;
});
def('socstats', 'socstats <user>   (a player\'s soccer record)', SOCC, (c, a) => {
  const t = userArg(a[0] === 'me' || !a[0] ? c.user.name : a[0]); if (!t) return 'No such player.';
  socUser(t); const s = t.soc;
  return `⚽ ${t.name}: Stadium ${s.mp} played, ${s.mw}W ${s.md}D ${s.ml}L · ${s.mg} goals, ${s.as} assists, ${s.sv} saves, ${s.tk} tackles, ${s.hat} hat-tricks, ${s.cs} clean sheets · shootouts ${s.pen} played, ${s.pw} won, best streak ${s.st}`;
});

def('backup', 'backup   (a dated copy of every account, right now)', 'Server', () => {
  saveNow();
  try { fs.mkdirSync(BK_DIR, { recursive: true }); const f = path.join(BK_DIR, 'manual-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.json'); fs.copyFileSync(DATA_FILE, f); return 'Copy made: ' + f; } catch (err) { return 'Could not make the copy: ' + err.message; }
});
def('savestatus', 'savestatus   (where accounts are saved and how many copies there are)', 'Server', () => saveText());

/*ARC:BEGIN — generated from srcarc/*.js (do not edit between the markers by hand without updating the sources)*/
/* ============================ v13: ARCADE — mini games to play with friends ============================
   A mini game is an ENTRY of the catalog: a game TYPE (Chess, Connect Four, Snake ...) + one of its RULE SETS + a SPEED / LENGTH + a THEME (the look).
   Entry id = "<type>.<n>"; n counts through  rule set x speed x theme  (the client uses the same arithmetic to name and draw every entry).
   Two kinds of types:
     't'  turn games   — the rules run HERE (an engine per type: init / ui / mv / bot), so nobody can cheat and hidden information stays hidden;
     'r'  score races  — everybody plays the same seeded challenge on their own screen at the same time; the server relays the scores, checks them and ranks.
   Rooms: solo against bots, a public room, or a private room with a code (friends). Bots fill every empty place. */
const ARC_THEMES = [   // [id, name, emoji, hue, hue2]
  ['classic', 'Classic', '🎮', 220, 270], ['frost', 'Frost', '❄️', 195, 225], ['candy', 'Candy', '🍭', 325, 40], ['lava', 'Lava', '🌋', 10, 42],
  ['jungle', 'Jungle', '🌴', 135, 85], ['space', 'Space', '🪐', 265, 305], ['ocean', 'Ocean', '🌊', 205, 170], ['neon', 'Neon', '🌃', 290, 165],
  ['gold', 'Gold', '🏆', 46, 28], ['sakura', 'Sakura', '🌸', 342, 12], ['desert', 'Desert', '🏜️', 34, 14], ['pixel', 'Pixel', '👾', 150, 285]
];
const ARC_SPEED = [['Relaxed', 180], ['Normal', 60], ['Blitz', 15]];       // seconds per move in a turn game
const ARC_LEN = [['Short', 30], ['Standard', 60], ['Marathon', 120]];     // seconds of a score race
const ARC_ENG = Object.create(null);   // type id -> engine
const ARC_TYPES = [];                  // the type table (the client gets it without the rule parameters)
const ARC_BY = Object.create(null);
const ARC_OFF = new Set();             // types an admin switched off
const ARC_TS = Number(process.env.ARC_TS) > 0 ? Number(process.env.ARC_TS) : 1;   // tests shorten the move timers with it
const arcSecs = r => ARC_SPEED[r.o.mx][1] * ARC_TS;
const ARC_TSS = Math.min(1, ARC_TS);   // the race timers shrink with ARC_TS in tests only
const ARC_DAY_CAP = 40;                // rewarded games per player per day (after that the rewards are tiny)
const ARC_STAKE_MAX = 1000, ARC_LOSS_CAP = Math.max(100, Math.floor(Number(process.env.ARC_LOSS_CAP) || 3000)), ARC_WIN_CAP = Math.max(100, Math.floor(Number(process.env.ARC_WIN_CAP) || 6000)), ARC_RAKE = 0.05;   // (a server owner can change the two daily limits with the ARC_LOSS_CAP and ARC_WIN_CAP settings)   // the casino: play coins only; a stake limit, a daily loss limit, a daily win cap, and a small rake when bots are at the table
let ARC_CASINO_ON = true;              // an admin can close the casino
const arcMax = ty => Math.min(ARC_STAKE_MAX, ty.sx || ARC_STAKE_MAX);
const arcMu = (ty, o) => { const E = ARC_ENG[ty.id]; return Math.max(1, E && E.mu ? E.mu(o) : (ty.mu || 1)); };   // the most a player can lose in one game, in stakes
let ARC_BOOST = { m: 1, until: 0 };    // an admin can multiply the rewards for a while
const arcBoost = () => (ARC_BOOST.until > Date.now() ? ARC_BOOST.m : 1);
function arcType(def, eng) {
  def.i = ARC_TYPES.length; def.T = def.T || 4;
  if (!def.rs || !def.rs.length) throw new Error('arcade type without rule sets: ' + def.id);
  if (ARC_BY[def.id]) throw new Error('duplicate arcade type ' + def.id);
  ARC_TYPES.push(def); ARC_BY[def.id] = def; if (eng) ARC_ENG[def.id] = eng;
  return def;
}
const arcCount = ty => ty.rs.length * 3 * ty.T;
function arcOpts(ty, n) {
  if (!ty || !Number.isInteger(n) || n < 0 || n >= arcCount(ty)) return null;
  const q = Math.floor(n / ty.T), mx = q % 3, rs = Math.floor(q / 3);
  return { rs, mx, th: ((n % ty.T) + ty.i * 3) % ARC_THEMES.length, R: ty.rs[rs] };
}
function arcParse(e) {   // "chess.57" -> { ty, n, o } or null
  const m = /^([a-z0-9]{2,12})\.(\d{1,5})$/.exec(String(e || '')); if (!m) return null;
  const ty = ARC_BY[m[1]]; if (!ty) return null;
  const n = Number(m[2]), o = arcOpts(ty, n); if (!o) return null;
  return { ty, n, o, e: m[1] + '.' + n };
}
function arcPublic() {
  return {
    themes: ARC_THEMES, speed: ARC_SPEED.map(s => s[0]), len: ARC_LEN.map(s => s[0]), cap: ARC_DAY_CAP,
    casino: { max: ARC_STAKE_MAX, loss: ARC_LOSS_CAP, win: ARC_WIN_CAP, rake: ARC_RAKE, on: ARC_CASINO_ON ? 1 : 0 },
    types: ARC_TYPES.map(t => ({ id: t.id, n: t.n, e: t.e, g: t.g, m: t.m, pl: t.pl, rs: t.rs.map(r => r[0]), T: t.T, d: t.d, sol: t.sol ? 1 : 0, co: t.co || null, cas: t.cas ? 1 : 0, bank: t.bank ? 1 : 0, sx: t.cas ? arcMax(t) : 0, bs: t.bs || 0, mx: t.mx || 0, ko: t.ko ? 1 : 0, win: t.win ? 1 : 0, rp: t.m === 'r' ? t.rs.map(r => r[1] || {}) : undefined }))
  };
}
const arcTotal = () => ARC_TYPES.reduce((n, t) => n + arcCount(t), 0);

/* ---------- small tools for the engines ---------- */
const arcSeats = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const arcOther = (s, n) => (s + 1) % n;
function arcShuffle(a, rnd) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
const arcRI = (rnd, lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
/* a depth-limited negamax for the board bots: G = { moves(S, p) -> [m], apply(S, p, m) -> S2 (a copy), score(S, p) -> number (for p, higher is better), done(S) -> bool } */
function arcNegamax(G, S, p, depth, a, b) {
  if (depth <= 0 || G.done(S)) return G.score(S, p);
  const ms = G.moves(S, p); if (!ms.length) return G.score(S, p);
  let best = -Infinity;
  for (const m of ms) {
    const S2 = G.apply(S, p, m), np = G.next ? G.next(S2, p, m) : 1 - p;
    const v = (np === p ? 1 : -1) * arcNegamax(G, S2, np, depth - 1, np === p ? a : -b, np === p ? b : -a);
    if (v > best) best = v; if (v > a) a = v; if (a >= b) break;
  }
  return best;
}
function arcBestMove(G, S, p, depth, rnd, noise) {
  const ms = G.moves(S, p); if (!ms.length) return null;
  let best = [], bv = -Infinity;
  for (const m of ms) {
    const S2 = G.apply(S, p, m), np = G.next ? G.next(S2, p, m) : 1 - p;
    const v = (np === p ? 1 : -1) * arcNegamax(G, S2, np, depth - 1, -Infinity, Infinity) + (noise ? (rnd() - 0.5) * noise : 0);
    if (v > bv + 1e-9) { bv = v; best = [m]; } else if (Math.abs(v - bv) <= 1e-9) best.push(m);
  }
  return best[Math.floor(rnd() * best.length)];
}

/* ---------- rooms ---------- */
const arcRooms = new Map();
let arcSeq = 0;
const ARC_CODE_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function arcMkCode() { for (let t = 0; t < 40; t++) { let s = ''; for (let i = 0; i < 4; i++) s += ARC_CODE_CH[Math.floor(Math.random() * ARC_CODE_CH.length)]; if (![...arcRooms.values()].some(r => r.code === s)) return s; } return String(Date.now() % 100000); }
const arcHumans = r => r.seats.filter(s => s.c).length;
const arcSeatName = s => s.c ? s.c.user.name : s.n;
function arcSeatPub(r, s, i) { return { i, n: arcSeatName(s), av: s.av || '🤖', bot: s.c ? 0 : 1, rdy: s.rdy ? 1 : 0, host: r.host === i ? 1 : 0, sc: s.sc == null ? null : s.sc, off: s.off ? 1 : 0 }; }
function arcSend(r, fn) { r.seats.forEach((s, i) => { if (s.c) s.c.send(fn(i)); }); for (const sp of r.specs) sp.send(fn(-1)); }
function arcRoomMsg(r, i) {
  return { t: 'arcroom', id: r.id, code: r.code, pub: r.pub ? 1 : 0, e: r.e, st: r.st, stake: r.stake || 0, mu: r.stake ? arcMu(r.ty, r.o) : 1, min: r.ty.pl[0], max: r.ty.pl[1], host: r.host, you: i, seats: r.seats.map((s, k) => arcSeatPub(r, s, k)), sp: r.specs.size };
}
function arcPushRoom(r) { arcSend(r, i => arcRoomMsg(r, i)); }
function arcSeatNew(c, bot) { return c ? { c, av: c.user.av || '🧙', rdy: false, idle: 0 } : { c: null, n: pick(SC_BOTN) + (bot ? '' : ''), av: pick(['🤖', '👾', '🦊', '🐼', '🐸', '🦄', '🐙', '🦖', '🐧', '🦁']), rdy: true, idle: 0, bot: 1 }; }
function arcNewRoom(c, pe, o) {
  o = o || {};
  const r = { id: ++arcSeq, code: o.code || '', pub: Boolean(o.pub), stake: o.stake || 0, esc: [], e: pe.e, ty: pe.ty, E: ARC_ENG[pe.ty.id], o: pe.o, n: pe.n, host: 0, seats: [], specs: new Set(), st: 'lobby', S: null, born: Date.now(), dl: 0, botAt: 0, mvn: 0, rounds: 0, lv: o.lv || 2, rnd: seeded(hashStr(pe.e + ':' + (++arcSeq) + ':' + Date.now())) };
  r.seats.push(arcSeatNew(c));
  arcRooms.set(r.id, r);
  c.arc = { r, i: 0 };
  return r;
}
function arcFillBots(r) {
  const want = Math.min(r.ty.pl[1], Math.max(r.ty.pl[0], r.ty.fill || 0));
  while (r.seats.length < want) r.seats.push(arcSeatNew(null));
  for (const s of r.seats) if (!s.c) arcFindName(r, s);
}
function arcFindName(r, s) { const used = new Set(r.seats.filter(q => q !== s).map(arcSeatName)); let n = s.n; for (let t = 0; t < 30 && used.has(n); t++) n = pick(SC_BOTN) + (t > 8 ? Math.floor(Math.random() * 90 + 10) : ''); s.n = n; }

function arcCasinoErr(u, ty, o, stake) {   // why this player may not sit at a staked table (or '')
  if (!stake) return '';
  if (!ARC_CASINO_ON) return 'The casino is closed right now — you can still play for free.';
  const a = arcUser(u);
  const left = ARC_LOSS_CAP + a.cl;   // how much more this player may lose today
  if (left <= 0) return `The casino is closed for you today (you reached the ${ARC_LOSS_CAP}-coin loss limit). Free play is still open!`;
  const need = stake * arcMu(ty, o);
  if (need > left) return `Today's loss limit has only 🪙${left} left, and this table can cost up to 🪙${need}. Pick a lower stake or play for free.`;
  if (u.coins < need) return `You need ${need} coins for this table (stake ${stake} × up to ${need / stake}). Pick a lower stake or play for free.`;
  return '';
}
function arcJoin(c, m) {
  const u = c.user; if (!u) return;
  if (c.arc) { arcResend(c); return; }
  if (c.room || c.queue || c.pen || c.spec || c.sp || c.soc || c.wd || c.sq || c.xw) leaveAll(c);
  tradeDrop(c, `${u.name} went to the arcade — trade cancelled.`);
  const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const deny = why => c.send({ t: 'arcdeny', why });
  let r = null;
  if (m.id) { r = arcRooms.get(Number(m.id)); if (!r) return deny('That game is over.'); }
  else if (code) { r = [...arcRooms.values()].find(x => x.code === code); if (!r && !m.e) return deny('No game with that code. Ask your friend for the code, or start one yourself.'); }
  if (r) {   // joining a room
    if (r.st === 'end' && !arcHumans(r)) return deny('That game is over.');
    if (r.stake && !m.watch && r.st === 'lobby') { const why = arcCasinoErr(u, r.ty, r.o, r.stake); if (why) return deny(why); }
    if (m.watch) { r.specs.add(c); c.arc = { r, i: -1 }; arcPushRoom(r); arcResend(c); return; }
    if (r.st !== 'lobby') { r.specs.add(c); c.arc = { r, i: -1 }; arcPushRoom(r); arcResend(c); c.send({ t: 'toast', text: 'That game already started — you are watching.' }); return; }
    let i = r.seats.findIndex(s => !s.c && s.bot);   // a bot's place is given up for a person
    if (i < 0 && r.seats.length < r.ty.pl[1]) { r.seats.push(arcSeatNew(c)); i = r.seats.length - 1; }
    else if (i < 0) return deny('That game is full.');
    else r.seats[i] = arcSeatNew(c);
    c.arc = { r, i };
    if (r.host < 0 || !r.seats[r.host] || !r.seats[r.host].c) r.host = i;
    arcPushRoom(r);
    return;
  }
  const pe = arcParse(m.e);
  if (!pe) return deny('That game does not exist.');
  if (ARC_OFF.has(pe.ty.id)) return deny('An admin switched that game off for now.');
  const mode = m.mode === 'solo' || m.mode === 'quick' || m.mode === 'code' || m.mode === 'open' ? m.mode : 'solo';
  const want = Math.floor(Number(m.stake) || 0), stake = pe.ty.cas ? clampN(want, 0, arcMax(pe.ty)) : 0;
  { const why = arcCasinoErr(u, pe.ty, pe.o, stake); if (why) return deny(why); }
  if (pe.ty.cas && want > stake) c.send({ t: 'toast', text: `🎰 The highest stake here is 🪙${stake}, so your table uses that.` });   // be open about it when a stake is lowered to the limit
  if (mode === 'quick') {
    const f = [...arcRooms.values()].find(x => x.pub && x.st === 'lobby' && x.e === pe.e && (x.stake || 0) === stake && x.seats.length < x.ty.pl[1]);
    if (f) { f.seats.push(arcSeatNew(c)); c.arc = { r: f, i: f.seats.length - 1 }; arcPushRoom(f); return; }
  }
  r = arcNewRoom(c, pe, { pub: mode === 'quick' || mode === 'open', code: mode === 'code' ? (code || arcMkCode()) : '', lv: clampN(m.lv, 1, 3), stake });
  if (mode === 'solo') { arcFillBots(r); arcStart(r); return; }
  arcPushRoom(r);
}
function arcResend(c) {
  const a = c.arc; if (!a) return;
  const r = a.r;
  c.send(arcRoomMsg(r, a.i));
  if (r.ty.m === 'r') { if (r.st === 'play' && r.S && !r.nextRd) { const S = r.S, now = Date.now(); c.send(arcGoMsg(r, a.i, { in: Math.max(0, S.t0 - now), el: Math.max(0, (now - S.t0) / 1000), sc: S.sc })); } }
  else if (r.st === 'play' || r.st === 'end') c.send(arcStMsg(r, a.i));
  if (r.st === 'end' && r.endMsg) c.send(Object.assign({}, r.endMsg, { you: a.i, rew: r.rews ? r.rews[a.i] || null : null }));
}
function arcLeave(c, tell) {
  const a = c.arc; if (!a) return; c.arc = null;
  const r = a.r;
  if (a.i < 0) { r.specs.delete(c); if (tell) c.send({ t: 'arcleft' }); return; }
  const s = r.seats[a.i], who = c.user ? c.user.name : 'A player';
  let left = false;
  if (s && s.c === c) {
    left = true;
    if (r.st === 'play' && r.stake && r.esc[a.i] && c.user) { const lost = r.esc[a.i]; editUser(c.user, x => { const q = arcUser(x); q.esc = 0; q.cl -= lost; q.cp += 1; }); r.esc[a.i] = 0; s.forf = true; c.send({ t: 'toast', text: `🎰 You left a staked game, so the stake is gone (🪙${lost} — it counts toward today's loss limit).` }); }   // leaving a staked game forfeits the stake
    s.c = null; s.n = c.user ? c.user.name : 'Player'; s.bot = 1; s.rdy = true; s.off = 1;
    if (r.st === 'lobby') { r.seats.splice(a.i, 1); r.seats.forEach((q, k) => { if (q.c && q.c.arc) q.c.arc.i = k; }); if (r.host === a.i) r.host = r.seats.findIndex(q => q.c); else if (r.host > a.i) r.host -= 1; }
    else if (r.st === 'play' && r.ty.m === 'r') { /* a race keeps its score for the leaver */ }
    else if (r.st === 'play') arcFindName(r, s);
  }
  if (tell) c.send({ t: 'arcleft' });
  if (!arcHumans(r)) { arcRooms.delete(r.id); for (const sp of r.specs) { sp.arc = null; sp.send({ t: 'arcleft' }); } r.specs.clear(); return; }
  if (left) { const said = r.st === 'lobby' ? `${who} left the table.` : r.st === 'play' && r.ty.m === 't' ? `${who} left — a bot took their seat.` : `${who} left.`; for (const q of r.seats) if (q.c) q.c.send({ t: 'toast', text: said }); }   // the people still here are told
  if (r.host < 0 || !r.seats[r.host] || !r.seats[r.host].c) r.host = r.seats.findIndex(q => q.c);
  if (r.st === 'play' && r.ty.m === 't' && r.S && !r.S.res) { r.botAt = Date.now() + 500; }
  arcPushRoom(r);
}

/* ---------- starting, playing, finishing ---------- */
function arcEscrowCheck(r) {   // everyone at a staked table must be able to pay (and be allowed to); a person who cannot is sent out and the game waits
  if (!r.stake) return true;
  for (const s of r.seats) {
    if (!s.c || !s.c.user) continue;
    const why = arcCasinoErr(s.c.user, r.ty, r.o, r.stake);
    if (why) { const c = s.c; arcLeave(c, true); c.send({ t: 'toast', text: '🎰 ' + why }); for (const q of r.seats) if (q.c) q.c.send({ t: 'toast', text: 'The game did not start: a player could not pay the stake.' }); return false; }
  }
  return true;
}
function arcEscrowTake(r) {   // the stakes go into escrow (the most a person can lose in this game); arcFinish settles them
  r.esc = r.seats.map(() => 0);
  if (!r.stake) return;
  const need = r.stake * arcMu(r.ty, r.o);
  r.seats.forEach((s, i) => { if (s.c && s.c.user) { r.esc[i] = need; editUser(s.c.user, x => { x.coins = Math.max(0, x.coins - need); arcUser(x).esc = need; }); } });
}
function arcStart(r) {
  if (!arcEscrowCheck(r)) { if (arcRooms.has(r.id)) { r.st = 'lobby'; arcPushRoom(r); } return; }
  r.round = (r.round || 0) + 1;
  arcFillBots(r);
  if (r.round > 1 && r.ty.m === 't' && r.seats.length === 2) {   // a rematch swaps the seats: the other player starts (and plays the other colour)
    const host = r.seats[r.host] ? r.seats[r.host].c : null;
    r.seats.reverse();
    r.seats.forEach((q, k) => { if (q.c && q.c.arc) q.c.arc.i = k; });
    r.host = Math.max(0, r.seats.findIndex(q => q.c && q.c === host));
  }
  for (const s of r.seats) { s.sc = null; s.idle = 0; s.rem = false; if (!s.c) s.rdy = true; s.fin = false; s.forf = false; }
  arcEscrowTake(r);
  r.st = 'play'; r.endMsg = null; r.rews = null; r.mvn = 0;
  const n = r.seats.length;
  if (r.ty.m === 't') {
    r.S = r.E.init(r.o, n, r.rnd);
    r.dl = Date.now() + arcSecs(r) * 1000 + 4000 * ARC_TS;
    r.botAt = Date.now() + 900;
    arcSend(r, i => arcStMsg(r, i));
    arcPushRoom(r);
  } else {
    r.S = null; r.nextRd = 0; arcRaceInit(r);
    arcPushRoom(r);
  }
}
const arcRP = r => (r.o.R && r.o.R[1]) || {};
const arcGoal = r => { const P = arcRP(r); return P.goal ? Math.round(P.goal * r.seats.length * r.S.dur / 60) : 0; };   // the team's goal of a co-op race
function arcRaceInit(r) {   // a score race (or one round of a knockout): everybody plays the same seeded challenge
  const n = r.seats.length, P = arcRP(r), ko = Boolean(r.ty.ko && P.ko), full = ARC_LEN[r.o.mx][1] * ARC_TSS, prev = r.S, again = Boolean(prev && prev.ko && ko);
  const dur = ko ? Math.max(15 * ARC_TSS, Math.round(full / 3 * 10) / 10) : full;
  const S = { seed: Math.floor(r.rnd() * 1e9), dur, t0: Date.now() + 3500 * ARC_TSS, go: false, sc: arcSeats(n, () => 0), bots: null, ko, rd: again ? prev.rd + 1 : 1, alive: again ? prev.alive : arcSeats(n, () => true), out: again ? prev.out : [], tot: again ? prev.tot : arcSeats(n, () => 0) };
  S.bots = r.seats.map(s => (s.c ? 0 : (0.35 + r.rnd() * 0.5) * r.ty.bs * dur));   // what the bots will score at the end
  r.S = S; r.dl = S.t0 + dur * 1000 + 6000 * ARC_TSS;
  for (const s of r.seats) { s.fin = false; s.sc = null; s.lastRel = 0; }
  arcSend(r, i => arcGoMsg(r, i));
}
const arcGoMsg = (r, i, extra) => Object.assign({ t: 'arcgo', id: r.id, e: r.e, seed: r.S.seed, dur: r.S.dur, in: Math.round(3500 * ARC_TSS), you: i, n: r.seats.length, ko: r.S.ko ? { rd: r.S.rd, alive: r.S.alive.slice() } : null, goal: arcGoal(r) }, extra || {});
function arcStMsg(r, i) {
  const S = r.S;
  const msg = { t: 'arcst', id: r.id, e: r.e, st: r.st, stake: r.stake || 0, seat: i, turn: S.turn == null ? -1 : S.turn, need: S.need || null, tl: r.dl ? Math.max(0, r.dl - Date.now()) : 0, mv: r.mvn, round: r.round || 1, seats: r.seats.map((s, k) => arcSeatPub(r, s, k)) };
  msg.ui = r.E.ui(S, i, r.o);
  if (S.log && S.log.length) msg.log = S.log.slice(-3);
  if (S.sc) msg.sc = S.sc;
  return msg;
}
function arcPush(r) { arcSend(r, i => arcStMsg(r, i)); }
function arcTurnDeadline(r) { const S = r.S; r.dl = Date.now() + arcSecs(r) * 1000 + 1500 * ARC_TS; const t = S.turn; r.botAt = t >= 0 && r.seats[t] && !r.seats[t].c ? Date.now() + 650 + Math.random() * 900 : 0; if (t === -1) r.botAt = Date.now() + 700 + Math.random() * 800; }
function arcMove(r, seat, m) {
  const S = r.S; if (!S || r.st !== 'play' || S.res) return 'The game is over.';
  const myTurn = S.turn === seat || (S.turn === -1 && S.need && S.need.includes(seat));
  if (!myTurn) return 'It is not your turn.';
  const err = r.E.mv(S, seat, m, r.o, r.rnd);
  if (err) return err;
  r.mvn += 1;
  if (S.res) return arcFinish(r), null;
  arcTurnDeadline(r); arcPush(r);
  return null;
}
function arcBotStep(r) {
  const S = r.S, now = Date.now();
  const seatsToMove = S.turn >= 0 ? [S.turn] : (S.need || []);
  for (const i of seatsToMove) {
    const s = r.seats[i]; if (!s || s.c) continue;
    let m = null; try { m = r.E.bot(S, i, r.o, r.rnd, r.lv); } catch (e) { console.error('arcade bot', r.ty.id, e.stack || e.message); }
    if (m === null || m === undefined) { console.error('arcade bot has no move', r.ty.id); S.res = { w: -1, why: 'Nobody can move' }; return arcFinish(r); }
    const err = arcMove(r, i, m);
    if (err) { console.error('arcade bot made an illegal move', r.ty.id, JSON.stringify(m), err); S.res = { w: -1, why: 'The game got stuck' }; return arcFinish(r); }
    return;
  }
  r.botAt = now + 500;
}
function arcPlaceOf(res, i, n) {   // 1 = first ... ; 0 = draw
  if (res.pl) return res.pl[i];
  if (res.rank) { const k = res.rank.indexOf(i); return k < 0 ? n : k + 1; }
  if (res.w === -1 || res.w == null) return 0;
  if (Array.isArray(res.w)) return res.w.includes(i) ? 1 : 2;
  return res.w === i ? 1 : 2;
}
function arcFinish(r) {
  const S = r.S, res = S.res || (S.res = { w: -1, why: 'The game ended' });
  r.st = 'end'; r.dl = 0; r.botAt = 0;
  const n = r.seats.length;
  const places = r.seats.map((s, i) => arcPlaceOf(res, i, n));
  r.endMsg = { t: 'arcend', id: r.id, e: r.e, w: res.w == null ? -1 : res.w, rank: res.rank || null, why: res.why || '', sc: res.sc || S.sc || null, places, team: res.team == null ? null : res.team, goal: res.goal || 0 };
  r.rews = r.seats.map(() => null);
  const humans = arcHumans(r);
  r.seats.forEach((s, i) => {
    if (!s.c || !s.c.user) return;
    const u = s.c.user, place = places[i];
    const real = r.ty.m === 'r' ? true : (r.mvn >= 2 && !s.gone);
    const vsHuman = humans >= 2;
    const rew = { coins: 0, xp: 0, drap: 0, p: place };
    editUser(u, x => {
      const a = arcUser(x);
      if (r.stake && r.esc && r.esc[i] != null) {   // the casino: settle the stake (net is counted in stakes: +1 = won one stake, -1 = lost it)
        const mu = arcMu(r.ty, r.o), winners = places.filter(q => q === 1).length;
        let net = res.net ? Number(res.net[i]) || 0 : (place === 1 ? n / Math.max(1, winners) - 1 : place === 0 ? 0 : -1);
        net = Math.max(-mu, Math.min(net, r.ty.bank ? 150 : n * mu));   // what a seat can win is limited by what the others put in (a bank game: by its biggest payout)
        let d = Math.round(r.stake * net), rake = 0, capped = false;
        if (d > 0 && (r.ty.bank || r.seats.some(q => !q.c))) {   // money that comes from the house (the bank or the bots): a small rake and a daily cap
          if (!r.ty.bank) { rake = Math.floor(d * ARC_RAKE); d -= rake; }
          const room = Math.max(0, ARC_WIN_CAP - a.cw); if (d > room) { d = room; capped = true; } a.cw += d;
        }
        const ret = Math.min(r.esc[i] || 0, a.esc || 0);
        x.coins = Math.max(0, x.coins + ret + d); a.esc = 0; a.cl += d; a.cp += 1; if (d > a.cb) a.cb = d;
        rew.pay = d; rew.stake = r.stake; if (capped) rew.capped = 1; if (rake) rew.rake = rake;
        r.esc[i] = 0;
      }
      if (real) {
        a.p += 1; if (place === 1) { a.w += 1; if (vsHuman) a.hw += 1; } else if (place === 0) a.d += 1; else a.l += 1;
        const t = a.ty[r.ty.id] || (a.ty[r.ty.id] = [0, 0]); t[0] += 1; if (place === 1) t[1] += 1;
        if (r.ty.m === 'r' && res.sc && res.sc[i] != null) { const best = Math.max(a.hs[r.ty.id] || 0, Math.floor(res.sc[i])); a.hs[r.ty.id] = best; rew.best = best; }
        const capped = a.dn >= ARC_DAY_CAP; a.dn += 1;
        const base = 30 + Math.min(x.level, 100) * 1.5;
        const pm = place === 1 ? 2 : place === 0 ? 1.1 : place === 2 ? 1 : 0.7;
        rew.coins = Math.round(base * pm * (vsHuman ? 1 : 0.4) * arcBoost() * (capped ? 0.1 : 1));
        rew.xp = Math.round(rew.coins * 0.3);
        if (place === 1 && vsHuman && !capped && Math.random() < 0.2) rew.drap = drapx(1);
        x.coins += rew.coins; x.drapkins += rew.drap; addXp(x, rew.xp);
        if (r.ty.win && !capped) { const fl = wdPayUser(x, flx((place === 1 ? 14 : place === 2 ? 9 : 5) * (vsHuman ? 1 : 0.5))); if (fl > 0) rew.fl = fl; }   // v14: the winter games pay snowflakes (the Wonderland's daily limit counts them too)
      }
    });
    r.rews[i] = rew;
    s.c.send(Object.assign({}, r.endMsg, { you: i, rew }));
  });
  for (const sp of r.specs) sp.send(Object.assign({}, r.endMsg, { you: -1, rew: null }));
  if (r.ty.m === 't') arcPush(r);
  arcPushRoom(r);
}
function arcRefund(r) {   // a game that broke: give the escrowed stakes back
  if (!r.stake || !r.esc) return;
  r.seats.forEach((s, i) => { if (s.c && s.c.user && r.esc[i] > 0) { const back = r.esc[i]; r.esc[i] = 0; editUser(s.c.user, x => { const a = arcUser(x), ret = Math.min(back, a.esc || 0); x.coins += ret; a.esc = Math.max(0, a.esc - ret); }); s.c.send({ t: 'toast', text: '🎰 The game broke, so your stake was given back.' }); } });
}
function arcTick() {
  const now = Date.now();
  for (const r of [...arcRooms.values()]) {
    try {
      if (r.st === 'lobby') {
        if (!arcHumans(r)) { arcRooms.delete(r.id); continue; }
        if (r.pub && r.seats.length >= r.ty.pl[1] && r.seats.every(s => s.c) && !r.auto) { r.auto = now + 2500; }
        if (r.auto && now >= r.auto) { r.auto = 0; arcStart(r); }
        if (now - r.born > 20 * 60000) { for (const s of r.seats) if (s.c) { s.c.arc = null; s.c.send({ t: 'arcleft' }); } arcRooms.delete(r.id); }
        continue;
      }
      if (r.st === 'end') { if (!arcHumans(r) || now - (r.endAt || (r.endAt = now)) > 10 * 60000) { for (const s of r.seats) if (s.c) { s.c.arc = null; s.c.send({ t: 'arcleft' }); } arcRooms.delete(r.id); } continue; }
      if (r.ty.m === 'r') { arcRaceTick(r, now); continue; }
      const S = r.S;
      if (r.E.tick && r.E.tick(S, now, r.rnd)) { if (S.res) { arcFinish(r); continue; } arcPush(r); }
      if (S.res) continue;
      const mover = S.turn >= 0 ? [S.turn] : (S.need || []);
      if (r.botAt && now >= r.botAt && mover.some(i => r.seats[i] && !r.seats[i].c)) { arcBotStep(r); continue; }
      if (r.dl && now > r.dl) {   // a person ran out of time: the bot plays the move, and two misses in a row mean they are gone
        const mv = mover.filter(i => r.seats[i] && r.seats[i].c);
        if (!mv.length) { r.dl = now + 5000; continue; }
        const i = mv[0], s = r.seats[i];
        s.idle += 1;
        if (s.idle >= 2 && arcHumans(r) > 1 || s.idle >= 4) { s.c.send({ t: 'toast', text: '⏱️ You were away too long, so the game moved on without you.' }); const c2 = s.c; arcLeave(c2, true); continue; }
        let m = null; try { m = r.E.bot(S, i, r.o, r.rnd, 1); } catch (_) { /* none */ }
        if (m !== null && m !== undefined) { s.c.send({ t: 'toast', text: '⏱️ Time is up — a move was played for you.' }); const err = arcMove(r, i, m); if (err) r.dl = now + 5000; }
        else r.dl = now + 5000;
      }
    } catch (e) { console.error('arcade room', r.ty && r.ty.id, e.stack || e.message); arcRefund(r); arcRooms.delete(r.id); for (const s of r.seats) if (s.c) { s.c.arc = null; s.c.send({ t: 'arcleft' }); } }
  }
}
function arcRaceTick(r, now) {
  if (r.nextRd) { if (now >= r.nextRd) { r.nextRd = 0; arcRaceInit(r); arcPushRoom(r); } return; }
  const S = r.S;
  if (!S.go && now >= S.t0) { S.go = true; }
  if (S.go && now < S.t0 + S.dur * 1000) {   // the bots creep up
    const f = (now - S.t0) / (S.dur * 1000);
    r.seats.forEach((s, i) => { if (!s.c && S.bots[i] != null && (!S.ko || S.alive[i])) S.sc[i] = Math.floor(S.bots[i] * f * f * (3 - 2 * f)); });
    if (now - (r.lastRel || 0) > 700) { r.lastRel = now; arcSend(r, () => ({ t: 'arcsc', id: r.id, sc: S.sc })); }
  }
  const allDone = r.seats.every((s, i) => !s.c || s.fin || (S.ko && !S.alive[i]));
  const over = now >= S.t0 + S.dur * 1000 + 2500 * ARC_TSS;
  if (over || now > r.dl || (S.go && allDone && now >= S.t0 + 1500 * ARC_TSS)) arcRaceEnd(r, now);
}
function arcRaceEnd(r, now) {
  const S = r.S, n = r.seats.length;
  r.seats.forEach((s, i) => { if (!s.c && S.bots[i] != null && (!S.ko || S.alive[i])) S.sc[i] = Math.floor(S.bots[i]); });
  if (S.ko) return arcKoRound(r, now);
  const idx = r.seats.map((_, i) => i).sort((a, b) => S.sc[b] - S.sc[a] || a - b), top = S.sc[idx[0]], goal = arcGoal(r);
  if (goal) { const tot = S.sc.reduce((x, y) => x + y, 0); S.res = { w: tot >= goal ? arcSeats(n, i => i) : [], sc: S.sc.slice(), team: tot, goal, why: tot >= goal ? `Team score ${tot} — the goal of ${goal} is reached!` : `Team score ${tot} — the goal was ${goal}` }; }
  else S.res = { rank: idx, w: S.sc.filter(v => v === top).length > 1 && top === 0 ? -1 : idx[0], sc: S.sc.slice(), why: 'Final scores' };
  arcFinish(r);
}
function arcKoRound(r, now) {   // knockout: the lowest score of the round goes out; the last player standing wins
  const S = r.S, n = r.seats.length;
  const alive = () => arcSeats(n, i => i).filter(i => S.alive[i]);
  const drop = () => {
    const al = alive(); let low = [al[0]];
    for (const i of al.slice(1)) { const c = S.sc[i] - S.sc[low[0]] || S.tot[i] - S.tot[low[0]]; if (c < 0) low = [i]; else if (c === 0) low.push(i); }
    const out = low[Math.floor(r.rnd() * low.length)]; S.alive[out] = false; S.out.push(out); return out;
  };
  S.sc.forEach((v, i) => { if (S.alive[i]) S.tot[i] += v; });
  const out = drop(), sc = S.sc.slice();
  arcSend(r, () => ({ t: 'arcrd', id: r.id, rd: S.rd, out, sc, alive: S.alive.slice() }));
  while (alive().length > 1 && !alive().some(i => r.seats[i].c)) { S.bots.forEach((v, i) => { S.sc[i] = Math.floor(v * (0.6 + r.rnd() * 0.8)); }); drop(); }   // only bots are left: play it out at once
  const al = alive();
  if (al.length === 1) { S.res = { w: al[0], rank: [al[0]].concat(S.out.slice().reverse()), sc, why: 'The last player standing' }; return arcFinish(r); }
  r.nextRd = now + 4500 * ARC_TSS; r.dl = r.nextRd + 20000 * ARC_TSS;
}
H.arcjoin = (c, m) => arcJoin(c, m || {});
H.arcleave = c => { if (c.arc) { arcLeave(c, true); sendMe(c); } };
H.arcstart = c => {
  const a = c.arc; if (!a || a.i < 0) return; const r = a.r;
  if (r.st !== 'lobby' || r.host !== a.i) return;
  if (arcHumans(r) < 1) return;
  arcStart(r);
};
H.arcmv = (c, m) => {
  const a = c.arc; if (!a || a.i < 0 || !m) return;
  const r = a.r; if (r.ty.m !== 't') return;
  const s = r.seats[a.i]; if (s) s.idle = 0;
  const err = arcMove(r, a.i, m.m);
  if (err) c.send({ t: 'arcerr', text: err });
};
H.arcsc = (c, m) => {   // a score race: "I am at this score" (and "I am done" with fin)
  const a = c.arc; if (!a || a.i < 0 || !m) return;
  const r = a.r; if (r.ty.m !== 'r' || r.st !== 'play' || !r.S) return;
  const S = r.S, now = Date.now(); if (now < S.t0 - 300) return;
  const s = r.seats[a.i]; if (!s || s.fin) return;
  if (S.ko && !S.alive[a.i]) return;
  const el = Math.max(0.5, Math.min(S.dur + 3, (now - S.t0) / 1000));
  let v = Math.floor(Number(m.s)); if (!(v >= 0)) return;
  v = Math.min(v, Math.ceil(r.ty.mx * el) + 3);
  if (v < (S.sc[a.i] || 0) && !m.fin) return;
  S.sc[a.i] = v; s.sc = v; s.idle = 0;
  if (m.fin) s.fin = true;
  if (now - (s.lastRel || 0) > 400 || m.fin) { s.lastRel = now; arcSend(r, () => ({ t: 'arcsc', id: r.id, sc: S.sc, fin: r.seats.map(q => (q.fin ? 1 : 0)) })); }
};
H.arcrematch = c => {
  const a = c.arc; if (!a || a.i < 0) return; const r = a.r; if (r.st !== 'end') return;
  const s = r.seats[a.i]; if (s) s.rem = true;
  if (r.seats.every(q => !q.c || q.rem)) { r.seats = r.seats.filter(q => q.c || r.seats.length <= r.ty.pl[1]); arcStart(r); }
  else arcPushRoom(r);
};
H.arcback = c => {   // from the end screen back to the lobby of the same room (to change the game, leave)
  const a = c.arc; if (!a || a.i < 0) return; const r = a.r; if (r.st !== 'end') return;
  const s = r.seats[a.i]; if (s) s.rem = true; arcPushRoom(r);
};
H.arclist = c => {
  const rooms = [...arcRooms.values()].filter(r => r.pub && r.st === 'lobby').slice(0, 30).map(r => ({ id: r.id, e: r.e, n: arcHumans(r), max: r.ty.pl[1] }));
  const cnt = {}; let total = 0;
  for (const r of arcRooms.values()) { const h = arcHumans(r); if (h) { cnt[r.ty.id] = (cnt[r.ty.id] || 0) + h; total += h; } }
  const a = c.user ? arcUser(c.user) : null;
  c.send({ t: 'arcinfo', rooms, cnt, total, games: arcRooms.size, off: [...ARC_OFF], cas: a ? { cl: a.cl, cw: a.cw, cb: a.cb, closed: !ARC_CASINO_ON || a.cl <= -ARC_LOSS_CAP ? 1 : 0, on: ARC_CASINO_ON ? 1 : 0 } : null });
};
H.arcinvite = (c, m) => {
  const a = c.arc; if (!a || a.i < 0 || !m) return; const r = a.r;
  if (r.st !== 'lobby' && r.st !== 'end') return;
  const to = online.get(key(m.to)); if (!to || to === c || !to.user) return c.send({ t: 'toast', text: 'That friend is not online.' });
  if (!c.user.friends.some(f => key(f) === key(to.user.name))) return c.send({ t: 'toast', text: 'You can only invite your friends.' });
  if (!r.code) r.code = arcMkCode();
  to.send({ t: 'arcinv', from: c.user.name, e: r.e, code: r.code });
  c.send({ t: 'toast', text: `📨 Invited ${to.user.name}.` });
  arcPushRoom(r);
};
H.arcresign = c => {
  const a = c.arc; if (!a || a.i < 0) return; const r = a.r;
  if (r.st !== 'play' || r.ty.m !== 't' || !r.S || r.S.res) return;
  if (r.seats.length === 2) { r.S.res = { w: 1 - a.i, why: arcSeatName(r.seats[a.i]) + ' resigned' }; arcFinish(r); }
  else arcLeave(c, true);
};
/* ---------- ENGINE: Tic-Tac-Toe Plus (m,n,k games and Gomoku) ---------- */
function arcLine(b, w, h, i, p, k, out) {   // does a line of k (or more) of p run through cell i? (out collects the cells)
  const x = i % w, y = (i / w) | 0;
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const cells = [i];
    for (let s = 1; s < 30; s++) { const xx = x + dx * s, yy = y + dy * s; if (xx < 0 || yy < 0 || xx >= w || yy >= h || b[yy * w + xx] !== p) break; cells.push(yy * w + xx); }
    for (let s = 1; s < 30; s++) { const xx = x - dx * s, yy = y - dy * s; if (xx < 0 || yy < 0 || xx >= w || yy >= h || b[yy * w + xx] !== p) break; cells.push(yy * w + xx); }
    if (cells.length >= k) { if (out) for (const c of cells) out.push(c); return true; }
  }
  return false;
}
const ARC_TTT = {
  init(o) { const [, w, h, k, mis] = o.R; return { w, h, k, mis, b: new Array(w * h).fill(-1), turn: 0, last: -1, nm: 0, res: null, hl: null, log: [] }; },
  mv(S, seat, m) {
    if (!Number.isInteger(m) || m < 0 || m >= S.b.length || S.b[m] !== -1) return 'That square is taken.';
    S.b[m] = seat; S.last = m; S.nm += 1;
    const hl = []; const line = arcLine(S.b, S.w, S.h, m, seat, S.k, hl);
    if (line) { S.hl = hl; S.res = S.mis ? { w: 1 - seat, why: `${arcSeatMark(seat)} made ${S.k} in a row, so it loses` } : { w: seat, why: `${S.k} in a row` }; }
    else if (S.nm >= S.b.length) S.res = { w: -1, why: 'The board is full' };
    else S.turn = 1 - seat;
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat;
    return { k: 'grid', bd: 'grid', w: S.w, h: S.h, b: S.b, last: S.last >= 0 ? [S.last] : [], hl: S.hl || [], tg: mine ? 'e' : 0, mk: 'ox', info: S.mis ? `Misère: whoever makes ${S.k} in a row LOSES.` : `Get ${S.k} in a row.` };
  },
  bot(S, seat, o, rnd, lv) {
    const { w, h, k, mis } = S, b = S.b, opp = 1 - seat, empt = [];
    for (let i = 0; i < b.length; i++) if (b[i] === -1) empt.push(i);
    const makes = (i, p) => { b[i] = p; const r = arcLine(b, w, h, i, p, k); b[i] = -1; return r; };
    if (mis) {
      const safe = empt.filter(i => !makes(i, seat));
      const pool = safe.length ? safe : empt;
      // prefer cells that also stay safe for the opponent to avoid (leave them fewer safe cells)
      let best = [], bv = -1e9;
      for (const i of pool) { b[i] = seat; let sf = 0; for (const j of empt) if (j !== i && !makes(j, opp)) sf++; b[i] = -1; const v = -sf + rnd() * 1.2; if (v > bv) { bv = v; best = [i]; } }
      return best.length ? best[0] : pool[Math.floor(rnd() * pool.length)];
    }
    if (lv >= 2 || rnd() < 0.5) for (const i of empt) if (makes(i, seat)) return i;
    if (lv >= 2 || rnd() < 0.5) for (const i of empt) if (makes(i, opp)) return i;
    if (S.nm === 0) return empt[Math.floor(empt.length / 2)];
    if (w * h <= 16 && lv >= 2) {   // small boards: look ahead
      const G = { moves: (st, p) => { const r = []; for (let i = 0; i < st.b.length; i++) if (st.b[i] === -1) r.push(i); return r; }, apply: (st, p, m) => { const b2 = st.b.slice(); b2[m] = p; const done = arcLine(b2, w, h, m, p, k); return { b: b2, last: m, won: done ? p : -1, full: b2.indexOf(-1) < 0 }; }, done: st => st.won >= 0 || st.full, score: (st, p) => (st.won >= 0 ? (st.won === p ? 1000 : -1000) : 0) };
      const m = arcBestMove(G, { b: b.slice(), won: -1, full: false }, seat, lv >= 3 ? 6 : 4, rnd, 0.2);
      if (m !== null) return m;
    }
    // heuristic for big boards: score every empty cell near the stones by the windows it belongs to
    const near = i => { const x = i % w, y = (i / w) | 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && b[yy * w + xx] !== -1) return true; } return false; };
    const pool = empt.filter(near); const cand = pool.length ? pool : empt;
    let best = -1, bv = -1e18;
    for (const i of cand) {
      const x = i % w, y = (i / w) | 0; let v = 0;
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        for (let st = -(k - 1); st <= 0; st++) {   // every window of length k that contains the cell
          let mine = 0, theirs = 0, ok = true;
          for (let j = 0; j < k; j++) { const xx = x + dx * (st + j), yy = y + dy * (st + j); if (xx < 0 || yy < 0 || xx >= w || yy >= h) { ok = false; break; } const q = b[yy * w + xx]; if (q === seat) mine++; else if (q === opp) theirs++; }
          if (!ok) continue;
          if (theirs === 0) v += Math.pow(7, mine); else if (mine === 0) v += Math.pow(6, theirs) * 0.9;
        }
      }
      v += rnd() * (lv >= 3 ? 1 : lv === 2 ? 6 : 400) - (Math.abs(x - (w - 1) / 2) + Math.abs(y - (h - 1) / 2)) * 0.2;
      if (v > bv) { bv = v; best = i; }
    }
    return best;
  }
};
const arcSeatMark = s => (s === 0 ? 'X' : 'O');
arcType({
  id: 'ttt', n: 'Tic-Tac-Toe Plus', e: '⭕', g: 'Board', m: 't', pl: [2, 2], T: 4, d: 'Get your marks in a row, from the classic 3×3 up to Gomoku on a big board.',
  rs: [['3×3 · Get 3', 3, 3, 3, 0], ['3×3 · Misère (avoid 3)', 3, 3, 3, 1], ['4×4 · Get 4', 4, 4, 4, 0], ['4×4 · Get 3', 4, 4, 3, 0], ['5×5 · Get 4', 5, 5, 4, 0], ['5×5 · Get 5', 5, 5, 5, 0], ['6×6 · Get 5', 6, 6, 5, 0], ['7×7 · Get 5', 7, 7, 5, 0],
    ['8×8 · Get 6', 8, 8, 6, 0], ['9×9 · Get 5', 9, 9, 5, 0], ['11×11 · Get 5', 11, 11, 5, 0], ['15×15 · Gomoku', 15, 15, 5, 0], ['19×19 · Gomoku XL', 19, 19, 5, 0], ['5×5 · Misère (avoid 4)', 5, 5, 4, 1], ['6×6 · Misère (avoid 4)', 6, 6, 4, 1]]
}, ARC_TTT);

/* ---------- ENGINE: Connect Four family (drop discs; Pop Out; misère) ---------- */
function arcC4Lines(b, w, h, k) {   // [[cells of every window of length k]]
  const out = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const ex = x + dx * (k - 1), ey = y + dy * (k - 1); if (ex < 0 || ey < 0 || ex >= w || ey >= h) continue;
    const c = []; for (let j = 0; j < k; j++) c.push((y + dy * j) * w + x + dx * j); out.push(c);
  }
  return out;
}
const ARC_C4_WIN = Object.create(null);
const arcC4W = (w, h, k) => ARC_C4_WIN[w + 'x' + h + 'x' + k] || (ARC_C4_WIN[w + 'x' + h + 'x' + k] = arcC4Lines(null, w, h, k));
function arcC4Drop(S, col) { for (let y = S.h - 1; y >= 0; y--) if (S.b[y * S.w + col] === -1) return y; return -1; }
function arcC4Found(S, p) { for (const win of arcC4W(S.w, S.h, S.k)) { if (win.every(i => S.b[i] === p)) return win; } return null; }
function arcC4Apply(S, seat, m) {   // m = column, or ['p', column] (pop). Mutates S, returns null or an error
  if (Array.isArray(m)) {
    if (!S.pop) return 'Pop Out is not allowed in this game.';
    const c = m[1]; if (!Number.isInteger(c) || c < 0 || c >= S.w) return 'No such column.';
    if (S.b[(S.h - 1) * S.w + c] !== seat) return 'You can only pop your own disc from the bottom.';
    for (let y = S.h - 1; y > 0; y--) S.b[y * S.w + c] = S.b[(y - 1) * S.w + c];
    S.b[c] = -1; S.last = (S.h - 1) * S.w + c;
  } else {
    if (!Number.isInteger(m) || m < 0 || m >= S.w) return 'No such column.';
    const y = arcC4Drop(S, m); if (y < 0) return 'That column is full.';
    S.b[y * S.w + m] = seat; S.last = y * S.w + m;
  }
  S.nm += 1;
  let mine = null, theirs = null;
  if (Array.isArray(m)) { mine = arcC4Found(S, seat); theirs = arcC4Found(S, 1 - seat); }   // a pop can finish lines anywhere
  else { const cells = []; if (arcLine(S.b, S.w, S.h, S.last, seat, S.k, cells)) mine = cells; }   // a drop can only finish a line through the new disc
  if (S.mis) {
    if (mine) { S.hl = mine; S.res = { w: 1 - seat, why: `${S.k} in a row — that loses` }; }
    else if (theirs) { S.hl = theirs; S.res = { w: seat, why: `${S.k} in a row for the other side — that loses` }; }
  } else {
    if (mine) { S.hl = mine; S.res = { w: seat, why: `${S.k} in a row` }; }
    else if (theirs) { S.hl = theirs; S.res = { w: 1 - seat, why: `${S.k} in a row` }; }
  }
  if (!S.res) {
    let any = false; for (let c = 0; c < S.w; c++) if (S.b[c] === -1) { any = true; break; }
    if (!any && !S.pop) S.res = { w: -1, why: 'The board is full' };
    else if (S.pop && S.nm >= 120) S.res = { w: -1, why: 'Nobody can break through — a draw' };
  }
  if (!S.res) S.turn = 1 - seat;
  return null;
}
function arcC4Moves(S, p) {
  const r = [];
  for (let c = 0; c < S.w; c++) if (S.b[c] === -1) r.push(c);
  if (S.pop) for (let c = 0; c < S.w; c++) if (S.b[(S.h - 1) * S.w + c] === p) r.push(['p', c]);
  return r;
}
function arcC4Eval(S, p) {
  let v = 0; const q = 1 - p;
  for (const win of arcC4W(S.w, S.h, S.k)) {
    let a = 0, c = 0; for (const i of win) { const x = S.b[i]; if (x === p) a++; else if (x === q) c++; }
    if (a && c) continue;
    if (a) v += Math.pow(a, 3); else if (c) v -= Math.pow(c, 3);
  }
  const cx = (S.w - 1) / 2; for (let i = 0; i < S.b.length; i++) if (S.b[i] === p) v += 2 - Math.abs((i % S.w) - cx) * 0.3;
  return S.mis ? -v : v;
}
const ARC_C4 = {
  init(o) { const [, w, h, k, mis, pop] = o.R; return { w, h, k, mis, pop, b: new Array(w * h).fill(-1), turn: 0, last: -1, nm: 0, res: null, hl: null, log: [] }; },
  mv(S, seat, m) { return arcC4Apply(S, seat, m); },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat, tc = [], tp = [];
    if (mine) { for (let c = 0; c < S.w; c++) if (S.b[c] === -1) tc.push(c); if (S.pop) for (let c = 0; c < S.w; c++) if (S.b[(S.h - 1) * S.w + c] === seat) tp.push(c); }
    return { k: 'grid', bd: 'drop', w: S.w, h: S.h, b: S.b, last: S.last >= 0 ? [S.last] : [], hl: S.hl || [], tc, tp, mk: 'disc', info: (S.mis ? `Misère: whoever makes ${S.k} in a row LOSES.` : `Connect ${S.k}.`) + (S.pop ? ' You can also pop your own bottom disc.' : '') };
  },
  bot(S, seat, o, rnd, lv) {
    const G = {
      moves: (st, p) => arcC4Moves(st, p),
      apply: (st, p, m) => { const s2 = { w: st.w, h: st.h, k: st.k, mis: st.mis, pop: st.pop, b: st.b.slice(), nm: st.nm, res: null, last: -1, hl: null, turn: p }; arcC4Apply(s2, p, m); return s2; },
      done: st => Boolean(st.res),
      score: (st, p) => (st.res ? (st.res.w === p ? 100000 : st.res.w === -1 ? 0 : -100000) : arcC4Eval(st, p))
    };
    const area = S.w * S.h, depth = S.pop ? (lv >= 3 ? 4 : lv === 2 ? 3 : 2) : (lv >= 3 ? (area > 48 ? 6 : 7) : lv === 2 ? 4 : 2);
    const half = (S.w - 1) / 2, col = m => (Array.isArray(m) ? m[1] : m);
    const order = arcShuffle(arcC4Moves(S, seat), rnd).sort((a, b) => Math.abs(col(a) - half) - Math.abs(col(b) - half));
    let best = order[0], bv = -Infinity;
    if (lv >= 3) {   // the hard bot: alpha-beta carried across the root moves (much deeper for the same time)
      let alpha = -Infinity;
      for (const m of order) {
        const S2 = G.apply(S, seat, m);
        const v = S2.res ? G.score(S2, seat) : -arcNegamax(G, S2, 1 - seat, depth - 1, -Infinity, -alpha);
        if (v > bv) { bv = v; best = m; if (v > alpha) alpha = v; }
        if (bv >= 100000) break;
      }
      return best;
    }
    for (const m of order) {
      const S2 = G.apply(S, seat, m);
      const v = S2.res ? G.score(S2, seat) : -arcNegamax(G, S2, 1 - seat, depth - 1, -Infinity, Infinity);
      const vv = v + rnd() * (lv === 2 ? 3 : 20);
      if (vv > bv) { bv = vv; best = m; }
    }
    return best;
  }
};
arcType({
  id: 'c4', n: 'Connect Four Plus', e: '🔴', g: 'Board', m: 't', pl: [2, 2], T: 4, d: 'Drop discs and connect them. Classic boards, huge boards, Pop Out and misère twists.',
  rs: [['Classic 7×6 · Connect 4', 7, 6, 4, 0, 0], ['Mini 5×4 · Connect 4', 5, 4, 4, 0, 0], ['Narrow 6×5 · Connect 4', 6, 5, 4, 0, 0], ['Wide 8×7 · Connect 4', 8, 7, 4, 0, 0], ['Big 9×7 · Connect 5', 9, 7, 5, 0, 0], ['Huge 10×8 · Connect 5', 10, 8, 5, 0, 0],
    ['Square 8×8 · Connect 5', 8, 8, 5, 0, 0], ['Connect 3 · 5×4', 5, 4, 3, 0, 0], ['Connect 3 · 6×5', 6, 5, 3, 0, 0], ['Misère 7×6 (avoid 4)', 7, 6, 4, 1, 0], ['Misère 6×5 (avoid 4)', 6, 5, 4, 1, 0],
    ['Pop Out 7×6', 7, 6, 4, 0, 1], ['Pop Out 6×5', 6, 5, 4, 0, 1], ['Pop Out 8×7', 8, 7, 4, 0, 1]]
}, ARC_C4);

/* ---------- ENGINE: Nim family (piles, "take 1-K from a heap") ---------- */
const ARC_NIM = {
  init(o) { const [, kind, a, b, mis] = o.R; return kind === 'sub' ? { kind, piles: [a], K: b, mis, turn: 0, res: null, log: [], last: null } : { kind, piles: a.slice(), K: 0, mis: b, turn: 0, res: null, log: [], last: null }; },
  mv(S, seat, m) {
    if (!Array.isArray(m) || m.length < 2) return 'Pick a pile and how many to take.';
    const i = m[0], c = m[1];
    if (!Number.isInteger(i) || i < 0 || i >= S.piles.length) return 'No such pile.';
    if (!Number.isInteger(c) || c < 1 || c > S.piles[i]) return 'You cannot take that many.';
    if (S.kind === 'sub' && c > S.K) return `You can take 1 to ${S.K}.`;
    S.piles[i] -= c; S.last = [i, c];
    S.log.push(`${seat === 0 ? 'Blue' : 'Red'} took ${c}`);
    if (S.piles.every(x => x === 0)) S.res = S.mis ? { w: 1 - seat, why: 'took the last stone, so it loses' } : { w: seat, why: 'took the last stone' };
    else S.turn = 1 - seat;
    return null;
  },
  ui(S, seat) { return { k: 'piles', piles: S.piles, sub: S.kind === 'sub' ? S.K : 0, last: S.last, tg: !S.res && seat >= 0 && S.turn === seat ? 1 : 0, info: S.mis ? 'Misère: whoever takes the LAST stone loses.' : 'Whoever takes the LAST stone wins.' }; },
  bot(S, seat, o, rnd, lv) {
    const P = S.piles, legal = [];
    for (let i = 0; i < P.length; i++) for (let c = 1; c <= (S.kind === 'sub' ? Math.min(S.K, P[i]) : P[i]); c++) legal.push([i, c]);
    if (rnd() < (lv >= 3 ? 0.04 : lv === 2 ? 0.15 : 0.5)) return legal[Math.floor(rnd() * legal.length)];
    if (S.kind === 'sub') {
      const n = P[0], K = S.K, mod = K + 1, want = S.mis ? 1 : 0;   // leave (want mod K+1) stones
      let take = ((n - want) % mod + mod) % mod; if (take === 0 || take > K) take = 1 + Math.floor(rnd() * Math.min(K, n)); return [0, Math.min(take, n)];
    }
    const x = P.reduce((a, b) => a ^ b, 0), big = P.filter(v => v > 1).length;
    if (S.mis && big <= 1) {   // misère Nim: with one big pile left, leave an odd number of single stones
      const ones = P.filter(v => v === 1).length;
      if (big === 1) { const i = P.findIndex(v => v > 1); return [i, ones % 2 === 0 ? P[i] - 1 : P[i]]; }
      const i = P.findIndex(v => v === 1); return [i, 1];
    }
    if (x === 0) { let i = 0; for (let j = 1; j < P.length; j++) if (P[j] > P[i]) i = j; return [i, 1]; }
    for (let i = 0; i < P.length; i++) { const t = P[i] ^ x; if (t < P[i]) return [i, P[i] - t]; }
    return legal[0];
  }
};
arcType({
  id: 'nim', n: 'Nim & Take-Away', e: '🪨', g: 'Strategy', m: 't', pl: [2, 2], T: 4, d: 'Take stones in turns. The player who takes the last one wins… or loses!',
  rs: [['Classic 3-4-5', 'nim', [3, 4, 5], 0], ['Pyramid 1-3-5-7', 'nim', [1, 3, 5, 7], 0], ['Big piles 7-9-11', 'nim', [7, 9, 11], 0], ['Two piles 10-10', 'nim', [10, 10], 0], ['Five piles 1-2-3-4-5', 'nim', [1, 2, 3, 4, 5], 0],
    ['Misère 3-4-5', 'nim', [3, 4, 5], 1], ['Misère Pyramid', 'nim', [1, 3, 5, 7], 1], ['Misère Big piles', 'nim', [7, 9, 11], 1], ['Take 1-3 from 21', 'sub', 21, 3, 0], ['Take 1-3 from 21 (misère)', 'sub', 21, 3, 1],
    ['Take 1-4 from 31', 'sub', 31, 4, 0], ['Take 1-5 from 50', 'sub', 50, 5, 0], ['Take 1-2 from 15', 'sub', 15, 2, 0], ['Take 1-6 from 100', 'sub', 100, 6, 0], ['Take 1-4 from 22 (misère)', 'sub', 22, 4, 1]]
}, ARC_NIM);
/* ---------- ENGINE: the CHESS family — one data-driven engine: boards up to 10x10, alien / fairy pieces, 36 variants ----------
   Cells are single letters: UPPER case = White (seat 0, moves up), lower case = Black (seat 1, moves down), '.' = empty.
   A move from the player is [from, to] or [from, to, 'Q'] (promotion); castling is the king moving two squares (three on a 10-wide board). */
const chSym = (a, b) => { const s = new Set(); for (const [x, y] of [[a, b], [b, a]]) for (const sx of [1, -1]) for (const sy of [1, -1]) s.add(x * sx + ',' + y * sy); return [...s].map(k => k.split(',').map(Number)); };
const CH_ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]], CH_DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], CH_ALL = CH_ORTH.concat(CH_DIAG);
const CH_KN = chSym(1, 2), CH_CAMEL = chSym(1, 3), CH_ZEBRA = chSym(2, 3), CH_ALFIL = chSym(2, 2), CH_NOVA = chSym(2, 2).concat(chSym(2, 0));
const CH_PC = {
  K: { n: 'King', l: CH_ALL, roy: 1, v: 0 }, Q: { n: 'Queen', r: CH_ALL, v: 900 }, R: { n: 'Rook', r: CH_ORTH, v: 500 }, B: { n: 'Bishop', r: CH_DIAG, v: 330 }, N: { n: 'Knight', l: CH_KN, v: 320 }, P: { n: 'Pawn', v: 100 },
  A: { n: 'UFO', e: '🛸', r: CH_DIAG, l: CH_KN, v: 800, d: 'Slides like a bishop AND jumps like a knight.' },
  C: { n: 'Rocket', e: '🚀', r: CH_ORTH, l: CH_KN, v: 850, d: 'Slides like a rook AND jumps like a knight.' },
  M: { n: 'Overlord', e: '👽', r: CH_ALL, l: CH_KN, v: 1200, d: 'Slides like a queen AND jumps like a knight.' },
  T: { n: 'Tentacle', e: '🐙', r: CH_ALL, rng: 3, v: 620, d: 'Slides like a queen, but at most 3 squares.' },
  S: { n: 'Satellite', e: '🛰️', l: CH_CAMEL, v: 250, d: 'Jumps one square one way and three the other.' },
  O: { n: 'Comet', e: '☄️', l: CH_ZEBRA, v: 270, d: 'Jumps two squares one way and three the other.' },
  V: { n: 'Nova', e: '🌟', l: CH_NOVA, v: 340, d: 'Jumps exactly 2 squares in any of the 8 directions.' },
  X: { n: 'Probe', e: '🤖', l: CH_ALL, v: 380, d: 'Steps one square any way (like a king, but it can be captured).' },
  J: { n: 'Royal Knight', e: '🤴', l: CH_KN, roy: 1, v: 0, d: 'This is your KING — and it moves like a knight!' },
  F: { n: 'Vizier', e: '🧙', l: CH_DIAG, v: 180, d: 'Steps one square diagonally.' },
  L: { n: 'Elephant', e: '🐘', l: CH_ALFIL, v: 150, d: 'Jumps exactly 2 squares diagonally.' }
};
CH_PC.K.l = CH_ALL; CH_PC.X.l = CH_ALL;
const chOwn = c => (c === '.' ? -1 : c.charCodeAt(0) < 97 ? 0 : 1);
const chRoyal = c => c !== '.' && c !== '?' && CH_PC[c.toUpperCase()] && CH_PC[c.toUpperCase()].roy === 1;
function chTables(S) {   // leap / ray lookup tables for "is this square attacked" (built once per game and shared by every copy of the state)
  const lt = new Map(), rt = new Map();
  for (const L of S.letters) {
    const P = CH_PC[L];
    if (P.l) for (const [dx, dy] of P.l) { const k = dx + ',' + dy; if (!lt.has(k)) lt.set(k, [dx, dy, '']); lt.get(k)[2] += L; }
    if (P.r) for (const [dx, dy] of P.r) { const k = dx + ',' + dy; if (!rt.has(k)) rt.set(k, [dx, dy, []]); rt.get(k)[2].push([L, P.rng || 99]); }
  }
  return { lt: [...lt.values()], rt: [...rt.values()] };
}
function chTo(S, x, y, dx, dy) { const ny = y + dy; if (ny < 0 || ny >= S.H) return -1; let nx = x + dx; if (S.f.cyl) nx = ((nx % S.W) + S.W) % S.W; else if (nx < 0 || nx >= S.W) return -1; return ny * S.W + nx; }
function chAtt(S, sq, by) {   // is the square attacked by the pieces of colour `by`?
  const { W, b, T } = S, x = sq % W, y = (sq / W) | 0, atom = S.f.mode === 'atom';
  let hit = false;
  const pc = by === 0 ? 'P' : 'p', dir = by === 0 ? -1 : 1;
  for (let k = -1; k <= 1 && !hit; k += 2) { const t = chTo(S, x, y, k, -dir); if (t >= 0 && b[t] === pc) hit = true; }
  if (!hit) for (const [dx, dy, lets] of T.lt) { const t = chTo(S, x, y, dx, dy); if (t < 0) continue; const c = b[t]; if (c !== '.' && chOwn(c) === by) { const L = c.toUpperCase(); if (lets.includes(L) && !(atom && CH_PC[L].roy)) { hit = true; break; } } }
  if (!hit) for (const [dx, dy, lst] of T.rt) {
    let cx = x, cy = y;
    for (let s = 1; s <= Math.max(S.W, S.H); s++) { const t = chTo(S, cx, cy, dx, dy); if (t < 0) break; const c = b[t]; if (c !== '.') { if (chOwn(c) === by) { const L = c.toUpperCase(); for (const [q, rng] of lst) if (q === L && s <= rng) hit = true; } break; } cx = t % W; cy = (t / W) | 0; }
    if (hit) break;
  }
  if (hit && atom) {   // in atomic chess a capture next to your own king would blow it up, so that square is not really attacked
    const ky = by === 0 ? S.ks[0] : S.ks[1];
    if (ky >= 0 && Math.abs((ky % W) - x) <= 1 && Math.abs(((ky / W) | 0) - y) <= 1) return false;
  }
  return hit;
}
const chInCheck = (S, p) => S.ks[p] >= 0 && chAtt(S, S.ks[p], 1 - p);
function chGen(S, p, wantCastle) {   // pseudo-legal moves (the king may be left in check)
  const { W, H, b, f } = S, out = [], dir = p === 0 ? -1 : 1, prY = p === 0 ? 0 : H - 1, promos = (p === 0 ? f.pw : f.pb) || f.pw;
  for (let i = 0; i < b.length; i++) {
    const c = b[i]; if (c === '.' || chOwn(c) !== p) continue;
    const L = c.toUpperCase(), P = CH_PC[L], x = i % W, y = (i / W) | 0;
    if (L === 'P') {
      const add = (t, extra) => { if (((t / W) | 0) === prY) { for (const pr of promos) out.push(Object.assign({ f: i, t, pr }, extra)); } else out.push(Object.assign({ f: i, t }, extra)); };
      const f1 = chTo(S, x, y, 0, dir);
      if (f1 >= 0 && b[f1] === '.') {
        add(f1);
        if (f.dbl && (y === (p === 0 ? H - 2 : 1) || (f.mode === 'horde' && p === 0 && y === H - 1))) { const f2 = chTo(S, x, y, 0, 2 * dir); if (f2 >= 0 && b[f2] === '.') out.push({ f: i, t: f2, dbl: 1 }); }
      }
      for (let k = -1; k <= 1; k += 2) {
        const t = chTo(S, x, y, k, dir); if (t < 0) continue;
        if (b[t] !== '.' && chOwn(b[t]) !== p) add(t);
        else if (b[t] === '.' && f.ep && t === S.ep) add(t, { ep: (y * W) + (t % W) });
      }
      continue;
    }
    if (P.l) for (const [dx, dy] of P.l) { const t = chTo(S, x, y, dx, dy); if (t >= 0 && chOwn(b[t]) !== p) out.push({ f: i, t }); }
    if (P.r) for (const [dx, dy] of P.r) {
      let cx = x, cy = y;
      for (let s = 1; s <= (P.rng || 99) && s <= Math.max(W, H); s++) {
        const t = chTo(S, cx, cy, dx, dy); if (t < 0) break;
        const q = b[t]; if (q === '.') out.push({ f: i, t }); else { if (chOwn(q) !== p) out.push({ f: i, t }); break; }
        cx = t % W; cy = (t / W) | 0;
      }
    }
  }
  if (wantCastle !== false && f.cas && S.cs[p] && S.cs[p].k >= 0) {
    const cs = S.cs[p], ki = cs.k, kx = ki % W, y0 = (ki / W) | 0;
    if (b[ki] === (p ? 'k' : 'K') && !chAtt(S, ki, 1 - p)) for (let side = 0; side < 2; side++) {
      const ri = cs.r[side]; if (ri < 0 || b[ri] !== (p ? 'r' : 'R')) continue;
      const rx = ri % W, s = rx > kx ? 1 : -1, d = W >= 10 ? 3 : 2; let ok = true;
      for (let x = Math.min(kx, rx) + 1; x < Math.max(kx, rx); x++) if (b[y0 * W + x] !== '.') { ok = false; break; }
      for (let j = 1; ok && j <= d; j++) if (chAtt(S, y0 * W + kx + s * j, 1 - p)) ok = false;
      if (ok) out.push({ f: ki, t: y0 * W + kx + s * d, cas: ri });
    }
  }
  return out;
}
function chStep(S, m) {   // the position after a move (a new object; nothing is changed in S)
  const W = S.W, b = S.b.slice(), c = b[m.f], p = chOwn(c); let cap = b[m.t], ep = -1, hm = S.hm + 1, cs = S.cs;
  b[m.f] = '.';
  if (m.ep !== undefined) { cap = b[m.ep]; b[m.ep] = '.'; }
  b[m.t] = m.pr ? (p === 0 ? m.pr.toUpperCase() : m.pr.toLowerCase()) : c;
  if (m.cas !== undefined) { const kx = m.f % W, tx = m.t % W, s = tx > kx ? 1 : -1, y0 = (m.f / W) | 0; b[m.cas] = '.'; b[y0 * W + tx - s] = p ? 'r' : 'R'; }
  const L = c.toUpperCase();
  if (L === 'P') { hm = 0; if (m.dbl) ep = (m.f + m.t) / 2; }
  if (cap !== '.') hm = 0;
  if (S.f.cas) {
    cs = [S.cs[0], S.cs[1]];
    if (CH_PC[L].roy && cs[p]) cs[p] = { k: -1, r: [-1, -1] };
    for (const q of [0, 1]) if (cs[q] && cs[q].k >= 0) { const r = cs[q].r; if (r[0] === m.f || r[0] === m.t || r[1] === m.f || r[1] === m.t) cs[q] = { k: cs[q].k, r: [r[0] === m.f || r[0] === m.t ? -1 : r[0], r[1] === m.f || r[1] === m.t ? -1 : r[1]] }; }
  }
  if (S.f.mode === 'atom' && cap !== '.') {   // everything next to a capture explodes (pawns survive), and so does the capturing piece
    const x = m.t % W, y = (m.t / W) | 0; b[m.t] = '.';
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const t = chTo(S, x, y, dx, dy); if (t >= 0 && b[t] !== '.' && b[t].toUpperCase() !== 'P') b[t] = '.'; }
  }
  const ks = [S.ks[0], S.ks[1]];
  if (S.f.mode === 'atom' && cap !== '.') { for (const q of [0, 1]) if (ks[q] >= 0 && !chRoyal(b[ks[q]])) ks[q] = -1; }
  else if (CH_PC[L].roy && !m.pr) ks[p] = m.t;
  if (cap !== '.' && chRoyal(cap) && S.f.mode !== 'atom') ks[1 - p] = -1;
  return { W, H: S.H, f: S.f, T: S.T, letters: S.letters, b, cs, ep, hm, ks, turn: 1 - p, chk: S.chk };
}
function chMoveOk(S, m, p) {   // is the pseudo-legal move legal? (own king safe; in some variants other conditions)
  const mode = S.f.mode;
  if (mode === 'anti' || mode === 'fog') return true;
  const S2 = chStep(S, m);
  if (mode === 'atom') { if (S2.ks[p] < 0 && S.ks[p] >= 0) return false; if (S2.ks[1 - p] < 0 && S.ks[1 - p] >= 0) return true; }
  if (S.ks[p] >= 0 && chInCheck(S2, p)) return false;
  if (mode === 'race' && S2.ks[1 - p] >= 0 && chInCheck(S2, 1 - p)) return false;
  return true;
}
function chLegal(S, p) {
  let ms = chGen(S, p).filter(m => chMoveOk(S, m, p));
  if (S.f.mode === 'anti') { const caps = ms.filter(m => S.b[m.t] !== '.' || m.ep !== undefined); if (caps.length) ms = caps; }
  return ms;
}
const chPay = m => (m.pr ? [m.f, m.t, m.pr] : [m.f, m.t]);
/* ---------- evaluation and search for the bots ---------- */
const CH_VAL = {}; for (const L of Object.keys(CH_PC)) { CH_VAL[L] = CH_PC[L].v; CH_VAL[L.toLowerCase()] = CH_PC[L].v; }
function chEval(S, p) {   // from the point of view of p (higher is better for p)
  const { W, H, b } = S, mode = S.f.mode, anti = mode === 'anti'; let v = 0;
  const cx = (W - 1) / 2, cy = (H - 1) / 2, md = cx + cy;
  for (let i = 0; i < b.length; i++) {
    const c = b[i]; if (c === '.') continue;
    const w = c.charCodeAt(0) < 97, L = w ? c : c.toUpperCase(), x = i % W, y = (i / W) | 0;
    let s = CH_VAL[L] || 0;
    if (L === 'P') s += (w ? H - 1 - y : y) * 7 + (3 - Math.abs(x - cx)) * 2;
    else if (CH_PC[L].roy) { s = anti ? 260 : 0; if (mode === 'koth') s += (md - Math.abs(x - cx) - Math.abs(y - cy)) * 14; else if (mode === 'race') s += (w ? H - 1 - y : y) * 160; else if (anti) s += 0; }
    else s += (md - Math.abs(x - cx) - Math.abs(y - cy)) * 4;
    if (anti) s = -s * 0.6;
    v += w ? s : -s;
  }
  if (mode === 'chk3') v += ((S.chk ? S.chk[0] - S.chk[1] : 0) * 90);
  return p === 0 ? v : -v;
}
function chSearch(S, p, depth, a, b, bud, q) {
  if (++bud.n > bud.max) bud.out = true;
  if (bud.out) return chEval(S, p);
  if (S.ks[p] < 0 && S.f.mode !== 'anti' && S.f.mode !== 'horde' && S.f.mode !== 'fog') return -90000 - depth;
  if (S.f.mode === 'horde' && p === 0 && !S.b.some(c => c !== '.' && c.charCodeAt(0) < 97)) return -90000 - depth;
  const stand = chEval(S, p);
  if (depth <= 0) {
    if (q <= 0) return stand;
    if (stand >= b) return stand; if (stand > a) a = stand;
  }
  let ms = chGen(S, p, depth > 0).filter(m => chMoveOk(S, m, p));
  if (S.f.mode === 'anti') { const caps = ms.filter(m => S.b[m.t] !== '.' || m.ep !== undefined); if (caps.length) ms = caps; }
  if (depth <= 0) ms = ms.filter(m => S.b[m.t] !== '.');
  if (!ms.length) { if (depth <= 0) return stand; if (S.f.mode === 'anti') return 90000 + depth; if (S.f.mode === 'shat') return -90000 - depth; return chInCheck(S, p) && S.f.mode !== 'fog' ? -90000 - depth : 0; }
  ms.sort((m1, m2) => (CH_VAL[S.b[m2.t]] || 0) * 10 - (CH_VAL[S.b[m2.f]] || 0) - ((CH_VAL[S.b[m1.t]] || 0) * 10 - (CH_VAL[S.b[m1.f]] || 0)));
  let best = depth <= 0 ? stand : -Infinity;
  for (const m of ms) {
    const S2 = chStep(S, m); if (S.f.mode === 'chk3' && S2.ks[1 - p] >= 0 && chInCheck(S2, 1 - p)) { S2.chk = S.chk.slice(); S2.chk[p] += 1; if (S2.chk[p] >= 3) return 90000 + depth; }
    const v = -chSearch(S2, 1 - p, depth - 1, -b, -a, bud, depth <= 0 ? q - 1 : q);
    if (v > best) best = v; if (v > a) a = v; if (a >= b) break;
  }
  return best;
}
function chView(S, seat) {   // fog of war: only squares you can see (your pieces and every square they can move to)
  const vis = new Set();
  for (let i = 0; i < S.b.length; i++) if (chOwn(S.b[i]) === seat) vis.add(i);
  for (const m of chGen(S, seat, false)) vis.add(m.t);
  for (let i = 0; i < S.b.length; i++) if (chOwn(S.b[i]) === seat) { const x = i % S.W, y = (i / S.W) | 0, d = seat === 0 ? -1 : 1; const t = chTo(S, x, y, 0, d); if (S.b[i].toUpperCase() === 'P' && t >= 0) vis.add(t); }
  return vis;
}
function chPick(S, seat, rnd, lv) {
  const ms = S.lg.p === seat ? S.lg.ms : chLegal(S, seat);
  if (!ms.length) return null;
  let view = S;
  if (S.f.mode === 'fog') { const vis = chView(S, seat), b2 = S.b.map((c, i) => (!vis.has(i) && chOwn(c) !== seat ? '.' : c)); view = Object.assign({}, S, { b: b2 }); }
  const depthMax = lv >= 3 ? 4 : lv === 2 ? 2 : 1, noise = lv >= 3 ? 6 : lv === 2 ? 22 : 140, max = lv >= 3 ? 2200 : 900, q = lv >= 2 ? 2 : 0;
  let best = null;
  const order = ms.slice().sort((m1, m2) => (CH_VAL[S.b[m2.t]] || 0) - (CH_VAL[S.b[m1.t]] || 0));
  for (let d = 1; d <= depthMax; d++) {
    const bd = { n: 0, max: d === 1 ? 1e9 : max, out: false }; let cb = null, cv = -Infinity, a = -Infinity;
    for (const m of order) {
      if (bd.out && d > 1) break;
      const S2 = chStep(view, m);
      let v = -chSearch(S2, 1 - seat, d - 1, -Infinity, -a, bd, q);
      if (S.f.mode === 'chk3' && S2.ks[1 - seat] >= 0 && chInCheck(S2, 1 - seat)) v += 60;
      v += (rnd() - 0.5) * noise;
      if (v > cv) { cv = v; cb = m; if (v > a) a = v; }
    }
    if (cb && (d === 1 || !bd.out)) { best = cb; order.splice(order.indexOf(cb), 1); order.unshift(cb); }
    if (bd.out || Math.abs(cv) > 80000) break;
  }
  return best || ms[Math.floor(rnd() * ms.length)];
}
/* ---------- setting up a game ---------- */
function ch960(rnd) {
  const row = new Array(8).fill(''), pickFree = () => { const fr = []; row.forEach((v, i) => { if (!v) fr.push(i); }); return fr[Math.floor(rnd() * fr.length)]; };
  row[[0, 2, 4, 6][Math.floor(rnd() * 4)]] = 'b'; row[[1, 3, 5, 7][Math.floor(rnd() * 4)]] = 'b';
  row[pickFree()] = 'q'; row[pickFree()] = 'n'; row[pickFree()] = 'n';
  const fr = []; row.forEach((v, i) => { if (!v) fr.push(i); }); row[fr[0]] = 'r'; row[fr[1]] = 'k'; row[fr[2]] = 'r';
  return row.join('');
}
function chParseFen(fen, W, H) {
  const b = []; for (const rowS of fen.split('/')) { const row = []; const m = rowS.match(/\d+|./g) || []; for (const t of m) { if (/\d/.test(t)) for (let i = 0; i < Number(t); i++) row.push('.'); else row.push(t); } while (row.length < W) row.push('.'); b.push(...row.slice(0, W)); }
  while (b.length < W * H) b.push('.');
  return b;
}
function chNew(W, H, fen, f, rnd) {   // a new game state (also used by the tests with their own positions)
  f = Object.assign({ cas: 0, dbl: 1, ep: 1, cyl: 0, mode: 'std', pw: 'QRBN', pb: null }, f || {});
  if (fen === '960') { const r = ch960(rnd || Math.random); fen = r + '/pppppppp/8/8/8/8/PPPPPPPP/' + r.toUpperCase(); }
  const b = chParseFen(fen, W, H), letters = new Set();
  for (const c of b) if (c !== '.') letters.add(c.toUpperCase());
  for (const c of (f.pw || '') + (f.pb || '')) letters.add(c.toUpperCase());
  const S = { W, H, f, b, letters: [...letters], turn: 0, ep: -1, hm: 0, ks: [-1, -1], cs: [null, null], chk: [0, 0], last: null, nm: 0, res: null, hl: null, log: [], cpl: [[], []], hist: Object.create(null), lg: { p: -1, ms: [] } };
  S.T = chTables(S);
  for (let i = 0; i < b.length; i++) if (chRoyal(b[i])) { const p = chOwn(b[i]); if (S.ks[p] < 0) S.ks[p] = i; }
  if (f.cas) for (const p of [0, 1]) { const y0 = p ? 0 : H - 1, ki = S.ks[p]; if (ki < 0 || ((ki / W) | 0) !== y0) continue; const r = [-1, -1], rc = p ? 'r' : 'R'; for (let x = 0; x < W; x++) { const i = y0 * W + x; if (b[i] === rc) { if (x < ki % W && r[0] < 0) r[0] = i; if (x > ki % W) r[1] = i; } } S.cs[p] = { k: ki, r }; }
  S.leg = S.letters.filter(L => !'KQRBNP'.includes(L)).map(L => [L, CH_PC[L].n, CH_PC[L].e || '', CH_PC[L].d || '']);
  return S;
}
function chKey(S) { return S.b.join('') + S.turn + S.ep + (S.cs[0] ? S.cs[0].r.join('.') + S.cs[0].k : '') + (S.cs[1] ? S.cs[1].r.join('.') + S.cs[1].k : ''); }
function chSettle(S, mover) {   // after a move: who moves now, what can they play, is the game over?
  const p = 1 - mover, mode = S.f.mode;
  S.turn = p; S.lg = { p, ms: chLegal(S, p) };
  const name = q => (q === 0 ? 'White' : 'Black');
  const myRoy = S.ks[mover] >= 0 ? S.ks[mover] : -1, opRoy = S.ks[p];
  const win = (w, why) => { S.res = { w, why }; };
  const draw = why => { S.res = { w: -1, why }; };
  const check = opRoy >= 0 && mode !== 'fog' && mode !== 'anti' && chInCheck(S, p);
  S.chkAt = check ? opRoy : -1;
  if (check && mode === 'chk3') { S.chk[mover] += 1; if (S.chk[mover] >= 3) return win(mover, 'delivered the third check'); }
  if (mode === 'atom') { if (opRoy < 0) return win(mover, 'blew up the enemy king'); if (myRoy < 0) return win(p, 'the king exploded'); }
  if (mode === 'fog' && opRoy < 0) return win(mover, 'captured the king');
  if (mode === 'koth' && myRoy >= 0) { const W = S.W, H = S.H, x = myRoy % W, y = (myRoy / W) | 0; if (Math.abs(x - (W - 1) / 2) <= 0.5 && Math.abs(y - (H - 1) / 2) <= 0.5) return win(mover, 'the king reached the hill'); }
  if (mode === 'race') {
    const goal = i => i >= 0 && ((i / S.W) | 0) === 0, w0 = goal(S.ks[0]), w1 = goal(S.ks[1]);
    if (mover === 1 && (w0 || w1)) return w0 && w1 ? draw('both kings reached the end') : win(w0 ? 0 : 1, 'the king reached the finish');
    if (mover === 0 && w1) return win(1, 'the king reached the finish');
  }
  if (mode === 'horde' && !S.b.some(c => c !== '.' && c.charCodeAt(0) < 97)) return win(1, 'the horde was wiped out');
  if (mode === 'shat') {
    const bare = q => S.b.every(c => c === '.' || chOwn(c) !== q || chRoyal(c));
    if (bare(p) && !bare(mover)) return win(mover, 'the other king is bare');
  }
  if (mode === 'anti') { if (!S.b.some(c => c !== '.' && chOwn(c) === p) || !S.lg.ms.length) return win(p, 'lost every piece (that wins!)'); }
  else if (!S.lg.ms.length) {
    if (mode === 'race' || mode === 'fog' || mode === 'shat') return mode === 'shat' ? win(mover, 'the other side cannot move') : draw('no legal move');
    if (check) return win(mover, 'checkmate'); return draw('stalemate');
  }
  if (check) S.log.push('Check!');
  const key = chKey(S); S.hist[key] = (S.hist[key] || 0) + 1;
  if (S.hist[key] >= 3) return draw('the same position three times');
  if (S.hm >= 100) return draw('50 moves without a capture or pawn move');
  if (S.nm >= 400) return draw('move limit — a draw');
  if (mode === 'std' || mode === 'koth' || mode === 'chk3') {
    const rest = S.b.filter(c => c !== '.' && !chRoyal(c));
    if (!rest.length || (rest.length === 1 && 'BN'.includes(rest[0].toUpperCase()))) return draw('not enough pieces to win');
  }
  void name;
}
const ARC_CHESS = {
  init(o, n, rnd) {
    const [, W, H, fen, flags] = o.R, S = chNew(W, H, fen, flags, rnd);
    S.note = o.R[5] || ''; chSettle(S, 1); S.log = []; S.turn = 0; S.lg = { p: 0, ms: chLegal(S, 0) };
    S.hist = Object.create(null); S.hist[chKey(S)] = 1;
    return S;
  },
  mv(S, seat, m) {
    if (!Array.isArray(m) || m.length < 2 || !Number.isInteger(m[0]) || !Number.isInteger(m[1])) return 'Pick a piece and a square.';
    const ms = S.lg.p === seat ? S.lg.ms : chLegal(S, seat);
    const all = ms.filter(x => x.f === m[0] && x.t === m[1]);
    if (!all.length) return 'That move is not allowed.' + (S.f.mode === 'anti' && ms.some(x => S.b[x.t] !== '.') ? ' You must capture!' : '');
    let mv = all.length === 1 ? all[0] : all.find(x => x.pr && String(m[2] || '').toUpperCase() === x.pr);
    if (!mv) return 'Choose a piece to promote to.';
    const cap = mv.ep !== undefined ? S.b[mv.ep] : S.b[mv.t];
    const S2 = chStep(S, mv);
    S.b = S2.b; S.cs = S2.cs; S.ep = S2.ep; S.hm = S2.hm; S.ks = S2.ks; S.last = [mv.f, mv.t]; S.nm += 1; S.log = []; S.hl = null;
    if (cap !== '.') { S.cpl[seat].push(cap.toUpperCase()); if (S.f.mode === 'atom') S.log.push('💥 Boom!'); }
    if (mv.pr) S.log.push('Promoted to ' + CH_PC[mv.pr].n);
    if (mv.cas !== undefined) S.log.push('Castled');
    chSettle(S, seat);
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat;
    let bs = S.b.join('');
    if (S.f.mode === 'fog' && seat >= 0 && !S.res) { const vis = chView(S, seat); bs = S.b.map((c, i) => (vis.has(i) ? c : '?')).join(''); }
    return { k: 'grid', bd: 'chess', w: S.W, h: S.H, bs, last: S.last || [], hl: [], mv: mine ? S.lg.ms.map(chPay) : [], flip: seat === 1 ? 1 : 0, chk: S.chkAt >= 0 ? S.chkAt : -1, cp: S.cpl, lg: S.leg, info: S.note || '', cyl: S.f.cyl ? 1 : 0, ck: S.f.mode === 'chk3' ? S.chk : null, pm: S.f.mode === 'fog' ? 1 : 0 };
  },
  bot(S, seat, o, rnd, lv) { return chPay(chPick(S, seat, rnd, lv)); }
};
const CH_STD = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const chRow = (label, W, H, fen, flags, note) => [label, W, H, fen, flags || {}, note || ''];
const chAl = (pcs, extra) => Object.assign({ pw: 'QRBN', pb: 'ATVO' }, extra || {});
arcType({
  id: 'chess', n: 'Chess Universe', e: '♟️', g: 'Board', m: 't', pl: [2, 2], T: 4, d: 'Chess and 35 wild chess types: Alien Chess, UFO and Comet chess, Atomic, Dark chess, Racing Kings, mini boards and more.',
  rs: [
    chRow('Classic Chess', 8, 8, CH_STD, { cas: 1 }, 'Checkmate the king.'),
    chRow('Chess960 (random back rank)', 8, 8, '960', {}, 'The back rank is shuffled every game. (No castling.)'),
    chRow('Minichess 5×5', 5, 5, 'rnbqk/ppppp/5/PPPPP/RNBQK', { dbl: 0, ep: 0 }, 'A small board, a fast game.'),
    chRow('Los Alamos 6×6 (no bishops)', 6, 6, 'rnqknr/pppppp/6/6/PPPPPP/RNQKNR', { dbl: 0, ep: 0, pw: 'QRN' }, 'The first chess ever played by a computer.'),
    chRow('Capablanca 10×8', 10, 8, 'rnabqkbcnr/pppppppppp/10/10/10/10/PPPPPPPPPP/RNABQKBCNR', { cas: 1, pw: 'QRBNAC' }, 'A big board with a UFO (🛸 bishop+knight) and a Rocket (🚀 rook+knight).'),
    chRow('Horde', 8, 8, 'rnbqkbnr/pppppppp/8/1PP2PP1/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPPPPP', { mode: 'horde' }, 'White has 36 pawns and no king. Black must capture them all; White must checkmate.'),
    chRow('King of the Hill', 8, 8, CH_STD, { cas: 1, mode: 'koth' }, 'Checkmate — or walk your king to the middle of the board!'),
    chRow('Three-Check', 8, 8, CH_STD, { cas: 1, mode: 'chk3' }, 'Give check three times to win.'),
    chRow('Atomic Chess', 8, 8, CH_STD, { cas: 1, mode: 'atom' }, 'Every capture explodes the squares around it! Blow up the enemy king.'),
    chRow('Antichess (lose everything to win)', 8, 8, CH_STD, { mode: 'anti', pw: 'QRBNK' }, 'You MUST capture when you can. Lose all your pieces to win!'),
    chRow('Racing Kings', 8, 8, '8/8/8/8/8/8/krbnNBRK/qrbnNBRQ', { mode: 'race', dbl: 0 }, 'Race your king to the top row. Giving check is not allowed.'),
    chRow('Knightmate', 8, 8, 'rxbqjbxr/pppppppp/8/8/8/8/PPPPPPPP/RXBQJBXR', { pw: 'QRBX' }, 'Your KING moves like a knight (🤴) and the probes (🤖) move like kings!'),
    chRow('Cylinder Chess', 8, 8, CH_STD, {}, 'The board wraps around: the left edge touches the right edge.'),
    chRow('Dark Chess (fog of war)', 8, 8, CH_STD, { mode: 'fog' }, 'You only see squares your pieces can reach. There is no check — capture the king!'),
    chRow('Shatranj (ancient chess)', 8, 8, 'rnlfklnr/pppppppp/8/8/8/8/PPPPPPPP/RNLFKLNR', { dbl: 0, ep: 0, mode: 'shat', pw: 'F' }, 'The original chess: Viziers 🧙 and Elephants 🐘. Take every piece to leave a bare king and win.'),
    chRow('Pawn Rush (kings and pawns)', 8, 8, '4k3/pppppppp/8/8/8/8/PPPPPPPP/4K3', {}, 'Only kings and pawns. Promote first!'),
    chRow('Barebones: Rooks and Kings', 8, 8, 'r3k2r/8/8/8/8/8/8/R3K2R', { cas: 1 }, 'The bare bones: two rooks and a king each.'),
    chRow('Barebones: Queen Duel', 8, 8, '3qk3/pppp4/8/8/8/8/4PPPP/3QK3', {}, 'A queen, a king and four pawns each.'),
    chRow('Barebones: Knights Duel', 8, 8, '2n1kn2/pppppppp/8/8/8/8/PPPPPPPP/2N1KN2', {}, 'Knights, pawns and kings.'),
    chRow('Barebones: Bishops Duel', 8, 8, '2b1kb2/pppppppp/8/8/8/8/PPPPPPPP/2B1KB2', {}, 'Bishops, pawns and kings.'),
    chRow('Barebones: Rook Endgame', 8, 8, '4k3/rppp4/8/8/8/8/4PPPR/4K3', {}, 'One rook, three pawns and a king each.'),
    chRow('Alien Chess (Aliens vs Earth)', 8, 8, 'otvakvto/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR', chAl(), 'Earth plays normal chess. The aliens have a 🛸 UFO, 🐙 Tentacles, 🌟 Novas and ☄️ Comets!'),
    chRow('Alien Invasion (Aliens vs Aliens)', 8, 8, 'otvakvto/pppppppp/8/8/8/8/PPPPPPPP/OTVAKVTO', { pw: 'ATVO' }, 'Both sides are aliens with the strangest pieces.'),
    chRow('UFO Chess', 8, 8, 'rnbakbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBAKBNR', { pw: 'ARBN' }, 'The queens are UFOs 🛸 (bishop + knight).'),
    chRow('Rocket Chess', 8, 8, 'cnbqkbnc/pppppppp/8/8/8/8/PPPPPPPP/CNBQKBNC', { pw: 'QCBN' }, 'The rooks are Rockets 🚀 (rook + knight).'),
    chRow('Comet Chess', 8, 8, 'robqkbor/pppppppp/8/8/8/8/PPPPPPPP/ROBQKBOR', { pw: 'QROB' }, 'The knights are Comets ☄️ with huge jumps.'),
    chRow('Nova Chess', 8, 8, 'rnvqkvnr/pppppppp/8/8/8/8/PPPPPPPP/RNVQKVNR', { pw: 'QRVN' }, 'The bishops are Novas 🌟 that jump exactly two squares.'),
    chRow('Tentacle Chess', 8, 8, 'rnbtkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBTKBNR', { pw: 'TRBN' }, 'The queens are Tentacles 🐙 with a short reach.'),
    chRow('Satellite Chess', 8, 8, 'rnsqksnr/pppppppp/8/8/8/8/PPPPPPPP/RNSQKSNR', { pw: 'QRSN' }, 'The bishops are Satellites 🛰️ (long jumps).'),
    chRow('Overlord Chess (Amazon)', 8, 8, 'rnbmkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBMKBNR', { pw: 'MRBN' }, 'The queens are Overlords 👽 (queen + knight)! Very strong.'),
    chRow('Probe Chess', 8, 8, 'rxbqkbxr/pppppppp/8/8/8/8/PPPPPPPP/RXBQKBXR', { pw: 'QRBX' }, 'The knights are Probes 🤖 that step like kings.'),
    chRow('Galaxy Chess 10×8', 10, 8, 'rovaqktvor/pppppppppp/10/10/10/10/PPPPPPPPPP/ROVAQKTVOR', { pw: 'QRAVOT' }, 'A big board and a whole galaxy of alien pieces.'),
    chRow('Mini Aliens 6×6', 6, 6, 'otakvo/pppppp/6/6/PPPPPP/OTAKVO', { dbl: 0, ep: 0, pw: 'ATVO' }, 'A small alien battlefield.'),
    chRow('Horde vs Aliens', 8, 8, 'otvakvto/pppppppp/8/1PP2PP1/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPPPPP', { mode: 'horde', pb: 'ATVO' }, 'A horde of pawns attacks the alien army.'),
    chRow('Alien Atomic', 8, 8, 'otvakvto/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR', { mode: 'atom', pw: 'QRBN', pb: 'ATVO' }, 'Aliens vs Earth — and every capture explodes!'),
    chRow('Alien Dark Chess', 8, 8, 'otvakvto/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR', { mode: 'fog', pw: 'QRBN', pb: 'ATVO' }, 'Aliens vs Earth in the fog. Capture the king!')
  ]
}, ARC_CHESS);
/* ---------- ENGINE: Draughts / Checkers family (6x6, 8x8, 10x10; men and flying kings; forced jumps; giveaway) ---------- */
const DR_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const drOwn = c => (c === 'r' || c === 'R' ? 0 : c === 'b' || c === 'B' ? 1 : -1);
function drCaps(S, i) {   // every jump the piece on i can make now
  const n = S.n, b = S.b, c = b[i], p = drOwn(c), king = c === 'R' || c === 'B', x = i % n, y = (i / n) | 0, fwd = p === 0 ? -1 : 1, out = [];
  for (const [dx, dy] of DR_DIRS) {
    if (!king && !S.back && dy !== fwd) continue;
    if (king && S.fly) {
      let cx = x + dx, cy = y + dy;
      while (cx >= 0 && cy >= 0 && cx < n && cy < n && b[cy * n + cx] === '.') { cx += dx; cy += dy; }
      if (cx < 0 || cy < 0 || cx >= n || cy >= n) continue;
      const mid = cy * n + cx; if (drOwn(b[mid]) !== 1 - p) continue;
      let lx = cx + dx, ly = cy + dy;
      while (lx >= 0 && ly >= 0 && lx < n && ly < n && b[ly * n + lx] === '.') { out.push({ f: i, t: ly * n + lx, x: mid }); lx += dx; ly += dy; }
    } else {
      const lx = x + 2 * dx, ly = y + 2 * dy; if (lx < 0 || ly < 0 || lx >= n || ly >= n) continue;
      const mid = (y + dy) * n + x + dx; if (drOwn(b[mid]) === 1 - p && b[ly * n + lx] === '.') out.push({ f: i, t: ly * n + lx, x: mid });
    }
  }
  return out;
}
function drSteps(S, i) {
  const n = S.n, b = S.b, c = b[i], p = drOwn(c), king = c === 'R' || c === 'B', x = i % n, y = (i / n) | 0, fwd = p === 0 ? -1 : 1, out = [];
  for (const [dx, dy] of DR_DIRS) {
    if (!king && dy !== fwd) continue;
    let cx = x + dx, cy = y + dy;
    while (cx >= 0 && cy >= 0 && cx < n && cy < n && b[cy * n + cx] === '.') { out.push({ f: i, t: cy * n + cx }); if (!(king && S.fly)) break; cx += dx; cy += dy; }
  }
  return out;
}
function drMoves(S, p) {
  if (S.must >= 0) return drCaps(S, S.must);
  const caps = [], steps = [];
  for (let i = 0; i < S.b.length; i++) if (drOwn(S.b[i]) === p) caps.push(...drCaps(S, i));
  if (caps.length && S.forced) return caps;
  for (let i = 0; i < S.b.length; i++) if (drOwn(S.b[i]) === p) steps.push(...drSteps(S, i));
  return caps.concat(steps);
}
function drApply(S, p, m) {
  const n = S.n, b = S.b.slice(), c = b[m.f]; b[m.f] = '.'; let nc = c, promoted = false;
  if (m.x !== undefined) b[m.x] = '.';
  const ty = (m.t / n) | 0;
  if (c === 'r' && ty === 0) { nc = 'R'; promoted = true; } else if (c === 'b' && ty === n - 1) { nc = 'B'; promoted = true; }
  b[m.t] = nc;
  const S2 = { n, back: S.back, fly: S.fly, forced: S.forced, mis: S.mis, b, must: -1, turn: 1 - p, hm: m.x !== undefined || c === 'r' || c === 'b' ? 0 : (S.hm || 0) + 1, nm: (S.nm || 0) + 1 };
  if (m.x !== undefined && !promoted && drCaps(S2, m.t).length) { S2.must = m.t; S2.turn = p; }
  return S2;
}
function drEval(S, p) {
  let v = 0; const n = S.n;
  for (let i = 0; i < S.b.length; i++) { const c = S.b[i]; if (c === '.') continue; const o = drOwn(c), y = (i / n) | 0, king = c === 'R' || c === 'B'; let s = king ? 175 : 100 + (o === 0 ? n - 1 - y : y) * 5; if (!king && ((o === 0 && y === n - 1) || (o === 1 && y === 0))) s += 8; if (i % n === 0 || i % n === n - 1) s += 3; v += o === p ? s : -s; }
  return S.mis ? -v : v;
}
const ARC_DR = {
  init(o) {
    const [, n, back, fly, forced, mis, rows] = o.R, b = new Array(n * n).fill('.');
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if ((x + y) % 2 === 1) { if (y < rows) b[y * n + x] = 'b'; else if (y >= n - rows) b[y * n + x] = 'r'; }
    return { n, back, fly, forced, mis, b, must: -1, turn: 0, hm: 0, nm: 0, last: [], res: null, log: [] };
  },
  mv(S, seat, m) {
    if (!Array.isArray(m) || m.length < 2) return 'Pick a piece, then a square.';
    const ms = drMoves(S, seat), mv = ms.find(x => x.f === m[0] && x.t === m[1]);
    if (!mv) return S.must >= 0 ? 'You must keep jumping with the same piece.' : ms.some(x => x.x !== undefined) && S.forced ? 'You must jump when you can!' : 'That move is not allowed.';
    const S2 = drApply(S, seat, mv);
    S.b = S2.b; S.must = S2.must; S.hm = S2.hm; S.nm = S2.nm; S.last = [mv.f, mv.t]; S.turn = S2.turn; S.log = [];
    if (mv.x !== undefined) S.log.push('Jump!');
    if (S.must >= 0) S.log.push('Jump again!');
    const next = S.turn, nms = drMoves(S, next);
    if (!nms.length) S.res = { w: S.mis ? next : 1 - next, why: S.mis ? 'has no pieces or no moves left — that wins in giveaway' : 'the other side cannot move' };
    else if (S.hm >= 80) S.res = { w: -1, why: '40 moves without a jump — a draw' };
    else if (S.nm >= 300) S.res = { w: -1, why: 'move limit — a draw' };
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat;
    return { k: 'grid', bd: 'chk', w: S.n, h: S.n, bs: S.b.join(''), last: S.last, mv: mine ? drMoves(S, seat).map(x => [x.f, x.t]) : [], must: S.must, flip: seat === 1 ? 1 : 0, info: (S.mis ? 'Giveaway: lose all your pieces to WIN. ' : '') + (S.forced ? 'Jumps are a must. ' : 'Jumps are optional. ') + (S.fly ? 'Kings fly. ' : '') + (S.back ? 'Men may jump backwards.' : '') };
  },
  bot(S, seat, o, rnd, lv) {
    const G = { moves: (st, p) => { const ms = drMoves(st, p); if (!ms.length) st.dead = true; return ms; }, apply: drApply, next: st => st.turn, done: () => false, score: (st, p) => (st.dead ? (st.mis ? 20000 : -20000) : drEval(st, p)) };
    const ms = drMoves(S, seat); if (!ms.length) return null;
    if (lv <= 1) { const caps = ms.filter(x => x.x !== undefined); const pool = caps.length && rnd() < 0.6 ? caps : ms; const q = pool[Math.floor(rnd() * pool.length)]; return [q.f, q.t]; }
    const depth = lv >= 3 ? (S.n >= 10 ? 5 : 6) : 3;
    const q = arcBestMove(G, S, seat, depth, rnd, lv >= 3 ? 2 : 14);
    return q ? [q.f, q.t] : null;
  }
};
arcType({
  id: 'dr', n: 'Checkers & Draughts', e: '🏁', g: 'Board', m: 't', pl: [2, 2], T: 4, d: 'Jump your way across the board: classic checkers, flying kings, giant boards and giveaway.',
  rs: [['American Checkers 8×8', 8, 0, 0, 1, 0, 3], ['Brazilian Draughts 8×8', 8, 1, 1, 1, 0, 3], ['Mini Checkers 6×6', 6, 0, 0, 1, 0, 2], ['Mini Flying Kings 6×6', 6, 1, 1, 1, 0, 2], ['International-style 10×10', 10, 1, 1, 1, 0, 4], ['Big Checkers 10×10', 10, 0, 0, 1, 0, 4],
    ['Giveaway 8×8 (lose all to win)', 8, 0, 0, 1, 1, 3], ['Giveaway 6×6', 6, 0, 0, 1, 1, 2], ['Giveaway Flying 8×8', 8, 1, 1, 1, 1, 3], ['Backward Jumps 8×8', 8, 1, 0, 1, 0, 3], ['Flying Kings 8×8', 8, 0, 1, 1, 0, 3],
    ['Optional Jumps 8×8', 8, 0, 0, 0, 0, 3], ['Sparse Board 8×8', 8, 0, 0, 1, 0, 2], ['Sparse Flying 10×10', 10, 1, 1, 1, 0, 3], ['Giveaway 10×10', 10, 1, 1, 1, 1, 4]]
}, ARC_DR);

/* ---------- ENGINE: Reversi family (flip the other colour; anti-reversi wants the FEWEST discs) ---------- */
const RV_D = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
function rvFlips(S, i, p) {
  const n = S.n, b = S.b, x = i % n, y = (i / n) | 0, out = [];
  for (const [dx, dy] of RV_D) {
    const line = []; let cx = x + dx, cy = y + dy;
    while (cx >= 0 && cy >= 0 && cx < n && cy < n && b[cy * n + cx] === 1 - p) { line.push(cy * n + cx); cx += dx; cy += dy; }
    if (line.length && cx >= 0 && cy >= 0 && cx < n && cy < n && b[cy * n + cx] === p) out.push(...line);
  }
  return out;
}
function rvMoves(S, p) { const r = []; for (let i = 0; i < S.b.length; i++) if (S.b[i] === -1 && rvFlips(S, i, p).length) r.push(i); return r; }
const rvCount = S => { const c = [0, 0]; for (const v of S.b) if (v >= 0) c[v]++; return c; };
function rvW(n, i) {   // how good a square is: corners are gold, the squares next to them are traps
  const x = i % n, y = (i / n) | 0, ex = x === 0 || x === n - 1, ey = y === 0 || y === n - 1;
  if (ex && ey) return 100;
  const nx = x === 1 || x === n - 2, ny = y === 1 || y === n - 2;
  if (nx && ny && (x === 1 || x === n - 2) && (y === 1 || y === n - 2)) return -45;
  if ((ex && ny) || (ey && nx)) return -14;
  if (ex || ey) return 9;
  return 0;
}
const ARC_RV = {
  init(o, np, rnd) {
    const [, n, anti, start] = o.R, h = n / 2; let S = null;
    for (let tries = 0; tries < 30; tries++) {
      const b = new Array(n * n).fill(-1);
      if (start === 'dense') { for (let y = h - 2; y < h + 2; y++) for (let x = h - 2; x < h + 2; x++) b[y * n + x] = (x + y) % 2; }
      else if (start === 'rand') { const q = [0, 0, 1, 1]; arcShuffle(q, rnd); [[h - 1, h - 1], [h, h - 1], [h - 1, h], [h, h]].forEach(([x, y], k) => { b[y * n + x] = q[k]; }); }
      else { b[(h - 1) * n + h - 1] = 1; b[h * n + h] = 1; b[(h - 1) * n + h] = 0; b[h * n + h - 1] = 0; }
      S = { n, anti, b, turn: 0, last: -1, res: null, log: [], hl: [] };
      if (rvMoves(S, 0).length && rvMoves(S, 1).length) break;
    }
    return S;
  },
  mv(S, seat, m) {
    if (!Number.isInteger(m) || m < 0 || m >= S.b.length) return 'Pick a square.';
    const fl = S.b[m] === -1 ? rvFlips(S, m, seat) : [];
    if (!fl.length) return 'You must flip at least one disc.';
    S.b[m] = seat; for (const i of fl) S.b[i] = seat; S.last = m; S.hl = fl; S.log = [];
    const opp = 1 - seat;
    if (rvMoves(S, opp).length) S.turn = opp;
    else if (rvMoves(S, seat).length) { S.turn = seat; S.log.push((opp === 0 ? 'Black' : 'White') + ' has no move and passes'); }
    else {
      const c = rvCount(S); S.cnt = c;
      const w = c[0] === c[1] ? -1 : (c[0] > c[1]) !== Boolean(S.anti) ? 0 : 1;
      S.res = { w, why: `${c[0]} to ${c[1]}` };
    }
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat;
    return { k: 'grid', bd: 'rev', w: S.n, h: S.n, b: S.b, last: S.last >= 0 ? [S.last] : [], hl: S.hl || [], tg: mine ? rvMoves(S, seat) : [], cnt: rvCount(S), info: S.anti ? 'Anti-Reversi: the player with the FEWEST discs wins.' : 'Trap the other colour between your discs. The player with the most discs wins.' };
  },
  bot(S, seat, o, rnd, lv) {
    const ms = rvMoves(S, seat); if (!ms.length) return null;
    const n = S.n, sgn = S.anti ? -1 : 1;
    if (lv <= 1) return ms[Math.floor(rnd() * ms.length)];
    const G = {
      moves: (st, p) => rvMoves(st, p),
      apply: (st, p, m) => { const b = st.b.slice(); b[m] = p; for (const i of rvFlips(st, m, p)) b[i] = p; return { n, anti: st.anti, b }; },
      next: (st, p) => (rvMoves(st, 1 - p).length ? 1 - p : p), done: () => false,
      score: (st, p) => { let v = 0; const c = [0, 0]; for (let i = 0; i < st.b.length; i++) { const q = st.b[i]; if (q < 0) continue; c[q]++; v += (q === p ? 1 : -1) * rvW(n, i); } const mob = rvMoves(st, p).length - rvMoves(st, 1 - p).length, empty = st.b.length - c[0] - c[1]; return sgn * (v + (empty < 12 ? (c[p] - c[1 - p]) * 6 : 0) + mob * 4); }
    };
    if (lv === 2) { let best = [], bv = -1e9; for (const m of ms) { const v = sgn * (rvW(n, m) + rvFlips(S, m, seat).length * (S.anti ? -1 : 0.5)) + rnd() * 3; if (v > bv) { bv = v; best = [m]; } } return best[0]; }
    return arcBestMove(G, S, seat, n >= 10 ? 2 : n >= 8 ? 4 : 5, rnd, 2);
  }
};
arcType({
  id: 'rv', n: 'Reversi Duel', e: '⚫', g: 'Board', m: 't', pl: [2, 2], T: 4, d: 'Flip the other side\'s discs. Grab corners! From a tiny 4×4 to a huge 12×12, plus Anti-Reversi.',
  rs: [['Classic Reversi 8×8', 8, 0, 'std'], ['Mini Reversi 6×6', 6, 0, 'std'], ['Big Reversi 10×10', 10, 0, 'std'], ['Huge Reversi 12×12', 12, 0, 'std'], ['Tiny Reversi 4×4', 4, 0, 'std'], ['Anti-Reversi 8×8 (fewest wins)', 8, 1, 'std'], ['Anti-Reversi 6×6', 6, 1, 'std'], ['Anti-Reversi 10×10', 10, 1, 'std'],
    ['Dense Start 8×8', 8, 0, 'dense'], ['Dense Start 10×10', 10, 0, 'dense'], ['Random Start 8×8', 8, 0, 'rand'], ['Random Start 6×6', 6, 0, 'rand'], ['Anti Dense 8×8', 8, 1, 'dense']]
}, ARC_RV);

/* ---------- ENGINE: Mancala (Kalah family) ---------- */
function mcSow(S, p, pit) {   // plays the pit (0..pits-1 of player p). Mutates S. Returns true if the same player moves again
  const P = S.pits, tot = 2 * P + 2, store = [P, 2 * P + 1], oppStore = store[1 - p]; let i = p === 0 ? pit : P + 1 + pit, n = S.c[i]; S.c[i] = 0;
  while (n > 0) { i = (i + 1) % tot; if (i === oppStore) continue; S.c[i]++; n--; }
  S.lastI = i;
  if (i === store[p]) return true;
  const own = p === 0 ? i < P : (i > P && i < 2 * P + 1);
  if (S.cap && own && S.c[i] === 1) {   // the last stone landed in an empty pit of yours: take the stones opposite
    const opp = 2 * P - i;
    if (S.c[opp] > 0) { S.c[store[p]] += S.c[opp] + 1; S.c[opp] = 0; S.c[i] = 0; S.log.push('Capture!'); }
  }
  return false;
}
function mcSide(S, p) { const P = S.pits; let s = 0; for (let j = 0; j < P; j++) s += S.c[p === 0 ? j : P + 1 + j]; return s; }
function mcEnd(S) {
  const P = S.pits; if (mcSide(S, 0) > 0 && mcSide(S, 1) > 0) return false;
  for (let j = 0; j < P; j++) { S.c[P] += S.c[j]; S.c[j] = 0; S.c[2 * P + 1] += S.c[P + 1 + j]; S.c[P + 1 + j] = 0; }
  const a = S.c[P], b = S.c[2 * P + 1];
  S.res = { w: a === b ? -1 : (a > b) !== Boolean(S.anti) ? 0 : 1, why: `${a} to ${b}` };
  return true;
}
const ARC_MC = {
  init(o) { const [, P, st, cap, anti] = o.R, c = new Array(2 * P + 2).fill(st); c[P] = 0; c[2 * P + 1] = 0; return { pits: P, cap, anti, c, turn: 0, res: null, log: [], lastI: -1 }; },
  mv(S, seat, m) {
    if (!Number.isInteger(m) || m < 0 || m >= S.pits) return 'Pick one of your pits.';
    const idx = seat === 0 ? m : S.pits + 1 + m; if (S.c[idx] === 0) return 'That pit is empty.';
    S.log = []; const again = mcSow(S, seat, m);
    if (mcEnd(S)) return null;
    if (again) S.log.push('Extra turn!'); else S.turn = 1 - seat;
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat, P = S.pits, tg = [];
    if (mine) for (let j = 0; j < P; j++) if (S.c[seat === 0 ? j : P + 1 + j] > 0) tg.push(j);
    return { k: 'pits', pits: P, c: S.c, tg, last: S.lastI, flip: seat === 1 ? 1 : 0, info: (S.anti ? 'Anti-Kalah: the FEWEST stones in your store wins. ' : 'Most stones in your store wins. ') + 'End in your own store for an extra turn' + (S.cap ? '; end in an empty pit of yours to capture the stones opposite.' : '.') };
  },
  bot(S, seat, o, rnd, lv) {
    const P = S.pits, ok = []; for (let j = 0; j < P; j++) if (S.c[seat === 0 ? j : P + 1 + j] > 0) ok.push(j);
    if (!ok.length) return null;
    if (lv <= 1) return ok[Math.floor(rnd() * ok.length)];
    const copy = (st) => ({ pits: P, cap: st.cap, anti: st.anti, c: st.c.slice(), turn: st.turn, res: null, log: [], lastI: -1 });
    const G = {
      moves: (st, p) => { const r = []; for (let j = 0; j < P; j++) if (st.c[p === 0 ? j : P + 1 + j] > 0) r.push(j); return r; },
      apply: (st, p, m) => { const s2 = copy(st); const again = mcSow(s2, p, m); if (mcEnd(s2)) { s2.turn = p; s2.over = true; } else s2.turn = again ? p : 1 - p; return s2; },
      next: st => st.turn, done: st => Boolean(st.over),
      score: (st, p) => { const d = st.c[p === 0 ? P : 2 * P + 1] - st.c[p === 0 ? 2 * P + 1 : P]; return (S.anti ? -d : d) * 10 + (st.over ? (S.anti ? -d : d) * 100 : 0) + (S.anti ? 0 : mcSide(st, p) - mcSide(st, 1 - p)); }
    };
    return arcBestMove(G, S, seat, lv >= 3 ? 7 : 3, rnd, lv >= 3 ? 1 : 12);
  }
};
arcType({
  id: 'mc', n: 'Mancala Stones', e: '🥜', g: 'Strategy', m: 't', pl: [2, 2], T: 4, d: 'Sow stones around the board, win extra turns and capture your rival\'s stones.',
  rs: [['Kalah 6×4', 6, 4, 1, 0], ['Kalah 6×3', 6, 3, 1, 0], ['Kalah 6×6', 6, 6, 1, 0], ['Kalah 5×4', 5, 4, 1, 0], ['Mini Kalah 4×4', 4, 4, 1, 0], ['Kalah 7×4', 7, 4, 1, 0], ['Big Kalah 8×5', 8, 5, 1, 0], ['Giant Kalah 10×4', 10, 4, 1, 0], ['Fast Kalah 3×3', 3, 3, 1, 0],
    ['Peaceful Kalah 6×4 (no captures)', 6, 4, 0, 0], ['Anti-Kalah 6×4 (fewest wins)', 6, 4, 1, 1], ['Rich Kalah 6×8', 6, 8, 1, 0], ['Anti Mini Kalah 4×4', 4, 4, 1, 1]]
}, ARC_MC);

/* ---------- ENGINE: Dots and Boxes ---------- */
function dbBoxLines(S, bx) { const w = S.w, x = bx % w, y = (bx / w) | 0, H = w * (S.h + 1); return [y * w + x, (y + 1) * w + x, H + y * (w + 1) + x, H + y * (w + 1) + x + 1]; }
function dbBoxesOf(S, line) {
  const w = S.w, H = w * (S.h + 1), r = [];
  if (line < H) { const x = line % w, y = (line / w) | 0; if (y > 0) r.push((y - 1) * w + x); if (y < S.h) r.push(y * w + x); }
  else { const k = line - H, x = k % (w + 1), y = (k / (w + 1)) | 0; if (x > 0) r.push(y * w + x - 1); if (x < w) r.push(y * w + x); }
  return r;
}
const dbSides = (S, bx) => dbBoxLines(S, bx).filter(l => S.L[l] >= 0).length;
const ARC_DB = {
  init(o, np, rnd) {
    const [, w, h, mis, pre] = o.R, nl = w * (h + 1) + (w + 1) * h, S = { w, h, mis, L: new Array(nl).fill(-1), bx: new Array(w * h).fill(-1), turn: 0, last: -1, sc: [0, 0], res: null, log: [] };
    for (let k = 0, g = 0; k < pre && g < 500; g++) { const l = Math.floor(rnd() * nl); if (S.L[l] >= 0) continue; S.L[l] = 2; if (dbBoxesOf(S, l).some(b => dbSides(S, b) >= 3)) { S.L[l] = -1; continue; } k++; }
    return S;
  },
  mv(S, seat, m) {
    if (!Number.isInteger(m) || m < 0 || m >= S.L.length) return 'Pick a line.';
    if (S.L[m] >= 0) return 'That line is already drawn.';
    S.L[m] = seat; S.last = m; S.log = [];
    let got = 0; for (const b of dbBoxesOf(S, m)) if (S.bx[b] < 0 && dbSides(S, b) === 4) { S.bx[b] = seat; S.sc[seat]++; got++; }
    if (S.L.every(v => v >= 0)) { const [a, b] = S.sc; S.res = { w: a === b ? -1 : (a > b) !== Boolean(S.mis) ? 0 : 1, why: `${a} boxes to ${b}` }; return null; }
    if (got) S.log.push(`Box! Go again.`); else S.turn = 1 - seat;
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat, tg = []; if (mine) S.L.forEach((v, i) => { if (v < 0) tg.push(i); });
    return { k: 'dots', w: S.w, h: S.h, L: S.L, bx: S.bx, tg, last: S.last, sc: S.sc, info: S.mis ? 'Misère: the player with the FEWEST boxes wins!' : 'Draw a line. Close a box to win it — and take another turn.' };
  },
  bot(S, seat, o, rnd, lv) {
    const free = []; S.L.forEach((v, i) => { if (v < 0) free.push(i); });
    if (!free.length) return null;
    const closes = l => dbBoxesOf(S, l).filter(b => S.bx[b] < 0 && dbSides(S, b) === 3).length;
    const gives = l => dbBoxesOf(S, l).filter(b => S.bx[b] < 0 && dbSides(S, b) === 2).length;
    if (lv <= 1) { if (rnd() < 0.5) { const c = free.filter(l => closes(l)); if (c.length) return c[0]; } return free[Math.floor(rnd() * free.length)]; }
    const takeBoxes = !S.mis || lv >= 3;   // in misère a smart bot avoids boxes
    if (takeBoxes) { const c = free.filter(l => closes(l)); if (c.length && (!S.mis || free.length === c.length)) return c[Math.floor(rnd() * c.length)]; }
    const safe = free.filter(l => !closes(l) && !gives(l));
    if (safe.length) return safe[Math.floor(rnd() * safe.length)];
    // forced to give something away: give the least (lv3 counts the chain that would follow)
    let best = [], bv = 1e9;
    for (const l of free) { let v = gives(l) * 10 + closes(l) * (S.mis ? -3 : 3); if (lv >= 3) { const L2 = S.L.slice(); L2[l] = 9; let chain = 0; const S2 = Object.assign({}, S, { L: L2 }); let open = true; while (open) { open = false; for (let b = 0; b < S.bx.length; b++) if (S.bx[b] < 0 && dbSides(S2, b) === 3) { const ln = dbBoxLines(S2, b).find(x => S2.L[x] < 0); S2.L[ln] = 9; chain++; open = true; } } v = chain + closes(l) * -2; } v += rnd() * 0.5; if (v < bv) { bv = v; best = [l]; } }
    return best[0];
  }
};
arcType({
  id: 'db', n: 'Dots & Boxes', e: '🔲', g: 'Strategy', m: 't', pl: [2, 2], T: 4, d: 'Draw lines, close boxes, take extra turns. Beware of giving away a chain!',
  rs: [['Dots & Boxes 2×2', 2, 2, 0, 0], ['Dots & Boxes 3×3', 3, 3, 0, 0], ['Dots & Boxes 4×4', 4, 4, 0, 0], ['Dots & Boxes 5×5', 5, 5, 0, 0], ['Dots & Boxes 6×6', 6, 6, 0, 0], ['Long Board 2×5', 2, 5, 0, 0], ['Long Board 3×6', 3, 6, 0, 0], ['Wide Board 6×3', 6, 3, 0, 0],
    ['Misère 3×3 (fewest boxes wins)', 3, 3, 1, 0], ['Misère 4×4', 4, 4, 1, 0], ['Pre-drawn 4×4', 4, 4, 0, 6], ['Pre-drawn 5×5', 5, 5, 0, 12], ['Pre-drawn Misère 5×5', 5, 5, 1, 10], ['Strip 2×8', 2, 8, 0, 0]]
}, ARC_DB);
/* ---------- ENGINE: Hex (connect your two sides; Reverse Hex; rocky boards) ---------- */
const HX_N = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]], HX_NB = Object.create(null);
function hxNbs(n) {
  if (HX_NB[n]) return HX_NB[n];
  const r = []; for (let i = 0; i < n * n; i++) { const x = i % n, y = (i / n) | 0, l = []; for (const [dx, dy] of HX_N) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < n && ny < n) l.push(ny * n + nx); } r.push(l); }
  return (HX_NB[n] = r);
}
function hxDist(b, n, p) {   // how many more stones player p needs to join their two sides (a cut-off player gets a huge number)
  const NB = hxNbs(n), d = new Array(n * n).fill(1e9), q = [];
  for (let k = 0; k < n; k++) { const i = p === 0 ? k : k * n; if (b[i] === 1 - p || b[i] === 2) continue; const c = b[i] === p ? 0 : 1; if (c < d[i]) { d[i] = c; q.push(i); } }
  for (let qi = 0; qi < q.length; qi++) { const i = q[qi]; for (const j of NB[i]) { if (b[j] === 1 - p || b[j] === 2) continue; const nc = d[i] + (b[j] === p ? 0 : 1); if (nc < d[j]) { d[j] = nc; q.push(j); } } }
  let best = 1e9; for (let k = 0; k < n; k++) { const i = p === 0 ? (n - 1) * n + k : k * n + n - 1; if (d[i] < best) best = d[i]; }
  return best;
}
const ARC_HX = {
  init(o, np, rnd) {
    const [, n, mis, rocks] = o.R, b = new Array(n * n).fill(-1);
    for (let k = 0, g = 0; k < rocks && g < 300; g++) { const i = Math.floor(rnd() * n * n), x = i % n, y = (i / n) | 0; if (b[i] !== -1 || x === 0 || y === 0 || x === n - 1 || y === n - 1) continue; b[i] = 2; k++; }
    return { n, mis, b, turn: 0, last: -1, nm: 0, res: null, log: [] };
  },
  mv(S, seat, m) {
    if (!Number.isInteger(m) || m < 0 || m >= S.b.length || S.b[m] !== -1) return 'That cell is taken.';
    S.b[m] = seat; S.last = m; S.nm++;
    if (hxDist(S.b, S.n, seat) === 0) S.res = { w: S.mis ? 1 - seat : seat, why: S.mis ? 'was forced to join their sides — that loses' : 'joined their two sides' };
    else if (!S.b.includes(-1)) S.res = { w: -1, why: 'the board is full' };
    else S.turn = 1 - seat;
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat;
    return { k: 'grid', bd: 'hex', w: S.n, h: S.n, b: S.b, last: S.last >= 0 ? [S.last] : [], tg: mine ? 'e' : 0, info: (S.mis ? 'Reverse Hex: the player who JOINS their sides LOSES. ' : '') + 'Red joins top ↔ bottom, Blue joins left ↔ right.' };
  },
  bot(S, seat, o, rnd, lv) {
    const n = S.n, empt = []; for (let i = 0; i < S.b.length; i++) if (S.b[i] === -1) empt.push(i);
    if (!empt.length) return null;
    if (lv <= 1) { const nb = empt.filter(i => hxNbs(n)[i].some(j => S.b[j] >= 0)); const pool = nb.length && rnd() < 0.7 ? nb : empt; return pool[Math.floor(rnd() * pool.length)]; }
    const sg = S.mis ? -1 : 1, b = S.b.slice();
    const score = (i, p) => { b[i] = p; const v = (hxDist(b, n, 1 - p) - hxDist(b, n, p)) + rnd() * 0.2; b[i] = -1; return v; };
    const cand = empt.map(i => ({ i, v: sg * score(i, seat) })).sort((a, c) => c.v - a.v);
    if (lv === 2) return cand[0].i;
    let best = cand[0].i, bv = -1e9;
    for (const c of cand.slice(0, 7)) {
      b[c.i] = seat; let worst = 1e9, any = false;
      for (let j = 0; j < b.length; j++) if (b[j] === -1) { any = true; b[j] = 1 - seat; const v = sg * (hxDist(b, n, 1 - seat) - hxDist(b, n, seat)); b[j] = -1; if (v < worst) worst = v; }
      b[c.i] = -1; if (!any) worst = c.v;
      const v = worst + c.v * 0.2 + rnd() * 0.1; if (v > bv) { bv = v; best = c.i; }
    }
    return best;
  }
};
arcType({
  id: 'hx', n: 'Hex Connect', e: '⬢', g: 'Strategy', m: 't', pl: [2, 2], T: 4, d: 'Build an unbroken chain of hexagons from one side of the board to the other. There are no draws!',
  rs: [['Hex 7×7', 7, 0, 0], ['Hex 9×9', 9, 0, 0], ['Hex 11×11', 11, 0, 0], ['Hex 5×5', 5, 0, 0], ['Hex 13×13', 13, 0, 0], ['Hex 6×6', 6, 0, 0], ['Hex 8×8', 8, 0, 0], ['Hex 10×10', 10, 0, 0], ['Reverse Hex 7×7', 7, 1, 0], ['Reverse Hex 9×9', 9, 1, 0],
    ['Rocky Hex 7×7 (4 rocks)', 7, 0, 4], ['Rocky Hex 9×9 (6 rocks)', 9, 0, 6], ['Rocky Hex 11×11 (10 rocks)', 11, 0, 10], ['Reverse Rocky 9×9', 9, 1, 6]]
}, ARC_HX);

/* ---------- ENGINE: Battleship (hidden fleets; salvo and hot-streak variants) ---------- */
function bsPlace(n, fleet, rnd) {
  const sh = new Array(n * n).fill(-1), ships = [];
  fleet.forEach((len, id) => {
    for (let t = 0; t < 600; t++) {
      const vert = rnd() < 0.5, x = Math.floor(rnd() * (vert ? n : n - len + 1)), y = Math.floor(rnd() * (vert ? n - len + 1 : n)), cells = []; let ok = true;
      for (let k = 0; k < len; k++) { const i = (y + (vert ? k : 0)) * n + x + (vert ? 0 : k); if (sh[i] >= 0) { ok = false; break; } cells.push(i); }
      if (ok) { cells.forEach(i => { sh[i] = id; }); ships.push({ len, cells, hits: 0 }); return; }
    }
    throw new Error('battleship: no room for the fleet');
  });
  return { sh, ships };
}
const bsAlive = (S, p) => S.ships[p].filter(s => s.hits < s.len).length;
function bsStr(S, p, own) {   // the board of player p as text: what the viewer may know
  const n = S.n, out = [];
  for (let i = 0; i < n * n; i++) {
    const sid = S.sh[p][i], sh = S.shot[p][i], sunk = sid >= 0 && S.ships[p][sid].hits >= S.ships[p][sid].len;
    out.push(sh === 2 ? (sunk ? 'X' : 'x') : sh === 1 ? 'o' : own && sid >= 0 ? 's' : '.');
  }
  return out.join('');
}
const ARC_BS = {
  init(o, np, rnd) {
    const [, n, fleet, salvo, chain] = o.R, S = { n, fleet, salvo, chain, sh: [], ships: [], shot: [new Array(n * n).fill(0), new Array(n * n).fill(0)], turn: 0, left: salvo ? fleet.length : 1, res: null, log: [], last: -1 };
    for (let p = 0; p < 2; p++) { const r = bsPlace(n, fleet, rnd); S.sh.push(r.sh); S.ships.push(r.ships); }
    return S;
  },
  mv(S, seat, m) {
    const opp = 1 - seat;
    if (!Number.isInteger(m) || m < 0 || m >= S.n * S.n) return 'Pick a square of the enemy waters.';
    if (S.shot[opp][m]) return 'You already fired there.';
    S.log = []; S.last = m; const sid = S.sh[opp][m]; let hit = false;
    if (sid >= 0) { hit = true; S.shot[opp][m] = 2; const sp = S.ships[opp][sid]; sp.hits++; S.log.push(sp.hits >= sp.len ? `💥 Sunk a ship of length ${sp.len}!` : '🔥 Hit!'); } else { S.shot[opp][m] = 1; S.log.push('💦 Miss'); }
    if (bsAlive(S, opp) === 0) { S.res = { w: seat, why: 'sank the whole fleet' }; return null; }
    S.left--;
    const again = (S.chain && hit) || (S.salvo && S.left > 0);
    if (!again) { S.turn = opp; S.left = S.salvo ? bsAlive(S, opp) : 1; }
    return null;
  },
  ui(S, seat) {
    const n = S.n, mine = !S.res && seat >= 0 && S.turn === seat, tg = [];
    if (mine) for (let i = 0; i < n * n; i++) if (!S.shot[1 - seat][i]) tg.push(i);
    const a = (p, own, cap, t) => ({ k: 'grid', bd: 'ship', w: n, h: n, bs: bsStr(S, p, own), tg: t || [], cap, last: [] });
    const you = seat >= 0 ? seat : 0, info = `Ships afloat — ${seat >= 0 ? 'you' : 'blue'}: ${bsAlive(S, you)}, ${seat >= 0 ? 'enemy' : 'red'}: ${bsAlive(S, 1 - you)}.` + (S.salvo ? ` Salvo: ${mine ? S.left + ' shots left this turn.' : 'one shot per ship afloat.'}` : '') + (S.chain ? ' A hit lets you fire again.' : '');
    if (seat < 0) return { k: 'multi', parts: [a(0, false, 'Blue waters'), a(1, false, 'Red waters')], info };
    return { k: 'multi', parts: [a(1 - seat, false, 'Enemy waters — tap to fire', tg), a(seat, true, 'Your fleet')], info, last: S.last };
  },
  bot(S, seat, o, rnd, lv) {
    const n = S.n, opp = 1 - seat, shot = S.shot[opp], free = []; for (let i = 0; i < n * n; i++) if (!shot[i]) free.push(i);
    if (!free.length) return null;
    if (lv <= 1) return free[Math.floor(rnd() * free.length)];
    const nb4 = i => { const x = i % n, y = (i / n) | 0, r = []; if (x > 0) r.push(i - 1); if (x < n - 1) r.push(i + 1); if (y > 0) r.push(i - n); if (y < n - 1) r.push(i + n); return r; };
    const sunkCell = i => { const sid = S.sh[opp][i]; return sid >= 0 && S.ships[opp][sid].hits >= S.ships[opp][sid].len; };
    const hot = []; for (let i = 0; i < n * n; i++) if (shot[i] === 2 && !sunkCell(i)) hot.push(i);
    if (lv === 2) {
      const cand = []; for (const h of hot) for (const j of nb4(h)) if (!shot[j]) cand.push(j);
      if (cand.length) return cand[Math.floor(rnd() * cand.length)];
      const par = free.filter(i => ((i % n) + ((i / n) | 0)) % 2 === 0); const pool = par.length ? par : free; return pool[Math.floor(rnd() * pool.length)];
    }
    const lens = S.ships[opp].filter(s => s.hits < s.len).map(s => s.len), w = new Array(n * n).fill(0);
    for (const len of lens) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (const vert of [false, true]) {
      if (vert ? y + len > n : x + len > n) continue; let ok = true, hs = 0; const cells = [];
      for (let k = 0; k < len; k++) { const i = (y + (vert ? k : 0)) * n + x + (vert ? 0 : k); if (shot[i] === 1 || (shot[i] === 2 && sunkCell(i))) { ok = false; break; } if (shot[i] === 2) hs++; else cells.push(i); }
      if (ok) for (const i of cells) w[i] += 1 + hs * 30;
    }
    let best = [], bv = -1; for (const i of free) { if (w[i] > bv) { bv = w[i]; best = [i]; } else if (w[i] === bv) best.push(i); }
    return best[Math.floor(rnd() * best.length)];
  }
};
arcType({
  id: 'bs', n: 'Battle Ships', e: '🚢', g: 'Strategy', m: 't', pl: [2, 2], T: 4, d: 'Hide your fleet, find theirs. Classic, salvo and hot-streak sea battles.',
  rs: [['Classic Fleet 10×10', 10, [5, 4, 3, 3, 2], 0, 0], ['Mini Fleet 6×6', 6, [3, 2, 2], 0, 0], ['Medium Fleet 8×8', 8, [4, 3, 3, 2], 0, 0], ['Salvo 8×8', 8, [4, 3, 3, 2], 1, 0], ['Salvo 10×10', 10, [5, 4, 3, 3, 2], 1, 0], ['Hot Streak 8×8 (a hit = fire again)', 8, [4, 3, 3, 2], 0, 1],
    ['Hot Streak 10×10', 10, [5, 4, 3, 3, 2], 0, 1], ['Big Fleet 10×10', 10, [5, 4, 4, 3, 3, 2, 2], 0, 0], ['Tiny Seas 5×5', 5, [3, 2], 0, 0], ['Armada 12×12', 12, [6, 5, 4, 4, 3, 3, 2, 2], 0, 0], ['Hot Salvo 10×10', 10, [5, 4, 3, 3, 2], 1, 1]]
}, ARC_BS);

/* ---------- ENGINE: Snakes, Ladders & Dice (race to the last square; choose one die or two) ---------- */
function slBoard(n, sn, ld, rnd) {
  const goal = n * n, jump = {}, used = new Set([1, goal]);
  for (let k = 0; k < ld; k++) for (let t = 0; t < 80; t++) { const a = 2 + Math.floor(rnd() * (goal - 3 - n)), b = a + Math.ceil(n / 2) + Math.floor(rnd() * n * 2); if (b >= goal || used.has(a) || used.has(b)) continue; used.add(a); used.add(b); jump[a] = b; break; }
  for (let k = 0; k < sn; k++) for (let t = 0; t < 80; t++) { const a = 4 + Math.floor(rnd() * (goal - 5)), b = a - Math.ceil(n / 2) - Math.floor(rnd() * n * 2); if (b < 2 || used.has(a) || used.has(b)) continue; used.add(a); used.add(b); jump[a] = b; break; }
  return jump;
}
const ARC_SL = {
  init(o, np, rnd) { const [, n, sn, ld, exact, six] = o.R; return { n, goal: n * n, exact, six, jump: slBoard(n, sn, ld, rnd), pos: new Array(np).fill(1), np, turn: 0, last: null, nm: 0, res: null, log: [] }; },
  mv(S, seat, m, o, rnd) {
    const nd = m === 2 ? 2 : m === 1 || m === 'roll' ? 1 : 0; if (!nd) return 'Roll one die or two dice.';
    const dice = []; for (let i = 0; i < nd; i++) dice.push(1 + Math.floor(rnd() * 6));
    let t = S.pos[seat] + dice.reduce((a, b) => a + b, 0), jumped = 0; S.log = []; S.nm++;
    if (t > S.goal) t = S.exact ? S.pos[seat] : S.goal;
    if (S.jump[t]) { jumped = S.jump[t]; S.log.push(S.jump[t] > t ? '🪜 A ladder!' : '🐍 A snake!'); t = S.jump[t]; }
    const from = S.pos[seat]; S.pos[seat] = t; S.last = { seat, dice, from, to: t, jumped };
    if (t === S.goal) { S.res = { w: seat, why: 'reached the last square' }; return null; }
    if (S.six && nd === 1 && dice[0] === 6) S.log.push('A six — roll again!'); else S.turn = (seat + 1) % S.np;
    if (S.nm > 600) S.res = { w: S.pos.indexOf(Math.max(...S.pos)), why: 'the furthest player wins the long game' };
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat;
    return { k: 'grid', bd: 'track', w: S.n, h: S.n, jump: S.jump, pos: S.pos, last: S.last, goal: S.goal, acts: mine ? [{ l: '🎲 Roll 1 die', a: 1 }, { l: '🎲🎲 Roll 2 dice', a: 2 }] : [], info: 'First to the last square wins. One die is steady, two dice go further.' + (S.exact ? ' You need the exact roll to finish.' : '') + (S.six ? ' A six gives another turn.' : '') };
  },
  bot(S, seat, o, rnd, lv) {
    if (lv <= 1) return rnd() < 0.5 ? 1 : 2;
    const p = S.pos[seat], snakeAhead = n => Object.keys(S.jump).some(k => Number(k) > p && Number(k) <= p + n && S.jump[k] < Number(k));
    const need = S.goal - p; if (S.exact && need <= 6) return 1;
    if (lv >= 3 && snakeAhead(12) && !snakeAhead(6)) return 1; if (snakeAhead(6)) return 1;
    return 2;
  }
};
arcType({
  id: 'sl', n: 'Snakes & Ladders Dash', e: '🐍', g: 'Party', m: 't', pl: [2, 4], fill: 3, T: 4, d: 'Climb ladders, dodge snakes, race to the top. Pick one die or two each turn!',
  rs: [['Classic 10×10', 10, 8, 8, 0, 0], ['Mini 6×6', 6, 4, 4, 0, 0], ['Medium 8×8', 8, 6, 6, 0, 0], ['Snake Pit 10×10 (14 snakes)', 10, 14, 6, 0, 0], ['Ladder Land 10×10 (14 ladders)', 10, 5, 14, 0, 0], ['Exact Finish 10×10', 10, 8, 8, 1, 0], ['Roll Again on 6 · 10×10', 10, 8, 8, 0, 1],
    ['Quick Dash 5×5', 5, 3, 3, 0, 0], ['Giant 12×12', 12, 10, 10, 0, 0], ['Chaos 10×10 (12 + 12, exact)', 10, 12, 12, 1, 1]]
}, ARC_SL);

/* ---------- ENGINE: Rock-Paper-Scissors (and the 5-sign and 7-sign versions): everybody picks in secret ---------- */
const RP_SETS = {
  rps: { n: ['Rock', 'Paper', 'Scissors'], e: ['✊', '✋', '✌️'], beats: [[2], [0], [1]] },
  rpsls: { n: ['Rock', 'Paper', 'Scissors', 'Lizard', 'Alien'], e: ['✊', '✋', '✌️', '🦎', '👽'], beats: [[2, 3], [0, 4], [1, 3], [4, 1], [2, 0]] },
  elem: { n: ['Fire', 'Water', 'Wind', 'Earth', 'Lightning', 'Plant', 'Ice'], e: ['🔥', '💧', '🌪️', '🪨', '⚡', '🌿', '❄️'], beats: [0, 1, 2, 3, 4, 5, 6].map(i => [(i + 1) % 7, (i + 2) % 7, (i + 3) % 7]) }
};
const ARC_RP = {
  init(o) { const [, set, tgt] = o.R; return { set, tgt, sc: [0, 0], pk: [null, null], rd: 1, turn: -1, need: [0, 1], hist: [[], []], last: null, res: null, log: [] }; },
  mv(S, seat, m) {
    const SET = RP_SETS[S.set]; if (!Number.isInteger(m) || m < 0 || m >= SET.n.length) return 'Pick a sign.';
    if (S.pk[seat] !== null) return 'You already picked.';
    S.pk[seat] = m; S.need = S.need.filter(x => x !== seat);
    if (S.need.length) return null;
    const [a, b] = S.pk; S.hist[0].push(a); S.hist[1].push(b);
    const w = a === b ? -1 : SET.beats[a].includes(b) ? 0 : 1;
    if (w >= 0) S.sc[w]++;
    S.last = { p: [a, b], w, rd: S.rd }; S.log = [w < 0 ? 'A tie — go again' : `${SET.n[w === 0 ? a : b]} wins the round`];
    S.rd++; S.pk = [null, null];
    if (S.sc[0] >= S.tgt || S.sc[1] >= S.tgt) S.res = { w: S.sc[0] > S.sc[1] ? 0 : 1, why: `${S.sc[0]} to ${S.sc[1]}` };
    else if (S.rd > 60) S.res = { w: S.sc[0] === S.sc[1] ? -1 : S.sc[0] > S.sc[1] ? 0 : 1, why: 'time is up' };
    else S.need = [0, 1];
    return null;
  },
  ui(S, seat) {
    const SET = RP_SETS[S.set], can = !S.res && seat >= 0 && S.need.includes(seat), L = S.last;
    const zones = [{ id: 'sc', lab: `First to ${S.tgt} wins · Round ${Math.min(S.rd, 99)}`, items: [{ t: 't', v: String(S.sc[0]), cls: 'big' }, { t: 't', v: '–' }, { t: 't', v: String(S.sc[1]), cls: 'big' }] }];
    if (L) zones.push({ id: 'last', lab: L.w < 0 ? 'Last round: a tie' : `Last round: ${L.w === 0 ? 'player 1' : 'player 2'} won`, items: [{ t: 't', v: SET.e[L.p[0]], cls: L.w === 0 ? 'win' : '' }, { t: 't', v: 'vs' }, { t: 't', v: SET.e[L.p[1]], cls: L.w === 1 ? 'win' : '' }] });
    return { k: 'table', zones, acts: can ? SET.e.map((e, i) => ({ l: e + ' ' + SET.n[i], a: i })) : [], msg: seat >= 0 && S.pk[seat] !== null && !S.res ? 'You picked — waiting for the other player…' : '', info: 'Everyone picks in secret at the same time.' };
  },
  bot(S, seat, o, rnd, lv) {
    const SET = RP_SETS[S.set], n = SET.n.length, h = S.hist[1 - seat];
    const counter = x => { const c = []; for (let i = 0; i < n; i++) if (SET.beats[i].includes(x)) c.push(i); return c[Math.floor(rnd() * c.length)]; };
    if (lv <= 1 || h.length < 2) return Math.floor(rnd() * n);
    if (lv === 2) return rnd() < 0.5 ? counter(h[h.length - 1]) : Math.floor(rnd() * n);
    const cnt = new Array(n).fill(0); h.forEach((x, i) => { cnt[x] += 1 + i / h.length; }); let mx = 0; cnt.forEach((v, i) => { if (v > cnt[mx]) mx = i; });
    return rnd() < 0.8 ? counter(mx) : Math.floor(rnd() * n);
  }
};
arcType({
  id: 'rp', n: 'Rock Paper Scissors Showdown', e: '✊', g: 'Party', m: 't', pl: [2, 2], T: 4, d: 'Pick in secret, reveal together. Classic, 5-sign and 7-sign versions.',
  rs: [['Best of 3', 'rps', 2], ['Best of 5', 'rps', 3], ['Best of 7', 'rps', 4], ['Best of 9', 'rps', 5], ['First to 10', 'rps', 10], ['5 signs: Lizard & Alien · first to 3', 'rpsls', 3], ['5 signs · first to 5', 'rpsls', 5], ['5 signs · first to 10', 'rpsls', 10], ['7 Elements · first to 3', 'elem', 3], ['7 Elements · first to 5', 'elem', 5]]
}, ARC_RP);

/* ---------- ENGINE: Memory Match (find the pairs; or team up and beat the clock) ---------- */
const MM_POOL = {
  animals: '🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🐔🐧🐦🦆🦉🦇🐺🐗🐴🦄🐝🐛🦋🐌🐞'.match(/\p{Extended_Pictographic}/gu),
  food: '🍎🍌🍇🍓🍒🍑🍍🥝🍅🥕🌽🥦🍔🍕🌭🍟🍩🍪🎂🍦🍫🍿🥨🥐'.match(/\p{Extended_Pictographic}/gu),
  space: '🌞🌙⭐🌟🪐🚀🛸👽🌍🌎🌌🔭🛰🌠🌈⚡🔥💧🌊🌋☄🌑🌕🌀'.match(/\p{Extended_Pictographic}/gu),
  sports: '⚽🏀🏈⚾🎾🏐🏉🎱🏓🏸🥊🎳⛳🏹🎯🥋🛹🏂🏄🚴🏆🥇🎮🎲'.match(/\p{Extended_Pictographic}/gu)
};
const ARC_MM = {
  init(o, np, rnd) {
    const [, w, h, co, set] = o.R, pairs = (w * h) / 2, pool = arcShuffle(MM_POOL[set].slice(), rnd).slice(0, pairs), b = arcShuffle(pool.concat(pool), rnd);
    return { w, h, co, b, ow: new Array(w * h).fill(-2), fl: [], hold: [], np, sc: new Array(np).fill(0), team: 0, miss: 0, maxMiss: Math.ceil(pairs * 1.6) + 2, pairs, seen: {}, turn: 0, res: null, log: [], last: [] };
  },
  mv(S, seat, m) {
    if (!Number.isInteger(m) || m < 0 || m >= S.b.length) return 'Pick a card.';
    if (S.ow[m] !== -2 || S.fl.includes(m)) return 'That card is already face up.';
    if (S.hold.length) S.hold = [];
    S.fl.push(m); S.seen[m] = S.b[m]; S.log = []; S.last = [m];
    if (S.fl.length < 2) return null;
    const [i, j] = S.fl; S.fl = [];
    if (S.b[i] === S.b[j]) {
      S.ow[i] = S.ow[j] = seat; delete S.seen[i]; delete S.seen[j]; S.log.push('✨ A match!'); S.last = [i, j];
      if (S.co) S.team++; else S.sc[seat]++;
      const left = S.ow.filter(v => v === -2).length;
      if (!left) { if (S.co) S.res = { w: arcSeats(S.np, k => k), why: `found all ${S.pairs} pairs together` }; else { const mx = Math.max(...S.sc); const win = S.sc.map((v, k) => (v === mx ? k : -1)).filter(k => k >= 0); S.res = { w: win.length > 1 ? -1 : win[0], why: S.sc.join(' – ') + ' pairs' }; } }
      return null;
    }
    S.hold = [i, j]; S.last = [i, j]; S.miss++;
    if (S.co && S.miss > S.maxMiss) { S.res = { w: [], why: 'too many wrong guesses — try again' }; return null; }
    S.turn = (seat + 1) % S.np;
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat, tg = [], shown = S.b.map((c, i) => (S.ow[i] !== -2 || S.fl.includes(i) || S.hold.includes(i) || S.res ? c : ''));
    if (mine) S.b.forEach((c, i) => { if (S.ow[i] === -2 && !S.fl.includes(i)) tg.push(i); });
    return { k: 'grid', bd: 'mem', w: S.w, h: S.h, b: shown, ow: S.ow, tg, last: S.last, sc: S.co ? [S.team] : S.sc, co: S.co, miss: S.miss, maxMiss: S.maxMiss, info: S.co ? `Team up! Find all ${S.pairs} pairs before ${S.maxMiss} wrong guesses (${S.miss} so far).` : 'Flip two cards. A match wins a point and another turn.' };
  },
  bot(S, seat, o, rnd, lv) {
    const rec = lv >= 3 ? 0.95 : lv === 2 ? 0.7 : 0.3, free = []; S.b.forEach((c, i) => { if (S.ow[i] === -2 && !S.fl.includes(i)) free.push(i); });
    if (!free.length) return null;
    const known = {}; for (const k of Object.keys(S.seen)) { const i = Number(k); if (S.ow[i] === -2 && !S.fl.includes(i) && rnd() < rec) (known[S.seen[k]] = known[S.seen[k]] || []).push(i); }
    if (S.fl.length === 1) { const f = S.fl[0], face = S.b[f], c = (known[face] || []).find(i => i !== f); if (c !== undefined) return c; }
    else for (const face of Object.keys(known)) if (known[face].length >= 2) return known[face][0];
    const unseen = free.filter(i => !(i in S.seen)); const pool = unseen.length ? unseen : free;
    return pool[Math.floor(rnd() * pool.length)];
  }
};
arcType({
  id: 'mm', n: 'Memory Match', e: '🃏', g: 'Puzzle', m: 't', pl: [2, 4], fill: 2, T: 4, co: [7, 8, 9, 10, 11, 13], d: 'Flip cards, remember where things are, find the pairs. Race a rival — or team up with friends!',
  rs: [['Animals 4×3', 4, 3, 0, 'animals'], ['Animals 4×4', 4, 4, 0, 'animals'], ['Food 5×4', 5, 4, 0, 'food'], ['Space 6×4', 6, 4, 0, 'space'], ['Sports 6×5', 6, 5, 0, 'sports'], ['Animals 6×6', 6, 6, 0, 'animals'], ['Big Food 8×6', 8, 6, 0, 'food'],
    ['Team Up: Animals 4×4', 4, 4, 1, 'animals'], ['Team Up: Space 6×4', 6, 4, 1, 'space'], ['Team Up: Food 6×5', 6, 5, 1, 'food'], ['Team Up: Sports 6×6', 6, 6, 1, 'sports'], ['Team Up: Big 8×6', 8, 6, 1, 'animals'], ['Mini Space 4×3', 4, 3, 0, 'space'], ['Mini Team Up 4×3', 4, 3, 1, 'sports']]
}, ARC_MM);

/* ---------- ENGINE: Bowling (read the lane, pick a hook and a speed) ---------- */
function bwCum(rolls, F, pins) {   // [cumulative score per frame or null, display text per frame]
  const cum = [], disp = []; let i = 0, tot = 0, ok = true;
  for (let f = 1; f <= F; f++) {
    const a = rolls[i], b = rolls[i + 1], c = rolls[i + 2];
    if (f < F) {
      if (a === undefined) { cum.push(null); disp.push(''); ok = false; continue; }
      if (a === pins) { disp.push('X'); if (ok && b !== undefined && c !== undefined) { tot += pins + b + c; cum.push(tot); } else { ok = false; cum.push(null); } i += 1; }
      else if (b === undefined) { disp.push(String(a)); ok = false; cum.push(null); i += 1; }
      else { disp.push(a + (a + b === pins ? '/' : String(b))); if (a + b === pins) { if (ok && c !== undefined) { tot += pins + c; cum.push(tot); } else { ok = false; cum.push(null); } } else if (ok) { tot += a + b; cum.push(tot); } else cum.push(null); i += 2; }
    } else {
      const r = rolls.slice(i); if (!r.length) { cum.push(null); disp.push(''); continue; }
      disp.push(r.map((v, k) => (v === pins ? 'X' : k > 0 && r[k - 1] !== pins && r[k - 1] + v === pins ? '/' : String(v))).join(' '));
      const full = r[0] === pins || (r[1] !== undefined && r[0] + r[1] === pins) ? r.length >= 3 : r.length >= 2;
      if (ok && full) { tot += r.reduce((x, y) => x + y, 0); cum.push(tot); } else cum.push(null);
    }
  }
  return [cum, disp];
}
function bwAfter(p, k, F, pins) {   // true when the frame is over
  p.cur.push(k); p.stand -= k; const c = p.cur;
  if (p.fr < F) return (c.length === 1 && k === pins) || c.length === 2;
  if (c.length === 1) { if (k === pins) p.stand = pins; return false; }
  if (c.length === 2) { if (c[0] === pins) { if (c[1] === pins) p.stand = pins; return false; } if (c[0] + c[1] === pins) { p.stand = pins; return false; } return true; }
  return true;
}
const ARC_BW = {
  init(o, np, rnd) { const [, F, pins, drift] = o.R; return { F, pins, driftMax: drift, np, p: Array.from({ length: np }, () => ({ fr: 1, cur: [], stand: pins, rolls: [] })), turn: 0, drift: Math.round((rnd() * 2 - 1) * drift), res: null, log: [], last: null }; },
  mv(S, seat, m, o, rnd) {
    if (!Array.isArray(m) || m.length < 2) return 'Pick a hook and a speed.';
    const hook = m[0], sp = m[1]; if (!Number.isInteger(hook) || hook < -2 || hook > 2 || !Number.isInteger(sp) || sp < 1 || sp > 3) return 'Pick a hook and a speed.';
    const p = S.p[seat], stand = p.stand, err = Math.abs(hook + S.drift);
    let v = (1 - 0.27 * err) * [0.8, 0.92, 1.0][sp - 1] + (rnd() * 2 - 1) * [0.1, 0.17, 0.3][sp - 1]; v = Math.max(0, Math.min(1, v));
    const k = Math.min(stand, Math.max(0, Math.round(stand * v + (v > 0.96 ? 0.6 : 0))));
    p.rolls.push(k); S.log = [k === stand ? (p.cur.length === 0 || (S.p[seat].fr === S.F && stand === S.pins) ? '🎳 STRIKE!' : '🎳 SPARE!') : k === 0 ? 'Gutter ball…' : `${k} pin${k > 1 ? 's' : ''} down`];
    S.last = { seat, k, hook, sp, drift: S.drift };
    const over = bwAfter(p, k, S.F, S.pins);
    S.drift = Math.round((rnd() * 2 - 1) * S.driftMax);
    if (over) {
      p.fr++; p.cur = []; p.stand = S.pins;
      let nx = seat, done = true; for (let t = 1; t <= S.np; t++) { const q = (seat + t) % S.np; if (S.p[q].fr <= S.F) { nx = q; done = false; break; } }
      if (done) { const tot = S.p.map(q => { const [c] = bwCum(q.rolls, S.F, S.pins); return c[c.length - 1] || 0; }); const mx = Math.max(...tot), w = tot.map((v, i) => (v === mx ? i : -1)).filter(i => i >= 0); S.res = { w: w.length > 1 ? -1 : w[0], why: tot.join(' – ') + ' points', sc: tot }; }
      else S.turn = nx;
    }
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat, cur = S.p[S.turn] || S.p[0];
    const zones = [{ id: 'lane', lab: S.res ? 'Final frame' : `Frame ${Math.min(cur.fr, S.F)} · ${cur.stand} pin${cur.stand === 1 ? '' : 's'} standing`, items: Array.from({ length: S.pins }, (_, i) => ({ t: 't', v: '🎳', cls: i < cur.stand ? '' : 'dim' })) }];
    zones.push({ id: 'score', lab: 'Scoreboard', lines: S.p.map((q, i) => { const [c, d] = bwCum(q.rolls, S.F, S.pins); return `P${i + 1}: ` + d.map((x, k) => `[${x || '·'}${c[k] !== null ? ' = ' + c[k] : ''}]`).join(' '); }) });
    const lean = S.drift === 0 ? 'The lane is straight.' : `The lane pulls ${S.drift > 0 ? 'RIGHT' : 'LEFT'} ${Math.abs(S.drift) > 1 ? 'a lot' : 'a little'} — hook the other way!`;
    return { k: 'table', zones, sel: mine ? { rows: [{ lab: 'Hook', o: [['⬅️⬅️', -2], ['⬅️', -1], ['⬆️', 0], ['➡️', 1], ['➡️➡️', 2]] }, { lab: 'Speed', o: [['🐢 Slow', 1], ['🚶 Medium', 2], ['🚀 Fast', 3]] }], go: '🎳 ROLL' } : null, msg: S.res ? '' : lean, info: 'Slow is steady, fast can bring strikes — but only if your hook beats the lane.' };
  },
  bot(S, seat, o, rnd, lv) {
    const stand = S.p[seat].stand;
    if (lv <= 1) return [Math.floor(rnd() * 5) - 2, 1 + Math.floor(rnd() * 3)];
    let hook = Math.max(-2, Math.min(2, -S.drift)); if (lv === 2 && rnd() < 0.4) hook = Math.max(-2, Math.min(2, hook + (rnd() < 0.5 ? -1 : 1)));
    return [hook, lv >= 3 ? 3 : (stand > 6 ? 3 : 2)];
  }
};
arcType({
  id: 'bw', n: 'Bowling Alley', e: '🎳', g: 'Party', m: 't', pl: [2, 4], fill: 2, T: 4, d: 'Strikes, spares and gutter balls! Read the lane, pick your hook and speed.',
  rs: [['10 Frames · Straight lane', 10, 10, 0], ['10 Frames · Windy lane', 10, 10, 1], ['10 Frames · Crazy lane', 10, 10, 2], ['5 Frames · Quick game', 5, 10, 1], ['3 Frames · Sprint', 3, 10, 1], ['10 Frames · Mini pins (6)', 10, 6, 1], ['10 Frames · Big rack (15 pins)', 10, 15, 1], ['Marathon · 15 Frames', 15, 10, 2]]
}, ARC_BW);

/* ---------- ENGINE: Darts (countdown games; aim for the big scores, or the double that finishes) ---------- */
const DT_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const ARC_DT = {
  init(o, np) { const [, start, dbl] = o.R; return { start, dbl, np, rem: new Array(np).fill(start), tt: start, thrown: 0, turn: 0, last: null, res: null, log: [], nm: 0 }; },
  mv(S, seat, m, o, rnd) {
    if (!Array.isArray(m) || m.length < 2) return 'Pick a number and a ring.';
    const num = m[0], ring = m[1];
    if (!((Number.isInteger(num) && num >= 1 && num <= 20) || num === 25) || ![1, 2, 3].includes(ring) || (num === 25 && ring === 3)) return 'Pick a number and a ring.';
    const pHit = num === 25 ? (ring === 1 ? 0.55 : 0.3) : [0, 0.85, 0.4, 0.35][ring]; let n = num, r = ring, sc;
    if (rnd() >= pHit) { const u = rnd(); if (num === 25) { n = 1 + Math.floor(rnd() * 20); r = 1; } else if (u < 0.5) r = 1; else if (u < 0.9) { const k = DT_ORDER.indexOf(num); n = DT_ORDER[(k + (rnd() < 0.5 ? 1 : 19)) % 20]; r = 1; } else { n = 0; } }
    sc = n === 0 ? 0 : n === 25 ? (r === 2 ? 50 : 25) : n * r;
    const isDbl = n !== 0 && (r === 2 || (n === 25 && r === 2)); S.nm++;
    S.last = { seat, num: n, ring: r, sc, aim: [num, ring] }; S.log = [n === 0 ? 'Off the board…' : (n === 25 ? (r === 2 ? 'Bullseye! 50' : 'Outer bull 25') : (r === 3 ? 'Treble ' : r === 2 ? 'Double ' : '') + n + ` = ${sc}`)];
    const left = S.rem[seat] - sc; S.thrown++;
    const bust = left < 0 || (S.dbl && left === 1) || (left === 0 && S.dbl && !isDbl);
    if (bust) { S.rem[seat] = S.tt; S.log.push('💥 Bust! Your turn score is cancelled.'); S.turn = (seat + 1) % S.np; S.thrown = 0; S.tt = S.rem[S.turn]; return null; }
    S.rem[seat] = left;
    if (left === 0) { S.res = { w: seat, why: 'checked out!' }; return null; }
    if (S.thrown >= 3) { S.turn = (seat + 1) % S.np; S.thrown = 0; S.tt = S.rem[S.turn]; }
    if (S.nm > 300) { const mn = Math.min(...S.rem); S.res = { w: S.rem.indexOf(mn), why: 'closest to zero wins' }; }
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat, rem = S.rem[S.turn];
    const zones = [{ id: 'sc', lab: `${S.start} countdown · dart ${Math.min(S.thrown + 1, 3)} of 3`, items: S.rem.map((v, i) => ({ t: 't', v: String(v), cls: i === S.turn && !S.res ? 'win' : '', n: 'P' + (i + 1) })) }];
    if (S.last) zones.push({ id: 'last', lab: 'Last dart', lines: [S.log.join(' · ')] });
    return { k: 'table', zones, sel: mine ? { rows: [{ lab: 'Aim at', o: [['20', 20], ['19', 19], ['18', 18], ['17', 17], ['16', 16], ['15', 15], ['14', 14], ['10', 10], ['5', 5], ['1', 1], ['Bull', 25]] }, { lab: 'Ring (chance to hit)', o: [['Single · 85%', 1], ['Double · 40%', 2], ['Treble · 35%', 3]] }], go: '🎯 THROW' } : null, msg: mine ? `You need ${rem}.${S.dbl ? ' Finish on a DOUBLE.' : ''}` : '', info: 'Count down to exactly zero. Go too far and it is a bust!' + (S.dbl ? ' The last dart must be a double (or the bullseye).' : '') };
  },
  bot(S, seat, o, rnd, lv) {
    const rem = S.rem[seat], dbl = S.dbl;
    if (lv <= 1) { const num = [20, 19, 18, 17, 16, 15, 25][Math.floor(rnd() * 7)]; return [num, num === 25 ? 1 + Math.floor(rnd() * 2) : 1 + Math.floor(rnd() * 3)]; }
    if (dbl) { if (rem <= 40 && rem % 2 === 0) return [rem / 2, 2]; if (rem === 50) return [25, 2]; if (rem <= 40) return [1, 1]; if (rem <= 60) { const x = rem - 40; if (x >= 1 && x <= 20) return [x, 1]; } }
    else { if (rem <= 20) return [rem, 1]; if (rem <= 40 && rem % 2 === 0) return [rem / 2, 2]; if (rem <= 60 && rem % 3 === 0) return [rem / 3, 3]; if (rem <= 40) return [rem - 20 >= 1 ? rem - 20 : 1, 1]; }
    return lv >= 3 && rem > 100 ? [20, 3] : lv === 2 ? [20, rnd() < 0.5 ? 3 : 1] : [20, 1];
  }
};
arcType({
  id: 'dt', n: 'Dart Showdown', e: '🎯', g: 'Party', m: 't', pl: [2, 4], fill: 2, T: 4, d: 'Count down from 101, 201, 301 or 501. Aim big, finish on a double!',
  rs: [['101 · Straight out', 101, 0], ['101 · Double out', 101, 1], ['201 · Straight out', 201, 0], ['201 · Double out', 201, 1], ['301 · Straight out', 301, 0], ['301 · Double out', 301, 1], ['501 · Straight out', 501, 0], ['501 · Double out', 501, 1], ['Quick 61 · Straight out', 61, 0]]
}, ARC_DT);
/* ---------- shared card tools ---------- */
const CD_SUITS = ['S', 'H', 'D', 'C'], CD_RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const cdDeck = ranks => { const d = []; for (const s of CD_SUITS) for (const r of (ranks || CD_RANKS)) d.push(s + r); return d; };
const cdRank = c => c.slice(1), cdSuit = c => c[0];
function cdDraw(S, rnd) {   // the top card of the draw pile (the discard pile is shuffled back in when it runs out)
  if (!S.deck.length && S.disc.length > 1) { const top = S.disc.pop(); S.deck = arcShuffle(S.disc, rnd); S.disc = [top]; }
  return S.deck.length ? S.deck.pop() : null;
}
const cdSeatsOpts = (S, seat, filter) => arcSeats(S.np, p => p).filter(p => p !== seat && (!filter || filter(p)));

/* ---------- ENGINE: Color Rush (match the colour or the number; skips, reverses, draw cards and wilds) ---------- */
const CR_COL = ['R', 'G', 'B', 'Y'];
function crDeck(w) { const d = []; for (const c of CR_COL) { d.push(c + '0'); for (let k = 0; k < 2; k++) { for (let v = 1; v <= 9; v++) d.push(c + v); d.push(c + 'S', c + 'V', c + 'D'); } } for (let k = 0; k < w; k++) d.push('WC', 'W4'); return d; }
const crVal = c => c.slice(1);
const crCan = (S, c) => (S.pend ? (S.pk === 'D' ? crVal(c) === 'D' : c === 'W4') : (c[0] === 'W' || c[0] === S.color || (S.val !== null && crVal(c) === S.val)));
const crNext = (S, seat, k) => { S.turn = (((seat + S.dir * k) % S.np) + S.np) % S.np; S.drew = false; };
function crDrawN(S, seat, n, rnd) { let g = 0; for (let i = 0; i < n; i++) { const c = cdDraw(S, rnd); if (c === null) break; S.h[seat].push(c); g++; } return g; }
const ARC_CR = {
  init(o, np, rnd) {
    const [, hand, stack, wilds, s7, dtp] = o.R, deck = arcShuffle(crDeck(wilds), rnd), h = arcSeats(np, () => []);
    for (let k = 0; k < hand; k++) for (let p = 0; p < np; p++) h[p].push(deck.pop());
    let first = deck.pop(); while (first[0] === 'W' || 'SVD'.includes(crVal(first))) { deck.unshift(first); first = deck.pop(); }
    return { np, h, deck, disc: [first], color: first[0], val: crVal(first), dir: 1, turn: 0, pend: 0, pk: '', drew: false, drewIdx: -1, stack, s7, dtp, res: null, log: [], last: null };
  },
  mv(S, seat, m, o, rnd) {
    const H = S.h[seat]; S.log = [];
    if (m === 'draw') {
      if (S.drew) return 'You already drew. Play that card or pass.';
      if (S.pend) { const n = crDrawN(S, seat, S.pend, rnd); S.log.push(`took ${n} cards`); S.pend = 0; S.pk = ''; crNext(S, seat, 1); return null; }
      if (S.dtp) { let c = null, g = 0; do { c = cdDraw(S, rnd); if (c === null) break; H.push(c); g++; } while (!crCan(S, c) && g < 20); S.log.push(`drew ${g} card${g === 1 ? '' : 's'}`); if (c !== null && crCan(S, c)) { S.drew = true; S.drewIdx = H.length - 1; } else crNext(S, seat, 1); return null; }
      const c = cdDraw(S, rnd); if (c === null) { crNext(S, seat, 1); return null; }
      H.push(c); S.log.push('drew a card'); if (crCan(S, c)) { S.drew = true; S.drewIdx = H.length - 1; } else crNext(S, seat, 1);
      return null;
    }
    if (m === 'pass') { if (!S.drew) return 'Draw a card first.'; crNext(S, seat, 1); return null; }
    const i = Array.isArray(m) ? m[0] : m, arg = Array.isArray(m) ? m[1] : undefined;
    if (!Number.isInteger(i) || i < 0 || i >= H.length) return 'Pick a card.';
    if (S.drew && i !== S.drewIdx) return 'Play the card you just drew, or pass.';
    const c = H[i]; if (!crCan(S, c)) return S.pend ? 'Stack a matching draw card — or take the cards.' : 'That card does not fit.';
    const wild = c[0] === 'W', seven = S.s7 && crVal(c) === '7';
    if (wild && !CR_COL.includes(arg)) return 'Pick a colour.';
    if (seven && !(Number.isInteger(arg) && arg >= 0 && arg < S.np && arg !== seat)) return 'Pick a player to swap hands with.';
    H.splice(i, 1); S.disc.push(c); S.color = wild ? arg : c[0]; S.val = wild ? null : crVal(c); S.drew = false; S.last = { seat, c };
    if (!H.length) { S.res = { w: seat, rank: arcSeats(S.np, k => k).sort((a, b) => S.h[a].length - S.h[b].length), why: 'played the last card' }; return null; }
    const v = crVal(c), nx = k => (((seat + S.dir * k) % S.np) + S.np) % S.np;
    if (v === 'S') { S.log.push('Skip!'); crNext(S, seat, 2); }
    else if (v === 'V') { S.dir = -S.dir; S.log.push('Reverse!'); crNext(S, seat, S.np === 2 ? 2 : 1); }
    else if (v === 'D' || v === '4') { const n = v === 'D' ? 2 : 4; if (S.stack) { S.pend += n; S.pk = v; S.log.push(`+${S.pend} so far`); crNext(S, seat, 1); } else { crDrawN(S, nx(1), n, rnd); S.log.push(`+${n}!`); crNext(S, seat, 2); } }
    else if (seven && v === '7') { [S.h[seat], S.h[arg]] = [S.h[arg], S.h[seat]]; S.log.push('Hands swapped!'); crNext(S, seat, 1); }
    else if (S.s7 && v === '0') { const old = S.h.slice(); for (let p = 0; p < S.np; p++) S.h[(p + S.dir + S.np) % S.np] = old[p]; S.log.push('All hands spin!'); crNext(S, seat, 1); }
    else crNext(S, seat, 1);
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat, top = S.disc[S.disc.length - 1], H = seat >= 0 ? S.h[seat] : [];
    const zones = [{ id: 'opp', lab: S.dir > 0 ? 'Players ➜' : 'Players ⬅', items: arcSeats(S.np, p => ({ t: 't', v: S.h[p].length + (S.h[p].length === 1 ? ' card ⚠️' : ' cards'), who: p, cls: p === S.turn && !S.res ? 'turn' : '' })) },
      { id: 'pile', lab: 'The pile', items: [{ t: 'u', v: top }, { t: 't', v: '●', col: S.color, lab: 'colour' }, { t: 't', v: String(S.deck.length), lab: 'draw pile' }] }];
    if (seat >= 0) zones.push({ id: 'hand', lab: 'Your cards', cls: 'hand', items: H.map((c, i) => { const ok = mine && (!S.drew || i === S.drewIdx) && crCan(S, c); const it = { t: 'u', v: c, dim: mine && !ok ? 1 : 0 }; if (ok) { it.a = i; if (c[0] === 'W') it.pk = { t: 'col' }; else if (S.s7 && crVal(c) === '7') it.pk = { t: 'seat', o: cdSeatsOpts(S, seat) }; } return it; }) });
    return { k: 'table', zones, acts: mine ? (S.drew ? [{ l: 'Pass', a: 'pass' }] : [{ l: S.pend ? `Take ${S.pend} cards` : '🃏 Draw a card', a: 'draw' }]) : [], msg: mine && S.pend ? `Stack a draw card or take ${S.pend}!` : '', info: 'Match the colour or the number of the top card. First to empty their hand wins.' + (S.stack ? ' Draw cards can be stacked.' : '') + (S.s7 ? ' A 7 swaps hands, a 0 spins all hands.' : '') };
  },
  bot(S, seat, o, rnd, lv) {
    const H = S.h[seat], ok = []; H.forEach((c, i) => { if (crCan(S, c) && (!S.drew || i === S.drewIdx)) ok.push(i); });
    if (!ok.length) return S.drew ? 'pass' : 'draw';
    const cnt = { R: 0, G: 0, B: 0, Y: 0 }; H.forEach(c => { if (c[0] !== 'W') cnt[c[0]]++; });
    const bestCol = ex => { let b = CR_COL[Math.floor(rnd() * 4)], bv = -1; for (const c of CR_COL) { const v = cnt[c] - (ex && ex[0] === c ? 1 : 0) + rnd() * 0.5; if (v > bv) { bv = v; b = c; } } return b; };
    const nxt = (((seat + S.dir) % S.np) + S.np) % S.np, low = S.h[nxt].length <= 2;
    const arg = c => (c[0] === 'W' ? bestCol(c) : S.s7 && crVal(c) === '7' ? arcSeats(S.np, p => p).filter(p => p !== seat).sort((a, b) => S.h[a].length - S.h[b].length)[0] : undefined);
    const score = i => { const c = H[i], v = crVal(c); let s = rnd() * (lv <= 1 ? 100 : 2); if (lv >= 2) { if (c[0] === 'W') s -= (H.length > 3 && !low ? 8 : 0) - (low ? -5 : 0); if ('SVD4'.includes(v) && v !== 'W') s += low ? 7 : 1.5; s += (cnt[c[0]] || 0) * 0.4; if (S.s7 && v === '7') s += (Math.max(...S.h.map((h, p) => (p === seat ? 0 : h.length))) < H.length ? -6 : 3); } return s; };
    ok.sort((a, b) => score(b) - score(a));
    const i = ok[0], c = H[i], a = arg(c); return a === undefined ? i : [i, a];
  }
};
arcType({
  id: 'cr', n: 'Color Rush', e: '🌈', g: 'Cards', m: 't', pl: [2, 6], fill: 3, T: 4, d: 'The colour-matching card game: skips, reverses, draw cards and wilds. Be first to empty your hand!',
  rs: [['Classic · 7 cards', 7, 0, 4, 0, 0], ['Quick Game · 5 cards', 5, 0, 4, 0, 0], ['Big Hands · 10 cards', 10, 0, 4, 0, 0], ['Stack Attack · draw cards stack', 7, 1, 4, 0, 0], ['Wild Madness · 16 wilds', 7, 0, 8, 0, 0], ['Swap & Spin · 7 swaps, 0 spins', 7, 0, 4, 1, 0],
    ['Keep Drawing · draw until you can play', 7, 0, 4, 0, 1], ['Chaos · stacks, swaps, wilds', 7, 1, 8, 1, 0], ['Sprint · 3 cards', 3, 0, 4, 0, 0], ['Stack & Draw · 5 cards', 5, 1, 4, 0, 1]]
}, ARC_CR);

/* ---------- ENGINE: Boom Kittens (draw cards — and don't draw the bomb kitten!) ---------- */
const BK_DEF = { hand: 4, AT: 4, SK: 4, FV: 4, SH: 4, PK: 5, FL: 3, cats: 5, catEach: 4, xb: 0, xd: 1 };
const BK_ACT = ['AT', 'SK', 'FV', 'SH', 'PK', 'FL'];
function bkPass(S, seat) { let n = seat; for (let k = 0; k < S.np; k++) { n = (((n + S.dir) % S.np) + S.np) % S.np; if (S.alive[n]) break; } S.turn = n; S.todo = 1; }
function bkCheck(S) {
  const al = arcSeats(S.np, p => p).filter(p => S.alive[p]); if (al.length > 1) return false;
  S.res = { w: al[0], rank: [al[0]].concat(S.out.slice().reverse()), why: 'the last kitten standing' }; return true;
}
const bkTarget = (S, seat, t) => Number.isInteger(t) && t !== seat && t >= 0 && t < S.np && S.alive[t] && S.h[t].length > 0;
function bkAfter(S, seat) { S.todo--; if (S.todo <= 0) bkPass(S, seat); }
const ARC_BK = {
  init(o, np, rnd) {
    const cfg = Object.assign({}, BK_DEF, o.R[1] || {}), d = [];
    for (const k of BK_ACT) for (let i = 0; i < cfg[k]; i++) d.push(k);
    for (let k = 1; k <= cfg.cats; k++) for (let i = 0; i < cfg.catEach; i++) d.push('C' + k);
    arcShuffle(d, rnd);
    const h = arcSeats(np, () => ['DF']); for (let k = 0; k < cfg.hand; k++) for (let p = 0; p < np; p++) h[p].push(d.pop());
    const bombs = np - 1 + cfg.xb; for (let k = 0; k < bombs; k++) d.push('BM'); for (let k = 0; k < cfg.xd; k++) d.push('DF');
    arcShuffle(d, rnd);
    return { np, h, deck: d, alive: arcSeats(np, () => true), out: [], turn: 0, todo: 1, dir: 1, pk: arcSeats(np, () => null), bombSeat: -1, bombs0: bombs, disc: [], last: null, res: null, log: [] };
  },
  mv(S, seat, m, o, rnd) {
    if (!Array.isArray(m) || !m.length) return 'Choose an action.';
    const H = S.h[seat], kind = m[0]; S.log = [];
    if (S.bombSeat >= 0) {
      if (seat !== S.bombSeat || kind !== 'b') return 'Hide the bomb kitten first!';
      const pos = m[1] === 'r' ? Math.floor(rnd() * (S.deck.length + 1)) : m[1];
      if (!Number.isInteger(pos) || pos < 0 || pos > S.deck.length) return 'Pick where to hide the bomb.';
      S.deck.splice(pos, 0, 'BM'); S.bombSeat = -1; S.pk = S.pk.map(() => null); S.log.push('The bomb kitten is hidden again…'); bkAfter(S, seat); return null;
    }
    if (kind === 'd') {
      const c = S.deck.shift(); S.pk = S.pk.map(() => null);
      if (c === 'BM') {
        const di = H.indexOf('DF');
        if (di >= 0) { H.splice(di, 1); S.disc.push('DF'); S.bombSeat = seat; S.log.push('💣 A bomb kitten! You use a Defuse.'); return null; }
        S.alive[seat] = false; S.out.push(seat); S.disc.push(...H.splice(0)); S.log.push('💥 BOOM! A kitten exploded.'); S.last = { seat, c: 'BM' };
        if (bkCheck(S)) return null; bkPass(S, seat); return null;
      }
      if (c === undefined) { bkPass(S, seat); return null; }
      H.push(c); bkAfter(S, seat); return null;
    }
    if (kind === 'p') {
      const i = m[1]; if (!Number.isInteger(i) || i < 0 || i >= H.length) return 'Pick a card.';
      const c = H[i]; if (!BK_ACT.includes(c)) return 'You cannot play that card by itself.';
      if (c === 'FV' && !bkTarget(S, seat, m[2])) return 'Pick a player who has cards.';
      H.splice(i, 1); S.disc.push(c); S.last = { seat, c };
      if (c === 'AT') { const extra = S.todo > 1 ? S.todo : 0; bkPass(S, seat); S.todo = extra + 2; S.log.push('⚔️ Attack! The next player takes two turns.'); }
      else if (c === 'SK') { S.log.push('⏭️ Skip'); bkAfter(S, seat); }
      else if (c === 'FL') { S.dir = -S.dir; S.log.push('🔄 Reverse'); bkAfter(S, seat); }
      else if (c === 'SH') { arcShuffle(S.deck, rnd); S.pk = S.pk.map(() => null); S.log.push('🔀 The draw pile was shuffled'); }
      else if (c === 'PK') { S.pk[seat] = S.deck.slice(0, 3); S.log.push('🔮 Peeked at the top 3 cards'); }
      else if (c === 'FV') { const th = S.h[m[2]]; H.push(th.splice(Math.floor(rnd() * th.length), 1)[0]); S.log.push('🎁 A favour: took a card'); }
      return null;
    }
    if (kind === 'c') {
      const k = m[1]; if (typeof k !== 'string' || !/^C\d$/.test(k) || H.filter(x => x === k).length < 2) return 'You need two matching cats.';
      if (!bkTarget(S, seat, m[2])) return 'Pick a player who has cards.';
      for (let n = 0; n < 2; n++) H.splice(H.indexOf(k), 1); S.disc.push(k, k); const th = S.h[m[2]]; H.push(th.splice(Math.floor(rnd() * th.length), 1)[0]); S.log.push('😼 Cat pair: stole a card!'); S.last = { seat, c: k };
      return null;
    }
    return 'Choose an action.';
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat && S.alive[seat], placing = !S.res && seat >= 0 && S.bombSeat === seat, H = seat >= 0 ? S.h[seat] : [];
    const zones = [{ id: 'opp', lab: S.dir > 0 ? 'Players ➜' : 'Players ⬅', items: arcSeats(S.np, p => ({ t: 't', v: S.alive[p] ? S.h[p].length + ' cards' : '💥 OUT', who: p, cls: (p === S.turn && !S.res && S.alive[p] ? 'turn' : '') + (S.alive[p] ? '' : ' dim') })) },
      { id: 'pile', lab: 'The table', items: [{ t: 't', v: '🂠', lab: S.deck.length + ' in the draw pile', big: 1 }].concat(S.disc.length ? [{ t: 'k', v: S.disc[S.disc.length - 1] }] : []) }];
    if (seat >= 0 && S.pk[seat]) zones.push({ id: 'peek', lab: '🔮 The next 3 cards (top first)', items: S.pk[seat].map(c => ({ t: 'k', v: c })) });
    const tg = seat >= 0 ? cdSeatsOpts(S, seat, p => bkTarget(S, seat, p)) : [], seenK = {};
    if (seat >= 0) zones.push({ id: 'hand', lab: 'Your cards', cls: 'hand', items: H.map((c, i) => { const it = { t: 'k', v: c }; if (!mine || placing) return it; if (BK_ACT.includes(c)) { if (c !== 'FV' || tg.length) { it.a = ['p', i]; if (c === 'FV') it.pk = { t: 'seat', o: tg }; } } else if (/^C\d$/.test(c) && H.filter(x => x === c).length >= 2 && !seenK[c] && tg.length) { seenK[c] = 1; it.a = ['c', c]; it.pk = { t: 'seat', o: tg }; it.lab = 'pair'; } return it; }) });
    const len = S.deck.length;
    const acts = placing ? [['Top', 0], ['2nd', 1], ['3rd', 2], ['Middle', len >> 1], ['Bottom', len]].filter(x => x[1] <= len).map(x => ({ l: x[0], a: ['b', x[1]] })).concat([{ l: '🎲 Random', a: ['b', 'r'] }]) : mine ? [{ l: S.todo > 1 ? `🃏 Draw (${S.todo} to go)` : '🃏 Draw & end turn', a: ['d'] }] : [];
    return { k: 'table', zones, acts, msg: placing ? 'You defused it! Where do you hide the bomb kitten in the draw pile?' : mine ? (S.todo > 1 ? `You were attacked: you must draw ${S.todo} cards.` : 'Play cards if you like, then draw to end your turn.') : '', info: 'Don\'t draw the 💣 bomb kitten! A 🧯 Defuse saves you. Last kitten standing wins.' };
  },
  bot(S, seat, o, rnd, lv) {
    const H = S.h[seat], deckN = S.deck.length;
    if (S.bombSeat === seat) { if (lv <= 1) return ['b', 'r']; return lv >= 3 && S.todo <= 1 ? ['b', 0] : ['b', Math.min(deckN, 1 + Math.floor(rnd() * 3))]; }
    const has = k => H.indexOf(k), peek = S.pk[seat], topBomb = peek && peek[0] === 'BM';
    const tg = cdSeatsOpts(S, seat, p => bkTarget(S, seat, p)).sort((a, b) => S.h[b].length - S.h[a].length);
    const bombsLeft = S.bombs0 - S.out.length, risk = deckN ? bombsLeft / deckN : 1;
    if (lv >= 2 && (topBomb || (!peek && risk > 0.34 && !H.includes('DF') && rnd() < 0.8))) for (const k of ['SK', 'AT', 'FL', 'SH']) if (has(k) >= 0) return ['p', has(k)];
    if (lv >= 2 && !peek && has('PK') >= 0 && rnd() < (lv >= 3 ? 0.8 : 0.4)) return ['p', has('PK')];
    if (lv >= 2 && has('FV') >= 0 && tg.length && rnd() < 0.5) return ['p', has('FV'), tg[0]];
    if (tg.length) for (let k = 1; k <= 8; k++) if (H.filter(x => x === 'C' + k).length >= 2 && rnd() < (lv >= 2 ? 0.7 : 0.3)) return ['c', 'C' + k, tg[0]];
    if (lv <= 1 && rnd() < 0.2) { const acts = H.map((c, i) => i).filter(i => BK_ACT.includes(H[i]) && H[i] !== 'FV'); if (acts.length) return ['p', acts[Math.floor(rnd() * acts.length)]]; }
    return ['d'];
  }
};
arcType({
  id: 'bk', n: 'Boom Kittens', e: '🐱', g: 'Cards', m: 't', pl: [2, 5], fill: 3, T: 4, d: 'A kitten-powered card game of luck and nerve. Draw cards, play tricks, and don\'t draw the bomb kitten!',
  rs: [['Classic Boom', {}], ['Quick Boom · 3-card hands', { hand: 3, catEach: 3 }], ['Attack Fest · 8 attacks', { AT: 8 }], ['Peek Party · lots of peeks', { PK: 9, SH: 6 }], ['Cat Lovers · more cat pairs', { cats: 6, catEach: 5 }], ['Double Trouble · an extra bomb', { xb: 1 }],
    ['Defuse Drought · no spare defuses', { xd: 0 }], ['Chaos · every trick ×6', { AT: 6, SK: 6, FV: 6, SH: 6, PK: 6, FL: 6 }], ['Big Hands · 6 cards', { hand: 6 }], ['Skip Land · 8 skips and 2 bombs extra', { SK: 8, xb: 2, xd: 2 }]]
}, ARC_BK);

/* ---------- ENGINE: Crazy Eights (match the suit or the number; eights are wild) ---------- */
const c8Can = (S, c) => (S.pend ? cdRank(c) === '2' : cdRank(c) === '8' || cdSuit(c) === S.suit || cdRank(c) === S.rank);
const ARC_C8 = {
  init(o, np, rnd) {
    const [, hand, dtp, pow] = o.R, deck = arcShuffle(cdDeck(), rnd), h = arcSeats(np, () => []), hs = hand || (np === 2 ? 7 : 5);
    for (let k = 0; k < hs; k++) for (let p = 0; p < np; p++) h[p].push(deck.pop());
    let first = deck.pop(); while (cdRank(first) === '8' || (pow && '2QJ'.includes(cdRank(first)))) { deck.unshift(first); first = deck.pop(); }
    return { np, h, deck, disc: [first], suit: cdSuit(first), rank: cdRank(first), dir: 1, turn: 0, dtp, pow, pend: 0, drew: false, drewIdx: -1, res: null, log: [], last: null };
  },
  mv(S, seat, m, o, rnd) {
    const H = S.h[seat]; S.log = [];
    const nxt = (k) => (((seat + S.dir * k) % S.np) + S.np) % S.np, go = k => { S.turn = nxt(k); S.drew = false; };
    if (m === 'draw') {
      if (S.drew) return 'You already drew. Play that card or pass.';
      if (S.pend) { let g = 0; for (let i = 0; i < S.pend; i++) { const c = cdDraw(S, rnd); if (c === null) break; H.push(c); g++; } S.log.push(`took ${g} cards`); S.pend = 0; go(1); return null; }
      let c = null, g = 0; do { c = cdDraw(S, rnd); if (c === null) break; H.push(c); g++; } while (S.dtp && !c8Can(S, c) && g < 25);
      S.log.push(`drew ${g} card${g === 1 ? '' : 's'}`);
      if (c !== null && c8Can(S, c)) { S.drew = true; S.drewIdx = H.length - 1; } else go(1);
      return null;
    }
    if (m === 'pass') { if (!S.drew) return 'Draw a card first.'; go(1); return null; }
    const i = Array.isArray(m) ? m[0] : m, arg = Array.isArray(m) ? m[1] : undefined;
    if (!Number.isInteger(i) || i < 0 || i >= H.length) return 'Pick a card.';
    if (S.drew && i !== S.drewIdx) return 'Play the card you just drew, or pass.';
    const c = H[i]; if (!c8Can(S, c)) return S.pend ? 'Play a 2 or take the cards.' : 'That card does not fit.';
    if (cdRank(c) === '8' && !CD_SUITS.includes(arg)) return 'Pick a suit.';
    H.splice(i, 1); S.disc.push(c); S.suit = cdRank(c) === '8' ? arg : cdSuit(c); S.rank = cdRank(c) === '8' ? null : cdRank(c); S.last = { seat, c };
    if (!H.length) { S.res = { w: seat, rank: arcSeats(S.np, k => k).sort((a, b) => S.h[a].length - S.h[b].length), why: 'played the last card' }; return null; }
    const r = cdRank(c);
    if (S.pow && r === '2') { S.pend += 2; S.log.push(`+${S.pend} so far`); go(1); }
    else if (S.pow && r === 'Q') { S.log.push('Skip!'); go(2); }
    else if (S.pow && r === 'J') { S.dir = -S.dir; S.log.push('Reverse!'); go(S.np === 2 ? 2 : 1); }
    else go(1);
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat, top = S.disc[S.disc.length - 1], H = seat >= 0 ? S.h[seat] : [];
    const zones = [{ id: 'opp', lab: 'Players', items: arcSeats(S.np, p => ({ t: 't', v: S.h[p].length + (S.h[p].length === 1 ? ' card ⚠️' : ' cards'), who: p, cls: p === S.turn && !S.res ? 'turn' : '' })) },
      { id: 'pile', lab: 'The pile', items: [{ t: 'c', v: top }, { t: 't', v: { S: '♠', H: '♥', D: '♦', C: '♣' }[S.suit], col: S.suit === 'H' || S.suit === 'D' ? 'R' : 'K', lab: 'suit' }, { t: 't', v: String(S.deck.length), lab: 'draw pile' }] }];
    if (seat >= 0) zones.push({ id: 'hand', lab: 'Your cards', cls: 'hand', items: H.map((c, i) => { const ok = mine && (!S.drew || i === S.drewIdx) && c8Can(S, c); const it = { t: 'c', v: c, dim: mine && !ok ? 1 : 0 }; if (ok) { it.a = i; if (cdRank(c) === '8') it.pk = { t: 'suit' }; } return it; }) });
    return { k: 'table', zones, acts: mine ? (S.drew ? [{ l: 'Pass', a: 'pass' }] : [{ l: S.pend ? `Take ${S.pend} cards` : '🃏 Draw a card', a: 'draw' }]) : [], msg: '', info: 'Match the suit or the number. Eights are wild! First to empty their hand wins.' + (S.pow ? ' 2 = draw two (stackable), Q = skip, J = reverse.' : '') };
  },
  bot(S, seat, o, rnd, lv) {
    const H = S.h[seat], ok = []; H.forEach((c, i) => { if (c8Can(S, c) && (!S.drew || i === S.drewIdx)) ok.push(i); });
    if (!ok.length) return S.drew ? 'pass' : 'draw';
    const cnt = { S: 0, H: 0, D: 0, C: 0 }; H.forEach(c => { cnt[cdSuit(c)]++; });
    ok.sort((a, b) => { const sa = (cdRank(H[a]) === '8' ? (lv >= 2 ? -6 : 0) : 0) + (cnt[cdSuit(H[a])] || 0) * 0.3 + rnd() * (lv <= 1 ? 50 : 1); const sb = (cdRank(H[b]) === '8' ? (lv >= 2 ? -6 : 0) : 0) + (cnt[cdSuit(H[b])] || 0) * 0.3 + rnd() * (lv <= 1 ? 50 : 1); return sb - sa; });
    const i = ok[0], c = H[i]; if (cdRank(c) !== '8') return i;
    let bs = CD_SUITS[Math.floor(rnd() * 4)], bv = -1; for (const s of CD_SUITS) { const v = cnt[s] + rnd(); if (v > bv) { bv = v; bs = s; } } return [i, bs];
  }
};
arcType({
  id: 'c8', n: 'Crazy Eights', e: '🂡', g: 'Cards', m: 't', pl: [2, 5], fill: 3, T: 4, d: 'The classic card game: match the suit or the number, and eights are wild.',
  rs: [['Classic', 0, 0, 0], ['Keep Drawing · draw until you can play', 0, 1, 0], ['Power Cards · 2, Q and J do tricks', 0, 0, 1], ['Quick · 4 cards', 4, 0, 0], ['Big Hands · 8 cards', 8, 0, 0], ['Power & Draw · all the tricks', 6, 1, 1]]
}, ARC_C8);

/* ---------- ENGINE: Go Fish (ask for a rank; collect books of four) ---------- */
function gfBooks(S, p) { const H = S.h[p], cnt = {}; H.forEach(c => { cnt[cdRank(c)] = (cnt[cdRank(c)] || 0) + 1; }); let n = 0; for (const r of Object.keys(cnt)) if (cnt[r] === 4) { S.h[p] = S.h[p].filter(c => cdRank(c) !== r); S.bk[p].push(r); n++; S.log.push(`📗 a book of ${r}s`); } return n; }
function gfFix(S, rnd) {   // skip players with no cards; refill; end the game when nothing is left
  for (let g = 0; g < 12; g++) {
    if (S.bk.reduce((a, b) => a + b.length, 0) >= S.ranks) break;
    const H = S.h[S.turn];
    if (H.length) return;
    if (S.deck.length) { for (let k = 0; k < 5 && S.deck.length; k++) H.push(S.deck.pop()); gfBooks(S, S.turn); if (H.length) return; continue; }
    if (S.h.every(x => !x.length)) break; S.turn = (S.turn + 1) % S.np;
  }
  const sc = S.bk.map(b => b.length), mx = Math.max(...sc), w = sc.map((v, i) => (v === mx ? i : -1)).filter(i => i >= 0);
  S.res = { w: w.length > 1 ? -1 : w[0], sc, rank: arcSeats(S.np, k => k).sort((a, b) => sc[b] - sc[a]), why: sc.join(' – ') + ' books' };
}
const ARC_GF = {
  init(o, np, rnd) {
    const [, ranks, hand] = o.R, rs = CD_RANKS.slice(CD_RANKS.length - ranks), deck = arcShuffle(cdDeck(rs), rnd), h = arcSeats(np, () => []), hs = hand || (np > 3 ? 5 : 7);
    for (let k = 0; k < hs; k++) for (let p = 0; p < np; p++) h[p].push(deck.pop());
    const S = { np, ranks, h, deck, bk: arcSeats(np, () => []), turn: 0, memo: [], res: null, log: [], last: null };
    for (let p = 0; p < np; p++) gfBooks(S, p); S.log = [];
    return S;
  },
  mv(S, seat, m, o, rnd) {
    if (!Array.isArray(m) || m[0] !== 'ask') return 'Ask a player for a rank.';
    const t = m[1], rank = m[2], H = S.h[seat];
    if (!Number.isInteger(t) || t === seat || t < 0 || t >= S.np) return 'Pick another player.';
    if (typeof rank !== 'string' || !H.some(c => cdRank(c) === rank)) return 'You can only ask for a rank you hold.';
    S.log = []; S.memo.push({ who: seat, rank });
    const got = S.h[t].filter(c => cdRank(c) === rank);
    if (got.length) { S.h[t] = S.h[t].filter(c => cdRank(c) !== rank); H.push(...got); S.log.push(`took ${got.length} × ${rank} from a player`); S.last = { seat, t, rank, n: got.length, fish: 0 }; gfBooks(S, seat); }
    else {
      const c = S.deck.pop(); S.last = { seat, t, rank, n: 0, fish: 1 }; S.log.push('🎣 Go fish!');
      if (c) { H.push(c); gfBooks(S, seat); if (cdRank(c) === rank) S.log.push('Lucky catch — go again!'); else S.turn = (seat + 1) % S.np; } else S.turn = (seat + 1) % S.np;
    }
    gfFix(S, rnd);
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat, H = seat >= 0 ? S.h[seat] : [], tg = seat >= 0 ? cdSeatsOpts(S, seat) : [];
    const zones = [{ id: 'opp', lab: 'Players · cards and books', items: arcSeats(S.np, p => ({ t: 't', v: S.h[p].length + ' cards · ' + S.bk[p].length + ' books', who: p, cls: p === S.turn && !S.res ? 'turn' : '' })) }, { id: 'pile', lab: 'The pond', items: [{ t: 't', v: String(S.deck.length), lab: 'cards left' }].concat(S.last ? [{ t: 't', v: S.last.fish ? '🎣' : '✅', lab: S.last.rank }] : []) }];
    if (seat >= 0) zones.push({ id: 'hand', lab: 'Your cards — tap one to ask for that rank', cls: 'hand', items: H.slice().sort((a, b) => CD_RANKS.indexOf(cdRank(a)) - CD_RANKS.indexOf(cdRank(b))).map(c => { const it = { t: 'c', v: c }; if (mine) { it.a = ['ask', null, cdRank(c)]; it.pk = { t: 'seat', o: tg, at: 1 }; } return it; }) });
    return { k: 'table', zones, acts: [], msg: '', info: 'Ask a player for a rank you hold. If they have it you take them all; if not, go fish! A set of four is a book. Most books wins.' };
  },
  bot(S, seat, o, rnd, lv) {
    const H = S.h[seat], cnt = {}; H.forEach(c => { cnt[cdRank(c)] = (cnt[cdRank(c)] || 0) + 1; });
    const ranks = Object.keys(cnt); ranks.sort((a, b) => cnt[b] - cnt[a] + (rnd() - 0.5) * (lv <= 1 ? 4 : 0.5)); const r = ranks[0];
    const opts = arcSeats(S.np, p => p).filter(p => p !== seat);
    let t = opts[Math.floor(rnd() * opts.length)];
    if (lv >= 2) { const asked = S.memo.filter(x => x.rank === r && x.who !== seat && opts.includes(x.who)); if (asked.length && rnd() < (lv >= 3 ? 0.9 : 0.5)) t = asked[asked.length - 1].who; else { const fat = opts.filter(p => S.h[p].length > 0).sort((a, b) => S.h[b].length - S.h[a].length); if (fat.length) t = fat[0]; } }
    if (!S.h[t].length) { const alt = opts.filter(p => S.h[p].length); if (alt.length) t = alt[0]; }
    return ['ask', t, r];
  }
};
arcType({
  id: 'gf', n: 'Go Fish Pond', e: '🎣', g: 'Cards', m: 't', pl: [2, 4], fill: 3, T: 4, d: 'Ask for cards, catch books of four, and remember who asked for what!',
  rs: [['Classic · 13 ranks', 13, 0], ['Short Deck · 10 ranks', 10, 0], ['Short Deck · 8 ranks', 8, 0], ['Mini Pond · 6 ranks', 6, 0], ['Quick Start · 5 cards', 13, 5], ['Big Hands · 9 cards', 13, 9]]
}, ARC_GF);
/* ============================ CASINO (play coins only — see the stake rules in the core) ============================
   Every casino engine returns  res.net[seat] = what that seat won or lost, counted in STAKES (+1 won one stake, -1 lost it, +1.5 a blackjack ...).
   ty.mu = the most anybody can lose in one game (in stakes) — that much is held in escrow.  ty.bank = the house pays (blackjack, roulette); otherwise the players win from each other (the pot).
   Items with  un:1  hold a number of stakes; the client shows them as coins. */
const PKV = {}; CD_RANKS.forEach((r, i) => { PKV[r] = i + 2; });
const PK_NAMES = ['High card', 'A pair', 'Two pair', 'Three of a kind', 'A straight', 'A flush', 'A full house', 'Four of a kind', 'A straight flush', 'Five of a kind'];
const PK_B = 15 ** 5;
function pkEval5(cs, wl) {
  const r = cs.map(c => PKV[cdRank(c)]).sort((a, b) => b - a), cnt = {};
  for (const v of r) cnt[v] = (cnt[v] || 0) + 1;
  const g = Object.keys(cnt).map(Number).sort((a, b) => cnt[b] - cnt[a] || b - a), shape = g.map(v => cnt[v]).join('');
  const flush = cs.every(c => cdSuit(c) === cdSuit(cs[0]));
  let straight = false, hi = r[0];
  if (g.length === 5) { if (r[0] - r[4] === 4) straight = true; else if (r[0] === 14 && r[1] === wl && r[4] === wl - 3) { straight = true; hi = wl; } }
  const cat = shape === '5' ? 9 : straight && flush ? 8 : shape === '41' ? 7 : shape === '32' ? 6 : flush ? 5 : straight ? 4 : shape === '311' ? 3 : shape === '221' ? 2 : shape === '2111' ? 1 : 0;
  const tie = straight ? [hi] : g; let sc = cat; for (let i = 0; i < 5; i++) sc = sc * 15 + (tie[i] || 0);
  return sc;
}
function pkEvalW(cs, wl, wf, pool) {   // five cards, some of them wild
  const fx = cs.filter(c => !wf(c)), nw = cs.length - fx.length;
  if (!nw) return pkEval5(cs, wl);
  if (nw >= 4) return 9 * PK_B + (fx.length ? PKV[cdRank(fx[0])] : 14) * 15 ** 4;
  let best = -1; const acc = [];
  const rec = (k, from) => { if (!k) { const v = pkEval5(fx.concat(acc), wl); if (v > best) best = v; return; } for (let i = from; i < pool.length; i++) { acc.push(pool[i]); rec(k - 1, i); acc.pop(); } };
  rec(nw, 0);
  return best;
}
function pkBest(cs, wl, wf, pool, low) {   // the best five of up to seven cards (or the worst five when the low hand wins)
  if (cs.length <= 5) return pkEvalW(cs, wl, wf, pool);
  let best = low ? Infinity : -1; const n = cs.length, pick5 = [];
  const rec = (from) => {
    if (pick5.length === 5) { const v = pkEvalW(pick5.map(i => cs[i]), wl, wf, pool); if (low ? v < best : v > best) best = v; return; }
    for (let i = from; i < n; i++) { pick5.push(i); rec(i + 1); pick5.pop(); }
  };
  rec(0);
  return best;
}
const pkCat = sc => Math.floor(sc / PK_B);
/* a fixed-bet round: the first player checks or bets one unit; everybody else calls or folds */
function cbRound(S, first) {
  S.bet = false; S.q = [];
  for (let k = 0; k < S.np; k++) { const p = (first + k) % S.np; if (!S.fold[p]) S.q.push(p); }
  S.turn = S.q.length ? S.q[0] : -1; S.need = null;
}
function cbAct(S, seat, m, unit) {
  if (S.q[0] !== seat) return 'It is not your turn.';
  if (m === 'check') { if (S.bet) return 'There is a bet. Call it or fold.'; S.q.shift(); S.log.push('check'); }
  else if (m === 'bet') {
    if (S.bet) return 'There is already a bet. Call it or fold.';
    S.bet = true; S.inv[seat] += unit; S.q = []; S.log.push('bet');
    for (let k = 1; k < S.np; k++) { const p = (seat + k) % S.np; if (!S.fold[p]) S.q.push(p); }
  }
  else if (m === 'call') { if (!S.bet) return 'There is nothing to call. Check or bet.'; S.inv[seat] += unit; S.q.shift(); S.log.push('call'); }
  else if (m === 'fold') { if (!S.bet) return 'You can check for free.'; S.fold[seat] = true; S.q.shift(); S.log.push('fold'); }
  else return 'Choose check, bet, call or fold.';
  return null;
}
const cbActs = (S, seat) => (S.bet ? [{ l: '✅ Call', a: 'call' }, { l: '🏳️ Fold', a: 'fold' }] : [{ l: '✋ Check', a: 'check' }, { l: '💰 Bet', a: 'bet' }]);
function potEnd(S, winners, why) {
  const pot = S.inv.reduce((a, b) => a + b, 0);
  S.res = { w: winners.length === 1 ? winners[0] : winners, net: S.inv.map((v, p) => (winners.includes(p) ? pot / winners.length : 0) - v), why };
}
const cardIt = (c, extra) => Object.assign({ t: 'c', v: c }, extra || {});
const BACK = { t: 'c', v: 'XX' };

/* ---------- ENGINE: Poker Draw ---------- */
const PK_DEF = { joker: 0, wild: '', low: 0, rk: 2, unit: 1, md: 3 };
function pkLive(S) { return arcSeats(S.np, p => p).filter(p => !S.fold[p]); }
function pkDrawPhase(S) { S.ph = 'draw'; S.turn = -1; S.need = pkLive(S); }
function pkAfterBet(S) {
  const live = pkLive(S);
  if (live.length === 1) return potEnd(S, live, 'Everybody else folded');
  if (S.q.length) { S.turn = S.q[0]; return null; }
  if (S.ph === 'b1') pkDrawPhase(S); else pkShow(S);
  return null;
}
function pkShow(S) {
  S.show = true; S.sc = {}; const live = pkLive(S);
  for (const p of live) S.sc[p] = pkBest(S.h[p], S.wl, S.wf, S.pool, S.cfg.low);
  const vals = live.map(p => S.sc[p]), best = S.cfg.low ? Math.min(...vals) : Math.max(...vals);
  potEnd(S, live.filter(p => S.sc[p] === best), 'Winning hand: ' + PK_NAMES[pkCat(best)].toLowerCase());
}
function pkKeep(S, H, lv, rnd) {   // which cards a bot throws away
  const md = S.cfg.md, wf = S.wf, idx = H.map((c, i) => i);
  if (lv <= 1) return arcShuffle(idx.slice(), rnd).slice(0, Math.floor(rnd() * (md + 1)));
  const byV = (a, b) => PKV[cdRank(H[b])] - PKV[cdRank(H[a])];
  if (S.cfg.low) { const seen = {}, drop = []; for (const i of idx.slice().sort(byV)) { if (wf(H[i])) continue; const r = PKV[cdRank(H[i])]; if (seen[r] || r > 8) drop.push(i); seen[r] = 1; } return drop.slice(0, md); }
  const sc = pkEvalW(H, S.wl, wf, S.pool), cat = pkCat(sc); if (cat >= 4) return [];
  const byR = {}, bySu = {}; H.forEach((c, i) => { if (wf(c)) return; (byR[cdRank(c)] = byR[cdRank(c)] || []).push(i); (bySu[cdSuit(c)] = bySu[cdSuit(c)] || []).push(i); });
  const wild = H.filter(wf).length, groups = Object.values(byR).filter(g => g.length >= 2);
  if (groups.length || wild) {
    const keep = new Set(); H.forEach((c, i) => { if (wf(c)) keep.add(i); }); groups.forEach(g => g.forEach(i => keep.add(i)));
    if (!groups.length) { const hi = idx.filter(i => !wf(H[i])).sort(byV)[0]; if (hi !== undefined) keep.add(hi); }
    return idx.filter(i => !keep.has(i)).slice(0, md);
  }
  const fl = Object.values(bySu).find(g => g.length >= 4); if (fl) return idx.filter(i => !fl.includes(i)).slice(0, md);
  const hi = idx.filter(i => PKV[cdRank(H[i])] >= 12).slice(0, 2), keep = new Set(hi.length ? hi : [idx.slice().sort(byV)[0]]);
  return idx.filter(i => !keep.has(i)).slice(0, md);
}
const ARC_PK = {
  mu: o => 1 + 2 * Object.assign({}, PK_DEF, o.R[1]).unit,
  init(o, np, rnd) {
    const cfg = Object.assign({}, PK_DEF, o.R[1]), ranks = CD_RANKS.slice(cfg.rk - 2), pool = cdDeck(ranks);
    const deck = arcShuffle(pool.concat(cfg.joker ? ['JK'] : []), rnd), h = arcSeats(np, () => []);
    for (let k = 0; k < 5; k++) for (let p = 0; p < np; p++) h[p].push(deck.pop());
    const S = { np, cfg, deck, h, pool, wl: cfg.rk === 6 ? 9 : 5, wf: c => c === 'JK' || (cfg.wild !== '' && cdRank(c) === cfg.wild), inv: arcSeats(np, () => 1), fold: arcSeats(np, () => false), drew: arcSeats(np, () => -1), ph: 'b1', q: [], bet: false, turn: 0, need: null, show: false, sc: null, res: null, log: [] };
    if (cfg.unit) cbRound(S, 0); else pkDrawPhase(S);
    return S;
  },
  mv(S, seat, m, o, rnd) {
    S.log = [];
    if (S.ph === 'b1' || S.ph === 'b2') { const err = cbAct(S, seat, m, S.cfg.unit); if (err) return err; pkAfterBet(S); return null; }
    if (S.ph !== 'draw') return 'The game is over.';
    if (!Array.isArray(m) || m[0] !== 'draw' || !Array.isArray(m[1])) return 'Pick the cards to swap.';
    if (S.fold[seat] || S.drew[seat] >= 0) return 'You already swapped.';
    const idx = [...new Set(m[1])].filter(i => Number.isInteger(i) && i >= 0 && i < 5).sort((a, b) => b - a);
    if (idx.length > S.cfg.md) return `You can swap at most ${S.cfg.md} cards.`;
    for (const i of idx) S.h[seat].splice(i, 1);
    for (let k = 0; k < idx.length && S.deck.length; k++) S.h[seat].push(S.deck.pop());
    S.drew[seat] = idx.length; S.need = S.need.filter(p => p !== seat); S.log.push(`swapped ${idx.length}`);
    if (!S.need.length) { S.need = null; if (S.cfg.unit) { S.ph = 'b2'; cbRound(S, 0); } else pkShow(S); }
    return null;
  },
  ui(S, seat) {
    const turnNow = !S.res && seat >= 0 && (S.turn === seat || (S.turn === -1 && S.need && S.need.includes(seat))), pot = S.inv.reduce((a, b) => a + b, 0);
    const zones = [{ id: 'opp', lab: S.ph === 'draw' ? 'Swapping cards' : S.ph === 'b1' ? 'First betting round' : S.ph === 'b2' ? 'Second betting round' : 'Showdown', items: arcSeats(S.np, p => ({ t: 't', v: S.fold[p] ? '🏳️ folded' : (S.ph === 'draw' && S.drew[p] >= 0 ? `swapped ${S.drew[p]}` : S.inv[p] + ' in'), who: p, cls: (S.res ? '' : S.turn === p || (S.need && S.need.includes(p)) ? 'turn' : '') + (S.fold[p] ? ' dim' : '') })) },
      { id: 'pile', lab: 'The pot', items: [{ t: 't', v: pot, un: 1, big: 1 }, { t: 't', v: String(S.deck.length), lab: 'in the deck' }] }];
    if (S.show) { for (const p of pkLive(S)) zones.push({ id: 'sh' + p, who: p, lab: PK_NAMES[pkCat(S.sc[p])], items: S.h[p].map(c => cardIt(c)) }); }
    else if (seat >= 0 && S.h[seat]) {
      const can = turnNow && S.ph === 'draw' && S.drew[seat] < 0;
      zones.push({ id: 'hand', lab: S.fold[seat] ? 'Your cards (folded)' : 'Your cards', cls: 'hand', items: S.h[seat].map(c => cardIt(c, can ? { sel: 1 } : {})), ms: can ? { max: S.cfg.md, l: '🔄 Swap selected', a: 'draw', none: '✋ Keep them all' } : null });
    }
    return { k: 'table', zones, acts: turnNow && (S.ph === 'b1' || S.ph === 'b2') ? cbActs(S, seat) : [], msg: turnNow && S.ph === 'draw' && S.drew[seat] < 0 ? `Tap the cards you want to throw away (up to ${S.cfg.md}).` : '', info: 'Five-card draw: bet, swap some cards, bet again.' + (S.cfg.low ? ' The WORST hand wins!' : '') + (S.cfg.wild ? ' All ' + S.cfg.wild + 's are wild.' : '') + (S.cfg.joker ? ' The joker is wild.' : '') };
  },
  bot(S, seat, o, rnd, lv) {
    const H = S.h[seat];
    if (S.ph === 'draw') return ['draw', pkKeep(S, H, lv, rnd)];
    const sc = pkEvalW(H, S.wl, S.wf, S.pool), cat = pkCat(sc), pr = Math.floor(sc / 15 ** 4) % 15;
    const strong = S.cfg.low ? (cat === 0 && Math.floor(sc / 15 ** 4) % 15 <= 10) : (cat >= 2 || (cat === 1 && pr >= 9)), ok = S.cfg.low ? cat === 0 : cat >= 1;
    if (S.bet) return (strong || (ok && lv >= 2 && rnd() < 0.75) || (lv <= 1 && rnd() < 0.55) || (lv >= 3 && rnd() < 0.08)) ? 'call' : 'fold';
    return (strong && rnd() < 0.85) || (lv >= 3 && rnd() < 0.1) || (lv <= 1 && rnd() < 0.25) ? 'bet' : 'check';
  }
};
arcType({
  id: 'pk', n: 'Poker Draw', e: '🃏', g: 'Casino', m: 't', pl: [2, 5], fill: 3, T: 4, cas: 1, sx: 1000, d: 'Five-card draw poker against your friends. Bet, swap cards, bet again, and the best hand takes the pot.',
  rs: [['Classic Five-Card Draw', {}], ['Joker Wild · one wild joker', { joker: 1 }], ['Deuces Wild · all 2s are wild', { wild: '2' }], ['Lowball · the worst hand wins', { low: 1 }], ['Short Deck · 6 to Ace', { rk: 6 }], ['High Stakes · bets of two', { unit: 2 }], ['Just Draw · no betting', { unit: 0 }], ['Big Swap · trade up to four cards', { md: 4 }]]
}, ARC_PK);

/* ---------- ENGINE: Hold'em (fixed bets, no raises — easy to learn, still a real poker game) ---------- */
const TH_DEF = { unit: 1, br: [0, 1, 2, 3], rk: 2, low: 0, joker: 0 };
function thLive(S) { return arcSeats(S.np, p => p).filter(p => !S.fold[p]); }
function thAdvance(S) {   // deal the next street; stop at the first street that has betting
  for (;;) {
    S.ph += 1;
    if (S.ph > 3) return thShow(S);
    const n = S.ph === 1 ? 3 : 1; for (let k = 0; k < n; k++) S.board.push(S.deck.pop());
    if (S.cfg.unit && S.cfg.br.includes(S.ph)) return cbRound(S, 0);
  }
}
function thShow(S) {
  S.show = true; S.sc = {}; const live = thLive(S);
  for (const p of live) S.sc[p] = pkBest(S.hole[p].concat(S.board), S.wl, S.wf, S.pool, S.cfg.low);
  const vals = live.map(p => S.sc[p]), best = S.cfg.low ? Math.min(...vals) : Math.max(...vals);
  potEnd(S, live.filter(p => S.sc[p] === best), 'Winning hand: ' + PK_NAMES[pkCat(best)].toLowerCase());
}
function thStrength(S, p) {
  const H = S.hole[p], B = S.board; let s;
  if (!B.length) { const a = PKV[cdRank(H[0])], b = PKV[cdRank(H[1])], hi = Math.max(a, b), lo = Math.min(a, b); s = (hi + lo) / 30 + (cdSuit(H[0]) === cdSuit(H[1]) ? 0.04 : 0) + (Math.abs(a - b) === 1 ? 0.03 : 0); if (a === b) s = 0.5 + a / 40; }
  else { const sc = pkBest(H.concat(B), S.wl, S.wf, S.pool, false), cat = pkCat(sc); s = 0.18 + cat * 0.13 + ((sc % PK_B) / PK_B) * 0.12; if (cat === 1 && B.length && !H.some(c => PKV[cdRank(c)] === Math.floor(sc / 15 ** 4) % 15)) s -= 0.1; }
  s = Math.min(1, s); return S.cfg.low ? 1 - s : s;
}
const ARC_TH = {
  mu: o => { const c = Object.assign({}, TH_DEF, o.R[1]); return 1 + c.br.length * c.unit; },
  init(o, np, rnd) {
    const cfg = Object.assign({}, TH_DEF, o.R[1]), pool = cdDeck(CD_RANKS.slice(cfg.rk - 2)), deck = arcShuffle(pool.concat(cfg.joker ? ['JK'] : []), rnd), hole = arcSeats(np, () => []);
    for (let k = 0; k < 2; k++) for (let p = 0; p < np; p++) hole[p].push(deck.pop());
    const S = { np, cfg, deck, hole, board: [], pool, ph: 0, wl: cfg.rk === 6 ? 9 : 5, wf: c => c === 'JK', inv: arcSeats(np, () => 1), fold: arcSeats(np, () => false), q: [], bet: false, turn: 0, need: null, show: false, sc: null, res: null, log: [] };
    if (cfg.unit && cfg.br.includes(0)) cbRound(S, 0); else thAdvance(S);
    return S;
  },
  mv(S, seat, m, o, rnd) {
    S.log = []; const err = cbAct(S, seat, m, S.cfg.unit); if (err) return err;
    const live = thLive(S);
    if (live.length === 1) return potEnd(S, live, 'Everybody else folded'), null;
    if (S.q.length) { S.turn = S.q[0]; return null; }
    thAdvance(S); return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat, pot = S.inv.reduce((a, b) => a + b, 0), street = ['Pre-flop', 'The flop', 'The turn', 'The river'][Math.min(3, S.ph)];
    const zones = [{ id: 'opp', lab: street, items: arcSeats(S.np, p => ({ t: 't', v: S.fold[p] ? '🏳️ folded' : S.inv[p] + ' in', who: p, cls: (S.res ? '' : S.turn === p ? 'turn' : '') + (S.fold[p] ? ' dim' : '') })) },
      { id: 'pile', lab: 'The table', items: [{ t: 't', v: pot, un: 1, big: 1, lab: 'pot' }].concat(S.board.map(c => cardIt(c))) }];
    if (S.show) { for (const p of thLive(S)) zones.push({ id: 'sh' + p, who: p, lab: PK_NAMES[pkCat(S.sc[p])], items: S.hole[p].map(c => cardIt(c)) }); }
    else if (seat >= 0 && S.hole[seat]) zones.push({ id: 'hand', lab: S.fold[seat] ? 'Your cards (folded)' : 'Your two cards', cls: 'hand', items: S.hole[seat].map(c => cardIt(c)) });
    return { k: 'table', zones, acts: mine ? cbActs(S, seat) : [], msg: '', info: 'Make the best five-card hand from your two cards and the five on the table.' + (S.cfg.low ? ' The WORST hand wins!' : '') + ' Bets are one fixed size; there are no raises.' };
  },
  bot(S, seat, o, rnd, lv) {
    const st = thStrength(S, seat) + (rnd() - 0.5) * (lv <= 1 ? 0.5 : 0.1);
    if (S.bet) return st > (lv >= 3 ? 0.4 : lv === 2 ? 0.34 : 0.2) || (lv >= 3 && rnd() < 0.07) ? 'call' : 'fold';
    return (st > 0.58 && rnd() < 0.85) || (lv >= 3 && rnd() < 0.08) || (lv <= 1 && rnd() < 0.2) ? 'bet' : 'check';
  }
};
arcType({
  id: 'th', n: "Hold'em Table", e: '♠️', g: 'Casino', m: 't', pl: [2, 6], fill: 4, T: 4, cas: 1, sx: 500, d: "Texas Hold'em poker with simple fixed bets: two cards for you, five for the table. Make the best hand and take the pot!",
  rs: [["Texas Hold'em", {}], ['Quick Hold\'em · bets on the flop and river', { br: [1, 3] }], ['Big Bets · bets of two', { unit: 2 }], ['Short Deck · 6 to Ace', { rk: 6 }], ['Lowball Hold\'em · the worst hand wins', { low: 1 }], ['Flop Fight · one round of betting', { br: [1] }], ['Joker Hold\'em · one wild joker', { joker: 1 }], ['Free Flow · bets on the turn and river only', { br: [2, 3] }]]
}, ARC_TH);

/* ---------- ENGINE: Blackjack (everybody plays against the dealer) ---------- */
function bjVal(cs) { let t = 0, a = 0; for (const c of cs) { const r = cdRank(c); if (r === 'A') { a++; t += 11; } else t += 'JQK'.includes(r) || r === '10' ? 10 : Number(r); } while (t > 21 && a > 0) { t -= 10; a--; } return { t, soft: a > 0 }; }
const bjUp = c => { const r = cdRank(c); return r === 'A' ? 11 : 'JQK'.includes(r) || r === '10' ? 10 : Number(r); };
function bjCard(S, rnd) { if (S.shoe.length < 1) S.shoe = arcShuffle([].concat(...Array.from({ length: S.cfg.decks }, () => cdDeck())), rnd); return S.shoe.pop(); }
function bjNext(S, from, rnd) {
  for (let p = from; p < S.np; p++) if (S.st[p] === 0) { S.turn = p; return; }
  S.turn = -1; S.reveal = true;
  if (S.st.some(x => x === 1 || x === 5 || x === 3)) { for (;;) { const v = bjVal(S.d); if (v.t < 17 || (v.t === 17 && v.soft && S.cfg.h17)) S.d.push(bjCard(S, rnd)); else break; } }
  bjSettle(S);
}
function bjNet(S, p) {
  const h = S.h[p], v = bjVal(h).t, dv = bjVal(S.d).t, dbj = S.d.length === 2 && dv === 21, mult = S.dbl[p] ? 2 : 1;
  if (S.st[p] === 4) return -0.5;
  if (S.st[p] === 3) return dbj ? 0 : S.cfg.bj;
  if (dbj) return -mult;
  if (v > 21) return -mult;
  if (S.cfg.sevens && h.length === 3 && h.every(c => cdRank(c) === '7')) return 2;
  if (S.st[p] === 5) return 1;
  if (dv > 21) return mult;
  return v > dv ? mult : v < dv ? -mult : 0;
}
function bjSettle(S) {
  S.reveal = true; const net = arcSeats(S.np, p => bjNet(S, p)), dv = bjVal(S.d).t;
  const pl = net.map(x => (x > 0 ? 1 : x === 0 ? 0 : 2)), win = arcSeats(S.np, p => p).filter(p => net[p] > 0);
  S.res = { w: win.length ? win : (net.some(x => x === 0) ? -1 : []), net, pl, why: dv > 21 ? `The dealer went bust with ${dv}` : `The dealer has ${dv}` + (S.d.length === 2 && dv === 21 ? ' (blackjack)' : '') };
}
const ARC_BJ = {
  mu: () => 2,
  init(o, np, rnd) {
    const [, decks, bj, h17, charlie, sur, ddAny, sevens] = o.R, cfg = { decks, bj, h17, charlie, sur, ddAny, sevens };
    const S = { np, cfg, shoe: arcShuffle([].concat(...Array.from({ length: decks }, () => cdDeck())), rnd), h: arcSeats(np, () => []), d: [], st: arcSeats(np, () => 0), dbl: arcSeats(np, () => false), turn: 0, need: null, reveal: false, res: null, log: [] };
    for (let k = 0; k < 2; k++) { for (let p = 0; p < np; p++) S.h[p].push(bjCard(S, rnd)); S.d.push(bjCard(S, rnd)); }
    for (let p = 0; p < np; p++) if (bjVal(S.h[p]).t === 21) S.st[p] = 3;
    if (bjVal(S.d).t === 21) { S.reveal = true; bjSettle(S); return S; }
    bjNext(S, 0, rnd); return S;
  },
  mv(S, seat, m, o, rnd) {
    S.log = []; const h = S.h[seat];
    if (m === 'stand') { S.st[seat] = 1; S.log.push('stand'); }
    else if (m === 'hit') {
      h.push(bjCard(S, rnd)); const v = bjVal(h).t; S.log.push('hit');
      if (v > 21) { S.st[seat] = 2; S.log.push('bust'); } else if (v === 21) S.st[seat] = 1; else if (S.cfg.charlie && h.length >= 5) { S.st[seat] = 5; S.log.push('five-card charlie'); } else return null;
    }
    else if (m === 'double') {
      if (!(h.length === 2 || S.cfg.ddAny) || S.dbl[seat]) return 'You can only double on your first two cards.';
      h.push(bjCard(S, rnd)); S.dbl[seat] = true; S.log.push('double');
      S.st[seat] = bjVal(h).t > 21 ? 2 : 1;
    }
    else if (m === 'sur') { if (!S.cfg.sur || h.length !== 2) return 'You cannot surrender now.'; S.st[seat] = 4; S.log.push('surrender'); }
    else return 'Hit, stand, double or surrender.';
    bjNext(S, seat + 1, rnd); return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat, dv = bjVal(S.d);
    const stTxt = ['', ' · stands', ' · BUST', ' · BLACKJACK!', ' · surrendered', ' · five-card charlie'];
    const zones = [{ id: 'dealer', lab: 'Dealer · ' + (S.reveal ? dv.t + (dv.t > 21 ? ' BUST' : '') : bjUp(S.d[0])), items: S.d.map((c, i) => (i === 1 && !S.reveal ? BACK : cardIt(c))) }];
    for (let p = 0; p < S.np; p++) { const v = bjVal(S.h[p]); zones.push({ id: 'p' + p, who: p, cls: !S.res && S.turn === p ? 'turn' : '', lab: v.t + (v.soft && v.t < 21 ? ' (soft)' : '') + (S.dbl[p] ? ' · doubled' : '') + stTxt[S.st[p]], items: S.h[p].map(c => cardIt(c)) }); }
    const acts = [];
    if (mine) { acts.push({ l: '👆 Hit', a: 'hit' }, { l: '✋ Stand', a: 'stand' }); if (S.h[seat].length === 2 || S.cfg.ddAny) acts.push({ l: '✖️2 Double', a: 'double' }); if (S.cfg.sur && S.h[seat].length === 2) acts.push({ l: '🏳️ Surrender', a: 'sur' }); }
    const c = S.cfg;
    return { k: 'table', zones, acts, msg: '', info: `Get closer to 21 than the dealer without going over. Blackjack pays ${c.bj === 1.5 ? '3 to 2' : c.bj === 2 ? '2 to 1' : c.bj + ' to 1'}. Dealer ${c.h17 ? 'hits' : 'stands on'} soft 17.` + (c.charlie ? ' Five cards without busting win.' : '') + (c.sevens ? ' Three 7s pay double.' : '') + (c.sur ? ' You may surrender for half back.' : '') };
  },
  bot(S, seat, o, rnd, lv) {
    const h = S.h[seat], v = bjVal(h), up = bjUp(S.d[0]), canD = (h.length === 2 || S.cfg.ddAny) && lv >= 2;
    if (lv <= 1) return v.t < 13 + Math.floor(rnd() * 4) ? 'hit' : 'stand';
    if (S.cfg.sur && lv >= 3 && h.length === 2 && !v.soft && v.t === 16 && up >= 9) return 'sur';
    if (!v.soft) {
      if (v.t <= 8) return 'hit'; if (v.t === 9) return canD && up >= 3 && up <= 6 ? 'double' : 'hit';
      if (v.t === 10) return canD && up <= 9 ? 'double' : 'hit'; if (v.t === 11) return canD && up <= 10 ? 'double' : 'hit';
      if (v.t === 12) return up >= 4 && up <= 6 ? 'stand' : 'hit'; if (v.t <= 16) return up <= 6 ? 'stand' : 'hit'; return 'stand';
    }
    if (v.t <= 17) return canD && v.t >= 15 && up >= 4 && up <= 6 ? 'double' : 'hit';
    if (v.t === 18) return up >= 9 ? 'hit' : 'stand'; return 'stand';
  }
};
arcType({
  id: 'bj', n: 'Blackjack Table', e: '🂡', g: 'Casino', m: 't', pl: [1, 5], fill: 3, T: 4, cas: 1, bank: 1, sx: 1000, d: 'Beat the dealer to 21! Hit, stand, double down — and watch your friends play their hands at the same table.',
  rs: [['Classic · blackjack pays 3 to 2', 6, 1.5, 0, 0, 0, 0, 0], ['Dealer Hits Soft 17', 6, 1.5, 1, 0, 0, 0, 0], ['Single Deck', 1, 1.5, 0, 0, 0, 0, 0], ['Eight-Deck Shoe', 8, 1.5, 0, 0, 0, 0, 0], ['Late Surrender · give up for half back', 6, 1.5, 0, 0, 1, 0, 0], ['Five-Card Charlie', 6, 1.5, 0, 1, 0, 0, 0], ['Lucky Sevens · 7-7-7 pays double', 6, 1.5, 0, 0, 0, 0, 1], ['Double Any Time', 6, 1.5, 0, 0, 0, 1, 0]]
}, ARC_BJ);
/* ---------- ENGINE: Roulette (everybody bets on the same wheel; each spin risks one stake) ---------- */
const RO_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]), RO_RED12 = new Set([1, 3, 5, 7, 9, 12]);
const roColor = (S, n) => (n === 0 || n > S.N ? 'G' : (S.N === 12 ? RO_RED12 : RO_RED).has(n) ? 'R' : 'K');
const roName = (S, n) => (n > S.N ? '00' : String(n));
const RO_KINDS = { red: ['🔴 Red', 1], black: ['⚫ Black', 1], odd: ['Odd', 1], even: ['Even', 1], low: ['Low half', 1], high: ['High half', 1], third1: ['1st third', 2], third2: ['2nd third', 2], third3: ['3rd third', 2] };
function roWins(S, b, n) {   // does the bet [kind, number] win when the ball lands on n?
  if (n === 0 || n > S.N) return false;
  const k = b[0], c = roColor(S, n), t = S.N / 3;
  if (k === 'red') return c === 'R'; if (k === 'black') return c === 'K';
  if (k === 'odd') return n % 2 === 1; if (k === 'even') return n % 2 === 0;
  if (k === 'low') return n <= S.N / 2; if (k === 'high') return n > S.N / 2;
  if (k === 'third1') return n <= t; if (k === 'third2') return n > t && n <= 2 * t; if (k === 'third3') return n > 2 * t;
  return false;
}
function roBetNet(S, b, n) {
  if (b[0] === 'num') return n === b[1] ? S.N - 1 : -1;
  const pay = RO_KINDS[b[0]][1];
  if (roWins(S, b, n)) return pay;
  if (S.partage && pay === 1 && (n === 0 || n > S.N)) return -0.5;
  return -1;
}
const roLabel = (S, b) => (b[0] === 'num' ? 'number ' + roName(S, b[1]) : RO_KINDS[b[0]][0]);
const ARC_RO = {
  mu: o => o.R[1],
  init(o, np, rnd) {
    const [, spins, N, zeros, partage] = o.R;
    return { np, spins, N, zeros, partage, spin: 0, bets: arcSeats(np, () => null), tot: arcSeats(np, () => 0), hist: [], last: null, turn: -1, need: arcSeats(np, p => p), res: null, log: [] };
  },
  mv(S, seat, m, o, rnd) {
    S.log = [];
    if (!Array.isArray(m) || m[0] !== 'bet') return 'Place a bet.';
    if (S.bets[seat]) return 'You already bet.';
    const k = m[1];
    if (k === 'num') { const n = m[2]; if (!Number.isInteger(n) || n < 0 || n > S.N + (S.zeros === 2 ? 1 : 0)) return 'Pick a number on the wheel.'; S.bets[seat] = ['num', n]; }
    else if (RO_KINDS[k]) S.bets[seat] = [k];
    else return 'Pick a bet.';
    S.need = S.need.filter(p => p !== seat);
    if (S.need.length) return null;
    const n = Math.floor(rnd() * (S.N + S.zeros));   // 0..N, and N+1 = the double zero
    const nets = S.bets.map(b => roBetNet(S, b, n));
    nets.forEach((v, p) => { S.tot[p] += v; });
    S.last = { n, bets: S.bets.map(b => roLabel(S, b)), nets }; S.hist.push(n); S.spin += 1; S.log.push(`The ball landed on ${roName(S, n)}`);
    if (S.spin >= S.spins) {
      const win = arcSeats(S.np, p => p).filter(p => S.tot[p] > 0);
      S.res = { w: win.length ? win : (S.tot.some(v => v === 0) ? -1 : []), net: S.tot.slice(), pl: S.tot.map(v => (v > 0 ? 1 : v === 0 ? 0 : 2)), why: 'After ' + S.spins + ' spin' + (S.spins > 1 ? 's' : '') };
      return null;
    }
    S.bets = arcSeats(S.np, () => null); S.need = arcSeats(S.np, p => p);
    return null;
  },
  ui(S, seat) {
    const can = !S.res && seat >= 0 && S.need && S.need.includes(seat);
    const zones = [{ id: 'wheel', lab: `Spin ${Math.min(S.spin + (S.res ? 0 : 1), S.spins)} of ${S.spins}`, items: S.hist.slice(-8).map(n => ({ t: 't', v: roName(S, n), col: roColor(S, n), big: n === S.last.n ? 1 : 0 })).concat(S.hist.length ? [] : [{ t: 't', v: '🎡', big: 1 }]) },
      { id: 'opp', lab: 'The table', items: arcSeats(S.np, p => ({ t: 't', v: (S.last ? S.last.bets[p] + ' · ' + (S.last.nets[p] > 0 ? '+' : '') + S.last.nets[p] : '') + (S.last ? ' · total ' : 'total ') + (S.tot[p] > 0 ? '+' : '') + S.tot[p] + (!S.res && S.need && S.need.includes(p) ? ' · choosing…' : ''), who: p, cls: !S.res && S.need && S.need.includes(p) ? 'turn' : '' })) }];
    const acts = can ? Object.keys(RO_KINDS).map(k => ({ l: RO_KINDS[k][0] + (RO_KINDS[k][1] > 1 ? ' · pays 2:1' : ''), a: ['bet', k] })).concat([{ l: `🎯 A number · pays ${S.N - 1}:1`, a: ['bet', 'num'], pk: { t: 'num', min: 0, max: S.N + (S.zeros === 2 ? 1 : 0), zz: S.zeros === 2 ? S.N + 1 : 0 } }]) : [];
    return { k: 'table', zones, acts, msg: S.bets[seat] ? 'Your bet is in — waiting for the others…' : '', info: `Everybody bets on the same ball. One stake rides on every spin.${S.zeros === 2 ? ' This wheel has a double zero.' : ''}${S.partage ? ' When the ball lands on zero, even-money bets only lose half.' : ''}` };
  },
  bot(S, seat, o, rnd, lv) {
    if (rnd() < (lv >= 2 ? 0.12 : 0.3)) return ['bet', 'num', Math.floor(rnd() * (S.N + 1))];
    const ks = Object.keys(RO_KINDS); return ['bet', rnd() < 0.7 ? ks[Math.floor(rnd() * 6)] : ks[Math.floor(rnd() * ks.length)]];
  }
};
arcType({
  id: 'ro', n: 'Roulette Wheel', e: '🎡', g: 'Casino', m: 't', pl: [1, 6], fill: 1, T: 4, cas: 1, bank: 1, sx: 100, d: 'Place your bets and watch the wheel spin! Red or black, odd or even, or a lucky number.',
  rs: [['Single Spin', 1, 36, 1, 0], ['Three Spins', 3, 36, 1, 0], ['Five Spins', 5, 36, 1, 0], ['American Wheel · double zero', 3, 36, 2, 0], ['Mini Wheel · numbers 0 to 12', 3, 12, 1, 0], ['La Partage · half back on zero', 3, 36, 1, 1], ['Mini Single Spin', 1, 12, 1, 0], ['Marathon · seven spins', 7, 36, 1, 0]]
}, ARC_RO);

/* ---------- ENGINE: Slot Duel (spin the reels, hold what you like, best result takes the pot) ---------- */
const SD_SETS = [['🍒', '🍋', '🍊', '🍇', '🔔', '⭐', '7️⃣'], ['🔹', '🟢', '🟡', '🔶', '🔴', '💎', '👑'], ['🍀', '🎲', '🃏', '🔔', '💰', '🌟', '7️⃣'], ['🌑', '🌙', '☄️', '🪐', '🚀', '🛸', '👽']];
function sdScore(rs) {
  const cnt = {}; for (const v of rs) cnt[v] = (cnt[v] || 0) + 1;
  const g = Object.keys(cnt).map(Number).sort((a, b) => cnt[b] - cnt[a] || b - a);
  return cnt[g[0]] * 100000 + (g[1] !== undefined ? cnt[g[1]] : 0) * 10000 + (g[0] + 1) * 100 + (g[1] !== undefined ? g[1] + 1 : 0);
}
function sdName(rs, sc) { const n = Math.floor(sc / 100000), two = Math.floor(sc / 10000) % 10; return n === rs.length ? '💥 JACKPOT!' : n >= 3 ? n + ' of a kind' : n === 2 && two === 2 ? 'Two pairs' : n === 2 ? 'A pair' : 'Nothing yet'; }
function sdEndTurn(S) {
  const sc = sdScore(S.reels[S.turn]); S.rs[S.rd][S.turn] = sc; S.tot[S.turn] += sc;
  S.step = 0; S.left = S.cfg.respins;
  if (S.turn + 1 < S.np) { S.turn += 1; return; }
  S.rd += 1; if (S.rd >= S.cfg.rounds) return sdShow(S);
  S.rs.push(arcSeats(S.np, () => 0)); S.reels = arcSeats(S.np, () => []); S.turn = 0;
}
function sdShow(S) {
  const best = Math.max(...S.tot), win = arcSeats(S.np, p => p).filter(p => S.tot[p] === best);
  S.res = { w: win.length === 1 ? win[0] : win, net: arcSeats(S.np, p => (win.includes(p) ? S.np / win.length : 0) - 1), why: 'Best spin' };
}
const ARC_SD = {
  mu: () => 1,
  init(o, np, rnd) {
    const [, reels, respins, set, rounds] = o.R;
    return { np, cfg: { reels, respins, set, rounds }, sym: SD_SETS[set], reels: arcSeats(np, () => []), rs: [arcSeats(np, () => 0)], tot: arcSeats(np, () => 0), rd: 0, step: 0, left: respins, turn: 0, need: null, res: null, log: [] };
  },
  mv(S, seat, m, o, rnd) {
    S.log = []; const c = S.cfg, spin = () => Math.floor(rnd() * 7);
    if (S.step === 0) {
      if (m !== 'spin') return 'Spin the reels!';
      S.reels[seat] = Array.from({ length: c.reels }, spin); S.step = 1; S.log.push('spin');
      if (!S.left) sdEndTurn(S); return null;
    }
    if (m === 'keep') { sdEndTurn(S); return null; }
    if (!Array.isArray(m) || m[0] !== 're' || !Array.isArray(m[1])) return 'Pick the reels to spin again, or keep.';
    const idx = [...new Set(m[1])].filter(i => Number.isInteger(i) && i >= 0 && i < c.reels);
    if (!idx.length) return 'Pick at least one reel, or keep.';
    for (const i of idx) S.reels[seat][i] = spin();
    S.left -= 1; S.log.push('respin ' + idx.length);
    if (S.left <= 0) sdEndTurn(S);
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat;
    const zones = arcSeats(S.np, p => { const rs = S.reels[p]; return { id: 'r' + p, who: p, cls: !S.res && S.turn === p ? 'turn' : '', lab: (rs.length ? sdName(rs, sdScore(rs)) : 'waiting') + (S.cfg.rounds > 1 ? ` · total ${Math.round(S.tot[p] / 1000)} pts` : ''), items: rs.length ? rs.map(v => ({ t: 't', v: S.sym[v], big: 1, sel: mine && p === seat && S.step === 1 && S.left > 0 ? 1 : 0 })) : arcSeats(S.cfg.reels, () => ({ t: 't', v: '❔', big: 1 })), ms: mine && p === seat && S.step === 1 && S.left > 0 ? { max: S.cfg.reels, l: '🎰 Spin the selected reels', a: 're', none: '✋ Keep these', na: 'keep' } : null }; });
    return { k: 'table', zones, acts: mine && S.step === 0 ? [{ l: '🎰 SPIN!', a: 'spin' }] : [], msg: mine && S.step === 1 ? `Tap reels to spin them again (${S.left} left) or keep what you have.` : '', info: `Match symbols! ${S.cfg.reels} reels, ${S.cfg.respins ? S.cfg.respins + ' respin' + (S.cfg.respins > 1 ? 's' : '') + ' to hold-and-spin' : 'one spin'}${S.cfg.rounds > 1 ? ', ' + S.cfg.rounds + ' rounds' : ''}. The best result wins the pot.` };
  },
  bot(S, seat, o, rnd, lv) {
    if (S.step === 0) return 'spin';
    const rs = S.reels[seat], cnt = {}; rs.forEach(v => { cnt[v] = (cnt[v] || 0) + 1; });
    const top = Object.keys(cnt).map(Number).sort((a, b) => cnt[b] - cnt[a] || b - a)[0];
    if (lv <= 1) return rnd() < 0.5 ? 'keep' : ['re', [Math.floor(rnd() * rs.length)]];
    const re = rs.map((v, i) => i).filter(i => rs[i] !== top && !(lv >= 3 && cnt[top] === 1 && rs[i] >= 5));
    return re.length && cnt[top] < rs.length ? ['re', re] : 'keep';
  }
};
arcType({
  id: 'sd', n: 'Slot Duel', e: '🎰', g: 'Casino', m: 't', pl: [2, 4], fill: 3, T: 4, cas: 1, sx: 500, d: 'Everybody spins the same kind of slot machine — hold the reels you like and spin the rest. The best result wins the pot!',
  rs: [['Fruit Machine · 3 reels, 1 respin', 3, 1, 0, 1], ['Gem Machine · 3 reels, 2 respins', 3, 2, 1, 1], ['Lucky Sevens · 4 reels, 1 respin', 4, 1, 2, 1], ['Space Slots · 5 reels, 2 respins', 5, 2, 3, 1], ['Best of Three · 3 rounds', 3, 1, 0, 3], ['One Spin Only · pure luck', 3, 0, 1, 1], ['Mega Reels · 5 reels, 3 rounds', 5, 1, 2, 3], ['Jackpot Hunt · 4 reels, 2 respins', 4, 2, 3, 1]]
}, ARC_SD);

/* ---------- ENGINE: Dice Duel (poker dice and more) ---------- */
const DD_NAMES = ['High dice', 'A pair', 'Two pairs', 'Three of a kind', 'A straight', 'A full house', 'Four of a kind', 'FIVE OF A KIND'];
function ddScore(ds, mode, wild) {
  if (mode === 'sum' || mode === 'low') return ds.reduce((a, b) => a + b, 0);
  const ones = wild ? ds.filter(d => d === 1).length : 0, rest = wild ? ds.filter(d => d !== 1) : ds.slice(), cnt = {};
  for (const d of rest) cnt[d] = (cnt[d] || 0) + 1;
  let g = Object.keys(cnt).map(Number).sort((a, b) => cnt[b] - cnt[a] || b - a), sh = g.map(v => cnt[v]);
  if (!sh.length) { sh = [ones]; g = [6]; } else sh[0] += ones;
  const s = sh.join('');
  let cat = s === '5' ? 7 : s === '41' ? 6 : s === '32' ? 5 : s === '311' ? 3 : s === '221' ? 2 : s === '2111' ? 1 : 0, top = 0;
  const win = [[1, 5], [2, 6]];
  if (cat < 4 && ds.length === 5 && (new Set(rest)).size === rest.length) { for (const [a, b] of win) if (rest.every(d => d >= a && d <= b)) { cat = 4; top = b; } }
  let sc = cat; for (let i = 0; i < 5; i++) sc = sc * 7 + (cat === 4 ? (i === 0 ? top : 0) : (g[i] || 0));
  return sc;
}
const ddName = (S, ds) => { if (S.cfg.mode === 'sum' || S.cfg.mode === 'low') return 'Total ' + ds.reduce((a, b) => a + b, 0); return DD_NAMES[Math.floor(ddScore(ds, 'poker', S.cfg.wild) / 7 ** 5)]; };
function ddEndTurn(S) {
  S.step = 0; S.left = S.cfg.rr;
  if (S.turn + 1 < S.np) { S.turn += 1; return; }
  const sc = S.dice.map(ds => ddScore(ds, S.cfg.mode, S.cfg.wild)), best = S.cfg.mode === 'low' ? Math.min(...sc) : Math.max(...sc), win = arcSeats(S.np, p => p).filter(p => sc[p] === best);
  S.sc = sc; S.show = true;
  const pot = S.np; S.res = { w: win.length === 1 ? win[0] : win, net: arcSeats(S.np, p => (win.includes(p) ? pot / win.length : 0) - 1), why: 'Best throw: ' + ddName(S, S.dice[win[0]]).toLowerCase() };
}
const ARC_DD = {
  mu: () => 1,
  init(o, np, rnd) {
    const [, nd, rr, mode, wild] = o.R;
    return { np, cfg: { nd, rr, mode, wild }, dice: arcSeats(np, () => []), step: 0, left: rr, turn: 0, need: null, show: false, sc: null, res: null, log: [] };
  },
  mv(S, seat, m, o, rnd) {
    S.log = []; const c = S.cfg, roll = () => 1 + Math.floor(rnd() * 6);
    if (S.step === 0) { if (m !== 'roll') return 'Roll the dice!'; S.dice[seat] = Array.from({ length: c.nd }, roll); S.step = 1; S.log.push('roll'); if (!S.left) ddEndTurn(S); return null; }
    if (m === 'keep') { ddEndTurn(S); return null; }
    if (!Array.isArray(m) || m[0] !== 're' || !Array.isArray(m[1])) return 'Pick the dice to roll again, or keep.';
    const idx = [...new Set(m[1])].filter(i => Number.isInteger(i) && i >= 0 && i < c.nd);
    if (!idx.length) return 'Pick at least one die, or keep.';
    for (const i of idx) S.dice[seat][i] = roll();
    S.left -= 1; S.log.push('reroll ' + idx.length);
    if (S.left <= 0) ddEndTurn(S);
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat;
    const zones = arcSeats(S.np, p => { const ds = S.dice[p], can = mine && p === seat && S.step === 1 && S.left > 0; return { id: 'd' + p, who: p, cls: !S.res && S.turn === p ? 'turn' : '', lab: ds.length ? ddName(S, ds) : 'waiting', items: ds.length ? ds.map(v => ({ t: 'd', v, sel: can ? 1 : 0 })) : arcSeats(S.cfg.nd, () => ({ t: 't', v: '❔', big: 1 })), ms: can ? { max: S.cfg.nd, l: '🎲 Roll the selected dice', a: 're', none: '✋ Keep these', na: 'keep' } : null }; });
    const m = S.cfg.mode;
    return { k: 'table', zones, acts: mine && S.step === 0 ? [{ l: '🎲 ROLL!', a: 'roll' }] : [], msg: mine && S.step === 1 ? `Tap dice to roll them again (${S.left} left) or keep.` : '', info: (m === 'poker' ? 'Poker dice: five of a kind beats four of a kind, a full house, a straight, three, two pairs and a pair.' : m === 'sum' ? 'The highest total wins.' : 'The LOWEST total wins.') + (S.cfg.wild ? ' Ones are wild!' : '') + ` ${S.cfg.rr ? S.cfg.rr + ' reroll' + (S.cfg.rr > 1 ? 's' : '') : 'No rerolls'}.` };
  },
  bot(S, seat, o, rnd, lv) {
    if (S.step === 0) return 'roll';
    const ds = S.dice[seat], m = S.cfg.mode;
    if (lv <= 1) return rnd() < 0.4 ? 'keep' : ['re', ds.map((v, i) => i).filter(() => rnd() < 0.5).concat(rnd() < 0.5 ? [0] : [1]).filter((v, i, a) => a.indexOf(v) === i && v < ds.length)];
    if (m === 'sum') { const re = ds.map((v, i) => i).filter(i => ds[i] <= 3); return re.length ? ['re', re] : 'keep'; }
    if (m === 'low') { const re = ds.map((v, i) => i).filter(i => ds[i] >= 4); return re.length ? ['re', re] : 'keep'; }
    const cnt = {}; ds.forEach(v => { cnt[v] = (cnt[v] || 0) + 1; });
    const cat = Math.floor(ddScore(ds, 'poker', S.cfg.wild) / 7 ** 5), idx = ds.map((v, i) => i), w1 = i => S.cfg.wild && ds[i] === 1;
    if (cat >= 4) return 'keep';
    if (cat === 2) { const re = idx.filter(i => cnt[ds[i]] === 1); return re.length ? ['re', re] : 'keep'; }   // two pairs: roll the odd die
    const faces = Object.keys(cnt).map(Number).filter(v => !(S.cfg.wild && v === 1)).sort((a, b) => cnt[b] - cnt[a] || b - a), keepFace = faces[0];
    if (!keepFace) return 'keep';
    if (cnt[keepFace] === 1) { const re = idx.filter(i => ds[i] < 5 && !w1(i)); return re.length ? ['re', re] : 'keep'; }
    const re = idx.filter(i => ds[i] !== keepFace && !w1(i));
    return re.length ? ['re', re] : 'keep';
  }
};
arcType({
  id: 'dd', n: 'Dice Duel', e: '🎲', g: 'Casino', m: 't', pl: [2, 5], fill: 3, T: 4, cas: 1, sx: 1000, d: 'Roll the dice, keep the good ones, roll again. Best throw takes the pot!',
  rs: [['Poker Dice · 2 rerolls', 5, 2, 'poker', 0], ['Poker Dice · 1 reroll', 5, 1, 'poker', 0], ['Wild Ones · 1s are wild', 5, 2, 'poker', 1], ['High Roller · highest total, 5 dice', 5, 2, 'sum', 0], ['Lowest Wins · lowest total', 5, 2, 'low', 0], ['Three Dice Showdown · highest total', 3, 2, 'sum', 0], ['One Throw · no rerolls', 5, 0, 'poker', 0], ['Low Roller · lowest total, 1 reroll', 5, 1, 'low', 0]]
}, ARC_DD);

/* ---------- ENGINE: Coin Flip Showdown (call it in the air) ---------- */
const ARC_CF = {
  mu: () => 1,
  init(o, np, rnd) {
    const [, target, mode] = o.R;
    return { np, target, mode, pts: arcSeats(np, () => 0), streak: arcSeats(np, () => 0), alive: arcSeats(np, () => true), pk: arcSeats(np, () => null), hist: [], last: null, turn: -1, need: arcSeats(np, p => p), res: null, log: [] };
  },
  mv(S, seat, m, o, rnd) {
    S.log = []; const max = S.mode === 'two' ? 2 : 1;
    if (!Number.isInteger(m) || m < 0 || m > max) return S.mode === 'two' ? 'Pick 0, 1 or 2 heads.' : 'Pick heads or tails.';
    if (S.pk[seat] !== null) return 'You already picked.';
    S.pk[seat] = m; S.need = S.need.filter(p => p !== seat);
    if (S.need.length) return null;
    const coin = S.mode === 'two' ? (rnd() < 0.5 ? 1 : 0) + (rnd() < 0.5 ? 1 : 0) : (rnd() < 0.5 ? 0 : 1);   // 0 = heads ... (two coins: how many heads)
    const right = arcSeats(S.np, p => p).filter(p => S.alive[p] && S.pk[p] === coin);
    S.last = { coin, pk: S.pk.slice(), right }; S.hist.push(coin);
    for (let p = 0; p < S.np; p++) { if (!S.alive[p]) continue; if (right.includes(p)) { S.pts[p] += 1; S.streak[p] += 1; } else S.streak[p] = 0; }
    if (S.mode === 'sudden') { if (right.length) for (let p = 0; p < S.np; p++) if (S.alive[p] && !right.includes(p)) S.alive[p] = false; }
    const live = arcSeats(S.np, p => p).filter(p => S.alive[p]);
    let win = [];
    if (S.mode === 'sudden') { if (live.length === 1) win = live; }
    else if (S.mode === 'streak') win = live.filter(p => S.streak[p] >= S.target);
    else win = live.filter(p => S.pts[p] >= S.target);
    if (win.length) { S.res = { w: win.length === 1 ? win[0] : win, net: arcSeats(S.np, p => (win.includes(p) ? S.np / win.length : 0) - 1), why: S.mode === 'sudden' ? 'The last one standing' : S.mode === 'streak' ? 'A hot streak' : S.target + ' right calls' }; return null; }
    S.pk = arcSeats(S.np, () => null); S.need = live;
    return null;
  },
  ui(S, seat) {
    const can = !S.res && seat >= 0 && S.need && S.need.includes(seat);
    const face = c => (S.mode === 'two' ? c + ' 🟡' : c === 0 ? 'Heads' : 'Tails');
    const zones = [{ id: 'coin', lab: 'The coin', items: S.hist.slice(-6).map((c, i, a) => ({ t: 't', v: S.mode === 'two' ? '🪙×' + c : c === 0 ? '🪙H' : '🪙T', big: i === a.length - 1 ? 1 : 0 })).concat(S.hist.length ? [] : [{ t: 't', v: '🪙', big: 1 }]) },
      { id: 'opp', lab: S.mode === 'sudden' ? 'Players left' : S.mode === 'streak' ? `Streaks (first to ${S.target} in a row)` : `Points (first to ${S.target})`, items: arcSeats(S.np, p => ({ t: 't', v: !S.alive[p] ? '💥 out' : (S.mode === 'streak' ? S.streak[p] + ' in a row' : S.pts[p] + ' pts') + (S.last ? (S.last.right.includes(p) ? ' ✅' : ' ❌') : '') + (!S.res && S.need && S.need.includes(p) ? ' · choosing…' : ''), who: p, cls: (!S.res && S.need && S.need.includes(p) ? 'turn' : '') + (S.alive[p] ? '' : ' dim') })) }];
    const acts = can ? (S.mode === 'two' ? [0, 1, 2].map(n => ({ l: n + ' heads', a: n })) : [{ l: '🪙 Heads', a: 0 }, { l: '🪙 Tails', a: 1 }]) : [];
    return { k: 'table', zones, acts, msg: S.pk[seat] !== null && S.pk[seat] !== undefined && !S.res && seat >= 0 ? 'You called it — waiting for the others…' : '', info: S.mode === 'sudden' ? 'Call the coin. If anybody is right, everyone who was wrong is out. Last player standing wins.' : S.mode === 'streak' ? `Call the coin. Get ${S.target} right in a row to win — one miss and your streak is gone.` : S.mode === 'two' ? `Two coins are flipped: guess how many land on heads. First to ${S.target} right calls wins.` : `Call the coin. First to ${S.target} right calls wins.` };
  },
  bot(S, seat, o, rnd) { return S.mode === 'two' ? [0, 1, 1, 2][Math.floor(rnd() * 4)] : (rnd() < 0.5 ? 0 : 1); }
};
arcType({
  id: 'cf', n: 'Coin Flip Showdown', e: '🪙', g: 'Casino', m: 't', pl: [2, 5], fill: 2, T: 4, cas: 1, sx: 1000, d: 'Call heads or tails! Pure luck, quick rounds and big nerves.',
  rs: [['First to 3', 3, 'std'], ['First to 5', 5, 'std'], ['First to 7', 7, 'std'], ['Sudden Death · a wrong call knocks you out', 0, 'sudden'], ['Streak Duel · 3 right in a row', 3, 'streak'], ['Two Coins · guess how many heads', 3, 'two'], ['Long Streak · 4 right in a row', 4, 'streak'], ['Two Coins Sprint · first to 2', 2, 'two']]
}, ARC_CF);

/* ---------- ENGINE: High-Low Showdown (will the next card be higher or lower?) ---------- */
const ARC_HL = {
  mu: () => 1,
  init(o, np, rnd) {
    const [, target, streak, ranks] = o.R, rk = ranks === 'face' ? ['J', 'Q', 'K', 'A', '10'] : ranks === 'short' ? CD_RANKS.slice(4) : CD_RANKS;
    const deck = arcShuffle(cdDeck(rk), rnd);
    return { np, target, streak, deck, cur: deck.pop(), pts: arcSeats(np, () => 0), run: arcSeats(np, () => 0), pk: arcSeats(np, () => null), last: null, turn: -1, need: arcSeats(np, p => p), res: null, log: [] };
  },
  mv(S, seat, m, o, rnd) {
    S.log = [];
    if (m !== 'hi' && m !== 'lo') return 'Pick higher or lower.';
    if (S.pk[seat] !== null) return 'You already picked.';
    S.pk[seat] = m; S.need = S.need.filter(p => p !== seat);
    if (S.need.length) return null;
    const nx = S.deck.pop(), a = PKV[cdRank(S.cur)], b = PKV[cdRank(nx)], dir = b > a ? 'hi' : b < a ? 'lo' : 'same';
    const right = arcSeats(S.np, p => p).filter(p => S.pk[p] === dir);
    S.last = { from: S.cur, to: nx, dir, pk: S.pk.slice(), right };
    for (let p = 0; p < S.np; p++) { if (dir === 'same') continue; if (right.includes(p)) { S.pts[p] += 1; S.run[p] += 1; } else S.run[p] = 0; }
    S.cur = nx;
    const goal = S.streak ? S.run : S.pts, win = arcSeats(S.np, p => p).filter(p => goal[p] >= S.target);
    const over = !S.deck.length;
    if (win.length || over) {
      const best = win.length ? win : (() => { const mx = Math.max(...S.pts); return arcSeats(S.np, p => p).filter(p => S.pts[p] === mx); })();
      S.res = { w: best.length === 1 ? best[0] : best, net: arcSeats(S.np, p => (best.includes(p) ? S.np / best.length : 0) - 1), why: win.length ? (S.streak ? S.target + ' right in a row' : S.target + ' right guesses') : 'The deck ran out' }; return null;
    }
    S.pk = arcSeats(S.np, () => null); S.need = arcSeats(S.np, p => p);
    return null;
  },
  ui(S, seat) {
    const can = !S.res && seat >= 0 && S.need && S.need.includes(seat);
    const zones = [{ id: 'pile', lab: 'The card', items: [cardIt(S.cur, { big: 1 })].concat(S.last ? [{ t: 't', v: S.last.dir === 'hi' ? '⬆️' : S.last.dir === 'lo' ? '⬇️' : '🟰', lab: 'last: ' + cdRank(S.last.from) + ' → ' + cdRank(S.last.to) }] : []).concat([{ t: 't', v: String(S.deck.length), lab: 'cards left' }]) },
      { id: 'opp', lab: S.streak ? `Streaks (first to ${S.target})` : `Points (first to ${S.target})`, items: arcSeats(S.np, p => ({ t: 't', v: (S.streak ? S.run[p] + ' in a row' : S.pts[p] + ' pts') + (S.last ? (S.last.dir === 'same' ? ' 🟰' : S.last.right.includes(p) ? ' ✅' : ' ❌') : '') + (!S.res && S.need && S.need.includes(p) ? ' · choosing…' : ''), who: p, cls: !S.res && S.need && S.need.includes(p) ? 'turn' : '' })) }];
    return { k: 'table', zones, acts: can ? [{ l: '⬆️ Higher', a: 'hi' }, { l: '⬇️ Lower', a: 'lo' }] : [], msg: seat >= 0 && S.pk[seat] && !S.res ? 'You picked — waiting for the others…' : '', info: 'Will the next card be higher or lower? Aces are high. Same card = nobody scores.' };
  },
  bot(S, seat, o, rnd, lv) {
    const a = PKV[cdRank(S.cur)];
    if (lv >= 3) { let hi = 0, lo = 0; for (const c of S.deck) { const v = PKV[cdRank(c)]; if (v > a) hi++; else if (v < a) lo++; } if (hi !== lo) return hi > lo ? 'hi' : 'lo'; }
    if (lv >= 2) return a <= 7 ? 'hi' : a >= 9 ? 'lo' : (rnd() < 0.5 ? 'hi' : 'lo');
    return rnd() < 0.5 ? 'hi' : 'lo';
  }
};
arcType({
  id: 'hl', n: 'High-Low Showdown', e: '🔼', g: 'Casino', m: 't', pl: [2, 5], fill: 3, T: 4, cas: 1, sx: 1000, d: 'A card is shown. Is the next one higher or lower? Everybody guesses at the same time!',
  rs: [['First to 5', 5, 0, 'full'], ['First to 7', 7, 0, 'full'], ['Quick · first to 3', 3, 0, 'full'], ['Streak · 3 right in a row', 3, 1, 'full'], ['Short Deck · 6 to Ace, first to 5', 5, 0, 'short'], ['Face Cards · 10 to Ace, first to 4', 4, 0, 'face'], ['Long Streak · 4 in a row', 4, 1, 'full'], ['Short Streak · 3 in a row, 6 to Ace', 3, 1, 'short']]
}, ARC_HL);

/* ---------- ENGINE: Liar's Dice (bluff, bid and call the liar) ---------- */
function ldRoll(S, rnd) { S.dice = arcSeats(S.np, p => (S.alive[p] ? Array.from({ length: S.n[p] }, () => 1 + Math.floor(rnd() * 6)) : [])); S.bid = null; }
const ldTotal = S => S.n.reduce((a, b, p) => a + (S.alive[p] ? b : 0), 0);
const ldCount = (S, f) => S.dice.reduce((a, ds) => a + ds.filter(v => v === f || (S.wild && v === 1 && f !== 1)).length, 0);
const ldNextAlive = (S, p) => { for (let k = 1; k <= S.np; k++) { const q = (p + k) % S.np; if (S.alive[q]) return q; } return p; };
function ldProb(S, seat, q, f) {   // the chance that at least q dice show f (counting my own dice)
  const mine = S.dice[seat].filter(v => v === f || (S.wild && v === 1 && f !== 1)).length, U = ldTotal(S) - S.n[seat], p = S.wild && f !== 1 ? 1 / 3 : 1 / 6, need = q - mine;
  if (need <= 0) return 1; if (need > U) return 0;
  let tot = 0; const bin = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; };
  for (let k = need; k <= U; k++) tot += bin(U, k) * p ** k * (1 - p) ** (U - k);
  return tot;
}
const ARC_LD = {
  mu: () => 1,
  init(o, np, rnd) {
    const [, dice, wild, exact] = o.R, S = { np, dice: [], n: arcSeats(np, () => dice), max: dice, wild, exact, alive: arcSeats(np, () => true), out: [], bid: null, reveal: null, turn: 0, need: null, res: null, log: [] };
    ldRoll(S, rnd); return S;
  },
  mv(S, seat, m, o, rnd) {
    S.log = []; S.reveal = null;
    if (Array.isArray(m) && m[0] === 'bid') {
      const q = m[1], f = m[2], T = ldTotal(S);
      if (!Number.isInteger(q) || !Number.isInteger(f) || f < 1 || f > 6 || q < 1 || q > T) return 'That is not a bid you can make.';
      if (S.bid && !(q > S.bid.q || (q === S.bid.q && f > S.bid.f))) return 'Bid more dice, or the same number of a higher face.';
      S.bid = { q, f, by: seat }; S.log.push(`bid ${q} × ${f}s`); S.turn = ldNextAlive(S, seat); return null;
    }
    if ((m === 'liar' || m === 'exact') && S.bid) {
      if (m === 'exact' && !S.exact) return 'There is no exact call in this game.';
      const b = S.bid, cnt = ldCount(S, b.f), reveal = { dice: S.dice.map(ds => ds.slice()), q: b.q, f: b.f, cnt, by: b.by, caller: seat, kind: m };
      let loser = -1, gain = -1;
      if (m === 'liar') loser = cnt >= b.q ? seat : b.by;
      else { if (cnt === b.q) gain = seat; else loser = seat; }
      if (gain >= 0) S.n[gain] = Math.min(S.max, S.n[gain] + 1);
      if (loser >= 0) { S.n[loser] -= 1; if (S.n[loser] <= 0) { S.alive[loser] = false; S.out.push(loser); } }
      reveal.loser = loser; reveal.gain = gain; S.reveal = reveal; S.log.push(m === 'liar' ? 'LIAR!' : 'Exactly!');
      const al = arcSeats(S.np, p => p).filter(p => S.alive[p]);
      if (al.length === 1) { S.res = { w: al[0], net: arcSeats(S.np, p => (p === al[0] ? S.np : 0) - 1), rank: [al[0]].concat(S.out.slice().reverse()), why: 'The last player with dice' }; return null; }
      const start = loser >= 0 ? (S.alive[loser] ? loser : ldNextAlive(S, loser)) : seat;
      ldRoll(S, rnd); S.turn = start; return null;
    }
    return S.bid ? 'Bid higher, or call the liar!' : 'Make the first bid.';
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat, T = ldTotal(S);
    const zones = [{ id: 'opp', lab: 'Players · dice left', items: arcSeats(S.np, p => ({ t: 't', v: S.alive[p] ? '🎲 × ' + S.n[p] : '💥 out', who: p, cls: (!S.res && S.turn === p ? 'turn' : '') + (S.alive[p] ? '' : ' dim') })) },
      { id: 'pile', lab: 'The bid', items: [S.bid ? { t: 't', v: `${S.bid.q} × ${S.bid.f}s`, big: 1, who: S.bid.by } : { t: 't', v: 'No bid yet', big: 0 }, { t: 't', v: String(T), lab: 'dice on the table' }].concat(S.bid ? [{ t: 'd', v: S.bid.f }] : []) }];
    if (S.reveal) { const r = S.reveal; zones.push({ id: 'rev', lab: `${r.kind === 'liar' ? 'LIAR!' : 'EXACT!'} The bid was ${r.q} × ${r.f}s — there ${r.cnt === 1 ? 'was' : 'were'} ${r.cnt}`, items: [].concat(...r.dice.map(ds => ds.map(v => ({ t: 'd', v, hl: v === r.f || (S.wild && v === 1 && r.f !== 1) ? 1 : 0 })).concat([{ t: 't', v: '|' }]))).slice(0, -1) }); }
    if (seat >= 0 && S.dice[seat] && S.alive[seat] && !S.res) zones.push({ id: 'hand', lab: 'Your dice (secret)', cls: 'hand', items: S.dice[seat].map(v => ({ t: 'd', v })) });
    const lo = S.bid ? S.bid.q : 1;
    const nb = S.bid ? (S.bid.f < 6 ? [S.bid.q, S.bid.f + 1] : [S.bid.q + 1, 1]) : [1, 1];   // the smallest bid that is allowed next: the buttons start on it
    const sel = mine ? { rows: [{ lab: 'How many', d: Math.max(0, Math.min(T - lo, nb[0] - lo)), o: Array.from({ length: Math.max(0, T - lo + 1) }, (_, i) => [String(lo + i), lo + i]) }, { lab: 'Which face', d: nb[1] - 1, o: [['⚀ 1', 1], ['⚁ 2', 2], ['⚂ 3', 3], ['⚃ 4', 4], ['⚄ 5', 5], ['⚅ 6', 6]] }], go: '📣 BID', pre: ['bid'] } : null;
    const acts = mine && S.bid ? [{ l: '🤥 LIAR!', a: 'liar' }].concat(S.exact ? [{ l: '🎯 Exactly!', a: 'exact' }] : []) : [];
    return { k: 'table', zones, sel, acts, msg: mine ? (S.bid ? `Bid higher than ${S.bid.q} × ${S.bid.f}s — or call the liar.` : 'You start! Bid how many dice of one face are on the whole table.') : '', info: `Everybody has secret dice. Bid how many dice of one face the whole table holds${S.wild ? ' (ones are wild!)' : ''}. If you think the last bid is a lie, call it: the loser loses a die. Last player with dice wins.${S.exact ? ' You can also call "exactly" — right wins a die back, wrong loses one.' : ''}` };
  },
  bot(S, seat, o, rnd, lv) {
    const T = ldTotal(S), mine = S.dice[seat];
    if (!S.bid) {   // open with the face I hold the most of
      const cnt = [0, 0, 0, 0, 0, 0, 0]; mine.forEach(v => { cnt[v]++; }); let f = 1 + Math.floor(rnd() * 6), bv = -1;
      for (let k = 1; k <= 6; k++) { const v = cnt[k] + (S.wild && k !== 1 ? cnt[1] : 0) + rnd() * 0.8; if (v > bv) { bv = v; f = k; } }
      const U = T - S.n[seat], est = Math.floor(cnt[f] + (S.wild && f !== 1 ? cnt[1] : 0) + U * (S.wild && f !== 1 ? 1 / 3 : 1 / 6));
      return ['bid', Math.max(1, Math.min(T, lv <= 1 ? est + Math.floor(rnd() * 2) : est - (rnd() < 0.5 ? 1 : 0))), f];
    }
    const b = S.bid, pt = ldProb(S, seat, b.q, b.f), th = lv >= 3 ? 0.4 : lv === 2 ? 0.34 : 0.2 + rnd() * 0.15;
    if (S.exact && lv >= 2) { const ex = ldProb(S, seat, b.q, b.f) - ldProb(S, seat, b.q + 1, b.f); if (ex > 0.45 && rnd() < 0.5) return 'exact'; }
    if (pt < th + (rnd() - 0.5) * 0.06) return 'liar';
    let best = null, bv = -1;   // the safest raise
    for (let q = b.q; q <= Math.min(T, b.q + 2); q++) for (let f = 1; f <= 6; f++) { if (!(q > b.q || f > b.f)) continue; const v = ldProb(S, seat, q, f) - (q - b.q) * 0.03 + rnd() * (lv <= 1 ? 0.4 : 0.05); if (v > bv) { bv = v; best = ['bid', q, f]; } }
    if (!best) return 'liar';
    return best;
  }
};
arcType({
  id: 'ld', n: "Liar's Dice", e: '🤥', g: 'Casino', m: 't', pl: [2, 6], fill: 3, T: 4, cas: 1, sx: 1000, d: 'Secret dice, big bluffs! Bid how many dice are on the table — or call the liar. Last player with dice wins the pot.',
  rs: [['Classic · 5 dice, ones wild', 5, 1, 0], ['Quick · 3 dice', 3, 1, 0], ['No Wilds · 5 dice', 5, 0, 0], ['Big Cups · 6 dice', 6, 1, 0], ['Exact Call · 5 dice', 5, 1, 1], ['Quick Exact · 3 dice, no wilds', 3, 0, 1], ['Mega Table · 8 dice', 8, 1, 0], ['Tiny Duel · 2 dice', 2, 1, 0]]
}, ARC_LD);
/* ============================ CO-OP GAMES — the whole table wins or loses together ============================
   res.w = every seat (the team won) or [] (the team lost).  Bots are team mates. */
const arcCoAll = n => Array.from({ length: n }, (_, i) => i);
const coWin = (S, why) => { S.res = { w: arcSeats(S.np, p => p), why }; };
const coLose = (S, why) => { S.res = { w: [], why }; };

/* ---------- ENGINE: Minesweeper Together ---------- */
function msNb(S, i) { const x = i % S.w, y = (i / S.w) | 0, r = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < S.w && ny < S.h) r.push(ny * S.w + nx); } return r; }
function msPlant(S, safe, rnd) {   // the first square is always safe (and so are its neighbours)
  const ban = new Set([safe].concat(msNb(S, safe))), cells = []; for (let i = 0; i < S.w * S.h; i++) if (!ban.has(i)) cells.push(i);
  arcShuffle(cells, rnd); S.mine = new Array(S.w * S.h).fill(0);
  const k = Math.min(S.mines, cells.length); for (let j = 0; j < k; j++) S.mine[cells[j]] = 1;
  S.mines = k; S.left = S.w * S.h - k;
  S.cnt = S.mine.map((_, i) => msNb(S, i).reduce((a, j) => a + S.mine[j], 0));
}
function msFlood(S, i) { const q = [i]; while (q.length) { const j = q.pop(); if (S.st[j] !== 0) continue; S.st[j] = 1; S.left--; if (S.cnt[j] === 0) for (const k of msNb(S, j)) if (S.st[k] === 0) q.push(k); } }
function msKnow(S) {   // what a player can work out from the open squares alone: { safe, mines } (sets of square numbers)
  const N = S.w * S.h, safe = new Set(), mines = new Set(), cons = [];
  for (let i = 0; i < N; i++) if (S.st[i] === 1 && S.mine && S.mine[i]) mines.add(i);   // a square that already blew up is a known mine
  for (let i = 0; i < N; i++) {
    if (S.st[i] !== 1 || S.mine[i]) continue;
    const nb = msNb(S, i), hid = nb.filter(j => S.st[j] !== 1), km = nb.filter(j => mines.has(j)).length, H = hid.filter(j => !mines.has(j));
    if (!H.length) continue; const rem = S.cnt[i] - km;
    if (rem === 0) H.forEach(j => safe.add(j)); else if (rem === H.length) H.forEach(j => mines.add(j)); else cons.push({ H, rem });
  }
  for (let pass = 0; pass < 2; pass++) for (const a of cons) for (const b of cons) {   // subset rule: if A's squares are inside B's, the rest of B has what is left over
    if (a === b || a.H.length >= b.H.length || !a.H.every(j => b.H.includes(j))) continue;
    const d = b.H.filter(j => !a.H.includes(j)), r = b.rem - a.rem;
    if (r === 0) d.forEach(j => safe.add(j)); else if (r === d.length) d.forEach(j => mines.add(j));
  }
  return { safe, mines, cons };
}
const ARC_MS = {
  init(o, np, rnd) {
    const [, w, h, mines, lives] = o.R;
    return { np, w, h, mines, lives, maxLives: lives, mine: null, cnt: null, st: new Array(w * h).fill(0), left: w * h - mines, boom: [], turn: 0, res: null, log: [] };
  },
  mv(S, seat, m, o, rnd) {
    S.log = [];
    if (!Array.isArray(m) || (m[0] !== 'r' && m[0] !== 'f')) return 'Open or flag a square.';
    const i = m[1]; if (!Number.isInteger(i) || i < 0 || i >= S.w * S.h) return 'Pick a square.';
    if (S.st[i] === 1) return 'That square is already open.';
    if (m[0] === 'f') { S.st[i] = S.st[i] === 2 ? 0 : 2; return null; }   // a flag is a free note for the team
    if (S.st[i] === 2) return 'Take the flag off first.';
    if (!S.mine) msPlant(S, i, rnd);
    if (S.mine[i]) { S.st[i] = 1; S.boom.push(i); S.lives -= 1; S.log.push('💥 BOOM!'); if (S.lives <= 0) { coLose(S, 'The team hit a mine'); return null; } }
    else msFlood(S, i);
    if (S.left <= 0) { coWin(S, 'Every safe square is open!'); return null; }
    S.turn = (S.turn + 1) % S.np; return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat; let c = '';
    for (let i = 0; i < S.w * S.h; i++) {
      const st = S.st[i];
      if (st === 1) c += S.mine[i] ? '*' : String(S.cnt[i]);
      else if (S.res && S.mine && S.mine[i]) c += st === 2 ? 'F' : 'x';
      else if (S.res && st === 2) c += 'w';
      else c += st === 2 ? 'F' : '.';
    }
    return { k: 'grid', bd: 'mine', w: S.w, h: S.h, c, tg: mine ? 1 : 0, lives: S.lives, maxLives: S.maxLives, flags: S.st.filter(v => v === 2).length, mines: S.mines, boom: S.boom, info: `Team up! Open every safe square — ${S.mines} mines are hiding. ${S.maxLives > 1 ? 'You share ' + S.maxLives + ' lives.' : 'One mine ends the game.'} Flags are free and everybody sees them.` };
  },
  bot(S, seat, o, rnd, lv) {
    const N = S.w * S.h;
    if (!S.mine) return ['r', Math.floor(S.h / 2) * S.w + Math.floor(S.w / 2)];
    const hidden = []; for (let i = 0; i < N; i++) if (S.st[i] !== 1) hidden.push(i);
    if (lv <= 1) { const free = hidden.filter(i => S.st[i] === 0); return free.length ? ['r', free[Math.floor(rnd() * free.length)]] : ['f', hidden[0]]; }
    const K = msKnow(S);
    const safe = [...K.safe].filter(i => S.st[i] !== 1);
    for (const i of K.mines) if (S.st[i] === 0) return ['f', i];   // flag what is certain (a free move)
    for (const i of safe) if (S.st[i] === 2) return ['f', i];         // a wrong flag on a safe square comes off
    const open = safe.filter(i => S.st[i] === 0); if (open.length) return ['r', open[0]];
    // no sure move: guess the safest square
    const free = hidden.filter(i => S.st[i] === 0 && !K.mines.has(i)); if (!free.length) { const any = hidden.find(i => S.st[i] === 0); return any !== undefined ? ['r', any] : ['f', hidden[0]]; }
    if (lv <= 2) return ['r', free[Math.floor(rnd() * free.length)]];
    const risk = new Map(), unknown = free.length, minesLeft = Math.max(0, S.mines - K.mines.size), base = minesLeft / Math.max(1, unknown);
    for (const c of K.cons) { const p = c.rem / c.H.length; for (const j of c.H) if (!K.mines.has(j)) risk.set(j, Math.max(risk.get(j) || 0, p)); }
    let best = free[0], bv = Infinity; for (const j of free) { const v = (risk.has(j) ? risk.get(j) : base) + rnd() * 0.01; if (v < bv) { bv = v; best = j; } }
    return ['r', best];
  }
};
arcType({
  id: 'ms', n: 'Minesweeper Together', e: '💣', g: 'Co-op', m: 't', pl: [1, 4], fill: 2, T: 4, co: arcCoAll(8), d: 'Team up to clear the minefield! Everybody takes turns opening squares and the whole team shares the lives.',
  rs: [['Beginner · 8×8, 10 mines, 3 lives', 8, 8, 10, 3], ['Easy · 9×9, 10 mines, 2 lives', 9, 9, 10, 2], ['Medium · 12×12, 24 mines, 2 lives', 12, 12, 24, 2], ['Hard · 16×12, 32 mines, 2 lives', 16, 12, 32, 2], ['Expert · 20×12, 44 mines, 2 lives', 20, 12, 44, 2], ['Mega · 24×16, 62 mines, 3 lives', 24, 16, 62, 3], ['Mini · 6×6, 5 mines, 1 life', 6, 6, 5, 1], ['Party · 10×10, 15 mines, 3 lives', 10, 10, 15, 3]]
}, ARC_MS);

/* ---------- ENGINE: Lights Out Team ---------- */
function loCells(S, i) {
  const n = S.n, x = i % n, y = (i / n) | 0, out = [];
  const offs = S.shape === 'x' ? [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] : S.shape === 'box' ? [-1, 0, 1].reduce((a, dy) => a.concat([-1, 0, 1].map(dx => [dx, dy])), []) : [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]];
  for (const [dx, dy] of offs) { let nx = x + dx, ny = y + dy; if (S.wrap) { nx = (nx + n) % n; ny = (ny + n) % n; } else if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue; const j = ny * n + nx; if (!out.includes(j)) out.push(j); }
  return out;
}
const ARC_LO = {
  init(o, np, rnd) {
    const [, n, k, shape, wrap, slack] = o.R, S = { np, n, shape, wrap, on: new Array(n * n).fill(0), plant: new Array(n * n).fill(0), par: new Array(n * n).fill(0), moves: 0, limit: k + slack, last: -1, turn: 0, res: null, log: [] };
    for (let t = 0; t < 30; t++) {
      S.on.fill(0); S.plant.fill(0); const cells = arcShuffle(Array.from({ length: n * n }, (_, i) => i), rnd).slice(0, Math.min(n * n, k + (t > 20 ? 1 : 0)));
      for (const c of cells) { S.plant[c] = 1; for (const j of loCells(S, c)) S.on[j] ^= 1; }
      if (S.on.some(v => v)) break;
    }
    return S;
  },
  mv(S, seat, m, o, rnd) {
    S.log = []; if (!Number.isInteger(m) || m < 0 || m >= S.n * S.n) return 'Pick a light.';
    for (const j of loCells(S, m)) S.on[j] ^= 1;
    S.par[m] ^= 1; S.moves += 1; S.last = m;
    if (!S.on.some(v => v)) { coWin(S, `All the lights are out in ${S.moves} moves!`); return null; }
    if (S.moves >= S.limit) { coLose(S, 'The team ran out of moves'); return null; }
    S.turn = (S.turn + 1) % S.np; return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat;
    return { k: 'grid', bd: 'grid', w: S.n, h: S.n, b: S.on, last: S.last >= 0 ? [S.last] : [], hl: [], tg: mine ? 'e' : 0, mk: 'lt', info: `Turn every light OFF. Tapping a light flips it and ${S.shape === 'x' ? 'the four lights diagonally next to it' : S.shape === 'box' ? 'all eight lights around it' : 'the lights next to it'}${S.wrap ? ' (the edges wrap around!)' : ''}. Moves left: ${S.limit - S.moves}.` };
  },
  bot(S, seat, o, rnd, lv) {
    const need = []; for (let i = 0; i < S.n * S.n; i++) if (S.plant[i] ^ S.par[i]) need.push(i);
    if (!need.length || (lv <= 1 && rnd() < 0.4)) return Math.floor(rnd() * S.n * S.n);
    return need[Math.floor(rnd() * need.length)];
  }
};
arcType({
  id: 'lo', n: 'Lights Out Team', e: '💡', g: 'Co-op', m: 't', pl: [1, 4], fill: 2, T: 4, co: arcCoAll(8), d: 'Switch off every light together! Each tap flips its neighbours too — think as a team before you tap.',
  rs: [['Starter · 3×3', 3, 3, 'plus', 0, 3], ['Four by Four', 4, 5, 'plus', 0, 4], ['Classic · 5×5', 5, 7, 'plus', 0, 4], ['Wrap Around · 5×5, edges connect', 5, 6, 'plus', 1, 4], ['X Marks the Spot · diagonal taps', 5, 6, 'x', 0, 4], ['Big Box · each tap flips a 3×3 block', 5, 5, 'box', 0, 4], ['Six Pack · 6×6', 6, 9, 'plus', 0, 5], ['Marathon · 7×7, edges connect', 7, 12, 'plus', 1, 6]]
}, ARC_LO);

/* ---------- ENGINE: Hangman Team ---------- */
const HM_WORDS = [
  'CAT DOG HORSE TIGER ZEBRA PANDA KOALA LLAMA OTTER EAGLE SHARK WHALE DOLPHIN GIRAFFE PENGUIN RABBIT TURTLE LIZARD MONKEY GORILLA FALCON BEETLE BUTTERFLY ELEPHANT KANGAROO CHEETAH HAMSTER OCTOPUS PARROT HEDGEHOG'.split(' '),
  'PIZZA BURGER PASTA BANANA ORANGE COOKIE PANCAKE WAFFLE NOODLE SANDWICH POPCORN CHOCOLATE STRAWBERRY BLUEBERRY CUPCAKE MUFFIN TACO BURRITO SPAGHETTI LEMONADE WATERMELON PINEAPPLE CEREAL SALAD CARROT POTATO CHEESE YOGURT PRETZEL'.split(' '),
  'PLANET GALAXY ROCKET COMET ORBIT ASTEROID TELESCOPE ASTRONAUT NEBULA METEOR GRAVITY SATELLITE UNIVERSE JUPITER SATURN MERCURY NEPTUNE ECLIPSE COSMOS MOONLIGHT STARDUST SPACESHIP LAUNCH CRATER SOLAR LUNAR ALIEN VACUUM PHOTON'.split(' '),
  'SOCCER TENNIS HOCKEY BASEBALL BASKETBALL SWIMMING SKATING BOWLING ARCHERY CRICKET RUGBY GOLF DIVING SURFING CYCLING FENCING KARATE JUDO SPRINT MARATHON RELAY TROPHY STADIUM REFEREE GOALIE PITCHER WINNER CHAMPION SKIING'.split(' '),
  'FOREST RIVER MOUNTAIN OCEAN DESERT THUNDER RAINBOW BLIZZARD VOLCANO WATERFALL GLACIER MEADOW CANYON TORNADO SUNSHINE SNOWFLAKE BREEZE LIGHTNING ISLAND JUNGLE SWAMP LAGOON CLOUD STORM FROST AUTUMN BLOSSOM HURRICANE'.split(' ')
];
const HM_ALL = [].concat(...HM_WORDS), HM_FREQ = 'ETAOINSHRDLCUMWFGYPBVKJXQZ';
function hmCands(S) {   // the words in the word list that still fit the pattern and the wrong letters
  const wrong = S.used.filter(l => !S.word.includes(l)), pat = S.shown;
  return S.pool.filter(w => w.length === pat.length && pat.every((ch, i) => ch === '_' ? !S.used.includes(w[i]) : ch === w[i]) && !wrong.some(l => w.includes(l)));
}
const ARC_HM = {
  init(o, np, rnd) {
    const [, th, max, lo, hi] = o.R, pool = (th >= 0 ? HM_WORDS[th] : HM_ALL).filter(w => w.length >= lo && w.length <= hi), word = pool[Math.floor(rnd() * pool.length)];
    return { np, word, pool, shown: word.split('').map(() => '_'), used: [], miss: 0, max, turn: 0, res: null, log: [] };
  },
  mv(S, seat, m, o, rnd) {
    S.log = [];
    if (!Array.isArray(m)) return 'Guess a letter.';
    if (m[0] === 'g') {
      const L = String(m[1] || '').toUpperCase(); if (!/^[A-Z]$/.test(L)) return 'Pick a letter.'; if (S.used.includes(L)) return 'That letter was already tried.';
      S.used.push(L);
      if (S.word.includes(L)) { S.word.split('').forEach((ch, i) => { if (ch === L) S.shown[i] = L; }); S.log.push(`${L} is in the word`); if (!S.shown.includes('_')) { coWin(S, 'The team found the word: ' + S.word); return null; } }
      else { S.miss += 1; S.log.push(`no ${L}`); }
    } else if (m[0] === 'w') {
      const w = String(m[1] || '').toUpperCase(); if (!/^[A-Z]{2,20}$/.test(w)) return 'Type the whole word.';
      if (w === S.word) { S.shown = S.word.split(''); coWin(S, 'The team guessed the word: ' + S.word); return null; }
      S.miss += 2; S.log.push('wrong word (costs two)');
    } else return 'Guess a letter.';
    if (S.miss >= S.max) { coLose(S, 'The word was ' + S.word); return null; }
    S.turn = (S.turn + 1) % S.np; return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat, word = S.res ? S.word.split('') : S.shown;
    const zones = [{ id: 'word', lab: `${S.word.length} letters`, items: word.map((ch, i) => ({ t: 't', v: ch === '_' ? '＿' : ch, big: 1, cls: S.res && S.shown[i] === '_' ? 'dim' : '' })) },
      { id: 'miss', lab: 'Mistakes', items: [{ t: 't', v: '❤️'.repeat(Math.max(0, S.max - S.miss)) + '🖤'.repeat(Math.min(S.max, S.miss)), big: 0 }] },
      { id: 'keys', lab: mine ? 'Pick a letter' : 'Letters', cls: 'keys', items: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(L => { const used = S.used.includes(L), hit = used && S.word.includes(L); const it = { t: 't', v: L, cls: used ? (hit ? 'hit' : 'dim') : '' }; if (mine && !used) it.a = ['g', L]; return it; }) }];
    return { k: 'table', zones, acts: mine ? [{ l: '💡 Guess the whole word', a: ['w', null], pk: { t: 'text', at: 1, max: 20, ph: 'The word…' } }] : [], msg: '', info: `Work together to find the hidden word! ${S.max} mistakes and the team is out. A wrong whole-word guess costs two.` };
  },
  bot(S, seat, o, rnd, lv) {
    const left = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter(L => !S.used.includes(L));
    if (lv <= 1) { for (const L of HM_FREQ) if (!S.used.includes(L) && rnd() < 0.55) return ['g', L]; return ['g', left[Math.floor(rnd() * left.length)]]; }
    const c = hmCands(S); if (c.length === 1) return ['w', c[0]];
    if (!c.length) return ['g', left.sort((a, b) => HM_FREQ.indexOf(a) - HM_FREQ.indexOf(b))[0]];
    const f = {}; for (const w of c) for (const L of new Set(w.split(''))) if (!S.used.includes(L)) f[L] = (f[L] || 0) + 1;
    const ls = Object.keys(f).sort((a, b) => f[b] - f[a] || HM_FREQ.indexOf(a) - HM_FREQ.indexOf(b)); return ['g', lv >= 3 || rnd() < 0.7 ? ls[0] : ls[Math.min(ls.length - 1, 1)]];
  }
};
arcType({
  id: 'hm', n: 'Hangman Team', e: '🔤', g: 'Co-op', m: 't', pl: [1, 4], fill: 2, T: 4, co: arcCoAll(8), d: 'Guess the secret word together, one letter at a time. Too many mistakes and the whole team loses!',
  rs: [['Animals · 8 mistakes', 0, 8, 3, 12], ['Food & Drinks · 8 mistakes', 1, 8, 3, 12], ['Space & Science · 8 mistakes', 2, 8, 3, 12], ['Sports & Games · 8 mistakes', 3, 8, 3, 12], ['Nature & Weather · 8 mistakes', 4, 8, 3, 12], ['Mixed Bag · 7 mistakes', -1, 7, 3, 12], ['Long Words · 8+ letters', -1, 7, 8, 12], ['Quick Words · up to 5 letters', -1, 6, 3, 5]]
}, ARC_HM);

/* ---------- ENGINE: Treasure Dive (push your luck as a team) ---------- */
const TD_GEMS = [1, 2, 3, 4, 5, 5, 7, 7, 9, 11, 11, 13, 14, 15, 17], TD_HZ = ['🕷️', '🐍', '🪨', '🔥', '☠️'];
function tdDeck(S, rnd) { const d = TD_GEMS.map(v => ({ g: Math.round(v * S.scale) })); for (let h = 0; h < 5; h++) for (let k = 0; k < S.hz - S.gone[h]; k++) d.push({ h }); return arcShuffle(d, rnd); }
function tdNext(S, rnd) {   // the next dive, or the end of the expedition
  if (S.bank >= S.target) return coWin(S, `The team brought home ${S.bank} treasure!`);
  S.dive += 1;
  if (S.dive > S.dives) return coLose(S, `Only ${S.bank} of ${S.target} treasure came home`);
  S.cards = tdDeck(S, rnd); S.drawn = []; S.pot = 0; S.seen = [];
}
const ARC_TD = {
  init(o, np, rnd) {
    const [, dives, target, hz, scale] = o.R, S = { np, dives, target, hz, scale, gone: [0, 0, 0, 0, 0], dive: 0, bank: 0, pot: 0, seen: [], drawn: [], cards: [], turn: 0, res: null, log: [] };
    tdNext(S, rnd); return S;
  },
  mv(S, seat, m, o, rnd) {
    S.log = [];
    if (m === 'surface') { S.bank += S.pot; S.log.push(`surfaced with ${S.pot}`); tdNext(S, rnd); }
    else if (m === 'dive') {
      const c = S.cards.pop(); if (!c) { S.bank += S.pot; tdNext(S, rnd); }
      else if (c.g !== undefined) { S.pot += c.g; S.drawn.push(c); S.log.push(`found ${c.g}`); }
      else if (S.seen.includes(c.h)) { S.drawn.push(c); S.log.push(`${TD_HZ[c.h]} again — the dive collapsed!`); S.gone[c.h] = Math.min(S.hz - 1, S.gone[c.h] + 1); S.pot = 0; S.lastBust = { d: S.dive, h: c.h }; tdNext(S, rnd); }
      else { S.seen.push(c.h); S.drawn.push(c); S.log.push(`danger ${TD_HZ[c.h]}`); }
    } else return 'Dive deeper or surface.';
    if (!S.res) S.turn = (S.turn + 1) % S.np;
    return null;
  },
  ui(S, seat) {
    const mine = !S.res && seat >= 0 && S.turn === seat;
    const zones = [{ id: 'stat', lab: `Dive ${Math.min(S.dive, S.dives)} of ${S.dives}`, items: [{ t: 't', v: S.bank + ' / ' + S.target, lab: 'safe treasure', big: 1 }, { t: 't', v: String(S.pot), lab: 'in your bag', big: 1 }, { t: 't', v: String(S.cards.length), lab: 'cards ahead' }] },
      { id: 'dive', lab: 'This dive', items: S.drawn.length ? S.drawn.map(c => ({ t: 't', v: c.g !== undefined ? '💎' + c.g : TD_HZ[c.h], big: 1 })) : [{ t: 't', v: '🤿', big: 1 }] }];
    return { k: 'table', zones, acts: mine ? [{ l: '⬇️ Dive deeper', a: 'dive' }, { l: '🏊 Surface (keep the treasure)', a: 'surface' }] : [], msg: S.seen.length && !S.res ? 'Careful: ' + S.seen.map(h => TD_HZ[h]).join(' ') + ' showed up — another one collapses the dive!' : '', info: `Take turns deciding: dive for more gems or surface to keep your bag. If the same danger shows up twice in one dive, the dive collapses and the bag is lost. Bring home ${S.target} treasure in ${S.dives} dives to win — as a team.` };
  },
  bot(S, seat, o, rnd, lv) {
    if (lv <= 1) return rnd() < 0.55 ? 'dive' : 'surface';
    const n = S.cards.length; if (!n) return 'surface';
    const bad = S.cards.filter(c => c.h !== undefined && S.seen.includes(c.h)).length, risk = bad / n, gems = S.cards.filter(c => c.g !== undefined), avg = gems.length ? gems.reduce((a, c) => a + c.g, 0) / gems.length : 0;
    if (S.pot > 0 && S.bank + S.pot >= S.target) return 'surface';
    if (S.pot === 0) return 'dive';
    const gain = (1 - risk) * (gems.length / n) * avg + (1 - risk) * (1 - gems.length / n) * 0, loss = risk * S.pot;
    return gain > loss * (lv >= 3 ? 1 : 1.3) ? 'dive' : 'surface';
  }
};
arcType({
  id: 'td', n: 'Treasure Dive', e: '🤿', g: 'Co-op', m: 't', pl: [1, 4], fill: 2, T: 4, co: arcCoAll(8), d: 'Dive for treasure as a team! Push your luck for bigger gems — but if the same danger shows up twice, the whole bag is lost.',
  rs: [['Shallow Reef · 5 dives, goal 55', 5, 55, 3, 1], ['Deep Water · 5 dives, goal 75', 5, 75, 3, 1], ['Danger Zone · 5 dives, 4 of each danger', 5, 70, 4, 1], ['Quick Splash · 3 dives, goal 40', 3, 40, 3, 1], ['Long Expedition · 8 dives, goal 120', 8, 120, 3, 1], ['Small Treasures · half-size gems', 6, 45, 3, 0.5], ['Big Treasures · double gems', 4, 120, 3, 2], ['Safe Waters · 2 of each danger', 5, 80, 2, 1]]
}, ARC_TD);
/* ============================ SCORE RACES — the classic arcade games ============================
   Everybody plays the same seeded challenge on their own screen at the same time (the client runs the game: client part "arc2");
   the server relays the scores, checks them against mx (the most anybody can score per second) and ranks.  Every type has 8 variants:
   some are CO-OP (goal: the whole table adds up its scores and tries to reach the team goal), one is a KNOCKOUT (ko: short rounds, the lowest score goes out).
   bs = what a casual player scores per second (the bots score around that).  The numbers in each row are read by the client. */
function arcRace(def) {
  def.m = 'r'; def.pl = def.pl || [1, 6]; def.fill = 3; def.T = 4;
  def.co = def.rs.map((r, i) => (r[1] && r[1].goal ? i : -1)).filter(i => i >= 0);
  def.ko = def.rs.some(r => r[1] && r[1].ko) ? 1 : 0;
  return arcType(def, null);
}
const arcGoalOf = bs => Math.round(0.67 * bs * 60);
const rcRows = (bs, names, rows, extra) => {   // the usual eight: six solo variants, a co-op one and a knockout
  const out = rows.map((r, i) => [names[i], r]);
  out.push([names[6], Object.assign({ goal: arcGoalOf(bs) }, extra || {})], [names[7], Object.assign({ ko: 1 }, extra || {})]);
  return out;
};
arcRace({ id: 'snk', n: 'Snake Rush', e: '🐍', g: 'Arcade', mx: 2, bs: 0.3, d: 'Eat apples, grow longer, and don\'t crash! Race your friends for the most apples.',
  rs: rcRows(0.3, ['Classic Snake', 'Wrap Around · no walls', 'Speedy Snake', 'Obstacle Course', 'Golden Apples', 'Tiny Arena', 'Team Snake · reach the goal together', 'Knockout Snake · last one standing'],
    [{ sp: 8, g: 20 }, { sp: 8, g: 20, wrap: 1 }, { sp: 12, g: 20 }, { sp: 8, g: 20, obs: 10 }, { sp: 9, g: 20, gold: 1 }, { sp: 8, g: 12 }], { sp: 9, g: 20 }) });
arcRace({ id: 'brk', n: 'Brick Breaker', e: '🧱', g: 'Arcade', mx: 4, bs: 0.5, d: 'Bounce the ball, smash the bricks! Clear the wall for a new one.',
  rs: rcRows(0.5, ['Classic Breakout', 'Wide Paddle', 'Fast Ball', 'Brick Wall · 8 rows', 'Tiny Paddle', 'Slow Motion', 'Team Breakout · break the goal together', 'Knockout Breakout · last one standing'],
    [{ rows: 5, pw: 0.18, sp: 1 }, { rows: 5, pw: 0.28, sp: 1 }, { rows: 5, pw: 0.18, sp: 1.4 }, { rows: 8, pw: 0.18, sp: 1 }, { rows: 5, pw: 0.1, sp: 0.9 }, { rows: 5, pw: 0.18, sp: 0.75 }], { rows: 5, pw: 0.18, sp: 1 }) });
arcRace({ id: 'flp', n: 'Flappy Flight', e: '🐦', g: 'Arcade', mx: 1.2, bs: 0.2, d: 'Tap to flap through the gaps. One bump and you are back to the start!',
  rs: rcRows(0.2, ['Classic Flight', 'Wide Gaps', 'Narrow Gaps', 'Speedy Flight', 'Low Gravity', 'Zig-Zag Pipes', 'Team Flight · fly the goal together', 'Knockout Flight · last one standing'],
    [{ gap: 0.3, sp: 1, gr: 1 }, { gap: 0.4, sp: 1, gr: 1 }, { gap: 0.22, sp: 1, gr: 1 }, { gap: 0.3, sp: 1.4, gr: 1 }, { gap: 0.3, sp: 1, gr: 0.7 }, { gap: 0.32, sp: 1, gr: 1, zig: 1 }], { gap: 0.3, sp: 1, gr: 1 }) });
arcRace({ id: 'dod', n: 'Dodge Storm', e: '☄️', g: 'Arcade', mx: 3, bs: 0.7, d: 'Dodge the falling rocks and grab the coins. Every two seconds you survive counts too!',
  rs: rcRows(0.7, ['Classic Storm', 'Meteor Shower', 'Slow Rocks', 'Coin Rush', 'Big Boulders', 'Blizzard · the wind pushes you', 'Team Dodge · survive together', 'Knockout Dodge · last one standing'],
    [{ rate: 2.2, sp: 1 }, { rate: 3.6, sp: 1.2 }, { rate: 1.6, sp: 0.8 }, { rate: 2.2, sp: 1, coins: 2 }, { rate: 1.4, sp: 1, big: 1 }, { rate: 3, sp: 1.1, wind: 1 }], { rate: 2.4, sp: 1 }) });
arcRace({ id: 'wam', n: 'Whack-a-Mole', e: '🐹', g: 'Reflex', mx: 3.5, bs: 0.8, d: 'Tap the moles as fast as you can — but leave the bombs alone!',
  rs: rcRows(0.8, ['Classic Whack', 'Quick Moles', 'Mega Grid · 12 holes', 'Bomb Squad', 'Golden Moles', 'Slow Moles · 6 holes', 'Team Whack · whack the goal together', 'Knockout Whack · last one standing'],
    [{ n: 9, life: 1100, bomb: 0.12 }, { n: 9, life: 800, bomb: 0.12 }, { n: 12, life: 900, bomb: 0.12 }, { n: 9, life: 1000, bomb: 0.3 }, { n: 9, life: 1000, bomb: 0.12, gold: 1 }, { n: 6, life: 1500, bomb: 0.1 }], { n: 9, life: 1000, bomb: 0.12 }) });
arcRace({ id: 'sim', n: 'Pattern Echo', e: '🎵', g: 'Brain', mx: 3, bs: 0.7, d: 'Watch the pads light up, then copy the pattern. How long can you remember?',
  rs: rcRows(0.7, ['Classic Echo · 4 pads', 'Fast Pads', 'Six Pads', 'Nine Pads', 'Slow & Steady', 'Backwards · repeat it in reverse', 'Team Echo · remember the goal together', 'Knockout Echo · last one standing'],
    [{ pads: 4, sp: 1 }, { pads: 4, sp: 1.6 }, { pads: 6, sp: 1 }, { pads: 9, sp: 1 }, { pads: 4, sp: 0.7 }, { pads: 4, sp: 1, rev: 1 }], { pads: 4, sp: 1.2 }) });
arcRace({ id: 'typ', n: 'Type Racer', e: '⌨️', g: 'Word', mx: 5, bs: 0.55, d: 'Type the words as fast as you can. Longer words are worth more!',
  rs: rcRows(0.55, ['Easy Words', 'Hard Words', 'Number Crunch', 'Animal Words', 'Space Words', 'Short & Fast', 'Team Typing · type the goal together', 'Knockout Typing · last one standing'],
    [{ list: 'easy' }, { list: 'hard' }, { list: 'num' }, { list: 'animals' }, { list: 'space' }, { list: 'short' }], { list: 'easy' }) });
arcRace({ id: 'mth', n: 'Math Sprint', e: '➗', g: 'Brain', mx: 2.5, bs: 0.35, d: 'Quick sums! Pick the right answer before time runs out.',
  rs: rcRows(0.35, ['Add & Subtract', 'Times Tables', 'Mixed Mayhem', 'Big Numbers', 'Division Dash', 'Easy Peasy', 'Team Math · solve the goal together', 'Knockout Math · last one standing'],
    [{ ops: '+-', max: 20 }, { ops: '*', max: 10 }, { ops: '+-*', max: 12 }, { ops: '+-', max: 100 }, { ops: '/', max: 10 }, { ops: '+', max: 10 }], { ops: '+-', max: 20 }) });
arcRace({ id: 'stk', n: 'Tower Stack', e: '🏗️', g: 'Skill', mx: 1.5, bs: 0.4, d: 'Time your drops to stack the blocks as high as you can. Perfect drops keep the tower wide!',
  rs: rcRows(0.4, ['Classic Tower', 'Fast Blocks', 'Wide Start', 'Skinny Start', 'Slow & Steady', 'Zig-Zag Blocks', 'Team Tower · build the goal together', 'Knockout Tower · last one standing'],
    [{ sp: 1, w: 0.4 }, { sp: 1.5, w: 0.4 }, { sp: 1, w: 0.55 }, { sp: 1, w: 0.28 }, { sp: 0.7, w: 0.4 }, { sp: 1.1, w: 0.4, zig: 1 }], { sp: 1, w: 0.4 }) });
arcRace({ id: 'str', n: 'Star Catcher', e: '⭐', g: 'Arcade', mx: 4, bs: 0.9, d: 'Slide your basket to catch the falling stars. Watch out for the bombs!',
  rs: rcRows(0.9, ['Classic Catch', 'Star Storm', 'Bomb Alley', 'Golden Stars', 'Lazy Stars', 'Tiny Basket', 'Team Catch · catch the goal together', 'Knockout Catch · last one standing'],
    [{ rate: 1.4, bomb: 0.15 }, { rate: 2.4, bomb: 0.15 }, { rate: 1.4, bomb: 0.35 }, { rate: 1.4, bomb: 0.15, gold: 1 }, { rate: 0.9, bomb: 0.1 }, { rate: 1.4, bomb: 0.15, bw: 0.1 }], { rate: 1.5, bomb: 0.15 }) });
arcRace({ id: 'run', n: 'Jump Runner', e: '🏃', g: 'Arcade', mx: 8, bs: 3, d: 'Run, jump, repeat! Hop over everything in your way and run as far as you can.',
  rs: rcRows(3, ['Classic Run', 'Speed Run', 'Double Jump', 'Obstacle Mania', 'Moon Gravity', 'Night Run', 'Team Run · run the goal together', 'Knockout Run · last one standing'],
    [{ sp: 1 }, { sp: 1.4 }, { sp: 1, dj: 1 }, { sp: 1, dense: 1 }, { sp: 1, gr: 0.75 }, { sp: 1, night: 1 }], { sp: 1.1 }) });
arcRace({ id: 'rea', n: 'Reaction Rush', e: '⚡', g: 'Reflex', mx: 8, bs: 0.8, d: 'Wait for green… then tap! The faster you are, the more points you get.',
  rs: rcRows(0.8, ['Classic Reaction', 'Quick Draw', 'Slow Burn', 'Fake-Outs · only tap on green', 'Rapid Fire', 'Colour Switch', 'Team Reflex · react to the goal together', 'Knockout Reflex · last one standing'],
    [{ min: 900, max: 3000 }, { min: 500, max: 1800 }, { min: 2000, max: 5000 }, { min: 800, max: 2500, fake: 0.35 }, { min: 300, max: 900 }, { min: 800, max: 2400, fake: 0.5 }], { min: 700, max: 2200 }) });
arcRace({ id: 'png', n: 'Pong Rally', e: '🏓', g: 'Skill', mx: 2.5, bs: 0.5, d: 'Keep the ball in play against the wall. How long can your rally last?',
  rs: rcRows(0.5, ['Classic Rally', 'Fast Rally', 'Big Paddle', 'Small Paddle', 'Two Balls', 'Slow Rally', 'Team Rally · rally the goal together', 'Knockout Rally · last one standing'],
    [{ sp: 1, pw: 0.2 }, { sp: 1.4, pw: 0.2 }, { sp: 1, pw: 0.32 }, { sp: 1, pw: 0.12 }, { sp: 1, pw: 0.22, two: 1 }, { sp: 0.75, pw: 0.2 }], { sp: 1, pw: 0.2 }) });
arcRace({ id: 'clr', n: 'Colour Clash', e: '🎨', g: 'Brain', mx: 3.5, bs: 0.75, d: 'The word says one colour but is painted in another — tap the right one fast!',
  rs: rcRows(0.75, ['Ink Colour · tap the paint', 'Word Meaning · tap what it says', 'Mixed Up', 'Six Colours', 'No Mistakes · wrong costs three', 'Easy Mode · 3 colours', 'Team Clash · clash the goal together', 'Knockout Clash · last one standing'],
    [{ mode: 'ink', n: 4 }, { mode: 'word', n: 4 }, { mode: 'mix', n: 4 }, { mode: 'ink', n: 6 }, { mode: 'ink', n: 4, pen: 3 }, { mode: 'ink', n: 3 }], { mode: 'ink', n: 4 }) });
arcRace({ id: 'tap', n: 'Tile Tap', e: '🎹', g: 'Reflex', mx: 9, bs: 2.5, d: 'Tap the dark tiles as they fall — never the white ones! They get faster and faster.',
  rs: rcRows(2.5, ['Classic Tiles · 4 lanes', 'Fast Tiles', 'Slow Tiles', 'Three Lanes', 'Five Lanes', 'Ramp Up · speeds up', 'Team Tiles · tap the goal together', 'Knockout Tiles · last one standing'],
    [{ cols: 4, sp: 1 }, { cols: 4, sp: 1.4 }, { cols: 4, sp: 0.75 }, { cols: 3, sp: 1 }, { cols: 5, sp: 1 }, { cols: 4, sp: 0.8, ramp: 1 }], { cols: 4, sp: 1 }) });
arcRace({ id: 'sch', n: 'Number Hunt', e: '🔢', g: 'Brain', mx: 5, bs: 1, d: 'The numbers are all mixed up! Tap them in order as fast as you can.',
  rs: rcRows(1, ['Three by Three', 'Four by Four', 'Five by Five', 'Backwards Count', 'Alphabet Hunt', 'Mini Hunt · 6 tiles', 'Team Hunt · find the goal together', 'Knockout Hunt · last one standing'],
    [{ n: 9 }, { n: 16 }, { n: 25 }, { n: 16, rev: 1 }, { n: 16, alpha: 1 }, { n: 6 }], { n: 16 }) });
arcRace({ id: 'aim', n: 'Target Practice', e: '🎯', g: 'Reflex', mx: 4, bs: 0.9, d: 'Targets pop up everywhere — click or tap them before they vanish!',
  rs: rcRows(0.9, ['Classic Aim', 'Tiny Targets', 'Giant Targets', 'Quick Pop', 'Three at Once', 'Shrinking Targets', 'Team Aim · hit the goal together', 'Knockout Aim · last one standing'],
    [{ size: 46, life: 1400, many: 1 }, { size: 30, life: 1400, many: 1 }, { size: 70, life: 1400, many: 1 }, { size: 46, life: 800, many: 1 }, { size: 46, life: 1800, many: 3 }, { size: 60, life: 1400, many: 1, shrink: 1 }], { size: 46, life: 1300, many: 1 }) });

/* ---------- v14: the eight WINTER games (their booths are in the Winter Wonderland; family "Winter"; winning pays snowflakes) ---------- */
arcRace({ id: 'snb', n: 'Snowball Toss', e: '☃️', g: 'Winter', win: 1, mx: 6, bs: 0.7, d: 'Throw snowballs at the sliding snowmen! Top-hat snowmen are worth double — but never hit the penguins.',
  rs: rcRows(0.7, ['Classic Toss', 'Quick Snowmen', 'Big Snowmen', 'Tiny Snowmen', 'Penguin Crossing · more penguins', 'Top Hat Parade · more gold', 'Team Toss · hit the goal together', 'Knockout Toss · last one standing'],
    [{ sp: 1, size: 1 }, { sp: 1.5, size: 1 }, { sp: 1, size: 1.35 }, { sp: 1, size: 0.72 }, { sp: 1, size: 1, decoy: 0.3 }, { sp: 1.1, size: 1, hat: 0.45 }], { sp: 1.1, size: 1 }) });
arcRace({ id: 'gft', n: 'Gift Drop', e: '🎁', g: 'Winter', win: 1, mx: 3.5, bs: 0.45, d: 'Santa\'s sleigh zooms across the sky — tap to drop a present down a chimney. Aim ahead: the gift keeps the sleigh\'s speed!',
  rs: rcRows(0.45, ['Classic Drop', 'Fast Sleigh', 'Wide Chimneys', 'Tiny Chimneys', 'Windy Night · the wind blows the gifts', 'Two Streets · far chimneys count double', 'Team Drop · deliver the goal together', 'Knockout Drop · last one standing'],
    [{ sp: 1, cw: 1 }, { sp: 1.45, cw: 1 }, { sp: 1, cw: 1.5 }, { sp: 1, cw: 0.7 }, { sp: 1, cw: 1.1, wind: 1 }, { sp: 1, cw: 1.1, two: 1 }], { sp: 1.1, cw: 1.1 }) });
arcRace({ id: 'fsh', n: 'Ice Fishing', e: '🎣', g: 'Winter', win: 1, mx: 4.5, bs: 0.5, d: 'Time your cast as the hook swings, then reel in the fish! Big fish are worth more but pull slowly. Watch out for old boots.',
  rs: rcRows(0.5, ['Classic Fishing', 'Busy Pond · lots of fish', 'Big Catch · bigger fish', 'Golden Fish', 'Junk Water · old boots', 'Quick Reel', 'Team Fishing · catch the goal together', 'Knockout Fishing · last one standing'],
    [{ fish: 9 }, { fish: 14 }, { fish: 9, big: 0.5 }, { fish: 9, gold: 0.25 }, { fish: 10, junk: 0.3 }, { fish: 9, reel: 1.5 }], { fish: 10 }) });
arcRace({ id: 'snm', n: 'Snowman Dress-Up', e: '⛄', g: 'Winter', win: 1, mx: 6.5, bs: 1.1, d: 'The order ticket says what the snowman wants to wear. Tap the right parts in order — a finished snowman gives a bonus!',
  rs: rcRows(1.1, ['Classic Dress-Up', 'Long Orders · 5 parts', 'Easy Dress-Up · 2 parts', 'Shuffle Tray · the tray mixes', 'Secret Orders · remember it', 'Big Tray · 10 parts', 'Team Dress-Up · dress the goal together', 'Knockout Dress-Up · last one standing'],
    [{ len: 3, tray: 6 }, { len: 5, tray: 8 }, { len: 2, tray: 4 }, { len: 3, tray: 6, shuffle: 1 }, { len: 3, tray: 6, hide: 1 }, { len: 4, tray: 10 }], { len: 3, tray: 6 }) });
arcRace({ id: 'cck', n: 'Cocoa Rush', e: '☕', g: 'Winter', win: 1, mx: 2.2, bs: 0.55, d: 'Hold to pour hot cocoa into the mugs sliding by. Let go when the cocoa reaches the line — too much spills!',
  rs: rcRows(0.55, ['Classic Cocoa', 'Fast Belt', 'Tall Mugs', 'Tiny Margins · very precise', 'Slow & Sweet', 'Wobbly Belt · it speeds up and slows down', 'Team Cocoa · pour the goal together', 'Knockout Cocoa · last one standing'],
    [{ sp: 1, tol: 1 }, { sp: 1.5, tol: 1 }, { sp: 1, tol: 0.85, tall: 1 }, { sp: 1, tol: 0.55 }, { sp: 0.7, tol: 1.3 }, { sp: 1, tol: 1, wob: 1 }], { sp: 1.1, tol: 1 }) });
arcRace({ id: 'sld', n: 'Sled Dash', e: '🛷', g: 'Winter', win: 1, mx: 9, bs: 2.4, d: 'Race down the mountain! Tap left or right to change lanes, dodge the trees and grab the candy.',
  rs: rcRows(2.4, ['Classic Sled', 'Speed Sled', 'Five Lanes', 'Candy Rush · extra candy', 'Tree Maze · lots of trees', 'Night Sled · lights out', 'Team Sled · race the goal together', 'Knockout Sled · last one standing'],
    [{ sp: 1, n: 3 }, { sp: 1.4, n: 3 }, { sp: 1, n: 5 }, { sp: 1, n: 3, candy: 1 }, { sp: 1, n: 3, dense: 1 }, { sp: 1, n: 3, night: 1 }], { sp: 1.1, n: 3 }) });
arcRace({ id: 'pen', n: 'Penguin Hop', e: '🐧', g: 'Winter', win: 1, mx: 3.4, bs: 0.6, d: 'Hop from ice floe to ice floe, as far up the river as you can! Tap left, right or in the middle to choose where to jump.',
  rs: rcRows(0.6, ['Classic Hop', 'Fast Floes', 'Wide Floes', 'Small Floes', 'Crumbling Ice · the floes crack', 'Storm River · everything is faster', 'Team Hop · hop the goal together', 'Knockout Hop · last one standing'],
    [{ sp: 1, w: 1 }, { sp: 1.5, w: 1 }, { sp: 1, w: 1.4 }, { sp: 1, w: 0.75 }, { sp: 1, w: 1.1, crumble: 1 }, { sp: 1.8, w: 1.25 }], { sp: 1.1, w: 1.1 }) });
arcRace({ id: 'crl', n: 'Ice Curling', e: '🥌', g: 'Winter', win: 1, mx: 2.2, bs: 0.4, d: 'Pull back and let go — slide the stone onto the bullseye! The closer to the middle, the more points.',
  rs: rcRows(0.4, ['Classic Curling', 'Long Slide · slippery ice', 'Short Rink · rough ice', 'Tiny House · a small target', 'Curling Wind · the stone curves', 'Guard Stones · knock them away', 'Team Curling · slide the goal together', 'Knockout Curling · last one standing'],
    [{ fr: 1 }, { fr: 0.65 }, { fr: 1.5 }, { fr: 1, house: 0.7 }, { fr: 1, curl: 1 }, { fr: 1, guards: 2 }], { fr: 1 }) });
/* ---------- admin commands — category "Arcade" ---------- */
const ARCC = 'Arcade';
const arcWho = r => r.seats.filter(s => s.c).map(s => s.c.user.name).join(', ') || 'bots only';
def('arc', 'arc   (the Arcade: games running, players, reward boost, casino — and the Arcade commands)', ARCC, () => {
  const rooms = [...arcRooms.values()], hum = rooms.reduce((n, r) => n + arcHumans(r), 0), boost = arcBoost();
  return `🎮 Arcade: ${ARC_TYPES.length} game types, ${arcTotal()} mini games.\n` +
    `Running now: ${rooms.length} room(s), ${hum} player(s).${boost > 1 ? `  🚀 Reward boost x${boost} is ON.` : ''}  🎰 Casino: ${ARC_CASINO_ON ? 'open' : 'CLOSED'}.${ARC_OFF.size ? '  Switched off: ' + [...ARC_OFF].join(', ') : ''}\n` +
    'Commands:  arclist   arctypes   arcroom <game> [open|code]   arcend <room|all>   arckick <user>   arcboost <x|off> [minutes]   arcoff <type|all>   arcon <type|all>   casino on|off   arcstats <user>   arcreset <user>';
});
def('arctypes', 'arctypes   (every game type with its short id and how many mini games it has)', ARCC, () =>
  ARC_TYPES.map(t => `${t.e} ${t.id}  ${t.n}  (${t.rs.length} variants, ${arcCount(t)} mini games${t.cas ? ', casino' : ''}${t.co && t.co.length ? ', co-op' : ''}${ARC_OFF.has(t.id) ? ', OFF' : ''})`).join('\n'));
def('arclist', 'arclist   (every running Arcade room)', ARCC, () => {
  if (!arcRooms.size) return 'No Arcade game is running right now.';
  return [...arcRooms.values()].slice(0, 60).map(r => `#${r.id} ${r.e}  ${r.ty.n}  ${r.st}${r.code ? ' 🔒' + r.code : ''}${r.stake ? ' 🎰 stake ' + r.stake : ''}  ${arcHumans(r)}/${r.seats.length} (${arcWho(r)})  ${r.specs.size} watching`).join('\n');
});
def('arcroom', 'arcroom <game> [open|code]   (open a table: arcroom chess.0   — you sit down first, friends and bots join; "game" is a type id like chess, or an entry like chess.57)', ARCC, (c, a) => {
  if (!a[0]) return 'Which game? arcroom chess   (arctypes lists them)';
  if (c.arc) return 'You are already in an Arcade game. Leave it first.';
  const id = /\./.test(a[0]) ? a[0] : a[0] + '.0', pe = arcParse(id);
  if (!pe) return 'No such game: ' + a[0] + '   (arctypes lists them)';
  arcJoin(c, { e: pe.e, mode: key(a[1]) === 'code' ? 'code' : 'open' });
  return c.arc ? `🎮 Opened a table for ${pe.ty.n}${c.arc.r.code ? ' — code ' + c.arc.r.code : ''}. Open the Arcade to see it.` : 'That table could not be opened.';
});
def('arcend', 'arcend <room id|all>   (close a room — stakes at the table are given back)', ARCC, (c, a) => {
  const rs = key(a[0]) === 'all' ? [...arcRooms.values()] : [arcRooms.get(num(a[0], 0))].filter(Boolean);
  if (!rs.length) return 'No such room. (arclist shows them)';
  for (const r of rs) { if (r.st === 'play') arcRefund(r); for (const s of r.seats) if (s.c) { s.c.arc = null; s.c.send({ t: 'arcleft' }); s.c.send({ t: 'toast', text: 'An admin closed that game.' }); } for (const sp of r.specs) { sp.arc = null; sp.send({ t: 'arcleft' }); } arcRooms.delete(r.id); }
  return `Closed ${rs.length} room(s).`;
});
def('arckick', 'arckick <user>   (take a player out of their Arcade game)', ARCC, (c, a) => {
  const t = online.get(key(a[0])); if (!t || !t.arc) return 'That player is not in an Arcade game.';
  arcLeave(t, true); t.send({ t: 'toast', text: 'An admin took you out of the game.' }); return `Took ${t.user.name} out of their game.`;
});
def('arcboost', 'arcboost <x|off> [minutes]   (multiply the Arcade rewards, e.g. arcboost 3 30 = triple rewards for half an hour)', ARCC, (c, a) => {
  if (key(a[0]) === 'off' || num(a[0], 1) <= 1) { ARC_BOOST = { m: 1, until: 0 }; return 'Reward boost is off.'; }
  const m = num(a[0], 2, 1, 10), min = num(a[1], 30, 1, 1440); ARC_BOOST = { m, until: Date.now() + min * 60000 };
  all({ t: 'announce', text: `🚀 Arcade rewards x${m} for ${min} minutes!`, from: c.user.name, sec: 7, style: 'gold' });
  return `Arcade rewards x${m} for ${min} minutes.`;
});
const arcSwitch = on => (c, a) => {
  const w = key(a[0]); if (!w) return `Which game type? (arctypes)  or  ${on ? 'arcon' : 'arcoff'} all`;
  const ids = w === 'all' ? ARC_TYPES.map(t => t.id) : [w.replace(/\..*$/, '')].filter(id => ARC_BY[id]);
  if (!ids.length) return 'No such game type. (arctypes lists them)';
  for (const id of ids) { if (on) ARC_OFF.delete(id); else ARC_OFF.add(id); }
  return `${on ? 'Switched ON' : 'Switched OFF'}: ${ids.length > 6 ? ids.length + ' game types' : ids.join(', ')}. (Games already running finish normally.)`;
};
def('arcoff', 'arcoff <type|all>   (switch a game type off for everyone — e.g. arcoff chess)', ARCC, arcSwitch(false));
def('arcon', 'arcon <type|all>   (switch a game type back on)', ARCC, arcSwitch(true));
def('casino', 'casino on|off   (open or close the Arcade casino for everybody — free play stays open)', ARCC, (c, a) => {
  const w = key(a[0]); if (w !== 'on' && w !== 'off') return `The casino is ${ARC_CASINO_ON ? 'OPEN' : 'CLOSED'}. (casino on  /  casino off)`;
  ARC_CASINO_ON = w === 'on'; all({ t: 'announce', text: ARC_CASINO_ON ? '🎰 The casino is open!' : '🎰 The casino is closed for now.', from: c.user.name, sec: 6, style: ARC_CASINO_ON ? 'gold' : 'red' });
  return ARC_CASINO_ON ? 'Casino opened.' : 'Casino closed (tables already playing finish; no new stakes).';
});
def('arcstats', 'arcstats <user>   (a player\'s Arcade record)', ARCC, (c, a) => {
  const t = findLoose(a.join(' ')); if (!t) return 'There is no player called "' + a.join(' ') + '".';
  const r = arcUser(t), tys = Object.keys(r.ty).sort((x, y) => r.ty[y][0] - r.ty[x][0]).slice(0, 6).map(k => `${k} ${r.ty[k][1]}/${r.ty[k][0]}`).join('  ');
  return `🎮 ${t.name}: ${r.p} played · ${r.w} won · ${r.d} drawn · ${r.l} lost · ${r.dn} rewarded today\n` +
    `Favourite games (won/played): ${tys || 'none yet'}\n🎰 Casino today: ${r.cl >= 0 ? '+' : ''}${r.cl} (won from the house ${r.cw}) · best win ${r.cb} · ${r.cp} staked games${r.esc ? ' · ' + r.esc + ' coins at a table right now' : ''}`;
});
def('arcreset', 'arcreset <user>   (give a player a fresh Arcade day: the daily reward count and the casino limits)', ARCC, (c, a) => {
  const t = findLoose(a.join(' ')); if (!t) return 'There is no player called "' + a.join(' ') + '".';
  editUser(t, x => { const r = arcUser(x); r.dn = 0; r.cl = 0; r.cw = 0; });
  return `${t.name} has a fresh Arcade day.`;
});
/*ARC:END*/

/*WD:BEGIN — generated from srcwd/wd_server.js + srcwd/wd_shared.js (do not edit between the markers by hand without updating the sources)*/
/* =====================================================================================================
   v14 — WINTER WONDERLAND: a big snowy 3D world for up to 14 players (friends, snowballs, riding your pets, wild winter pets
   to find and befriend, snowflakes, gift balloons, three time-trial tracks) with booths that open the winter mini games.
   The server owns the world: the client says where it is (wdm); the server only lets it walk at the speed of its mount, runs the
   snowballs, the wild pets, the flakes, the gifts and the tracks, and tells everybody ten times a second (wds).
   The map numbers and the layout below are shared with the client (the same text lives in the client part "wond1").
   ===================================================================== */
const WDC = 'Winter';
/*WD-SHARED:BEGIN — the same text is in the server (the world) and in the client part "wond1" (the picture); it only holds numbers and the layout*/
const WDK = { HALF: 100, SPEED: 8.5, ICE: 1.3, BALL_V: 30, RANGE: 28, CD: 0.4, GRAB: 3.4, FLR: 2.2, SLOWK: 0.45, R: 0.55 };
const WD_LAKE = { x: 62, z: 0, rx: 38, rz: 29 };
const wdOnIce = (x, z) => { const a = (x - WD_LAKE.x) / WD_LAKE.rx, b = (z - WD_LAKE.z) / WD_LAKE.rz; return a * a + b * b < 1; };
const WD_TRK = [
  { id: 'sled', n: 'Sled Run', e: '🛷', need: 'sled', r: 5.4, max: 80, min: 6, gates: [[-86, -66], [-66, -58], [-46, -72], [-26, -58], [-6, -72], [14, -58], [34, -72], [54, -60], [76, -66]], d: 'Hop on the sled at the start gate and steer through every gate!' },
  { id: 'ice', n: 'Ice Loop', e: '⛸️', need: 'foot', r: 5, max: 70, min: 6, gates: [[44, 0], [62, -22], [90, 0], [62, 22], [44, 0]], d: 'Skate one lap around the frozen lake — on foot, the ice makes you fast!' },
  { id: 'derby', n: 'Reindeer Derby', e: '🦌', need: 'pet', r: 5, max: 80, min: 6, gates: [[-44, 0], [-66, -28], [-92, -4], [-70, 30], [-44, 0]], d: 'Ride one of YOUR pets through the forest. Rarer pets are faster!' }
];
const WD_BOOTH_GAMES = ['snb', 'gft', 'fsh', 'snm', 'cck', 'sld', 'pen', 'crl'];
const WD_BOOTH = WD_BOOTH_GAMES.map((g, k) => { const a = (k + 0.5) * Math.PI / 4; return { g, x: Math.round(Math.sin(a) * 125) / 10, z: Math.round(Math.cos(a) * 125) / 10 }; });
const WD_TP = { village: [0, 24], lake: [34, 8], sled: [-95, -66], forest: [-52, 8], fort: [0, 47], camp: [-62, 50] };
const wdSpd = (ti, sled, ice, slow) => WDK.SPEED * (sled ? 2.3 : ti >= 0 ? 1.25 + 0.12 * ti : 1) * (ice && !sled ? WDK.ICE : 1) * (slow ? WDK.SLOWK : 1);
const wdSegD = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1; let t = ((px - ax) * dx + (pz - az) * dz) / l2; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - ax - t * dx, pz - az - t * dz); };
const wdRng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
let WD_L = null;
function wdLayout() {   // trees, snow fort walls, igloos, booths, lamps and snowmen: always the same
  if (WD_L) return WD_L;
  const L = WD_L = { trees: [], circ: [], rects: [], men: [], igloos: [], camp: [-62, 62], fort: [0, 70], lamps: [] };
  for (const b of WD_BOOTH) L.circ.push([b.x, b.z, 1.7]);
  L.circ.push([0, 0, 2.7]);
  for (const [dx, dz] of [[-6, -3], [6, -4], [0, 7]]) { L.igloos.push([L.camp[0] + dx, L.camp[1] + dz]); L.circ.push([L.camp[0] + dx, L.camp[1] + dz, 3.4]); }
  L.circ.push([L.camp[0], L.camp[1], 1]);
  const fx = L.fort[0], fz = L.fort[1], H = 16, T = 0.9, G = 3.6;
  for (const s of [-1, 1]) {
    L.rects.push([fx - H, fz + s * H - T, fx - G, fz + s * H + T], [fx + G, fz + s * H - T, fx + H, fz + s * H + T]);
    L.rects.push([fx + s * H - T, fz - H, fx + s * H + T, fz - G], [fx + s * H - T, fz + G, fx + s * H + T, fz + H]);
  }
  for (const [dx, dz] of [[-7, -7], [7, -7], [-7, 7], [7, 7], [0, 0]]) L.rects.push([fx + dx - 1.6, fz + dz - 1.6, fx + dx + 1.6, fz + dz + 1.6]);
  for (const d of [26, 38, 50]) for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = sx * d + (sz ? 3.4 : 0), z = sz * d + (sx ? 3.4 : 0); if (!wdOnIce(x, z)) L.lamps.push([x, z]); }
  const R = wdRng(1412), keep = (x, z) => {
    if (Math.hypot(x, z) < 22) return false;
    if (((x - WD_LAKE.x) / (WD_LAKE.rx + 5)) ** 2 + ((z - WD_LAKE.z) / (WD_LAKE.rz + 5)) ** 2 < 1) return false;
    if (Math.abs(x - fx) < 25 && Math.abs(z - fz) < 25) return false;
    if (Math.hypot(x - L.camp[0], z - L.camp[1]) < 15) return false;
    if (Math.abs(x) < 4.5 && Math.abs(z) < 56) return false;
    if (Math.abs(z) < 4.5 && x > -56 && x < 24) return false;
    for (const t of WD_TRK) for (let k = 0; k + 1 < t.gates.length; k++) if (wdSegD(x, z, t.gates[k][0], t.gates[k][1], t.gates[k + 1][0], t.gates[k + 1][1]) < 8) return false;
    return true;
  };
  for (let tries = 0; tries < 1400 && L.trees.length < 200; tries++) {
    const x = (R() * 2 - 1) * 97, z = (R() * 2 - 1) * 97, dense = x < -28;
    if (!keep(x, z) || (!dense && R() < 0.78)) continue;
    if (L.trees.some(q => Math.hypot(q[0] - x, q[1] - z) < 4.2)) continue;
    L.trees.push([Math.round(x * 10) / 10, Math.round(z * 10) / 10, 0.55 + R() * 0.45, Math.floor(R() * 3)]);
  }
  for (let tries = 0; tries < 400 && L.men.length < 12; tries++) {
    const x = (R() * 2 - 1) * 95, z = (R() * 2 - 1) * 95;
    if (!keep(x, z) || L.trees.some(q => Math.hypot(q[0] - x, q[1] - z) < 5)) continue;
    L.men.push([Math.round(x * 10) / 10, Math.round(z * 10) / 10, R() * 6.28]);
  }
  return L;
}
function wdBlocked(x, z, r) {   // is this place inside a tree, a wall, an igloo or a stall?
  const L = wdLayout(); r = r || 0;
  for (const t of L.trees) if (Math.hypot(x - t[0], z - t[1]) < t[2] * 0.62 + r) return true;
  for (const c of L.circ) if (Math.hypot(x - c[0], z - c[1]) < c[2] + r) return true;
  for (const q of L.rects) if (x > q[0] - r && x < q[2] + r && z > q[1] - r && z < q[3] + r) return true;
  return false;
}
function wdPush(x, z) {   // walk the circle of a player out of every tree and wall (and keep it on the map)
  const L = wdLayout(), R = WDK.R;
  for (let pass = 0; pass < 2; pass++) {
    for (const t of L.trees) { const rr = t[2] * 0.62 + R, dx = x - t[0], dz = z - t[1]; if (Math.abs(dx) > rr || Math.abs(dz) > rr) continue; const d2 = dx * dx + dz * dz; if (d2 < rr * rr) { const d = Math.sqrt(d2) || 0.001; x = t[0] + dx / d * rr; z = t[1] + dz / d * rr; } }
    for (const c of L.circ) { const rr = c[2] + R, dx = x - c[0], dz = z - c[1]; if (Math.abs(dx) > rr || Math.abs(dz) > rr) continue; const d2 = dx * dx + dz * dz; if (d2 < rr * rr) { const d = Math.sqrt(d2) || 0.001; x = c[0] + dx / d * rr; z = c[1] + dz / d * rr; } }
    for (const q of L.rects) {
      const cx = Math.min(q[2], Math.max(q[0], x)), cz = Math.min(q[3], Math.max(q[1], z)), dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= R * R) continue;
      if (d2 > 1e-9) { const d = Math.sqrt(d2), k = (R - d) / d; x += dx * k; z += dz * k; }
      else { const l = x - q[0], rr = q[2] - x, tt = z - q[1], bb = q[3] - z, m = Math.min(l, rr, tt, bb); if (m === l) x = q[0] - R; else if (m === rr) x = q[2] + R; else if (m === tt) z = q[1] - R; else z = q[3] + R; }
    }
  }
  const lim = WDK.HALF - R; return [Math.max(-lim, Math.min(lim, x)), Math.max(-lim, Math.min(lim, z))];
}
/*WD-SHARED:END*/
const WD = { MAX: 14, PETN: 8, FLN: 26, BOTN: 5, DAYPETS: 10, DAYFL: 200, DAYGF: 300, GIFT: 150, PETSTA: 5, PROT: 1.1, SLOW: 1.5, SAFE: 16 };
const WD_WILD = [46, 30, 14, 6, 2.6, 0.9, 0.3];              // how often each rarity shows up (no OG: those stay egg / event / admin only)
const WD_HOLD = [0.7, 1, 1.3, 1.7, 2.1, 2.6, 3.2];           // seconds you must stay next to the pet to make friends
const WD_RUN = [2.4, 3.1, 4, 5.1, 6.3, 7.6, 8.6];            // how fast each rarity runs away (m/s): a rider is faster than all but the very top ones on foot
const WD_EMOTES = ['👋', '💃', '😂', '🎉', '👼', '❤️', '😴', '💪'];
const WD_SAY = ['Hi! 👋', 'Snowball fight? ❄️', 'Follow me!', 'Nice throw!', 'Race you! 🏁', 'Look at that pet!', 'Thank you!', 'Good game!', 'Help, I am frozen! 🥶', 'Merry Christmas! 🎄'];
const wdDay = () => { const d = new Date(); return d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate(); };
function wdUser(u) {   // the Wonderland record on an account: today's limits, throws, pets found and the best track times
  let s = u.wd; if (!s || typeof s !== 'object') s = u.wd = {};
  if (s.d !== wdDay()) { s.d = wdDay(); s.n = 0; s.fl = 0; s.gf = 0; }
  for (const k of ['n', 'fl', 'gf', 'hits', 'caught', 'runs', 'gifts']) if (!(s[k] >= 0)) s[k] = 0;
  if (!s.best || typeof s.best !== 'object') s.best = {};
  for (const t of WD_TRK) if (!(s.best[t.id] > 0)) delete s.best[t.id];
  return s;
}
const wdWorlds = new Map();
let wdSeq = 0;
const wdCount = w => w.ps.reduce((n, p) => n + (p ? 1 : 0), 0);
const wdPlayers = () => { let n = 0; for (const w of wdWorlds.values()) n += wdCount(w); return n; };
const wdInfoMsg = () => ({ t: 'wdinfo', n: wdPlayers(), worlds: wdWorlds.size, win: winOpen() });
const wdSend = (w, obj) => { const s = JSON.stringify(obj); for (const p of w.ps) if (p && p.c) p.c.raw(s); };
function wdMkCode() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; for (;;) { let s = ''; for (let i = 0; i < 4; i++) s += a[Math.floor(Math.random() * a.length)]; if (![...wdWorlds.values()].some(w => w.code === s)) return s; } }
function wdSpot(r) {   // a random free place on the map
  for (let k = 0; k < 40; k++) { const x = (Math.random() * 2 - 1) * (WDK.HALF - 7), z = (Math.random() * 2 - 1) * (WDK.HALF - 7); if (!wdBlocked(x, z, r || 1.5)) return [Math.round(x * 10) / 10, Math.round(z * 10) / 10]; }
  return [0, 30];
}
function wdPetSpot(w) {   // the wild pets like the forest, the snow fields and the igloo camp
  for (let k = 0; k < 60; k++) {
    const r = Math.random(); let x, z;
    if (r < 0.5) { x = -96 + Math.random() * 62; z = -64 + Math.random() * 128; }
    else if (r < 0.7) { x = 26 + Math.random() * 66; z = -96 + Math.random() * 46; }
    else if (r < 0.85) { x = -62 + (Math.random() - 0.5) * 36; z = 62 + (Math.random() - 0.5) * 30; }
    else { x = (Math.random() * 2 - 1) * 92; z = (Math.random() * 2 - 1) * 92; }
    if (wdBlocked(x, z, 1.8) || Math.hypot(x, z) < 22) continue;
    if (w.ps.some(p => p && Math.hypot(p.x - x, p.z - z) < 14)) continue;
    return [Math.round(x * 10) / 10, Math.round(z * 10) / 10];
  }
  return [-70, 0];
}
function wdBotNew(w, k) {
  const [fx, fz] = wdLayout().fort, a = (k / WD.BOTN) * 6.283;
  return { id: ++w.seq, x: fx + Math.cos(a) * 8, z: fz + Math.sin(a) * 8, f: 0, tx: fx, tz: fz, tw: 0, dead: 0 };
}
function wdNewWorld() {
  const w = { id: ++wdSeq, code: wdMkCode(), tm: 0, tick: 0, ps: Array(WD.MAX).fill(null), balls: [], pets: [], flakes: [], bots: [], gift: null, out: [], seq: 0, petT: 1, giftT: 45 + Math.random() * 60, ballId: 0 };
  for (let k = 0; k < WD.FLN; k++) { const [x, z] = wdSpot(1.5); w.flakes.push({ id: ++w.seq, x, z, t: 0 }); }
  for (let k = 0; k < WD.BOTN; k++) w.bots.push(wdBotNew(w, k));
  wdWorlds.set(w.id, w);
  return w;
}
function wdTier() {   // the rarity of a new wild pet
  let r = Math.random() * WD_WILD.reduce((a, b) => a + b, 0);
  for (let i = 0; i < WD_WILD.length; i++) { r -= WD_WILD[i]; if (r < 0) return i; }
  return 0;
}
function wdAddPet(w, pet, at) {
  const ti = Math.max(0, TIERS.indexOf(pet.tier)), [x, z] = at || wdPetSpot(w);
  const q = { id: ++w.seq, pid: pet.id, ti, x, z, f: Math.random() * 6.28, tx: x, tz: z, tw: 0, st: WD.PETSTA, age: 0, life: 150 + Math.random() * 90 };
  w.pets.push(q);
  return q;
}
const wdSpeedOf = p => { const ti = p.rd ? TIERS.indexOf((petById(p.rd) || {}).tier || 'Common') : -1; return wdSpd(ti, p.sled, wdOnIce(p.x, p.z), p.slow > 0); };
const wdMeObj = (w, p) => {
  const u = p.c.user, st = wdUser(u), now = Date.now();
  return { t: 'wdme', fl: u.flakes, rd: p.rd || '', pe: p.peace ? 1 : 0, n: st.n, nm: WD.DAYPETS, f: st.fl, fm: WD.DAYFL, g: st.gf, gm: WD.DAYGF, hits: st.hits, caught: st.caught, gifts: st.gifts, sc: p.sc, best: st.best,
    run: p.run ? { g: p.run.g, k: p.run.k, el: Math.round((now - p.run.t0) / 100) / 10 } : null, spd: r2(wdSpeedOf(p)) };
};
const wdMe = (w, p) => p.c.send(wdMeObj(w, p));
function wdPlayerView(p) { return { i: p.i, n: p.n, cls: p.cls, lk: p.lk, x: r2(p.x), z: r2(p.z), f: r2(p.f), m: p.rd || 0 }; }
function wdInit(w, p) {
  p.c.send({ t: 'wdw', id: w.id, code: w.code, you: p.i, tm: r2(w.tm), win: winOpen() ? 1 : 0, pl: w.ps.filter(Boolean).map(wdPlayerView), fl: w.flakes.filter(f => f.t <= 0).map(f => [f.id, f.x, f.z]), me: wdMeObj(w, p), lb: wdLbAll() });
  wdSnap(w, true);
}
function wdJoin(c, m) {
  const u = c.user; if (!u) return;
  if (c.wd) { wdInit(c.wd.w, c.wd); return; }
  if (c.room || c.queue || c.pen || c.spec || c.sp || c.soc || c.arc || c.sq || c.xw) leaveAll(c);
  tradeDrop(c, `${u.name} went to the Winter Wonderland — trade cancelled.`);
  const code = String((m && m.code) || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  let w = null;
  if (code) {
    w = [...wdWorlds.values()].find(x => x.code === code);
    if (!w) return c.send({ t: 'wddeny', why: 'none' });
    if (wdCount(w) >= WD.MAX) return c.send({ t: 'wddeny', why: 'full' });
  } else {
    const fr = new Set((u.friends || []).map(key));
    const open = [...wdWorlds.values()].filter(x => wdCount(x) < WD.MAX).map(x => ({ x, f: x.ps.filter(q => q && fr.has(key(q.n))).length, n: wdCount(x) })).sort((a, b) => b.f - a.f || b.n - a.n);
    w = open.length ? open[0].x : wdNewWorld();
  }
  const i = w.ps.findIndex(q => !q), st = wdUser(u);
  const a = Math.random() * 6.283, p = { c, w, i, n: u.name, cls: u.cls || 'knight', lk: u.look || {}, x: Math.sin(a) * 3, z: 24 + Math.cos(a) * 3, f: Math.PI, mvT: Date.now(), cd: 0, slow: 0, prot: 2, rd: '', sled: false, peace: false, cat: null, run: null, sc: 0, hit: 0, runCd: 0, emT: 0, syT: 0, tst: {}, tpT: 0, capMsg: 0 };
  w.ps[i] = p; c.wd = p;
  wdInit(w, p);
  for (const q of w.ps) if (q && q !== p) q.c.send({ t: 'wdj', p: wdPlayerView(p) });
  w.out.push({ k: 'join', i, n: p.n });
  all(wdInfoMsg());
}
function wdLeave(c, tell) {
  const p = c.wd; if (!p) return;
  const w = p.w; c.wd = null;
  w.ps[p.i] = null;
  wdSend(w, { t: 'wdq', i: p.i, n: p.n });
  if (!wdCount(w)) wdWorlds.delete(w.id);
  const st = c.user && c.user.wd; if (st) st.seen = Date.now();
  saveSoon();
  if (tell) { c.send({ t: 'wdleft' }); sendMe(c); }
  all(wdInfoMsg());
}
/* ---------- gifts, flakes, pay ---------- */
function wdPayUser(u, n) {   // snowflakes from the winter mini games, gifts and tracks go through here (a daily limit keeps the shop fair); returns how many were paid
  const st = wdUser(u), room = Math.max(0, WD.DAYGF - st.gf), g = Math.min(Math.max(0, Math.floor(n)), room);
  if (g > 0) { st.gf += g; u.flakes = Math.min(1e9, u.flakes + g); saveSoon(); }
  return g;
}
function wdPay(p, n, why) {
  const g = wdPayUser(p.c.user, n);
  if (g < n && g <= 0) toast(p.c, `❄️ You reached today's limit of ${WD.DAYGF} bonus snowflakes. Come back tomorrow!`, '');
  return g;
}
function wdGiftSpawn(w) {
  const [x, z] = wdSpot(2.5);
  w.gift = { id: ++w.seq, x, z, t0: w.tm };
  w.out.push({ k: 'giftnew', x, z });
  for (const p of w.ps) if (p) toast(p.c, '🎁 A gift balloon landed on the map! Follow the arrow and grab it first!', 'ach');
}
function wdGiftGet(w, p) {
  const u = p.c.user, st = wdUser(u), g = w.gift; w.gift = null;
  const r = Math.random(); let txt = '';
  if (r < 0.58) { const n = wdPay(p, flx(18 + Math.floor(Math.random() * 25)), 'gift'); txt = n > 0 ? `❄️ +${n}` : '❄️ 0 (today\'s limit)'; }
  else if (r < 0.78) { const n = 150 * u.level + 400; editUser(u, x => { x.coins += n; }); txt = `🪙 +${n}`; }
  else if (r < 0.9) { const e = rollEgg('snow'); editUser(u, x => { addPet(x, e.p.id, 1); if (e.shiny) x.sh[e.p.id] = true; x.q.eggs += 1; x.st.eggs += 1; }); p.c.send({ t: 'hatch', list: [{ id: e.p.id, tier: e.tier, shiny: e.shiny }], kind: 'snow' }); txt = '🥚 a winter egg!'; }
  else { const n = drapx(8); editUser(u, x => { x.drapkins += n; }); txt = `🎃 +${n}`; }
  st.gifts += 1; saveSoon();
  w.out.push({ k: 'gift', i: p.i, n: p.n, x: r2(g.x), z: r2(g.z), txt });
  wdMe(w, p);
}
/* ---------- the three tracks (time trials) ---------- */
function wdLbAll() { const lb = (DB.wd && DB.wd.lb) || {}, o = {}; for (const t of WD_TRK) o[t.id] = (lb[t.id] || []).slice(0, 5); return o; }
function wdBoard(id, name, ms) {   // → the place on the all-time board (1 = a world record)
  DB.wd = DB.wd || { lb: {} }; DB.wd.lb = DB.wd.lb || {};
  let a = DB.wd.lb[id] || (DB.wd.lb[id] = []);
  const old = a.find(r => r[0] === name);
  if (old) { if (ms >= old[1]) return 0; old[1] = ms; } else a.push([name, ms]);
  a.sort((x, y) => x[1] - y[1]); DB.wd.lb[id] = a = a.slice(0, 10); saveSoon();
  return a.findIndex(r => r[0] === name) + 1;
}
function wdRunStart(w, p, g) {
  const t = WD_TRK[g], now = Date.now();
  if (t.need === 'pet' && !p.rd) { if (now - (p.tst[g] || 0) > 6000) { p.tst[g] = now; toast(p.c, `🦌 ${t.n}: ride one of your pets first (🐾 button), then cross the start gate.`, ''); } return; }
  if (t.need === 'foot' && p.rd) { if (now - (p.tst[g] || 0) > 6000) { p.tst[g] = now; toast(p.c, `⛸️ ${t.n} is a skating race: hop off your pet first.`, ''); } return; }
  if (t.need === 'sled') { p.rd = ''; p.sled = true; }
  p.run = { g, k: 1, t0: now };
  p.cat = null;
  w.out.push({ k: 'run', i: p.i, g });
  wdMe(w, p);
}
function wdRunEnd(w, p, why) {
  const was = p.run; p.run = null; if (p.sled) p.sled = false;
  if (was && why) toast(p.c, why, '');
  wdMe(w, p);
}
function wdRunFinish(w, p) {
  const r = p.run, t = WD_TRK[r.g], ms = Date.now() - r.t0, u = p.c.user, st = wdUser(u);
  p.run = null; p.sled = false; p.runCd = Date.now() + 3000;
  if (ms < t.min * 1000) { toast(p.c, 'That lap was too fast to be real — it does not count.', 'bad'); return wdMe(w, p); }
  st.runs += 1;
  const pb = !(st.best[t.id] > 0) || ms < st.best[t.id];
  if (pb) st.best[t.id] = ms;
  const place = wdBoard(t.id, p.n, ms);
  const fl = wdPay(p, flx(8 + (pb ? 10 : 0) + (place === 1 ? 40 : place > 0 && place <= 3 ? 15 : 0)), 'run');
  w.out.push({ k: 'finish', i: p.i, n: p.n, g: r.g, ms, pb: pb ? 1 : 0, place, fl });
  wdSend(w, { t: 'wdlb', lb: wdLbAll() });
  saveSoon(); wdMe(w, p);
}
function wdRuns(w, p, now) {
  if (p.run) {
    const t = WD_TRK[p.run.g], gt = t.gates[p.run.k];
    if (now - p.run.t0 > t.max * 1000) return wdRunEnd(w, p, `⏱️ ${t.n}: time is up. Cross the start gate to try again.`);
    if (t.need === 'pet' && !p.rd) return wdRunEnd(w, p, `🦌 ${t.n} stopped: you got off your pet.`);
    if (t.need === 'foot' && p.rd) return wdRunEnd(w, p, `⛸️ ${t.n} stopped: you got on a pet.`);
    if (Math.hypot(p.x - gt[0], p.z - gt[1]) < t.r) { p.run.k += 1; w.out.push({ k: 'gate', i: p.i, g: p.run.g, n: p.run.k }); if (p.run.k >= t.gates.length) wdRunFinish(w, p); else wdMe(w, p); }
    return;
  }
  if (now < p.runCd) return;
  for (let g = 0; g < WD_TRK.length; g++) { const s = WD_TRK[g].gates[0]; if (Math.hypot(p.x - s[0], p.z - s[1]) < WD_TRK[g].r) { wdRunStart(w, p, g); return; } }
}
/* ---------- snowballs, wild pets, flakes: one step of a world ---------- */
function wdHit(w, b, p, q, bot) {   // ball b (thrown by p) hit player q (or a snowbot)
  const x = bot ? bot.x : q.x, z = bot ? bot.z : q.z;
  w.out.push({ k: 'hit', b: b.id, i: p.i, t: bot ? -1 : q.i, x: r2(x), z: r2(z) });
  const st = wdUser(p.c.user);
  p.sc += 1;
  if (bot) { bot.dead = 5; st.bots = (st.bots || 0) + 1; wdMe(w, p); return; }
  q.slow = WD.SLOW; q.prot = WD.PROT; q.cat = null;
  st.hits += 1;
  if (st.hits % 8 === 0) { const n = wdFlakeGet(p, 3); if (n > 0) w.out.push({ k: 'bonus', i: p.i, txt: `❄️ +${n}` }); }
  q.c.send({ t: 'toast', text: `❄️ ${p.n} got you with a snowball!`, kind: '' });
  wdMe(w, p);
}
function wdFlakeGet(p, n) {   // snowflakes picked up from the map (and from fights): counted against today's map limit
  const u = p.c.user, st = wdUser(u);
  if (st.fl >= WD.DAYFL) { if (Date.now() - p.capMsg > 20000) { p.capMsg = Date.now(); toast(p.c, `❄️ You found today's ${WD.DAYFL} map snowflakes. Gifts, mini games and the tracks still give more!`, ''); } return 0; }
  st.fl += 1;
  const g = flx(n); u.flakes = Math.min(1e9, u.flakes + g); saveSoon();
  return g;
}
function wdCaught(w, p, q) {
  const c = p.c, u = c.user, shiny = Math.random() < 0.03;
  w.pets = w.pets.filter(z => z !== q); p.cat = null;
  editUser(u, x => { addPet(x, q.pid, 1); if (shiny) x.sh[q.pid] = true; const s = wdUser(x); s.n += 1; s.caught += 1; });
  w.out.push({ k: 'got', i: p.i, n: p.n, pid: q.pid, x: r2(q.x), z: r2(q.z), ti: q.ti });
  c.send({ t: 'hatch', list: [{ id: q.pid, tier: TIERS[q.ti], shiny }], kind: 'snow' });
  wdMe(w, p);
}
function wdStep(w, dt) {
  w.tm += dt; w.tick += 1;
  const ps = w.ps.filter(Boolean), now = Date.now();
  for (const p of ps) {
    if (p.cd > 0) p.cd -= dt;
    if (p.slow > 0) p.slow = Math.max(0, p.slow - dt);
    if (p.prot > 0) p.prot -= dt;
    if (p.rd && !(p.c.user.pets[p.rd] > 0)) { p.rd = ''; wdMe(w, p); }   // the pet was traded or sold: you are on foot again
    wdRuns(w, p, now);
  }
  // snowballs fly straight; the client draws them from the throw and only needs to hear about hits
  for (let k = w.balls.length - 1; k >= 0; k--) {
    const b = w.balls[k], o = w.ps[b.o];
    const ox = b.x, oz = b.z; b.x += b.vx * dt; b.z += b.vz * dt; b.d += WDK.BALL_V * dt;
    let done = b.d > WDK.RANGE || Math.abs(b.x) > WDK.HALF || Math.abs(b.z) > WDK.HALF;
    if (!done && o && o.c) {
      const safeB = Math.hypot(b.x, b.z) < WD.SAFE;
      for (const q of ps) {
        if (q === o || q.prot > 0 || q.peace || safeB) continue;
        if (wdSegD(q.x, q.z, ox, oz, b.x, b.z) < 1) { wdHit(w, b, o, q, null); done = true; break; }
      }
      if (!done) for (const bt of w.bots) if (bt.dead <= 0 && wdSegD(bt.x, bt.z, ox, oz, b.x, b.z) < 1.1) { wdHit(w, b, o, null, bt); done = true; break; }
    }
    if (done) w.balls.splice(k, 1);
  }
  // the snowbots wander about the snow fort
  const [fx, fz] = wdLayout().fort;
  for (const bt of w.bots) {
    if (bt.dead > 0) { bt.dead -= dt; if (bt.dead <= 0) { bt.x = fx + (Math.random() - 0.5) * 20; bt.z = fz + (Math.random() - 0.5) * 20; } continue; }
    bt.tw -= dt;
    if (bt.tw <= 0) { bt.tw = 1.5 + Math.random() * 2.5; bt.tx = fx + (Math.random() - 0.5) * 24; bt.tz = fz + (Math.random() - 0.5) * 24; }
    const dx = bt.tx - bt.x, dz = bt.tz - bt.z, d = Math.hypot(dx, dz);
    if (d > 0.3) { bt.x += dx / d * 2.6 * dt; bt.z += dz / d * 2.6 * dt; bt.f = Math.atan2(dx, dz); }
  }
  // wild winter pets: only while the winter event is open
  const winter = winOpen();
  w.petT -= dt;
  if (winter && ps.length && w.petT <= 0) { w.petT = 4 + Math.random() * 5; if (w.pets.length < WD.PETN) { const pool = WIN_BY_TIER[TIERS[wdTier()]]; if (pool && pool.length) wdAddPet(w, pick(pool)); } }
  for (let k = w.pets.length - 1; k >= 0; k--) {
    const q = w.pets[k]; q.age += dt;
    if (q.age > q.life || (!winter && !q.fix) || !ps.length) { w.out.push({ k: 'poof', x: r2(q.x), z: r2(q.z) }); w.pets.splice(k, 1); continue; }
    let near = null, nd = 1e9;
    for (const p of ps) { const d = Math.hypot(p.x - q.x, p.z - q.z); if (d < nd) { nd = d; near = p; } }
    const held = ps.some(p => p.cat && p.cat.id === q.id);
    let sp = 0;
    if (held) { sp = 0; q.st = Math.min(WD.PETSTA, q.st + dt * 0.5); }
    else if (near && nd < (near.rd ? 13 : 10)) {
      const ax = q.x - near.x, az = q.z - near.z, d = Math.hypot(ax, az) || 1, side = Math.sin(q.age * 1.7) * 0.5;
      q.tx = q.x + (ax / d + az / d * side) * 6; q.tz = q.z + (az / d - ax / d * side) * 6;
      if (q.st > 0) { sp = WD_RUN[q.ti]; q.st -= dt; } else sp = WD_RUN[q.ti] * 0.3;
    } else {
      q.st = Math.min(WD.PETSTA, q.st + dt * 0.6);
      q.tw -= dt; if (q.tw <= 0) { q.tw = 3 + Math.random() * 4; const a = Math.random() * 6.283, r = 3 + Math.random() * 9; q.tx = q.x + Math.cos(a) * r; q.tz = q.z + Math.sin(a) * r; }
      sp = 1.3;
    }
    if (sp > 0) {
      const dx = q.tx - q.x, dz = q.tz - q.z, d = Math.hypot(dx, dz);
      if (d > 0.2) { q.f = Math.atan2(dx, dz); q.x += dx / d * Math.min(d, sp * dt); q.z += dz / d * Math.min(d, sp * dt); }
      const lim = WDK.HALF - 2; q.x = Math.max(-lim, Math.min(lim, q.x)); q.z = Math.max(-lim, Math.min(lim, q.z));
    }
    q.run = sp > 2 ? 1 : 0;
  }
  // making friends with a wild pet: stay close and keep holding the button
  for (const p of ps) {
    if (!p.cat) continue;
    const q = w.pets.find(z => z.id === p.cat.id);
    if (!q || p.slow > 0) { p.cat = null; continue; }
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d > WDK.GRAB + 1.2) { p.cat.lost += dt; p.cat.t = Math.max(0, p.cat.t - dt * 2); if (p.cat.lost > 0.8) p.cat = null; continue; }
    p.cat.lost = 0; p.cat.t += dt;
    if (p.cat.t >= WD_HOLD[q.ti]) wdCaught(w, p, q);
  }
  // snowflakes
  for (const f of w.flakes) {
    if (f.t > 0) { f.t -= dt; if (f.t <= 0) { const [x, z] = wdSpot(1.5); f.x = x; f.z = z; f.t = 0; w.out.push({ k: 'fl', id: f.id, x, z }); } continue; }
    for (const p of ps) if (Math.hypot(p.x - f.x, p.z - f.z) < WDK.FLR) {
      const n = wdFlakeGet(p, 1);
      if (n > 0 || wdUser(p.c.user).fl >= WD.DAYFL) { f.t = 25 + Math.random() * 12; w.out.push({ k: 'flx', id: f.id, i: p.i, n }); if (n > 0) wdMe(w, p); break; }
    }
  }
  // the gift balloon
  if (w.gift) {
    if (w.tm - w.gift.t0 > 95) { w.out.push({ k: 'giftgone' }); w.gift = null; }
    else for (const p of ps) if (Math.hypot(p.x - w.gift.x, p.z - w.gift.z) < 2.8) { wdGiftGet(w, p); break; }
  } else if (ps.length) { w.giftT -= dt; if (w.giftT <= 0) { w.giftT = WD.GIFT * (0.8 + Math.random() * 0.5); wdGiftSpawn(w); } }
  if (w.tick % 2 === 0) wdSnap(w, false);
  if (w.tick % 20 === 0) for (const p of ps) wdMe(w, p);
}
function wdSnap(w, solo) {
  const o = { t: 'wds', tm: r2(w.tm), pl: [], pt: [], bt: [] };
  for (const p of w.ps) if (p) o.pl.push([p.i, r2(p.x), r2(p.z), r2(p.f), (p.slow > 0 ? 1 : 0) | (p.cat ? 2 : 0) | (p.sled ? 4 : 0) | (p.peace ? 8 : 0) | (p.run ? 16 : 0), p.rd || 0, p.sc, p.cat ? r2(p.cat.t / WD_HOLD[(w.pets.find(z => z.id === p.cat.id) || { ti: 0 }).ti]) : 0]);
  for (const q of w.pets) o.pt.push([q.id, q.pid, r2(q.x), r2(q.z), r2(q.f), q.run, q.ti]);
  for (const b of w.bots) if (b.dead <= 0) o.bt.push([b.id, r2(b.x), r2(b.z), r2(b.f)]);
  if (w.gift) o.gf = [r2(w.gift.x), r2(w.gift.z), Math.max(0, Math.ceil(95 - (w.tm - w.gift.t0)))];
  if (w.tick % 20 === 0 || solo) o.fl = w.flakes.filter(f => f.t <= 0).map(f => [f.id, f.x, f.z]);
  if (w.out.length) { o.ev = w.out; w.out = []; }
  wdSend(w, o);
}
function wdTick() {
  if (!wdWorlds.size) return;
  for (const w of wdWorlds.values()) { try { wdStep(w, DT); } catch (e) { console.error('wonderland', e.stack || e.message); } }
}
/* ---------- what the players can do ---------- */
H.wdinfo = c => c.send(wdInfoMsg());
H.wdjoin = (c, m) => { wdJoin(c, m); };
H.wdleave = c => { if (c.wd) wdLeave(c, true); };
H.wdm = (c, m) => {   // the client says where it is; the server only lets it move at the speed of its mount
  const p = c.wd; if (!p) return;
  const nx = Number(m.x), nz = Number(m.z), f = Number(m.f);
  if (!Number.isFinite(nx) || !Number.isFinite(nz)) return;
  const now = Date.now(), dt = Math.min(0.5, (now - p.mvT) / 1000); p.mvT = now;
  const allow = wdSpeedOf(p) * dt * 1.5 + 1;
  let dx = nx - p.x, dz = nz - p.z; const d = Math.hypot(dx, dz);
  if (d > allow) { dx *= allow / d; dz *= allow / d; }
  const lim = WDK.HALF - 0.5;
  p.x = Math.max(-lim, Math.min(lim, p.x + dx)); p.z = Math.max(-lim, Math.min(lim, p.z + dz));
  if (Number.isFinite(f)) p.f = f;
};
H.wdthrow = (c, m) => {
  const p = c.wd; if (!p || p.cd > 0) return;
  const a = Number(m.a); if (!Number.isFinite(a)) return;
  if (p.peace) { if (Date.now() - (p.tst.peace || 0) > 5000) { p.tst.peace = Date.now(); toast(c, '👼 Peace mode is on: switch it off (👼 button) to throw snowballs.', ''); } return; }
  p.cd = WDK.CD; p.cat = null;
  const w = p.w, sx = Math.sin(a), sz = Math.cos(a);
  if (w.balls.length > 120) w.balls.shift();
  const b = { id: ++w.ballId, o: p.i, x: p.x + sx * 0.9, z: p.z + sz * 0.9, vx: sx * WDK.BALL_V, vz: sz * WDK.BALL_V, d: 0 };
  w.balls.push(b);
  w.out.push({ k: 'throw', b: b.id, i: p.i, x: r2(b.x), z: r2(b.z), a: r2(a) });
};
H.wdride = (c, m) => {
  const p = c.wd; if (!p) return;
  const pid = String((m && m.pid) || '');
  if (!pid) { p.rd = ''; return wdMe(p.w, p); }
  if (p.sled) return toast(c, '🛷 Finish the sled run first.', '');
  const pet = petById(pid); if (!pet || !(c.user.pets[pid] > 0)) return toast(c, 'You do not own that pet.', 'bad');
  p.rd = pid; p.cat = null;
  p.w.out.push({ k: 'ride', i: p.i, pid });
  wdMe(p.w, p);
};
H.wdcatch = (c, m) => {
  const p = c.wd; if (!p || p.slow > 0 || p.sled) return;
  const w = p.w, q = w.pets.find(z => z.id === (m.id | 0)); if (!q) return;
  const st = wdUser(c.user);
  if (st.n >= WD.DAYPETS) return toast(c, `🐾 You made friends with ${WD.DAYPETS} wild pets today — the limit. Come back tomorrow!`, '');
  if (Math.hypot(q.x - p.x, q.z - p.z) > WDK.GRAB + 1) { if (Date.now() - (p.tst.near || 0) > 4000) { p.tst.near = Date.now(); toast(c, 'Get closer to the pet first.', ''); } return; }
  if (w.ps.some(o => o && o !== p && o.cat && o.cat.id === q.id)) return toast(c, 'Somebody else is already making friends with it!', '');
  p.cat = { id: q.id, t: 0, lost: 0 };
};
H.wdcatchstop = c => { if (c.wd) c.wd.cat = null; };
H.wdemote = (c, m) => { const p = c.wd; if (!p || Date.now() - p.emT < 600) return; const k = m.k | 0; if (k < 0 || k >= WD_EMOTES.length) return; p.emT = Date.now(); p.w.out.push({ k: 'emote', i: p.i, e: k }); };
H.wdsay = (c, m) => { const p = c.wd; if (!p || Date.now() - p.syT < 900) return; const k = m.k | 0; if (k < 0 || k >= WD_SAY.length) return; p.syT = Date.now(); p.w.out.push({ k: 'say', i: p.i, q: k }); };
H.wdpeace = (c, m) => { const p = c.wd; if (!p) return; p.peace = Boolean(m && m.on); wdMe(p.w, p); toast(c, p.peace ? '👼 Peace mode ON: snowballs cannot hit you (and you cannot throw).' : '❄️ Peace mode OFF: it is a snowball fight again!', ''); };
H.wdtp = (c, m) => {
  const p = c.wd; if (!p) return;
  const now = Date.now(); if (now - p.tpT < 2500) return toast(c, 'Wait a moment before you teleport again.', '');
  const to = WD_TP[String(m.to)]; if (!to) return;
  p.tpT = now; p.x = to[0] + (Math.random() - 0.5) * 2; p.z = to[1] + (Math.random() - 0.5) * 2; p.cat = null; p.mvT = now;
  if (p.run) wdRunEnd(p.w, p, null);
  p.w.out.push({ k: 'tp', i: p.i, x: r2(p.x), z: r2(p.z) });
};
H.wdlb = c => c.send({ t: 'wdlb', lb: wdLbAll() });
H.wdinvite = (c, m) => {
  const p = c.wd; if (!p || !m) return;
  const to = online.get(key(m.to)); if (!to || to === c || !to.user) return toast(c, 'That friend is not online.', '');
  if (!(c.user.friends || []).some(f => key(f) === key(to.user.name))) return toast(c, 'You can only invite your friends.', '');
  if (to.wd && to.wd.w === p.w) return toast(c, `${to.user.name} is already here!`, '');
  to.send({ t: 'wdinv', from: c.user.name, code: p.w.code });
  toast(c, `📨 Invited ${to.user.name}.`, 'good');
};
/* ---------- admin ---------- */
def('wd', 'wd   (the Winter Wonderland: worlds, players, wild pets — and its commands)', WDC, () => {
  const ws = [...wdWorlds.values()];
  return `❄️ Winter Wonderland: ${ws.length} world(s), ${wdPlayers()} player(s). Wild winter pets appear while the winter event is ${winOpen() ? 'OPEN (they are out now)' : 'CLOSED (none right now)'}.\n` +
    (ws.map(w => `  #${w.id} code ${w.code}: ${wdCount(w)}/${WD.MAX} (${w.ps.filter(Boolean).map(p => p.n).join(', ') || 'empty'}), ${w.pets.length} wild pet(s), ${w.flakes.filter(f => f.t <= 0).length} flakes${w.gift ? ', a gift balloon' : ''}`).join('\n') || '  nobody is there right now.') +
    '\nCommands:  wdspawn [pet|rarity]   wdgift   wdkick <user>   wdreset <user>   wdtop';
});
def('wdspawn', 'wdspawn [pet|rarity|random]   (a wild winter pet appears next to you in the Wonderland: wdspawn Mythic · wdspawn snowmansupreme)', WDC, (c, a) => {
  const p = c.wd; if (!p) return 'Go to the Winter Wonderland first (open PLAY, then ❄️ WINTER WONDERLAND).';
  const k = key(a[0] || 'random'), tr = tierArg(k);
  const pet = k === 'random' ? pick(WIN_PETS) : tr ? pick(WIN_BY_TIER[tr]) : winPetArg(k);
  if (!pet) return 'No such winter pet or rarity. (winterlist shows them)';
  const q = wdAddPet(p.w, pet, [Math.max(-95, Math.min(95, p.x + Math.sin(p.f) * 6)), Math.max(-95, Math.min(95, p.z + Math.cos(p.f) * 6))]); q.fix = 1; q.life = 600;
  return `A wild ${pet.n} (${pet.tier}) appeared next to you.`;
});
def('wdgift', 'wdgift   (a gift balloon lands in your Wonderland world)', WDC, c => { const p = c.wd; if (!p) return 'Go to the Winter Wonderland first.'; wdGiftSpawn(p.w); return 'A gift balloon landed.'; });
def('wdkick', 'wdkick <user>   (send a player out of the Wonderland)', WDC, (c, a) => { const cn = pickConn(a[0] || ''); if (!cn || !cn.wd) return 'That player is not in the Wonderland.'; wdLeave(cn, true); return `${cn.user.name} was sent out.`; });
def('wdreset', 'wdreset <user>   (give a player a fresh day: wild pets, map flakes and bonus flakes)', WDC, (c, a) => {
  const t = (a[0] ? pickConn(a[0]) : c); if (!t || !t.user) return 'No such player online.';
  const st = wdUser(t.user); st.n = 0; st.fl = 0; st.gf = 0; saveSoon(); if (t.wd) wdMe(t.wd.w, t.wd); return `${t.user.name}: today's Wonderland limits are reset.`;
});
def('wdtop', 'wdtop   (the all-time best times on the three tracks)', WDC, () => WD_TRK.map(t => `${t.e} ${t.n}: ` + (((DB.wd && DB.wd.lb && DB.wd.lb[t.id]) || []).slice(0, 5).map((r, i) => `${i + 1}. ${r[0]} ${(r[1] / 1000).toFixed(2)}s`).join(' · ') || 'no times yet')).join('\n'));
/*WD:END*/

/*SQ:BEGIN — generated from srcsq/sq_server.js (do not edit between the markers by hand without updating the source)*/
/* =====================================================================================================
   v15 — THE SHAPE GAMES: an arena that the ADMINS run (they are the Game Masters) and everybody else plays.
   The Game Masters open an arena, hand out the cookie shapes, switch the lights between green and red, and decide who is out.
   Rounds: Red Light, Green Light (run to the line, freeze on red) · Cookie Carving (trace your shape without cracking it) · Tug of War (tap!).
   The server owns the rules: where everybody is, who moved on red, how far a cookie is carved (it checks that nobody is faster than a real hand),
   who is safe and who is out. The Game Masters can overrule anything with one tap. Play coins only; the prize is set by the Game Master (and capped).
   Original names and look: no real show, brand or character is used.
   ===================================================================================================== */
const SQ = { MAX: 60, GMS: 8, W: 480, L: 1000, SPEED: 72, GRACE: 0.8, MOVE: 7, DAYCAP: 5000, PART: 25, PRIZE: 100000, CD: 3000 };
const SQ_SHAPES = [   // cookie shapes: id, name, glyph, difficulty (1 easy … 5 hard), the fastest time (seconds) anybody could carve it in
  { id: 'circle', n: 'Circle', e: '⚪', d: 1, min: 9 },
  { id: 'triangle', n: 'Triangle', e: '🔺', d: 2, min: 12 },
  { id: 'heart', n: 'Heart', e: '❤️', d: 3, min: 15 },
  { id: 'moon', n: 'Moon', e: '🌙', d: 4, min: 17 },
  { id: 'star', n: 'Star', e: '⭐', d: 5, min: 20 },
  { id: 'bolt', n: 'Lightning', e: '⚡', d: 5, min: 20 }
];
const SQ_GAMES = { rl: ['Red Light, Green Light', '🚦'], ck: ['Cookie Carving', '🍪'], tw: ['Tug of War', '🪢'] };
const sqRooms = new Map();
let sqSeq = 0, sqInfoSig = '', sqInfoAt = 0;
const sqDay = () => new Date().toISOString().slice(0, 10);
function sqUser(u) {   // the Shape Games record on an account: games, wins, rounds survived and the play coins won today
  let s = u.sq; if (!s || typeof s !== 'object' || Array.isArray(s)) s = u.sq = {};
  if (s.d !== sqDay()) { s.d = sqDay(); s.c = 0; }
  for (const k of ['g', 'w', 'rd', 'c']) if (!(s[k] >= 0)) s[k] = 0;
  return s;
}
const sqIsGM = c => Boolean(c && c.user && c.user.admin);
const sqPlayers = r => r.ps.filter(Boolean);
const sqCount = r => sqPlayers(r).length;
const sqNum = n => String(n).padStart(3, '0');
const sqShapeIx = id => SQ_SHAPES.findIndex(s => s.id === id);
const sqRndShape = () => SQ_SHAPES[Math.floor(Math.random() * SQ_SHAPES.length)].id;
function sqMkCode() { for (;;) { let s = ''; for (let i = 0; i < 4; i++) s += 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]; if (![...sqRooms.values()].some(r => r.code === s)) return s; } }
function sqAudience(r) { const a = []; for (const c of r.gms) a.push(c); for (const p of r.ps) if (p && p.c) a.push(p.c); for (const c of r.specs) a.push(c); return a; }
function sqSendAll(r, o) { const s = JSON.stringify(o); for (const c of sqAudience(r)) { try { c.raw(s); } catch (_) { /* gone */ } } }
const sqInfoMsg = () => ({ t: 'sqinfo', arenas: [...sqRooms.values()].filter(r => r.opt.pub).map(r => ({ id: r.id, code: r.code, host: r.host, n: sqCount(r), st: r.st, g: r.g, rd: r.rd })), total: sqRooms.size });
function sqLog(r, text) { r.log.push({ t: Date.now(), text }); if (r.log.length > 40) r.log.shift(); }
function sqEv(r, ev, text) { if (text) sqLog(r, text); sqSendAll(r, Object.assign({ t: 'sqev', rd: r.rd }, ev, text ? { txt: text } : {})); r.dirty = true; }
function sqNewRoom(c, pub) {
  return { id: ++sqSeq, code: sqMkCode(), host: c.user.name, hostKey: key(c.user.name), st: 'lobby', g: null, rd: 0, opt: { auto: 0, dur: 75, cracks: 5, prize: 1000, twDur: 20, pub: pub ? 1 : 0 }, ps: [], gms: new Set(), specs: new Set(), rl: null, tw: null, log: [], t0: 0, go: 0, tEnd: 0, dur: 0, snT: 0, dirty: true, made: Date.now() };
}
function sqSeat(r, c) {   // a new contestant gets the lowest free number
  let n = 1; while (r.ps[n]) n++;
  const u = c.user, p = { n, c, name: u.name, cls: u.cls || 'knight', lk: u.look || {}, st: 'in', x: SQ.W / 2, y: 0, mvT: Date.now(), bud: 0, rx: 0, ry: 0, caught: 0, fin: 0, shape: '', cov: 0, crk: 0, t0: 0, team: 0, taps: 0, lastTap: 0, left: 0, played: 0, outRd: 0 };
  r.ps[n] = p; c.sq = { r, n, gm: false };
  return p;
}
function sqRoomMsg(r, c) {
  const a = c.sq || {};
  return { t: 'sqroom', id: r.id, code: r.code, host: r.host, st: r.st, g: r.g, rd: r.rd, opt: r.opt, shapes: SQ_SHAPES, games: SQ_GAMES, you: { n: a.n || 0, gm: a.gm ? 1 : 0 }, gms: [...r.gms].map(x => (x.user ? x.user.name : '?')), ros: sqPlayers(r).map(p => ({ n: p.n, name: p.name, cls: p.cls, lk: p.lk })), W: SQ.W, L: SQ.L, log: r.log.slice(-30).map(l => l.text) };
}
function sqSnapMsg(r) {   // the part that changes all the time: [number, status (0 in, 1 safe, 2 out), x, y, caught + 16 if gone, progress (cookie % / taps / finish place), cookie cracks, shape, team]
  const now = Date.now(), live = r.st === 'live';
  const ps = sqPlayers(r).map(p => [p.n, p.st === 'in' ? 0 : p.st === 'safe' ? 1 : 2, Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, p.caught + (p.left ? 16 : 0), r.g === 'ck' ? Math.round(p.cov * 100) : r.g === 'tw' ? p.taps : p.fin, p.crk, p.shape ? sqShapeIx(p.shape) : -1, p.team]);
  const m = { t: 'sqs', st: r.st, g: r.g, rd: r.rd, cd: live ? Math.max(0, Math.round((r.go - now) / 100) / 10) : 0, tl: live ? Math.max(0, Math.round((r.tEnd - Math.max(now, r.go)) / 100) / 10) : 0, dur: r.dur, light: r.rl ? r.rl.light : '', auto: r.rl && r.rl.auto ? 1 : 0, ps, nin: sqPlayers(r).filter(p => p.st !== 'out').length, opt: r.opt, host: r.host, gms: [...r.gms].map(x => (x.user ? x.user.name : '?')) };
  if (r.g === 'tw') { const t = sqTugScore(r); m.tw = [Math.round(t[0] * 10) / 10, Math.round(t[1] * 10) / 10]; }
  return m;
}
function sqSnap(r) { r.snT = Date.now(); r.dirty = false; sqSendAll(r, sqSnapMsg(r)); }
function sqRoomAll(r) { for (const c of sqAudience(r)) { try { c.send(sqRoomMsg(r, c)); } catch (_) { /* gone */ } } sqSnap(r); sqInfoSig = ''; }
function sqResend(c) { const a = c.sq; if (!a) return; c.send(sqRoomMsg(a.r, c)); c.send(sqSnapMsg(a.r)); }
function sqPay(u, n) {   // play coins from a Shape Game (a daily limit keeps it fair); returns how many were paid
  const st = sqUser(u), room = Math.max(0, SQ.DAYCAP - st.c), g = Math.min(Math.max(0, Math.floor(n)), room);
  if (g > 0) { st.c += g; editUser(u, x => { x.coins += g; }); }
  return g;
}
/* ---------- opening, joining, leaving ---------- */
function sqOpen(c, m) {
  const u = c.user; if (!u) return;
  if (!sqIsGM(c)) return toast(c, '🔺 Only admins can host a Shape Game.', 'bad');
  if (c.sq) { sqResend(c); return; }
  if (c.room || c.queue || c.pen || c.spec || c.sp || c.soc || c.arc || c.wd || c.xw) leaveAll(c);
  tradeDrop(c, `${u.name} opened a Shape Game — trade cancelled.`);
  const r = sqNewRoom(c, !(m && m.pub === 0));
  sqRooms.set(r.id, r); r.gms.add(c); c.sq = { r, n: 0, gm: true };
  sqLog(r, `${u.name} opened the arena`);
  sqRoomAll(r);
}
function sqJoin(c, m) {
  const u = c.user; if (!u) return;
  if (c.sq) { sqResend(c); return; }
  const code = String((m && m.code) || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  let r = null;
  if (m && m.id) { r = sqRooms.get(Number(m.id)); if (r && !r.opt.pub && !sqIsGM(c)) return c.send({ t: 'sqdeny', why: 'private' }); }
  else if (code) r = [...sqRooms.values()].find(x => x.code === code);
  else r = [...sqRooms.values()].filter(x => x.opt.pub).sort((a, b) => sqCount(b) - sqCount(a))[0];
  if (!r) return c.send({ t: 'sqdeny', why: 'none' });
  const gm = sqIsGM(c) && !(m && m.play);
  if (gm && r.gms.size >= SQ.GMS) return c.send({ t: 'sqdeny', why: 'gmfull' });
  if (c.room || c.queue || c.pen || c.spec || c.sp || c.soc || c.arc || c.wd || c.xw) leaveAll(c);
  tradeDrop(c, `${u.name} joined a Shape Game — trade cancelled.`);
  if (gm) { r.gms.add(c); c.sq = { r, n: 0, gm: true }; sqLog(r, `${u.name} joined as a Game Master`); }
  else {
    const back = sqPlayers(r).find(p => key(p.name) === key(u.name));   // a player who left (or lost the connection) comes back to the same number
    if (back) {
      if (back.c && back.c !== c) { const o = back.c; o.sq = null; try { o.send({ t: 'sqleft', why: 'You joined again somewhere else.' }); } catch (_) { /* gone */ } }
      back.c = c; back.left = 0; c.sq = { r, n: back.n, gm: false };
    } else if (r.st === 'lobby' && sqCount(r) < SQ.MAX) { const p = sqSeat(r, c); sqLog(r, `${sqNum(p.n)} ${u.name} joined`); }
    else { r.specs.add(c); c.sq = { r, n: 0, gm: false }; }
  }
  sqRoomAll(r);
}
function sqClose(r, why) {
  for (const c of sqAudience(r)) { c.sq = null; try { c.send({ t: 'sqleft', why: why || 'The arena was closed.' }); sendMe(c); } catch (_) { /* gone */ } }
  sqRooms.delete(r.id); sqInfoSig = '';
}
function sqLeave(c, tell) {
  const a = c.sq; if (!a) return;
  const r = a.r; c.sq = null;
  if (a.gm) {
    r.gms.delete(c);
    if (!r.gms.size) { sqClose(r, 'The Game Masters left, so the arena closed.'); if (tell) { try { c.send({ t: 'sqleft' }); sendMe(c); } catch (_) { /* gone */ } } return; }
  } else if (a.n && r.ps[a.n]) {
    const p = r.ps[a.n];
    if (r.st === 'lobby') { r.ps[a.n] = null; sqLog(r, `${sqNum(a.n)} ${p.name} left`); }
    else { p.c = null; p.left = 1; if (p.st === 'in') { if (r.st === 'live') sqOut(r, p, 'left the game'); else { p.st = 'out'; p.caught = 0; p.outRd = r.rd; } } }
  } else r.specs.delete(c);
  if (tell) { try { c.send({ t: 'sqleft' }); sendMe(c); } catch (_) { /* gone */ } }
  sqRoomAll(r);
}
/* ---------- decisions ---------- */
function sqOut(r, p, why) {
  if (p.st === 'out') return;
  p.st = 'out'; p.caught = 0; p.outRd = r.rd;
  sqEv(r, { k: 'out', n: p.n, name: p.name, why: why || '' }, `${sqNum(p.n)} ${p.name} is OUT (${why || 'GM'})`);
}
function sqSafe(r, p, why) {
  if (p.st === 'safe') return;
  p.st = 'safe'; p.caught = 0;
  sqEv(r, { k: 'safe', n: p.n, name: p.name, why: why || '' }, `${sqNum(p.n)} ${p.name} is SAFE${why ? ' (' + why + ')' : ''}`);
}
const SQ_WHY = ['', 'moved on red', 'time is up', 'the cookie broke', 'lost the pull'];
function sqCaught(r, p, flag) {   // 1 moved on red · 2 time is up · 3 the cookie broke · 4 lost the pull
  if (p.st !== 'in' || p.caught) return;
  if (r.opt.auto) return sqOut(r, p, SQ_WHY[flag]);
  p.caught = flag; sqEv(r, { k: 'caught', n: p.n, name: p.name, f: flag }, `${sqNum(p.n)} ${p.name}: ${SQ_WHY[flag]} — waiting for the Game Master`);
}
function sqRespawn(r, p) {   // a player gets another go inside the round that is running
  const now = Date.now(); p.caught = 0; p.fin = 0; p.cov = 0; p.crk = 0; p.t0 = Math.max(now, r.go);
  if (r.g === 'rl') { p.x = SQ.W / 2; p.y = 0; p.rx = p.x; p.ry = 0; p.bud = 0; p.mvT = now; }
}
function sqSettle(r) {   // before a new round: whoever failed and was not forgiven is out, everybody who is safe plays on
  for (const p of sqPlayers(r)) { if (p.st === 'in' && p.caught) sqOut(r, p, 'did not make it'); else if (p.st === 'safe') p.st = 'in'; p.caught = 0; }
}
/* ---------- rounds ---------- */
function sqStartRound(r, g) {
  if (r.st === 'live' || !SQ_GAMES[g]) return;
  if (r.st === 'over') return;
  if (r.rd > 0) sqSettle(r);
  const ids = sqPlayers(r).filter(p => p.st === 'in').sort((a, b) => a.n - b.n);
  if (!ids.length) { sqEv(r, { k: 'warn' }, 'Nobody is left to play — revive somebody first'); return; }
  const now = Date.now();
  r.g = g; r.rd += 1; r.st = 'live'; r.t0 = now; r.go = now + SQ.CD; r.dur = g === 'tw' ? r.opt.twDur : r.opt.dur; r.tEnd = r.go + r.dur * 1000; r.rl = null; r.tw = null;
  ids.forEach((p, i) => { p.caught = 0; p.fin = 0; p.cov = 0; p.crk = 0; p.taps = 0; p.t0 = r.go; p.played += 1; p.x = 40 + ((i + 0.5) / ids.length) * (SQ.W - 80); p.y = 0; p.mvT = now; p.bud = 0; p.rx = p.x; p.ry = 0; });
  if (g === 'rl') r.rl = { light: 'r', lt: r.go, armed: false, auto: false, nextAt: 0, fin: 0 };
  if (g === 'ck') for (const p of ids) if (!p.shape) p.shape = sqRndShape();
  if (g === 'tw') { r.tw = {}; ids.forEach((p, i) => { if (p.team !== 1 && p.team !== 2) p.team = (i % 2) + 1; }); }
  sqEv(r, { k: 'round', g, rd: r.rd, dur: r.dur, cd: SQ.CD / 1000 }, `Round ${r.rd}: ${SQ_GAMES[g][0]} — ${ids.length} player(s)`);
  sqSnap(r);
}
function sqTugScore(r) {   // the average number of taps per player on each team
  const s = [0, 0], n = [0, 0];
  for (const p of sqPlayers(r)) if ((p.team === 1 || p.team === 2) && (p.st !== 'out' || p.outRd === r.rd) && p.played) { n[p.team - 1] += 1; s[p.team - 1] += p.taps; }
  return [n[0] ? s[0] / n[0] : 0, n[1] ? s[1] / n[1] : 0];
}
function sqEndRound(r, why) {   // the clock ran out (or a Game Master stopped the round)
  if (r.st !== 'live') return;
  const g = r.g;
  if (g === 'tw') {
    const t = sqTugScore(r);
    for (const p of sqPlayers(r)) if (p.st === 'in') { if (t[0] === t[1]) sqSafe(r, p, 'a tie'); else if ((p.team === 1) === (t[0] > t[1])) sqSafe(r, p, 'won the pull'); else sqCaught(r, p, 4); }
  } else for (const p of sqPlayers(r)) if (p.st === 'in' && !p.caught) sqCaught(r, p, 2);
  r.st = 'between';
  sqEv(r, { k: 'end', g, why: why || 'time' }, `Round ${r.rd} is over${why === 'stopped' ? ' (stopped)' : ''}`);
  sqSnap(r);
}
function sqCrown(r) {   // the game is won: the people who are still in share the prize, everybody who played gets a thank-you
  if (r.st === 'over' || r.rd < 1) return;
  if (r.st === 'live') sqEndRound(r, 'stopped');
  const winners = sqPlayers(r).filter(p => p.st !== 'out');
  const prize = Math.max(0, Math.min(SQ.PRIZE, Math.floor(r.opt.prize) || 0)), each = winners.length ? Math.floor(prize / winners.length) : 0;
  const names = [];
  for (const p of sqPlayers(r)) {
    if (!p.played) continue;
    const u = p.c && p.c.user ? p.c.user : find(p.name); if (!u) continue;
    const win = winners.includes(p), paid = sqPay(u, SQ.PART * Math.min(8, p.played) + (win ? each : 0));
    editUser(u, x => { const s = sqUser(x); s.g += 1; s.rd += p.played; if (win) s.w += 1; });
    if (p.c) toast(p.c, win ? `🏆 You survived the Shape Games! +${paid} 🪙` : `🎮 Thanks for playing: +${paid} 🪙`, win ? 'good' : '');
    if (win) names.push(p.name);
  }
  r.st = 'over';
  sqEv(r, { k: 'crown', winners: winners.map(p => [p.n, p.name]), prize }, names.length ? `🏆 Winners: ${names.join(', ')}` : 'The game is over — nobody survived');
  sqSnap(r);
}
function sqReset(r) {   // a new game in the same arena: everybody is back in, the numbers stay, and people who were watching can take a seat
  r.st = 'lobby'; r.g = null; r.rd = 0; r.rl = null; r.tw = null;
  for (const p of sqPlayers(r)) { p.st = 'in'; p.caught = 0; p.shape = ''; p.cov = 0; p.crk = 0; p.fin = 0; p.taps = 0; p.team = 0; p.played = 0; p.outRd = 0; if (p.left && !p.c) r.ps[p.n] = null; }
  for (const c of [...r.specs]) if (sqCount(r) < SQ.MAX) { r.specs.delete(c); const p = sqSeat(r, c); sqLog(r, `${sqNum(p.n)} ${p.name} took a seat`); }
  sqLog(r, 'New game — everybody is back in');
  sqRoomAll(r);
}
/* ---------- the Game Master's messages ---------- */
function sqGm(c, m) {
  const a = c.sq; if (!a || !a.gm || !sqIsGM(c)) return;
  const r = a.r, A = String(m.a || ''), now = Date.now();
  const nums = () => [...new Set((Array.isArray(m.n) ? m.n : [m.n]).map(Number).filter(n => Number.isInteger(n) && r.ps[n]))].slice(0, 80);
  const list = nums();
  switch (A) {
    case 'start': sqStartRound(r, String(m.g || '')); break;
    case 'stop': if (r.st === 'live') sqEndRound(r, 'stopped'); break;
    case 'time': if (r.st === 'live') { const s = Math.max(-30, Math.min(60, Math.floor(Number(m.s)) || 15)); r.tEnd = Math.max(Date.now() + 2000, r.tEnd + s * 1000); r.dur = Math.max(5, r.dur + s); sqEv(r, { k: 'time', s }, `⏱️ ${s > 0 ? '+' : ''}${s} seconds`); } break;
    case 'light': {
      if (r.st !== 'live' || r.g !== 'rl' || !r.rl || now < r.go) break;
      const v = m.v === 'g' ? 'g' : 'r'; if (r.rl.light === v) break;
      r.rl.light = v; r.rl.lt = now; r.rl.armed = false; sqEv(r, { k: 'light', v }); break;
    }
    case 'auto': if (r.st === 'live' && r.g === 'rl' && r.rl) { r.rl.auto = !r.rl.auto; r.rl.nextAt = Math.max(now, r.go) + 1200; r.dirty = true; } break;
    case 'elim': for (const n of list) { const p = r.ps[n]; if (p.st !== 'out') sqOut(r, p, 'decided by the Game Master'); } break;
    case 'safe': for (const n of list) { const p = r.ps[n]; if (p.st === 'in') sqSafe(r, p, 'decided by the Game Master'); } break;
    case 'revive': for (const n of list) { const p = r.ps[n]; if (p.st !== 'in' || p.caught) { p.st = 'in'; if (r.st === 'live') sqRespawn(r, p); else p.caught = 0; sqEv(r, { k: 'revive', n, name: p.name }, `${sqNum(n)} ${p.name} is back in`); } } break;
    case 'forgive': for (const n of list) { const p = r.ps[n]; if (p.st === 'in' && p.caught) { const was = p.caught; p.caught = 0; if (r.g === 'rl') { p.rx = p.x; p.ry = p.y; } if (r.g === 'ck' && was === 3) p.crk = Math.max(0, r.opt.cracks - 2); sqEv(r, { k: 'forgive', n, name: p.name }, `${sqNum(n)} ${p.name} is forgiven`); } } break;
    case 'cookie': for (const n of list) { const p = r.ps[n]; if (p.st !== 'in') p.st = 'in'; sqRespawn(r, p); sqEv(r, { k: 'cookie', n, name: p.name }, `${sqNum(n)} ${p.name} gets a new cookie`); } break;
    case 'shape': {
      if (!list.length) break;
      const s = String(m.s || ''), ok = SQ_SHAPES.some(x => x.id === s);
      for (const n of list) { const p = r.ps[n]; p.shape = ok ? s : sqRndShape(); if (r.g === 'ck' && r.st === 'live' && p.st === 'in') { p.cov = 0; p.crk = 0; p.t0 = Math.max(now, r.go); p.caught = 0; } }
      sqLog(r, `Cookies: ${list.map(sqNum).join(' ')} get ${ok ? 'the ' + SQ_SHAPES.find(x => x.id === s).n : 'a random shape'}`); r.dirty = true; break;
    }
    case 'shapes': {
      const mode = ['random', 'asc', 'all'].includes(m.mode) ? m.mode : 'random', who = sqPlayers(r).filter(p => p.st !== 'out').sort((x, y) => x.n - y.n), one = SQ_SHAPES.some(x => x.id === m.s) ? m.s : SQ_SHAPES[0].id;
      who.forEach((p, i) => { p.shape = mode === 'all' ? one : mode === 'asc' ? SQ_SHAPES[Math.min(SQ_SHAPES.length - 1, Math.floor(i * SQ_SHAPES.length / who.length))].id : sqRndShape(); if (r.g === 'ck' && r.st === 'live' && p.st === 'in') { p.cov = 0; p.crk = 0; p.t0 = Math.max(now, r.go); p.caught = 0; } });
      sqEv(r, { k: 'shapes', mode }, `🍪 Cookies handed out (${mode === 'all' ? 'all the same' : mode === 'asc' ? 'easy to hard, by number' : 'random'})`); break;
    }
    case 'team': for (const n of list) r.ps[n].team = m.tm === 1 || m.tm === 2 ? m.tm : 0; r.dirty = true; break;   // (the field is called tm: a field called t would replace the message type)
    case 'teams': { const who = sqPlayers(r).filter(p => p.st !== 'out'); for (let i = who.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [who[i], who[j]] = [who[j], who[i]]; } who.forEach((p, i) => { p.team = (i % 2) + 1; }); sqEv(r, { k: 'teams' }, '🪢 Two teams were picked at random'); break; }
    case 'outall': for (const p of sqPlayers(r)) if (p.st === 'in' && p.caught) sqOut(r, p, 'decided by the Game Master'); break;
    case 'forgiveall': for (const p of sqPlayers(r)) if (p.st === 'in' && p.caught) { p.caught = 0; if (r.g === 'rl') { p.rx = p.x; p.ry = p.y; } if (r.g === 'ck') p.crk = Math.max(0, r.opt.cracks - 2); } sqEv(r, { k: 'forgive', n: 0 }, 'Everybody who was caught is forgiven'); break;
    case 'opt': {
      const k = String(m.k || ''), v = Number(m.v);
      if (k === 'auto') r.opt.auto = m.v ? 1 : 0;
      else if (k === 'pub') { r.opt.pub = m.v ? 1 : 0; }
      else if (k === 'dur') r.opt.dur = Math.max(20, Math.min(300, Math.floor(v) || 75));
      else if (k === 'twDur') r.opt.twDur = Math.max(8, Math.min(60, Math.floor(v) || 20));
      else if (k === 'cracks') r.opt.cracks = Math.max(1, Math.min(12, Math.floor(v) || 5));
      else if (k === 'prize') r.opt.prize = Math.max(0, Math.min(SQ.PRIZE, Math.floor(v) || 0));
      sqRoomAll(r); break;
    }
    case 'say': { const t = String(m.text || '').replace(/[<>]/g, '').trim().slice(0, 140); if (t) sqEv(r, { k: 'say', by: c.user.name, text: t }, `📣 ${c.user.name}: ${t}`); break; }
    case 'crown': sqCrown(r); break;
    case 'reset': if (r.st !== 'live') sqReset(r); break;
    case 'kick':
      for (const n of list) {
        const p = r.ps[n], x = p.c;
        if (x) { x.sq = null; try { x.send({ t: 'sqleft', why: 'A Game Master removed you from the arena.' }); sendMe(x); } catch (_) { /* gone */ } }
        if (r.st === 'lobby') r.ps[n] = null; else { p.c = null; p.left = 1; if (p.st !== 'out') sqOut(r, p, 'removed'); }
      }
      sqRoomAll(r); break;
    case 'close': if (r.hostKey === key(c.user.name) || c.user.owner) sqClose(r, 'The Game Master closed the arena.'); break;
    default: break;
  }
  if (sqRooms.has(r.id)) r.dirty = true;
}
/* ---------- the players' messages ---------- */
function sqMe(c) { const a = c.sq; if (!a || !a.n) return null; const r = a.r, p = r.ps[a.n]; return p && p.c === c ? { r, p } : null; }
H.sqopen = (c, m) => { sqOpen(c, m || {}); };
H.sqjoin = (c, m) => { sqJoin(c, m || {}); };
H.sqleave = c => { if (c.sq) sqLeave(c, true); };
H.sqlist = c => c.send(sqInfoMsg());
H.sqgm = (c, m) => { sqGm(c, m || {}); };
H.sqm = (c, m) => {   // Red Light, Green Light: "I am here" (the server only lets you run as fast as a runner can)
  const q = sqMe(c); if (!q || !m) return;
  const { r, p } = q, now = Date.now(); if (r.st !== 'live' || r.g !== 'rl' || now < r.go || p.st !== 'in' || p.caught) return;
  const nx = Number(m.x), ny = Number(m.y); if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
  p.bud = Math.min(SQ.SPEED * 0.6, p.bud + SQ.SPEED * 1.15 * Math.max(0, now - p.mvT) / 1000); p.mvT = now;   // a little more than a runner can do, so a slow connection is not punished
  let dx = nx - p.x, dy = ny - p.y; const d = Math.hypot(dx, dy);
  if (d > p.bud) { dx *= p.bud / d; dy *= p.bud / d; p.bud = 0; } else p.bud -= d;
  p.x = Math.max(10, Math.min(SQ.W - 10, p.x + dx)); p.y = Math.max(0, Math.min(SQ.L + 20, p.y + dy));
  if (p.y >= SQ.L) { r.rl.fin += 1; p.fin = r.rl.fin; sqSafe(r, p, 'reached the line'); }
};
H.sqck = (c, m) => {   // Cookie Carving: "my cookie is this far carved and has this many cracks" (never more than a real hand could do)
  const q = sqMe(c); if (!q || !m) return;
  const { r, p } = q, now = Date.now(); if (r.st !== 'live' || r.g !== 'ck' || now < r.go || p.st !== 'in' || p.caught) return;
  const sh = SQ_SHAPES.find(x => x.id === p.shape) || SQ_SHAPES[0], el = Math.max(0, (now - p.t0) / 1000);
  let cov = Number(m.cov), crk = Math.floor(Number(m.crk)); if (!Number.isFinite(cov)) cov = 0; if (!Number.isFinite(crk)) crk = 0;
  cov = Math.max(0, Math.min(1, cov, el / sh.min + 0.04)); if (cov > p.cov) p.cov = cov;
  if (crk > p.crk) p.crk = Math.min(crk, p.crk + 3, 99);
  if (p.crk >= r.opt.cracks) { sqCaught(r, p, 3); return; }
  if (m.done && p.cov >= 0.95) sqSafe(r, p, 'carved the cookie');
};
H.sqtap = c => {   // Tug of War
  const q = sqMe(c); if (!q) return;
  const { r, p } = q, now = Date.now(); if (r.st !== 'live' || r.g !== 'tw' || now < r.go || p.st !== 'in') return;
  if (now - p.lastTap < 80) return; p.lastTap = now; p.taps += 1;
};
/* ---------- the clock ---------- */
function sqTick() {
  const now = Date.now();
  for (const r of [...sqRooms.values()]) {
    if (r.st === 'live') {
      if (now >= r.tEnd) sqEndRound(r, 'time');
      else if (r.g === 'rl' && r.rl && now >= r.go) {
        const L = r.rl;
        if (L.auto && now >= L.nextAt) {
          if (L.light === 'g') { L.light = 'r'; L.nextAt = now + 1800 + Math.random() * 2700; } else { L.light = 'g'; L.nextAt = now + 2500 + Math.random() * 3000; }
          L.lt = now; L.armed = false; sqEv(r, { k: 'light', v: L.light });
        }
        if (L.light === 'r') {
          if (!L.armed) { if (now - L.lt >= SQ.GRACE * 1000) { L.armed = true; for (const p of sqPlayers(r)) { p.rx = p.x; p.ry = p.y; } } }   // everybody has had time to stop: this is where they are standing
          else for (const p of sqPlayers(r)) if (p.st === 'in' && !p.caught && Math.hypot(p.x - p.rx, p.y - p.ry) > SQ.MOVE) sqCaught(r, p, 1);
        }
      }
      if (r.st === 'live' && r.g !== 'tw' && now >= r.go && !sqPlayers(r).some(p => p.st === 'in' && !p.caught)) sqEndRound(r, 'done');   // everybody has either made it or is waiting for the Game Master
    }
    const gap = r.st === 'live' && r.g === 'rl' ? 100 : r.st === 'live' ? 250 : 1000;
    if (r.dirty || now - r.snT >= gap) sqSnap(r);
  }
  if (now - sqInfoAt >= 1000) {   // the list of open arenas (on the PLAY tab) is only sent when it changed
    sqInfoAt = now; const m = sqInfoMsg(), sig = JSON.stringify(m);
    if (sig !== sqInfoSig) { sqInfoSig = sig; all(m); }
  }
}
/* ---------- admin commands ---------- */
def('sq', 'sq', 'Shape Games', () => {
  if (!sqRooms.size) return '🔺 Shape Games: no arena is open. Open one with the SHAPE GAMES button (or the command sqopen).';
  return '🔺 Shape Games:\n' + [...sqRooms.values()].map(r => `  #${r.id} code ${r.code} ${r.opt.pub ? '(public)' : '(private)'}: host ${r.host}, ${sqCount(r)} player(s), ${r.gms.size} GM(s), ${r.st}${r.g ? ' · ' + SQ_GAMES[r.g][0] + ' · round ' + r.rd : ''}`).join('\n') + '\nCommands:  sqopen [private]   sqclose <code|all>   sqkick <user>   sqprize <coins>';
});
def('sqopen', 'sqopen [private]', 'Shape Games', (c, a) => { if (c.sq) return 'You are already in an arena.'; sqOpen(c, { pub: /^p/i.test(a[0] || '') ? 0 : 1 }); return c.sq ? '🔺 Arena open — you are the Game Master. Code ' + c.sq.r.code : 'Could not open an arena right now.'; });
def('sqclose', 'sqclose <code|all>', 'Shape Games', (c, a) => {
  const w = String(a[0] || '').toUpperCase(); if (!w) return 'Usage: sqclose <code|all>';
  const lst = w === 'ALL' ? [...sqRooms.values()] : [...sqRooms.values()].filter(r => r.code === w);
  if (!lst.length) return 'No such arena.';
  for (const r of lst) sqClose(r, 'An admin closed the arena.');
  return `Closed ${lst.length} arena(s).`;
});
def('sqkick', 'sqkick <user>', 'Shape Games', (c, a) => {
  const x = online.get(key(a[0])); if (!x || !x.sq) return 'That player is not in an arena.';
  sqLeave(x, true); return `${x.user.name} was removed from the arena.`;
});
def('sqprize', 'sqprize <coins>', 'Shape Games', (c, a) => { if (!c.sq || !c.sq.gm) return 'You are not a Game Master in an arena.'; const n = Math.max(0, Math.min(SQ.PRIZE, Math.floor(Number(a[0])) || 0)); c.sq.r.opt.prize = n; sqRoomAll(c.sq.r); return `Prize set to ${n} coins.`; });
/*SQ:END*/

/*XW:BEGIN — generated from srcxw/xw_*.js (do not edit between the markers by hand without updating the source)*/
/* =====================================================================================================
   v16 — WORLDS: the rules that the server AND the game screen both need (one source, two copies).
   200 worlds on 7 engines:  ob = obstacle courses (50) · du = shooter duels (32) · sv = survival (20) · tg = tag & team games (20)
                             si = simulators (34) · ty = tycoons (28) · td = tower defense (16).
   A world is named "<engine><number>", for instance ob7 or du12. Maps, weapons and hazards are plain functions of their numbers.
   ===================================================================================================== */
const XW_N = { ob: 50, du: 32, sv: 20, tg: 20, si: 34, ty: 28, td: 16 };
const XW_KINDS = ['ob', 'du', 'sv', 'tg', 'si', 'ty', 'td'];
const XW_TOTAL = 200;
function xwParse(id) {
  const m = /^(ob|du|sv|tg|si|ty|td)(\d{1,2})$/.exec(String(id || '')); if (!m) return null;
  const n = Number(m[2]); if (n >= XW_N[m[1]] || String(n) !== m[2]) return null;
  return { k: m[1], n, id: m[1] + n };
}
function xwRng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function xwHash(a, b) { let h = Math.imul((a | 0) ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul((b | 0) + 0x7F4A7C15, 0xC2B2AE35); h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 12; h = Math.imul(h, 0x297A2D39); h ^= h >>> 15; return (h >>> 0) / 4294967296; }

/* ---------- obstacle courses ---------- */
const XOB_STAGES = [6, 9, 12, 15, 18];    // stages in a course of tier 0 (easy) … 4 (insane)
const xobOf = n => ({ theme: n % 10, tier: Math.floor(n / 10), stages: XOB_STAGES[Math.floor(n / 10)], seed: 1000 + n * 77 });

/* ---------- the shooter: weapons and kits (first-person shooter: everybody gets the same random kit each round) ---------- */
const XW_GUNS = {
  blaster: { n: 'Blaster', e: '🔫', dmg: 17, rate: 9, mag: 30, rel: 1.5, spr: .02, rng: 70, auto: 1, pel: 1, hs: 1.5, col: [1, .85, .3] },
  pistol: { n: 'Pistol', e: '🔫', dmg: 24, rate: 5, mag: 12, rel: 1.2, spr: .01, rng: 60, auto: 0, pel: 1, hs: 1.6, col: [.7, .95, 1] },
  scatter: { n: 'Scatter', e: '💥', dmg: 10, rate: 1.1, mag: 6, rel: 2.2, spr: .1, rng: 26, auto: 0, pel: 8, hs: 1.2, col: [1, .6, .3] },
  longshot: { n: 'Longshot', e: '🎯', dmg: 90, rate: .9, mag: 5, rel: 2.4, spr: .001, rng: 140, auto: 0, pel: 1, hs: 1.4, zoom: 3, col: [.7, 1, .7] },
  burst: { n: 'Burst Rifle', e: '🔫', dmg: 15, rate: 3, mag: 30, rel: 1.6, spr: .014, rng: 80, auto: 0, pel: 1, hs: 1.5, burst: 3, col: [1, .5, 1] },
  revolver: { n: 'Revolver', e: '🔫', dmg: 52, rate: 1.7, mag: 6, rel: 2.3, spr: .005, rng: 75, auto: 0, pel: 1, hs: 1.5, col: [1, .9, .6] },
  smg: { n: 'Zip SMG', e: '🔫', dmg: 11, rate: 14, mag: 40, rel: 1.7, spr: .038, rng: 45, auto: 1, pel: 1, hs: 1.4, col: [.6, .8, 1] },
  knife: { n: 'Knife', e: '🔪', dmg: 55, rate: 2.2, mag: 0, rel: 0, spr: 0, rng: 2.8, auto: 0, pel: 1, hs: 1, melee: 1, col: [1, 1, 1] }
};
const XW_KITS = [['blaster', 'pistol'], ['scatter', 'pistol'], ['longshot', 'pistol'], ['burst', 'revolver'], ['smg', 'pistol'], ['blaster', 'revolver'], ['smg', 'revolver'], ['scatter', 'revolver']];
const XD_MODES = [
  { id: 'duel', n: '1v1 Duel', e: '⚔️', size: 2, teams: 2, per: 1, rounds: 5, d: 'First to 5 round wins. Everybody gets the same random weapons each round.' },
  { id: 'duo', n: '2v2 Duel', e: '🤝', size: 4, teams: 2, per: 2, rounds: 5, d: 'Two against two, first team to 5 round wins. A new random kit every round.' },
  { id: 'ffa', n: 'Free for All', e: '💥', size: 8, teams: 0, kills: 15, time: 240, d: 'Eight shooters, first to 15 knockouts. Respawn and keep fighting.' },
  { id: 'tdm', n: 'Team Deathmatch', e: '🚩', size: 8, teams: 2, per: 4, kills: 30, time: 300, d: 'Red against blue, first team to 30 knockouts.' }
];
const xdOf = n => ({ map: n % 8, mode: XD_MODES[Math.floor(n / 8) % 4], mi: Math.floor(n / 8) % 4 });

/* ---------- survival and tag ---------- */
const XS_KINDS = [
  { id: 'tiles', n: 'Crumbling Floor', e: '🧱', map: [11, 11], d: 'Floor tiles shake and fall away. Keep moving to the tiles that last.' },
  { id: 'meteor', n: 'Meteor Shower', e: '☄️', map: [8, 10], d: 'Red circles show where the rocks land. Get out of them!' },
  { id: 'laser', n: 'Laser Sweep', e: '🔴', map: [10, 8], d: 'Spinning beams sweep the floor. Jump over them!' },
  { id: 'shrink', n: 'Shrinking Zone', e: '⭕', map: [8, 10], d: 'The safe circle gets smaller and smaller. Stay inside.' },
  { id: 'wave', n: 'Wall Waves', e: '🌊', map: [8, 8], d: 'Huge walls sweep through the arena. Find the gap!' },
  { id: 'bomb', n: 'Hot Squares', e: '💣', map: [11, 11], d: 'Squares light up, then blow up. Step to a safe one.' },
  { id: 'crush', n: 'Crusher Floor', e: '🔨', map: [8, 8], d: 'Giant blocks slam down on the floor. Watch the shadows.' },
  { id: 'color', n: 'Colour Floor', e: '🎨', map: [11, 11], d: 'Stand on the called colour — every other tile drops away.' },
  { id: 'lava', n: 'Rising Lava', e: '🌋', map: [12, 12], d: 'The lava keeps rising. Climb the tower to stay alive!' },
  { id: 'cannon', n: 'Cannon Fire', e: '🎳', map: [8, 7], d: 'Cannons fire balls along the lanes. Jump or dodge!' }
];
const xsOf = n => ({ kind: XS_KINDS[n % 10], ki: n % 10, v: Math.floor(n / 10) % 2 });
const XT_KINDS = [
  { id: 'tag', n: 'Tag', e: '🏃', map: [8, 9], d: 'One player is IT. Touch someone to pass it on. Whoever holds it the least wins.' },
  { id: 'infect', n: 'Infection', e: '🧟', map: [9, 8], d: 'The infected spread by touch. Survive until time runs out.' },
  { id: 'freeze', n: 'Freeze Tag', e: '🧊', map: [8, 9], d: 'Taggers freeze runners. Touch a frozen friend to melt them.' },
  { id: 'hide', n: 'Hide and Seek', e: '🙈', map: [9, 9], d: 'Hide in the maze! Seekers are released after 15 seconds.' },
  { id: 'potato', n: 'Hot Potato', e: '🥔', map: [8, 10], d: 'Pass the bomb by touch before it goes off!' },
  { id: 'koth', n: 'King of the Hill', e: '👑', map: [8, 10], d: 'Stand in the glowing ring to score. It moves every 20 seconds.' },
  { id: 'ctf', n: 'Capture the Flag', e: '🚩', map: [8, 9], d: 'Steal the other team\'s flag and carry it home.' },
  { id: 'coins', n: 'Coin Grab', e: '🪙', map: [8, 9], d: 'Coins pop up everywhere. Grab the most before time is up.' },
  { id: 'turf', n: 'Paint Turf', e: '🎨', map: [11, 8], d: 'Run over the floor to paint it your colour. Most turf wins.' },
  { id: 'sumo', n: 'Sumo Ring', e: '🤼', map: [10, 10], d: 'Shove the others off the ring with your dash. Last one on wins.' }
];
const xtOf = n => ({ kind: XT_KINDS[n % 10], ki: n % 10, v: Math.floor(n / 10) % 2 });

/* ---------- the arenas: a floor, boxes you can stand on or hide behind, and spawn points (x, z, heading) ----------
   box = [x, z, width, depth, height, floorY]. The same function builds the same arena on both sides. */
const XW_MAPS_N = 13, _xwMapCache = {};
function xwMap(i) {
  i = ((i | 0) % XW_MAPS_N + XW_MAPS_N) % XW_MAPS_N;
  if (_xwMapCache[i]) return _xwMapCache[i];
  const M = { i, name: '', shape: 'rect', hw: 26, hd: 18, boxes: [], th: i % 8, tile: 0, tn: 0 };
  const rot = b => [-b[0], -b[1], b[2], b[3], b[4], b[5] || 0];
  const add = (...bs) => { for (const b of bs) M.boxes.push(b); };
  const sym = (...bs) => { for (const b of bs) { M.boxes.push(b); M.boxes.push(rot(b)); } };
  const flip = b => [b[0], -b[1], b[2], b[3], b[4], b[5] || 0];
  switch (i) {
    case 0: M.name = 'Foundry'; M.hw = 28; M.hd = 18; sym([0, 0, 5, 5, 3.4], [-9, -8, 7, 1.4, 1.6], [-15, 5, 1.4, 7, 1.6], [-6, 7, 3, 3, 1.1], [-21, -9, 3, 3, 2.4]); break;
    case 1: M.name = 'Courtyard'; M.hw = 24; M.hd = 24; add([0, 0, 6, 6, 1.2]); sym([-12, -12, 5, 5, 3], [-12, 12, 5, 5, 3]); sym([-6, 0, 1.2, 6, 1.5], [0, -8, 6, 1.2, 1.5]); break;
    case 2: M.name = 'Containers'; M.hw = 30; M.hd = 20; sym([-18, -12, 8, 3, 2.8], [-6, -8, 8, 3, 2.8], [-14, 0, 3, 8, 2.8], [4, 10, 8, 3, 2.8], [-24, 8, 3, 6, 2.8], [10, -3, 5, 3, 1.4]); break;
    case 3: M.name = 'Temple'; M.hw = 26; M.hd = 22; add([0, 0, 8, 8, .9]); for (const [x, z] of [[-9, -8], [-9, 8], [-18, -8], [-18, 8], [-9, 0], [-18, 0]]) sym([x, z, 2, 2, 5]); sym([-5, 0, 2, 14, 1.4]); break;
    case 4: M.name = 'Arcade'; M.hw = 24; M.hd = 16; sym([-14, -9, 4, 4, 2.2], [-6, 3, 5, 2, 1.4], [-18, 5, 2, 5, 3], [-3, -9, 2, 2, 1.1], [-10, 11, 6, 1.6, 1.4]); add([0, 0, 3, 3, 2.6]); break;
    case 5: M.name = 'Ice Rink'; M.hw = 30; M.hd = 20; sym([-9, -5, 4, 4, 1.8], [-18, 8, 3, 3, 1.4], [-2, 12, 6, 1.4, 1.4], [-22, -10, 2, 5, 2.6]); add([0, 0, 4, 4, 1]); break;
    case 6: M.name = 'Bunker'; M.hw = 28; M.hd = 20; sym([-8, -10, 1.4, 12, 3], [-8, 12, 1.4, 6, 3], [-18, 0, 12, 1.4, 3], [0, -3, 1.4, 8, 3], [-24, -11, 1.4, 6, 3], [-14, 11, 6, 1.4, 1.4]); break;
    case 7: M.name = 'Skydeck'; M.hw = 26; M.hd = 18; add([0, 0, 12, 7, 1.2], [-7.4, 0, 2.6, 7, .6], [7.4, 0, 2.6, 7, .6]); sym([-14, -8, 6, 1.4, 2], [-14, 8, 6, 1.4, 2], [-20, 0, 1.4, 6, 2], [-8, -12, 3, 3, 1.4]); break;
    case 8: M.name = 'Plaza'; M.hw = 24; M.hd = 24; sym([-9, -9, 2.4, 2.4, 4], [-9, 9, 2.4, 2.4, 4], [0, -15, 6, 1.2, 1.2]); add([0, 0, 4, 4, .8]); break;
    case 9: {   // the maze (hide and seek / infection): a grid of hedges with gaps
      M.name = 'Hedge Maze'; M.hw = 22; M.hd = 22; const r = xwRng(2468);
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
        if (a === 0 && b === 0) continue;
        const x = a * 5.6, z = b * 5.6;
        if (r() < .62) add([x, z + (r() < .5 ? 2.8 : -2.8), 5.2, 1.2, 2.4]);
        if (r() < .62) add([x + (r() < .5 ? 2.8 : -2.8), z, 1.2, 5.2, 2.4]);
      }
      break;
    }
    case 10: M.name = 'The Ring'; M.shape = 'circle'; M.hw = 19; M.hd = 19; break;
    case 11: M.name = 'Tile Floor'; M.hw = 16; M.hd = 16; M.tile = 4; M.tn = 8; break;
    case 12: {  // the tower: a column in the middle and a spiral of steps around it
      M.name = 'The Tower'; M.hw = 16; M.hd = 16; M.shape = 'circle'; add([0, 0, 5, 5, 17]);
      for (let k = 0; k < 26; k++) { const a = k * .43 + .2; add([Math.cos(a) * 6.8, Math.sin(a) * 6.8, 3.6, 3.6, 1 + k * .66]); }
      for (let k = 0; k < 6; k++) { const a = k * 1.047; add([Math.cos(a) * 12.5, Math.sin(a) * 12.5, 3, 3, 1 + (k % 3) * .6]); }
      break;
    }
  }
  const sp = [], spA = [], spB = [];
  if (M.shape === 'circle') { for (let k = 0; k < 16; k++) { const a = k / 16 * 6.2832, R = M.hw - 3; sp.push([Math.cos(a) * R, Math.sin(a) * R, Math.atan2(-Math.cos(a), -Math.sin(a)) + 0]); } for (let k = 0; k < 16; k++) (k % 2 ? spB : spA).push(sp[k]); }
  else {
    for (let k = 0; k < 8; k++) {
      const z = -M.hd + 3.5 + k * ((M.hd * 2 - 7) / 7);
      spA.push([-M.hw + 3, z, Math.PI / 2]); spB.push([M.hw - 3, z, -Math.PI / 2]);
    }
  }
  M.spA = spA; M.spB = spB; M.sp = spA.concat(spB);
  /* spawn points that happen to be inside a box are nudged out of it */
  for (const p of M.sp) for (const b of M.boxes) if (Math.abs(p[0] - b[0]) < b[2] / 2 + .6 && Math.abs(p[1] - b[1]) < b[3] / 2 + .6 && (b[5] || 0) < 1) { p[0] += (p[0] < 0 ? 1 : -1) * (b[2] / 2 + 1.2); }
  _xwMapCache[i] = M;
  return M;
}
function xwOnFloor(M, x, z) { if (M.shape === 'circle') return x * x + z * z <= M.hw * M.hw; return Math.abs(x) <= M.hw && Math.abs(z) <= M.hd; }
/* how high the ground is at x, z for somebody whose feet are at y: the top of the highest box they could stand on (or 0). */
function xwGround(M, x, z, y, r) {
  let g = 0;
  for (const b of M.boxes) {
    const top = (b[5] || 0) + b[4];
    if (top > g && top <= y + .6 && Math.abs(x - b[0]) < b[2] / 2 + (r || 0) && Math.abs(z - b[1]) < b[3] / 2 + (r || 0)) g = top;
  }
  return g;
}

/* ---------- survival hazards: everything is a function of (kind, variant, seed, seconds since the round began) ---------- */
function xsMapOf(kind, v) { return xwMap(kind.map[v ? 1 : 0]); }
function xsTiles(M) { return { n: M.tn || 8, s: M.tile || 3 }; }
/* tile floors: 0 solid · 1 shaking · 2 gone */
function xsTileState(kind, v, seed, t, i, j) {
  const id = kind.id;
  if (id === 'tiles') { const n = v ? 10 : 8, tf = 7 + xwHash(seed, i * 31 + j) * (v ? 52 : 62); return t >= tf ? 2 : t >= tf - 1.6 ? 1 : 0; }
  if (id === 'color') {
    const per = v ? 7 : 9, grace = v ? 3.2 : 4.6, drop = 1.9, r = Math.floor(t / per), ph = t - r * per;
    const tc = Math.floor(xwHash(seed + r * 977, 5) * 4), col = Math.floor(xwHash(seed + r * 977, i * 31 + j + 11) * 4);
    if (col === tc) return 0;
    return ph >= grace + drop ? 0 : ph >= grace ? 2 : 0;
  }
  return 0;
}
function xsColorInfo(v, seed, t) { const per = v ? 7 : 9, grace = v ? 3.2 : 4.6, r = Math.floor(t / per), ph = t - r * per; return { r, tc: Math.floor(xwHash(seed + r * 977, 5) * 4), left: Math.max(0, grace - ph), drop: ph >= grace && ph < grace + 1.9, per }; }
function xsColor(seed, r, i, j) { return Math.floor(xwHash(seed + r * 977, i * 31 + j + 11) * 4); }
/* the ground under x, z at time t: 0 (solid) or -99 (nothing there) — the map's floor, minus tiles that have fallen */
function xsFloor(kind, v, seed, t, x, z) {
  const M = xsMapOf(kind, v);
  if (!xwOnFloor(M, x, z)) return -99;
  if (kind.id === 'tiles' || kind.id === 'color' || kind.id === 'bomb') {
    const T = xsTiles(M), n = kind.id === 'tiles' && v ? 10 : T.n, s = kind.id === 'tiles' && v ? (M.hw * 2) / n : T.s;
    const i = Math.floor((x + M.hw) / s), j = Math.floor((z + M.hd) / s);
    if (i < 0 || j < 0 || i >= n || j >= n) return -99;
    if (kind.id !== 'bomb' && xsTileState(kind, v, seed, t, i, j) === 2) return -99;
  }
  return 0;
}
function xsGap(M, seed, k) {   // where the gap in wall number k is: never more than 12 metres from the gap before it, so there is always a way through
  const lim = M.hd - 4; let g = (xwHash(seed, 0) * 2 - 1) * Math.min(lim, 8);
  for (let i = 1; i <= k; i++) g = Math.max(-lim, Math.min(lim, g + (xwHash(seed, i * 3 + 1) * 2 - 1) * 12));
  return g;
}
/* the things that can hurt you right now. c = circle (x, z, r), b = beam (x, z, angle, length, half width, height), r = rectangle (x, z, w, d, height),
   each with w = warning 0..1 (0 = not shown yet) and d = 1 when it is deadly. z = the safe zone's radius. l = the lava level. */
function xsList(kind, v, seed, t) {
  const M = xsMapOf(kind, v), out = [], id = kind.id;
  if (id === 'meteor') {
    const gap = v ? .62 : .88, per = 1 + Math.floor(t / 28) + (v ? 1 : 0);
    const k0 = Math.max(0, Math.floor((t - .6 - 3) / gap)), k1 = Math.floor((t + 1.7 - 3) / gap);
    for (let k = k0; k <= k1; k++) for (let j = 0; j < per; j++) {
      const T = 3 + k * gap + j * .11, a = xwHash(seed, k * 13 + j) * 6.2832, rr = Math.sqrt(xwHash(seed + 5, k * 13 + j)) * (M.hw - 2);
      const x = M.shape === 'circle' ? Math.cos(a) * rr : (xwHash(seed + 9, k * 13 + j) * 2 - 1) * (M.hw - 2), z = M.shape === 'circle' ? Math.sin(a) * rr : (xwHash(seed + 11, k * 13 + j) * 2 - 1) * (M.hd - 2);
      if (t < T - 1.6 || t > T + .5) continue;
      out.push({ k: 'c', x, z, r: 3.4, w: Math.min(1, Math.max(0, (t - (T - 1.6)) / 1.6)), d: t >= T ? 1 : 0, id: k * 8 + j });
    }
  } else if (id === 'laser') {
    const nb = v ? 3 : 2, a0 = xwHash(seed, 3) * 6.28, ang = a0 + (v ? .62 : .5) * t + (v ? .009 : .006) * t * t;
    if (t > 3) for (let b = 0; b < nb; b++) out.push({ k: 'b', x: 0, z: 0, a: ang + b * 6.2832 / nb, l: M.hw + 2, wd: .4, h: .85, w: 1, d: 1, id: b });
    else for (let b = 0; b < nb; b++) out.push({ k: 'b', x: 0, z: 0, a: ang + b * 6.2832 / nb, l: M.hw + 2, wd: .4, h: .85, w: t / 3, d: 0, id: b });
  } else if (id === 'wave') {
    const gap = v ? 4.2 : 5.6, sp = v ? 9 : 7, k0 = Math.max(0, Math.floor((t - 5 - (M.hw * 2 + 6) / sp) / gap)), k1 = Math.floor((t - 3.5) / gap);
    for (let k = k0; k <= k1; k++) {
      const T = 5 + k * gap, dir = k % 2 ? -1 : 1, d = t - T; if (d < -1.5) continue;
      const x = (-M.hw - 3 + sp * Math.max(0, d)) * dir, gz = xsGap(M, seed, k), gw = v ? 5.2 : 6.2;
      if (Math.abs(x) > M.hw + 4) continue;
      // two pieces of wall with a gap between them
      const z0 = -M.hd - 1, z1 = gz - gw / 2, z2 = gz + gw / 2, z3 = M.hd + 1, w = d < 0 ? Math.max(0, 1 + d / 1.5) : 1;
      out.push({ k: 'r', x, z: (z0 + z1) / 2, w: 1.5, d: Math.max(0, z1 - z0), h: 2.6, wn: w, d1: d >= 0 ? 1 : 0, id: k * 2 });
      out.push({ k: 'r', x, z: (z2 + z3) / 2, w: 1.5, d: Math.max(0, z3 - z2), h: 2.6, wn: w, d1: d >= 0 ? 1 : 0, id: k * 2 + 1 });
    }
  } else if (id === 'bomb') {
    const T = xsTiles(M), per = v ? 2.6 : 3.2, k = Math.floor((t - 3) / per);
    for (const kk of [k, k + 1]) {
      if (kk < 0) continue;
      const st = 3 + kk * per, p = Math.min(.7, .14 + .04 * kk);
      for (let i = 0; i < T.n; i++) for (let j = 0; j < T.n; j++) {
        if (xwHash(seed + kk * 131, i * 31 + j) >= p) continue;
        const wn = Math.min(1, Math.max(0, (t - st) / (per * .62))), boom = st + per * .62;
        if (t < st || t > boom + .55) continue;
        out.push({ k: 'r', x: -M.hw + (i + .5) * T.s, z: -M.hd + (j + .5) * T.s, w: T.s - .15, d: T.s - .15, h: 9, wn, d1: t >= boom ? 1 : 0, id: kk * 100 + i * 10 + j });
      }
    }
  } else if (id === 'crush') {
    const P = v ? 3.6 : 4.8, cols = 6, rows = 4, sx = (M.hw * 2 - 6) / (cols - 1), sz = (M.hd * 2 - 6) / (rows - 1);
    if (t > 3) for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const off = xwHash(seed, i * 7 + j) * P, ph = ((t + off) % P + P) % P, wn = ph >= P - 1.3 ? Math.min(1, (ph - (P - 1.3)) / 1) : 0, dead = ph >= P - .35 ? 1 : 0;
      out.push({ k: 'r', x: -M.hw + 3 + i * sx, z: -M.hd + 3 + j * sz, w: 3.4, d: 3.4, h: 9, wn, d1: dead, id: i * 10 + j, crush: 1 });
    }
  } else if (id === 'cannon') {
    const lanes = 7, sp = v ? 14 : 11, P = v ? 2.4 : 3.1;
    for (let l = 0; l < lanes; l++) for (const ax of (v ? [0, 1] : [0])) {
      const off = xwHash(seed + ax * 17, l) * P, lane = -M.hd + 3 + l * ((M.hd * 2 - 6) / (lanes - 1)), len = (ax ? M.hd : M.hw) * 2 + 8;
      const k0 = Math.max(0, Math.floor((t - 2 - len / sp - off) / P)), k1 = Math.floor((t - 2 - off + 1.4) / P);
      for (let k = k0; k <= k1; k++) {
        const T = 2 + off + k * P, dir = (k + l) % 2 ? -1 : 1, d = t - T;
        if (d < -1.4) continue;
        if (d < 0) out.push({ k: 'w', x: ax ? lane : 0, z: ax ? 0 : lane, ax, w: Math.min(1, 1 + d / 1.4), id: l * 1000 + ax * 500 + k });
        else { const p = (-len / 2 + sp * d) * dir; if (Math.abs(p) > len / 2) continue; out.push({ k: 'c', x: ax ? lane : p, z: ax ? p : lane, r: .6, y: .5, w: 1, d: 1, ball: 1, id: l * 1000 + ax * 500 + k }); }
      }
    }
  }
  return out;
}
function xsZone(kind, v, t) {   // shrinking zone: the radius of the safe circle (0 when there is none)
  if (kind.id !== 'shrink') return 0;
  const M = xsMapOf(kind, v); let R0 = M.shape === 'circle' ? M.hw : Math.min(M.hw, M.hd) + 2;
  for (const s of M.sp) R0 = Math.max(R0, Math.hypot(s[0], s[1]) + 1.6);   // everybody starts inside the circle, even in the corners
  return Math.max(3.2, R0 - (R0 - 3.2) / (v ? 60 : 74) * Math.max(0, t - 3));
}
function xsLava(kind, v, t) { return kind.id === 'lava' ? Math.max(-1, (t - 9) * (v ? .26 : .2)) : -9; }
/* is somebody standing at x, y, z killed right now? (y = their feet) */
function xsHurt(kind, v, seed, t, x, y, z) {
  if (kind.id === 'lava') return y < xsLava(kind, v, t) - .2;
  return xsHurtIn(xsList(kind, v, seed, t), x, y, z);
}
function xsHurtIn(L, x, y, z) {   // the same, with the list of things already in hand
  for (const h of L) {
    if (h.k === 'c') { if (h.d && (x - h.x) * (x - h.x) + (z - h.z) * (z - h.z) < (h.r + .35) * (h.r + .35) && y < (h.ball ? 1.05 : 4)) return true; }
    else if (h.k === 'b') {
      if (!h.d || y > h.h) continue;
      const dx = Math.cos(h.a), dz = Math.sin(h.a), px = x - h.x, pz = z - h.z, u = px * dx + pz * dz;
      if (u < 0 || u > h.l) continue;
      const q = Math.abs(px * -dz + pz * dx); if (q < h.wd + .3) return true;
    } else if (h.k === 'r') { if (h.d1 && Math.abs(x - h.x) < h.w / 2 + .3 && Math.abs(z - h.z) < h.d / 2 + .3 && y < h.h) return true; }
  }
  return false;
}

/* ---------- geometry shared by the referee (server) and the game screen: walking into boxes, and rays ---------- */
function xwPush(M, x, z, y, rad) {   // push a circle (somebody standing with their feet at y) out of every box that is tall enough to stop them, and keep it on the floor
  for (let it = 0; it < 2; it++) for (const b of M.boxes) {
    const fy = b[5] || 0, top = fy + b[4]; if (top <= y + .45 || fy > y + 1.9) continue;
    const hx = b[2] / 2, hz = b[3] / 2, dx = x - b[0], dz = z - b[1];
    const cx = Math.max(-hx, Math.min(hx, dx)), cz = Math.max(-hz, Math.min(hz, dz)), ox = dx - cx, oz = dz - cz, d2 = ox * ox + oz * oz;
    if (d2 >= rad * rad) continue;
    if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (rad - d) / d; x += ox * k; z += oz * k; }
    else if (hx - Math.abs(dx) < hz - Math.abs(dz)) x = b[0] + (dx < 0 ? -1 : 1) * (hx + rad); else z = b[1] + (dz < 0 ? -1 : 1) * (hz + rad);
  }
  if (M.shape === 'circle') { const d = Math.hypot(x, z), R = M.hw - rad; if (d > R) { x *= R / d; z *= R / d; } }
  else { x = Math.max(-M.hw + rad, Math.min(M.hw - rad, x)); z = Math.max(-M.hd + rad, Math.min(M.hd - rad, z)); }
  return [x, z];
}
function xwRayBox(ox, oy, oz, dx, dy, dz, b, maxD) {   // distance along the ray to where it enters the box, or -1
  const x0 = b[0] - b[2] / 2, x1 = b[0] + b[2] / 2, z0 = b[1] - b[3] / 2, z1 = b[1] + b[3] / 2, y0 = b[5] || 0, y1 = y0 + b[4];
  let t0 = 0, t1 = maxD;
  const slab = (o, d, lo, hi) => { if (Math.abs(d) < 1e-9) return o >= lo && o <= hi; let a = (lo - o) / d, c = (hi - o) / d; if (a > c) { const q = a; a = c; c = q; } if (a > t0) t0 = a; if (c < t1) t1 = c; return t0 <= t1; };
  if (!slab(ox, dx, x0, x1) || !slab(oy, dy, y0, y1) || !slab(oz, dz, z0, z1)) return -1;
  return t0;
}
function xwRayCyl(ox, oy, oz, dx, dy, dz, cx, cz, r, y0, y1, maxD) {   // a standing person is a vertical cylinder
  const fx = ox - cx, fz = oz - cz, a = dx * dx + dz * dz; if (a < 1e-9) return -1;
  const b = fx * dx + fz * dz, c = fx * fx + fz * fz - r * r, disc = b * b - a * c; if (disc < 0) return -1;
  const sq = Math.sqrt(disc); let t = (-b - sq) / a; if (t < 0) t = (-b + sq) / a; if (t < 0 || t > maxD) return -1;
  const y = oy + dy * t; if (y < y0 || y > y1) return -1; return t;
}
function xwLos(M, ox, oy, oz, tx, ty, tz) {   // can you see from one point to the other? (no box in between)
  let dx = tx - ox, dy = ty - oy, dz = tz - oz; const L = Math.hypot(dx, dy, dz) || 1; dx /= L; dy /= L; dz /= L;
  for (const b of M.boxes) { const t = xwRayBox(ox, oy, oz, dx, dy, dz, b, L); if (t >= 0 && t < L - .05) return false; }
  return true;
}
/* =====================================================================================================
   v16 — WORLDS (server part 1): rooms, presence, saves, leaderboards, play-coin limits, the obstacle-course referee.
   The server owns every payout and every record: a client can say "I finished in 61 seconds" or "my tycoon is worth this much", and the server only
   believes what a person could really do (a fastest possible time per course, one milestone every little while, a daily limit on play coins).
   Play coins only; no real money. Original worlds, names and looks: no real game, brand or character is used.
   ===================================================================================================== */
const XWC = { MAXR: 12, MAXI: 8, DAYCAP: 4000, FILL: (Number(process.env.XW_FILL) | 0) || 7000, FILLP: 50000, CLAIMGAP: (Number(process.env.XW_CLAIMGAP) | 0) || 80000, SAVE: 1800, SAVES: 60, LAG: 120, HP: 100, SPD: 15 };   // (the two environment settings only make the waits shorter for tests)
const XW_MS = [20, 35, 60, 90, 130, 180, 250, 340, 460, 620];    // play coins for milestone 1 … 10 of a simulator / tycoon / tower defense world
const XF = { A: 1, IT: 2, FZ: 4, CR: 8, IM: 16, BOT: 32, W: 64 };
const xwRooms = new Map();
let xwSeq = 0, xwInfoAt = 0, xwInfoSig = '';
const xwDay = () => new Date().toISOString().slice(0, 10);
const xwR2 = n => Math.round(n * 100) / 100;
const xwNum = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : (d == null ? lo : d); };
function xwUser(u) {   // the WORLDS record on an account: coins won today, games, wins, duel rating, saved games, bests
  let s = u.xw; if (!s || typeof s !== 'object' || Array.isArray(s)) s = u.xw = {};
  if (s.d !== xwDay()) { s.d = xwDay(); s.c = 0; }
  for (const k of ['c', 'g', 'w', 'k']) if (!(s[k] >= 0)) s[k] = 0;
  if (!(s.r > 0)) s.r = 1000;
  for (const k of ['s', 'b', 'ob', 'cl', 'wn']) if (!s[k] || typeof s[k] !== 'object' || Array.isArray(s[k])) s[k] = {};
  return s;
}
function xwBrief(u) { const s = xwUser(u); return { c: s.c, g: s.g, w: s.w, k: s.k, r: Math.round(s.r), b: s.b, cl: s.cl, wn: s.wn, cap: XWC.DAYCAP }; }
function xwPay(u, n) {   // play coins from a world (a daily limit keeps it fair); returns how many were paid
  const st = xwUser(u), room = Math.max(0, XWC.DAYCAP - st.c), g = Math.min(Math.max(0, Math.floor(n)), room);
  if (g > 0) { st.c += g; editUser(u, x => { x.coins += g; }); }
  return g;
}
/* ---------- leaderboards ---------- */
function xwBoardGet(w) { if (!DB.xl || typeof DB.xl !== 'object') DB.xl = { b: {}, r: {} }; if (!DB.xl.b) DB.xl.b = {}; if (!DB.xl.r) DB.xl.r = {}; return DB.xl.b[w] || (DB.xl.b[w] = []); }
function xwBoard(w, name, score, low) {
  if (!Number.isFinite(score)) return false;
  const b = xwBoardGet(w), k = key(name); let e = b.find(x => key(x.n) === k);
  if (e) { if (low ? score >= e.s : score <= e.s) return false; e.s = score; e.d = xwDay(); }
  else b.push({ n: name, s: score, d: xwDay() });
  b.sort((a, c) => low ? a.s - c.s : c.s - a.s); if (b.length > 20) b.length = 20;
  saveSoon(); return true;
}
const xwLow = w => /^ob/.test(w);    // course times: the lowest wins; everything else the highest
function xwTopMsg(w) {
  const P = xwParse(w); if (!P) return null;
  const rows = xwBoardGet(w).slice(0, 10), m = { t: 'xwboard', w, rows, low: xwLow(w) ? 1 : 0 };
  if (P.k === 'du') { DB.xl.r = DB.xl.r || {}; m.rate = Object.entries(DB.xl.r).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([n, r]) => ({ n, s: Math.round(r) })); }
  return m;
}
function xwRank(w, name) { const b = xwBoardGet(w), k = key(name), i = b.findIndex(x => key(x.n) === k); return i < 0 ? 0 : i + 1; }
/* ---------- rooms ---------- */
const xwIsArena = r => r.k === 'du' || r.k === 'sv' || r.k === 'tg';
const xwHumans = r => r.ps.filter(p => p && !p.bot && p.c);
const xwPlayers = r => r.ps.filter(Boolean);
const xwCap = P => P.k === 'ob' ? XWC.MAXR : P.k === 'du' ? xdOf(P.n).mode.size : (P.k === 'sv' || P.k === 'tg') ? 10 : XWC.MAXI;
function xwCode() { for (;;) { let s = ''; for (let i = 0; i < 4; i++) s += 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]; if (![...xwRooms.values()].some(r => r.code === s)) return s; } }
function xwAudience(r) { const a = []; for (const p of r.ps) if (p && p.c && !p.bot) a.push(p.c); return a; }
function xwSendAll(r, o, except) { const s = JSON.stringify(o); for (const c of xwAudience(r)) { if (c === except) continue; try { c.raw(s); } catch (_) { /* gone */ } } }
function xwNewRoom(P, priv, hostName, solo) {
  const r = { id: ++xwSeq, w: P.id, k: P.k, n: P.n, code: xwCode(), priv: priv ? 1 : 0, solo: solo ? 1 : 0, host: hostName || '', ps: [], mx: xwCap(P), ph: 'lobby', t0: Date.now(), tp: 0, pl: 0, fillAt: 0, seed: Math.floor(Math.random() * 1e9), dirty: true, snT: 0, round: 0, sc: [0, 0], created: Date.now(), evs: [] };
  if (xwIsArena(r)) xwArenaInit(r);
  xwRooms.set(r.id, r); xwInfoSig = '';
  return r;
}
const XW_BOTS = ['Pixel', 'Blip', 'Nova', 'Rusty', 'Zap', 'Mochi', 'Turbo', 'Echo', 'Juno', 'Bolt', 'Dash', 'Ember', 'Fizz', 'Glint', 'Hex', 'Ivy'];
function xwMkPlayer(r, c, bot, bi) {
  const u = c && c.user;
  return { i: -1, c: c || null, bot: Boolean(bot), name: u ? u.name : XW_BOTS[(bi + r.id) % XW_BOTS.length] + ' 🤖', key: u ? key(u.name) : '', cls: u ? (u.cls || 'knight') : ['knight', 'archer', 'rider'][bi % 3], lk: u ? (u.look || {}) : {},
    team: -1, x: 0, y: 0, z: 0, ry: 0, pit: 0, hp: XWC.HP, alive: false, wait: true, ws: [], am: [], cur: 0, nf: 0, rl: 0, kills: 0, deaths: 0, pts: 0, mvT: Date.now(), hist: [], tpq: 0, inv: 0, resp: 0, nfz: 0, fl: 0, held: 0, out: 0, st: 0, lv: 1, aim: .05, lastHit: 0, pen: 0, wp: null, stk: 0, stkT: 0, hurtBy: -1, dashAt: 0, reactAt: 0, burst: 0, fwd: 0 };
}
function xwSlot(r, p) { let i = 0; while (r.ps[i]) i++; p.i = i; r.ps[i] = p; return p; }
function xwSeat(r, c) {
  const p = xwMkPlayer(r, c, false, 0);
  if (r.ps.filter(Boolean).length >= r.mx) { const b = r.ps.findIndex(q => q && q.bot); if (b < 0) return null; p.i = b; p.team = r.ps[b].team; r.ps[b] = p; }
  else xwSlot(r, p);
  c.xw = { r, i: p.i, joinT: Date.now(), lastClaim: 0, saveAt: 0, statAt: 0 };
  if (xwIsArena(r)) xwArenaSeated(r, p);
  return p;
}
function xwRosMsg(r, c) {
  const a = c.xw || {};
  const m = { t: 'xwroom', id: r.id, w: r.w, k: r.k, code: r.code, priv: r.priv, solo: r.solo, host: r.host, you: a.i == null ? -1 : a.i, mx: r.mx, seed: r.seed, me: xwBrief(c.user), ph: r.ph,
    ros: xwPlayers(r).map(p => ({ i: p.i, n: p.name, cls: p.cls, lk: p.lk, bot: p.bot ? 1 : 0, tm: p.team })) };
  if (r.k === 'si' || r.k === 'ty' || r.k === 'td') m.sv = xwUser(c.user).s[r.w] || '';
  if (xwIsArena(r)) { Object.assign(m, xwArenaInfo(r)); const q = r.ps[a.i]; if (q) { m.q = q.tpq; m.sp = [xwR2(q.x), xwR2(q.y), xwR2(q.z), xwR2(q.ry)]; m.mk = q.ws; m.hp = q.hp; m.alive = q.alive ? 1 : 0; } }
  return m;
}
function xwRoomAll(r) { for (const c of xwAudience(r)) { try { c.send(xwRosMsg(r, c)); } catch (_) { /* gone */ } } r.dirty = true; xwInfoSig = ''; }
function xwResend(c) { const a = c.xw; if (!a) return; c.send(xwRosMsg(a.r, c)); r_snapNow(a.r); }
function r_snapNow(r) { r.snT = 0; r.dirty = true; }
function xwFindRoom(P, m, c) {
  const code = String(m.code || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  if (code) return { r: [...xwRooms.values()].find(x => x.code === code) || null, byCode: true };
  if (m.mode === 'solo') return { r: xwNewRoom(P, true, c.user.name, true) };
  if (m.mode === 'new') return { r: xwNewRoom(P, true, c.user.name, false) };
  const open = [...xwRooms.values()].filter(x => x.w === P.id && !x.priv && xwCanJoin(x));
  open.sort((a, b) => xwHumans(b).length - xwHumans(a).length);
  return { r: open[0] || xwNewRoom(P, false, c.user.name, false) };
}
function xwCanJoin(r) { return xwPlayers(r).length < r.mx || xwPlayers(r).some(p => p.bot); }
function xwJoin(c, m) {
  const u = c.user; if (!u) return;
  let P = xwParse(m.w);
  if (!P && !m.code) return c.send({ t: 'xwdeny', why: 'bad' });
  if (c.xw) { if (P && c.xw.r.w === P.id && !m.code && m.mode !== 'new' && m.mode !== 'solo') { xwResend(c); return; } xwLeave(c, false); }
  if (c.room || c.queue || c.pen || c.spec || c.sp || c.soc || c.arc || c.wd || c.sq) leaveAll(c);
  tradeDrop(c, `${u.name} joined a world — trade cancelled.`);
  const f = P ? xwFindRoom(P, m, c) : xwFindRoom({ id: '' }, m, c);
  const r = f.r; if (!r) return c.send({ t: 'xwdeny', why: 'none' });
  if (!xwCanJoin(r)) return c.send({ t: 'xwdeny', why: 'full' });
  if (xwHumans(r).some(p => p.key === key(u.name))) { const o = xwHumans(r).find(p => p.key === key(u.name)); if (o.c && o.c !== c) { o.c.xw = null; try { o.c.send({ t: 'xwleft', why: 'You joined again somewhere else.' }); } catch (_) { /* gone */ } } r.ps[o.i] = null; }
  const p = xwSeat(r, c); if (!p) return c.send({ t: 'xwdeny', why: 'full' });
  if (!r.host || !xwHumans(r).some(q => key(q.name) === key(r.host))) r.host = u.name;
  xwUser(u).g++; saveSoon();
  xwRoomAll(r);
}
function xwCloseRoom(r) { for (const c of xwAudience(r)) { c.xw = null; try { c.send({ t: 'xwleft', why: 'The room closed.' }); } catch (_) { /* gone */ } } xwRooms.delete(r.id); xwInfoSig = ''; }
function xwLeave(c, tell) {
  const a = c.xw; if (!a) return; const r = a.r; c.xw = null;
  const p = r.ps[a.i];
  if (p && p.c === c) {
    if (xwIsArena(r) && r.ph !== 'lobby' && xwHumans(r).length > 1 && !(r.ph === 'over')) { p.bot = true; p.c = null; p.name = p.name.replace(/ 🤖$/, '') + ' 🤖'; p.key = ''; p.lv = 1; xwArenaBotted(r, p); }
    else r.ps[a.i] = null;
  }
  if (tell) { try { c.send({ t: 'xwleft' }); sendMe(c); } catch (_) { /* gone */ } }
  if (!xwHumans(r).length) { xwRooms.delete(r.id); xwInfoSig = ''; return; }
  if (r.host && key(r.host) === (c.user ? key(c.user.name) : '')) r.host = xwHumans(r)[0].name;
  xwRoomAll(r);
}
/* ---------- the obstacle courses, simulators, tycoons, tower defense: presence and records ---------- */
function xwPosIdle(c, m) {
  const a = c.xw; if (!a) return; const r = a.r, p = r.ps[a.i]; if (!p || r.k !== 'ob') return;
  const now = Date.now(); if (now - p.mvT < 45) return; p.mvT = now;
  p.x = xwNum(m.x, -3000, 3000); p.y = xwNum(m.y, -60, 400); p.z = xwNum(m.z, -3000, 3000); p.ry = xwNum(m.ry, -7, 7); p.st = xwNum(m.st, 0, 40) | 0; p.fl = (m.fl | 0) & 15; r.dirty = true;
}
function xwSnapIdle(r, now) {
  const gap = r.k === 'ob' ? 110 : 1500;
  if (!r.dirty || now - r.snT < gap) return;
  r.snT = now; r.dirty = false;
  if (r.k === 'ob') xwSendAll(r, { t: 'xws', ps: xwPlayers(r).map(p => [p.i, xwR2(p.x), xwR2(p.y), xwR2(p.z), xwR2(p.ry), p.st, p.fl]) });
  else xwSendAll(r, { t: 'xwr', ps: xwPlayers(r).map(p => [p.i, p.sc || 0]) });
}
H.xwlist = c => { c.xwWatch = Date.now(); c.send(xwInfoMsg(c)); };
H.xwjoin = (c, m) => { xwJoin(c, m || {}); };
H.xwleave = c => { if (c.xw) xwLeave(c, true); };
H.xwtop = (c, m) => { const t = xwTopMsg(String((m && m.w) || '')); if (!t) return; const P = xwParse(t.w), s = xwUser(c.user); t.you = { best: s.b[t.w] == null ? null : s.b[t.w], rank: xwRank(t.w, c.user.name), rating: Math.round(s.r), wins: s.wn[t.w] || 0 }; c.send(t); };
H.xwpos = (c, m) => { if (!c.xw) return; if (xwIsArena(c.xw.r)) xwPosArena(c, m || {}); else xwPosIdle(c, m || {}); };
H.xwstat = (c, m) => {   // "my simulator / tycoon is worth this much", "my best wave is this": it goes on the board and the list of players
  const a = c.xw; if (!a || !m) return; const r = a.r, p = r.ps[a.i]; if (!p || (r.k !== 'si' && r.k !== 'ty' && r.k !== 'td')) return;
  const now = Date.now(); if (now - a.statAt < 4000 && !m.f) return; a.statAt = now;
  const v = xwNum(m.s, 0, 1e15); p.sc = v; r.dirty = true;
  const s = xwUser(c.user); if (!(s.b[r.w] >= v)) { s.b[r.w] = v; xwBoard(r.w, c.user.name, v, false); saveSoon(); }
};
H.xwsave = (c, m) => {
  const a = c.xw; if (!a || !m) return; const r = a.r; if (r.k !== 'si' && r.k !== 'ty' && r.k !== 'td') return;
  const d = typeof m.d === 'string' ? m.d : ''; if (!d || d.length > XWC.SAVE) return;
  const now = Date.now(); if (now - a.saveAt < 3000 && !m.f) return; a.saveAt = now;
  const s = xwUser(c.user); s.s[r.w] = d;
  const ks = Object.keys(s.s); while (ks.length > XWC.SAVES) delete s.s[ks.shift()];
  saveSoon();
};
H.xwclaim = (c, m) => {   // a milestone in a simulator / tycoon / tower defense world (one every little while, in order)
  const a = c.xw; if (!a || !m) return; const r = a.r; if (r.k !== 'si' && r.k !== 'ty' && r.k !== 'td') return;
  const now = Date.now(), s = xwUser(c.user), n = s.cl[r.w] | 0;
  if (n >= XW_MS.length || (m.m | 0) !== n) return c.send({ t: 'xwres', k: 'ms', w: r.w, m: n, pay: 0, done: n >= XW_MS.length ? 1 : 0 });
  const since = now - Math.max(a.joinT, a.lastClaim);
  if (since < XWC.CLAIMGAP) return c.send({ t: 'xwres', k: 'ms', w: r.w, m: n, pay: 0, wait: Math.ceil((XWC.CLAIMGAP - since) / 1000) });
  a.lastClaim = now; s.cl[r.w] = n + 1;
  const pay = xwPay(c.user, XW_MS[n]); saveSoon();
  c.send({ t: 'xwres', k: 'ms', w: r.w, m: n, pay, cl: n + 1, capped: pay < XW_MS[n] ? 1 : 0 }); sendMe(c);
};
H.xwscore = (c, m) => {   // an obstacle course finished: the time is checked against the fastest anybody could possibly run it
  const a = c.xw; if (!a || !m) return; const r = a.r; if (r.k !== 'ob') return;
  const o = xobOf(r.n), ms = xwNum(m.ms, 0, 36e5), st = o.stages;
  if (ms < st * 3500) return c.send({ t: 'xwres', k: 'ob', w: r.w, ms, pay: 0, bad: 1 });
  const s = xwUser(c.user), day = xwDay(), first = s.ob[r.w] !== day;
  let pay = 0; if (first) { s.ob[r.w] = day; pay = xwPay(c.user, 30 + o.tier * 30); }
  const old = s.b[r.w], best = old == null || ms < old; if (best) s.b[r.w] = ms;
  xwBoard(r.w, c.user.name, ms, true); saveSoon();
  c.send({ t: 'xwres', k: 'ob', w: r.w, ms, pay, best: best ? 1 : 0, bestMs: s.b[r.w], rank: xwRank(r.w, c.user.name), capped: first && pay < 30 + o.tier * 30 ? 1 : 0 }); sendMe(c);
  xwSendAll(r, { t: 'xwev', k: 'fin', i: a.i, ms }, c);
};
/* ---------- the list of worlds with people in them (only sent to people who have the WORLDS page open) ---------- */
function xwInfoMsg() { const cnt = {}; for (const r of xwRooms.values()) { if (r.priv && r.solo) continue; const n = xwHumans(r).length; if (n) cnt[r.w] = (cnt[r.w] || 0) + n; } return { t: 'xwinfo', c: cnt, n: [...xwRooms.values()].reduce((s, r) => s + xwHumans(r).length, 0) }; }
function xwTick() {
  const now = Date.now();
  for (const r of [...xwRooms.values()]) {
    if (!xwHumans(r).length) { xwRooms.delete(r.id); xwInfoSig = ''; continue; }
    if (xwIsArena(r)) xwArenaTick(r, now); else xwSnapIdle(r, now);
  }
  if (now - xwInfoAt >= 2000) {
    xwInfoAt = now; const m = xwInfoMsg(), sig = JSON.stringify(m);
    if (sig !== xwInfoSig) { xwInfoSig = sig; const s = JSON.stringify(m); for (const c of online.values()) if (c.xwWatch && now - c.xwWatch < 70000) { try { c.raw(s); } catch (_) { /* gone */ } } }
  }
}
/* ---------- admin commands ---------- */
def('xw', 'xw', 'Worlds', () => {
  if (!xwRooms.size) return '🌐 Worlds: no room is open.';
  return '🌐 Worlds:\n' + [...xwRooms.values()].map(r => `  #${r.id} ${r.w} code ${r.code}${r.priv ? ' (private)' : ''}: ${xwHumans(r).length} player(s), ${xwPlayers(r).length - xwHumans(r).length} bot(s), ${r.ph}`).join('\n');
});
def('xwclose', 'xwclose <code|all>', 'Worlds', (c, a) => {
  const w = String(a[0] || '').toUpperCase(); if (!w) return 'Usage: xwclose <code|all>';
  const lst = w === 'ALL' ? [...xwRooms.values()] : [...xwRooms.values()].filter(r => r.code === w);
  if (!lst.length) return 'No such room.';
  for (const r of lst) xwCloseRoom(r);
  return `Closed ${lst.length} room(s).`;
});
def('xwkick', 'xwkick <user>', 'Worlds', (c, a) => { const x = online.get(key(a[0])); if (!x || !x.xw) return 'That player is not in a world.'; xwLeave(x, true); return `${x.user.name} was removed from the world.`; });
/* =====================================================================================================
   v16 — WORLDS (server part 2): the referee of the shooter duels, the survival arenas and the tag games — and the bots that fill the empty seats.
   Where you stand is told by your own screen (the server only lets you move as fast as a person can); what you hit, what hurts you and who has won is decided here.
   Shots are rewound a little (120 ms) so that what you saw is what counts.
   ===================================================================================================== */
const xwTeamed = r => r.k === 'du' ? r.mode.teams === 2 : r.k === 'tg' ? (r.tgm.kind.id === 'ctf' || r.tgm.kind.id === 'turf') : false;
const xwTarget = r => r.k === 'du' ? (r.mode.id === 'ffa' ? 6 : r.mode.size) : r.k === 'sv' ? 8 : ({ potato: 6, sumo: 6, koth: 6, coins: 6, turf: 6, ctf: 8, hide: 8 }[r.tgm.kind.id] || 8);
function xwArenaInit(r) {
  if (r.k === 'du') { const o = xdOf(r.n); r.mode = o.mode; r.map = xwMap(o.map); }
  else if (r.k === 'sv') { r.sv = xsOf(r.n); r.map = xsMapOf(r.sv.kind, r.sv.v); }
  else { r.tgm = xtOf(r.n); r.map = xwMap(r.tgm.kind.map[r.tgm.v]); }
  r.lastT = Date.now(); r.kit = null; r.tg = null; r.res = null;
}
function xwArenaInfo(r) { const m = { map: r.map.i, sc: r.sc, rd: r.round }; if (r.kit) m.kit = r.kit; return m; }
function xwPickTeam(r) { const n = [0, 0]; for (const p of xwPlayers(r)) if (p.team === 0 || p.team === 1) n[p.team]++; return n[1] < n[0] ? 1 : 0; }
function xwArenaSeated(r, p) {
  if (xwTeamed(r) && p.team < 0) p.team = xwPickTeam(r);
  const now = Date.now();
  if (r.ph === 'lobby') { xwSpawn(r, p, now); if (!r.fillAt) r.fillAt = now + (r.solo ? 2500 : r.priv ? XWC.FILLP : XWC.FILL); }
  else if (r.k === 'du' && r.mode.kills) xwSpawn(r, p, now);
  else { p.wait = true; p.alive = false; }
}
function xwArenaBotted(r, p) { p.aim = .06; p.sk = .5; p.reactAt = 0; if (r.ph === 'play' && xwHumans(r).length < 1) p.alive = false; }
function xwFillBots(r) {
  const want = xwTarget(r); let n = 0;
  const per = xwTeamed(r) ? Math.ceil(want / 2) : 0;
  for (;;) {
    const cur = xwPlayers(r); if (cur.length >= want || cur.length >= r.mx) break;
    const p = xwMkPlayer(r, null, true, n++ + cur.length);
    p.aim = .035 + Math.random() * .045; p.sk = .35 + Math.random() * .5; p.lv = 1;
    if (xwTeamed(r)) { const cnt = [0, 0]; for (const q of cur) if (q.team === 0 || q.team === 1) cnt[q.team]++; if (cnt[0] >= per && cnt[1] >= per) break; p.team = cnt[1] < cnt[0] ? 1 : 0; }
    xwSlot(r, p);
  }
}
function xwSpawn(r, p, now, resp) {
  const M = r.map; let sp;
  if (xwTeamed(r) && p.team >= 0) { const L = p.team ? M.spB : M.spA; const used = r.ps.filter(q => q && q !== p && q.team === p.team && q.alive).length; sp = L[(resp ? Math.floor(Math.random() * L.length) : used) % L.length]; }
  else {
    let best = null, bd = -1;
    for (let k = 0; k < 6; k++) { const c = M.sp[Math.floor(Math.random() * M.sp.length)]; let d = 1e9; for (const q of r.ps) if (q && q !== p && q.alive) d = Math.min(d, Math.hypot(q.x - c[0], q.z - c[1])); if (d > bd) { bd = d; best = c; } }
    sp = best;
  }
  p.x = sp[0]; p.z = sp[1]; p.y = xwGround(M, p.x, p.z, 3, 0); p.ry = sp[2]; p.pit = 0; p.hist = []; p.hp = XWC.HP; p.alive = true; p.wait = false; p.nfz = 0; p.zt = 0; p.fl &= XF.IT | XF.BOT; p.resp = 0; p.mvT = now; p.out = 0;
  p.ws = []; p.am = []; p.cur = 0; p.rl = 0; p.rlS = -1; p.nf = now + 250;
  if (r.k === 'du') {
    const kit = r.mode.rounds ? (r.kit || XW_KITS[0]) : XW_KITS[Math.floor(Math.random() * XW_KITS.length)];
    p.ws = [kit[0], kit[1], 'knife']; p.am = [XW_GUNS[kit[0]].mag, XW_GUNS[kit[1]].mag, 0]; p.kit = kit;
    p.inv = r.mode.kills ? now + 1800 : 0;
  }
  p.tpq++;
  if (p.c) p.c.send({ t: 'xwtp', x: xwR2(p.x), y: xwR2(p.y), z: xwR2(p.z), ry: xwR2(p.ry), q: p.tpq, kit: p.ws, hp: p.hp });
}
function xwSpawnAll(r, now) { for (const t of [0, 1]) for (const p of xwPlayers(r)) if (xwTeamed(r) ? p.team === t : t === 0) { p.wait = false; xwSpawn(r, p, now); } }
/* ---------- where people are ---------- */
function xwPosArena(c, m) {
  const a = c.xw, r = a.r, p = r.ps[a.i]; if (!p || p.c !== c || !p.alive || p.wait) return;
  if (r.ph === 'count' || r.ph === 'rend' || r.ph === 'over') return;
  if (p.fl & XF.FZ) return;
  if (r.k === 'tg' && r.tg && r.tg.hold && (p.fl & XF.IT) && r.ph === 'play' && Date.now() - r.tp < r.tg.hold * 1000) return;   // hide and seek: the seekers wait with their eyes shut until the hiding time is over
  if ((m.q | 0) < p.tpq) return;
  const now = Date.now(); if (now - p.mvT < 28) return;
  const dt = Math.max(.03, Math.min(1, (now - p.mvT) / 1000));
  let x = xwNum(m.x, -90, 90), y = xwNum(m.y, -40, 60), z = xwNum(m.z, -90, 90);
  const maxd = XWC.SPD * dt + 1.6;
  if (Math.hypot(x - p.x, z - p.z) > maxd) { p.tpq++; try { c.send({ t: 'xwtp', x: xwR2(p.x), y: xwR2(p.y), z: xwR2(p.z), ry: xwR2(p.ry), q: p.tpq }); } catch (_) { /* gone */ } return; }
  y = Math.min(y, p.y + 10 * dt + 2.2);
  if (r.k === 'du' || (r.k === 'tg')) { const q = xwPush(r.map, x, z, y, .4); x = q[0]; z = q[1]; }
  p.x = x; p.y = y; p.z = z; p.mvT = now; p.ry = xwNum(m.ry, -7, 7); p.pit = xwNum(m.pit, -1.5, 1.5);
  p.hist.push([now, x, y, z]); if (p.hist.length > 24) p.hist.shift();
}
function xwPosAt(q, tms) {   // where somebody was a moment ago
  const h = q.hist; if (!h || h.length < 2) return [q.x, q.y, q.z];
  if (tms >= h[h.length - 1][0]) return [q.x, q.y, q.z];
  if (tms <= h[0][0]) return [h[0][1], h[0][2], h[0][3]];
  for (let i = h.length - 1; i > 0; i--) if (h[i - 1][0] <= tms) { const a = h[i - 1], b = h[i], k = (tms - a[0]) / Math.max(1, b[0] - a[0]); return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k]; }
  return [q.x, q.y, q.z];
}
/* ---------- shooting ---------- */
const xwEv = (r, o) => xwSendAll(r, Object.assign({ t: 'xwev' }, o));
function xwReload(p, now) { const g = XW_GUNS[p.ws[p.cur]]; if (!g || g.melee || p.rl > now || p.am[p.cur] >= g.mag) return false; p.rl = now + g.rel * 1000; p.rlS = p.cur; return true; }
function xwShoot(r, p, now, ry, pit, lag) {
  const g = XW_GUNS[p.ws[p.cur]]; if (!g || !p.alive) return false;
  if (now < p.nf || now < p.rl) return false;
  if (!g.melee) { if (p.am[p.cur] <= 0) { xwReload(p, now); return false; } p.am[p.cur] -= 1; if (p.am[p.cur] <= 0) xwReload(p, now + 80); }
  p.nf = now + 1000 / g.rate - 35; p.inv = 0;
  const ex = p.x, ey = p.y + 1.55, ez = p.z, rays = (g.pel || 1) * (g.burst || 1), dmgTo = new Map(), tracers = [];
  for (let k = 0; k < rays; k++) {
    const yw = ry + (Math.random() * 2 - 1) * g.spr * (g.melee ? 0 : 1), pt = pit + (Math.random() * 2 - 1) * g.spr * (g.melee ? 0 : 1);
    const dx = Math.sin(yw) * Math.cos(pt), dy = Math.sin(pt), dz = Math.cos(yw) * Math.cos(pt);
    let wallD = g.rng;
    if (dy < -1e-4) { const f = -ey / dy; if (f > 0 && f < wallD) wallD = f; }
    for (const b of r.map.boxes) { const d = xwRayBox(ex, ey, ez, dx, dy, dz, b, wallD); if (d >= 0 && d < wallD) wallD = d; }
    let best = null, bd = wallD, head = false;
    for (const q of r.ps) {
      if (!q || q === p || !q.alive || q.wait || (xwTeamed(r) && q.team === p.team)) continue;
      const pos = xwPosAt(q, now - lag), d = xwRayCyl(ex, ey, ez, dx, dy, dz, pos[0], pos[2], .5, pos[1], pos[1] + 1.85, bd);
      if (d >= 0 && d < bd) { bd = d; best = q; head = ey + dy * d - pos[1] > 1.45; }
    }
    if (best) { const fall = g.pel > 1 ? 1 - .55 * Math.min(1, bd / g.rng) : 1, dm = g.dmg * (head ? g.hs : 1) * fall, e = dmgTo.get(best) || { d: 0, h: false }; e.d += dm; e.h = e.h || head; dmgTo.set(best, e); }
    if (tracers.length < 8) tracers.push([xwR2(ex + dx * bd), xwR2(ey + dy * bd), xwR2(ez + dz * bd), best ? 1 : 0]);
  }
  xwEv(r, { k: 'shot', i: p.i, w: p.ws[p.cur], o: [xwR2(ex), xwR2(ey), xwR2(ez)], e: tracers });
  for (const [q, e] of dmgTo) xwDamage(r, q, e.d, p, p.ws[p.cur], e.h, now);
  return true;
}
function xwDamage(r, q, dmg, by, w, head, now) {
  if (!q.alive || q.inv > now || r.ph !== 'play') return;
  dmg = Math.round(dmg); q.hp -= dmg; q.lastHit = now; q.hurtBy = by ? by.i : -1;
  xwEv(r, { k: 'hit', by: by ? by.i : -1, to: q.i, d: dmg, h: head ? 1 : 0, hp: Math.max(0, q.hp) });
  if (q.hp <= 0) xwKill(r, q, by, w, head, now);
}
function xwKill(r, q, by, w, head, now) {
  q.alive = false; q.hp = 0; q.deaths++; q.out = now;
  if (by && by !== q) { by.kills++; if (r.k === 'du') { if (r.mode.id === 'ffa') by.pts++; else if (r.mode.id === 'tdm') r.sc[by.team]++; } }
  xwEv(r, { k: 'kill', by: by ? by.i : -1, to: q.i, w, h: head ? 1 : 0 });
  if (r.k === 'du' && r.mode.kills) q.resp = now + 2600;
}
H.xwfire = (c, m) => {
  const a = c.xw; if (!a) return; const r = a.r; if (r.k !== 'du') return; const p = r.ps[a.i];
  if (!p || p.c !== c || !p.alive || p.wait || r.ph !== 'play') return;
  xwShoot(r, p, Date.now(), xwNum(m && m.ry, -7, 7), xwNum(m && m.pit, -1.5, 1.5), XWC.LAG);
};
H.xwreload = c => { const a = c.xw; if (!a || a.r.k !== 'du') return; const p = a.r.ps[a.i]; if (p && p.alive && a.r.ph === 'play') xwReload(p, Date.now()); };
H.xwslot = (c, m) => {
  const a = c.xw; if (!a || a.r.k !== 'du') return; const p = a.r.ps[a.i]; if (!p || !p.alive) return;
  const s = (Number(m && m.s) | 0); if (s < 0 || s > 2 || !p.ws[s] || s === p.cur) return;
  p.cur = s; p.rl = 0; p.rlS = -1; p.nf = Math.max(p.nf, Date.now() + 260);
};
H.xwstart = c => { const a = c.xw; if (!a || !xwIsArena(a.r)) return; const r = a.r; if (r.ph === 'lobby' && key(r.host) === key(c.user.name)) r.fillAt = Date.now() - 1; };
/* ---------- the phases of a match ---------- */
function xwStart(r, now) {
  xwFillBots(r);
  if (xwTeamed(r)) for (const p of xwPlayers(r)) if (p.team < 0) p.team = xwPickTeam(r);
  r.sc = [0, 0]; r.round = 0; r.res = null;
  for (const p of xwPlayers(r)) { p.kills = 0; p.deaths = 0; p.pts = 0; p.held = 0; p.fl = 0; }
  xwNextRound(r, now);
}
function xwNextRound(r, now) {
  r.round++; r.seed = Math.floor(Math.random() * 1e9);
  if (r.k === 'du' && r.mode.rounds) r.kit = XW_KITS[Math.floor(Math.random() * XW_KITS.length)];
  if (r.k === 'tg') xwTgSetup(r);
  for (const p of xwPlayers(r)) { p.wait = false; if (r.k !== 'tg' || r.tg.k !== 'potato' || !p.out || r.round === 1) p.out = 0; }
  xwSpawnAll(r, now);
  if (r.k === 'tg') xwTgAfterSpawn(r, now);
  r.ph = 'count'; r.t0 = now; r.pl = r.round === 1 ? 4200 : 3200; r.tp = 0;
  xwEv(r, { k: 'count', rd: r.round, kit: r.kit, sc: r.sc, seed: r.seed, tl: r.pl / 1000 });
  xwRoomAll(r);
}
function xwArenaTick(r, now) {
  const dt = Math.min(.12, Math.max(.01, (now - r.lastT) / 1000)); r.lastT = now;
  for (const p of r.ps) if (p && p.rlS >= 0 && now >= p.rl) { const g = XW_GUNS[p.ws[p.rlS]]; if (g) p.am[p.rlS] = g.mag; p.rlS = -1; }
  switch (r.ph) {
    case 'lobby': {
      if (!r.fillAt) r.fillAt = now + XWC.FILL;
      if (now >= r.fillAt) xwStart(r, now);
      break;
    }
    case 'count': if (now >= r.t0 + r.pl) { r.ph = 'play'; r.tp = now; r.t0 = now; r.pl = 0; if (r.sv) { r.sv.sdT = 0; r.sv.hz = null; r.sv.hzN = 0; } xwEv(r, { k: 'go', rd: r.round }); r.dirty = true; } break;
    case 'play': xwBotsThink(r, now, dt); if (r.ph === 'play') { if (r.k === 'du') xwPlayDu(r, now, dt); else if (r.k === 'sv') xwPlaySv(r, now, dt); else xwPlayTg(r, now, dt); } break;
    case 'rend': if (now >= r.t0 + r.pl) xwNextRound(r, now); break;
    case 'over': if (now >= r.t0 + r.pl) { r.ph = 'lobby'; r.t0 = now; r.fillAt = now + 6000; r.sc = [0, 0]; r.round = 0; r.res = null; for (const p of xwPlayers(r)) { p.wait = false; p.fl = 0; xwSpawn(r, p, now); } xwRoomAll(r); } break;
  }
  const gap = r.ph === 'play' || r.ph === 'count' ? 50 : 250;
  if (r.dirty || now - r.snT >= gap) xwArenaSnap(r, now);
}
function xwArenaSnap(r, now) {
  r.snT = now; r.dirty = false;
  const play = r.ph === 'play', t = play ? (now - r.tp) / 1000 : 0;
  const m = { t: 'xws', ph: r.ph, rd: r.round, tl: r.ph === 'count' || r.ph === 'rend' || r.ph === 'over' ? Math.max(0, Math.round((r.t0 + r.pl - now) / 100) / 10) : r.ph === 'lobby' && r.fillAt ? Math.max(0, Math.round((r.fillAt - now) / 100) / 10) : 0, rt: Math.round(t * 20) / 20, sd: r.seed, sc: r.sc,
    ps: xwPlayers(r).map(p => [p.i, xwR2(p.x), xwR2(p.y), xwR2(p.z), xwR2(p.ry), Math.max(0, Math.round(p.hp)), (p.alive ? XF.A : 0) | (p.fl & (XF.IT | XF.FZ | XF.CR | XF.IM)) | (p.inv > now ? XF.IM : 0) | (p.bot ? XF.BOT : 0) | (p.wait ? XF.W : 0), p.cur, p.am[p.cur] == null ? 0 : p.am[p.cur], p.pts | 0, p.kills | 0, p.deaths | 0, p.team]) };
  if (r.k === 'tg' && r.tg) m.tg = xwTgSnap(r);
  if (r.k === 'sv' && play) m.zn = xsZone(r.sv.kind, r.sv.v, t);
  xwSendAll(r, m);
}
/* ---------- the shooter duels ---------- */
function xwPlayDu(r, now, dt) {
  const M = r.mode, t = (now - r.tp) / 1000;
  if (M.kills) for (const p of xwPlayers(r)) if (!p.alive && !p.wait && p.resp && now >= p.resp) xwSpawn(r, p, now, true);
  if (M.rounds) {   // duel / 2v2: a round is over when a side has nobody left (or after 55 seconds: the side with more health wins)
    const alive = [0, 0], hp = [0, 0];
    for (const p of xwPlayers(r)) if (!p.wait && p.team >= 0) { if (p.alive) { alive[p.team]++; hp[p.team] += p.hp; } }
    if (alive[0] && alive[1] && t < 55) return;
    const win = alive[0] && !alive[1] ? 0 : alive[1] && !alive[0] ? 1 : alive[0] && alive[1] ? (hp[0] > hp[1] ? 0 : hp[1] > hp[0] ? 1 : -1) : -1;
    if (win >= 0) r.sc[win]++;
    xwEv(r, { k: 'round', win, sc: r.sc, rd: r.round });
    if (r.sc[0] >= M.rounds || r.sc[1] >= M.rounds) xwOver(r, now, r.sc[0] > r.sc[1] ? 0 : 1);
    else { r.ph = 'rend'; r.t0 = now; r.pl = 3000; r.dirty = true; }
    return;
  }
  if (M.teams) { if (r.sc[0] >= M.kills || r.sc[1] >= M.kills || t >= M.time) xwOver(r, now, r.sc[0] === r.sc[1] ? -1 : r.sc[0] > r.sc[1] ? 0 : 1); }
  else {
    let top = null; for (const p of xwPlayers(r)) if (!top || p.pts > top.pts) top = p;
    if (top && (top.pts >= M.kills || t >= M.time)) xwOver(r, now, top.pts > 0 ? top.i : -1);
  }
}
/* ---------- survival ---------- */
function xwSvOut(r, p, now, why) {
  p.alive = false; p.out = now; p.deaths++;
  let still = 0; for (const q of r.ps) if (q && q.alive && !q.wait && q !== p) still++;
  p.place = still + 1;
  xwEv(r, { k: 'out', i: p.i, why, pl: p.place });
}
function xwPlaySv(r, now, dt) {
  const t = (now - r.tp) / 1000, sv = r.sv, K = sv.kind, zone = xsZone(K, sv.v, t);
  let alive = 0, total = 0, sdv = null;
  if (zone > 0 && zone < 3.21) {   // the circle cannot get any smaller: every few seconds the one farthest from the middle is out
    if (!sv.sdT) sv.sdT = now + 2500;
    if (now >= sv.sdT) { let fd = -1; for (const q of xwPlayers(r)) { if (q.wait || !q.alive) continue; const d = Math.hypot(q.x, q.z); if (d > fd) { fd = d; sdv = q; } } sv.sdT = now + 3500; }
  }
  for (const p of xwPlayers(r)) {
    if (p.wait) continue; total++;
    if (!p.alive) continue;
    let dead = '';
    if (K.id === 'lava') { if (p.bot ? t > p.climb : p.y < xsLava(K, sv.v, t) - .25) dead = 'lava'; }
    else {
      if (zone > 0) { if (Math.hypot(p.x, p.z) > zone + .3) p.zt = (p.zt || 0) + dt; else p.zt = Math.max(0, (p.zt || 0) - dt * 2); if (p.zt > 1.2) dead = 'zone'; }
      if (!dead && sdv === p) dead = 'zone';
      if (!dead && xsFloor(K, sv.v, r.seed, t, p.x, p.z) < 0 && p.y < .4) { p.nfz += dt; if (p.nfz > .9) dead = 'fell'; } else if (!dead) p.nfz = 0;
      if (!dead && p.y < -4) dead = 'fell';
      if (!dead && t > 2.5 && xsHurt(K, sv.v, r.seed, t, p.x, p.y, p.z)) dead = 'hit';
    }
    if (dead) { xwSvOut(r, p, now, dead); continue; }
    alive++;
  }
  const limit = K.id === 'lava' ? 115 : K.id === 'shrink' ? 125 : 100;
  if ((total >= 2 && alive <= 1) || alive === 0 || t >= limit) xwOver(r, now, -2);
}
/* ---------- the end of a match: results, rating, play coins ---------- */
function xwRate(r, winTeam) {
  for (const p of xwHumans(r)) {
    const opp = xwPlayers(r).filter(q => q.team !== p.team);
    if (!opp.length) continue;
    const s = xwUser(p.c.user), allBots = opp.every(q => q.bot), avg = opp.reduce((a, q) => a + (q.bot ? 1000 : xwUser(online.get(q.key) ? online.get(q.key).user : p.c.user).r), 0) / opp.length;
    const E = 1 / (1 + Math.pow(10, (avg - s.r) / 400)), S = p.team === winTeam ? 1 : 0, K = 24 * (allBots ? .4 : 1);
    p.rd = Math.round(K * (S - E) * 10) / 10; s.r = Math.max(100, s.r + p.rd);
    if (!DB.xl) DB.xl = { b: {}, r: {} }; DB.xl.r[p.name] = Math.round(s.r);
  }
}
function xwOver(r, now, winner) {
  r.ph = 'over'; r.t0 = now; r.pl = 9500; r.dirty = true;
  const ps = xwPlayers(r).filter(p => !p.wait || p.kills || p.pts);
  let winSet = new Set(), rows;
  if (r.k === 'du' && r.mode.teams) { if (winner >= 0) for (const p of ps) if (p.team === winner) winSet.add(p); }
  else if (r.k === 'du') { const w = r.ps[winner]; if (w) winSet.add(w); }
  else if (r.k === 'sv') { for (const p of ps) if (p.alive) winSet.add(p); }
  else xwTgWinners(r, ps, winSet);
  if (r.k === 'sv') { const alive = ps.filter(p => p.alive).length; for (const p of ps) { if (p.alive) p.place = 1; if (!p.alive && !p.place) p.place = ps.length; } rows = ps.slice().sort((a, b) => a.place - b.place || b.out - a.out); rows.forEach((p, i) => { p.rank = i + 1; }); r.alive = alive; }
  else { rows = ps.slice().sort((a, b) => (winSet.has(b) ? 1 : 0) - (winSet.has(a) ? 1 : 0) || b.pts - a.pts || b.kills - a.kills || a.deaths - b.deaths); rows.forEach((p, i) => { p.rank = i + 1; }); }
  if (r.k === 'du' && r.mode.rounds) xwRate(r, winner);
  const table = rows.map(p => ({ i: p.i, n: p.name, tm: p.team, k: p.kills, d: p.deaths, p: p.pts, w: winSet.has(p) ? 1 : 0, rk: p.rank, bot: p.bot ? 1 : 0 }));
  r.res = { table, win: winner };
  for (const p of ps) {
    if (!p.c || !p.c.user) continue;
    const u = p.c.user, s = xwUser(u), won = winSet.has(p);
    let pay = 0;
    if (r.k === 'du') pay = r.mode.rounds ? (won ? 100 : 25) : 15 + p.kills * (r.mode.teams ? 3 : 4) + (won ? 60 : 0);
    else if (r.k === 'sv') pay = 15 + 8 * Math.max(0, ps.length - (p.place || ps.length)) + (won ? 60 : 0);
    else pay = 20 + Math.min(60, p.pts | 0) + (won ? 50 : 0);
    const paid = xwPay(u, pay);
    if (won) { s.w++; s.wn[r.w] = (s.wn[r.w] | 0) + 1; xwBoard(r.w, u.name, s.wn[r.w], false); }
    s.k += p.kills; saveSoon();
    p.c.send({ t: 'xwres', k: 'match', w: r.w, win: won ? 1 : 0, pay: paid, capped: paid < pay ? 1 : 0, rank: p.rank, table, rate: r.k === 'du' && r.mode.rounds ? Math.round(s.r) : 0, rd: p.rd || 0, tl: r.pl / 1000 });
    p.rd = 0; sendMe(p.c);
  }
  xwEv(r, { k: 'over', win: winner, tl: r.pl / 1000 });
}
/* =====================================================================================================
   v16 — WORLDS (server part 3): the tag and team games (tag, infection, freeze tag, hide and seek, hot potato, king of the hill, capture the flag,
   coin grab, paint turf, sumo) and the BOTS that fill the empty seats in every arena.
   ===================================================================================================== */
const xwNear = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const xwLive = r => xwPlayers(r).filter(p => p.alive && !p.wait);
function xwTgSetup(r) {
  const k = r.tgm.kind.id, v = r.tgm.v, M = r.map;
  const G = r.tg = { k, v, lim: 110, hold: 0, it: -1, hill: null, hi: 0, hAt: 0, flags: null, coins: [], cn: 0, cAt: 0, tiles: null, tn: 0, tm: 0, fuse: 0, R: M.hw, td: false, seq: 0 };
  if (k === 'tag') G.lim = v ? 80 : 100;
  else if (k === 'infect') G.lim = v ? 80 : 100;
  else if (k === 'freeze') G.lim = 110;
  else if (k === 'hide') { G.lim = v ? 90 : 105; G.hold = v ? 9 : 15; }
  else if (k === 'potato') G.lim = 260;
  else if (k === 'koth') { G.lim = 150; const rr = xwRng(r.seed), n = 5; G.hills = []; for (let i = 0; i < n; i++) { const a = rr() * 6.28, d = rr() * (Math.min(M.hw, M.hd) - 7); G.hills.push([Math.cos(a) * d, Math.sin(a) * d]); } G.hills[0] = [0, 0]; G.hill = [G.hills[0][0], G.hills[0][1], 4.4]; }
  else if (k === 'ctf') { G.lim = 180; const c = L => [L.reduce((s, q) => s + q[0], 0) / L.length, L.reduce((s, q) => s + q[1], 0) / L.length]; const a = c(M.spA), b = c(M.spB); G.flags = [{ x: a[0], z: a[1], hx: a[0], hz: a[1], by: -1 }, { x: b[0], z: b[1], hx: b[0], hz: b[1], by: -1 }]; }
  else if (k === 'coins') G.lim = 90;
  else if (k === 'turf') { G.lim = 90; G.tn = Math.ceil(M.hw * 2 / 4); G.tm = Math.ceil(M.hd * 2 / 4); G.tiles = new Int8Array(G.tn * G.tm); }
  else if (k === 'sumo') G.lim = 120;
  return G;
}
function xwTgAfterSpawn(r, now) {   // pick the taggers, the infected, the seekers, the holder of the potato
  const G = r.tg, k = G.k, act = xwLive(r), n = act.length, pick = () => { const c = act.filter(p => !(p.fl & XF.IT)); return c[Math.floor(Math.random() * c.length)]; };
  const mark = c => { for (let i = 0; i < c && i < n; i++) { const p = pick(); if (p) p.fl |= XF.IT; } };
  for (const p of act) { p.held = 0; p.pts = 0; p.fl = 0; p.place = 0; }
  if (k === 'tag' || k === 'potato') { mark(1); G.it = (act.find(p => p.fl & XF.IT) || {}).i; if (k === 'potato') { G.fuse = 9 + Math.random() * 7; } }
  else if (k === 'infect') mark(n >= 8 ? 2 : 1);
  else if (k === 'freeze') mark(Math.max(1, Math.floor(n / 4)));
  else if (k === 'hide') mark(Math.max(1, Math.floor(n / 5)));
  if (k === 'hide') for (const p of act) if (p.fl & XF.IT) { p.x = 0; p.z = 0; p.y = 0; p.tpq++; if (p.c) p.c.send({ t: 'xwtp', x: 0, y: 0, z: 0, ry: 0, q: p.tpq }); }
}
function xwTgSnap(r) {
  const G = r.tg, t = r.ph === 'play' ? (Date.now() - r.tp) / 1000 : 0, m = { k: G.k, lim: Math.max(0, Math.round((G.lim - t) * 10) / 10), hold: Math.max(0, Math.round((G.hold - t) * 10) / 10), R: xwR2(G.R) };
  if (G.k === 'koth') m.hill = G.hill;
  else if (G.k === 'ctf') m.fl = G.flags.map(f => [xwR2(f.x), xwR2(f.z), f.by]);
  else if (G.k === 'coins') m.co = G.coins.map(c => [c.id, xwR2(c.x), xwR2(c.z), c.v]);
  else if (G.k === 'turf') { let s = ''; for (let i = 0; i < G.tiles.length; i++) s += G.tiles[i]; m.tiles = s; m.tn = G.tn; m.tmm = G.tm; const cnt = [0, 0]; for (let i = 0; i < G.tiles.length; i++) if (G.tiles[i]) cnt[G.tiles[i] - 1]++; m.cnt = cnt; }
  return m;
}
function xwTgWinners(r, ps, set) {
  const G = r.tg; if (!G) return;
  const act = ps, k = G.k;
  if (k === 'tag') { const hum = act.slice().sort((a, b) => a.held - b.held); if (hum[0]) set.add(hum[0]); for (const p of act) p.pts = Math.round(Math.max(0, G.lim - p.held) / 4); }
  else if (k === 'infect') { const live = act.filter(p => !(p.fl & XF.IT) && p.alive); if (live.length) live.forEach(p => set.add(p)); else act.filter(p => p.fl & XF.IT).forEach(p => set.add(p)); }
  else if (k === 'freeze') { const runners = act.filter(p => !(p.fl & XF.IT)), allFrozen = runners.length && runners.every(p => p.fl & XF.FZ); (allFrozen ? act.filter(p => p.fl & XF.IT) : runners).forEach(p => set.add(p)); }
  else if (k === 'hide') { const hid = act.filter(p => !(p.fl & XF.IT)); (hid.length ? hid : act).forEach(p => set.add(p)); }
  else if (k === 'potato') { const live = act.filter(p => p.alive); if (live.length) live.forEach(p => set.add(p)); }
  else if (k === 'ctf' || k === 'turf') { const sc = k === 'ctf' ? r.sc : (() => { const c = [0, 0]; for (let i = 0; i < G.tiles.length; i++) if (G.tiles[i]) c[G.tiles[i] - 1]++; r.sc = c; return c; })(); if (sc[0] !== sc[1]) act.filter(p => p.team === (sc[0] > sc[1] ? 0 : 1)).forEach(p => set.add(p)); }
  else if (k === 'sumo') { const live = act.filter(p => p.alive); live.forEach(p => set.add(p)); }
  else { const top = act.reduce((m, p) => Math.max(m, p.pts), 0); if (top > 0) act.filter(p => p.pts === top).forEach(p => set.add(p)); }
}
const xwTgEnd = (r, now) => xwOver(r, now, -2);
function xwPlayTg(r, now, dt) {
  const G = r.tg, t = (now - r.tp) / 1000, M = r.map, live = xwLive(r), k = G.k;
  if (t >= G.lim) return xwTgEnd(r, now);
  if (k === 'tag') {
    const it = live.find(p => p.fl & XF.IT); if (!it) { const q = live[0]; if (q) q.fl |= XF.IT; return; }
    it.held += dt;
    for (const q of live) if (q !== it && !(q.fl & XF.IM) && xwNear(it, q) < 1.35 && (!it.imm || now > it.imm)) { it.fl &= ~XF.IT; q.fl |= XF.IT; q.imm = now + 900; it.imm = now + 900; xwEv(r, { k: 'tag', from: it.i, to: q.i }); break; }
    for (const q of live) { if (q.imm && now > q.imm) q.imm = 0; q.fl = (q.fl & ~XF.IM) | (q.imm ? XF.IM : 0); }
  } else if (k === 'infect') {
    const inf = live.filter(p => p.fl & XF.IT), run = live.filter(p => !(p.fl & XF.IT));
    for (const q of run) { q.pts += dt; for (const a of inf) if (xwNear(a, q) < 1.3) { q.fl |= XF.IT; xwEv(r, { k: 'tag', from: a.i, to: q.i }); break; } }
    if (!run.length) return xwTgEnd(r, now);
  } else if (k === 'freeze') {
    const tg = live.filter(p => p.fl & XF.IT), run = live.filter(p => !(p.fl & XF.IT));
    for (const q of run) if (!(q.fl & XF.FZ)) for (const a of tg) if (xwNear(a, q) < 1.3) { q.fl |= XF.FZ; a.pts += 3; xwEv(r, { k: 'freeze', from: a.i, to: q.i }); break; }
    for (const q of run) if (q.fl & XF.FZ) for (const a of run) if (a !== q && !(a.fl & XF.FZ) && xwNear(a, q) < 1.4) { q.fl &= ~XF.FZ; a.pts += 5; xwEv(r, { k: 'melt', from: a.i, to: q.i }); break; }
    for (const q of run) if (!(q.fl & XF.FZ)) q.pts += dt * .3;
    if (run.length && run.every(p => p.fl & XF.FZ)) return xwTgEnd(r, now);
  } else if (k === 'hide') {
    if (t < G.hold) return;
    const sk = live.filter(p => p.fl & XF.IT), hid = live.filter(p => !(p.fl & XF.IT));
    for (const q of hid) { q.pts += dt; for (const a of sk) if (xwNear(a, q) < 1.6) { q.fl |= XF.IT; a.pts += 12; xwEv(r, { k: 'found', from: a.i, to: q.i }); break; } }
    if (!hid.length) return xwTgEnd(r, now);
  } else if (k === 'potato') {
    const h = live.find(p => p.fl & XF.IT);
    if (!h) { const q = live[0]; if (q) q.fl |= XF.IT; return; }
    G.fuse -= dt;
    for (const q of live) if (q !== h && !(q.imm > now) && xwNear(h, q) < 1.4 && !(h.imm > now)) { h.fl &= ~XF.IT; q.fl |= XF.IT; q.imm = now + 900; h.imm = now + 900; xwEv(r, { k: 'tag', from: h.i, to: q.i }); break; }
    for (const q of live) q.fl = (q.fl & ~XF.IM) | (q.imm > now ? XF.IM : 0);
    if (G.fuse <= 0) {
      h.alive = false; h.out = now; h.fl &= ~XF.IT; let still = 0; for (const q of live) if (q !== h) still++;
      h.place = still + 1; xwEv(r, { k: 'boom', i: h.i, x: xwR2(h.x), z: xwR2(h.z), pl: h.place });
      for (const q of live) if (q !== h) q.pts += 5;
      const rest = live.filter(q => q !== h);
      if (rest.length <= 1) return xwTgEnd(r, now);
      const nx = rest[Math.floor(Math.random() * rest.length)]; nx.fl |= XF.IT; nx.imm = now + 1200; G.fuse = Math.max(6, 8 + Math.random() * 5 - (6 - rest.length) * .5);
    }
  } else if (k === 'koth') {
    const hi = Math.floor(t / 20) % G.hills.length;
    if (hi !== G.hi) { G.hi = hi; G.hill = [G.hills[hi][0], G.hills[hi][1], 4.4]; xwEv(r, { k: 'hill', h: G.hill }); }
    const inside = live.filter(p => Math.hypot(p.x - G.hill[0], p.z - G.hill[1]) < G.hill[2]);
    for (const q of inside) q.pts += dt / inside.length;
  } else if (k === 'ctf') {
    for (const p of live) {
      const my = p.team, en = 1 - my, ef = G.flags[en], mf = G.flags[my];
      if (!(p.fl & XF.CR)) { if (ef.by < 0 && Math.hypot(p.x - ef.x, p.z - ef.z) < 1.8) { p.fl |= XF.CR; ef.by = p.i; xwEv(r, { k: 'flag', i: p.i, st: 'take', t: en }); } }
      else {
        ef.x = p.x; ef.z = p.z;
        if (mf.by < 0 && Math.hypot(p.x - mf.hx, p.z - mf.hz) < 2.4) { p.fl &= ~XF.CR; ef.by = -1; ef.x = ef.hx; ef.z = ef.hz; r.sc[my]++; p.pts += 6; xwEv(r, { k: 'flag', i: p.i, st: 'cap', t: en, sc: r.sc }); if (r.sc[my] >= 3) return xwTgEnd(r, now); }
      }
    }
    for (const q of live) if (q.fl & XF.CR) for (const a of live) if (a.team !== q.team && xwNear(a, q) < 1.35) { const f = G.flags[1 - q.team]; f.by = -1; f.x = f.hx; f.z = f.hz; q.fl &= ~XF.CR; a.pts += 3; xwEv(r, { k: 'flag', i: q.i, st: 'back', t: 1 - q.team }); xwSpawn(r, q, now, true); break; }
  } else if (k === 'coins') {
    if (G.coins.length < 12 && now >= G.cAt) {
      G.cAt = now + 900;
      for (let tries = 0; tries < 12; tries++) { const x = (Math.random() * 2 - 1) * (M.hw - 2), z = (Math.random() * 2 - 1) * (M.hd - 2); if (xwPush(M, x, z, 0, .6).some((v, i) => Math.abs(v - (i ? z : x)) > .01)) continue; G.coins.push({ id: ++G.seq, x, z, v: Math.random() < .12 ? 3 : 1 }); break; }
    }
    for (const q of live) for (let i = G.coins.length - 1; i >= 0; i--) { const c = G.coins[i]; if (Math.hypot(q.x - c.x, q.z - c.z) < 1.5) { q.pts += c.v; G.coins.splice(i, 1); xwEv(r, { k: 'coin', i: q.i, id: c.id, v: c.v }); } }
  } else if (k === 'turf') {
    for (const q of live) { const i = Math.floor((q.x + M.hw) / 4), j = Math.floor((q.z + M.hd) / 4); if (i < 0 || j < 0 || i >= G.tn || j >= G.tm) continue; const ix = j * G.tn + i, own = q.team + 1; if (G.tiles[ix] !== own) { G.tiles[ix] = own; q.pts += 1; } }
  } else if (k === 'sumo') {
    G.R = Math.max(8.5, M.hw - (G.v ? .15 : .1) * t);
    for (const q of live) { const d = Math.hypot(q.x, q.z); if (d > G.R + .4) q.zt = (q.zt || 0) + dt; else q.zt = 0; if (q.y < -3.5 || q.zt > .6) { q.alive = false; q.out = now; let still = 0; for (const o of live) if (o !== q && o.alive) still++; q.place = still + 1; xwEv(r, { k: 'out', i: q.i, why: 'ring', pl: q.place }); } }
    const left = live.filter(p => p.alive);
    if (live.length >= 2 && left.length <= 1) return xwTgEnd(r, now);
    for (const q of left) q.pts += dt * .5;
  }
}
H.xwact = c => {   // sumo: dash and shove
  const a = c.xw; if (!a || a.r.k !== 'tg') return; const r = a.r, p = r.ps[a.i]; if (!p || !p.alive || r.ph !== 'play' || r.tg.k !== 'sumo') return;
  const now = Date.now(); if (now - p.dashAt < 1700) return; p.dashAt = now; xwSumoDash(r, p, now);
};
function xwSumoDash(r, p, now) {
  const fx = Math.sin(p.ry), fz = Math.cos(p.ry); xwEv(r, { k: 'dash', i: p.i });
  for (const q of xwLive(r)) {
    if (q === p) continue; const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz); if (d > 3.4 || d < .01) continue;
    if ((dx * fx + dz * fz) / d < .15) continue;
    const vx = dx / d * 15, vz = dz / d * 15;
    if (q.c) { try { q.c.send({ t: 'xwev', k: 'kb', to: q.i, vx, vz }); } catch (_) { /* gone */ } } else { q.kx = (q.kx || 0) + vx; q.kz = (q.kz || 0) + vz; }
    xwEv(r, { k: 'shove', from: p.i, to: q.i });
  }
}
/* ---------- the bots ---------- */
function xwBotsThink(r, now, dt) {
  const t = (now - r.tp) / 1000;
  for (const p of r.ps) {
    if (!p || !p.bot || !p.alive || p.wait) continue;
    if (p.fl & XF.FZ) continue;
    if (r.k === 'du') xwBotDuel(r, p, now, dt);
    else if (r.k === 'sv') xwBotSurvive(r, p, now, dt, t);
    else xwBotTag(r, p, now, dt, t);
    p.hist.push([now, p.x, p.y, p.z]); if (p.hist.length > 24) p.hist.shift();
  }
}
function xwBotWalk(r, p, vx, vz, spd, dt) {   // one step in a direction (any length); returns false when something is in the way
  const L = Math.hypot(vx, vz); if (L < 1e-6) return true;
  const nx = p.x + vx / L * spd * dt, nz = p.z + vz / L * spd * dt, q = xwPush(r.map, nx, nz, p.y, .42);
  const moved = Math.hypot(q[0] - p.x, q[1] - p.z); p.x = q[0]; p.z = q[1]; p.y = xwGround(r.map, p.x, p.z, p.y + .1, 0);
  return moved > spd * dt * .45;
}
function xwBotUnstick(r, p, now, moved, wanted) {
  if (moved || !wanted) { p.stkT = 0; return; }
  p.stkT = (p.stkT || 0) + .05;
  if (p.stkT > .55) { p.stkT = 0; const M = r.map; p.wp = [(Math.random() * 2 - 1) * (M.hw - 3), (Math.random() * 2 - 1) * (M.hd - 3)]; p.wpT = now + 1500; }
}
function xwTurn(p, want, rate, dt) { let da = want - p.ry; while (da > Math.PI) da -= 6.2832; while (da < -Math.PI) da += 6.2832; p.ry += Math.max(-rate * dt, Math.min(rate * dt, da)); }
const xwGauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / .75;
function xwBotDuel(r, p, now, dt) {
  const M = r.map; let tg = null, bd = 1e9;
  for (const q of r.ps) { if (!q || q === p || !q.alive || q.wait || (xwTeamed(r) && q.team === p.team)) continue; const d = xwNear(p, q); if (d < bd) { bd = d; tg = q; } }
  if (!tg) { if (r.ph === 'play') return; return; }
  const los = xwLos(M, p.x, p.y + 1.55, p.z, tg.x, tg.y + 1.1, tg.z), want = Math.atan2(tg.x - p.x, tg.z - p.z);
  xwTurn(p, want, 9, dt);
  const prim = p.am[0] > 0 ? 0 : p.am[1] > 0 ? 1 : 2, wantSlot = bd < 3.4 ? 2 : (p.cur === 2 ? prim : (p.am[p.cur] > 0 ? p.cur : prim));
  if (wantSlot !== p.cur && now >= p.nf - 60) { p.cur = wantSlot; p.nf = Math.max(p.nf, now + 260); p.rl = 0; p.rlS = -1; }
  const gw = XW_GUNS[p.ws[p.cur]] || XW_GUNS.blaster, pref = gw.melee ? 1.2 : gw.rng > 100 ? 26 : gw.rng < 30 ? 8 : 15;
  if (now > (p.strT || 0)) { p.str = (p.str || 1) * -1; p.strT = now + 600 + Math.random() * 900; }
  let mx = 0, mz = 0; const fx = Math.sin(want), fz = Math.cos(want);
  if (!los || bd > pref + 3) { mx += fx; mz += fz; } else if (bd < pref - 3) { mx -= fx; mz -= fz; }
  if (los && !gw.melee) { mx += -fz * (p.str || 1) * .9; mz += fx * (p.str || 1) * .9; }
  if (p.wpT > now && p.wp) { mx = p.wp[0] - p.x; mz = p.wp[1] - p.z; }
  const moved = xwBotWalk(r, p, mx, mz, 5 + 1.2 * p.sk, dt);
  xwBotUnstick(r, p, now, moved, Math.abs(mx) + Math.abs(mz) > .1);
  if (los && !p.seeing) p.reactAt = now + 260 + Math.random() * 380; p.seeing = los;
  if (!gw.melee && p.am[p.cur] < XW_GUNS[p.ws[p.cur]].mag * .4 && !los && p.rl < now) xwReload(p, now);
  if (!los || now < p.reactAt || bd > gw.rng * .85 || now < p.nf || now < p.rl) return;
  if (gw.auto) { if ((p.bl | 0) <= 0) { if (now < (p.restT || 0)) return; p.bl = 5 + Math.floor(Math.random() * 8); } p.bl--; if (p.bl <= 0) p.restT = now + 350 + Math.random() * 450; }
  else { if (now < p.nf + (p.pauseT || 0)) return; p.pauseT = 60 + Math.random() * 200; }
  const dx = tg.x - p.x, dy = (tg.y + 1.15) - (p.y + 1.55), dz = tg.z - p.z, hd = Math.hypot(dx, dz), err = p.aim * (1 + bd / 40);
  xwShoot(r, p, now, Math.atan2(dx, dz) + xwGauss() * err, Math.atan2(dy, hd) + xwGauss() * err * .6, 0);
}
function xwBotSurvive(r, p, now, dt, t) {   // lasers and cannonballs are low: the bots jump over them like a person does (they see them coming a quarter of a second ahead)
  const sv = r.sv, K = sv.kind;
  if (K.id !== 'laser' && K.id !== 'cannon') return xwBotSurvive0(r, p, now, dt, t);
  if (!(p.jT > 0) && t > 2.3 && !(K.id === 'laser' && Math.hypot(p.x, p.z) < 9)) {
    const hit = tt => xsHurt(K, sv.v, r.seed, tt, p.x, 0, p.z) && !xsHurt(K, sv.v, r.seed, tt, p.x, 1.1, p.z);
    if ((hit(t + .2) || hit(t + .3)) && Math.random() < .55 + p.sk * .45) p.jT = .73;
  }
  xwBotSurvive0(r, p, now, dt, t);
  if (p.jT > 0) { p.jT -= dt; const tau = .73 - p.jT; p.y = p.jT > 0 ? Math.max(0, 10.2 * tau - 14 * tau * tau) : 0; if (p.jT <= 0) p.jT = 0; }
}
function xwBotSurvive0(r, p, now, dt, t) {
  const sv = r.sv, K = sv.kind, M = r.map;
  if (K.id === 'lava') {
    if (p.cR !== r.round) { p.cR = r.round; p.climb = 22 + Math.random() * 80 * (.5 + p.sk * .6); }
    const L = xsLava(K, sv.v, t), k = Math.max(0, Math.min(25, Math.floor((L + .4 - 1) / .66))), a = k * .43 + .2, b = M.boxes[1 + k];
    if (b && t > 6) { p.x += (b[0] - p.x) * Math.min(1, dt * 1.6); p.z += (b[1] - p.z) * Math.min(1, dt * 1.6); p.y = (b[5] || 0) + b[4]; }
    return;
  }
  const low = K.id === 'laser' || K.id === 'cannon';
  if (now < (p.freezeT || 0)) return;
  if (Math.random() < (1 - p.sk) * .008) { p.freezeT = now + 500 + Math.random() * 700; return; }
  const spd = 5.2 + p.sk * 1.2, zone = xsZone(K, sv.v, t);
  // what is going to hurt, now and in the next few seconds: worked out once per tick for the whole room, shared by all the bots
  if (sv.hzN !== now) { sv.hzN = now; sv.hz = []; }
  const at = k => sv.hz[k] || (sv.hz[k] = xsList(K, sv.v, r.seed, t + k * .15)), win = K.id === 'wave' ? 2.5 : 1.35;
  const danger = (x, z, tt) => { const y0 = low && !(K.id === 'laser' && x * x + z * z < 81) ? 1.1 : 0, k0 = Math.max(0, Math.round((tt - t - .1) / .15)), k1 = Math.min(24, Math.round((tt - t + win) / .15)); for (let k = k0; k <= k1; k++) if (xsHurtIn(at(k), x, y0, z)) return true; return false; };
  let gz = null;   // wall waves: where the gap in the next wall that will cross me is
  if (K.id === 'wave') {
    const gapT = sv.v ? 4.2 : 5.6, spW = sv.v ? 9 : 7;
    for (let k = Math.max(0, Math.floor((t - 6.5 - (2 * M.hw + 6) / spW) / gapT)); k < 40; k++) {
      const dir = k % 2 ? -1 : 1, tp = 5 + k * gapT + (p.x * dir + M.hw + 3) / spW;
      if (tp > t - .5) { if (tp - t < 7) gz = xsGap(M, r.seed, k); break; }
    }
  }
  const cost = (x, z, tt) => {
    let c = 0;
    if (xsFloor(K, sv.v, r.seed, tt, x, z) < 0) c += 120;
    if (t > 1 && danger(x, z, tt)) c += 140;
    if (gz != null) c += Math.abs(z - gz) * .9;
    if (zone > 0) { const d = Math.hypot(x, z); if (d > zone - 1.2) c += 40 + (d - zone) * 14; }
    return c;
  };
  if (!p.bv || (p.pn = (p.pn | 0) + 1) % 2 === 0) {   // think every other tick
    let best = [0, 0], bc = cost(p.x, p.z, t + .3) + cost(p.x, p.z, t + .9) * .7 + 2;
    for (const dist of K.id === 'wave' ? [3.4, 7.5, 12.5] : [3.4, 7.5]) for (let j = 0; j < 12; j++) {
      const a = j / 12 * 6.2832 + (p.i * .3), vx = Math.cos(a), vz = Math.sin(a), q = xwPush(M, p.x + vx * dist, p.z + vz * dist, 0, .4);
      if (Math.hypot(q[0] - (p.x + vx * dist), q[1] - (p.z + vz * dist)) > .5) continue;
      const tt = t + dist / spd;
      const c = cost(q[0], q[1], tt - .1) + cost(q[0], q[1], tt + .5) * .7 + Math.random() * (7 - p.sk * 5) + dist * .12 + Math.hypot(q[0], q[1]) * .02;
      if (c < bc) { bc = c; best = [vx, vz]; }
    }
    p.bv = best;
  }
  if (p.bv[0] || p.bv[1]) xwBotWalk(r, p, p.bv[0], p.bv[1], spd, dt);
}
function xwBotGoal(r, p, now, t) {
  const G = r.tg, k = G.k, M = r.map, live = xwLive(r), me = p;
  const nearest = (list, f) => { let b = null, bd = 1e9; for (const q of list) { if (q === me || (f && !f(q))) continue; const d = xwNear(me, q); if (d < bd) { bd = d; b = q; } } return b ? { q: b, d: bd } : null; };
  const wander = () => { if (!p.wp || now > (p.wpT || 0) || Math.hypot(p.wp[0] - p.x, p.wp[1] - p.z) < 1.6) { p.wp = [(Math.random() * 2 - 1) * (M.hw - 3), (Math.random() * 2 - 1) * (M.hd - 3)]; p.wpT = now + 4000 + Math.random() * 3000; } return { x: p.wp[0], z: p.wp[1] }; };
  const to = q => ({ x: q.x, z: q.z }), away = q => ({ x: p.x + (p.x - q.x), z: p.z + (p.z - q.z), flee: true });
  const chaser = Boolean(p.fl & XF.IT);
  if (k === 'tag' || k === 'infect' || k === 'potato') {
    if (chaser) { const n = nearest(live, q => !(q.fl & XF.IT) && !(q.imm > now)); return n ? to(n.q) : wander(); }
    const n = nearest(live, q => q.fl & XF.IT); return n && n.d < 13 ? away(n.q) : wander();
  }
  if (k === 'freeze') {
    if (chaser) { const n = nearest(live, q => !(q.fl & XF.IT) && !(q.fl & XF.FZ)); return n ? to(n.q) : wander(); }
    if (p.fl & XF.FZ) return null;
    const ch = nearest(live, q => q.fl & XF.IT); if (ch && ch.d < 9) return away(ch.q);
    const fr = nearest(live, q => !(q.fl & XF.IT) && (q.fl & XF.FZ)); return fr ? to(fr.q) : wander();
  }
  if (k === 'hide') {
    if (chaser) { if (t < G.hold) return null; const n = nearest(live, q => !(q.fl & XF.IT) && xwLos(M, p.x, 1.5, p.z, q.x, 1.2, q.z) && xwNear(p, q) < 14); return n ? to(n.q) : wander(); }
    if (!p.spot || p.spotR !== r.round) { p.spotR = r.round; let b = null, bd = -1; for (const bx of M.boxes) { const d = Math.hypot(bx[0], bx[1]) + Math.random() * 6; if (d > bd) { bd = d; b = bx; } } p.spot = b ? [b[0] + (b[0] > 0 ? 1 : -1) * (b[2] / 2 + .9), b[1] + (b[1] > 0 ? 1 : -1) * (b[3] / 2 + .3)] : [0, 0]; }
    const sk = nearest(live, q => q.fl & XF.IT); if (sk && sk.d < 5 && t >= G.hold) return away(sk.q);
    return Math.hypot(p.spot[0] - p.x, p.spot[1] - p.z) > 1.2 ? { x: p.spot[0], z: p.spot[1] } : null;
  }
  if (k === 'koth') return { x: G.hill[0] + Math.cos(p.i * 1.9) * 2, z: G.hill[1] + Math.sin(p.i * 1.9) * 2 };
  if (k === 'ctf') {
    const my = p.team, ef = G.flags[1 - my], mf = G.flags[my];
    if (p.fl & XF.CR) return { x: mf.hx, z: mf.hz };
    if (p.i % 2 === 0) return ef.by >= 0 && r.ps[ef.by] && r.ps[ef.by].team === my ? { x: mf.hx + 3, z: mf.hz } : { x: ef.x, z: ef.z };
    if (mf.by >= 0 && r.ps[mf.by]) return to(r.ps[mf.by]);
    const n = nearest(live, q => q.team !== my && Math.hypot(q.x - mf.hx, q.z - mf.hz) < 16); return n ? to(n.q) : { x: mf.hx + Math.cos(p.i) * 4, z: mf.hz + Math.sin(p.i) * 4 };
  }
  if (k === 'coins') { let b = null, bd = 1e9; for (const c of G.coins) { const d = Math.hypot(c.x - p.x, c.z - p.z) - c.v * 2; if (d < bd) { bd = d; b = c; } } return b ? { x: b.x, z: b.z } : wander(); }
  if (k === 'turf') { if (!p.wp || now > (p.wpT || 0) || Math.hypot(p.wp[0] - p.x, p.wp[1] - p.z) < 1.8) { let bx = null, tries = 0; while (tries++ < 6) { const x = (Math.random() * 2 - 1) * (M.hw - 2), z = (Math.random() * 2 - 1) * (M.hd - 2), i = Math.floor((x + M.hw) / 4), j = Math.floor((z + M.hd) / 4); if (G.tiles[j * G.tn + i] !== p.team + 1) { bx = [x, z]; break; } } p.wp = bx || [(Math.random() * 2 - 1) * (M.hw - 2), (Math.random() * 2 - 1) * (M.hd - 2)]; p.wpT = now + 4000; } return { x: p.wp[0], z: p.wp[1] }; }
  if (k === 'sumo') {
    const d = Math.hypot(p.x, p.z); if (d > G.R - 3.5) return { x: 0, z: 0 };
    const n = nearest(live); return n ? to(n.q) : null;
  }
  return wander();
}
function xwBotTag(r, p, now, dt, t) {
  const G = r.tg; if (!G) return;
  if (p.kx || p.kz) { const q = xwPush(r.map, p.x + p.kx * dt, p.z + p.kz * dt, 0, .4); if (r.tg.k !== 'sumo' || Math.hypot(q[0], q[1]) < 99) { p.x = q[0]; p.z = q[1]; } p.kx *= .88; p.kz *= .88; if (Math.abs(p.kx) < .3) p.kx = 0; if (Math.abs(p.kz) < .3) p.kz = 0; if (G.k === 'sumo') { p.x += 0; } }
  if (G.k === 'hide' && t < G.hold && (p.fl & XF.IT)) return;
  const goal = xwBotGoal(r, p, now, t); if (!goal) return;
  let mx = goal.x - p.x, mz = goal.z - p.z; if (p.wpT > now && p.wp && p.stkT === 0 && false) { mx = p.wp[0] - p.x; mz = p.wp[1] - p.z; }
  const L = Math.hypot(mx, mz); if (L < .6 && !goal.flee) return;
  xwTurn(p, Math.atan2(mx, mz), 10, dt);
  const chase = Boolean(p.fl & XF.IT) && G.k !== 'hide' ? 1 : 0, spd = 5 + p.sk * 1.5 + (chase ? .5 : 0) - (G.k === 'koth' || G.k === 'coins' ? 0 : 0);
  let moved;
  if (G.k === 'sumo') {
    if (Math.hypot(p.x, p.z) > G.R + .4) { p.x += (p.x > 0 ? 1 : -1) * 0; }
    const q0 = [p.x, p.z]; const L2 = Math.hypot(mx, mz) || 1; p.x += mx / L2 * spd * dt; p.z += mz / L2 * spd * dt; moved = true;
    if (xwNear(p, { x: goal.x, z: goal.z }) < 2.8 && now - p.dashAt > 1800 && Math.random() < .08) { p.dashAt = now; xwSumoDash(r, p, now); }
  } else moved = xwBotWalk(r, p, mx, mz, spd, dt);
  xwBotUnstick(r, p, now, moved, true);
}
/*XW:END*/

function reqIp(req) { return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?').split(',')[0].trim(); }
function sameOrigin(req) { const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === req.headers.host; } catch (_) { return false; } }
function sendJson(res, code, o, extra) { res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, extra || {})); res.end(JSON.stringify(o)); }
function readJson(req, res, limit, done) {
  const chunks = []; let n = 0, dead = false;
  req.on('data', d => { if (dead) return; n += d.length; if (n > limit) { dead = true; sendJson(res, 413, { ok: false, text: 'That file is too big.' }); req.destroy(); return; } chunks.push(d); });
  req.on('end', () => { if (dead) return; let o = null; try { o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (_) { return sendJson(res, 400, { ok: false, text: 'That did not arrive as a proper request.' }); } if (!o || typeof o !== 'object') o = {}; try { done(o); } catch (err) { console.error('api error:', err && err.stack || err); sendJson(res, 500, { ok: false, text: 'Something went wrong on the server.' }); } });
  req.on('error', () => { dead = true; });
}
function apiRoute(req, res, urlPath) { // true when the request was answered here
  if (!urlPath.startsWith('/api/')) return false;
  if (req.method !== 'POST') { sendJson(res, 405, { ok: false, text: 'POST only.' }); return true; }
  if (!sameOrigin(req)) { sendJson(res, 403, { ok: false, text: 'Not allowed from another website.' }); return true; }
  const ip = reqIp(req);
  if (urlPath === '/api/restore-account') { readJson(req, res, 4e6, o => sendJson(res, 200, restoreAccount(o.name, o.pass, o.pp, ip))); return true; }
  if (urlPath === '/api/restore-db') { readJson(req, res, 80e6, o => sendJson(res, 200, restoreDb(o, ip))); return true; }
  if (urlPath === '/api/backup') {
    readJson(req, res, 4e3, o => {
      const au = adminAuth(o, ip); if (au.bad) return sendJson(res, 403, { ok: false, text: au.bad });
      saveNow();
      const nm = 'exploded-universe-backup-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json';
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="${nm}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(au.owner ? DB : dbForAdmin()));
    });
    return true;
  }
  sendJson(res, 404, { ok: false, text: 'No such request.' }); return true;
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (apiRoute(req, res, urlPath)) return;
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
  const r = saveReport();
  console.log(`EXPLODED UNIVERSE v16 listening on port ${PORT}`);
  console.log(`Accounts: ${r.accounts} · saved in ${DATA_FILE}${saveOK ? '' : '   (⚠️ CANNOT WRITE THERE — see the warning above)'}`);
  console.log(`Copies: .bak next to the file · a dated copy a day in ${BK_DIR}${MIRROR_FILE ? ' · a mirror in ' + MIRROR_FILE : ''}`);
  if (recoveredFrom) console.log(`🛟 This run started from a copy (${recoveredFrom}), because ${DATA_FILE} was missing or unreadable.`);
  else if (bootFresh) {
    console.warn(`ℹ️  No save file was found, so this server started EMPTY (a new ${path.basename(DATA_FILE)} was made).`);
    console.warn('   If you had accounts before, they can come back: put your old data.json at the path above and restart,');
    console.warn('   or open the game and tap "Lost your account?" on the login screen (it asks for your admin code).');
    console.warn('   Players who signed in on v10 can also restore themselves: their browser keeps a signed copy of their account.');
    if (r.host) console.warn('   ' + r.host);
  }
  if (ADMIN_CODE === DEFAULT_CODE) console.warn('⚠️  ADMIN_CODE is the default from the source file. Set the ADMIN_CODE env var before going public!');
});
