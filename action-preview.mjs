import {units,components} from './data.mjs';
import {economy,interest,mergeCopies,pendingStarUpgrades} from './economy.mjs';
import {applyRosterAction,grantXp,recipe,placePurchase} from './roster-actions.mjs';
const catalog=new Map(units.map(u=>[u.id,u]));

export function targetKey(p,cmd) {
  const piece=(zone,i)=>{
    const u=p[zone]?.[i];
    return u?[u.id,u.star,u.items]:null;
  };
  switch(cmd.action){
    case 'buy':return JSON.stringify(p.shop[cmd.slot]);
    case 'move':return JSON.stringify([piece(cmd.from,cmd.slot),piece(cmd.to,cmd.dest)]);
    case 'sell':return JSON.stringify(piece(cmd.from,cmd.slot));
    case 'equip':return JSON.stringify([piece(cmd.from,cmd.slot),p.items[cmd.item]]);
    case 'combine':return JSON.stringify([p.items[cmd.first],p.items[cmd.second]]);
    default:return '';
  }
}

export function projectCommand(p,cmd) {
  // Mutate the disposable view only. The shared pool, loot and opponent rolls belong to the server.
  const {action}=cmd;
  if(['move','sell','equip','combine'].includes(action))applyRosterAction(p,cmd);
  else if(action==='lock')p.locked=!p.locked;
  else if(action==='buy'){
    const id=p.shop[cmd.slot],unit=catalog.get(id);
    if(!unit)throw Error('이미 구매했거나 갱신 중인 상점 칸입니다.');
    if(p.gold<unit.cost)throw Error('골드가 부족합니다.');
    const deferred=cmd.phase==='combat';
    placePurchase(p,{uid:'pending-'+cmd.requestId,id,star:1,items:[]},deferred);
    p.gold-=unit.cost;p.shop[cmd.slot]=null;
    if(!deferred){
      mergeCopies(p,id,components,(a,b)=>recipe(a,b).name);
      p.bench.length=economy.benchSlots;
    }
  }else if(action==='reroll'){
    if(p.gold<economy.rerollFee)throw Error('골드가 부족합니다.');
    p.gold-=economy.rerollFee;p.shop.fill(null);p.shopRefreshing=true;p.locked=false;
  }else if(action==='xp'){
    if(p.level>=economy.maxLevel||p.gold<economy.xpFee)throw Error('경험치를 구매할 수 없습니다.');
    p.gold-=economy.xpFee;grantXp(p,economy.xpBuy);
    p.xpNext=economy.xpCost[p.level]||0;p.shopOdds=economy.odds[p.level-1];
  }else if(action==='ready')p.ready=!p.ready;
  if(cmd.phase==='combat')p.pendingStars=pendingStarUpgrades(p);
  p.actionVersion=(p.actionVersion||0)+1;
  p.interest=interest(p.gold,p.interestCap);
}

export function projectState(base,queue) {
  if(!base||!queue.length)return base;
  const players=base.players.slice();
  let p=players[base.me];
  for(const cmd of queue){
    if((cmd.action!=='pickup'&&(cmd.round!==base.round||cmd.phase!==base.phase))||targetKey(p,cmd)!==cmd.target)break;
    const next=structuredClone(p);
    try{projectCommand(next,cmd);}catch{break;}
    p=next;
  }
  players[base.me]=p;return {...base,players};
}

// The private projection reserves funds for rapid inputs. The visible board and
// wallet advance together when the server supplies the actual offers and roster.
export function visibleState(base,queue){
  const paid=queue.findIndex(cmd=>['buy','reroll','xp','sell'].includes(cmd.action));
  return projectState(base,paid<0?queue:queue.slice(0,paid));
}

export function canReplayCommand(base,cmd){
  if(cmd.action!=='pickup'&&(base.phase!==cmd.phase||base.round!==cmd.round))return false;
  const p=base.players[base.me];
  if(targetKey(p,cmd)!==cmd.target)return false;
  try{projectCommand(structuredClone(p),cmd);return true;}catch{return false;}
}
