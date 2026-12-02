'use strict';
/*
  EXPLODED UNIVERSE by Chris and Adam
  Zero-dependency Node HTTP + WebSocket server
*/
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_CODE = String(process.env.ADMIN_CODE || '201645');
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const HTML_FILE = fs.existsSync(path.join(__dirname, 'index.html'))
  ? path.join(__dirname, 'index.html')
  : path.join(process.cwd(), 'index.html');
const TICK = 100;
const startedAt = Date.now();
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

if (!fs.existsSync(HTML_FILE)) {
  console.warn('WARNING: index.html not found at', HTML_FILE);
}

/* ============================ GAME DATA ============================ */
const TIERS = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic', 'Divine', 'Secret'];
const PETS = [
  ['chick', 'Chick', '🐥', 'Common', 2, 50],
  ['cat', 'Cat', '🐱', 'Common', 4, 120],
  ['dog', 'Dog', '🐶', 'Common', 6, 200],
  ['bunny', 'Bunny', '🐰', 'Common', 8, 320],
  ['duck', 'Duck', '🦆', 'Common', 10, 450],
  ['fox', 'Fox', '🦊', 'Rare', 14, 700],
  ['wolf', 'Wolf', '🐺', 'Rare', 20, 1200],
  ['panda', 'Panda', '🐼', 'Rare', 26, 2000],
  ['cub', 'Lion Cub', '🦁', 'Rare', 32, 3000],
  ['frog', 'Pond Frog', '🐸', 'Rare', 38, 4200],
  ['unicorn', 'Unicorn', '🦄', 'Epic', 60, 8000],
  ['eagle', 'Thunder Eagle', '🦅', 'Epic', 85, 14000],
  ['shark', 'Land Shark', '🦈', 'Epic', 115, 24000],
  ['tiger', 'Tiger', '🐯', 'Epic', 150, 40000],
  ['dragon', 'Dragon', '🐲', 'Legendary', 260, 40, 'd'],
  ['kraken', 'Kraken', '🐙', 'Legendary', 380, 70, 'd'],
  ['phoenix', 'Phoenix', '🔥', 'Legendary', 520, 110, 'd'],
  ['mammoth', 'Mammoth', '🦣', 'Legendary', 700, 160, 'd'],
  ['alien', 'Alien', '👽', 'Mythic', 1100, 300, 'd'],
  ['mecha', 'Mecha Guardian', '🤖', 'Mythic', 1600, 450, 'd'],
  ['trex', 'T-Rex', '🦖', 'Mythic', 2300, 700, 'd'],
  ['angel', 'Archangel', '😇', 'Divine', 4000, 1500, 'd'],
  ['whale', 'Cosmic Whale', '🐋', 'Divine', 6500, 2500, 'd'],
  ['bean', 'Brainrot Bean', '🫘', 'Secret', 15000, 0, 'x'],
  ['cube', 'Glitch Cube', '🧊', 'Secret', 26000, 0, 'x'],
  ['goose', 'Golden Swan', '🦢', 'Secret', 40000, 0, 'x']
].map(a => ({ id: a[0], n: a[1], e: a[2], tier: a[3], p: a[4], price: a[5], cur: a[6] || 'c' }));

function petById(id) {
  return PETS.find(p => p.id === id) || null;
}

function dropTiers(i) {
  if (i < 3) return ['Common'];
  if (i < 6) return ['Common', 'Rare'];
  if (i < 10) return ['Rare', 'Epic'];
  if (i < 14) return ['Epic', 'Legendary'];
  if (i < 18) return ['Legendary', 'Mythic'];
  if (i < 26) return ['Mythic', 'Divine'];
  return ['Divine', 'Secret'];
}

const BCOL = ['#14451c', '#4a3a12', '#2b2b3a', '#124a6b', '#6b1a12', '#1a0f2e', '#0e2e3a', '#2a0a3a', '#3a1a2e', '#1a3a2a'];
const BD = [
  ['slime', 'Slime King', '🟢', 'hit,heal'],
  ['goblin', 'Goblin Chief', '👺', 'hit,slam'],
  ['skeleton', 'Skeleton Lord', '💀', 'hit,multi,summon'],
  ['pepe', 'Pepe the Pond Lord', '🐸', 'hit,poison,slam'],
  ['bob', 'Bob the Blob', '🫠', 'hit,drain,heal'],
  ['icequeen', 'Ice Queen', '🥶', 'hit,stun,aoe'],
  ['dashini', 'Dashini Trashini', '🦝', 'multi,stun,summon'],
  ['lionel', 'Lionel the Maned', '🦁', 'slam,multi,aoe'],
  ['chris', 'Chris the Unbothered', '🧔', 'hit,curse,slam,aoe'],
  ['max', 'Max Power', '🦍', 'slam,slam,multi'],
  ['firedragon', 'Fire Dragon', '🐉', 'burn,aoe,slam'],
  ['toilet', 'Toilet Titan', '🚽', 'drain,summon,aoe'],
  ['sloth', 'Sigma Sloth', '🦥', 'heal,slam,curse'],
  ['stick', 'Thump Thump Stick', '🪵', 'multi,stun,slam'],
  ['goat', 'Gigachad Goat', '🐐', 'slam,aoe,multi'],
  ['reaper', 'Shadow Reaper', '👻', 'drain,curse,aoe'],
  ['penguin', 'Brr Brr Penguin', '🐧', 'stun,aoe,poison'],
  ['fanum', 'Fanum the Taxer', '🍔', 'drain,multi,heal'],
  ['wizard', 'Rizz Wizard', '🧙', 'curse,aoe,burn'],
  ['bean', 'Sussy Bean', '🫘', 'summon,poison,multi'],
  ['cyber', 'Cyber Titan', '🦾', 'slam,aoe,multi'],
  ['ohio', 'Ohio Final Boss', '🌽', 'aoe,stun,slam,curse'],
  ['mummy', 'Mewing Mummy', '🧟', 'drain,poison,summon'],
  ['tigre', 'Tralala Tigre', '🐯', 'multi,multi,slam'],
  ['quack', 'Quack Overlord', '🦆', 'aoe,summon,stun'],
  ['disco', 'Disco Demon', '😈', 'burn,aoe,curse'],
  ['glitch', 'Glitch Kraken', '🐙', 'multi,aoe,drain,stun'],
  ['devourer', 'Cosmic Devourer', '👾', 'aoe,slam,drain,curse'],
  ['algo', 'The Algorithm', '🧠', 'multi,aoe,stun,drain,curse,summon'],
  ['king', 'BRAINROT KING', '👑', 'slam,aoe,multi,stun,drain,curse,burn,poison,summon,heal']
];

const BOSSES = BD.map((b, i) => ({
  id: b[0],
  n: b[1],
  e: b[2],
  atk: b[3].split(','),
  hp: Math.round(300 * Math.pow(1.42, i)),
  dmg: Math.round(5 * Math.pow(1.17, i)),
  rate: Math.max(1.2, 2.2 - i * 0.035),
  coin: Math.round(40 * Math.pow(1.45, i)),
  xp: Math.round(30 * Math.pow(1.4, i)),
  drop: dropTiers(i),
  col: BCOL[i % BCOL.length],
  chance: i >= 27 ? 0.6 : 0.35
}));

const SKILLS = [
  { id: 'power', n: 'Power Strike', e: '💥', lvl: 1, cd: 6, d: '5x damage to one enemy' },
  { id: 'heal', n: 'Heal', e: '💚', lvl: 1, cd: 14, d: 'Restore 40% HP' },
  { id: 'shield', n: 'Shield', e: '🛡️', lvl: 1, cd: 12, d: 'Block all damage for 3s' },
  { id: 'fireball', n: 'Fireball', e: '🔥', lvl: 3, cd: 8, d: 'Burns all enemies' },
  { id: 'lightning', n: 'Lightning', e: '⚡', lvl: 5, cd: 9, d: 'Zaps up to 3 enemies' },
  { id: 'freeze', n: 'Freeze', e: '🧊', lvl: 7, cd: 14, d: 'Stuns all enemies 2.5s' },
  { id: 'poison', n: 'Venom', e: '☠️', lvl: 9, cd: 10, d: 'Poisons one enemy 6s' },
  { id: 'lifesteal', n: 'Vampire Bite', e: '🧛', lvl: 11, cd: 12, d: '4x damage, heal half' },
  { id: 'rage', n: 'Rage', e: '😡', lvl: 13, cd: 20, d: 'Double damage for 8s' },
  { id: 'dodge', n: 'Dodge Roll', e: '💨', lvl: 15, cd: 10, d: 'Invulnerable for 1.5s' },
  { id: 'frenzy', n: 'Pet Frenzy', e: '🐾', lvl: 18, cd: 25, d: 'Pets deal 4x for 6s' },
  { id: 'meteor', n: 'Meteor', e: '☄️', lvl: 22, cd: 30, d: '12x damage to ALL enemies' }
];
const SK = Object.fromEntries(SKILLS.map(s => [s.id, s]));

const QUESTS = [
  { k: 'kills', n: 3, coins: 150, drap: 0, txt: 'Defeat 3 bosses' },
  { k: 'wins', n: 2, coins: 200, drap: 0, txt: 'Win 2 PvP matches' },
  { k: 'eggs', n: 2, coins: 100, drap: 2, txt: 'Open 2 mystery eggs' }
];

const EVENTS = {
  happyhour: { label: '🎉 Happy Hour (2x coins & XP)', m: { coins: 2, xp: 2 } },
  x2coins: { label: '🪙 2x Coins', m: { coins: 2 } },
  x3coins: { label: '🪙 3x Coins', m: { coins: 3 } },
  x5coins: { label: '🪙 5x Coins', m: { coins: 5 } },
  x10coins: { label: '🪙 10x Coins', m: { coins: 10 } },
  x2xp: { label: '⭐ 2x XP', m: { xp: 2 } },
  x3xp: { label: '⭐ 3x XP', m: { xp: 3 } },
  x5xp: { label: '⭐ 5x XP', m: { xp: 5 } },
  x2drops: { label: '🎁 2x Pet Drops', m: { drops: 2 } },
  x5drops: { label: '🎁 5x Pet Drops', m: { drops: 5 } },
  x10drops: { label: '🎁 10x Pet Drops', m: { drops: 10 } },
  halfprice: { label: '🏷️ Half-price shop', m: { shop: 0.5 } },
  quarterprice: { label: '🏷️ 75% off shop', m: { shop: 0.25 } },
  firesale: { label: '🔥 FIRE SALE 90% off', m: { shop: 0.1 } },
  bigdmg: { label: '💪 2x Player Damage', m: { dmg: 2 } },
  hugedmg: { label: '💪 5x Player Damage', m: { dmg: 5 } },
  megadmg: { label: '💪 20x Player Damage', m: { dmg: 20 } },
  bossweak: { label: '🥀 Weak Bosses (half HP)', m: { bhp: 0.5 } },
  bosstiny: { label: '🥀 Tiny Bosses (10% HP)', m: { bhp: 0.1 } },
  bossgiant: { label: '🏔️ Giant Bosses (3x HP)', m: { bhp: 3 } },
  bossrage: { label: '😤 Angry Bosses (+50% dmg)', m: { bdmg: 1.5 } },
  sleepyboss: { label: '😴 Sleepy Bosses (-75% dmg)', m: { bdmg: 0.25 } },
  fastcd: { label: '⏱️ Fast Cooldowns', m: { cd: 0.5 } },
  turbocd: { label: '⏱️ Turbo Cooldowns', m: { cd: 0.1 } },
  slowcd: { label: '🐌 Slow Cooldowns', m: { cd: 2 } },
  frail: { label: '🥚 Frail (half HP)', m: { php: 0.5 } },
  tanky: { label: '🛡️ Tanky (2x HP)', m: { php: 2 } },
  titan: { label: '🗿 Titan (5x HP)', m: { php: 5 } },
  turbo: { label: '⚡ Turbo Speed', m: { speed: 1.5 } },
  slowmo: { label: '🐢 Slow Motion', m: { speed: 0.5 } }
};

const activeEvents = [];
function evMult(k) {
  let m = 1;
  for (const e of activeEvents) {
    const ev = EVENTS[e.name];
    if (ev && ev.m && ev.m[k]) m *= ev.m[k];
  }
  return m;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}
function key(n) {
  return String(n || '').toLowerCase().trim();
}
function needXp(l) {
  return 100 * l;
}
function weaponDmg(u) {
  return Math.round((5 + u.weapon * 4 + u.level) * evMult('dmg'));
}
function upgCost(u) {
  return Math.round(60 * Math.pow(1.45, u.weapon));
}
function petPower(u) {
  let total = 0;
  for (const id of (u.equip || [])) {
    const p = petById(id);
    if (p) total += p.p * (1 + 0.1 * ((u.pets[id] || 1) - 1));
  }
  return Math.round(total);
}
function skillOK(u, id) {
  return Boolean(SK[id]) && (u.level >= SK[id].lvl || (u.xs || []).includes(id) || u.allSkills);
}
function titleOf(u) {
  if (u.admin) return 'Admin';
  if (u.level >= 50) return 'Legend';
  if (u.kills >= 100) return 'Boss Slayer';
  if (u.kills >= 25) return 'Hunter';
  if (u.wins >= 25) return 'Duelist';
  if (u.level >= 10) return 'Fighter';
  return 'Rookie';
}
function today() {
  return new Date().toDateString();
}
function price(p) {
  return Math.max(1, Math.ceil(p.price * evMult('shop')));
}
function clampN(v, lo, hi) {
  const num = Number(v);
  const clean = Number.isFinite(num) ? Math.trunc(num) : 0;
  return Math.min(hi, Math.max(lo, clean));
}

/* ============================ DATABASE ============================ */
const DB = { users: Object.create(null), bans: [], mutes: [], tempbans: {}, motd: '' };

function ensureUser(u) {
  const defaults = {
    coins: 100,
    drapkins: 0,
    pets: {},
    equip: [],
    weapon: 0,
    level: 1,
    xp: 0,
    kills: 0,
    wins: 0,
    losses: 0,
    friends: [],
    pending: [],
    admin: false,
    lastDaily: '',
    streak: 0,
    xs: [],
    allSkills: false,
    warns: [],
    notes: [],
    lastSeen: 0,
    lastWheel: '',
    q: { d: '', kills: 0, wins: 0, eggs: 0, claimed: [false, false, false] }
  };
  for (const k in defaults) {
    if (u[k] === undefined) {
      u[k] = JSON.parse(JSON.stringify(defaults[k]));
    }
  }
  if (!u.q || typeof u.q !== 'object' || u.q.d !== today()) {
    u.q = { d: today(), kills: 0, wins: 0, eggs: 0, claimed: [false, false, false] };
  }
  return u;
}

try {
  if (fs.existsSync(DATA_FILE)) {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (raw && raw.users) {
      for (const k in raw.users) {
        if (Object.prototype.hasOwnProperty.call(raw.users, k)) {
          DB.users[k] = ensureUser(raw.users[k]);
        }
      }
    }
    DB.bans = Array.isArray(raw.bans) ? raw.bans : [];
    DB.mutes = Array.isArray(raw.mutes) ? raw.mutes : [];
    DB.tempbans = raw.tempbans && typeof raw.tempbans === 'object' ? raw.tempbans : {};
    DB.motd = typeof raw.motd === 'string' ? raw.motd : '';
  }
} catch (err) {
  console.warn('Starting with fresh data store:', err.message);
}

let saveTimer = null;
function saveNow() {
  try {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(DB));
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) {
    console.error('Save failed:', err.message);
  }
}
function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveNow();
  }, 800);
}
process.on('SIGINT', () => { saveNow(); process.exit(0); });
process.on('SIGTERM', () => { saveNow(); process.exit(0); });

function find(n) {
  return DB.users[key(n)] || null;
}
function hashPw(pw, salt) {
  return crypto.scryptSync(String(pw), salt, 32).toString('hex');
}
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
function clampUser(u) {
  u.coins = clampN(u.coins, 0, 1e12);
  u.drapkins = clampN(u.drapkins, 0, 1e9);
  u.level = clampN(u.level, 1, 999);
  u.weapon = clampN(u.weapon, 0, 999);
  u.xp = clampN(u.xp, 0, 1e12);
  u.kills = clampN(u.kills, 0, 1e9);
  u.wins = clampN(u.wins, 0, 1e9);
  u.losses = clampN(u.losses, 0, 1e9);
}
function profile(u) {
  ensureUser(u);
  return {
    name: u.name,
    coins: u.coins,
    drapkins: u.drapkins,
    pets: u.pets,
    equip: u.equip,
    weapon: u.weapon,
    level: u.level,
    xp: u.xp,
    need: needXp(u.level),
    kills: u.kills,
    wins: u.wins,
    losses: u.losses,
    friends: u.friends,
    pending: u.pending,
    admin: u.admin,
    lastDaily: u.lastDaily,
    streak: u.streak,
    wdmg: weaponDmg(u),
    pp: petPower(u),
    upg: upgCost(u),
    sk: SKILLS.filter(s => skillOK(u, s.id)).map(s => s.id),
    q: u.q,
    wheelOk: u.lastWheel !== today(),
    title: titleOf(u),
    shopM: evMult('shop')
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
const queues = { pvp1: [], pvp2: [] };
const tokens = new Map();
const godSet = new Set();
const nocdSet = new Set();
const onehitSet = new Set();
const loginFails = new Map();
const codeFails = new Map();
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
    if (this.buf.length > 1048576) {
      this.s.destroy();
      return;
    }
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

      if (len > 65536 || !masked) {
        this.s.destroy();
        return;
      }
      if (b.length < off + 4 + len) return;

      const mask = b.subarray(off, off + 4);
      const payload = Buffer.from(b.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) {
        payload[i] ^= mask[i & 3];
      }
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
      if (op === 1) {
        this.frag = [payload];
      } else if (op === 0) {
        this.frag.push(payload);
      } else {
        continue;
      }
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

  send(obj) {
    this.raw(JSON.stringify(obj));
  }

  close() {
    try { this.s.end(buildFrame(8, Buffer.alloc(0))); } catch (_) { /* ignore */ }
    setTimeout(() => {
      if (!this.s.destroyed) this.s.destroy();
    }, 200);
  }

  onMessage(text) {
    const now = Date.now();
    if (now - this.cT > 1000) {
      this.cT = now;
      this.count = 0;
    }
    this.count += 1;
    if (this.count > 60) {
      this.s.destroy();
      return;
    }

    let m;
    try {
      m = JSON.parse(text);
    } catch (_) {
      return;
    }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;

    try {
      if (!this.user) {
        if (m.t === 'register' || m.t === 'login' || m.t === 'resume') {
          H[m.t](this, m);
        }
        return;
      }
      if (Object.prototype.hasOwnProperty.call(H, m.t) && !['register', 'login', 'resume'].includes(m.t)) {
        H[m.t](this, m);
      }
    } catch (err) {
      console.error('Handler error for', m.t, err.message);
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
      if (online.get(k) === this) {
        online.delete(k);
        broadcastOnline();
      }
    }
  }
}

/* ============================ HELPERS ============================ */
function sendMe(c) {
  if (c && c.user) c.send({ t: 'me', me: profile(c.user) });
}
function toast(c, text) {
  if (c) c.send({ t: 'toast', text });
}
function all(obj) {
  const s = JSON.stringify(obj);
  for (const c of online.values()) c.raw(s);
}
function onlineList() {
  return [...online.values()].map(c => ({
    name: c.user.name,
    where: c.room ? 'battle' : c.where,
    admin: c.user.admin,
    title: titleOf(c.user)
  }));
}
function broadcastOnline() {
  all({ t: 'online', list: onlineList() });
}
function editUser(u, fn) {
  fn(u);
  clampUser(u);
  saveSoon();
  const c = online.get(key(u.name));
  if (c) sendMe(c);
}
function banned(k) {
  if (DB.bans.includes(k)) return 'This account is banned.';
  const until = DB.tempbans[k];
  if (until) {
    if (Date.now() < until) {
      return 'Temporarily banned for ' + Math.ceil((until - Date.now()) / 60000) + ' more minute(s).';
    }
    delete DB.tempbans[k];
  }
  return null;
}
function login(c, u) {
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
  const tok = crypto.randomBytes(24).toString('hex');
  tokens.set(tok, k);

  c.send({
    t: 'welcome',
    me: profile(u),
    PETS,
    SKILLS,
    QUESTS,
    TIERS,
    BOSSES: BOSSES.map(b => ({
      id: b.id, n: b.n, e: b.e, hp: b.hp, dmg: b.dmg, coin: b.coin, xp: b.xp, drop: b.drop, atk: b.atk
    })),
    tok
  });
  c.send({ t: 'online', list: onlineList() });
  broadcastOnline();
  if (DB.motd) c.send({ t: 'bc', text: DB.motd, from: 'MOTD' });
  if (u.pending.length) toast(c, '👋 You have friend requests!');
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
    u.equip = u.equip.filter(x => x !== id);
  }
}
function leaveAll(c) {
  if (c.queue) {
    queues[c.queue] = queues[c.queue].filter(entry => entry.c !== c);
    c.queue = null;
  }
  if (c.room) {
    rooms.delete(c.room.id);
    c.room = null;
  }
}
function sendQueue(k) {
  const list = queues[k];
  if (!list || !list.length) return;
  const entry = list.shift();
  if (!entry || !entry.c || !entry.c.user) return;
  entry.c.queue = null;
  startBoss([entry.c], 0);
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
    if (pw.length < 4 || pw.length > 64) {
      return c.send({ t: 'err', text: 'Password needs 4-64 characters' });
    }
    if (find(name)) return c.send({ t: 'err', text: 'That username is taken' });
    if (Object.keys(DB.users).length >= 5000) return c.send({ t: 'err', text: 'Server is full' });

    const u = newUser(name, pw);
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
    const k = tokens.get(String(m.tok || ''));
    const u = k && find(k);
    if (!u || banned(k) || (maintenance && !u.admin)) {
      return c.send({ t: 'err', text: '', silent: true });
    }
    login(c, u);
  },

  ping() { /* keepalive */ },

  where(c, m) {
    if (['play', 'pets', 'shop', 'bank', 'friends', 'chat', 'ranks', 'admin'].includes(m.tab)) {
      c.where = m.tab;
    }
  },

  logout(c) {
    leaveAll(c);
    if (c.user) online.delete(key(c.user.name));
    c.user = null;
    broadcastOnline();
  },

  daily(c) {
    const u = c.user;
    if (u.lastDaily === today()) return toast(c, 'Already claimed today');
    const yesterday = new Date(Date.now() - 86400000).toDateString();
    u.streak = u.lastDaily === yesterday ? u.streak + 1 : 1;
    u.lastDaily = today();
    const reward = 100 + u.streak * 25;
    editUser(u, x => { x.coins += reward; });
    toast(c, '🎁 +' + reward + ' coins! Streak ' + u.streak);
  },

  wheel(c) {
    const u = c.user;
    if (u.lastWheel === today()) return toast(c, 'You already spun today!');
    const r = Math.random();
    let msg = '';
    editUser(u, x => {
      x.lastWheel = today();
      if (r < 0.55) {
        const n = 50 + Math.floor(Math.random() * 450);
        x.coins += n;
        msg = '🎡 You won ' + n + ' coins!';
      } else if (r < 0.8) {
        const n = 1 + Math.floor(Math.random() * 5);
        x.drapkins += n;
        msg = '🎡 You won ' + n + ' drapkins!';
      } else if (r < 0.95) {
        const p = pick(PETS.filter(item => item.tier === 'Common' || item.tier === 'Rare'));
        addPet(x, p.id, 1);
        msg = '🎡 You won a pet: ' + p.e + ' ' + p.n + '!';
      } else {
        x.coins += 5000;
        msg = '🎡 JACKPOT!!! 5000 coins!';
      }
    });
    toast(c, msg);
  },

  qclaim(c, m) {
    const u = c.user;
    ensureUser(u);
    const i = Math.floor(Number(m.i));
    const d = QUESTS[i];
    if (!d || u.q.claimed[i] || u.q[d.k] < d.n) return toast(c, 'Quest not complete');
    editUser(u, x => {
      x.q.claimed[i] = true;
      x.coins += d.coins;
      x.drapkins += d.drap;
    });
    toast(c, '✅ Quest reward: 🪙' + d.coins + (d.drap ? ' + 🎃' + d.drap : ''));
  },

  upg(c) {
    const u = c.user;
    const cost = upgCost(u);
    if (u.coins < cost) return toast(c, 'Not enough coins');
    editUser(u, x => {
      x.coins -= cost;
      x.weapon += 1;
    });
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
    toast(c, 'Bought ' + p.e + ' ' + p.n + '!');
  },

  egg(c) {
    const u = c.user;
    const pr = Math.max(1, Math.ceil(300 * evMult('shop')));
    if (u.coins < pr) return toast(c, 'Not enough coins');
    const r = Math.random();
    const tier = r < 0.5 ? 'Common'
      : r < 0.8 ? 'Rare'
      : r < 0.94 ? 'Epic'
      : r < 0.99 ? 'Legendary'
      : r < 0.998 ? 'Mythic'
      : r < 0.9995 ? 'Divine'
      : 'Secret';
    const pool = PETS.filter(x => x.tier === tier);
    const p = pick(pool.length ? pool : PETS);
    editUser(u, x => {
      x.coins -= pr;
      addPet(x, p.id, 1);
      ensureUser(x).q.eggs += 1;
    });
    toast(c, '🥚 Hatched ' + p.e + ' ' + p.n + ' (' + tier + ')!');
  },

  fuse(c, m) {
    const u = c.user;
    const p = petById(String(m.id || ''));
    if (!p || (u.pets[p.id] || 0) < 3) return toast(c, 'You need 3 of the same pet');
    const ti = TIERS.indexOf(p.tier);
    const up = Math.random() < 0.7 && ti < TIERS.length - 1 ? TIERS[ti + 1] : p.tier;
    const out = pick(PETS.filter(x => x.tier === up && x.id !== p.id)) || pick(PETS.filter(x => x.tier === up)) || p;
    editUser(u, x => {
      addPet(x, p.id, -3);
      addPet(x, out.id, 1);
    });
    toast(c, '🔮 Fused 3× ' + p.n + ' into ' + out.e + ' ' + out.n + ' (' + out.tier + ')!');
  },

  convert(c, m) {
    const u = c.user;
    const n = Math.floor(Number(m.n));
    if (!(n > 0) || n > 1000000 || u.coins < n * 10) return toast(c, 'Not enough coins');
    editUser(u, x => {
      x.coins -= n * 10;
      x.drapkins += n;
    });
    toast(c, 'Converted! +' + n + ' 🎃');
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
    editUser(t, x => {
      if (!x.friends.includes(u.name)) x.friends.push(u.name);
    });
  },

  fdec(c, m) {
    editUser(c.user, x => { x.pending = x.pending.filter(n => n !== m.name); });
  },

  funf(c, m) {
    const t = find(m.name || '');
    editUser(c.user, x => { x.friends = x.friends.filter(n => n !== m.name); });
    if (t) editUser(t, x => { x.friends = x.friends.filter(n => n !== c.user.name); });
  },

  chat(c, m) {
    const text = String(m.text || '').trim().slice(0, 200);
    const u = c.user;
    const gap = Math.max(700, slowMode * 1000);
    if (!text || Date.now() - c.lastChat < gap) return;
    if (DB.mutes.includes(key(u.name))) return toast(c, 'You are muted.');
    if (chatLock && !u.admin) return toast(c, 'Chat is locked by an admin.');
    c.lastChat = Date.now();
    all({ t: 'chat', from: u.name, text, admin: u.admin, title: titleOf(u) });
  },

  ranks(c) {
    const top = Object.values(DB.users)
      .sort((a, b) => (b.level * 1e6 + b.kills * 1e3 + b.wins) - (a.level * 1e6 + a.kills * 1e3 + a.wins))
      .slice(0, 20)
      .map(u => ({
        name: u.name, level: u.level, kills: u.kills, wins: u.wins, coins: u.coins, admin: u.admin, title: titleOf(u)
      }));
    c.send({ t: 'ranks', list: top });
  },

  queue(c, m) {
    if (c.room || c.queue) return toast(c, 'Already in a match');
    if (m.k === 'boss') {
      const i = Math.floor(Number(m.i));
      if (!BOSSES[i]) return;
      return startBoss([c], i);
    }
    if (m.k === 'pvp1' || m.k === 'pvp2') {
      c.queue = m.k;
      queues[m.k].push({ c, t: Date.now() });
      return sendQueue(m.k);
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
    if (!r || r.over) return;
    const me = r.units.find(u => u.conn === c);
    if (!me || me.hp <= 0) return;
    const boss = r.units.find(u => u.boss && u.hp > 0);
    if (!boss) return;

    let dmg = me.dmg + (me.pp || 0);
    if (m.a === 'skill') {
      const s = String(m.s || '');
      if (!SK[s] || !skillOK(c.user, s) || (me.cd[s] || 0) > 0) return;
      me.cd[s] = nocdSet.has(key(c.user.name)) ? 0 : SK[s].cd * evMult('cd');
      if (s === 'heal') {
        me.hp = Math.min(me.max, me.hp + Math.round(me.max * 0.4));
        toast(c, '💚 Healed 40% HP!');
        return c.send({ t: 'state', room: r });
      }
      if (s === 'shield') {
        me.shield = 3;
        toast(c, '🛡️ Shield active for 3s!');
        return c.send({ t: 'state', room: r });
      }
      if (s === 'power') dmg *= 5;
      else if (s === 'lifesteal') {
        dmg *= 4;
        me.hp = Math.min(me.max, me.hp + Math.round(dmg * 0.5));
      } else if (s === 'meteor') {
        dmg *= 12;
      } else {
        dmg *= 2;
      }
    }

    if (onehitSet.has(key(c.user.name))) dmg = boss.hp;
    boss.hp = Math.max(0, boss.hp - Math.round(dmg));

    if (boss.hp <= 0) {
      r.over = true;
      const b = BOSSES[r.bossIdx] || BOSSES[0];
      const coinGain = Math.round(b.coin * evMult('coins'));
      const xpGain = Math.round(b.xp * evMult('xp'));
      editUser(c.user, x => {
        x.coins += coinGain;
        x.kills += 1;
        ensureUser(x).q.kills += 1;
        x.xp += xpGain;
        while (x.xp >= needXp(x.level)) {
          x.xp -= needXp(x.level);
          x.level += 1;
        }
      });
      c.room = null;
      rooms.delete(r.id);
      c.send({ t: 'over', msg: `🏆 Defeated ${b.n}! +${coinGain} 🪙, +${xpGain} XP` });
    } else {
      c.send({ t: 'state', room: r });
    }
  },

  acode(c, m) {
    const u = c.user;
    if (u.admin) return toast(c, 'You are already an admin');
    const fk = key(u.name) + '|' + c.ip;
    const f = codeFails.get(fk) || { n: 0, until: 0 };
    if (Date.now() < f.until) return toast(c, 'Too many wrong codes. Try again later.');
    const a = crypto.createHash('sha256').update(String(m.code || '').slice(0, 64)).digest();
    const b = crypto.createHash('sha256').update(ADMIN_CODE).digest();
    if (crypto.timingSafeEqual(a, b)) {
      codeFails.delete(fk);
      editUser(u, x => { x.admin = true; });
      toast(c, '🛡️ Admin unlocked!');
      broadcastOnline();
    } else {
      f.n += 1;
      if (f.n >= 5) {
        f.until = Date.now() + 600000;
        f.n = 0;
      }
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
    if (!fn) return c.send({ t: 'clog', text: 'Unknown command. Try: coins <user> <amt>, motd <text>, help' });
    c.send({ t: 'clog', text: fn(c, parts.slice(1)) });
  }
};

/* ============================ BATTLE ENGINE ============================ */
function mkPlayerUnit(c, team) {
  const u = c.user;
  const max = Math.round((100 + u.level * 15) * evMult('php'));
  const cd = {};
  SKILLS.forEach(s => { cd[s.id] = 0; });
  return {
    id: 'u:' + key(u.name),
    name: u.name,
    e: '🧙',
    team,
    hp: max,
    max,
    dmg: weaponDmg(u),
    pp: petPower(u),
    pets: u.equip.map(id => {
      const p = petById(id);
      return p ? p.e : '🐾';
    }),
    conn: c,
    bot: false,
    cd,
    shield: 0,
    t: 1.2,
    rate: 1.2
  };
}

function mkBoss(i, team, scale) {
  const b = BOSSES[i] || BOSSES[0];
  const hp = Math.max(1, Math.round(b.hp * evMult('bhp') * (scale || 1)));
  return {
    id: 'boss:' + (++roomSeq),
    name: b.n,
    e: b.e,
    team,
    hp,
    max: hp,
    dmg: Math.max(1, Math.round(b.dmg * evMult('bdmg'))),
    rate: b.rate,
    boss: true,
    conn: null,
    t: 1 + Math.random() * b.rate,
    bossIdx: i
  };
}

function startBoss(conns, bossIdx) {
  const safeIdx = Math.max(0, Math.min(BOSSES.length - 1, Number(bossIdx) || 0));
  const b = BOSSES[safeIdx];
  const id = 'r_' + (++roomSeq);
  const units = [
    ...conns.map(c => mkPlayerUnit(c, 1)),
    mkBoss(safeIdx, 2, 1)
  ];
  const room = { id, title: `${b.e} ${b.n}`, bossIdx: safeIdx, units, over: false };
  rooms.set(id, room);
  for (const c of conns) {
    c.room = room;
    c.send({ t: 'room', room });
  }
}

setInterval(() => {
  const dt = TICK / 1000;
  for (const [id, r] of rooms.entries()) {
    if (r.over) continue;
    const boss = r.units.find(u => u.boss && u.hp > 0);
    const players = r.units.filter(u => !u.boss && u.hp > 0);
    if (!boss || !players.length) {
      rooms.delete(id);
      continue;
    }

    for (const u of r.units) {
      if (u.cd) {
        for (const k in u.cd) {
          if (u.cd[k] > 0) u.cd[k] = Math.max(0, u.cd[k] - dt);
        }
      }
      if (u.shield > 0) u.shield = Math.max(0, u.shield - dt);
    }

    boss.t -= dt;
    if (boss.t <= 0) {
      boss.t = boss.rate;
      const target = pick(players);
      if (target && !godSet.has(key(target.name)) && target.shield <= 0) {
        target.hp = Math.max(0, target.hp - boss.dmg);
        if (target.conn) target.conn.send({ t: 'state', room: r });
        if (target.hp <= 0 && target.conn) {
          r.over = true;
          target.conn.room = null;
          rooms.delete(id);
          target.conn.send({ t: 'over', msg: `💀 Defeated by ${boss.name}!` });
        }
      }
    }
  }
}, TICK);

/* ============================ ADMIN COMMANDS ============================ */
const CM = {
  help: () => 'Commands: coins <user> <amt>, motd <text>, say <text>, god <user>, onehit <user>, uptime',
  coins: (c, a) => {
    const t = find(a[0]) || c.user;
    const n = clampN(a[1] || 1000, -1e9, 1e12);
    editUser(t, x => { x.coins += n; });
    return `Updated ${t.name}'s coins by ${n} (now ${t.coins}).`;
  },
  motd: (c, a) => {
    DB.motd = a.join(' ');
    saveSoon();
    all({ t: 'bc', from: c.user.name, text: DB.motd });
    return 'MOTD set.';
  },
  say: (c, a) => {
    const txt = a.join(' ');
    if (!txt) return 'Usage: say <text>';
    all({ t: 'chat', from: c.user.name, text: txt, admin: true, title: 'Admin' });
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
  uptime: () => `Uptime: ${Math.floor((Date.now() - startedAt) / 1000)}s`
};

/* ============================ HTTP + WS SERVER ============================ */
const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('ok');
    return;
  }
  if (urlPath === '/' || urlPath === '/index.html') {
    fs.readFile(HTML_FILE, (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Failed to load index.html');
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(data);
    });
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.on('upgrade', (req, socket) => {
  const keyHeader = req.headers['sec-websocket-key'];
  if (!keyHeader) {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash('sha1')
    .update(keyHeader + WS_GUID)
    .digest('base64');

  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  new Conn(socket, req);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`EXPLODED UNIVERSE listening on port ${PORT}`);
});
