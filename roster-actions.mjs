import {units,components,recipes} from './data.mjs';
import {economy,saleValue} from './economy.mjs';

export class RosterError extends Error {}
const byId=new Map(units.map(u=>[u.id,u]));
const {xpCost}=economy;
const count=a=>a.filter(u=>u&&!u.obj).length; // 시즌 물체(5세대 거대나무줄기)는 배치 한도에서 빠집니다
const check=(ok,message)=>{if(!ok)throw new RosterError(message)};
export const recipe=(a,b)=>recipes.find(r=>(r.a===a&&r.b===b)||(r.b===a&&r.a===b));
export function placePurchase(p,piece,deferred){
  const free=p.bench.indexOf(null);
  if(free>=0){p.bench[free]=piece;return;}
  const matches=[...p.board,...p.bench,...(p.pendingCopies||[])].filter(u=>u?.id===piece.id&&u.star===1).length;
  check(deferred?matches%3===2:matches>=2,'대기석이 가득 찼습니다.');
  if(deferred)(p.pendingCopies??=[]).push(piece);
  else p.bench.push(piece);
}
export function refillBench(p){
  while(p.pendingCopies?.length){
    const free=p.bench.indexOf(null);
    if(free<0)break;
    p.bench[free]=p.pendingCopies.shift();
  }
}
export function grantXp(p,amount){
  if(p.level>=economy.maxLevel)return;
  p.xp+=amount;
  while(p.level<economy.maxLevel&&p.xp>=xpCost[p.level]){p.xp-=xpCost[p.level];p.level++;}
  if(p.level===economy.maxLevel)p.xp=0;
}
export function combine(p,i,j){
  check(Number.isInteger(i)&&Number.isInteger(j)&&i!==j,'다른 재료 두 개를 선택하세요.');
  const made=recipe(p.items[i],p.items[j]);check(made,'조합할 수 없는 재료입니다.');
  p.items.splice(Math.max(i,j),1);p.items.splice(Math.min(i,j),1);p.items.push(made.name);
}
export function equip(p,u,i){
  check(Number.isInteger(i)&&p.items[i],'장착할 아이템을 선택하세요.');
  const item=p.items[i];
  if(item==='자석제거기'||item==='재조합기'){
    check(u.items.length,'장착한 아이템이 없습니다.');
    p.items.splice(i,1);p.items.push(...u.items);u.items=[];return;
  }
  const prev=components.includes(item)?u.items.findIndex(x=>components.includes(x)):-1;
  if(prev>=0){u.items[prev]=recipe(item,u.items[prev]).name;}
  else{check(u.items.length<economy.itemSlots,'한 기물에는 아이템을 세 개까지 장착할 수 있습니다.');u.items.push(item);}
  p.items.splice(i,1);
}
const slotAt=(p,zone,i)=>{
  check((zone==='bench'||zone==='board')&&Number.isInteger(i)&&i>=0&&i<p[zone].length,'올바른 배치 칸을 선택하세요.');
  return p[zone][i];
};
export function applyRosterAction(p,d){
  switch(d.action){
    case 'move': {
      const u=slotAt(p,d.from,d.slot),v=slotAt(p,d.to,d.dest);check(u,'빈 칸입니다.');
      check(!((u.obj&&d.to==='bench')||(v?.obj&&d.from==='bench')),'거대나무줄기는 대기석에 둘 수 없습니다.');
      check(d.from!=='bench'||d.to!=='board'||v||count(p.board)<p.level,'배치 한도에 도달했습니다.');
      check(d.from!=='board'||d.to!=='bench'||!v||count(p.board)<=p.level,'배치 한도에 도달했습니다.');
      p[d.from][d.slot]=v;p[d.to][d.dest]=u;
      // 배치 순서(5세대 성검사: 별이 같으면 가장 나중에 배치한 기물이 강화)
      if(d.to==='board')u.placed=p.placeSeq=(p.placeSeq||0)+1;
      if(v&&d.from==='board')v.placed=p.placeSeq=(p.placeSeq||0)+1;
      break;
    }
    case 'sell':{
      const u=slotAt(p,d.from,d.slot);check(u,'빈 칸입니다.');check(!u.obj,'거대나무줄기는 판매할 수 없습니다.');
      p.gold+=saleValue(byId.get(u.id).cost,u.star);p.items.push(...u.items);
      p[d.from][d.slot]=null;refillBench(p);return u;
    }
    case 'equip':{const u=slotAt(p,d.from,d.slot);check(u&&!u.obj,'포켓몬을 선택하세요.');equip(p,u,d.item);break;}
    case 'combine':combine(p,d.first,d.second);break;
    default:throw new RosterError('알 수 없는 기물 조작입니다.');
  }
}
