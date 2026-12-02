import {adStar,hpStar,spellTier,previewSpell,scaledSpellPower} from './combat-profile.mjs';
import {getTraitCounts} from './training.mjs';
import {allUnits as catalog, traits, recipes} from './data.mjs';
import {unitId} from './eevee.mjs';

import {bases} from './unit-bases.mjs';
import {season} from './season.mjs';
// 시즌 전투 규칙(시너지·기술·기물 고유 능력). 엔진은 아래 시점마다 이 규칙을 부릅니다.
import {defaultRules,defaultBattle} from './common/default-rules.mjs';
const rules={...defaultRules,...(season.rules||{})};

const byId = new Map(catalog.map(unit => [unit.id,unit]));
const parts = new Map(recipes.map(item => [item.name,[item.a,item.b]]));
// Components keep their small stats. Finished items do not just add their parts: each has its own,
// larger stat line (about 1.6x the parts) plus a stat that fits the role the item is built for.
// hp: flat HP · ad/ap: % of base AD/AP · def/res: flat · as: attacks per second · pp: starting PP · crit · critDmg
export const COMPONENT_STATS = {체:{hp:100},공:{ad:.11},특공:{ap:.11},방:{def:10},특방:{res:10},속:{as:.10},마나:{pp:12},치명타:{crit:.12}};
export const ITEM_STATS = {
  기합의띠:{hp:150,def:10,res:10}, 충전지:{hp:140,ad:.18}, 구근:{hp:180,ap:.30}, 방진고글:{hp:180,def:20},
  빛이끼:{hp:160,res:20}, 주눅구슬:{hp:180,as:.20}, 큰뿌리:{hp:180,pp:15}, 반짝가루:{hp:150,crit:.15},
  힘의머리띠:{ad:.40}, 생명의구슬:{ad:.18,ap:.18}, 예리한이빨:{ad:.18,def:30}, 조개껍질방울:{ad:.18,res:20},
  펀치글러브:{ad:.15,as:.15}, 구애머리띠:{ad:.20,pp:15}, 예리한손톱:{ad:.18,crit:.20,critDmg:.20},
  박식안경:{ap:.40}, 왕의징표석:{ap:.18,def:20}, 심해의비늘:{ap:.28,res:20}, 속임수주사위:{ap:.22,as:.15},
  구애안경:{ap:.28,pp:15}, 초점렌즈:{ap:.18,crit:.20,critDmg:.20},
  울퉁불퉁멧:{def:30,hp:80}, 약점보험:{def:20,res:20,hp:80}, 통굽부츠:{def:25,as:.20}, 풍선:{def:20,pp:15},
  클리어참:{def:45,crit:.20}, 돌격조끼:{res:40,hp:100}, 검은우산:{res:20,as:.15}, 검은오물:{res:25,pp:25},
  은밀망토:{res:40,crit:.20}, 화염구슬:{as:.30}, 구애스카프:{as:.15,pp:15}, 선제공격손톱:{as:.15,crit:.15},
  파워풀허브:{pp:30}, 허탕보험:{pp:25,crit:.30}, 달인의띠:{crit:.55,critDmg:.25}
};
export function gearStats(items){
  const s={hp:0,ad:0,ap:0,def:0,res:0,as:0,pp:0,crit:0,critDmg:0};
  for(const it of items){const v=COMPONENT_STATS[it]||ITEM_STATS[it];if(v)for(const k in v)s[k]+=v[k];}
  return s;
}
// Pointy-top odd-r offset, converted to axial coordinates for all simulation geometry.
const axial = p => ({q:p.x-Math.floor(p.y/2),r:p.y});
export const hexDistance = (a,b) => {
  const A=axial(a), B=axial(b), q=A.q-B.q,r=A.r-B.r;
  return Math.max(Math.abs(q),Math.abs(r),Math.abs(q+r));
};
const distance=hexDistance;
const point=p=>({x:p.x,y:p.y});
const directions=[[1,0],[1,-1],[0,-1],[-1,0],[-1,1],[0,1]];
function neighbors(p){
  const {q,r}=axial(p);
  return directions.map(([dq,dr])=>({x:q+dq+Math.floor((r+dr)/2),y:r+dr}));
}
export function castLine(u,target,group){
  const a=axial(u),b=axial(target),d=distance(u,target),result=[];
  for(let i=1;i<=d;i++){
    const t=i/d,q=a.q+(b.q-a.q)*t+1e-6,r=a.r+(b.r-a.r)*t+1e-6,s=-q-r;
    let Q=Math.round(q),R=Math.round(r),S=Math.round(s);
    if(Math.abs(Q-q)>Math.abs(R-r)&&Math.abs(Q-q)>Math.abs(S-s))Q=-R-S;
    else if(Math.abs(R-r)>Math.abs(S-s))R=-Q-S;
    const unit=group.find(e=>e.x===Q+Math.floor(R/2)&&e.y===R);
    if(unit)result.push(unit);
  }
  return result;
}
export function cone(u,t,group,radius){
  const a=axial(u), b=axial(t),tx=b.q-a.q+(b.r-a.r)/2,ty=(b.r-a.r)*Math.sqrt(3)/2;
  return group.filter(e=>{
    const c=axial(e),dx=c.q-a.q+(c.r-a.r)/2,dy=(c.r-a.r)*Math.sqrt(3)/2;
    return distance(u,e)<=radius && dx*tx+dy*ty>=.499999*Math.hypot(dx,dy)*Math.hypot(tx,ty);
  });
}
const roleOf=data=>rules.roleOf?rules.roleOf(data):data.role.split(' ').at(-1);
const manaHit={'탱커':10,'전사':10,'암살자':10,'원딜':10,'마법사':10,'전문가':0};

const around = (group,center,radius) => group.filter(unit => distance(unit,center)<=radius);
const living = team => team.filter(unit=>unit.hp>0);
const has = (u,item) => u.items.includes(item);
const currentAttack = u => u.atk*(1+u.attackBuff+(has(u,'충전지')?.30*Math.min(1,(1-u.hp/u.maxHp)/.6):0));
const resistance = (u,physical) => Math.max(0,physical?(u.def+u.armorBuff)*(1-u.armorShred):(u.res+u.resBuff)*(1-u.resShred)-u.flatResShred);
const trait = (u,name) => u.data.traits.includes(name) ? u.team.bonus[name] || 0 : 0;
const tier = (n,...values) => values[n-1] || 0;
function random(seed) {
  let n=2166136261;
  for(const c of String(seed??0)) n=Math.imul(n^c.charCodeAt(0),16777619);
  return () => {n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296};
}
// One fighter from a board piece (also used to rebuild a unit mid-fight, e.g. a respawn).
function makeUnit(piece,index,side,depth,team){
  const data=byId.get(unitId(piece)), pos=piece.pos??index,row=Math.floor(pos/7);
  const star=piece.star??1, base=bases[data.id];
  const items=piece.items??[], gear=gearStats(items);
  const maxHp=Math.round(base.hp*hpStar[star-1]+gear.hp);
  const maxPp=Math.max(1,Math.round(base.maxPp*(items.includes('구애머리띠')||items.includes('구애안경')?1.10:1)*(items.includes('구애스카프')?.75:1)*(items.includes('파워풀허브')?.75:1)));
  const u={role:roleOf(data),id:data.id,uid:piece.uid??side+'-'+pos,side,pos,x:side?6-pos%7:pos%7,y:side?depth-1-row:depth+row,
    star,spell:spellTier(data.id,star),data,team,items,hp:maxHp,maxHp,pp:Math.min(maxPp,base.pp+gear.pp),maxPp,
    atk:base.atk*adStar[star-1]*(1+gear.ad)*(items.includes('힘의머리띠')?1.07:1),
    ap:base.ap*(1+gear.ap)*(items.includes('박식안경')?1.12:1),
    def:base.def+gear.def,res:base.res+gear.res,
    speed:base.speed+gear.as,range:base.range+(items.includes('선제공격손톱')?1:0),
    crit:0.18+gear.crit,critDmg:gear.critDmg,cd:0,casts:0,stun:0,root:0,air:0,slow:0,weak:0,wound:0,shield:0,
    dots:[],stacks:{},armorBuff:0,resBuff:0,armorShred:0,resShred:0,flatResShred:0,attackBuff:0,powerBuff:0,speedBuff:0,taunt:0,
    hide:0,invuln:items.includes('은밀망토')?3.2:0,unstoppable:items.includes('클리어참')?8:0,guard:0,healTicks:0,balloonTicks:0};
  if(has(u,'생명의구슬')) u.hp=Math.round(u.hp*.85);
  rules.unitInit?.(u,base,piece);
  return u;
}
function makeTeam(board,side,depth,training={}) {
  const team={units:[],bonus:{},earth:0,hail:false};
  board=rules.prepareBoard?.(board,side)??board;
  board.forEach((piece,index)=>{
    if(!piece || !byId.has(unitId(piece))) return;
    team.units.push(makeUnit(piece,index,side,depth,team));
  });
  const recount=(extra={})=>{const counts=getTraitCounts(team.units,training);for(const k in extra)counts[k]=(counts[k]??0)+extra[k];for(const t of traits)team.bonus[t.name]=t.thresholds.filter(required=>(counts[t.name]??0)>=required).length;};
  recount();
  rules.setupTeam?.(team,{recount});
  for(const u of team.units)u.front=(u.pos??0)<14;
  return team;
}
export function spellFootprint(shape,size,caster,center,group){
  if(shape==='single')return group.filter(p=>p.x===center.x&&p.y===center.y);
  if(shape==='radius')return around(group,center,size);
  if(shape==='line')return castLine(caster,center,group).filter(p=>distance(caster,p)<=size);
  if(shape==='cone')return cone(caster,center,group,size);
  if(shape==='row')return group.filter(p=>p.y===center.y&&Math.abs(p.x-center.x)<=size);
  if(shape==='board')return group;
  return [];
}
function castReach(u){
  return bases[u.id].spellRange|| (u.role==='전문가'?14:u.range);
}
// ── TFT targeting ──
// Candidates are compared by: movement steps to an attack position (detours around units count,
// unreachable enemies dropped) → hex distance → actual distance (<0.05 hex = equal) → targeting
// priority (탱커 high, 암살자 low) → in front of the unit → previous target. Enemies adjacent to the
// pick are then re-checked with priority ahead of actual distance (the "tank re-check").
const hexCenter=p=>({cx:p.x+((p.y&1)?.5:0),cy:p.y*.866});
const actualDistance=(a,b)=>{const A=hexCenter(a),B=hexCenter(b);return Math.hypot(A.cx-B.cx,A.cy-B.cy)};
const targetPriority=e=>e.role==='탱커'?2:e.role==='암살자'?0:1;
function stepMap(u,all,depth){
  const occupied=new Set(all.filter(p=>p.hp>0&&p!==u).map(p=>p.y*7+p.x)), steps=new Map([[u.y*7+u.x,0]]), queue=[{x:u.x,y:u.y}];
  for(let i=0;i<queue.length;i++){const at=queue[i],s=steps.get(at.y*7+at.x);
    for(const {x,y} of neighbors(at)){const key=y*7+x;if(x<0||x>6||y<0||y>=depth*2||steps.has(key)||occupied.has(key))continue;steps.set(key,s+1);queue.push({x,y})}}
  return steps;
}
function pickTarget(u,candidates,all,depth,reach){
  const map=stepMap(u,all,depth);
  const rows=candidates.map(e=>{let steps=Infinity;for(const [key,s] of map)if(s<steps){const x=key%7,y=(key-x)/7;if(distance({x,y},e)<=reach)steps=s}
    return {e,steps,hex:distance(u,e),act:actualDistance(u,e),pri:targetPriority(e),front:(u.side?e.y>u.y:e.y<u.y)?1:0,prev:e.uid===u.target?1:0}});
  let pool=rows.filter(r=>r.steps<Infinity);if(!pool.length)pool=rows;
  const act=(a,b)=>Math.abs(a.act-b.act)<.05?0:a.act-b.act;
  pool.sort((a,b)=>a.steps-b.steps||a.hex-b.hex||act(a,b)||b.pri-a.pri||b.front-a.front||b.prev-a.prev);
  const best=pool[0];if(!best)return null;
  const near=pool.filter(r=>r===best||distance(r.e,best.e)<=1);
  near.sort((a,b)=>a.steps-b.steps||a.hex-b.hex||b.pri-a.pri||act(a,b)||b.front-a.front||b.prev-a.prev);
  return near[0].e;
}
function nextStep(u,target,all,depth,reach=u.range) {
  const occupied=new Set(all.filter(p=>p.hp>0 && p!==u).map(p=>p.y*7+p.x));
  const seen=new Set([u.y*7+u.x]);const queue=[{x:u.x,y:u.y,first:null}];
  for(let i=0;i<queue.length;i++){
    const at=queue[i];
    if(at.first && distance(at,target)<=reach)return at.first;
    const steps=[];
    for(const {x,y} of neighbors(at)){
      const key=y*7+x;
      if(x<0||x>6||y<0||y>=depth*2||seen.has(key)||occupied.has(key))continue;
      seen.add(key);steps.push({x,y,first:at.first??{x,y}});
    }
    steps.sort((a,b)=>distance(a,target)-distance(b,target));queue.push(...steps);
  }
}
function heal(u,value,time,source=u,move=''){
  if(u.hp<=0)return;
  const old=u.hp;
  u.hp=Math.min(u.maxHp,u.hp+value*(u.wound>time?.5:1));
  if(u.hp>old)u.log?.(source,'회복',u,'heal',{amount:u.hp-old,...(move?{move,skillName:move}:{})});
  if(u.hp>old && has(u,'구근'))u.bulbUntil=time+6;
}
export function incomingPp(pre,post,bonus=0){return Math.min(42.5,.01*pre+.03*post)*(1+bonus)}
function pp(u,value,time,reason='기술·장비',ignoreLock=false){
  if(!ignoreLock && time<u.manaLockUntil)return;
  const before=u.pp;u.pp=Math.min(u.maxPp,u.pp+value);
  if(u.pp>before)u.log?.(u,'PP 회복',u,'pp',{amount:u.pp-before,reason});
  if(u.pp>before && has(u,'검은오물'))heal(u,(u.pp-before)*1.0,time);
}
// Crowd control kinds: stun (no actions), root (cannot move, can still attack/cast),
// airborne (lifted into the air: no actions, shown rising and landing).
function control(u,target,duration,time,kind='stun'){
  if(target.hp<=0||target.ccImmune)return;
  if(target.unstoppable>time)return; // 클리어참: 저지 불가
  if(kind==='root'){target.root=Math.max(target.root,time+duration);u.log?.(u,'속박',target,'status',{status:'root',duration});}
  else{target.stun=Math.max(target.stun,time+duration);if(kind==='airborne')target.air=Math.max(target.air,time+duration);u.log?.(u,kind==='airborne'?'에어본':'기절',target,'status',{status:kind==='airborne'?'airborne':'stun',duration});}
  if(has(u,'왕의징표석'))u.bonusHit(target,130,'true','왕의징표석');
}
function dot(u,target,amount,ticks,key='기술',kind='magic'){
  const old=target.dots.find(effect=>effect.owner===u&&effect.key===key);
  if(old){old.amount=Math.max(old.amount,amount);old.remaining=Math.max(old.remaining,ticks);return}
  target.dots.push({owner:u,key,kind,amount,remaining:ticks,next:u.now()+.5});
  u.log?.(u,key,target,'status',{status:'dot',duration:ticks*.5});
}
function stacks(u,key,max=Infinity){u.stacks[key]=Math.min(max,(u.stacks[key]??0)+1);return u.stacks[key]}
const activeStatus=(u,time)=>[['airborne',u.air],['stun',u.air>time?0:u.stun],['root',u.root],['slow',u.slow],['wound',u.wound],['burn',u.burnUntil],['bleed',u.dots?.some(d=>(rules.bleedKeys||[]).includes(d.key)&&d.remaining>0)?Infinity:0],['weaken',u.weak],['taunt',u.taunt],['guard',u.guard],['hidden',u.hide],['haste',u.buffEnd],['unstoppable',u.unstoppable],['timestop',u.timeStop||0],['blind',u.blind||0],['smoke',u.smoke||0],['curse',u.curseUntil||0],['invulnerable',u.invuln]].filter(([,until])=>until>time).map(([key])=>key);
function currentPower(u){
  const extra=rules.powerBonus?.(u,bases[u.id])??0;
  return u.ap*(1+u.powerBuff+extra+(has(u,'구근')&&u.bulbUntil>(u.now?.()??0)?.50:0));
}
function attackSpeed(u,time){
  const fixed=rules.fixedSpeed?.(u,bases[u.id]);if(fixed!==undefined)return fixed;
  return u.speed*(1+(u.buffEnd>time?u.speedBuff:0)+(has(u,'주눅구슬')&&u.hp<=u.maxHp*.5?.35:0))*(u.slow>time&&!has(u,'통굽부츠')?1-(u.slowRate??.2):1)*(has(u,'통굽부츠')?1+.2*Math.min(1,time/3):1)*(rules.speedFactor?rules.speedFactor(u,time):1);
}
export function getUnitStats(piece){
  if(typeof piece==='string')piece={id:piece};
  const u=makeTeam([piece],0,4).units[0];if(!u)return null;
  return statLine(u);
}
function statLine(u){
  return {role:u.role,range:u.range,atk:currentAttack(u),ap:currentPower(u),def:u.def+u.armorBuff,res:u.res+u.resBuff,speed:attackSpeed(u,0),maxHp:u.maxHp,hp:u.hp,maxPp:u.maxPp,pp:u.pp,crit:u.crit,ppPerAttack:manaHit[u.role],ppPerSecond:u.role==='전문가'?18:0};
}
// Start-of-combat stats for every piece on a board, with traits and augments applied (for the stat breakdown UI).
export function getTeamStats(board,training={}){
  const team=makeTeam(board,0,4,training),out=new Map();
  for(const u of team.units)out.set(u.uid,statLine(u));
  return out;
}
export function getStarProgression(piece){
  if(typeof piece==='string')piece={id:piece};
  const data=byId.get(unitId(piece));
  if(!data)return [];
  return [1,2,3].map(star=>{
    const stats=getUnitStats({...piece,star});
    const spell=previewSpell(data.id,star,data.role.startsWith('공격력'),stats.atk,stats.ap);
    return {star,copies:3**(star-1),stats,...spell};
  });
}
export function fight(boardA,boardB,seed=0,training=[],gearTimeline=[]){
  const depth=Math.max(3,Math.ceil(Math.max(boardA.length,boardB.length,...[...boardA,...boardB].filter(Boolean).map(p=>(p.pos??0)+1))/7));
  const teams=[makeTeam(boardA,0,depth,training[0]),makeTeam(boardB,1,depth,training[1])],all=teams.flatMap(t=>t.units),rng=random(seed),frames=[];
  let events=[],time=0;
  const emit=(u,action,target,type='status',extra={})=>events.push({time,side:u.side,id:u.id,uid:u.uid,source:u.uid,action,target:target?.uid??null,from:point(u),to:point(target??u),type,...(target?{hpAfter:Math.max(0,Math.round(target.hp)),ppAfter:Math.round(target.pp),shieldAfter:Math.round(target.shield)}:{}),...extra});
  for(const u of all){u.now=()=>time;u.log=emit;u.bonusHit=(t,raw,kind,name)=>damage(u,t,raw,kind,true,false,name);}
  const initialEquipment=Object.fromEntries(all.map(u=>[u.uid,[...u.items]]));
  const gear=gearTimeline.filter(e=>Number.isFinite(e.at)&&Array.isArray(e.items)).slice().sort((a,b)=>a.at-b.at);
  function equip(entry){
    const u=all.find(p=>p.uid===entry.uid&&(entry.side==null||entry.side===p.side));
    if(!u)return;
    const profile=items=>makeTeam([{id:u.id,star:u.star,items}],u.side,depth).units[0];
    const prev=profile(u.items),next=profile(entry.items);
    for(const k of ['maxHp','atk','ap','def','res','speed','range','crit','critDmg','maxPp'])u[k]+=next[k]-prev[k];
    if(u.hp>0){
      u.hp=Math.max(1,Math.min(u.maxHp,u.hp+next.maxHp-prev.maxHp));
      if(!has(u,'생명의구슬')&&entry.items.includes('생명의구슬'))u.hp=Math.min(u.hp,.85*u.maxHp);
      
      u.pp=Math.min(u.pp,u.maxPp);
      if(next.pp>prev.pp)pp(u,next.pp-prev.pp,time,'장비 장착',true);
    }
    u.items=[...entry.items];
    emit(u,'장비 장착',u,'equip',{items:[...u.items]});
  }
  const pending=[];
  const after=(delay,fn)=>pending.push({at:Math.round((time+delay)*10)/10,fn});
  const moveEvent=(u,from,action='이동')=>{if(u.x!==from.x||u.y!==from.y)emit(u,action,u,'move',{from,to:point(u),duration:action==='이동'?.36:.2})};
  const free=(p,self)=>p.x>=0&&p.x<7&&p.y>=0&&p.y<depth*2&&!all.some(e=>e!==self&&e.hp>0&&e.x===p.x&&e.y===p.y);
  function dash(u,t){const choices=neighbors(t).filter(p=>free(p,u)).sort((a,b)=>distance(a,u)-distance(b,u));if(choices.length){const from=point(u);Object.assign(u,choices[0]);moveEvent(u,from,'돌진')}}
  function projectile(u,target,action,kind,delay,fn){emit(u,action,target,'projectile',{kind,duration:delay});after(delay,fn)}
  // A team is still in the fight while a real (non-object) unit stands or is about to come back.
  const standing=team=>team.units.some(u=>!u.inert&&(u.hp>0||(u.reviveAt??0)>time));
  // Rebuild a unit in place from a piece (season respawns): fresh stats, same uid and cell.
  function respawn(u,piece,mult=1){
    const at={x:u.x,y:u.y,uid:u.uid,front:u.front},nu=makeUnit({...piece,uid:u.uid,pos:u.pos},u.pos,u.side,depth,u.team);
    for(const k of Object.keys(u))if(!(k in nu))delete u[k];
    Object.assign(u,nu,at);
    u.maxHp*=mult;u.hp=u.maxHp;u.atk*=mult;u.ap*=mult;u.reviveAt=0;
    u.now=()=>time;u.log=emit;u.bonusHit=(t,raw,kind,name)=>damage(u,t,raw,kind,true,false,name);
    emit(u,'부활',u,'cast',{move:'부활'});
    return u;
  }
  const battleApi={emit,after,damage:(...a)=>damage(...a),applyHit:(...a)=>impact(...a),impact:(...a)=>impact(...a),projectile,dash,free,moveEvent,teams,all,depth,rng,burn:(...a)=>burn(...a),
    control,dot,stacks,heal,pp,living,around,distance,cone,castLine,neighbors,point,trait,currentAttack,currentPower,spellFootprint,castReach,bases,scaledSpellPower,respawn,attackSpeed,resistance,now:()=>time};
  // 시즌 전투 규칙 = 기본 규칙 위에 시즌이 준 항목을 덮어쓴 것
  const baseRules=defaultBattle(battleApi),ownRules=rules.battle?.(battleApi)||{};
  const R={...baseRules,...ownRules,setTime(t){baseRules.setTime(t);ownRules.setTime?.(t)}};
  const cast=(...a)=>R.cast(...a);

  function frame(){
    for(const u of all){
      const statuses=activeStatus(u,time);
      for(const status of statuses.filter(key=>!(u.lastStatus??[]).includes(key))){
        if(!events.some(e=>e.type==='status'&&e.target===u.uid&&e.status===status))emit(u,'상태 변화',u,'status',{status});
      }
      u.lastStatus=statuses;
    }
    frames.push({time,events,units:all.map(u=>({uid:u.uid,side:u.side,pos:u.pos,x:u.x,y:u.y,id:u.id,star:u.star,hp:Math.max(0,Math.round(u.hp)),maxHp:Math.round(u.maxHp),pp:Math.round(u.pp),maxPp:Math.round(u.maxPp),shield:Math.round(u.shield),status:activeStatus(u,time),form:rules.formOf?.(u)??null,...(u.inert?{obj:true}:{}),role:u.role,range:u.range,atk:Math.round(currentAttack(u)),ap:Math.round(currentPower(u)),def:Math.round(resistance(u,true)),res:Math.round(resistance(u,false)),speed:attackSpeed(u,time)}))});events=[];
  }
  // TFT Burn: a percent of the target's max HP as true damage every second. The strongest burn applies.
  function burn(source,target,rate,duration){
    if(target.hp<=0)return;
    if(!(target.burnUntil>time)||rate>=target.burnRate){target.burnRate=rate;target.burnOwner=source}
    target.burnUntil=Math.max(target.burnUntil||0,time+duration);
  }
  const applyHit=(...a)=>impact(...a);
  function impact(source,target,amount,label,kind,critical=false,skill=false,move='',pre=amount){
    if(target.hp<=0 || amount<=0)return 0;
    if(target.invuln>time)return 0; // 은밀망토: 무적
    const absorbed=Math.min(amount,target.shield);
    target.shield-=absorbed;
    if(absorbed>0&&target.shield<=0.5)R.shieldBroken?.(target);
    const actual=Math.min(target.hp,amount-absorbed);
    target.hp-=actual;
    emit(source,label,target,'damage',{amount:actual,absorbed,kind,critical,skill,...(move?{move,skillName:move}:{})});
    if(target.hp>0){
      const bonus=R.hitPp(target)+(has(target,'큰뿌리')?.75:0);
      pp(target,incomingPp(pre,actual+absorbed,bonus),time,'피격');
    }
    if(target.hp<=0)emit(target,'전투 불능',source,'ko');
    R.afterImpact(source,target);
    if(target.hp>0 && has(target,'기합의띠') && target.hp<=target.maxHp*.25 && !target.stacks.sash){target.healTicks=4;target.stacks.sash=1}
    return actual;
  }
  function damage(u,t,raw,kind,skill=false,forceCrit=false,bonusName='',move=''){
    if(t.hp<=0)return 0;
    if(!skill && has(t,'반짝가루') && rng()<.25){emit(t,'회피',u);return -1}
    let rawCrit=u.crit;for(const x of R.critTerms(u))rawCrit+=x;
    // TFT rules: crit chance above 100% becomes crit damage at 2:1, and each extra source that lets
    // skills crit (악 / 초점렌즈 / 예리한손톱 beyond the first) gives +10% crit damage instead.
    const crit=Math.min(1,rawCrit),overCrit=Math.max(0,rawCrit-1)/2;
    const skillCritSources=R.skillCrit(u)+u.items.filter(n=>n==='초점렌즈'||n==='예리한손톱').length,dupCrit=Math.max(0,skillCritSources-1)*.1;
    const critical=!bonusName&&!has(u,'허탕보험')&&(forceCrit||((!skill||skillCritSources)&&rng()<crit));
    let critMult=1.5+(u.critDmg||0);critMult+=R.critDamage(u);critMult+=overCrit;critMult+=dupCrit;
    let n=raw*(critical?critMult:1);
    let amp=1+(has(u,'허탕보험')?Math.min(1,crit)*.55:0)+(has(u,'생명의구슬')?.25:0);for(const x of R.ampTerms(u,t))amp+=x;
    n*=amp;
    if(u.weak>time)n*=1-(u.weakness??.15);
    if(has(u,'예리한이빨'))(u.fangMarks??=new Set()).add(t.uid);
    if(has(t,'예리한이빨')&&t.fangMarks?.has(u.uid))n*=.85;
    if(has(u,'구애스카프'))n*=.90;if(has(u,'돌격조끼'))n*=.95;
    if(kind==='physical' && has(u,'구애머리띠'))n*=1.18;if(kind==='magic' && has(u,'구애안경'))n*=1.26;
    n*=R.outFactor(u,t);
    n*=R.takenFactor(u,t,kind,skill);
    let pre=n;
    const reduction=resistance(t,kind==='physical');
    const pierce=skill&&!bonusName?R.pierce(u):0;
    if(kind!=='true')n*=pierce+(1-pierce)*100/(100+Math.max(0,reduction));
    R.guardTrack(t,raw);
    if(t.guard>time)n*=.68;
    if(kind==='magic'&&has(t,'돌격조끼'))n*=.78;
    if(has(t,'검은우산')&&t.hp>=t.maxHp*.5)n*=.80;
    if(has(t,'울퉁불퉁멧')){const blocked=Math.min(4,n-1);n-=blocked;if(blocked>0)impact(t,u,blocked,'울퉁불퉁멧 반사','true')}
    ({n,pre}=R.cover(u,t,n,pre,kind,skill));
    const actual=impact(u,t,n,bonusName||'피해',kind,critical,skill,move,pre);
    const life=R.lifeSteal(u,has(u,'조개껍질방울')?.15:0);
    if(life)heal(u,actual*life,time);
    if(bonusName)return actual;
    R.afterDamage(u,t);
    if(!has(t,'클리어참')){
      if(has(u,'심해의비늘'))t.resShred=Math.max(t.resShred,.40);
      if(critical&&has(u,'달인의띠')||R.shred(u)){const f=Math.max(critical&&has(u,'달인의띠')?.30:0,R.shred(u));t.resShred=Math.max(t.resShred,f);t.armorShred=Math.max(t.armorShred,f)}
    }
    if(!skill){
      R.attackHitEarly(u,t);
      if(has(u,'화염구슬')){t.wound=time+3;dot(u,t,currentAttack(u)*.08,4,'화염구슬');burn(u,t,.007,5)}
      R.attackHitLate(u,t);
    }
    if(skill)R.skillHit(u,t);
    if(has(t,'약점보험')){const key=skill?'policyDef':'policyRes';if((t.stacks[key]??0)<6){stacks(t,key);if(skill)t.armorBuff+=5;else t.resBuff+=5}}
    if(skill&&has(t,'빛이끼')&&(t.stacks.moss??0)<3){stacks(t,'moss');t.resBuff+=10;t.armorBuff+=10}
    if(has(t,'풍선')&&!t.stacks.balloon){t.balloonTicks=7;t.stacks.balloon=1}
    R.hitTaken(t);
    return actual;
  }
  R.battleStart();
  frame();
  for(let tick=1;tick<=400;tick++){
    time=tick/10;R.setTime(time);
    while(gear.length&&gear[0].at<=time)equip(gear.shift());
    for(let j=0;j<pending.length;){if(pending[j].at<=time){pending.splice(j,1)[0].fn()}else j++}
    if(teams.some(team=>!standing(team))){if(events.length)frame();break;}
    const order=living(all).map(u=>({u,g:u.role==='전사'||u.role==='암살자'?0:1,tie:rng()})).sort((a,b)=>a.g-b.g||b.u.speed-a.u.speed||a.tie-b.tie);
    for(const {u} of order){
      if(u.hp<=0)continue;
      const enemies=living(teams[1-u.side].units).filter(e=>e.hide<=time);
      const allies=living(u.team.units);
      for(const effect of u.dots){
        if(effect.next>time+.001||u.hp<=0)continue;
        effect.remaining--;effect.next+=.5;
        damage(effect.owner,u,effect.amount,effect.kind,true,false,effect.key,effect.owner.data.skill.split(' / ').includes(effect.key)?effect.key:'');
      }
      u.dots=u.dots.filter(effect=>effect.remaining>0);
      if(u.hp<=0)continue;
      if(u.healTicks>0&&tick%5===0){u.healTicks--;heal(u,u.maxHp*.04,time)}
      if(u.balloonTicks>0&&tick%5===0){u.balloonTicks--;pp(u,5,time)}
      if(u.burnUntil>time && tick%10===0 && u.burnOwner)applyHit(u.burnOwner,u,u.maxHp*u.burnRate,'불태우기','true');
      if(u.hp<=0)continue;
      if(has(u,'방진고글') && tick%10===0)for(const e of around(enemies,u,1)){damage(u,e,u.maxHp*.012,'magic',true);if(!has(e,'클리어참'))e.armorShred=Math.max(e.armorShred,.2)}
      R.tickUnit(u,enemies,allies);
      if(u.inert||u.hp<=0)continue; // placed objects (season) never act
      if(tick%10===0 && u.role==='전문가')pp(u,18,time,'시간 회복');
      if(u.stun>time || u.hide>time&&u.lurks)continue;
      const sorted=living(enemies).sort((a,b)=>(u.ignoreTaunt?0:Number(b.taunt>time&&distance(b,u)<=2)-Number(a.taunt>time&&distance(a,u)<=2))||distance(a,u)-distance(b,u)||a.hp-b.hp);
      let t=sorted[0];if(!t)continue;
      const taunter=!u.ignoreTaunt&&t.taunt>time&&distance(t,u)<=2;
      const locked=sorted.find(e=>e.uid===u.target), pickReach=u.pp>=u.maxPp?Math.min(u.range,castReach(u)):u.range;
      // Keep the current target while it is in range; otherwise re-pick (every step until in range).
      if(!taunter){if(locked && distance(u,locked)<=pickReach)t=locked;else t=pickTarget(u,sorted,all,depth,pickReach)||t;}
      u.target=t.uid;
      if(R.preAct(u,t,sorted,allies))continue;
      if(u.channelTarget){
        if(u.channelTarget.hp>0 && u.hp>u.channelHp-u.maxHp*.2){if(tick%5===0)for(const e of (bases[u.id].shape&&bases[u.id].shape!=='native'?spellFootprint(bases[u.id].shape,bases[u.id].radius,u,u.channelTarget,sorted):cone(u,u.channelTarget,sorted,3)))damage(u,e,currentAttack(u)*u.spell.utility/100,'magic',true,false,'',u.channelMove||'정신집중');continue}
        u.channelTarget=null;
      }
      if(u.pp>=u.maxPp && distance(u,t)<=castReach(u)){cast(u,t,sorted,allies);u.cd=time+.4;continue}
      if(u.role==='전문가'&&!(u.pp>=u.maxPp && distance(u,t)>castReach(u)))continue;
      if(u.cd>time)continue;
      const reach=u.pp>=u.maxPp?Math.min(u.range,castReach(u)):u.range;
      if(distance(u,t)>reach){
        if(u.root>time){u.cd=time+.2;continue}
        if(!R.chase(u,t)){const from=point(u);let step;for(const goal of [t,...sorted.filter(e=>e!==t)]){step=nextStep(u,goal,all,depth,reach);if(step)break}if(step)Object.assign(u,step);moveEvent(u,from)}
        u.cd=time+R.moveDelay(u,has(u,'통굽부츠')?.5:.75);continue;
      }
      if(u.blind>time){u.cd=time+.2;continue} // 실명: no basic attacks
      emit(u,'공격',t,'attack',{duration:.2});
      pp(u,manaHit[u.role]*(1+R.attackPp(u)),time,'일반 공격 시작');
      const amount=R.attackAmount(u,currentAttack(u));
      const impact=()=>{
        if(t.hp<=0)return;
        const landed=damage(u,t,amount*R.attackFactor(u),R.attackKind(u));
        if(landed<0)return;
        const cfg=bases[u.id];
        const strikeTargets=(original)=>cfg.shape&&cfg.shape!=='native'?spellFootprint(cfg.shape,cfg.radius,u,t,living(teams[1-u.side].units)):original;
        R.attackLanded(u,t,amount,strikeTargets);
        u.attackCount=(u.attackCount??0)+1;
        if(has(u,'펀치글러브')&&u.attackCount%3===0)u.bonusHit(t,currentAttack(u)*.6+20,'physical','펀치글러브');
        R.attackLandedLate(u,t,amount,sorted,strikeTargets);
      };
      const ranged=distance(u,t)>1;
      if(ranged)after(.2,()=>{if(u.hp>0&&u.stun<=time)projectile(u,t,'일반 공격',R.attackKind(u),Math.max(.1,distance(u,t)*.1),impact)});
      else after(.2,()=>{if(u.hp>0&&u.stun<=time)impact()});
      const speed=attackSpeed(u,time);
      u.cd=time+1/Math.max(.25,speed);
    }
    if(tick%5===0||teams.some(team=>!standing(team)))frame();
  }
  const survivors=teams.map(t=>living(t.units).filter(u=>!u.inert).length);
  const remaining=teams.map(t=>t.units.filter(u=>!u.inert).reduce((sum,u)=>sum+u.hp,0));
  const winner=remaining[0]===remaining[1]?-1:remaining[0]>remaining[1]?0:1;
  return {equipment:initialEquipment,fxVersion:1,winner,survivors,rows:depth*2,cols:7,frames};
}
export const simulate=fight;
export {skillFormula} from './combat-profile.mjs';
