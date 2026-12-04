// In-browser game server. Recreates the rules of the original hosted server so the
// unchanged client (app.js) can talk to it through the same /api/* contract.
import {units, allUnits, components, recipes, traits} from './data.mjs';
import {economy, stageDamage, interest, roundIncome, mergeCopies, pendingStarUpgrades, saleValue} from './economy.mjs';
import {applyRosterAction, placePurchase, refillBench, grantXp, recipe, RosterError} from './roster-actions.mjs';
import {getTraitCounts} from './training.mjs';
import {fight} from './combat.mjs';
import {replayEnd, wallTimeAt} from './battle-clock.mjs';
import {speciesAt} from './evolution.mjs';
import {syncEevee, unitOf, unitId, eeveeForm, EEVEE} from './eevee.mjs';
import {bases} from './unit-bases.mjs';
import {unitPower} from './ai-power.mjs';
import {season} from './season.mjs';
const ANCHOR = season.anchorTile || null;

const byId = new Map(allUnits.map(u => [u.id, u]));
const E = economy;
const rooms = new Map();
const uid = () => (globalThis.crypto?.randomUUID?.() || Math.random().toString(16).slice(2) + Date.now().toString(16)).slice(0, 12);
const rnd = n => Math.floor(Math.random() * n);
const pick = list => list[rnd(list.length)];
const shuffle = list => { const a = list.slice(); for(let i = a.length - 1; i > 0; i--){ const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const clone = v => structuredClone(v);
const AI_NAMES = ['유채','도라','하늘','민트','보리','이슬','솔','라벤더','단비','모래','초롱','바람'];
export const TOOLS = ['재조합기', '자석제거기'];
const finished = recipes.map(r => r.name);

class GameError extends Error { constructor(message, status = 400, extra = {}){ super(message); this.status = status; Object.assign(this, extra); } }
const fail = (message, status, extra) => { throw new GameError(message, status, extra); };

// ---------------------------------------------------------------- schedule
export function stageOf(round){
  if(round <= 4) return {stage:1, step:round, kind:round === 1 ? 'opening' : 'wild'};
  const k = round - 5, step = k % 7 + 1;
  return {stage:2 + Math.floor(k / 7), step, kind:step === 4 ? 'supply' : step === 7 ? 'wild' : 'pvp'};
}
const label = s => s.stage + '-' + s.step;
const prepMsFor = kind => kind === 'opening' || kind === 'supply' ? 18000 : E.prepMs;

// Wild packs: cost and star grow with the stage.
const WILD_PLACES = ['호숫가의','풀숲의','동굴 속','눈길의','늪지의','숲속의','해안의','폐허의'];
function makeEncounter(round){
  const s = stageOf(round);
  let count, cost, star, reward, items, gold;
  if(s.stage === 1){ count = s.step - 1; cost = 1; star = 1; items = 1; gold = s.step === 4 ? 2 : 1; }
  else { count = Math.min(6, 2 + s.stage); cost = Math.min(5, s.stage); star = s.stage >= 4 ? 2 : 1 + (s.stage >= 3 ? 1 : 0); items = 2; gold = 2 + s.stage; }
  const pool = units.filter(u => u.cost <= cost && u.cost >= Math.max(1, cost - 1));
  const slots = shuffle([1, 2, 3, 4, 5, 8, 9, 10, 11, 12]).slice(0, count);
  const list = slots.map(pos => ({id:pick(pool).id, pos, star}));
  const lead = {name:speciesAt(list[0].id, star).name};
  reward = '처치 보상 재료 ' + items + '개 · ' + gold + '골드';
  const name = count === 1 ? WILD_PLACES[rnd(WILD_PLACES.length)] + ' ' + lead.name : WILD_PLACES[rnd(WILD_PLACES.length)] + ' 야생 무리';
  return {name, reward, units:list, items, gold};
}

// ---------------------------------------------------------------- pool & shop
function initPool(){
  const pool = {};
  for(const u of units) pool[u.id] = E.poolCopies[u.cost];
  return pool;
}
function oddsFor(room, level){
  const base = E.odds[level - 1];
  const remaining = [1, 2, 3, 4, 5].map(c => units.filter(u => u.cost === c).reduce((n, u) => n + room.pool[u.id], 0));
  const usable = base.map((w, i) => remaining[i] > 0 ? w : 0), total = usable.reduce((a, b) => a + b, 0) || 1;
  return {shopOdds:base, poolOdds:usable.map(w => Math.round(w / total * 1000) / 10)};
}
// Like TFT: pick a cost by level odds, then a copy from that cost's shared pool (so a unit with fewer
// copies left shows up less and the others more). Units the player already has at 3★ never appear.
function drawOffer(room, level, p = null){
  const {poolOdds} = oddsFor(room, level);
  const done = new Set(p ? [...p.board, ...p.bench].filter(u => u && u.star >= 3).map(u => u.id) : []);
  let choices = [];
  for(let attempt = 0; attempt < 4 && !choices.length; attempt++){
    let roll = Math.random() * 100, cost = 1;
    for(let i = 0; i < 5; i++){ if((roll -= poolOdds[i]) < 0){ cost = i + 1; break; } }
    choices = units.filter(u => u.cost === cost && room.pool[u.id] > 0 && !done.has(u.id));
  }
  if(!choices.length) return null;
  let r = Math.random() * choices.reduce((n, u) => n + room.pool[u.id], 0);
  const u = choices.find(c => (r -= room.pool[c.id]) < 0) || choices.at(-1);
  room.pool[u.id]--;
  return u.id;
}
function returnShop(room, p){ for(const id of p.shop) if(id) room.pool[id]++; p.shop = Array(E.shopSlots).fill(null); }
function rollShop(room, p){ returnShop(room, p); p.shop = Array.from({length:E.shopSlots}, () => drawOffer(room, p.level, p)); }
const copiesOf = piece => 3 ** ((piece?.star || 1) - 1);

// ---------------------------------------------------------------- players
function newPlayer(seat, name, ai){
  return {seat, name, ai, lot:uid() + uid(), locked:false, streak:0, income:null, actionVersion:0, training:{}, augments:[], augmentChoices:[], augmentTraitChoices:[], anvils:0, anvilChoices:[], interestCap:null,
    hp:E.startHp, gold:E.startGold, level:E.startLevel, xp:0, xpHalf:0, board:Array(E.boardWidth * E.boardRows).fill(null), bench:Array(E.benchSlots).fill(null),
    shop:Array(E.shopSlots).fill(null), items:[], ready:false, wins:0, place:null, mergeSeq:0, mergeEvents:[], lastWin:false, incomeHalf:0,
    lootOrbs:[], lastResult:null, pendingCopies:[], seasonState:{}, token:uid() + uid()};
}
const piece = id => ({id, uid:uid(), star:1, items:[]});
// Pity weighting: each component's weight grows every time it is NOT drawn and resets when it is.
// Symmetric, so every component still averages 1/8 overall; long droughts become unlikely.
const PITY_STEP = 1;
function drawComponent(owner){
  const w = owner.compWeights ??= Object.fromEntries(components.map(c => [c, 1]));
  let roll = Math.random() * components.reduce((n, c) => n + w[c], 0), chosen = components.at(-1);
  for(const c of components){ if((roll -= w[c]) < 0){ chosen = c; break; } }
  for(const c of components) w[c] = c === chosen ? 1 : w[c] + PITY_STEP;
  return chosen;
}
const boardCount = p => p.board.filter(u => u && !u.obj).length; // season objects (e.g. 5세대 나무줄기) take no slot
function mergeAll(room, p){
  const ids = new Set([...p.board, ...p.bench].filter(u => u && !u.obj).map(u => u.id));
  for(const id of ids) mergeCopies(p, id, components, (a, b) => recipe(a, b).name, (keep, receipt) => onUpgrade(room, p, keep, receipt));
  p.bench.length = E.benchSlots;
  for(let i = 0; i < E.benchSlots; i++) if(p.bench[i] === undefined) p.bench[i] = null;
}
// Season hooks outside combat. api gives the season what it needs to touch the game safely.
function seasonApi(room){ return {room, units, allUnits:[...byId.values()], getTraitCounts, traitTable, pick, piece, uid, stage:room.stageInfo, E, sellPiece:u => sellPiece(room, u), unitOf, components, recipes, saleValue, byId}; }
function syncSeason(room, p){ syncEevee(p); season.syncPlayer?.({...seasonApi(room), p}); }
function onUpgrade(room, p, keep, receipt){
  p.mergeSeq++;
  p.mergeEvents.push({...receipt, seq:p.mergeSeq});
  if(p.mergeEvents.length > 12) p.mergeEvents.shift();
  season.onUpgrade?.({room, p, keep, units, getTraitCounts, pick, piece});
}
function sellPiece(room, unit){ if(unit && !unit.obj) room.pool[unit.id] = (room.pool[unit.id] || 0) + copiesOf(unit); }
// Copies bought during combat join the roster once the fight is over.
function settleCopies(room, p){
  if(p.pendingCopies?.length){ p.bench.push(...p.pendingCopies); p.pendingCopies = []; }
  const ids = new Set([...p.board, ...p.bench].filter(u => u && !u.obj).map(u => u.id));
  for(const id of ids) mergeCopies(p, id, components, (a, b) => recipe(a, b).name, (keep, receipt) => onUpgrade(room, p, keep, receipt));
  const rest = p.bench.filter(Boolean);
  p.bench = Array(E.benchSlots).fill(null);
  rest.forEach((u, i) => { if(i < E.benchSlots) p.bench[i] = u; else { sellPiece(room, u); p.gold += saleValue(byId.get(u.id).cost, u.star); p.items.push(...u.items); } });
}

// ---------------------------------------------------------------- rooms
function code6(){ const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s; do{ s = Array.from({length:6}, () => A[rnd(A.length)]).join(''); }while(rooms.has(s)); return s; }
function createRoom(name, isPrivate){
  const room = {code:code6(), private:!!isPrivate, phase:'lobby', round:0, revision:0, deadline:isPrivate ? null : Date.now() + 2500,
    players:[newPlayer(0, name, false)], pool:initPool(), battles:[], encounter:null, pairs:new Map(), pvpIndex:0, requests:new Map(), rank:[0], lastOpp:new Map()};
  rooms.set(room.code, room);
  return room;
}
const bump = room => { room.revision++; };
function startGame(room){
  const used = new Set(room.players.map(p => p.name));
  const names = shuffle(AI_NAMES).filter(n => !used.has(n));
  while(room.players.length < E.players) room.players.push(newPlayer(room.players.length, names.shift(), true));
  for(const p of room.players){
    // Opening kit: one component. The 1-1 carousel provides the first Pokémon.
    p.items.push(drawComponent(p));
    p.openingComponentDrop = true;
  }
  updateRank(room);
  beginRound(room, 1);
}
function beginRound(room, round){
  room.round = round; room.phase = 'prep';
  const s = stageOf(round);
  room.stageInfo = s;
  room.encounter = s.kind === 'wild' ? makeEncounter(round) : null;
  room.battles = []; room.battleBySeat = new Map();
  const alive = room.players.filter(p => p.hp > 0);
  for(const p of room.players){
    p.ready = p.hp <= 0;
    if(p.hp <= 0) continue;
    // Carousel rounds: no auto-refresh (the shop can't be used while picking), so the current shop carries over.
    // 1-1 opening carousel rolls the first shop, and 1-2 keeps it so the units seen during the carousel can be bought.
    if(round === 1) rollShop(room, p);
    else if(round === 2 || s.kind === 'supply'){}
    else if(p.locked) p.locked = false; else rollShop(room, p);
    if(AUGMENT_ROUNDS.includes(round) && p.lastAugmentRound !== round){ p.lastAugmentRound = round; p.augmentChoices = ['anvil', 'gold', 'trait']; }
    refillAnvil(p);
  }
  room.pairs = s.kind === 'pvp' ? pairUp(room, alive) : new Map();
  room.carousel = s.kind === 'opening' || s.kind === 'supply' ? makeCarousel(room, alive) : null;
  room.deadline = Date.now() + (room.carousel ? room.carousel.duration : prepMsFor(s.kind));
  bump(room);
  for(const p of alive) if(p.ai) aiPrep(room, p);
  for(const p of room.players) syncSeason(room, p);
}
function pairUp(room, alive){
  const seats = alive.map(p => p.seat), pairs = new Map();
  let order;
  if(seats.length === 4){
    const table = [[[0,1],[2,3]], [[0,2],[1,3]], [[0,3],[1,2]]][room.pvpIndex % 3];
    order = table.map(([a, b]) => [seats[a], seats[b]]);
  } else {
    let best = null;
    for(let t = 0; t < 12; t++){
      const s = shuffle(seats), pairsTry = [];
      for(let i = 0; i + 1 < s.length; i += 2) pairsTry.push([s[i], s[i + 1]]);
      const repeats = pairsTry.filter(([a, b]) => room.lastOpp.get(a) === b).length;
      if(!best || repeats < best.repeats) best = {pairsTry, odd:s.length % 2 ? s.at(-1) : null, repeats};
    }
    order = best.pairsTry;
    if(best.odd != null){
      const others = seats.filter(x => x !== best.odd);
      if(others.length) pairs.set(best.odd, {opp:pick(others), ghost:true});
    }
  }
  room.pvpIndex++;
  for(const [a, b] of order){ pairs.set(a, {opp:b, ghost:false}); pairs.set(b, {opp:a, ghost:false}); room.lastOpp.set(a, b); room.lastOpp.set(b, a); }
  return pairs;
}

// ---------------------------------------------------------------- augments (2-1, 3-2, 4-2)
const AUGMENT_ROUNDS = [5, 13, 20];
const UNIQUE = new Set(traits.filter(t => t.thresholds.length === 1 && t.thresholds[0] === 1).map(t => t.name));
function refillAnvil(p){
  if(p.anvils > 0 && !p.anvilChoices?.length){ const out = []; while(out.length < 3){ const c = drawComponent(p); if(!out.includes(c)) out.push(c); } p.anvilChoices = out; }
}
function activeTraits(p){
  const counts = getTraitCounts(p.board, p.training);
  return Object.entries(counts).filter(([t]) => !UNIQUE.has(t)).map(([t, n]) => ({t, n, level:(traits.find(x => x.name === t)?.thresholds || []).filter(x => x <= n).length}));
}
function chooseAugment(p, choice){
  if(!p.augmentChoices?.includes(choice)) fail('선택할 수 없는 증강입니다.');
  p.augmentChoices = [];
  if(choice === 'anvil'){ p.anvils += 2; refillAnvil(p); }
  else if(choice === 'gold'){ p.gold += 10; p.interestCap = (p.interestCap ?? E.interestCap) + 1; }
  else if(choice === 'trait'){
    const all = activeTraits(p), on = all.filter(x => x.level > 0), rest = all.filter(x => x.level === 0).sort((a, b) => b.n - a.n);
    const pool = shuffle(on).slice(0, 2);
    while(pool.length < 2 && rest.length) pool.push(rest.shift());
    if(!pool.length){ p.gold += 10; p.interestCap = (p.interestCap ?? E.interestCap) + 1; choice = 'gold'; }
    else p.augmentTraitChoices = pool.map(x => x.t);
  }
  p.augments.push(choice);
}
function chooseAugmentTrait(p, t){
  if(!p.augmentTraitChoices?.includes(t)) fail('선택할 수 없는 시너지입니다.');
  p.training = {...p.training, [t]:(p.training?.[t] || 0) + 1};
  p.augmentTraitChoices = [];
}
function openAnvil(p, item){
  if(!p.anvilChoices?.includes(item)) fail('모루에서 고를 수 없는 재료입니다.');
  p.items.push(item); p.anvils--; p.anvilChoices = []; refillAnvil(p);
}

// ---------------------------------------------------------------- carousel
// Shared pick: Pokémon each holding an item. Lowest HP picks first (1-1: everyone at once).
function makeCarousel(room, alive){
  const s = room.stageInfo, n = alive.length + 2, start = Date.now();
  const maxCost = s.stage === 1 ? 1 : Math.min(5, s.stage), minCost = Math.max(1, maxCost - 2);
  const options = [];
  for(let i = 0; i < n; i++){
    const choices = units.filter(u => u.cost >= minCost && u.cost <= maxCost && room.pool[u.id] > 0 && !options.some(o => o.id === u.id));
    const u = choices.length ? pick(choices) : null; if(!u) continue;
    room.pool[u.id]--;
    const item = s.stage >= 4 && Math.random() < .6 ? pick(finished) : drawComponent(room);
    options.push({id:u.id, item, takenBy:null});
  }
  const order = alive.slice().sort((a, b) => a.hp - b.hp || Math.random() - .5);
  const gap = s.kind === 'opening' ? 0 : 2600, first = 2200;
  const unlock = {}; order.forEach((p, i) => { unlock[p.seat] = start + first + i * gap; });
  const last = Math.max(...Object.values(unlock));
  return {options, unlock, order:order.map(p => p.seat), picked:{}, duration:Math.max(prepMsFor(s.kind), last - start + 7000)};
}
function carouselPick(room, p, index, auto = false){
  const c = room.carousel;
  if(!c) fail('지금은 회전초밥 시간이 아닙니다.');
  if(c.picked[p.seat] != null) fail('이미 포켓몬을 골랐습니다.');
  if(!auto && c.unlock[p.seat] > Date.now()) fail('아직 차례가 아닙니다.', 425, {retryAt:c.unlock[p.seat]});
  const o = c.options[index];
  if(!o || o.takenBy != null) fail('이미 다른 트레이너가 데려간 포켓몬입니다.');
  const free = p.bench.indexOf(null);
  if(free < 0 && !auto) fail('대기석에 빈자리가 필요합니다.');
  o.takenBy = p.seat; c.picked[p.seat] = index;
  if(free >= 0){ p.bench[free] = piece(o.id); mergeAll(room, p); }
  else p.gold += byId.get(o.id).cost;
  p.items.push(o.item);
  if(Object.keys(c.picked).length >= room.players.filter(q => q.hp > 0).length) room.deadline = Math.min(room.deadline, Date.now() + 1800);
}
function carouselValue(room, p, o){ return offerScore(room, p, o.id) + (finished.includes(o.item) ? 6 : 2) + byId.get(o.id).cost; }
function finishCarousel(room){
  const c = room.carousel; if(!c) return;
  for(const seat of c.order){
    const p = room.players[seat]; if(p.hp <= 0 || c.picked[seat] != null) continue;
    const open = c.options.map((o, i) => ({o, i})).filter(x => x.o.takenBy == null).sort((a, b) => carouselValue(room, p, b.o) - carouselValue(room, p, a.o));
    if(open.length) carouselPick(room, p, open[0].i, true);
  }
  for(const o of c.options) if(o.takenBy == null) room.pool[o.id]++;
  room.carousel = null;
}
// Fill empty slots up to the level limit before a fight (strongest bench pieces first).
function autoPlace(p){
  const free = () => { const front = [3, 2, 4, 1, 5, 0, 6, 10, 9, 11, 8, 12], back = [24, 23, 25, 22, 26, 17, 16, 18, 21, 27]; return {front:front.find(i => !p.board[i]), back:back.find(i => !p.board[i]), any:p.board.findIndex(v => !v)}; };
  while(boardCount(p) < p.level){
    const options = p.bench.map((u, i) => ({u, i})).filter(x => x.u).sort((a, b) => power(b.u) - power(a.u));
    if(!options.length) break;
    const {u, i} = options[0], f = free(), melee = unitOf(u).traits && /탱커|전사|암살자/.test(byId.get(u.id).role);
    const at = (melee ? f.front : f.back) ?? f.any;
    if(at == null || at < 0) break;
    p.board[at] = u; p.bench[i] = null; u.placed = p.placeSeq = (p.placeSeq || 0) + 1;
  }
}

// Each creep carries part of the reward and drops it where and when it is knocked out.
// Creeps still standing at the end (a lost fight) drop theirs when the fight ends.
function dropCreepLoot(room, p, b, enc){
  const round = room.round, deaths = deathTimes(b), last = lastFrame(b);
  const creeps = enc.units.map(u => 'wild-' + u.pos);
  const loot = [];
  for(let i = 0; i < enc.items; i++) loot.push({kind:'item', item:drawComponent(p)});
  const goldParts = Math.min(creeps.length, enc.gold);
  for(let i = 0; i < goldParts; i++) loot.push({kind:'gold', amount:Math.floor(enc.gold / goldParts) + (i < enc.gold % goldParts ? 1 : 0)});
  loot.push({kind:'item', item:pick(TOOLS)});
  const order = shuffle(creeps);
  loot.forEach((drop, i) => {
    const uidC = order[i % order.length], d = deaths.get(uidC), alive = last?.units.find(u => u.uid === uidC);
    const at = d ? b.started + wallTimeAt(b.clock, d.time) + 250 : b.ends - 300;
    const x = d?.x ?? alive?.x ?? 3, y = d?.y ?? alive?.y ?? 2;
    p.lootOrbs.push({round, x, y, availableAt:Math.round(at), id:round + '-' + i + '-' + drop.kind + '-' + uid(), ...drop});
  });
}

// ---------------------------------------------------------------- combat
// The board as it fights: the season may annotate pieces (persistent stacks, object health, ...).
function battleBoard(room, p){ return season.decorateBoard?.({...seasonApi(room), p, board:clone(p.board)}) ?? p.board; }
function makeBattle(room, seats, boardA, boardB, trainA, trainB, extra = {}){
  const seed = rnd(2 ** 30);
  const sim = fight(clone(boardA), clone(boardB), seed, [trainA || {}, trainB || {}]);
  const end = replayEnd(sim.frames);
  const durationMs = Math.round(Math.min(E.maxCombatMs, Math.max(E.minCombatMs, end / E.playbackRate * 1000)));
  const started = Date.now() + 250;
  return {...sim, seats, started, lootVersion:2, ends:started + durationMs, durationMs, clock:[{ms:0, t:0}, {ms:durationMs, t:end}], ...extra};
}
function beginCombat(room){
  const s = room.stageInfo;
  finishCarousel(room);
  // Leftover choices are claimed automatically so nothing is lost.
  for(const p of room.players){
    if(p.hp <= 0) continue;
    autoPlace(p);
    syncSeason(room, p);
    // Unanswered augment prompts resolve to their first option; anvils stay until opened.
    if(p.augmentChoices?.length) chooseAugment(p, p.augmentChoices.includes('gold') ? 'gold' : p.augmentChoices[0]);
    if(p.augmentTraitChoices?.length) chooseAugmentTrait(p, p.augmentTraitChoices[0]);
    collectOrbs(p, true);
  }
  if(s.kind === 'opening' || s.kind === 'supply'){ settle(room); return; }
  room.phase = 'combat';
  const alive = room.players.filter(p => p.hp > 0);
  room.battles = []; room.battleBySeat = new Map();
  if(s.kind === 'wild'){
    const enc = room.encounter, foe = Array(28).fill(null);
    for(const u of enc.units) foe[u.pos] = {id:u.id, star:u.star, uid:'wild-' + u.pos, items:[]};
    for(const p of alive){
      const b = makeBattle(room, [p.seat, -1], battleBoard(room, p), foe, p.training, {}, {npcName:enc.name});
      b.key = room.code + ':' + room.round + ':' + p.seat; room.battles.push(b); room.battleBySeat.set(p.seat, b);
      dropCreepLoot(room, p, b, enc);
    }
  } else {
    const done = new Set();
    for(const p of alive){
      const m = room.pairs.get(p.seat); if(!m || done.has(p.seat)) continue;
      const q = room.players[m.opp];
      const b = makeBattle(room, [p.seat, q.seat], battleBoard(room, p), battleBoard(room, q), p.training, q.training, {ghost:m.ghost});
      b.key = room.code + ':' + room.round + ':' + p.seat;
      room.battles.push(b); room.battleBySeat.set(p.seat, b); done.add(p.seat);
      if(!m.ghost){ room.battleBySeat.set(q.seat, b); done.add(q.seat); }
    }
    for(const p of alive) if(!room.battleBySeat.has(p.seat)){ // no partner (should not happen): free win
      p.lastResult = {round:room.round, kind:'pvp', outcome:'win', opponent:'', damage:0, dealt:0};
    }
  }
  room.deadline = Math.max(Date.now() + 1500, ...room.battles.map(b => b.ends)) + 600;
  bump(room);
}
const lastFrame = b => b.frames.at(-1);
function survivorsOf(b, side){ return (lastFrame(b)?.units || []).filter(u => u.side === side && u.hp > 0 && !u.obj); }
function deathTimes(b){
  const out = new Map();
  for(const f of b.frames) for(const u of f.units) if(u.hp <= 0 && !out.has(u.uid)) out.set(u.uid, {time:f.time, x:u.x, y:u.y, side:u.side});
  return out;
}
function settle(room){
  const s = room.stageInfo, round = room.round;
  if(room.phase === 'combat'){
    for(const b of room.battles){
      const [a, c] = b.seats, A = room.players[a];
      if(c === -1){
        const enc = room.encounter, foes = survivorsOf(b, 1), total = enc.units.length, defeated = total - foes.length;
        const clear = foes.length === 0;
        const damage = clear ? 0 : stageDamage(s.stage) + foes.length;
        A.hp = Math.max(0, A.hp - damage);
        A.lastResult = {round, kind:'wild', outcome:clear ? 'clear' : 'fail', defeated, total, opponent:enc.name, damage, dealt:0};
        A.lastWild = {round, name:enc.name, won:clear};
        season.afterCombat?.({...seasonApi(room), p:A, foe:null, battle:b, side:0, won:clear, lost:!clear});
        continue;
      }
      const C = room.players[c], ghost = !!b.ghost;
      const sides = [A, C], winner = b.winner;
      for(const side of [0, 1]){
        const me = sides[side], foe = sides[1 - side];
        if(side === 1 && ghost) continue;
        // TFT: a draw is a loss for both sides.
        const won = winner === side, draw = winner === -1, lost = winner === 1 - side || draw;
        const foeAlive = survivorsOf(b, 1 - side), mineAlive = survivorsOf(b, side);
        const damage = lost ? stageDamage(s.stage) + foeAlive.length : 0;
        const dealt = won || draw ? stageDamage(s.stage) + mineAlive.length : 0;
        me.hp = Math.max(0, me.hp - damage);
        me.lastWin = won; if(won) me.wins++;
        me.streak = won ? Math.max(1, me.streak + 1) : lost ? Math.min(-1, me.streak - 1) : 0;
        me.lastResult = {round, kind:'pvp', outcome:won ? 'win' : draw ? 'draw' : 'loss', opponent:foe.name + (ghost && side === 0 ? ' (분신)' : ''), damage, dealt};
        season.afterCombat?.({...seasonApi(room), p:me, foe, battle:b, side, won, lost});
      }
    }
  }
  // Income, passive XP, deferred copies.
  const pvp = s.kind === 'pvp';
  for(const p of room.players){
    if(p.hp <= 0) continue;
    const inc = roundIncome(p, round, pvp);
    p.income = inc; p.gold += inc.total; p.incomeHalf = inc.carry;
    if(!pvp) p.lastWin = false;
    grantXp(p, E.passiveXp);
    settleCopies(room, p);
  }
  eliminate(room);
  if(room.phase === 'ended') return;
  if(round >= E.maxRounds){ finish(room); return; }
  beginRound(room, round + 1);
}
// Final roster for the standings screen: the board as it stood when the player was knocked out / won.
function snapshotFinal(room, p){ p.final = {round:room.round, level:p.level, board:p.board.filter(u => u && !u.obj).map(u => ({id:u.id, form:u.form, star:u.star, items:[...(u.items || [])]}))}; }
function eliminate(room){
  const dead = room.players.filter(p => p.hp <= 0 && p.place == null);
  const alive = room.players.filter(p => p.hp > 0);
  dead.sort((a, b) => a.hp - b.hp);
  let place = alive.length + dead.length;
  for(const p of dead){
    snapshotFinal(room, p);
    p.place = place--;
    for(const u of [...p.board, ...p.bench]) sellPiece(room, u);
    returnShop(room, p);
  }
  updateRank(room);
  if(alive.length <= 1) finish(room);
}
function updateRank(room){
  room.rank = room.players.slice().sort((a, b) => (a.place ?? 0) - (b.place ?? 0) || b.hp - a.hp || a.seat - b.seat).map(p => p.seat);
}
function finish(room){
  const alive = room.players.filter(p => p.hp > 0).sort((a, b) => b.hp - a.hp);
  alive.forEach((p, i) => { p.place = i + 1; snapshotFinal(room, p); });
  room.phase = 'ended'; room.deadline = null;
  updateRank(room); bump(room);
}
function collectOrbs(p, all = false){
  const now = Date.now();
  p.lootOrbs = p.lootOrbs.filter(o => {
    if(!all && o.availableAt > now) return true;
    if(o.kind === 'gold') p.gold += o.amount; else p.items.push(o.item);
    return false;
  });
}

// ---------------------------------------------------------------- clock
function advance(room){
  const now = Date.now();
  if(room.phase === 'lobby'){ if(!room.private && room.deadline && now >= room.deadline) startGame(room); return; }
  if(room.phase === 'prep'){
    const c = room.carousel;
    if(c){
      for(const p of room.players){
        if(!p.ai || p.hp <= 0 || c.picked[p.seat] != null || c.unlock[p.seat] > now - 600) continue;
        const open = c.options.map((o, i) => ({o, i})).filter(x => x.o.takenBy == null).sort((a, b) => carouselValue(room, p, b.o) - carouselValue(room, p, a.o));
        if(open.length){ try{ if(p.bench.indexOf(null) < 0) trimBench(room, p, 8); carouselPick(room, p, open[0].i, true); bump(room); }catch(e){} }
      }
    }
    const humans = room.players.filter(p => !p.ai && p.hp > 0);
    const carouselDone = !c || Object.keys(c.picked).length >= room.players.filter(q => q.hp > 0).length;
    if(now >= room.deadline || (carouselDone && humans.length && humans.every(p => p.ready)) || (!humans.length && carouselDone)) beginCombat(room);
    return;
  }
  if(room.phase === 'combat' && now >= room.deadline) settle(room);
}
setInterval(() => { for(const room of rooms.values()) try{ advance(room); }catch(e){ console.error(e); } }, 200);

// ---------------------------------------------------------------- view
function publicPlayer(room, p, viewer){
  const out = {...p};
  delete out.token; delete out.xpHalf; delete out.compWeights; delete out.aiStats;
  out.xpNext = E.xpCost[p.level] || 0;
  out.interest = interest(p.gold, p.interestCap);
  Object.assign(out, oddsFor(room, p.level));
  out.shopPool = p.shop.map(id => {
    if(!id) return null;
    const owned = [...p.board, ...p.bench, ...(p.pendingCopies || [])].filter(u => u?.id === id);
    return {id, remaining:room.pool[id], owned:owned.length, upgrade:owned.filter(u => u.star === 1).length % 3 === 2};
  });
  out.pendingStars = room.phase === 'combat' ? pendingStarUpgrades(p) : [];
  return clone(out);
}
function stageView(room, seat){
  if(!room.stageInfo) return null;
  const s = room.stageInfo, m = room.pairs.get(seat);
  const name = s.kind === 'wild' ? room.encounter?.name : s.kind === 'pvp' ? '트레이너 대전' : s.kind === 'supply' ? '회전초밥' : '첫 회전초밥';
  const upcoming = [1, 2, 3, 4].map(i => { const n = stageOf(room.round + i); return {kind:n.kind, label:label(n), stage:n.stage, step:n.step}; });
  return {ghost:!!m?.ghost, kind:s.kind, label:label(s), name, opponentSeat:m ? m.opp : null, prepMs:room.carousel ? room.carousel.duration : prepMsFor(s.kind), stage:s.stage, step:s.step, upcoming};
}
function view(room, me, watchSeat = me, knownBattleKey){
  const seat = room.players.some(p => p.seat === watchSeat) ? watchSeat : me;
  const battle = room.phase === 'combat' ? room.battleBySeat?.get(seat) || null : null;
  const same = !!battle && knownBattleKey === battle.key;
  const enc = room.encounter ? {name:room.encounter.name, reward:room.encounter.reward, units:clone(room.encounter.units)} : null;
  return {battle:same ? null : battle ? clone(battle) : null, battleKey:battle?.key || null, code:room.code, deadline:room.deadline, economy:E,
    encounter:enc, me, phase:room.phase, players:room.players.map(p => publicPlayer(room, p, me)), private:room.private,
    carousel:room.carousel ? {options:clone(room.carousel.options), order:room.carousel.order.map(s => ({seat:s, at:room.carousel.unlock[s]})), unlockAt:room.carousel.unlock[me] ?? null, picked:room.carousel.picked[me] ?? null} : null,
    rank:room.rank, revision:room.revision, round:room.round, sameBattle:same, serverTime:Date.now(), stage:stageView(room, seat), watchSeat:seat};
}

// ---------------------------------------------------------------- actions
function seatFor(room, token){ const p = room.players.find(q => q.token === token); if(!p) fail('접속 정보가 만료되었습니다.', 403); return p; }
function findRoom(code){ const room = rooms.get(String(code || '').toUpperCase()); if(!room) fail('방을 찾지 못했습니다.', 404); return room; }
const trading = new Set(['buy', 'xp', 'lock', 'reroll']);
function act(room, p, d){
  const a = d.action, prep = room.phase === 'prep', combat = room.phase === 'combat';
  if(a === 'leave'){
    if(room.phase === 'lobby'){ room.players = room.players.filter(q => q !== p); room.players.forEach((q, i) => { q.seat = i; }); if(!room.players.length) rooms.delete(room.code); }
    else { p.ai = true; p.ready = true; p.token = uid(); }
    bump(room); return;
  }
  if(a === 'start'){
    if(room.phase !== 'lobby') fail('이미 시작된 경기입니다.');
    if(p.seat !== 0) fail('방장만 시작할 수 있습니다.');
    startGame(room); return;
  }
  if(room.phase === 'ended' || room.phase === 'lobby') fail('경기가 진행 중이 아닙니다.');
  if(p.hp <= 0) fail('탈락한 트레이너입니다.');
  const live = prep && !p.ready;
  if(trading.has(a) && !(live || combat)) fail('지금은 상점을 사용할 수 없습니다.');
  if(a !== 'pickup' && (d.round !== room.round || d.phase !== room.phase)) fail('라운드가 바뀌었습니다. 다시 시도하세요.', 409);
  switch(a){
    case 'buy': {
      const id = p.shop[d.slot], u = byId.get(id);
      if(!u) fail('이미 구매했거나 갱신 중인 상점 칸입니다.');
      if(d.expectedId && d.expectedId !== id) fail('상점이 갱신되었습니다. 다시 선택하세요.');
      if(p.gold < u.cost) fail('골드가 부족합니다.');
      placePurchase(p, piece(id), combat);
      p.gold -= u.cost; p.shop[d.slot] = null;
      if(!combat) mergeAll(room, p);
      break;
    }
    case 'sell': {
      if(!(live || (combat && d.from === 'bench'))) fail('전투 중에는 대기석의 포켓몬만 판매할 수 있습니다.');
      const sold = applyRosterAction(p, d); sellPiece(room, sold);
      break;
    }
    case 'move': if(!live) fail('전투 중에는 배치를 변경할 수 없습니다.'); applyRosterAction(p, d); break;
    case 'carousel': if(!prep) fail('지금은 회전초밥 시간이 아닙니다.'); carouselPick(room, p, d.index); break;
    case 'equip': case 'combine': {
      if(!(live || combat)) fail('지금은 아이템을 사용할 수 없습니다.');
      const tool = a === 'equip' ? p.items[d.item] : null;
      if(tool === '재조합기'){
        const u = p[d.from]?.[d.slot]; if(!u || u.obj) fail('포켓몬을 선택하세요.'); if(!u.items.length) fail('장착한 아이템이 없습니다.');
        p.items.splice(d.item, 1);
        // Same type in, same type out: components become other components, finished items other finished items.
        p.items.push(...u.items.map(n => components.includes(n) ? pick(components.filter(c => c !== n)) : pick(finished.filter(c => c !== n))));
        u.items = [];
        break;
      }
      applyRosterAction(p, d); break;
    }
    case 'reroll': if(p.gold < E.rerollFee) fail('골드가 부족합니다.'); p.gold -= E.rerollFee; rollShop(room, p); p.locked = false; break;
    case 'xp': if(p.level >= E.maxLevel || p.gold < E.xpFee) fail('경험치를 구매할 수 없습니다.'); p.gold -= E.xpFee; grantXp(p, E.xpBuy); break;
    case 'lock': p.locked = !p.locked; break;
    case 'ready': if(!prep) fail('준비 단계가 아닙니다.'); p.ready = !p.ready; break;
    case 'augment': if(!prep) fail('준비 단계에서만 증강을 고를 수 있습니다.'); chooseAugment(p, d.choice); break;
    case 'augmentTrait': if(!prep) fail('준비 단계에서만 고를 수 있습니다.'); chooseAugmentTrait(p, d.choice); break;
    case 'anvil': if(!(prep || combat)) fail('지금은 모루를 열 수 없습니다.'); openAnvil(p, d.choice); break;
    case 'pickup': {
      const orb = p.lootOrbs.find(o => o.id === d.orbId);
      if(!orb) fail('이미 획득한 구슬입니다.');
      if(orb.availableAt > Date.now()) fail('아직 구슬을 얻을 수 없습니다.', 425, {retryAt:orb.availableAt});
      if(orb.kind === 'gold') p.gold += orb.amount; else p.items.push(orb.item);
      p.lootOrbs = p.lootOrbs.filter(o => o !== orb);
      p.lastPickup = {id:orb.id, kind:orb.kind, amount:orb.amount, item:orb.item};
      break;
    }
    default: fail('알 수 없는 요청입니다.');
  }
  p.actionVersion++;
  bump(room);
}

// ---------------------------------------------------------------- AI
// Each AI picks a plan at the start (standard / fast 8 / low-cost reroll) and plays the
// usual auto-chess fundamentals: interest breakpoints, level timing, rolling for
// upgrades, building toward two main traits, role-appropriate items.
const TANK_ITEMS = ['기합의띠','방진고글','빛이끼','울퉁불퉁멧','약점보험','돌격조끼','검은우산','큰뿌리','검은오물','풍선','클리어참','반짝가루'];
const AP_ITEMS = ['박식안경','속임수주사위','구애안경','초점렌즈','생명의구슬','파워풀허브','구근','왕의징표석','심해의비늘','은밀망토','구애스카프','허탕보험'];
const AD_ITEMS = ['힘의머리띠','펀치글러브','예리한손톱','구애머리띠','생명의구슬','조개껍질방울','달인의띠','충전지','선제공격손톱','예리한이빨','화염구슬','통굽부츠','주눅구슬','허탕보험'];
const roleOf = id => { const r = byId.get(id).role; return /탱커/.test(r) ? 'tank' : /특수공격/.test(r) ? 'ap' : 'ad'; };
// AI version of the player being planned for (1 legacy, 2 first rework, 3 current). Set at the top of aiPrep.
let CUR_V = 5, CUR_STAGE = 1, CUR_GOAL = [];
// Tuned in mixed-lobby tests: level one step faster from stage 3, and roll to 20g at 3-2+ on level 7 when at 40 HP or less.
const aiKnobs = () => ({...(CUR_V >= 4 ? {roll7:40} : CUR_V >= 3 ? {lvUp:1, roll7:40} : {}), ...(globalThis.__AIK?.[CUR_V] || {})});
const power = u => CUR_V >= 3
  ? (unitPower[unitId(u)]?.[u.star - 1] ?? 2) * (1 + .22 * u.items.length)
  : (byId.get(u.id).cost + 1) * [1, 2.3, 5.2][u.star - 1] + u.items.length * 1.6;
const traitTable = new Map(traits.map(t => [t.name, t.thresholds]));
function traitScore(list, training){
  const counts = getTraitCounts(list, training);
  let score = 0;
  for(const [name, n] of Object.entries(counts)){
    const th = traitTable.get(name) || [];
    const level = th.filter(x => x <= n).length;
    const prev = th[level - 1] || 0, next = th[level];
    score += level * 3 + (next ? (n - prev) / (next - prev) * 1.8 : 0);
  }
  return score;
}
// v5 planning score: a unique 1-unit trait (legendary signature) is already part of that unit's power,
// so it adds almost nothing on its own; partial progress only counts for traits that are on or planned.
// This stops "one lonely legendary for its own trait" boards and favours building real synergies.
function aiTraitScore(list, training, goal = CUR_GOAL){
  if(CUR_V < 5) return traitScore(list, training);
  const counts = getTraitCounts(list, training);
  let score = 0;
  for(const [name, n] of Object.entries(counts)){
    const th = traitTable.get(name) || [];
    const level = th.filter(x => x <= n).length;
    if(th.length === 1 && th[0] === 1){ score += level * .4; continue; }
    const prev = th[level - 1] || 0, next = th[level];
    score += level * 3 + (next ? (n - prev) / (next - prev) * (level > 0 || goal.includes(name) ? 1.8 : .5) : 0);
  }
  return score;
}
// v5: does this unit share a real (non-unique) synergy that is active in the lineup or planned?
function connected(list, u, goal = CUR_GOAL, training){
  const counts = getTraitCounts(list, training);
  return unitOf(u).traits.some(t => { const th = traitTable.get(t) || []; if(th.length === 1 && th[0] === 1) return false; return goal.includes(t) || (counts[t] || 0) >= th[0]; });
}
// 리롤 목표(롤체 리롤 운영): 1·2코 중 '이미 가진 장수'가 많고 풀에 9장을 채울 만큼 남은 기물.
// 목표 시너지에 들면 가산. 3-1(1코)·3-2(2코)에 굳히고, 그 뒤에는 풀이 막힐 때만 바꿉니다.
function ownedCopies(p, id){ return [...p.board, ...p.bench].filter(u => u && u.id === id).reduce((n, u) => n + copiesOf(u), 0); }
function rerollPick(room, p){
  const goal = p.goal || [];
  return units.filter(u => u.cost <= 2).map(u => {
    const have = ownedCopies(p, u.id), left = room.pool[u.id] || 0;
    if(have >= 9 || have + left < 9) return null;
    // 롤체처럼 주 캐리는 아이템을 들 딜러(탱커가 아닌 기물)를 우선합니다.
    const v = have * 3 + (goal.some(t => u.traits.includes(t)) ? 5 : 0) + (unitPower[u.id]?.[2] ?? 6) * .6 - (u.cost === 2 ? .5 : 0) + (roleOf(u.id) === 'tank' ? -6 : 3);
    return {id:u.id, cost:u.cost, v};
  }).filter(Boolean).sort((a, b) => b.v - a.v);
}
function updateRerollTargets(room, p){
  if(p.plan !== 'reroll' || p.rerollDone) return;
  const s = room.stageInfo;
  const done = id => ownedCopies(p, id) >= 9;
  const blocked = id => !done(id) && ownedCopies(p, id) + (room.pool[id] || 0) < 9;
  const locked = p.rerollLocked && (p.rerollTargets || []).length;
  if(!locked || (p.rerollTargets || []).some(blocked)){
    const list = rerollPick(room, p).filter(x => !(p.rerollTargets || []).includes(x.id) || !blocked(x.id));
    const main = list[0];
    if(main){
      // 보조 목표는 이미 5장 이상 모아 쉽게 3성이 될 때만(롤체: '7장이면 슬로우롤로 충분')
      const second = list.find(x => x.id !== main.id && ownedCopies(p, x.id) >= 5 && x.cost <= main.cost + 1);
      p.rerollTargets = second ? [main.id, second.id] : [main.id];
      p.rerollCost = Math.max(...p.rerollTargets.map(id => byId.get(id).cost));
    }
  }
  if(s.stage >= 3 && s.step >= (p.rerollCost === 1 ? 1 : 2)) p.rerollLocked = true;
  // 목표를 다 맞추면(주 캐리 3성, 보조는 3성 또는 4-1 이후) 리롤 종료 → 레벨을 따라잡습니다.
  const t = p.rerollTargets || [];
  if(t.length && done(t[0]) && (t.length === 1 || done(t[1]) || s.stage >= 4)) p.rerollDone = true;
  // 못 맞췄으면 접는 시점: 1코는 4-2, 2코는 4-1에 마지막으로 굴린 뒤 다음 라운드부터 일반 운영
  if((p.rerollCost === 1 ? s.stage > 4 || (s.stage === 4 && s.step >= 3) : s.stage > 4 || (s.stage === 4 && s.step >= 2)) && !p.rerollDone) p.rerollDone = true;
}
// v4: standard TFT curve (4 @2-1, 5 @2-5, 6 @3-2, 7 @4-1, 8 @4-2, 9 @5-5).
// Win streak → level a round early to keep it; lose streak with healthy HP → hold
// levels and bank interest (avoid the "mushy middle"); reroll → stay low and slow roll.
function targetLevelV4(room, p){
  const s = room.stageInfo, st = s.stage, step = s.step;
  if(st === 1) return 0;
  let lv = st === 2 ? (step >= 5 ? 5 : 4) : st === 3 ? (step >= 2 ? 6 : 5) : st === 4 ? (step >= 2 ? 8 : 7) : st === 5 ? (step >= 5 ? 9 : 8) : (step >= 5 ? 10 : 9);
  const winning = p.streak >= 2, losing = p.streak <= -2 && p.hp > 30;
  if(winning && st === 3) lv = step >= 5 ? 7 : 6;
  if(losing && st <= 3) lv = st === 2 ? (step >= 7 ? 5 : 4) : (step >= 2 ? 6 : 5);
  // Behind on HP late in stage 3: go to 7 before an all-in roll (better 3/4-cost odds than rolling out at 6).
  if(p.hp <= 28 && st === 3 && step >= 5) lv = Math.max(lv, 7);
  if(p.plan === 'fast8' && st === 5) lv = Math.max(lv, step >= 2 ? 9 : 8);
  if(p.plan === 'reroll' && !p.rerollDone && st <= 4){
    // 롤체 리롤: 1코는 2단계·3-1을 4레벨로 버티고(3-1에 크게 굴림) 이후 5레벨에서 50 위로 슬로우롤.
    // 2코는 3-2에 6레벨을 찍고 6레벨에서 슬로우롤. 4-1까지 못 맞추면 크게 굴린 뒤 7로.
    if(p.rerollCost === 1) lv = Math.min(lv, st === 2 || (st === 3 && step === 1 && !p.rerollBig) ? 4 : 5);
    else lv = Math.min(lv, st === 2 ? 5 : st === 3 && step === 1 ? 5 : st === 4 && p.rerollBig ? 7 : 6);
  }
  if(p.hp <= 15) lv = Math.min(E.maxLevel, lv + 1);
  return Math.min(E.maxLevel, lv);
}
function targetLevel(room, p){
  if(CUR_V >= 4) return targetLevelV4(room, p);
  const s = room.stageInfo, plan = p.plan;
  // Stage-step → level (accelerated 4-player format).
  let lv = s.stage === 1 ? (s.step >= 3 ? 4 : 3) : s.stage === 2 ? (s.step >= 5 ? 6 : 5) : s.stage === 3 ? (s.step >= 2 ? 7 : 6) : s.stage === 4 ? (s.step >= 2 ? 8 : 7) : s.stage === 5 ? (s.step >= 2 ? 9 : 8) : (s.step >= 2 ? 10 : 9);
  if(plan === 'fast8' && (s.stage > 3 || (s.stage === 3 && s.step >= 5))) lv = Math.max(lv, s.stage >= 5 || (s.stage === 4 && s.step >= 5) ? 9 : 8);
  if(plan === 'reroll' && s.stage <= 3 && !p.rerollDone) lv = Math.min(lv, s.stage === 2 ? 5 : 6);
  if(p.hp <= 18) lv = Math.min(E.maxLevel, lv + 1);
  const up = aiKnobs().lvUp; if(up && s.stage >= 3) lv = Math.min(E.maxLevel, lv + up);
  return Math.min(E.maxLevel, lv);
}
const GOAL_TRAITS = traits.filter(t => t.thresholds[0] > 1 || t.thresholds.length > 1).map(t => t.name);
const members = t => units.filter(u => u.traits.includes(t));
function pickGoal(p){
  // Weighted by how many units carry the trait, so big families are common but every trait shows up.
  const pool = GOAL_TRAITS.flatMap(t => Array(Math.max(1, members(t).length - 1)).fill(t));
  const primary = pick(pool);
  // Secondary: a trait shared by the primary's units (natural pairings), else any other.
  const partners = members(primary).flatMap(u => u.traits).filter(t => t !== primary && GOAL_TRAITS.includes(t));
  const secondary = partners.length ? pick(partners) : pick(GOAL_TRAITS.filter(t => t !== primary));
  return [primary, secondary];
}
// Comp choice: owned power in the trait, how far its family can go, and how many contributors are left in the pool.
function compScore(room, p, t){
  const fam = members(t), th = traitTable.get(t) || [1];
  const owned = [...p.board, ...p.bench].filter(Boolean).filter(u => unitOf(u).traits.includes(t) || (u.id === EEVEE && fam.some(f => f.id === EEVEE)));
  const ownedPower = owned.reduce((n, u) => n + power(u), 0);
  const reach = th.filter(x => x <= fam.length + 1).length;            // breakpoints the family can hit (+1 for augments)
  const depth = reach / th.length, top = th[reach - 1] || 0;
  const supply = fam.reduce((n, u) => n + (room.pool[u.id] || 0), 0) / Math.max(1, fam.length);
  const avgCost = fam.reduce((n, u) => n + u.cost, 0) / Math.max(1, fam.length);
  if(CUR_V < 4) return ownedPower * 1.3 + depth * 8 + top * 1.5 + supply * .25 + avgCost * 1.2;
  // v4 scouting: rivals already going this line (their goal or the family units they hold)
  // make it contested — shared copies and the same top picks. Family size no longer dominates.
  let contest = 0;
  for(const q of room.players){
    if(q === p || q.hp <= 0) continue;
    if(q.goal?.[0] === t) contest += 9; else if(q.goal?.includes(t)) contest += 3.5;
    contest += [...q.board, ...q.bench].filter(Boolean).filter(u => fam.some(f => f.id === u.id)).length * 1.1;
  }
  const jitter = ((p.goalJitter ??= {})[t] ??= Math.random() * 4);   // stable per player, keeps lobbies varied
  return ownedPower * 1.5 + depth * 6 + Math.min(top, 4) * 1.2 + supply * .3 + avgCost * 1.6 - contest + jitter;
}
function chooseGoal(room, p){
  // Balance testing hook: commit to a random trait so every line gets played.
  if(globalThis.__randomGoals){ const primary = pick(GOAL_TRAITS), partners = members(primary).flatMap(u => u.traits).filter(t => t !== primary && GOAL_TRAITS.includes(t)); return [primary, partners.length ? pick(partners) : pick(GOAL_TRAITS.filter(t => t !== primary))]; }
  const ranked = GOAL_TRAITS.map(t => ({t, v:compScore(room, p, t)})).sort((a, b) => b.v - a.v);
  const primary = ranked[0].t;
  const partners = members(primary).flatMap(u => u.traits).filter(t => t !== primary && GOAL_TRAITS.includes(t));
  const second = ranked.find(x => x.t !== primary && partners.includes(x.t)) || ranked.find(x => x.t !== primary);
  return [primary, second.t];
}
// Late carry: a 3/4-cost (5-cost from stage 5) damage dealer inside the comp's traits that can
// take over the early carry's items — same damage type preferred so the items still fit.
function chooseLateCarry(room, p){
  const goal = p.goal || []; if(!goal.length) return null;
  const early = p.board.find(u => u && u.uid === p.carryUid), type = early ? roleOf(unitId(early)) : null;
  const maxCost = room.stageInfo.stage >= 5 ? 5 : 4;
  const cands = units.filter(u => u.cost >= 3 && u.cost <= maxCost && roleOf(u.id) !== 'tank' && u.traits.some(t => goal.includes(t)));
  let best = null;
  for(const u of cands){
    let v = (unitPower[u.id]?.[1] ?? 4) + (u.traits.filter(t => goal.includes(t)).length - 1) * 2 + (u.traits.includes(goal[0]) ? 1.5 : 0);
    if(type && roleOf(u.id) === type) v += 3;
    v += [...p.board, ...p.bench].filter(x => x && x.id === u.id).length * 2.5;
    for(const q of room.players) if(q !== p && q.hp > 0) v -= [...q.board, ...q.bench].filter(x => x && x.id === u.id).length * 1.5;
    if(!best || v > best.v) best = {id:u.id, v};
  }
  return best?.id || null;
}
// Hand the items over once the late carry is online (2★, or 1★ 4/5-cost at 8+) and at least
// close to the early carry: sell the early carry so its items return to the inventory.
function carryHandover(room, p){
  if(!p.lateCarry) return;
  const late = p.board.filter(u => u && u.id === p.lateCarry).sort((a, b) => b.star - a.star)[0];
  if(!late || late.uid === p.carryUid) return;
  const early = [...p.board, ...p.bench].find(u => u && u.uid === p.carryUid);
  const raw = u => unitPower[unitId(u)]?.[u.star - 1] ?? 2;
  const online = late.star >= 2 || (byId.get(late.id).cost >= 4 && p.level >= 8);
  if(!online || (early && raw(late) < raw(early) * .85)) return;
  if(early && early.items.length){
    const where = p.board.includes(early) ? p.board : p.bench, i = where.indexOf(early);
    const keepIt = early.star >= 3 || (raw(early) > raw(late) && (p.goal || []).some(t => unitOf(early).traits.includes(t)));
    const mi = p.items.indexOf('자석제거기');
    if(mi >= 0){ p.items.splice(mi, 1); p.items.push(...early.items); early.items = []; }
    else if(!keepIt){ sellPiece(room, early); p.gold += saleValue(byId.get(early.id).cost, early.star); p.items.push(...early.items); where[i] = null; }
    else return;
  }
  p.carryUid = late.uid; p.carryLocked = late.uid;
}
function goalStrength(p, goal){
  let v = 0;
  for(const u of [...p.board, ...p.bench].filter(Boolean)) for(const t of unitOf(u).traits) if(goal.includes(t)) v += power(u) * (t === goal[0] ? 1 : .6);
  return v;
}
function mainTraits(p){
  const counts = {};
  for(const u of [...p.board, ...p.bench].filter(Boolean)){
    const w = power(u);
    for(const t of unitOf(u).traits) counts[t] = (counts[t] || 0) + w;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t]) => t);
}
function offerScore(room, p, id){
  const data = byId.get(id), roster = [...p.board, ...p.bench].filter(Boolean);
  // Eevee is valued as the form it would take on this board.
  const form = id === EEVEE ? eeveeForm([...p.board, {id}], p.training) : null, look = form ? unitOf({id, form}) : data;
  const same = roster.filter(u => u.id === id), ones = same.filter(u => u.star === 1).length, twos = same.filter(u => u.star === 2).length;
  let v = 0;
  if(ones === 2) v += 12; else if(ones === 1) v += 5;
  if(twos >= 1 && ones >= 1) v += 6;
  if(twos === 2) v += 8;
  const main = p.goal?.length ? p.goal : mainTraits(p);
  for(const t of look.traits) if(t === main[0]) v += 5.5; else if(main.includes(t)) v += 3;
  // New trait contributors that raise an activation on the current board.
  const newcomer = {...piece(id), ...(form ? {form} : {})};
  const before = aiTraitScore(p.board, p.training), after = aiTraitScore([...p.board.filter(Boolean), newcomer], p.training);
  v += Math.max(0, after - before) * 1.2;
  // v5: a high-cost unit that links into nothing we play is a lonely 1★ — only worth it as a pair/2★ project.
  const linked = CUR_V < 5 || same.length || connected([...p.board.filter(Boolean), newcomer], newcomer);
  if(p.plan === 'reroll' && data.cost <= 2 && !p.rerollDone) v += 2.5;
  // 리롤 목표 기물은 장수가 곧 힘: 9장까지 무조건 삽니다(주 목표 > 보조 목표).
  if(CUR_V >= 4 && p.plan === 'reroll' && !p.rerollDone && (p.rerollTargets || []).includes(id) && ownedCopies(p, id) < 9) v += id === p.rerollTargets[0] ? 14 : 10;
  v += data.cost * (p.level >= 7 ? 1.2 : p.level >= 5 ? .6 : .2) * (linked ? 1 : .35);
  if(data.cost > p.level - 2 && p.level < 7) v -= 2;
  if(CUR_V >= 4){
    const st = CUR_STAGE;
    // Pick up pairs early: a 2nd copy is a near-certain 2★ spike in stage 1–3 (resale is free at 1★).
    if(ones === 1 && !twos && (st <= 3 || data.cost >= 3)) v += st <= 2 ? 4.5 : 3;
    // Early "strongest board": cheap bodies are free to hold while bench space lasts.
    if(st <= 2 && !same.length && data.cost <= 2 && p.bench.filter(x => !x).length >= 4) v += 2;
    // Planned late carry (shares the comp's traits): hold copies early, buy hard once its level arrives.
    if(id === p.lateCarry && twos === 0) v += p.level >= 7 ? 9 : p.level >= 6 ? 5 : 3;
    // Finished comp → "2성작": copies of 1★ board pieces in the plan are the next upgrade.
    const boardIds = p.board.filter(Boolean), planned = u => (p.goal || []).some(t => unitOf(u).traits.includes(t));
    if(p.level >= 7 && boardIds.length >= p.level && ones >= 1 && !twos && boardIds.some(u => u.id === id && u.star === 1) && (planned(data) || id === p.lateCarry)) v += data.cost >= 3 ? 5 : 3;
    // Supporting traits: weight reaching the next breakpoint more once the core is set.
    if(st >= 3) v += Math.max(0, after - before) * .8;
  }
  if(CUR_V >= 5 && same.length && data.cost >= 4 && !twos && linked && p.level >= 7) v += 3;   // 4/5-cost pair inside the comp → aim for its 2★
  if(CUR_V >= 4 && !same.length && linked){
    // A stronger body than the weakest one on board is an upgrade even outside the planned traits
    // (late game "play the strongest units": 4/5-cost 1★ ≈ 2-cost 2★, with 2★ upside).
    const mine = p.board.filter(Boolean).map(u => power(u)).sort((a, b) => a - b);
    const raw = unitPower[id]?.[0] ?? 2, full = mine.length >= p.level;
    const gain = full ? raw - (mine[0] ?? 0) : raw;
    if(gain > 0 && data.cost >= 3) v += gain * (p.level >= 8 ? 3 : p.level >= 7 ? 2.2 : 1.2);
    if(data.cost >= 4 && p.level >= 8) v += 2;
  }
  return v;
}
function aiPrep(room, p){
  // 시즌 물체(거대나무줄기)는 AI 계산에서 빼고, 이어지는 syncSeason이 다시 세웁니다.
  p.board = p.board.map(u => u?.obj ? null : u);
  const v2 = p.aiV !== 1;
  CUR_V = p.aiV ?? 5; CUR_STAGE = room.stageInfo.stage; CUR_GOAL = p.goal || [];
  try{
    if(!p.plan) p.plan = pick(['standard', 'standard', 'fast8', 'reroll']);
    const s = room.stageInfo;
    collectOrbs(p, true);
    if(v2){
      // Flexible in stage 1 (follow what you hit), commit at 2-1, revisit at 3-1 and 4-1 only for a clearly better line.
      if(s.stage === 1) p.goal = mainTraits(p);
      else if(!p.committed){ p.goal = chooseGoal(room, p); p.committed = s.stage; }
      else if(s.step === 1 && s.stage > p.committed && s.stage <= 4){
        const alt = chooseGoal(room, p);
        if(alt[0] !== p.goal[0] && compScore(room, p, alt[0]) > compScore(room, p, p.goal[0]) * 1.35) p.goal = alt;
        p.committed = s.stage;
      }
    }
    if(!p.goal) p.goal = pickGoal(p);
    if(CUR_V >= 4 && s.stage >= 2 && (!p.lateCarry || s.step === 1 || !(p.goal || []).some(t => byId.get(p.lateCarry).traits.includes(t)))) p.lateCarry = chooseLateCarry(room, p);
    if(!v2 && s.stage >= 2 && s.step === 1 && !p.pivoted){
      const alt = mainTraits(p);
      if(goalStrength(p, alt) > goalStrength(p, p.goal) * 1.8 + 6){ p.goal = alt; }
      if(s.stage >= 3) p.pivoted = true;
    }
    {
      const counts = getTraitCounts(p.board, p.training);
      const gain = t => { const th = traitTable.get(t) || [], n = counts[t] || 0; return (th.some(x => x === n + 1) ? 10 : 0) + n * 2 + ((p.goal || []).includes(t) ? 4 : 0); };
      if(v2 && p.augmentChoices?.length){
        const left = Math.max(0, 26 - room.round), loose = p.items.filter(i => components.includes(i)).length;
        const act = activeTraits(p).filter(x => x.level > 0 || x.n >= 1);
        const traitGain = x => { const th = traitTable.get(x.t) || []; return (th.includes(x.n + 1) ? 14 : 2) * ((p.goal || []).includes(x.t) ? 1.5 : 1); };
        const on = activeTraits(p).filter(x => x.level > 0);
        const value = {
          gold:10 + left * (p.gold >= 30 ? .9 : .35),
          anvil:17 + (loose % 2 ? 3 : 0) + (s.stage >= 3 ? 3 : 0),
          trait:on.length ? on.map(traitGain).reduce((a, b) => a + b, 0) / on.length + (on.length === 1 ? 2 : 0) : 0,
        };
        chooseAugment(p, p.augmentChoices.slice().sort((a, b) => (value[b] ?? 0) - (value[a] ?? 0))[0]);
      }
      if(p.augmentChoices?.length){
        const breakpoint = activeTraits(p).some(x => (traitTable.get(x.t) || []).includes(x.n + 1));
        const loose = p.items.filter(i => components.includes(i)).length;
        const goalBreak = activeTraits(p).some(x => (p.goal || []).includes(x.t) && (traitTable.get(x.t) || []).includes(x.n + 1));
        const w = {anvil:loose < 2 ? 3 : 1.5, gold:s.stage <= 2 ? 3 : 1.2, trait:goalBreak ? 4 : breakpoint ? 2 : .8};
        let roll = Math.random() * (w.anvil + w.gold + w.trait);
        chooseAugment(p, (roll -= w.anvil) < 0 ? 'anvil' : (roll -= w.gold) < 0 ? 'gold' : 'trait');
      }
      if(p.augmentTraitChoices?.length) chooseAugmentTrait(p, p.augmentTraitChoices.slice().sort((a, b) => gain(b) - gain(a))[0]);
      while(p.anvilChoices?.length) openAnvil(p, bestComponent(p, p.anvilChoices));
    }
    const tl = targetLevel(room, p);
    const rivals = room.players.filter(q => q !== p && q.hp > 0), mine = boardValue(p);
    const K = aiKnobs();
    const behind = v2 && rivals.length && mine < rivals.reduce((n, q) => n + boardValue(q), 0) / rivals.length * (K.behind ?? .85);
    const stabilise = v2 && p.level >= tl && ((s.stage >= 3 && behind && p.hp <= (K.hp3 ?? 34)) || (s.stage === 2 && s.step >= 4 && behind && p.hp <= (K.hp2 ?? 30)));
    const roll7 = K.roll7 && s.stage === 3 && s.step >= 2 && p.level >= 7 && p.hp <= K.roll7;
    const v4 = CUR_V >= 4;
    // v4 roll points: reroll → one big roll at 3-2 then slow roll above 50; standard → 4-2 at 8, then at 9.
    if(v4) updateRerollTargets(room, p);
    const rr = p.plan === 'reroll' && !p.rerollDone;
    // 리롤 크게 굴리기: 1코는 3-1(4레벨, 1코 확률이 가장 좋을 때), 2코는 3-2에 못 맞췄을 때가 아니라 4-1(마지막 기회)
    const rerollRoll = rr && (v4 ? !p.rerollBig && (p.rerollCost === 1 ? s.stage === 3 && s.step === 1 : s.stage >= 4) : s.stage >= 2);
    const rollDown = stabilise || roll7 || p.hp <= (v4 ? 22 : 25) || (p.level >= tl && (p.plan === 'reroll' ? rerollRoll : p.level >= 9 || (p.level >= 8 && s.stage >= 4)));
    if(v4 && rerollRoll && rollDown) p.rerollBig = true;
    // 리롤 굴림은 1코 30골드(다음 두 라운드에 50 복구), 2코 마지막 굴림은 20골드까지. 평소엔 50 위로만 슬로우롤.
    const keep = () => v4 && rr && rerollRoll && rollDown && p.hp > 15 ? (p.rerollCost === 1 ? 30 : 20) : v4 && rollDown && !roll7 && p.hp > 15 && s.stage === 3 && p.level < 7 ? Math.max(20, E.xpFee * 3) : p.hp <= 15 ? 0 : rollDown ? (p.hp <= 25 ? 10 : stabilise ? (K.stabKeep ?? 30) : 20) : Math.min(K.cap ?? 50, 10 * Math.floor(p.gold / 10));
    for(let guard = 0; guard < 60; guard++){
      const roster = [...p.board, ...p.bench].filter(Boolean);
      // 1) Level when on curve (and never break interest early unless behind on HP).
      if(p.level < tl && p.gold >= E.xpFee && (p.gold - E.xpFee >= Math.min(keep(), 30) || p.hp <= 20 || (E.xpCost[p.level] - p.xp) <= E.xpBuy || (v4 && s.stage >= 4))){
        p.gold -= E.xpFee; grantXp(p, E.xpBuy); continue;
      }
      // 2) Buy good offers.
      const offers = p.shop.map((id, i) => ({id, i, v:id ? offerScore(room, p, id) : -99})).filter(o => o.id).sort((a, b) => b.v - a.v);
      const needBodies = roster.length < p.level;
      const best = offers.find(o => {
        const cost = byId.get(o.id).cost;
        if(cost > p.gold) return false;
        const upgrade = roster.filter(u => u.id === o.id && u.star === 1).length === 2;
        if(!p.bench.includes(null) && !upgrade){ if(o.v < 9) return false; aiBoard(room, p); trimBench(room, p, 8); if(!p.bench.includes(null)) return false; }
        return upgrade || o.v >= 9 || (needBodies && o.v >= 2) || (o.v >= 5 && p.gold - cost >= keep());
      });
      if(best){ const u = byId.get(best.id); placePurchase(p, piece(best.id), false); p.gold -= u.cost; p.shop[best.i] = null; mergeAll(room, p); continue; }
      // 3) Roll when rolling down, otherwise only with excess gold above the 50 cap.
      // v4: gold above the 50 cap levels up first (unless slow rolling a reroll comp), then rolls.
      if(v4 && !rollDown && p.gold - E.xpFee >= 50 && p.level < E.maxLevel && s.stage >= 2 && !(p.plan === 'reroll' && !p.rerollDone) && p.level < tl + 1){ p.gold -= E.xpFee; grantXp(p, E.xpBuy); continue; }
      // 리롤 슬로우롤: 목표 레벨에 도달한 뒤 50골드 위로만(이자 유지)
      const slow = v4 && rr && p.level >= tl && s.stage >= 3 && p.gold - E.rerollFee >= 50;
      const excess = p.gold - E.rerollFee >= keep() && (rollDown || slow || p.gold >= (v4 ? 52 : 54));
      if(excess){ aiBoard(room, p); trimBench(room, p, 6); p.gold -= E.rerollFee; rollShop(room, p); p.aiStats = {rolls:(p.aiStats?.rolls || 0) + 1}; continue; }
      break;
    }
    if(v4) updateRerollTargets(room, p);
    else if(p.plan === 'reroll' && !p.rerollDone && [...p.board, ...p.bench].filter(u => u && u.star === 3).length >= 2) p.rerollDone = true;
    if(v2){ aiBoard(room, p); if(CUR_V >= 4){ carryHandover(room, p); aiBoard(room, p); } aiTools(p); }
    aiItems(p); aiBoard(room, p);
    if(CUR_V >= 4 && s.stage >= 2){
      // Bench discipline: keep pairs and planned pieces, sell the rest (gold sitting on the bench earns nothing).
      trimBench(room, p, s.stage >= 4 ? 3 : s.stage === 3 ? 4 : 5);
      // Sell the weakest unpaired bench piece if it lifts the bank to the next interest step.
      // Sell unpaired spare bench pieces (lowest value first) when that reaches the next interest step.
      const need = 10 - p.gold % 10;
      if(p.gold < 50 && need <= 4){
        const roster = [...p.board, ...p.bench].filter(Boolean);
        const spares = p.bench.map((u, i) => ({u, i})).filter(x => x.u && roster.filter(v => v.id === x.u.id).length === 1 && keepScore(p, x.u) < 8).sort((a, b) => keepScore(p, a.u) - keepScore(p, b.u));
        const pickSet = []; let got = 0;
        for(const x of spares){ if(got >= need) break; pickSet.push(x); got += saleValue(byId.get(x.u.id).cost, x.u.star); }
        if(got >= need && pickSet.length <= 2) for(const x of pickSet){ sellPiece(room, x.u); p.gold += saleValue(byId.get(x.u.id).cost, x.u.star); p.items.push(...x.u.items); p.bench[x.i] = null; }
      }
      // Lock a shop that still holds an upgrade we could not afford this turn.
      p.locked = p.shop.some(id => id && offerScore(room, p, id) >= 12 && byId.get(id).cost > p.gold);
    }
    trimBench(room, p, 7);
  }catch(e){ if(!(e instanceof RosterError)) console.warn('AI', e); }
  p.ready = true; p.actionVersion++; bump(room);
}
function boardValue(p){ return p.board.filter(Boolean).reduce((n, u) => n + power(u), 0) + traitScore(p.board, p.training) * 1.5; }
function keepScore(p, u){
  const roster = [...p.board, ...p.bench].filter(Boolean);
  return power(u) + (CUR_V >= 4 && p.plan === 'reroll' && !p.rerollDone && (p.rerollTargets || []).includes(u.id) ? 30 : 0) + (CUR_V >= 4 && u.id === p.lateCarry ? 6 : 0) + (roster.filter(v => v.id === u.id && v.star === u.star).length >= 2 ? 8 : roster.some(v => v !== u && v.id === u.id) ? 3 : 0) + ((p.goal || mainTraits(p)).some(t => unitOf(u).traits.includes(t)) ? 4 : 0);
}
function trimBench(room, p, max){
  while(p.bench.filter(Boolean).length > max){
    const worst = p.bench.map((u, i) => ({u, i})).filter(x => x.u).sort((a, b) => keepScore(p, a.u) - keepScore(p, b.u))[0];
    sellPiece(room, worst.u); p.gold += saleValue(byId.get(worst.u.id).cost, worst.u.star); p.items.push(...worst.u.items); p.bench[worst.i] = null;
  }
}
function carryScore(p, u){
  // 리롤 주 캐리는 아이템을 몰아 받습니다(목표를 정한 뒤로, 리롤이 끝난 뒤에도).
  if(CUR_V >= 3){ const raw = unitPower[unitId(u)]?.[u.star - 1] ?? 2; return raw * (u.uid === p.carryUid ? 1.35 : 1) * (p.plan === 'reroll' && p.rerollTargets?.[0] === u.id && u.star >= 2 ? 1.6 : 1) + u.items.length * .4; }
  return power(u) + u.items.length * 6 + ((p.goal || []).some(t => unitOf(u).traits.includes(t)) ? 3 : 0) + (u.uid === p.carryUid ? 8 : 0);
}
function carriers(p){
  const board = p.board.filter(Boolean);
  if(p.aiV !== 1 && p.seat != null){
    // Sticky carry: items stay on one damage dealer instead of being spread over whoever is strongest this round.
    const dps = board.filter(u => roleOf(unitId(u)) !== 'tank').sort((a, b) => (b.uid === p.carryLocked) - (a.uid === p.carryLocked) || carryScore(p, b) - carryScore(p, a));
    const tanks = board.filter(u => roleOf(unitId(u)) === 'tank').sort((a, b) => carryScore(p, b) - carryScore(p, a) + (b.uid === p.tankUid ? (CUR_V >= 5 ? 1.5 : 8) : 0) - (a.uid === p.tankUid ? (CUR_V >= 5 ? 1.5 : 8) : 0));
    if(dps[0]) p.carryUid = dps[0].uid; if(tanks[0]) p.tankUid = tanks[0].uid;
    return {carry:dps[0], second:dps[1], tank:tanks[0]};
  }
  const dps = board.filter(u => roleOf(u.id) !== 'tank').sort((a, b) => power(b) - power(a));
  const tanks = board.filter(u => roleOf(u.id) === 'tank').sort((a, b) => power(b) - power(a));
  return {carry:dps[0], second:dps[1], tank:tanks[0]};
}
const wantList = u => !u ? [] : roleOf(unitId(u)) === 'tank' ? TANK_ITEMS : roleOf(unitId(u)) === 'ap' ? AP_ITEMS : AD_ITEMS;
// Magnets pull items off benched or demoted holders so they can be rebuilt on the carry.
function aiTools(p){
  if(p.aiV === 1) return;
  if(CUR_V >= 5) return aiToolsV5(p);
  const {carry, second, tank} = carriers(p), keepers = new Set([carry, second, tank].filter(Boolean));
  for(let guard = 0; guard < 4; guard++){
    const mi = p.items.indexOf('자석제거기'), ri = p.items.indexOf('재조합기');
    const benched = p.bench.find(u => u && u.items.length);
    const demoted = p.board.find(u => u && u.items.length && !keepers.has(u) && carry && carry.items.length < E.itemSlots);
    const wrong = p.board.find(u => u && keepers.has(u) && u.items.some(n => finished.includes(n)) && !u.items.some(n => wantList(u).includes(n)));
    if(mi >= 0 && (benched || demoted)){ const u = benched || demoted; p.items.splice(mi, 1); p.items.push(...u.items); u.items = []; continue; }
    if(ri >= 0 && wrong){ p.items.splice(ri, 1); p.items.push(...wrong.items.map(n => components.includes(n) ? pick(components.filter(c => c !== n)) : pick(finished.filter(c => c !== n)))); wrong.items = []; continue; }
    if(mi >= 0 && wrong){ p.items.splice(mi, 1); p.items.push(...wrong.items); wrong.items = []; continue; }
    break;
  }
}
function bestComponent(p, options){
  const {carry, tank} = carriers(p), want = [...wantList(carry), ...wantList(tank)];
  const loose = p.items.filter(i => components.includes(i));
  const score = c => Math.max(0, ...loose.map(l => { const r = recipe(c, l); const k = r ? want.indexOf(r.name) : -1; return k < 0 ? 1 : 20 - k; }), 2);
  return options.slice().sort((a, b) => score(b) - score(a))[0];
}
function aiItems(p){
  if(CUR_V >= 5) return aiItemsV5(p);
  const {carry, second, tank} = carriers(p);
  const holders = [carry, tank, second].filter(Boolean);
  // Build the most wanted item for each holder from loose components.
  for(let guard = 0; guard < 8; guard++){
    const loose = p.items.map((n, i) => ({n, i})).filter(x => components.includes(x.n));
    if(loose.length < 2) break;
    let best = null;
    for(let i = 0; i < loose.length; i++) for(let j = i + 1; j < loose.length; j++){
      const r = recipe(loose[i].n, loose[j].n); if(!r) continue;
      for(const h of holders){ if(h.items.length >= E.itemSlots) continue; const k = wantList(h).indexOf(r.name); const v = k < 0 ? 0 : 30 - k + (h === carry ? 5 : 0); if(!best || v > best.v) best = {i:loose[i].i, j:loose[j].i, name:r.name, v}; }
    }
    if(!best || (best.v === 0 && loose.length < (CUR_V >= 4 ? (CUR_STAGE >= 3 ? 2 : 3) : CUR_V >= 3 ? (CUR_STAGE >= 4 ? 2 : 3) : 4))) break;
    p.items.splice(Math.max(best.i, best.j), 1); p.items.splice(Math.min(best.i, best.j), 1); p.items.push(best.name);
  }
  for(let i = p.items.length - 1; i >= 0; i--){
    const name = p.items[i]; if(components.includes(name) || TOOLS.includes(name)) continue;
    const order = TANK_ITEMS.includes(name) ? [tank, carry, second] : [carry, second, tank];
    const fit = order.find(h => h && h.items.length < E.itemSlots && wantList(h).includes(name)) || order.find(h => h && h.items.length < E.itemSlots);
    if(!fit) break;
    fit.items.push(name); p.items.splice(i, 1);
  }
}
// ---------------------------------------------------------------- v5 itemization
// Items only go where they work: each holder (main carry, main tank, second carry, second tank) has a
// priority list for its damage type; components are combined only into something a holder wants,
// duplicates are avoided, wrong items are pulled with magnets and leftovers rerolled with reforgers.
function itemHolders(p){
  const {carry, second, tank} = carriers(p), board = p.board.filter(Boolean);
  const tank2 = board.filter(u => roleOf(unitId(u)) === 'tank' && u !== tank).sort((a, b) => carryScore(p, b) - carryScore(p, a))[0];
  return {carry, tank, list:[carry, tank, second, tank2].filter(Boolean)};
}
const rawPower = u => unitPower[unitId(u)]?.[u.star - 1] ?? 2;
const itemFits = (u, name) => wantList(u).includes(name);
function itemWant(h, name, carry, tank){
  const k = wantList(h).indexOf(name); if(k < 0) return -1;
  if(h.items.includes(name)) return -1;   // a second copy of the same item rarely stacks well
  return 40 - k * 1.5 + (h === carry ? 8 : h === tank ? 4 : 0) + Math.min(10, rawPower(h));
}
function bestHolder(p, name, H){
  let best = null;
  for(const h of H.list){ if(h.items.length >= E.itemSlots) continue; const v = itemWant(h, name, H.carry, H.tank); if(v >= 0 && (!best || v > best.v)) best = {h, v}; }
  if(best) return best;
  // Nobody planned wants it: any fielded unit it suits (strongest first), so it still does something.
  for(const u of p.board.filter(Boolean).sort((a, b) => power(b) - power(a))) if(u.items.length < E.itemSlots && itemFits(u, name) && !u.items.includes(name)) return {h:u, v:0};
  return null;
}
function placeItems(p, H){
  for(let i = p.items.length - 1; i >= 0; i--){
    const name = p.items[i]; if(components.includes(name) || TOOLS.includes(name)) continue;
    const fit = bestHolder(p, name, H); if(!fit) continue;
    fit.h.items.push(name); p.items.splice(i, 1);
  }
}
function aiItemsV5(p){
  const H = itemHolders(p);
  placeItems(p, H);
  for(let guard = 0; guard < 10; guard++){
    const loose = p.items.map((n, i) => ({n, i})).filter(x => components.includes(x.n));
    if(loose.length < 2) break;
    let best = null;
    for(let i = 0; i < loose.length; i++) for(let j = i + 1; j < loose.length; j++){
      const r = recipe(loose[i].n, loose[j].n); if(!r) continue;
      const fit = bestHolder(p, r.name, H); if(!fit) continue;
      if(!best || fit.v > best.v) best = {i:loose[i].i, j:loose[j].i, name:r.name, v:fit.v, h:fit.h};
    }
    // Hold components for a better recipe unless the bench of components is piling up (or it is late).
    if(!best || (best.v === 0 && loose.length < (CUR_STAGE >= 4 ? 2 : 4))) break;
    p.items.splice(Math.max(best.i, best.j), 1); p.items.splice(Math.min(best.i, best.j), 1);
    best.h.items.push(best.name);
  }
  // Slam leftover components (they give stats right away and combine on the unit later):
  // first into a component a holder already wears when the result suits it, else into a free slot
  // of a holder that has some recipe with it on its list.
  for(let guard = 0; guard < 6; guard++){
    const x = p.items.findIndex(n => components.includes(n)); if(x < 0) break;
    const n = p.items[x]; let move = null;
    for(const h of H.list){
      const c = h.items.findIndex(m => components.includes(m) && recipe(m, n));
      if(c >= 0){ const r = recipe(h.items[c], n); const v = itemWant(h, r.name, H.carry, H.tank); if(v >= 0 && (!move || v + 100 > move.v)) move = {h, c, name:r.name, v:v + 100}; }
      else if(h.items.length < E.itemSlots - (h.items.some(m => components.includes(m)) ? 1 : 0) && components.some(o => { const r = recipe(o, n); return r && itemFits(h, r.name) && !h.items.includes(r.name); })){
        const v = (h === H.carry ? 8 : h === H.tank ? 4 : 0) + rawPower(h); if(!move || v > move.v) move = {h, c:-1, v};
      }
    }
    if(!move) break;
    p.items.splice(x, 1);
    if(move.c >= 0) move.h.items[move.c] = move.name; else move.h.items.push(n);
  }
  // Finished items nobody can use: reroll them with a reforger (same as equipping one on a spare unit and reforging).
  for(let guard = 0; guard < 6; guard++){
    const ri = p.items.indexOf('재조합기');
    const junk = p.items.findIndex(n => finished.includes(n) && !bestHolder(p, n, H));
    if(ri < 0 || junk < 0) break;
    const old = p.items[junk];
    p.items.splice(Math.max(ri, junk), 1); p.items.splice(Math.min(ri, junk), 1);
    p.items.push(pick(finished.filter(c => c !== old)));
    placeItems(p, H);
  }
  // A lone component that pairs into nothing useful with what we hold: reforge it into another component.
  for(let guard = 0; guard < 3; guard++){
    const ri = p.items.indexOf('재조합기'); if(ri < 0) break;
    const loose = p.items.map((n, i) => ({n, i})).filter(x => components.includes(x.n));
    const useful = x => loose.some(y => y !== x && (() => { const r = recipe(x.n, y.n); return r && bestHolder(p, r.name, H); })());
    const orphan = loose.length >= 2 && loose.find(x => !useful(x));
    if(!orphan) break;
    p.items.splice(Math.max(ri, orphan.i), 1); p.items.splice(Math.min(ri, orphan.i), 1);
    p.items.push(pick(components.filter(c => c !== orphan.n)));
  }
}
function aiToolsV5(p){
  const H = itemHolders(p), keepers = new Set(H.list);
  for(let guard = 0; guard < 6; guard++){
    const mi = p.items.indexOf('자석제거기'); if(mi < 0) break;
    const hasRoom = name => H.list.some(h => h.items.length < E.itemSlots && itemFits(h, name));
    // 1) Items stuck on the bench. 2) A planned holder carrying items that do not suit it.
    // 3) A unit outside the plan holding items one of the holders could use.
    const target = p.bench.find(u => u && u.items.some(n => finished.includes(n)))
      || H.list.find(h => h.items.some(n => finished.includes(n) && !itemFits(h, n)))
      || p.board.find(u => u && !keepers.has(u) && u.items.some(n => finished.includes(n) && hasRoom(n)))
      // 4) Items parked on a much weaker body of the same type than a fielded unit with free slots (early carry/tank outgrown).
      || p.board.find(u => u && u.items.some(n => finished.includes(n)) && p.board.some(v => v && v !== u && wantList(v) === wantList(u)
          && v.items.length < E.itemSlots && rawPower(v) >= rawPower(u) * (p.items.filter(n => n === '자석제거기').length >= 2 ? 1.25 : 1.45)));
    if(!target) break;
    p.items.splice(mi, 1); p.items.push(...target.items); target.items = [];
  }
}
function aiBoard(room, p){
  const all = [...p.board, ...p.bench].filter(Boolean);
  const goal = p.goal || [];
  const goalBonus = list => { const c = getTraitCounts(list, p.training); return (c[goal[0]] || 0) * 2.4 + (c[goal[1]] || 0) * 1.2; };
  const tw = CUR_V >= 3 ? 1.3 : 2.2, gw = CUR_V >= 3 ? .5 : 1;
  // v5: an itemless 1★ 4/5-cost that links into no active or planned synergy is worth less than its raw duel power —
  // it is a stopgap body, so a 2★ piece that completes a trait wins the slot.
  const body = (u, list) => CUR_V >= 5 && u.star === 1 && !u.items.length && byId.get(u.id).cost >= 4 && !connected(list, u, goal, p.training) ? power(u) * .7 : power(u);
  const value = list => list.reduce((n, u) => n + body(u, list), 0) + aiTraitScore(list, p.training, goal) * tw + goalBonus(list) * gw + (CUR_V >= 4 && p.lateCarry && list.some(u => u.id === p.lateCarry) ? 1.5 : 0);
  let chosen = [];
  for(const u of all.slice().sort((a, b) => power(b) - power(a))){
    if(chosen.length >= p.level) break;
    if(!chosen.some(c => c.id === u.id)) chosen.push(u);
  }
  for(const u of all) if(chosen.length < p.level && !chosen.includes(u)) chosen.push(u);
  // Hill-climb: swap bench pieces in when the lineup (power + synergies) improves.
  for(let pass = 0; pass < 3; pass++){
    let improved = false;
    for(const out of chosen.slice()) for(const inn of all){
      if(chosen.includes(inn)) continue;
      if(CUR_V >= 5 && chosen.some(c => c !== out && c.id === inn.id)) continue;   // duplicates add no trait count
      const trial = chosen.map(c => c === out ? inn : c);
      if(value(trial) > value(chosen) + .01){ chosen = trial; improved = true; break; }
    }
    if(!improved) break;
  }
  const board = Array(28).fill(null), bench = Array(E.benchSlots).fill(null);
  if(p.aiV !== 1){ placeV2(p, chosen, board); let k = 0; for(const u of all) if(!chosen.includes(u)) bench[k++] = u; p.board = board; p.bench = bench; return; }
  const {carry} = carriers({board:chosen});
  const tanks = chosen.filter(u => roleOf(u.id) === 'tank').sort((a, b) => power(b) - power(a));
  const melee = chosen.filter(u => !tanks.includes(u) && /전사|암살자/.test(byId.get(u.id).role));
  const ranged = chosen.filter(u => !tanks.includes(u) && !melee.includes(u)).sort((a, b) => (b === carry) - (a === carry));
  const frontCenter = [3, 2, 4, 1, 5, 0, 6], backSlots = [23, 25, 24, 22, 26, 21, 27, 16, 18, 17], secondRow = [9, 10, 11, 8, 12, 7, 13];
  const take = list => list.find(i => !board[i]);
  for(const u of tanks) board[take(frontCenter) ?? take(secondRow)] = u;
  for(const u of melee) board[take([1, 5, 0, 6, 2, 4, 3]) ?? take(secondRow)] = u;
  for(const u of ranged) board[take(backSlots) ?? take(secondRow)] = u;
  const grass = ANCHOR && chosen.filter(u => unitOf(u).traits.includes(ANCHOR.trait)).sort((a, b) => power(b) - power(a))[0];
  if(grass){ const at = board.indexOf(grass); [board[ANCHOR.slot], board[at]] = [grass, board[ANCHOR.slot]]; }
  let k = 0; for(const u of all) if(!chosen.includes(u)) bench[k++] = u;
  p.board = board; p.bench = bench;
}

// Tanks hold the front centre, melee damage the front flanks, range-2/3 units the middle rows,
// the main carry a back corner with the second carry in the other corner.
// The grass tile only gets a grass unit when 풀 is active, and never the carry.
function placeV2(p, chosen, board){
  const {carry, second} = carriers({...p, board:chosen});
  const role = u => roleOf(unitId(u)), range = u => bases[unitId(u)]?.range ?? 1;
  const tanks = chosen.filter(u => role(u) === 'tank').sort((a, b) => power(b) - power(a));
  const melee = chosen.filter(u => !tanks.includes(u) && range(u) <= 1);
  const mid = chosen.filter(u => !tanks.includes(u) && !melee.includes(u) && range(u) <= 3 && u !== carry && u !== second);
  const back = chosen.filter(u => !tanks.includes(u) && !melee.includes(u) && !mid.includes(u)).sort((a, b) => (b === carry) - (a === carry) || (b === second) - (a === second));
  const take = list => list.find(i => !board[i]);
  const any = () => [...Array(28).keys()].find(i => !board[i]);
  const corner = Math.random() < .5 ? [21, 27] : [27, 21];
  for(const u of tanks) board[take([3, 2, 4, 1, 5, 0, 6]) ?? take([10, 9, 11]) ?? any()] = u;
  for(const u of melee) board[take([2, 4, 1, 5, 3, 0, 6]) ?? take([9, 11, 10, 8, 12]) ?? any()] = u;
  for(const u of mid) board[(range(u) >= 3 ? take([16, 18, 17, 15, 19]) : take([9, 11, 10, 8, 12])) ?? take([16, 18, 17]) ?? any()] = u;
  for(const u of back) board[take(u === carry ? corner : u === second ? [corner[1], corner[0]] : [22, 26, 23, 25, 24, 15, 19]) ?? take([22, 26, 23, 25, 24]) ?? any()] = u;
  if(ANCHOR && (getTraitCounts(chosen, p.training)[ANCHOR.trait] || 0) >= (traitTable.get(ANCHOR.trait) || [2])[0]){
    const grass = chosen.filter(u => unitOf(u).traits.includes(ANCHOR.trait) && u !== carry && u !== second)
      .sort((a, b) => (role(b) === 'tank') - (role(a) === 'tank') || (range(a) - range(b)) || power(b) - power(a))[0];
    const at3 = ANCHOR.slot;
    if(grass && board[at3] !== grass){ const at = board.indexOf(grass), there = board[at3]; board[at3] = grass; board[at] = there; }
  }
}

// ---------------------------------------------------------------- entry point
export function handle(path, d = {}){
  try{
    if(path === 'balance') return {status:200, body:{unchanged:true}};
    if(path === 'join'){
      let room, p;
      if(d.code){ room = findRoom(d.code); if(room.phase !== 'lobby') fail('이미 시작된 방입니다.'); if(room.players.length >= E.players) fail('방이 가득 찼습니다.');
        p = newPlayer(room.players.length, String(d.name || '트레이너').slice(0, 16), false); room.players.push(p); bump(room); }
      else { room = createRoom(String(d.name || '트레이너').slice(0, 16), d.private); p = room.players[0]; }
      return {status:200, body:{code:room.code, token:p.token, state:view(room, p.seat)}};
    }
    const room = findRoom(d.code), p = seatFor(room, d.token);
    advance(room);
    if(path === 'state'){
      if(d.knownRevision === room.revision && d.knownWatchSeat === (d.watchSeat ?? p.seat)) return {status:200, body:{unchanged:true, serverTime:Date.now()}};
      return {status:200, body:{state:view(room, p.seat, d.watchSeat ?? p.seat, d.knownBattleKey)}};
    }
    if(path === 'action'){
      if(d.requestId && room.requests.has(d.requestId)) return room.requests.get(d.requestId);
      act(room, p, d);
      for(const q of room.players) syncSeason(room, q);
      advance(room);
      const res = {status:200, body:{state:view(room, p.seat, d.watchSeat ?? p.seat, d.knownBattleKey)}};
      if(d.requestId){ room.requests.set(d.requestId, res); if(room.requests.size > 200) room.requests.delete(room.requests.keys().next().value); }
      return res;
    }
    fail('알 수 없는 요청입니다.', 404);
  }catch(e){
    if(e instanceof GameError || e instanceof RosterError) return {status:e.status || 400, body:{error:e.message, retryAt:e.retryAt}};
    console.error(e);
    return {status:500, body:{error:'게임 엔진 오류: ' + e.message}};
  }
}
export const _rooms = rooms;
