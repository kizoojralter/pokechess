// 활성 시즌 로더. 엔진의 모든 모듈은 시즌 내용을 여기서만 가져옵니다.
// 선택 순서: 주소의 ?season=<id> → 브라우저에 저장된 선택 → 환경 변수 POKECHESS_SEASON → 기본 시즌.
import {SEASONS, DEFAULT_SEASON} from './seasons/index.mjs';
import {commonItems} from './common/index.mjs';

const KEY = 'pokechess.season';
const known = id => SEASONS.some(s => s.id === id);
function chooseSeason(){
  try{
    const q = new URLSearchParams(globalThis.location?.search || '').get('season');
    if(q && known(q)) return q;
    const saved = globalThis.localStorage?.getItem(KEY);
    if(saved && known(saved)) return saved;
  }catch{}
  // 테스트·도구(Node)는 등록 전 시즌 폴더도 환경 변수로 바로 불러올 수 있습니다.
  const env = globalThis.process?.env?.POKECHESS_SEASON;
  return env || DEFAULT_SEASON;
}
export const seasonId = chooseSeason();
const raw = (await import(`./seasons/${seasonId}/index.mjs`)).default;
// 아이템은 공통 표가 기본이고, 시즌이 items를 주면 그 항목만 덮어씁니다.
// 빠진 항목은 기본값으로 채웁니다(새 시즌은 units·traits·stats·skills만 있어도 돌아갑니다).
const shop = (raw.units || []).filter(u => !u.form);
export const season = Object.freeze({
  title:'포켓체스', tag:'', tagline:'', fieldLabel:'', lobbyMons:[], featured:shop.slice(0, 5).map(u => u.id),
  evolutions:{}, aiPower:{}, traitText:{traitNotes:{}, traitTiers:{}}, rules:{}, fx:{}, adaptive:null, untrainableTraits:[],
  anchorTile:null, formSprites:{}, previewTargets:shop.slice(0, 3).map(u => u.id), traitColors:{}, traitIconAlias:{},
  ...raw,
  skills:{skillProfiles:{}, healingUtility:[], ...(raw.skills || {})},
  id:seasonId,
  items:{...commonItems, ...(raw.items || {})},
});
export {SEASONS};
// 로비에서 시즌을 바꾸면 저장하고 새로 불러옵니다(엔진 모듈이 시즌 내용을 한 번만 읽기 때문).
export function switchSeason(id){
  if(!known(id) || id === seasonId) return false;
  try{ globalThis.localStorage?.setItem(KEY, id); }catch{}
  const url = new URL(globalThis.location.href); url.searchParams.delete('season');
  globalThis.location.replace(url.href);
  return true;
}
