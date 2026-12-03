// 4인 AI 전체 게임을 화면 없이 빠르게 돌려 시너지·기물 성적을 모읍니다.
// POKECHESS_SEASON=gen5 node tools/sim-games.mjs <판 수> <출력.json> [random]
//   random: AI가 무작위 시너지를 목표로 삼음(모든 조합을 고르게 시험)
import {readFileSync, writeFileSync, unlinkSync} from 'node:fs';

const N = +(process.argv[2] || 20), OUT = process.argv[3] || 'sim-out.json', RANDOM = process.argv[4] === 'random';
const src = new URL('../local-server.mjs', import.meta.url);
const tmp = new URL('../.sim-server-' + process.pid + '.mjs', import.meta.url);
let code = readFileSync(src, 'utf8').replace(/^setInterval\(.*$/m, '')
  // 최종 보드에 칸 위치와 시즌 상태(쌓아올리기 중첩 등)도 남깁니다(전투 재현용).
  .replace('board:p.board.filter(u => u && !u.obj).map(u => ({id:u.id,', 'seasonState:structuredClone(p.seasonState || {}), board:p.board.map((u, pos) => u && {...u, pos}).filter(u => u && !u.obj).map(u => ({pos:u.pos, id:u.id,');
if(!code.includes('seasonState:structuredClone')) throw Error('snapshotFinal 패치 실패');
code += '\nexport {createRoom, startGame, advance, rooms as __rooms, traitTable as __traitTable};\n';
writeFileSync(tmp, code);
let T = 1_000_000_000_000;
Date.now = () => T;
if(RANDOM) globalThis.__randomGoals = true;
const S = await import(tmp.href);
unlinkSync(tmp);
const {getTraitCounts} = await import('../training.mjs');
const {allUnits} = await import('../data.mjs');
const byId = new Map(allUnits.map(u => [u.id, u]));

const games = [];
const t0 = performance.now();
for(let g = 0; g < N; g++){
  const room = S.createRoom('sim', true);
  room.players[0].ai = true;
  S.startGame(room);
  let guard = 0;
  while(room.phase !== 'ended' && guard++ < 200000){
    T += 1000;
    S.advance(room);
  }
  const players = room.players.map(p => {
    const board = p.final?.board || [];
    const counts = getTraitCounts(board.map(u => ({...u})), p.training);
    const active = {};
    for(const [name, n] of Object.entries(counts)){
      const th = S.__traitTable.get(name) || [];
      const lv = th.filter(x => n >= x).length;
      if(lv) active[name] = {n, lv};
    }
    return {seat:p.seat, place:p.place, goal:p.goal, plan:p.plan, level:p.final?.level, round:p.final?.round,
      board, active, augments:p.augments, training:p.training, seasonState:p.final?.seasonState};
  });
  games.push({round:room.round, players});
  S.__rooms.delete(room.code);
  if((g + 1) % 5 === 0) console.error('game', g + 1, '/', N, ((performance.now() - t0) / 1000).toFixed(0) + 's');
}
writeFileSync(OUT, JSON.stringify(games));
console.error('done', N, ((performance.now() - t0) / 1000).toFixed(1) + 's');
