// 활성 시즌의 기물 기본 능력치 표(statRows)를 엔진이 쓰는 형태로 펼칩니다.
// 값: 기본 체력, 공격력, 특수공격, 방어, 특방, 초당 공격, 사거리, 최대 PP, 시작 PP, 1/2/3성 기술 예산.
import {season} from './season.mjs';
export const bases=Object.fromEntries(Object.entries(season.stats).map(([id,[hp,atk,ap,def,res,speed,range,maxPp,pp,spellBudget]]) =>
  [id,{hp,atk,ap,def,res,speed,range,maxPp,pp,spellBudget}]));
