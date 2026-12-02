// 4세대 게임 규칙(전투 밖): 특별한 칸, 승급할 때 생기는 일 등.

// 앵커 칸: 이 시너지가 켜졌을 때 보드의 slot 칸(앞줄 왼쪽부터 0)에 둔 해당 시너지 기물이 기준이 됩니다.
// 화면에는 칸 표시와 공유 비율(share[단계])이, AI는 이 칸에 그 시너지 기물을 둡니다.
export const anchorTile = {trait:'풀', slot:3, share:[0,10,15,22,30], hintPrep:'풀 포켓몬을 올리세요', hintEmpty:'풀 칸 비어 있음'};

// 기물이 승급했을 때. api: {room, p, keep, units, getTraitCounts, pick, piece}
// 베이비친구: 베이비친구가 승급하면(2단계 이상) 다른 베이비친구 하나가 대기석에 들어옵니다.
export function onUpgrade({room, p, keep, units, getTraitCounts, pick, piece}){
  const data = units.find(u => u.id === keep.id);
  if(!data?.traits.includes('베이비친구')) return;
  const active = getTraitCounts(p.board, p.training)['베이비친구'] || 0;
  if(active < 2) return;
  const maxCost = Math.min(4, active);
  const options = units.filter(u => u.traits.includes('베이비친구') && u.id !== keep.id && u.cost <= maxCost && room.pool[u.id] > 0);
  for(let k = 0; k < 1; k++){ const slot = p.bench.indexOf(null), opts = options.filter(u => room.pool[u.id] > 0); if(slot < 0 || !opts.length) break; const u = pick(opts); room.pool[u.id]--; p.bench[slot] = piece(u.id); }
}
