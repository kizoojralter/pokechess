// 5세대 게임 규칙(전투 밖): 거대나무줄기(직접 배치하는 물체), 쌓아올리기·원시의힘 영구 중첩, 벌레 보상, 눈여겨보기 복사.
// 플레이어별 저장 공간: p.seasonState = {stacks:{기물:중첩}, ancient:늑골라 방어, bug:누적 점수(초기화 없음), bugStep:받은 보상 수, notes:[...]}

const BOARD_W = 7;
const axial = (i) => { const row = Math.floor(i / BOARD_W) + 4, x = i % BOARD_W; return {q:x - Math.floor(row / 2), r:row}; };
const hexDist = (a, b) => { const A = axial(a), B = axial(b), q = A.q - B.q, r = A.r - B.r; return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)); };
const level = (api, p, name) => { const n = api.getTraitCounts(p.board, p.training)[name] || 0; return (api.traitTable.get(name) || []).filter(x => n >= x).length; };
const state = p => p.seasonState ??= {};
const note = (p, text) => { const s = state(p); (s.notes ??= []).push(text); if(s.notes.length > 6) s.notes.shift(); };
const TREE = {count:[0, 1, 1, 2, 3], hp:[0, 350, 550, 800, 1100]};
// 벌레 보상 사다리(누적 점수, 초기화 없음). 롤체 골드 환산: 재료≈8 · 완성 아이템≈16 · 재조합기≈2 · 기물=원가(3성은 웃돈).
// 뒤로 갈수록 점수당 가치가 커지고(0.5 → 1.5골드), 마지막은 5코스트 3성입니다.
const BUG = [
  [10, '골드 5'], [24, '재료'], [38, '재조합기 + 골드 7'], [60, '완성 아이템'], [82, '4코스트 2성 + 골드 3'],
  [110, '재료 2 + 골드 6'], [140, '완성 아이템 + 4코스트 2성'], [175, '5코스트 2성 + 완성 아이템'],
  [215, '완성 아이템 2 + 골드 10'], [260, '5코스트 3성'],
];

// 거대나무줄기는 필드의 기물(obj)로 놓입니다. 풀 단계에 맞춰 수를 맞추고, 새 줄기는 풀 포켓몬 곁 빈 칸에 세웁니다.
// 플레이어는 전투 준비 때 줄기를 옮길 수 있습니다(대기석·판매·아이템 불가, 배치 한도 제외).
export function syncPlayer(api){
  const {p, allUnits} = api, byId = new Map(allUnits.map(u => [u.id, u]));
  if(!p?.board) return;
  for(let i = 0; i < p.bench.length; i++) if(p.bench[i]?.obj) p.bench[i] = null;
  const want = TREE.count[level(api, p, '풀')] || 0;
  const trees = p.board.map((u, i) => u?.obj ? i : -1).filter(i => i >= 0);
  // 줄어들면 나중에 생긴 줄기부터 치웁니다.
  trees.sort((a, b) => (p.board[b].k ?? 0) - (p.board[a].k ?? 0));
  while(trees.length > want) p.board[trees.shift()] = null;
  const used = new Set(p.board.filter(u => u?.obj).map(u => u.k));
  for(let n = trees.length; n < want; n++){
    const occupied = new Set(p.board.map((u, i) => u ? i : -1).filter(i => i >= 0));
    const grassAt = p.board.map((u, i) => u && !u.obj && byId.get(u.id)?.traits.includes('풀') ? i : -1).filter(i => i >= 0);
    let best = -1, score = -Infinity;
    for(let i = 0; i < p.board.length; i++){
      if(occupied.has(i)) continue;
      const g = grassAt.filter(j => hexDist(i, j) <= 1).length, a = [...occupied].filter(j => hexDist(i, j) <= 1).length;
      const v = g * 3 + a - Math.floor(i / BOARD_W) * .3;
      if(v > score){ score = v; best = i; }
    }
    if(best < 0) break;
    let k = 0; while(used.has(k)) k++; used.add(k);
    p.board[best] = {id:'거대나무줄기', uid:'tree-' + p.seat + '-' + k, k, star:1, items:[], obj:true};
  }
}

// 전투에 나가는 보드: 중첩 정보를 붙이고, 놓인 줄기에 풀 단계·스테이지에 맞는 체력을 줍니다.
export function decorateBoard(api){
  const {p, board, allUnits, stage} = api, s = state(p), byId = new Map(allUnits.map(u => [u.id, u]));
  for(const piece of board){
    if(!piece || piece.obj) continue;
    const data = byId.get(piece.id);
    if(data?.traits.includes('쌓아올리기')) piece.stack = s.stacks?.[piece.id] || 0;
    if(piece.id === '늑골라' && s.ancient) piece.ancient = s.ancient;
  }
  const grass = level(api, p, '풀');
  const hp = Math.round((TREE.hp[grass] || 0) * (1 + .1 * Math.max(0, (stage?.stage || 1) - 1)));
  let left = TREE.count[grass] || 0;
  for(let i = 0; i < board.length; i++){
    if(!board[i]?.obj) continue;
    if(left-- > 0) board[i] = {...board[i], hp, pos:i}; else board[i] = null;
  }
  return board;
}

// 전투가 끝난 뒤(승패 확정 후) 한 플레이어 쪽 처리
export function afterCombat(api){
  const {p, foe, battle, side, won, room, units, allUnits, components, recipes, piece, pick} = api, s = state(p);
  const byId = new Map(allUnits.map(u => [u.id, u]));
  // 쌓아올리기: 이기면 종류별 1중첩(최대 6)
  if(won && level(api, p, '쌓아올리기')){
    s.stacks ??= {};
    for(const id of new Set(p.board.filter(u => u && !u.obj).map(u => u.id)))
      if(byId.get(id)?.traits.includes('쌓아올리기')) s.stacks[id] = Math.min(6, (s.stacks[id] || 0) + 1);
  }
  // 늑골라 원시의힘 성장(영구, 최대 +30)
  const grown = battle.frames.flatMap(f => f.events).filter(e => e.action === '원시의힘 성장' && e.side === side).reduce((n, e) => n + (e.amount || 0), 0);
  if(grown) s.ancient = Math.min(30, (s.ancient || 0) + grown);
  // 벌레: 기본 1점 + 쓰러진 벌레 1마리당 1/2/3/4점
  const bug = level(api, p, '벌레');
  if(bug){
    const last = battle.frames.at(-1)?.units || [];
    const dead = last.filter(u => u.side === side && u.hp <= 0 && byId.get(u.id)?.traits.includes('벌레')).length;
    s.bug = (s.bug || 0) + 1 + dead * [1, 2, 3, 4][bug - 1];
    s.bugStep ??= 0;
    const bench = () => p.bench.indexOf(null);
    // 기물 보상: 풀에 남은 것 중 무작위, 대기석이 없거나 풀이 모자라면 그 가치만큼 골드
    const unit = (cost, star, gold) => {
      const need = star === 3 ? 9 : star === 2 ? 3 : 1;
      const options = units.filter(u => u.cost === cost && (room.pool[u.id] || 0) >= need), slot = bench();
      if(options.length && slot >= 0){ const u = pick(options); room.pool[u.id] -= need; p.bench[slot] = {...piece(u.id), star}; return true; }
      // 3성을 만들 만큼 풀이 남지 않았으면 2성 + 골드 30, 그것도 안 되면 전부 골드
      if(star === 3 && slot >= 0 && unit(cost, 2, 0)){ p.gold += 30; return true; }
      p.gold += gold; return false;
    };
    const item = n => { for(let i = 0; i < n; i++) p.items.push(pick(recipes).name); };
    const comp = n => { for(let i = 0; i < n; i++) p.items.push(pick(components)); };
    const give = [
      () => { p.gold += 5; },
      () => comp(1),
      () => { p.items.push('재조합기'); p.gold += 7; },
      () => item(1),
      () => { unit(4, 2, 12); p.gold += 3; },
      () => { comp(2); p.gold += 6; },
      () => { item(1); unit(4, 2, 12); },
      () => { unit(5, 2, 15); item(1); },
      () => { item(2); p.gold += 10; },
      () => unit(5, 3, 60),
    ];
    while(s.bugStep < BUG.length && s.bug >= BUG[s.bugStep][0]){
      const step = s.bugStep++;
      give[step]();
      note(p, '벌레 보상: ' + BUG[step][1]);
    }
  }
  // 눈여겨보기: 상대 기물 하나를 복사(공유 풀에서, 상대는 그대로)
  const watch = level(api, p, '눈여겨보기');
  if(watch && foe){
    const maxCost = watch >= 2 ? 3 : 2; // 1단계 2코스트까지 · 2단계 3코스트까지 · 3단계 3코스트까지 + 20% 확률 2성
    const seen = [...foe.board, ...foe.bench].filter(u => u && !u.obj).map(u => byId.get(u.id)).filter(u => u && !u.form && u.cost <= maxCost && (room.pool[u.id] || 0) > 0);
    if(seen.length){
      const u = pick(seen), two = watch >= 3 && Math.random() < .2 && room.pool[u.id] >= 3;
      const slot = p.bench.indexOf(null);
      if(slot >= 0){ room.pool[u.id] -= two ? 3 : 1; p.bench[slot] = {...piece(u.id), star:two ? 2 : 1}; note(p, '눈여겨보기: ' + u.id + (two ? ' ★★' : '') + ' 복사'); }
      else { p.gold += u.cost * (two ? 3 : 1); note(p, '눈여겨보기: 대기석이 가득 차 ' + u.cost * (two ? 3 : 1) + '골드'); }
    }
  }
}

// 시너지 설명창에 보이는 현재 상태(벌레 점수, 쌓아올리기 중첩, 최근 복사·보상)
export function traitStatus(name, p){
  const s = p?.seasonState || {};
  if(name === '벌레'){ const next = BUG[s.bugStep || 0]; return '보상 점수 ' + (s.bug || 0) + '점' + (next ? ' · 다음 ' + next[0] + '점: ' + next[1] : ' · 모든 보상을 받았습니다'); }
  if(name === '쌓아올리기'){ const list = Object.entries(s.stacks || {}).filter(([, n]) => n > 0); return list.length ? '중첩 · ' + list.map(([id, n]) => id + ' ' + n).join(', ') : '아직 쌓인 중첩이 없습니다.'; }
  if(name === '눈여겨보기'){ const last = (s.notes || []).filter(t => t.startsWith('눈여겨보기')).at(-1); return last || ''; }
  if(name === '물' && s.ancient) return '늑골라 원시의힘 · 방어·특방 +' + s.ancient;
  return '';
}
