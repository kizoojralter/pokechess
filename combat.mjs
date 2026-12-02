import {adStar,hpStar,spellTier,previewSpell,scaledSpellPower} from './combat-profile.mjs';
import {getTraitCounts} from './training.mjs';
import {allUnits as catalog, traits, recipes} from './data.mjs';
import {unitId} from './eevee.mjs';

import {bases} from './unit-bases.mjs';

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
const roleOf=data=>data.id==='아르세우스'?'전문가':data.role.split(' ').at(-1);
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
function makeTeam(board,side,depth,training={}) {
  const team={units:[],bonus:{},earth:0,hail:false};
  board.forEach((piece,index)=>{
    if(!piece || !byId.has(unitId(piece))) return;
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
    if(u.id==='글레이시아'){u.ap*=1+(u.speed-base.speed);u.speed=base.speed}
    team.units.push(u);
  });
  const counts=getTraitCounts(team.units,training);
  for(const t of traits)team.bonus[t.name]=t.thresholds.filter(required=>(counts[t.name]??0)>=required).length;
  // 베이비친구: every star level of every deployed baby friend makes all of them stronger.
  const babyStars=team.units.filter(x=>x.data.traits.includes('베이비친구')).reduce((n,x)=>n+x.star,0);
  for(const u of team.units){
    const normal=u.data.traits.includes('노말')?team.bonus['노말']:0;
    if(normal){u.speed*=1.10;if(normal>=2){u.atk*=1.12;u.ap*=1.12}if(normal>=3)u.maxPp=Math.max(30,Math.round(u.maxPp*.9));if(normal>=4)u.stacks.normalDamage=.15}
    const baby=u.data.traits.includes('베이비친구')?team.bonus['베이비친구']:0;
    if(baby){const f=babyStars*tier(baby,.034,.036,.038);u.maxHp*=1+f;u.hp*=1+f;u.atk*=1+f;u.ap*=1+f;u.stacks.babyBonus=f}
    if(team.bonus['응고'])u.armorBuff+=tier(team.bonus['응고'],7,13,22)*(u.data.traits.includes('응고')?2:1);
  }
  for(const u of team.units)u.front=(u.pos??0)<14;
  const grass=team.units.find(u=>u.data.traits.includes('풀') && u.pos===3);
  if(grass && team.bonus['풀']){
    const fraction=tier(team.bonus['풀'],.09,.13,.19,.26);
    const add=Object.fromEntries(['maxHp','atk','ap','def','res','speed'].map(k=>[k,grass[k]*fraction]));
    for(const u of team.units.filter(x=>x.data.traits.includes('풀'))){for(const k in add)u[k]+=add[k];u.hp+=add.maxHp;u.grassBlessed=true}
  }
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
  if(target.hp<=0||target.id==='아르세우스')return;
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
const activeStatus=(u,time)=>[['airborne',u.air],['stun',u.air>time?0:u.stun],['root',u.root],['slow',u.slow],['wound',u.wound],['burn',u.burnUntil],['bleed',u.dots?.some(d=>d.key==='상처'&&d.remaining>0)?Infinity:0],['weaken',u.weak],['taunt',u.taunt],['guard',u.guard],['hidden',u.hide],['haste',u.buffEnd],['unstoppable',u.unstoppable],['timestop',u.timeStop||0],['invulnerable',u.invuln]].filter(([,until])=>until>time).map(([key])=>key);
function currentPower(u){
  const extra=u.id==='글레이시아'?Math.max(0,u.speed-bases[u.id].speed)+(has(u,'주눅구슬')&&u.hp<=u.maxHp*.5?.35:0):0;
  return u.ap*(1+u.powerBuff+extra+(has(u,'구근')&&u.bulbUntil>(u.now?.()??0)?.50:0));
}
function attackSpeed(u,time){
  if(u.id==='글레이시아')return bases[u.id].speed;
  return u.speed*(1+(u.buffEnd>time?u.speedBuff:0)+(has(u,'주눅구슬')&&u.hp<=u.maxHp*.5?.35:0))*(u.slow>time&&!has(u,'통굽부츠')?1-(u.slowRate??.2):1)*(has(u,'통굽부츠')?1+.2*Math.min(1,time/3):1)*(u.id==='한카리아스'&&u.buffEnd<=time&&time<u.buffEnd+2?.65:1);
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
  // 미러코트: when Uxie's shield breaks, stars hit three random enemies and briefly knock them up.
  function mirrorBurst(u,power){const foes=living(teams[1-u.side].units);for(let i=foes.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[foes[i],foes[j]]=[foes[j],foes[i]]}foes.slice(0,3).forEach((e,k)=>projectile(u,e,'미러코트','magic',.15+k*.08,()=>{if(e.hp<=0)return;damage(u,e,power*.6,'magic',true,false,'','미러코트');control(u,e,.75,time,'airborne')}))}
  function projectile(u,target,action,kind,delay,fn){emit(u,action,target,'projectile',{kind,duration:delay});after(delay,fn)}

  function frame(){
    for(const u of all){
      const statuses=activeStatus(u,time);
      for(const status of statuses.filter(key=>!(u.lastStatus??[]).includes(key))){
        if(!events.some(e=>e.type==='status'&&e.target===u.uid&&e.status===status))emit(u,'상태 변화',u,'status',{status});
      }
      u.lastStatus=statuses;
    }
    frames.push({time,events,units:all.map(u=>({uid:u.uid,side:u.side,pos:u.pos,x:u.x,y:u.y,id:u.id,star:u.star,hp:Math.max(0,Math.round(u.hp)),maxHp:Math.round(u.maxHp),pp:Math.round(u.pp),maxPp:Math.round(u.maxPp),shield:Math.round(u.shield),status:activeStatus(u,time),form:u.stacks.origin?'오리진폼':u.id==='쉐이미'?(u.pos<14?'스카이폼':'랜드폼'):null,role:u.role,range:u.range,atk:Math.round(currentAttack(u)),ap:Math.round(currentPower(u)),def:Math.round(resistance(u,true)),res:Math.round(resistance(u,false)),speed:attackSpeed(u,time)}))});events=[];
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
    if(target.mirror&&absorbed>0&&target.shield<=0.5){const m=target.mirror;target.mirror=null;mirrorBurst(target,m.power)}
    const actual=Math.min(target.hp,amount-absorbed);
    target.hp-=actual;
    emit(source,label,target,'damage',{amount:actual,absorbed,kind,critical,skill,...(move?{move,skillName:move}:{})});
    if(target.hp>0){
      const bonus=(target.front?tier(trait(target,'강철'),.2,.35,.5,.75):0)+(has(target,'큰뿌리')?.75:0);
      pp(target,incomingPp(pre,actual+absorbed,bonus),time,'피격');
    }
    if(target.hp<=0)emit(target,'전투 불능',source,'ko');
    if(target.hp<=0&&target.id==='유크시'&&!target.team.mystic){target.team.mystic=true; // 신비의힘: once per team, however many 유크시
      for(const e of living(teams[1-target.side].units)){for(const k of ['atk','ap','def','res'])e[k]*=.9;e.speed*=.9;}emit(target,'신비의힘',target,'cast',{move:'신비의힘'})}
    if(trait(target,'방벽') && target.hp>0 && target.hp<=target.maxHp*.6 && !target.stacks.bastion){const gain=target.maxHp*tier(trait(target,'방벽'),.14,.21,.30);target.shield+=gain;target.lastGain=gain;if(has(target,'구근'))target.bulbUntil=time+6;target.armorBuff+=18;target.resBuff+=18;target.stacks.bastion=1;emit(target,'방벽',target,'status',{status:'shield',amount:target.shield,gain:Math.round(target.lastGain)})}
    if(target.hp>0 && has(target,'기합의띠') && target.hp<=target.maxHp*.25 && !target.stacks.sash){target.healTicks=4;target.stacks.sash=1}
    return actual;
  }
  function damage(u,t,raw,kind,skill=false,forceCrit=false,bonusName='',move=''){
    if(t.hp<=0)return 0;
    if(!skill && has(t,'반짝가루') && rng()<.25){emit(t,'회피',u);return -1}
    const dark=trait(u,'악'),beast=trait(u,'야수'),rawCrit=u.crit+tier(dark,.15,.3)+tier(trait(u,'약점강타'),.5,.7,1.1)*Math.max(0,1-time/12);
    // TFT rules: crit chance above 100% becomes crit damage at 2:1, and each extra source that lets
    // skills crit (악 / 초점렌즈 / 예리한손톱 beyond the first) gives +10% crit damage instead.
    const crit=Math.min(1,rawCrit),overCrit=Math.max(0,rawCrit-1)/2;
    const skillCritSources=(dark?1:0)+u.items.filter(n=>n==='초점렌즈'||n==='예리한손톱').length,dupCrit=Math.max(0,skillCritSources-1)*.1;
    const critical=!bonusName&&!has(u,'허탕보험')&&(forceCrit||((!skill||skillCritSources)&&rng()<crit));
    let n=raw*(critical?1.5+(u.critDmg||0)+tier(dark,.25,.4)+overCrit+dupCrit:1);
    n*=1+(has(u,'허탕보험')?Math.min(1,crit)*.55:0)+(has(u,'생명의구슬')?.25:0)+tier(trait(u,'왜곡'),.06,.11,.16)*distance(u,t)+(u.stacks.normalDamage??0);
    if(u.weak>time)n*=1-(u.weakness??.15);
    if(has(u,'예리한이빨'))(u.fangMarks??=new Set()).add(t.uid);
    if(has(t,'예리한이빨')&&t.fangMarks?.has(u.uid))n*=.85;
    if(has(u,'구애스카프'))n*=.90;if(has(u,'돌격조끼'))n*=.95;
    if(kind==='physical' && has(u,'구애머리띠'))n*=1.18;if(kind==='magic' && has(u,'구애안경'))n*=1.26;
    if(u.id==='다크라이'&&(t.stun>time||t.root>time||t.slow>time||teams[1-t.side].units.some(e=>e.hp>0&&e.taunt>time&&distance(t,e)<=2)))n*=1.25;
    let pre=n;
    const reduction=resistance(t,kind==='physical');
    const pierce=skill&&!bonusName?tier(trait(u,'드래곤'),.18,.3,.5):0;
    if(kind!=='true')n*=pierce+(1-pierce)*100/(100+Math.max(0,reduction));
    if(t.id==='바리톱스'&&t.guard>time)t.stacks.absorbed=(t.stacks.absorbed??0)+raw;
    if(t.guard>time)n*=.68;
    if(kind==='magic'&&has(t,'돌격조끼'))n*=.78;
    if(has(t,'검은우산')&&t.hp>=t.maxHp*.5)n*=.80;
    if(has(t,'울퉁불퉁멧')){const blocked=Math.min(4,n-1);n-=blocked;if(blocked>0)impact(t,u,blocked,'울퉁불퉁멧 반사','true')}
    const cover=t.team.units.find(a=>a!==t&&a.hp>0&&a.id==='바리톱스'&&a.guard>time&&distance(a,t)<=1);
    if(cover){const absorbed=n*.32;impact(u,cover,absorbed,'메탈버스트 보호',kind,false,skill,'',pre*.32);pre*=.68;cover.stacks.absorbed=(cover.stacks.absorbed??0)+absorbed;n-=absorbed}
    const actual=impact(u,t,n,bonusName||'피해',kind,critical,skill,move,pre);
    const life=tier(beast,.1,.18,.25)+(has(u,'조개껍질방울')?.15:0)+(u.id==='한카리아스'&&u.buffEnd>time?.22:0);
    if(life)heal(u,actual*life,time);
    if(bonusName)return actual;
    if(beast && t.hp>0 && t.hp<=t.maxHp*.28){const extra=u.bonusHit(t,currentAttack(u)*.12,'physical','야수');heal(u,extra,time)}
    if(!has(t,'클리어참')){
      if(has(u,'심해의비늘'))t.resShred=Math.max(t.resShred,.40);
      if(critical&&has(u,'달인의띠')||trait(u,'날카로움')){const f=Math.max(critical&&has(u,'달인의띠')?.30:0,tier(trait(u,'날카로움'),.12,.3,.4));t.resShred=Math.max(t.resShred,f);t.armorShred=Math.max(t.armorShred,f)}
    }
    if(!skill){
      const bite=trait(u,'부서트리기');if(bite){t.wound=Math.max(t.wound,time+4);if(!has(t,'클리어참')&&!has(t,'통굽부츠')){t.slow=Math.max(t.slow,time+4);t.slowRate=Math.max(t.slow>time?t.slowRate??0:0,tier(bite,.25,.4))}}
      if(has(u,'화염구슬')){t.wound=time+3;dot(u,t,currentAttack(u)*.08,4,'화염구슬');burn(u,t,.007,5)}
      if(trait(u,'악몽')&&!has(t,'클리어참')&&!t.stacks.nightmare){t.maxPp*=trait(u,'악몽')===2?1.45:1.25;t.stacks.nightmare=1}
    }
    if(skill && trait(u,'불꽃')){burn(u,t,tier(trait(u,'불꽃'),.01,.015,.022),5);if(!has(t,'클리어참')){t.weak=time+3;t.weakness=tier(trait(u,'불꽃'),.21,.37,.53)}}
    if(skill && trait(u,'상처'))dot(u,t,u.ap*tier(trait(u,'상처'),.12,.19,.30),5,'상처');
    if(has(t,'약점보험')){const key=skill?'policyDef':'policyRes';if((t.stacks[key]??0)<6){stacks(t,key);if(skill)t.armorBuff+=5;else t.resBuff+=5}}
    if(skill&&has(t,'빛이끼')&&(t.stacks.moss??0)<3){stacks(t,'moss');t.resBuff+=10;t.armorBuff+=10}
    if(has(t,'풍선')&&!t.stacks.balloon){t.balloonTicks=7;t.stacks.balloon=1}
    if(t.team.bonus['응고']&&(t.stacks.coag??0)<20){stacks(t,'coag');t.armorBuff+=tier(t.team.bonus['응고'],1,2,3)*(trait(t,'응고')?2:1)}
    return actual;
  }
  function cast(u,t,enemies,allies){
    const id=u.id,skill=u.data.skill.split(' / '),origin=id==='기라티나'&&u.hp<=u.maxHp*.5;
    if(origin)u.stacks.origin=1;
    const sky=id==='쉐이미' && Math.floor(u.pos/7)<2;
    const label=skill[(u.stacks.origin || id==='쉐이미'&&!sky)?1:0]??skill[0];
    const candidates=bases[id].spellRange?enemies.filter(e=>distance(u,e)<=castReach(u)):enemies;
    if(!candidates.length)return;
    const far=[...candidates].sort((a,b)=>distance(b,u)-distance(a,u))[0];
    const packed=[...candidates].sort((a,b)=>around(enemies,b,1).length-around(enemies,a,1).length)[0];
    let aim=t;
    if(['거대코뿌리','초염몽','히드런','피츄'].includes(id)) aim=packed;
    else if(['야느와르몽','엠페르트','체리꼬','드래피온'].includes(id)) aim=far;
    else if(id==='토게키스') aim=candidates.filter(e=>distance(e,u)<=castReach(u)).sort((a,b)=>distance(b,u)-distance(a,u))[0]??t;
    else if(id==='폴리곤z') aim=candidates.reduce((a,b)=>a.hp>b.hp?a:b);
    else if(id==='눈여아') aim=candidates[Math.floor(rng()*candidates.length)];
    else if(['맘모꾸리','둥실라이드','파치리스','한카리아스','리피아','스컹탱크','로즈레이드','바리톱스'].includes(id)) aim=u;
    emit(u,label,aim,'cast',{move:label});
    const spent=u.pp;u.pp=0;u.manaLockUntil=time+1;emit(u,'PP 소비',u,'pp',{amount:-spent});u.casts+=u.stacks.origin?2:1;
    const physical=u.data.role.startsWith('공격력');
    let kind=physical?'physical':'magic',power=scaledSpellPower(u.id,u.star,physical,currentAttack(u),currentPower(u));
    const utility=u.spell.utility;
    if(has(u,'속임수주사위')&&(u.stacks.dice??0)<10){stacks(u,'dice');u.powerBuff+=.09}
    const config=bases[id],custom=config.shape&&config.shape!=='native';
    const focus=aim===u?t:aim;
    const selected=(native,center=focus)=>custom?spellFootprint(config.shape,config.radius,u,center,living(teams[1-u.side].units)):native;
    const perHit=(target,factor=1,critical=false)=>damage(u,target,power*factor,kind,true,critical,'',label);
    const single=(factor=1,target=t)=>{for(const e of selected([target],target))perHit(e,factor)};
    const crowdControl=(target,duration,kind='stun')=>selected([target],target).forEach(e=>control(u,e,duration,time,kind));
    const hit=(targets,factor=1,crit=false)=>selected(targets).forEach(e=>perHit(e,factor,crit));
    const area=(radius=1,center=t)=>around(enemies,center,radius);
    const line=target=>castLine(u,target,enemies);
    const weaken=(e,rate=.17)=>{if(!has(e,'클리어참')){e.weak=time+3;e.weakness=rate}};
    const slow=(e,seconds=3)=>{if(!has(e,'통굽부츠')&&!has(e,'클리어참')){e.slow=time+seconds;e.slowRate=(['글라이온','드래피온'].includes(id)?utility:25)/100}};
    const shred=e=>{if(!has(e,'클리어참'))e.resShred=Math.max(e.resShred,id==='에레키블'?utility/100:.30)};
    const buff=(speed,seconds)=>{if(u.id!=='글레이시아')u.speedBuff=speed;u.buffEnd=time+seconds};
    const displace=(e,dx,dy)=>{
      if(e.id==='아르세우스'||e.unstoppable>time)return;
      const x=Math.max(0,Math.min(6,e.x+dx)),y=Math.max(0,Math.min(2*depth-1,e.y+dy));
      if(free({x,y},e)){const from=point(e);e.x=x;e.y=y;moveEvent(e,from,'강제 이동')}
    };
    // ── 5-cost 3★ (TFT style): each legendary's skill becomes a board-deciding ultimate ──
    const mid={x:3,y:depth-.5}, foesNow=()=>living(teams[1-u.side].units);
    const strike=(e,factor,k)=>damage(u,e,power*factor,k,true,false,'',label);
    const execute=(e,name)=>{if(e.hp<=0||e.invuln>time)return;emit(u,name,e,'cast',{move:name,to:point(e)});applyHit(u,e,e.hp+e.shield,name,'true')};
    const ultimate=()=>{
      if(u.star<3)return false;
      switch(id){
        case '펄기아':{ // 공간절단: rapid cuts through every enemy in turn
          emit(u,'공간절단',u,'cast',{move:'공간절단',to:point(u)});
          foesNow().sort((a,b)=>distance(u,a)-distance(u,b)).forEach((e,i)=>after(.2+i*.12,()=>{if(e.hp<=0)return;emit(u,'공간절단 베기',e,'cast',{move:'공간절단 베기',from:point(u),to:point(e)});strike(e,2.2,'true')}));
          return true}
        case '디아루가':{ // 시간의포효: everyone but Dialga freezes, then time shatters on the enemies
          const dur=2.4;
          for(const x of living(all))if(x!==u){x.stun=Math.max(x.stun,time+dur);x.timeStop=time+dur}
          emit(u,'시간 정지',u,'cast',{move:'시간 정지',to:mid,duration:dur});
          after(dur,()=>{if(u.hp<=0)return;emit(u,'시간 붕괴',u,'cast',{move:'시간 붕괴',to:mid});foesNow().forEach(e=>strike(e,3.0,kind))});
          return true}
        case '기라티나':{ // 고스트홀: the whole floor opens and swallows enemies one by one
          u.guard=time+.6;
          emit(u,'고스트홀',u,'cast',{move:'고스트홀',to:mid});
          foesNow().sort((a,b)=>distance(u,a)-distance(u,b)).forEach((e,i)=>after(.7+i*.35,()=>execute(e,'고스트홀 흡수')));
          return true}
        case '아르세우스':{ // ascends, descends at the centre in a halo, judges every enemy at once
          const cells=[];for(let y=0;y<2*depth;y++)for(let x=0;x<7;x++)if(free({x,y},u))cells.push({x,y});
          cells.sort((a,b)=>Math.hypot(a.x-mid.x,a.y-mid.y)-Math.hypot(b.x-mid.x,b.y-mid.y));
          u.hide=Math.max(u.hide,time+1.3);u.invuln=Math.max(u.invuln||0,time+1.3);
          const from=point(u);if(cells[0]&&Math.hypot(cells[0].x-mid.x,cells[0].y-mid.y)<Math.hypot(u.x-mid.x,u.y-mid.y)){u.x=cells[0].x;u.y=cells[0].y}
          emit(u,'승천',u,'move',{from,to:point(u),duration:1.3});
          emit(u,'승천',u,'cast',{move:'승천',to:from});
          after(1.3,()=>{if(u.hp<=0)return;emit(u,'광배',u,'cast',{move:'광배',to:point(u)});
            foesNow().forEach(e=>projectile(u,e,'심판의뭉치','true',.3,()=>damage(u,e,power*1.8,'true',true,false,'',label)))});
          return true}
        case '쉐이미':{ // both forms at once, plus a huge shield for the whole team
          const amount=power*1.3;
          for(const a of living(u.team.units)){a.shield+=amount;emit(u,'감사의 꽃',a,'status',{status:'shield',amount:Math.round(amount),gain:Math.round(amount)})}
          emit(u,'감사의 꽃',u,'cast',{move:'감사의 꽃',to:point(u)});
          enemies.forEach(e=>strike(e,.42,'physical'));after(.5,()=>foesNow().forEach(e=>strike(e,.48,'magic')));
          const land=skill[1]??label;
          for(let i=0;i<4;i++)projectile(u,t,land,'magic',.2+i*.25,()=>{if(t.hp>0){strike(t,utility/4,'magic');if(!has(t,'클리어참'))t.flatResShred+=2.25}around(foesNow(),t,1).filter(e=>e!==t).forEach(e=>strike(e,.1625,'magic'))});
          return true}
        case '히드런':{ // wider magma, then every enemy is thrown high and blown up
          const center=point(packed);
          for(let n=1;n<=5;n++)after(n*.5,()=>{around(foesNow(),center,3).forEach(e=>perHit(e,.24));around(living(u.team.units),center,3).forEach(a=>a.guard=time+.5)});
          after(2.6,()=>{if(u.hp<=0)return;const foes=foesNow();
            for(const e of foes){if(e.unstoppable>time&&e.id!=='아르세우스'){}e.stun=Math.max(e.stun,time+1.3);e.air=Math.max(e.air,time+1.3);u.log?.(u,'에어본',e,'status',{status:'airborne',duration:1.3,high:true})}
            after(1.05,()=>{emit(u,'대폭발',u,'cast',{move:'대폭발',to:mid});foes.forEach(e=>execute(e,'대폭발 처치'))})});
          return true}
      }
      return false;
    };
    if(!ultimate())switch(id){
      case '토대부기':projectile(u,t,label,'magic',.2,()=>{hit(area(),.76);around(living(allies),t,2).sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp).slice(0,2).forEach(a=>heal(a,power*utility,time,u,label))});break;
      case '내룸벨트': single();weaken(t,utility/100);break;
      case '렌트라':single(1.15);break;
      case '포푸니라':single(1+utility/100*Math.min(u.casts-1,6));break;
      case '야느와르몽':projectile(u,far,label,'magic',.3,()=>hit(line(far).slice(0,2),.91));break;
      case '눈여아':{single(.96,aim);crowdControl(aim,utility);break}
      case '무스틈니':single();crowdControl(t,utility,'airborne');break;
      case '글라이온':{const a=selected(enemies.filter(e=>e.y===t.y&&Math.abs(e.x-t.x)<=1));projectile(u,t,label,'physical',.3,()=>{hit(a,.92);a.forEach(e=>slow(e))});break}
      case '슈레도롱마담':projectile(u,t,label,'magic',.25,()=>{single();crowdControl(t,utility)});break;
      case '찌르호크':u.empoweredPower=power;buff(utility/100,4);break;
      case '하마돈':{const near=enemies.filter(e=>distance(u,e)<=1).sort((a,b)=>a.hp-b.hp).slice(0,2);(near.length?selected(near):[t]).forEach(e=>{const dealt=perHit(e,1);if(dealt>0)heal(u,dealt*.6,time,u,label);control(u,e,utility,time,'root')});break}
      case '유크시':u.shield+=power*utility;u.mirror={power};emit(u,'미러코트',u,'status',{status:'shield',amount:Math.round(u.shield),gain:Math.round(power*utility)});break;
      case '비버통':hit(cone(u,t,enemies,3),.72);break;
      case '이어롭':single(.65);after(.2,()=>{if(u.hp<=0)return;single(.65);if(t.hp<=0)pp(u,utility,time,'처치 환급',true)});break;
      case '화강돌':{const fan=selected(cone(u,t,enemies,3));hit(fan,.87);fan.forEach(e=>{weaken(e,utility/100);control(u,e,1,time,'root')});}break;
      case '무우마직':if(u.lastTarget===t.uid&&time-u.lastCast<=utility)kind='true';single(1.22);u.lastCast=time;u.lastTarget=t.uid;break;
      case '파비코리':single(.6);dot(u,t,power*.19,5,'용의파동');break;
      case '마그마번':u.channelTarget=t;u.channelHp=u.hp;single(.72);break;
      case '에레키블':single(1.05);shred(t);break;
      case '로즈레이드':u.nextAttack=power*1.3;break;
      case '스컹탱크':u.empoweredPower=power;buff(utility/100,4);break;
      case '엠페르트':{const lane=selected(line(t));projectile(u,t,label,'physical',.1*distance(u,t),()=>{let killed=false;for(const e of lane){if(e.hp<=0)continue;perHit(e,1);if(e.hp<=0)killed=true}if(killed){const next=enemies.filter(e=>e.hp>0&&!lane.includes(e)).sort((a,b)=>distance(t,a)-distance(t,b))[0];if(next)projectile(u,next,label,'physical',.25,()=>perHit(next,.6))}});break}
      case '눈설왕':{single();const p=neighbors(t).filter(p=>free(p,t)&&distance(p,u)>distance(t,u)).sort((a,b)=>distance(b,u)-distance(a,u))[0];if(p)displace(t,p.x-t.x,p.y-t.y);break}
      case '둥실라이드':for(let i=1;i<=6;i++)after(i*.5,()=>{if(u.hp>0)for(const e of selected(around(living(teams[1-u.side].units),u,2))){perHit(e,.22);weaken(e,utility/100)}});break;
      case '체리꼬':projectile(u,far,label,'magic',.25,()=>hit(line(far),1.02));break;
      case '돈크로우':hit(cone(u,t,enemies,2),.85,rng()<utility/100);break;
      case '초염몽':dash(u,packed);hit(area(1,packed),1.12);break;
      case '토게키스':{const last=aim;projectile(u,last,label,'magic',.3,()=>{hit(line(last),.86);control(u,last,utility,time)});break}
      case '맘모꾸리':hit(around(enemies,u,2),.86);selected(around(enemies,u,2)).forEach(e=>control(u,e,utility,time,'airborne'));break;
      case '루카리오':dash(u,t);for(let i=0;i<3;i++)after(i*.2,()=>single(.45));buff(utility/100,4);break;
      case '드래피온':projectile(u,far,label,'physical',.45,()=>{hit(area(1,far),.95);selected(area(1,far)).forEach(e=>slow(e))});break;
      case '로토무':single(1.05);shred(t);break;
      case '파치리스':u.taunt=time+utility;u.guard=time+utility;for(let i=1;i<=5;i++)after(i*.5,()=>{if(u.hp>0)hit(around(living(teams[1-u.side].units),u,2),.18)});break;
      case '바리톱스':u.stacks.absorbed=0;u.guard=time+utility;after(utility,()=>{const e=living(teams[1-u.side].units).sort((a,b)=>distance(a,u)-distance(b,u))[0];if(e&&u.hp>0)single(.9+(u.stacks.absorbed??0)/power,e)});break;
      case '다크라이':single(1.06);crowdControl(t,utility);break;
      case '폴리곤z':{kind='true';const e=aim;for(let i=0;i<5;i++)after(.2*i,()=>{if(u.hp>0)single(.224,e)});break}
      case '한카리아스':u.empoweredPower=power;buff(utility/100,5);break;
      case '거대코뿌리':projectile(u,packed,label,'physical',.45,()=>hit(area(1,packed),1.1));selected(area(1,packed)).forEach(e=>{if(!has(e,'클리어참'))e.armorShred=Math.max(e.armorShred,utility/100)});break;
      case '이브이':{const near=[...candidates].sort((a,b)=>distance(a,u)-distance(b,u)).slice(0,3);near.forEach((e,i)=>projectile(u,e,label,'magic',.18+i*.1,()=>single(1,e)));break}
      case '리피아':u.empoweredPower=power;buff(utility/100,4);break;
      case '글레이시아':for(let i=0;i<4;i++)projectile(u,t,label,'magic',.2+i*.15,()=>single(.34));break;
      case '헬가':single(.76);control(u,t,utility,time,'airborne');dot(u,t,power*.15,3,'불꽃엄니','physical');after(1.5,()=>hit(area(),.55));break;
      case '피츄':hit(area(u.casts%3===0?2:1,packed),1.02);break;
      case '디아루가':hit(enemies,.8);selected(enemies).forEach(e=>control(u,e,utility,time));break;
      case '펄기아':{kind='true';single(1.2);const cells=[];for(let y=t.side?0:depth;y<(t.side?depth:2*depth);y++)for(let x=0;x<7;x++)if(free({x,y},t)&&!(x===t.x&&y===t.y))cells.push({x,y});const far=cells.filter(c=>Math.hypot(c.x-t.x,c.y-t.y)>=3),pool=far.length?far:cells;if(pool.length){const p=pool[Math.floor(rng()*pool.length)];displace(t,p.x-t.x,p.y-t.y)}break}
      case '기라티나':if(u.stacks.origin){u.guard=time+1;u.hide=time+1;after(1,()=>{if(u.hp>0)hit(cone(u,t,living(teams[1-u.side].units),3),utility,true)})}else hit(cone(u,t,enemies,2),.92,true);break;
      case '쉐이미':if(sky){kind='physical';hit(enemies,.42);after(.5,()=>{kind='magic';hit(enemies,.48)})}else{for(let i=0;i<4;i++)projectile(u,t,label,'magic',.2+i*.25,()=>{single(utility/4);hit(area().filter(e=>e!==t),.1625);if(!has(t,'클리어참'))t.flatResShred+=2.25})}break;
      case '히드런':{const center=point(packed);for(let n=1;n<=5;n++)after(n*.5,()=>{selected(around(living(teams[1-u.side].units),center,2),center).forEach(e=>{perHit(e,.24);if(n===5)control(u,e,utility,time,'airborne')});around(living(u.team.units),center,2).forEach(a=>a.guard=time+.5)});break}
      case '아르세우스':kind='true';for(let i=0;i<5;i++)projectile(u,t,label,'true',.2+i*.1,()=>single(.43));break;
      default:single();
    }
    if(trait(u,'고스트')){const low=living(u.team.units).filter(a=>trait(a,'고스트')).sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp)[0];if(low)heal(low,tier(trait(u,'고스트'),90,140,210)*(u.stacks.origin?2:1),time,u,'고스트');}
    const bounces=tier(trait(u,'전기'),3,4,5);
    if(bounces){
      let last=u;
      const visited=new Set();
      function bounce(left){
        const candidates=living(teams[1-u.side].units);
        const fresh=candidates.filter(e=>!visited.has(e.uid));
        if(!fresh.length)visited.clear();
        const next=(fresh.length?fresh:candidates).sort((a,b)=>distance(a,last)-distance(b,last))[0];
        if(!next)return;
        visited.add(next.uid);
        emit(u,'연쇄 전기',next,'projectile',{from:point(last),kind:'magic',duration:.14,move:'연쇄 전기'});
        after(.14,()=>{damage(u,next,tier(trait(u,'전기'),60,90,135),'magic',true,false,'','연쇄 전기');last=next;if(left>1)bounce(left-1)});
      }
      bounce(bounces);
    }
    if(trait(u,'땅')){
      u.team.earth+=spent;
      if(u.team.earth>=180){u.team.earth-=180;emit(u,'대지의 힘',null,'cast',{move:'대지의 힘',to:{x:3,y:u.side?depth+depth/2-.5:depth/2-.5}});for(const e of enemies){damage(u,e,tier(trait(u,'땅'),90,140),'physical',true,false,'','대지의 힘');if(trait(u,'땅')>=2)control(u,e,1.5,time);else slow(e,1.5)}}
    }
    if(trait(u,'노말')){
      const a=allies.filter(a=>a!==u&&a.data.traits.includes('노말')).sort((a,b)=>distance(a,u)-distance(b,u))[0];
      if(a&&(a.stacks.normalBuff??0)<6){stacks(a,'normalBuff');a.speed+=.06;if(trait(u,'노말')>=2){a.attackBuff+=.05;a.powerBuff+=.05}if(trait(u,'노말')>=3)a.maxPp=Math.max(30,a.maxPp-4);if(trait(u,'노말')>=4)a.stacks.normalDamage=(a.stacks.normalDamage??0)+.08}
    }
  }
  // 악 (TFT assassin): melee 악 units leap over the fight to the enemy backline at the start,
  // landing next to the rearmost enemy, as deep in the enemy half as possible.
  for(const u of all.filter(u=>trait(u,'악')&&u.range<=1)){
    const foes=teams[1-u.side].units;
    if(!foes.length)continue;
    const backY=u.side?2*depth-1:0, inEnemyHalf=y=>u.side?y>=depth:y<depth;
    const target=[...foes].sort((a,b)=>Math.abs(a.y-backY)-Math.abs(b.y-backY)||Math.abs(a.x-u.x)-Math.abs(b.x-u.x))[0];
    const cells=[];
    for(let y=0;y<depth*2;y++)for(let x=0;x<7;x++)if(inEnemyHalf(y)&&free({x,y},u))cells.push({x,y});
    cells.sort((a,b)=>(distance(a,target)*2+Math.abs(a.y-backY))-(distance(b,target)*2+Math.abs(b.y-backY))||Math.abs(a.x-u.x)-Math.abs(b.x-u.x));
    if(cells[0]){const from=point(u);Object.assign(u,cells[0]);emit(u,'후방 침투',u,'move',{from,to:point(u),duration:.55})}
  }
  for(const u of all)if(u.grassBlessed)emit(u,'풀의 축복',u,'cast',{move:'풀의 축복'});
  frame();
  for(let tick=1;tick<=400;tick++){
    time=tick/10;
    while(gear.length&&gear[0].at<=time)equip(gear.shift());
    for(let j=0;j<pending.length;){if(pending[j].at<=time){pending.splice(j,1)[0].fn()}else j++}
    if(teams.some(team=>!living(team.units).length)){if(events.length)frame();break;}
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
      if(u.team.bonus['얼음'] && time>=7 && !u.team.hail){u.team.hail=true;const ice=u.team.units.find(p=>trait(p,'얼음'));emit(ice,'싸라기눈',null,'cast',{move:'싸라기눈',to:{x:3,y:u.side?depth+depth/2-.5:depth/2-.5}});enemies.forEach(e=>damage(ice,e,tier(u.team.bonus['얼음'],200,320),'magic',true,false,'','싸라기눈'));allies.forEach(a=>{const v=tier(u.team.bonus['얼음'],17,28);a.armorBuff+=v;a.resBuff+=v*(trait(a,'얼음')?2:1)});}
      if(tick%10===0 && u.role==='전문가')pp(u,18,time,'시간 회복');
      if(u.stun>time || u.hide>time&&u.id==='기라티나')continue;
      const sorted=living(enemies).sort((a,b)=>(u.id==='아르세우스'?0:Number(b.taunt>time&&distance(b,u)<=2)-Number(a.taunt>time&&distance(a,u)<=2))||distance(a,u)-distance(b,u)||a.hp-b.hp);
      let t=sorted[0];if(!t)continue;
      const taunter=u.id!=='아르세우스'&&t.taunt>time&&distance(t,u)<=2;
      const locked=sorted.find(e=>e.uid===u.target), pickReach=u.pp>=u.maxPp?Math.min(u.range,castReach(u)):u.range;
      // Keep the current target while it is in range; otherwise re-pick (every step until in range).
      if(!taunter){if(locked && distance(u,locked)<=pickReach)t=locked;else t=pickTarget(u,sorted,all,depth,pickReach)||t;}
      u.target=t.uid;
      if(u.id==='기라티나'&&u.hp<=u.maxHp*.5&&!u.stacks.origin){cast(u,t,sorted,allies);continue}
      if(u.channelTarget){
        if(u.channelTarget.hp>0 && u.hp>u.channelHp-u.maxHp*.2){if(tick%5===0)for(const e of (bases[u.id].shape&&bases[u.id].shape!=='native'?spellFootprint(bases[u.id].shape,bases[u.id].radius,u,u.channelTarget,sorted):cone(u,u.channelTarget,sorted,3)))damage(u,e,currentAttack(u)*u.spell.utility/100,'magic',true,false,'','화염방사');continue}
        u.channelTarget=null;
      }
      if(u.pp>=u.maxPp && distance(u,t)<=castReach(u)){cast(u,t,sorted,allies);u.cd=time+.4;continue}
      if(u.id==='아르세우스'&&!(u.pp>=u.maxPp && distance(u,t)>castReach(u)))continue;
      if(u.cd>time)continue;
      const reach=u.pp>=u.maxPp?Math.min(u.range,castReach(u)):u.range;
      if(distance(u,t)>reach){
        if(u.root>time){u.cd=time+.2;continue}
        if(u.id==='루카리오'){dash(u,t);emit(u,'코멧펀치',t,'cast');if(distance(u,t)<=1)damage(u,t,currentAttack(u)*.90,'physical',true,false,'','코멧펀치')}else{const from=point(u);let step;for(const goal of [t,...sorted.filter(e=>e!==t)]){step=nextStep(u,goal,all,depth,reach);if(step)break}if(step)Object.assign(u,step);moveEvent(u,from)}
        u.cd=time+(has(u,'통굽부츠')?.5:.75);continue;
      }
      emit(u,'공격',t,'attack',{duration:.2});
      pp(u,manaHit[u.role]*(1+(u.front?0:tier(trait(u,'강철'),.2,.35,.5,.75))),time,'일반 공격 시작');
      let amount=currentAttack(u);
      if(u.id==='글레이시아')amount=currentPower(u)*u.spell.utility/100;
      if((u.id==='리피아'||u.id==='한카리아스')&&u.buffEnd>time)amount=u.empoweredPower;
      const impact=()=>{
        if(t.hp<=0)return;
        const landed=damage(u,t,amount*(u.id==='리피아'&&u.buffEnd>time?.45:1),u.id==='글레이시아'?'magic':'physical');
        if(landed<0)return;
        const cfg=bases[u.id];
        const strikeTargets=(original)=>cfg.shape&&cfg.shape!=='native'?spellFootprint(cfg.shape,cfg.radius,u,t,living(teams[1-u.side].units)):original;
        if(u.id==='리피아'&&u.buffEnd>time){for(const e of strikeTargets([t]))for(let i=1;i<=2;i++)projectile(u,e,'잎날','physical',i*.1,()=>damage(u,e,amount*.275,'physical',true,false,'','리프블레이드'))}
        u.attackCount=(u.attackCount??0)+1;
        if(has(u,'펀치글러브')&&u.attackCount%3===0)u.bonusHit(t,currentAttack(u)*.6+20,'physical','펀치글러브');
        if(u.id==='로토무')damage(u,t,currentPower(u)*u.spell.utility/100,'magic',true);
        if(u.id==='펄기아')damage(u,t,[25,38,130][u.star-1]*currentPower(u)/100,'true',true,false,'','아공간 일격');
        if(u.id==='찌르호크'&&u.buffEnd>time)damage(u,t,u.empoweredPower,'physical',true,false,'','전광석화');
        if(u.nextAttack){for(const e of strikeTargets([t]))damage(u,e,u.nextAttack,'magic',true,false,'','독찌르기');u.nextAttack=0}
        if(u.id==='스컹탱크'&&u.buffEnd>time)for(const e of strikeTargets([t]))dot(u,e,u.empoweredPower*(1+.2*(stacks(e,'poison'+u.uid,5)-1))/4,4,'독가스');
        if(u.id==='한카리아스'&&u.buffEnd>time)emit(u,'역린 베기',t,'cast',{move:'역린 베기'});
        if(u.id==='한카리아스'&&u.buffEnd>time)for(const e of strikeTargets(cone(u,t,sorted,2)).filter(e=>e!==t))damage(u,e,amount*.65,'physical',false,false,'','역린');
      };
      const ranged=distance(u,t)>1;
      if(ranged)after(.2,()=>{if(u.hp>0&&u.stun<=time)projectile(u,t,'일반 공격',u.id==='글레이시아'?'magic':'physical',Math.max(.1,distance(u,t)*.1),impact)});
      else after(.2,()=>{if(u.hp>0&&u.stun<=time)impact()});
      const speed=attackSpeed(u,time);
      u.cd=time+1/Math.max(.25,speed);
    }
    if(tick%5===0||teams.some(team=>!living(team.units).length))frame();
  }
  const survivors=teams.map(t=>living(t.units).length);
  const remaining=teams.map(t=>t.units.reduce((sum,u)=>sum+u.hp,0));
  const winner=remaining[0]===remaining[1]?-1:remaining[0]>remaining[1]?0:1;
  return {equipment:initialEquipment,fxVersion:1,winner,survivors,rows:depth*2,cols:7,frames};
}
export const simulate=fight;
export {skillFormula} from './combat-profile.mjs';
