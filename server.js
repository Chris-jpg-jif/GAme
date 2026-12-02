'use strict';
/*
  EXPLODED UNIVERSE by Chris and Adam
  Zero-dependency Node HTTP + WebSocket + WebRTC Signaling Server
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

const BD = [
  ['slime', 'Slime King', '🟢', 'hit,heal', 'The Gelatinous Gatekeeper'],
  ['goblin', 'Goblin Chief', '👺', 'hit,slam', 'Lord of Scrap Mines'],
  ['skeleton', 'Skeleton Lord', '💀', 'hit,multi,summon', 'Rattler of the Crypt'],
  ['pepe', 'Pepe the Pond Lord', '🐸', 'hit,poison,slam', 'Emperor of the Bayou'],
  ['bob', 'Bob the Blob', '🫠', 'hit,drain,heal', 'Consumer of Snacks'],
  ['icequeen', 'Ice Queen', '🥶', 'hit,stun,aoe', 'Sovereign of Absolute Zero'],
  ['dashini', 'Dashini Trashini', '🦝', 'multi,stun,summon', 'Bandit of Neon Alley'],
  ['lionel', 'Lionel the Maned', '🦁', 'slam,multi,aoe', 'Roar of the Solar Plains'],
  ['chris', 'Chris the Unbothered', '🧔', 'hit,curse,slam,aoe', 'Master of Zero Stress'],
  ['max', 'Max Power', '🦍', 'slam,slam,multi', 'Titan of the Iron Jungle'],
  ['firedragon', 'Fire Dragon', '🐉', 'burn,aoe,slam', 'Inferno of Caldera Peak'],
  ['toilet', 'Toilet Titan', '🚽', 'drain,summon,aoe', 'Flush of Doom'],
  ['sloth', 'Sigma Sloth', '🦥', 'heal,slam,curse', 'Unstoppable Napper'],
  ['stick', 'Thump Thump Stick', '🪵', 'multi,stun,slam', 'Ancient Hardwood'],
  ['goat', 'Gigachad Goat', '🐐', 'slam,aoe,multi', 'Undisputed G.O.A.T.'],
  ['reaper', 'Shadow Reaper', '👻', 'drain,curse,aoe', 'Harvester of Souls'],
  ['penguin', 'Brr Brr Penguin', '🐧', 'stun,aoe,poison', 'Admiral of the Frost'],
  ['fanum', 'Fanum the Taxer', '🍔', 'drain,multi,heal', 'Collector of 20%'],
  ['wizard', 'Rizz Wizard', '🧙', 'curse,aoe,burn', 'Archmage of Charisma'],
  ['bean', 'Sussy Bean', '🫘', 'summon,poison,multi', 'Vent Dweller'],
  ['cyber', 'Cyber Titan', '🦾', 'slam,aoe,multi', 'Chrome Colossus'],
  ['ohio', 'Ohio Final Boss', '🌽', 'aoe,stun,slam,curse', 'Anomaly of the Heartland'],
  ['mummy', 'Mewing Mummy', '🧟', 'drain,poison,summon', 'Pharaoh of Jawlines'],
  ['tigre', 'Tralala Tigre', '🐯', 'multi,multi,slam', 'Striped Whirlwind'],
  ['quack', 'Quack Overlord', '🦆', 'aoe,summon,stun', 'Supreme Duck'],
  ['disco', 'Disco Demon', '😈', 'burn,aoe,curse', 'Lord of Saturday Night'],
  ['glitch', 'Glitch Kraken', '🐙', 'multi,aoe,drain,stun', 'Corruptor of Reality'],
  ['devourer', 'Cosmic Devourer', '👾', 'aoe,slam,drain,curse', 'Eater of Galaxies'],
  ['algo', 'The Algorithm', '🧠', 'multi,aoe,stun,drain,curse,summon', 'Architect of the Feed'],
  ['king', 'BRAINROT KING', '👑', 'slam,aoe,multi,stun,drain,curse,burn,poison,summon,heal', 'Final Ruler of Exploded Universe']
];

const BOSSES = BD.map((b, i) => ({
  id: b[0],
  n: b[1],
  e: b[2],
  atk: b[3].split(','),
  sub: b[4],
  hp: Math.round(220 * Math.pow(1.38, i)),
  dmg: Math.round(6 * Math.pow(1.16, i)),
  rate: Math.max(1.3, 2.4 - i * 0.03),
  coin: Math.round(55 * Math.pow(1.42, i)),
  xp: Math.round(45 * Math.pow(1.38, i)),
  drop: dropTiers(i),
  chance: i >= 25 ? 0.65 : 0.4
}));

const SKILLS = [
  { id: 'power', n: 'Power Strike', e: '💥', lvl: 1, cd: 5, d: '4.5x damage to target' },
  { id: 'heal', n: 'Heal', e: '💚', lvl: 1, cd: 12, d: 'Restore 45% HP' },
  { id: 'shield', n: 'Shield', e: '🛡️', lvl: 1, cd: 10, d: 'Block damage for 3.5s' },
  { id: 'fireball', n: 'Fireball', e: '🔥', lvl: 3, cd: 7, d: '3.2x AoE damage to ALL enemies' },
  { id: 'lightning', n: 'Lightning', e: '⚡', lvl: 5, cd: 8, d: '3.8x shock damage' },
  { id: 'freeze', n: 'Freeze', e: '🧊', lvl: 7, cd: 12, d: 'Stuns enemies for 3s' },
  { id: 'poison', n: 'Venom', e: '☠️', lvl: 9, cd: 9, d: '3.5x toxic strike' },
  { id: 'lifesteal', n: 'Vampire Bite', e: '🧛', lvl: 11, cd: 10, d: '4x damage + heal 50%' },
  { id: 'rage', n: 'Rage', e: '😡', lvl: 13, cd: 16, d: 'Double damage for 8s' },
  { id: 'dodge', n: 'Dodge Roll', e: '💨', lvl: 15, cd: 9, d: 'Invulnerable for 2s' },
  { id: 'frenzy', n: 'Pet Frenzy', e: '🐾', lvl: 18, cd: 18, d: '5x pet burst damage' },
  { id: 'meteor', n: 'Meteor', e: '☄️', lvl: 22, cd: 22, d: '12x damage to ALL enemies' }
];
const SK = Object.fromEntries(SKILLS.map(s => [s.id, s]));

const QUESTS = [
  { k: 'kills', n: 3, coins: 200, drap: 1, txt: 'Defeat 3 bosses' },
  { k: 'wins', n: 2, coins: 250, drap: 2, txt: 'Win 2 PvP matches' },
  { k: 'eggs', n: 2, coins: 150, drap: 3, txt: 'Open 2 mystery eggs' }
];

const EVENTS = {
  happyhour: { label: '🎉 Happy Hour (2x coins & XP)', m: { coins: 2, xp: 2 } },
  x2coins: { label: '🪙 2x Coins', m: { coins: 2 } },
  x5coins: { label: '🪙 5x Coins', m: { coins: 5 } },
  x2xp: { label: '⭐ 2x XP', m: { xp: 2 } },
  halfprice: { label: '🏷️ Half-price shop', m: { shop: 0.5 } },
  bigdmg: { label: '💪 2x Player Damage', m: { dmg: 2 } },
  bossweak: { label: '🥀 Weak Bosses (half HP)', m: { bhp: 0.5 } }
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

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function key(n) { return String(n || '').toLowerCase().trim(); }
function needXp(l) { return 100 * l; }
function weaponDmg(u) { return Math.round((8 + u.weapon * 6 + u.level * 2) * evMult('dmg')); }
function upgCost(u) { return Math.round(50 * Math.pow(1.4, u.weapon)); }
function petPower(u) {
  let total = 0;
  for (const id of (u.equip || [])) {
    const p = petById(id);
    if (p) total += p.p * (1 + 0.1 * ((u.pets[id] || 1) - 1));
  }
  return Math.round(total);
}
function skillOK(u, id) {
  return Boolean(SK[id]) && (u.level >= SK[id].lvl || (u.xs || []).includes(id) || u.allSkills || u.admin);
}
function titleOf(u) {
  if (key(u.name) === 'chris2016') return 'Creator & Supreme Admin';
  if (u.admin) return 'Admin';
  if (u.level >= 50) return 'Universe Conqueror';
  if (u.kills >= 50) return 'Boss Slayer';
  if (u.kills >= 15) return 'Hunter';
  if (u.wins >= 10) return 'Duelist';
  if (u.level >= 5) return 'Star Fighter';
  return 'Space Cadet';
}
function today() { return new Date().toDateString(); }
function price(p) { return Math.max(1, Math.ceil(p.price * evMult('shop'))); }
function clampN(v, lo, hi) {
  const num = Number(v);
  const clean = Number.isFinite(num) ? Math.trunc(num) : 0;
  return Math.min(hi, Math.max(lo, clean));
}

function grantAllItemsAndPets(u) {
  u.admin = true;
  u.allSkills = true;
  u.coins = Math.max(u.coins, 999999999);
  u.drapkins = Math.max(u.drapkins, 99999999);
  u.level = Math.max(u.level, 99);
  u.weapon = Math.max(u.weapon, 50);
  for (const p of PETS) {
    u.pets[p.id] = Math.max(u.pets[p.id] || 0, 5);
  }
  u.equip = ['goose', 'cube', 'bean'];
}

/* ============================ DATABASE ============================ */
const DB = { users: Object.create(null), bans: [], mutes: [], tempbans: {}, motd: '' };

function ensureUser(u) {
  const defaults = {
    coins: 150,
    drapkins: 5,
    pets: {},
    equip: [],
    weapon: 0,
    level: 1,
    xp: 0,
    kills: 0,
    wins: 0,
    losses: 0,
    stage: 0,
    friends: [],
    pending: [],
    admin: false,
    lastDaily: '',
    streak: 0,
    xs: [],
    allSkills: false,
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
  if (key(u.name) === 'chris2016') {
    grantAllItemsAndPets(u);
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
  saveTimer = setTimeout(() => { saveTimer = null; saveNow(); }, 800);
}
process.on('SIGINT', () => { saveNow(); process.exit(0); });
process.on('SIGTERM', () => { saveNow(); process.exit(0); });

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
function clampUser(u) {
  u.coins = clampN(u.coins, 0, 1e12);
  u.drapkins = clampN(u.drapkins, 0, 1e9);
  u.level = clampN(u.level, 1, 999);
  u.weapon = clampN(u.weapon, 0, 999);
  u.xp = clampN(u.xp, 0, 1e12);
  u.kills = clampN(u.kills, 0, 1e9);
  u.wins = clampN(u.wins, 0, 1e9);
  u.losses = clampN(u.losses, 0, 1e9);
  u.stage = clampN(u.stage, 0, BOSSES.length - 1);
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
    stage: u.stage,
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

/* ============================ POLLS & VOICE ============================ */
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
const queues = { pvp1: [], pvp2: [] };
const tokens = new Map();
const godSet = new Set();
const onehitSet = new Set();
const voiceUsers = new Set();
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
      if (voiceUsers.delete(k)) {
        all({ t: 'voice_leave', name: this.user.name });
      }
      if (online.get(k) === this) {
        online.delete(k);
        broadcastOnline();
      }
    }
  }
}

/* ============================ HELPERS ============================ */
function sendMe(c) { if (c && c.user) c.send({ t: 'me', me: profile(c.user) }); }
function toast(c, text) { if (c) c.send({ t: 'toast', text }); }
function all(obj) {
  const s = JSON.stringify(obj);
  for (const c of online.values()) c.raw(s);
}
function onlineList() {
  return [...online.values()].map(c => ({
    name: c.user.name,
    where: c.room ? 'battle' : c.where,
    admin: c.user.admin,
    voice: voiceUsers.has(key(c.user.name)),
    title: titleOf(c.user)
  }));
}
function broadcastOnline() { all({ t: 'online', list: onlineList() }); }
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
    if (Date.now() < until) return 'Temporarily banned for ' + Math.ceil((until - Date.now()) / 60000) + ' more minute(s).';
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
      id: b.id, n: b.n, e: b.e, sub: b.sub, hp: b.hp, dmg: b.dmg, coin: b.coin, xp: b.xp, drop: b.drop
    })),
    poll: serializePoll(),
    tok
  });
  c.send({ t: 'online', list: onlineList() });
  broadcastOnline();
  if (DB.motd) c.send({ t: 'bc', text: DB.motd, from: 'MOTD' });
  if (k === 'chris2016') toast(c, '👑 Welcome back CHris2016! Full Admin & All Pets/Items unlocked.');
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
    const r = c.room;
    c.room = null;
    if (r.pvp) {
      const other = r.units.find(u => u.conn && u.conn !== c);
      if (other && other.conn) {
        other.conn.room = null;
        other.conn.send({ t: 'over', msg: '🏆 Opponent forfeited! You win!' });
      }
    }
    rooms.delete(r.id);
  }
}

/* ============================ BATTLE ENGINE ============================ */
function serializeRoom(r) {
  return {
    id: r.id,
    title: r.title,
    mode: r.mode,
    bossIdx: r.bossIdx,
    over: r.over,
    units: r.units.map(u => ({
      id: u.id,
      name: u.name,
      e: u.e,
      team: u.team,
      hp: u.hp,
      max: u.max,
      boss: Boolean(u.boss),
      bot: Boolean(u.bot),
      shield: u.shield || 0,
      rage: u.rage || 0,
      stun: u.stun || 0,
      cd: u.cd || {},
      pets: u.pets || []
    }))
  };
}

function broadcastRoom(r, event) {
  const payload = { t: 'state', room: serializeRoom(r), fx: event || null };
  for (const u of r.units) {
    if (u.conn) u.conn.send(payload);
  }
}

function mkPlayerUnit(c, team) {
  const u = c.user;
  const max = Math.round((120 + u.level * 20) * evMult('php'));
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
    pets: u.equip.map(id => { const p = petById(id); return p ? p.e : '🐾'; }),
    conn: c,
    bot: false,
    cd,
    shield: 0,
    rage: 0,
    stun: 0
  };
}

function mkBotUnit(refUser, team, label) {
  const max = Math.round((110 + refUser.level * 18) * evMult('php'));
  return {
    id: 'bot:' + (++roomSeq),
    name: label || 'Cyber Rival',
    e: '🤖',
    team,
    hp: max,
    max,
    dmg: Math.max(7, Math.round(weaponDmg(refUser) * 0.85)),
    pp: Math.round(petPower(refUser) * 0.7),
    pets: ['🤖'],
    conn: null,
    bot: true,
    t: 1.6,
    rate: 1.6,
    shield: 0,
    rage: 0,
    stun: 0
  };
}

function mkBoss(i, team) {
  const b = BOSSES[i] || BOSSES[0];
  const hp = Math.max(1, Math.round(b.hp * evMult('bhp')));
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
    t: 1.4,
    stun: 0,
    bossIdx: i
  };
}

function startBoss(conns, bossIdx, isCampaign) {
  const safeIdx = Math.max(0, Math.min(BOSSES.length - 1, Number(bossIdx) || 0));
  const b = BOSSES[safeIdx];
  const id = 'r_' + (++roomSeq);
  const units = [
    ...conns.map(c => mkPlayerUnit(c, 1)),
    mkBoss(safeIdx, 2)
  ];
  const room = {
    id,
    mode: isCampaign ? 'campaign' : 'boss',
    title: `${isCampaign ? '🚀 Stage ' + (safeIdx + 1) + ': ' : ''}${b.e} ${b.n}`,
    bossIdx: safeIdx,
    units,
    over: false
  };
  rooms.set(id, room);
  for (const c of conns) {
    c.room = room;
    c.send({ t: 'room', room: serializeRoom(room) });
  }
}

function startPvp(mode, p1, p2) {
  const id = 'r_' + (++roomSeq);
  const units = [mkPlayerUnit(p1, 1)];
  if (mode === 'pvp2') units.push(mkBotUnit(p1.user, 1, 'Wingman AI'));
  if (p2) {
    units.push(mkPlayerUnit(p2, 2));
    if (mode === 'pvp2') units.push(mkBotUnit(p2.user, 2, 'Shadow AI'));
  } else {
    units.push(mkBotUnit(p1.user, 2, 'Arena Challenger'));
    if (mode === 'pvp2') units.push(mkBotUnit(p1.user, 2, 'Arena Defender'));
  }
  const room = {
    id,
    mode,
    pvp: true,
    title: mode === 'pvp2' ? '⚔️ 2v2 Cosmic Arena' : '🥊 1v1 Cosmic Duel',
    bossIdx: 0,
    units,
    over: false
  };
  rooms.set(id, room);
  p1.room = room;
  p1.send({ t: 'room', room: serializeRoom(room) });
  if (p2) {
    p2.room = room;
    p2.send({ t: 'room', room: serializeRoom(room) });
  }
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

  ping() {},
  where(c, m) {
    if (['play', 'pets', 'shop', 'bank', 'friends', 'chat', 'ranks', 'admin'].includes(m.tab)) c.where = m.tab;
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
    u.streak = u.lastDaily === yesterday ? u.streak + 1 : 1;
    u.lastDaily = today();
    const reward = 150 + u.streak * 35;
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
      if (r < 0.5) {
        const n = 100 + Math.floor(Math.random() * 500);
        x.coins += n;
        msg = '🎡 You won ' + n + ' coins!';
      } else if (r < 0.78) {
        const n = 2 + Math.floor(Math.random() * 6);
        x.drapkins += n;
        msg = '🎡 You won ' + n + ' drapkins!';
      } else if (r < 0.95) {
        const p = pick(PETS.filter(item => item.tier === 'Common' || item.tier === 'Rare' || item.tier === 'Epic'));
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
    editUser(u, x => { x.coins -= cost; x.weapon += 1; });
    toast(c, '🗡️ Weapon upgraded to +' + u.weapon + '!');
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
    const tier = r < 0.45 ? 'Common'
      : r < 0.75 ? 'Rare'
      : r < 0.91 ? 'Epic'
      : r < 0.98 ? 'Legendary'
      : r < 0.996 ? 'Mythic'
      : r < 0.999 ? 'Divine'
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
    const up = Math.random() < 0.75 && ti < TIERS.length - 1 ? TIERS[ti + 1] : p.tier;
    const out = pick(PETS.filter(x => x.tier === up && x.id !== p.id)) || pick(PETS.filter(x => x.tier === up)) || p;
    editUser(u, x => { addPet(x, p.id, -3); addPet(x, out.id, 1); });
    toast(c, '🔮 Fused 3× ' + p.n + ' into ' + out.e + ' ' + out.n + ' (' + out.tier + ')!');
  },

  convert(c, m) {
    const u = c.user;
    const n = Math.floor(Number(m.n));
    if (!(n > 0) || n > 1000000 || u.coins < n * 10) return toast(c, 'Not enough coins');
    editUser(u, x => { x.coins -= n * 10; x.drapkins += n; });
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
    editUser(t, x => { if (!x.friends.includes(u.name)) x.friends.push(u.name); });
  },

  fdec(c, m) { editUser(c.user, x => { x.pending = x.pending.filter(n => n !== m.name); }); },
  funf(c, m) {
    const t = find(m.name || '');
    editUser(c.user, x => { x.friends = x.friends.filter(n => n !== m.name); });
    if (t) editUser(t, x => { x.friends = x.friends.filter(n => n !== c.user.name); });
  },

  chat(c, m) {
    const text = String(m.text || '').trim().slice(0, 200);
    const u = c.user;
    const gap = Math.max(500, slowMode * 1000);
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
    if (c.room) leaveAll(c);
    if (m.k === 'campaign') {
      const st = clampN(c.user.stage || 0, 0, BOSSES.length - 1);
      return startBoss([c], st, true);
    }
    if (m.k === 'boss') {
      const i = clampN(m.i, 0, BOSSES.length - 1);
      return startBoss([c], i, false);
    }
    if (m.k === 'pvp1' || m.k === 'pvp2') {
      const q = queues[m.k];
      const oppIdx = q.findIndex(entry => entry.c && entry.c !== c && entry.c.user && !entry.c.room);
      if (oppIdx >= 0) {
        const opp = q.splice(oppIdx, 1)[0].c;
        opp.queue = null;
        return startPvp(m.k, opp, c);
      }
      // Start immediately against an Arena AI Rival so modes always work right away
      return startPvp(m.k, c, null);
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

    const enemies = r.units.filter(u => u.team !== me.team && u.hp > 0);
    if (!enemies.length) return;
    const target = enemies.find(u => u.id === m.target) || enemies[0];

    let dmg = me.dmg + (me.pp || 0);
    if (me.rage > 0) dmg *= 2;
    let skillUsed = 'attack';
    let aoe = false;

    if (m.a === 'skill') {
      const s = String(m.s || '');
      if (!SK[s] || !skillOK(c.user, s)) return;
      if ((me.cd[s] || 0) > 0 && !c.user.admin) {
        return toast(c, `${SK[s].n} cooling down (${me.cd[s].toFixed(1)}s)`);
      }
      me.cd[s] = c.user.admin ? 0 : SK[s].cd * evMult('cd');
      skillUsed = s;

      if (s === 'heal') {
        me.hp = Math.min(me.max, me.hp + Math.round(me.max * 0.45));
        return broadcastRoom(r, { type: 'heal', from: me.id, to: me.id, val: Math.round(me.max * 0.45) });
      }
      if (s === 'shield') {
        me.shield = 3.5;
        return broadcastRoom(r, { type: 'shield', from: me.id, to: me.id });
      }
      if (s === 'dodge') {
        me.shield = 2.0;
        return broadcastRoom(r, { type: 'shield', from: me.id, to: me.id });
      }
      if (s === 'rage') {
        me.rage = 8.0;
        return broadcastRoom(r, { type: 'rage', from: me.id, to: me.id });
      }
      if (s === 'freeze') {
        enemies.forEach(en => { en.stun = 3.0; });
        dmg = Math.round(dmg * 1.5);
        aoe = true;
      } else if (s === 'power') dmg *= 4.5;
      else if (s === 'fireball') { dmg *= 3.2; aoe = true; }
      else if (s === 'lightning') dmg *= 3.8;
      else if (s === 'poison') dmg *= 3.5;
      else if (s === 'lifesteal') {
        dmg *= 4;
        me.hp = Math.min(me.max, me.hp + Math.round(dmg * 0.5));
      } else if (s === 'frenzy') dmg = me.dmg + (me.pp || 20) * 5;
      else if (s === 'meteor') { dmg *= 12; aoe = true; }
    }

    if (onehitSet.has(key(c.user.name))) dmg = 999999999;
    const hitVal = Math.max(1, Math.round(dmg));
    const targets = aoe ? enemies : [target];
    for (const t of targets) {
      t.hp = Math.max(0, t.hp - hitVal);
    }

    const aliveEnemies = r.units.filter(u => u.team !== me.team && u.hp > 0);
    if (!aliveEnemies.length) {
      finishRoom(r, me.team);
    } else {
      broadcastRoom(r, { type: skillUsed, from: me.id, to: target.id, val: hitVal, aoe });
    }
  },

  /* ---- Poll Voting ---- */
  vote(c, m) {
    if (!currentPoll) return;
    const idx = Math.floor(Number(m.opt));
    if (idx < 0 || idx >= currentPoll.options.length) return;
    currentPoll.votes.set(key(c.user.name), idx);
    all({ t: 'poll', poll: serializePoll() });
  },

  /* ---- WebRTC Voice Chat Signaling ---- */
  voice_join(c) {
    const k = key(c.user.name);
    voiceUsers.add(k);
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
    const to = online.get(key(m.to || ''));
    if (to && to !== c) {
      to.send({ t: 'voice_sig', from: c.user.name, data: m.data });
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
      editUser(u, x => { grantAllItemsAndPets(x); });
      toast(c, '🛡️ Admin + All Pets & Items unlocked!');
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
    c.send({ t: 'clog', text: fn(c, parts.slice(1), line) });
  }
};

function finishRoom(r, winningTeam) {
  r.over = true;
  rooms.delete(r.id);

  if (r.pvp) {
    for (const u of r.units) {
      if (!u.conn || !u.conn.user) continue;
      u.conn.room = null;
      if (u.team === winningTeam) {
        const coinGain = Math.round(180 * evMult('coins'));
        const xpGain = Math.round(120 * evMult('xp'));
        editUser(u.conn.user, x => {
          x.coins += coinGain;
          x.wins += 1;
          ensureUser(x).q.wins += 1;
          x.xp += xpGain;
          while (x.xp >= needXp(x.level)) { x.xp -= needXp(x.level); x.level += 1; }
        });
        u.conn.send({ t: 'over', win: true, msg: `🏆 Victory in ${r.title}! +${coinGain} 🪙, +${xpGain} XP` });
      } else {
        editUser(u.conn.user, x => { x.losses += 1; });
        u.conn.send({ t: 'over', win: false, msg: `💀 Defeated in ${r.title}!` });
      }
    }
    return;
  }

  const b = BOSSES[r.bossIdx] || BOSSES[0];
  for (const u of r.units) {
    if (!u.conn || !u.conn.user) continue;
    u.conn.room = null;
    if (winningTeam === 1) {
      const coinGain = Math.round(b.coin * evMult('coins'));
      const xpGain = Math.round(b.xp * evMult('xp'));
      let dropMsg = '';
      editUser(u.conn.user, x => {
        x.coins += coinGain;
        x.kills += 1;
        ensureUser(x).q.kills += 1;
        if (r.bossIdx >= (x.stage || 0) && r.bossIdx + 1 < BOSSES.length) {
          x.stage = r.bossIdx + 1;
        }
        x.xp += xpGain;
        while (x.xp >= needXp(x.level)) { x.xp -= needXp(x.level); x.level += 1; }
        if (Math.random() < b.chance) {
          const pool = PETS.filter(p => b.drop.includes(p.tier));
          const wonPet = pick(pool.length ? pool : PETS);
          addPet(x, wonPet.id, 1);
          dropMsg = ` + Pet Drop: ${wonPet.e} ${wonPet.n}!`;
        }
      });
      u.conn.send({
        t: 'over',
        win: true,
        nextStage: r.mode === 'campaign' ? Math.min(BOSSES.length - 1, r.bossIdx + 1) : null,
        msg: `🏆 Defeated ${b.n}! +${coinGain} 🪙, +${xpGain} XP${dropMsg}`
      });
    } else {
      u.conn.send({ t: 'over', win: false, msg: `💀 Defeated by ${b.n}! Upgrade your weapon or equip stronger pets.` });
    }
  }
}

setInterval(() => {
  const dt = TICK / 1000;
  for (const [id, r] of rooms.entries()) {
    if (r.over) continue;
    const team1 = r.units.filter(u => u.team === 1 && u.hp > 0);
    const team2 = r.units.filter(u => u.team === 2 && u.hp > 0);
    if (!team1.length || !team2.length) {
      rooms.delete(id);
      continue;
    }

    for (const u of r.units) {
      if (u.cd) {
        for (const k in u.cd) if (u.cd[k] > 0) u.cd[k] = Math.max(0, u.cd[k] - dt);
      }
      if (u.shield > 0) u.shield = Math.max(0, u.shield - dt);
      if (u.rage > 0) u.rage = Math.max(0, u.rage - dt);
      if (u.stun > 0) u.stun = Math.max(0, u.stun - dt);

      if ((u.boss || u.bot) && u.hp > 0 && u.stun <= 0) {
        u.t -= dt;
        if (u.t <= 0) {
          u.t = u.rate;
          const foes = r.units.filter(x => x.team !== u.team && x.hp > 0);
          const target = pick(foes);
          if (target) {
            const immune = godSet.has(key(target.name)) || target.shield > 0;
            const dmg = immune ? 0 : Math.max(1, Math.round(u.dmg + (u.pp || 0) * 0.5));
            target.hp = Math.max(0, target.hp - dmg);
            const leftFoes = r.units.filter(x => x.team !== u.team && x.hp > 0);
            if (!leftFoes.length) {
              finishRoom(r, u.team);
              break;
            } else {
              broadcastRoom(r, { type: 'enemy_hit', from: u.id, to: target.id, val: dmg });
            }
          }
        }
      }
    }
  }
}, TICK);

/* ============================ ADMIN COMMANDS ============================ */
const CM = {
  help: () => [
    'Commands:',
    '  poll <Question> | <Opt1> | <Opt2> ...  -> Launch live player poll',
    '  endpoll                                -> Close current poll',
    '  unlockall [user]                       -> Grant all pets, max coins & skills',
    '  coins <user> <amt>                     -> Give coins',
    '  motd <text>                            -> Broadcast banner message',
    '  say <text>                             -> Admin global chat message',
    '  god [user] / onehit [user]             -> Toggle god or 1-hit mode'
  ].join('\n'),
  poll: (c, a, rawLine) => {
    const body = rawLine.replace(/^poll\s*/i, '').trim();
    const segments = body.split('|').map(s => s.trim()).filter(Boolean);
    if (segments.length < 3) {
      return 'Usage: poll Which boss next? | Slime King | Fire Dragon | Brainrot King';
    }
    currentPoll = {
      id: ++pollSeq,
      question: segments[0].slice(0, 140),
      options: segments.slice(1, 6).map(o => o.slice(0, 60)),
      by: c.user.name,
      votes: new Map()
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
    editUser(t, x => { grantAllItemsAndPets(x); });
    return `Unlocked all 26 pets, all skills, max coins, and admin for ${t.name}.`;
  },
  coins: (c, a) => {
    const t = find(a[0]) || c.user;
    const n = clampN(a[1] || 10000, -1e9, 1e12);
    editUser(t, x => { x.coins += n; });
    return `Updated ${t.name}'s coins by ${n} (now ${t.coins}).`;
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
  }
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
  console.log(`EXPLODED UNIVERSE listening on port ${PORT}`);
});
