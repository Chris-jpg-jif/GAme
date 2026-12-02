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
const HTML_FILE = path.join(__dirname, 'index.html');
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
    if