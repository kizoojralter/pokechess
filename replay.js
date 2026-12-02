import {asset} from './sprites.mjs';
import {simTimeAt} from './battle-clock.mjs';
import {healthChipTimeline,chipAt} from './star-fx.js';
import {speciesAt} from './evolution.mjs';
import {createMoveFx} from './move-fx.js';
import {castLine, cone, hexDistance} from './combat.mjs';
import {arenaPoint,arenaGrid,arenaCorners} from './arena-space.js';
import {units as catalog,components} from './data.mjs';
import {season} from './season.mjs';
const FXC=season.fx||{};
const elementById = new Map(catalog.map(u=>[u.id,u.traits[0]]));
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;
const statusLabels = {stun:'기절',root:'속박',airborne:'에어본',slow:'둔화',wound:'치유 감소',weak:'쇠약',taunt:'도발',shield:'보호막',burn:'화상',hidden:'은신',untargetable:'지정 불가',dot:'지속 피해',weaken:'약화',guard:'피해 감소',haste:'강화',bleed:'상처',timestop:'시간 정지',unstoppable:'저지 불가',invulnerable:'무적',blind:'실명',smoke:'연막',curse:'저주'};
const kinds = {physical:'물리',magic:'특수',special:'특수',true:'고정',dot:'지속'};
const fxColors = {physical:'#ffdd81',magic:'#96caff',special:'#96caff',true:'#f1e4ff',dot:'#eea4ff',heal:'#9effbc'};
const elements = {불꽃:'#ff814e',전기:'#ffdf5a',풀:'#9af883',강철:'#caedf0',드래곤:'#c9a2ff',고스트:'#c19cff',얼음:'#a1edff',땅:'#e9b47a',악:'#cda4d8',노말:'#fff1c9'};
function el(tag, cls, value) {
  const n = document.createElement(tag);
  if(cls) n.className = cls;
  if(value !== undefined) n.textContent = value;
  return n;
}
function lastAt(rows, t) {
  let low = 0, high = rows.length;
  while(low < high) {
    const mid = (low + high) >>> 1;
    if(rows[mid].time <= t) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}
const point = arenaPoint;
function place(node, p) {node.style.left = p.x+'%'; node.style.top = p.y+'%';}
function drawGrid(rows) {
  const template = document.createElement('template');
  template.innerHTML = arenaGrid(rows);
  return template.content.firstElementChild;
}
function unitElement(unit, ally) {
  const wrap=el('div','rp-unit '+(ally?'rp-ally':'rp-foe')+(unit.obj?' rp-obj':'')), body=el('div','rp-body');
  const shadow=el('i','rp-shadow'), sprite=el('img','rp-sprite unit-art star-'+(unit.star||1));
  const species=speciesAt(unit.id,unit.star);
  sprite.src=species.sprite; sprite.alt=species.name;
  sprite.draggable=false;
  const bars=el('div','rp-bars'), hp=el('i','rp-hp'), pp=el('i','rp-pp'), shield=el('i','rp-shield');
  for(const bar of [hp,pp]){const track=el('span','rp-track'); track.append(bar);bars.append(track);}
  const chip=el('i','rp-chip');bars.firstChild.prepend(chip);bars.firstChild.append(shield);
  const title=el('span','rp-name',species.name), status=el('span','rp-status');
  const panel=el('div','rp-label'),values=el('span','rp-values');panel.append(title,bars,status,values);wrap.tabIndex=0;wrap.setAttribute('role','img');
  body.append(sprite);wrap.append(shadow,body,panel);
  return {wrap,body,sprite,hp,pp,shield,chip,title,status,values,species};
}
function labelStatus(value){return statusLabels[value]||value||'';}
function category(e){return e.type||'legacy';}
function amount(e){return Math.round(Number(e.amount)||0);}
function describe(e, names) {
  const a=names.get(e.source??e.uid)||speciesAt(e.id,e.star)?.name||e.id||'전장', b=names.get(e.target)||e.targetName||a;
  const name=e.action||'기술';
  switch(category(e)){
    case 'damage':return amount(e)>0 ? a+' → '+b+' · '+(e.critical?'치명타 ':'')+(kinds[e.kind]||'')+' 피해 '+amount(e) : '';
    case 'heal':return amount(e)>0 ? b+' · 체력 '+amount(e)+' 회복' : '';
    case 'status':return (e.action==='회피'?a:b)+' · '+labelStatus(e.status||e.action);
    case 'shield':return b+' · 보호막 '+amount(e);
    case 'ko':return a+' · 전투 불능';
    case 'miss':case 'dodge':return b+' · 회피';
    case 'cast':return a+' · '+name;
    case 'legacy':return a+' · '+name;
    default:return '';
  }
}
function colour(e,unit) {return elements[e.element||unit?.element||unit?.traits?.[0]||elementById.get(unit?.id)]||fxColors[e.kind]||'#aed9ff';}
function buildModel(b) {
  const frames=b.frames||[], units=new Map(), names=new Map(), events=[];
  for(const frame of frames) {
    for(const u of frame.units||[]){
      if(!units.has(u.uid)){units.set(u.uid,{states:[],moves:[],strikes:[],hits:[],casts:[],vitals:[],tags:[]});names.set(u.uid,speciesAt(u.id,u.star).name)}
      units.get(u.uid).states.push({...u,time:frame.time});
    }
    for(const event of frame.events||[]) events.push({...event,time:Number(event.time??frame.time),index:events.length});
  }
  events.sort((a,b)=>a.time-b.time||a.index-b.index);
  for(const e of events) {
    const source=units.get(e.source??e.uid), victim=units.get(e.target??e.uid);
    switch(e.type){
      case 'move':source?.moves.push(e);break;
      case 'attack':source?.strikes.push(e);break;
      case 'cast':source?.casts.push(e);break;
      case 'damage':if(amount(e)>0) victim?.hits.push(e);break;
    }
    if(e.hpAfter!=null||e.ppAfter!=null||e.shieldAfter!=null) victim?.vitals.push(e);
    if(e.type==='status') victim?.tags.push(e);
  }
  for(const track of units.values())track.chips=healthChipTimeline(track.vitals);
  const log=events.map(e=>({time:e.time,text:describe(e,names),type:category(e),source:e.source??e.uid})).filter(v=>v.text);
  return {frames,units,names,events,log};
}
function position(track,t,rows,flipped,reduce) {
  const states=track.states;
  const ref=states[Math.max(0,lastAt(states,t))];
  const event=track.moves[lastAt(track.moves,t)];
  if(!event?.from||!event?.to) return point(ref,rows,flipped);
  const dur=clamp(Number(event.duration)||.30,.03,3);
  if(t>=event.time+dur && ref.time>event.time) return point(ref,rows,flipped);
  const a=point(event.from,rows,flipped),b=point(event.to,rows,flipped);
  const f=reduce?1:clamp((t-event.time)/dur), s=f*f*(3-2*f);
  // 후방 침투: an assassin's leap over the fight, arcing high above the board.
  // 승천 (3★ 아르세우스): rises off the top of the board, then descends onto the centre.
  const lift=Math.sin(f*Math.PI)*(FXC.moveLift?.[event.action]||0);
  return {x:mix(a.x,b.x,s),y:mix(a.y,b.y,s)-lift};
}
const quietCasts=new Set(FXC.quietCasts||[]);
const quietTicks=new Set(['불태우기','화염구슬','울퉁불퉁멧 반사','방진고글',...(FXC.quietTicks||[])]);
function buildEffect(event) {
  const type=category(event); let node;
  // Periodic ticks (burn, bleed, dots, reflect) don't get floating numbers: they would flood the field.
  if(type==='damage' && quietTicks.has(event.action)) return null;
  if(type==='damage' && amount(event)>0) {
    node=el('div','rp-pop rp-damage'+(event.critical?' rp-critical':''));
    node.append(el('b','',String(amount(event))+(event.critical?'!':'')));
  } else if(type==='heal' && amount(event)>0) {
    node=el('div','rp-pop rp-heal');node.append(el('i','rp-healring'),el('b','','+'+amount(event)));
  } else if(type==='cast' && (quietCasts.has(event.action)||String(event.action).startsWith('·'))) {
    return null;
  } else if(type==='cast') {
    node=el('div','rp-cast');node.append(el('b','',event.action||'기술'));
  }
  // Status / dodge text (에어본, 둔화 …) is no longer floated; statuses show as visuals on the unit.
  if(node) node.style.setProperty('--fx',colour(event));
  return node;
}
function ttl(e){
  if(e.type==='damage'||e.type==='heal')return .76;
  if(e.type==='cast')return .85;
  if(e.type==='status'||e.type==='dodge'||e.type==='miss')return .68;
  return 0;
}
export function mountReplay(container, battle, options={}) {
  const model=buildModel(battle), frames=model.frames;
  container.replaceChildren();
  if(!frames.length){container.append(el('p','rp-empty','전투 기록을 기다리는 중입니다.'));return {destroy(){},seek(){}};}
  const lastCombatTime=Math.max(frames.at(-1).time,model.events.at(-1)?.time??0,.01);
  const end=lastCombatTime+.95;
  const duration=Math.max(1,options.durationMs||battle.durationMs||end*1000);
  const perspective=options.perspective===1?1:0;
  const rows=battle.rows||battle.depth*2||8;
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const root=el('section','rp-root'), field=el('div','rp-field');
  field.setAttribute('role','group');field.setAttribute('aria-label',battle.npcName?battle.npcName+' 야생 전투 전장':'실시간 자동 전투 전장');
  field.style.setProperty('--rows',rows);
  if(options.logHost) root.classList.add('rp-shared');
  else field.append(drawGrid(rows));
  const layer=el('div','rp-effects');layer.setAttribute('aria-hidden','true');
  const unitNodes=new Map(), effects=new Map(),details=new Map();
  for(const [uid,track] of model.units){
    const u=track.states[0],node=unitElement(u,u.side===perspective);
    if(battle.npcName&&u.side===(battle.seats?.indexOf(-1)??1))node.wrap.classList.add('rp-wild');
    node.wrap.dataset.actorUid=uid;
    const initial=battle.equipment?.[uid]??options.equipment?.[uid]??[];
    track.gear=[{time:-Infinity,items:initial},...(battle.gearTimeline??[])
      .filter(entry=>entry.uid===uid&&entry.side===u.side)
      .map(entry=>({time:entry.at,items:entry.items})).sort((a,b)=>a.time-b.time)];
    details.set(uid,{...u,items:initial});
    node.rack=el('span','rp-gear');
    node.wrap.append(node.rack);
    if(options.inspect){
      node.wrap.setAttribute('role','button');
      node.wrap.addEventListener('click',()=>options.inspect(details.get(uid)));
      node.wrap.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();options.inspect(details.get(uid));}});
    }
    unitNodes.set(uid,node);field.append(node.wrap);
  }
  field.append(layer);
  const logBlock=el('details','rp-log'), summary=el('summary','rp-log-head');
  const live=el('span','rp-last','교전 시작'), timestamp=el('time','rp-timestamp','0.0초');
  summary.append(el('strong','','전투 기록'),live,timestamp);
  const list=el('ol','rp-entries');logBlock.append(summary,list);
  root.append(field);(options.logHost||root).append(logBlock);container.classList.add('rp-host');container.append(root);
  let start=performance.now()-clamp(options.elapsedMs||0,0,duration), raf=0, destroyed=false, previousLog=-2, logOpen=false;
  const pos=(uid,t)=>{const track=model.units.get(uid);return track&&position(track,t,rows,perspective,motion.matches)};
  function drawUnits(t){
    for(const [uid,track] of model.units) {
      const n=unitNodes.get(uid),state=track.states[Math.max(0,lastAt(track.states,t))];
      const lastVital=lastAt(track.vitals,t);
      let hp=state.hp,pp=state.pp,shield=state.shield||0;
      let h=false,p=false,s=false;
      for(let i=lastVital;i>=0 && track.vitals[i].time>state.time&&!(h&&p&&s);i--){
        const e=track.vitals[i];
        if(!h&&e.hpAfter!=null){hp=e.hpAfter;h=true;}
        if(!p&&e.ppAfter!=null){pp=e.ppAfter;p=true;}
        if(!s&&e.shieldAfter!=null){shield=e.shieldAfter;s=true;}
      }
      const detail=details.get(uid);
      if(detail.time!==state.time)Object.assign(detail,state);
      detail.hp=hp;detail.pp=pp;detail.shield=shield;
      const gear=track.gear[lastAt(track.gear,t)];
      detail.items=gear.items;
      if(n.gear!==gear){
        n.gear=gear;
        n.rack.hidden=!gear.items.length;
        n.rack.replaceChildren(...gear.items.map(name=>{
          const image=el('img','');
          image.src=asset('assets/'+(components.includes(name)?'components':'items')+'/'+name+'.png');
          image.alt=name;image.title=name;
          return image;
        }));
      }
      const lastHit=track.hits[lastAt(track.hits,t)];
      const dying=hp<=0;
      const fade=dying&&!motion.matches&&lastHit ? clamp(1-(t-lastHit.time)/.33) : (dying?0:1);
      n.wrap.hidden=fade<=0;
      if(!fade) continue;
      n.wrap.style.opacity=fade;
      const at=position(track,t,rows,perspective,motion.matches);place(n.wrap,at);
      const size=point(state,rows,perspective);
      n.wrap.style.width=size.actorWidth+'%';n.wrap.style.height=size.actorHeight+'%';
      n.wrap.style.zIndex=String(3+Math.round(at.y));
      const ppFrac=clamp(pp/Math.max(1,state.maxPp)),hpFrac=clamp(hp/Math.max(1,state.maxHp));
      const trail=chipAt(track.chips[lastAt(track.chips,t)],t,hp);
      n.chip.style.width=clamp(trail/Math.max(1,state.maxHp))*100+'%';
      n.hp.style.width=hpFrac*100+'%';n.pp.style.width=ppFrac*100+'%';
      n.shield.style.width=clamp(shield/state.maxHp)*100+'%';n.shield.style.right=(1-hpFrac)*100+'%';
      const states=Array.isArray(state.status)?state.status:[];
      const status=states.map(labelStatus).join(' · ');
      n.status.textContent=status;
      for(const k of ['stun','root','airborne','burn','weaken','bleed','unstoppable','invulnerable','timestop','blind','smoke','curse'])n.wrap.classList.toggle('cc-'+k,states.includes(k));
      const form=state.form&&state.form!==state.id?state.form:'';
      const formPath=season.formSprites?.[state.id+':'+form]||null;
      const spritePath=formPath?asset('assets/forms/'+formPath+'.png',state.id):n.species.sprite;
      const displayName=n.species.name+(form?' · '+form:'');
      if(n.sprite.dataset.formKey!==spritePath){
        n.sprite.src=spritePath;n.sprite.alt=displayName;
        n.sprite.dataset.formKey=spritePath;
      }
      n.title.textContent=(state.star>1?'★'.repeat(state.star)+' ':'')+displayName;
      n.wrap.title=displayName+'　HP '+Math.ceil(hp)+' / '+Math.ceil(state.maxHp)+'　PP '+Math.ceil(pp)+' / '+Math.ceil(state.maxPp)+(status?'　'+status:'');
      n.wrap.setAttribute('aria-label',(state.side===perspective?'아군 ':'상대 ')+n.wrap.title);
      n.values.textContent='HP '+Math.ceil(hp)+'/'+Math.ceil(state.maxHp)+' · PP '+Math.ceil(pp)+'/'+Math.ceil(state.maxPp);
      const attack=track.strikes[lastAt(track.strikes,t)],casting=track.casts[lastAt(track.casts,t)];
      const action=!attack||casting?.time>attack.time?casting:attack;
      let x=0,y=0,angle=0;
      if(action&&!motion.matches) {
        const age=t-action.time, aim=action.to?point(action.to,rows,perspective):pos(action.target,t);
        if(aim&&age<.48){
          const dx=aim.x-at.x,dy=aim.y-at.y,len=Math.hypot(dx,dy)||1;
          const wind=clamp(Number(action.windup)||.20,.07,.38);
          const d=age<wind?-.085*Math.sin(Math.PI*age/wind):.20*Math.sin(Math.PI*clamp((age-wind)/.26));
          x=dx/len*d*100;y=dy/len*d*100;
          angle=Math.sign(dx)*d*24;
        }
      }
      let flash=0;
      if(lastHit&&!motion.matches) {
        const age=t-lastHit.time;
        if(age<.18){
          const impulse=(1-age/.18);
          const attacker=lastHit.from&&point(lastHit.from,rows,perspective);
          if(attacker){
            const dx=at.x-attacker.x,dy=at.y-attacker.y,length=Math.hypot(dx,dy)||1;
            const recoil=Math.sin(age/.18*Math.PI*2)*impulse*(lastHit.critical?10:6);
            x+=recoil*dx/length;y+=recoil*dy/length;
          }
          flash=impulse*.60;
        }
      }
      // Airborne: the sprite rises and lands over the knock-up while its shadow stays on the ground.
      const air=track.tags.filter(e=>e.status==='airborne'&&t>=e.time&&t<=e.time+(e.duration||.75)).at(-1);
      if(air&&!motion.matches){const q=clamp((t-air.time)/(air.duration||.75));y-=Math.sin(q*Math.PI)*(air.high?160:55);}
      n.wrap.classList.toggle('cc-lifted',!!air);
      n.body.style.transform='translate('+x+'%,'+y+'%) rotate('+angle+'deg)';
      n.body.style.filter=flash?'brightness('+(1+flash)+')':'';
    }
  }
  const visual=model.events.filter(e=>ttl(e)>0);
  const maxTTL=visual.reduce((max,e)=>Math.max(max,ttl(e)),1);
  const tempo=clamp(end*1000/duration,.7,2.8);
  const paintMoves=createMoveFx(layer,model.events,cell=>point(cell,rows,perspective),{
    rows,tempo,rules:{castLine,cone,hexDistance},corners:cell=>arenaCorners(cell,rows,perspective),
    elementOf:e=>elementById.get(model.units.get(e.source??e.uid)?.states[0]?.id)
  });
  function drawEffects(t){
    paintMoves(t,motion.matches);
    const active=new Set();
    for(let i=lastAt(visual,t);i>=0&&visual[i].time>=t-maxTTL;i--){
      const e=visual[i],age=t-e.time,dur=ttl(e);
      if(age>=dur)continue;
      const source=e.source??e.uid, target=e.target??e.uid, cast=e.type==='cast';
      const a=e.from?point(e.from,rows,perspective):pos(source,e.time);
      const b=e.to?point(e.to,rows,perspective):pos(target,e.time);
      const ref=cast||e.action==='회피'?a:(b||a);
      if(!ref)continue;
      const f=clamp(age/dur);
      let node=effects.get(e.index);
      if(!node){node=buildEffect(e);if(!node)continue;effects.set(e.index,node);layer.append(node);}
      active.add(e.index);
      const c=colour(e,model.units.get(source)?.states[0]);node.style.setProperty('--fx',c);
      const elevation=e.type==='damage'||e.type==='heal' ? (b?.actorHeight||6)*.60 : 0;
      place(node,{x:ref.x,y:ref.y-elevation});node.style.setProperty('--progress',motion.matches?'0.55':f);
      node.style.setProperty('--rise',(motion.matches?0:f)*-13+'px');
      node.style.setProperty('--spread',(e.index%3-1)*5+'px');
      node.style.opacity=motion.matches?1:String(clamp((1-f)*4));
    }
    for(const [key,node] of effects) if(!active.has(key)){node.remove();effects.delete(key);}
  }
  function drawLog(t){
    const idx=lastAt(model.log,t);
    if(idx===previousLog&&logOpen===logBlock.open)return;
    previousLog=idx;logOpen=logBlock.open;
    const latest=model.log[idx];
    live.textContent=latest?latest.text:'교전 시작';live.title=live.textContent;
    timestamp.textContent=(latest?.time||0).toFixed(1)+'초';
    if(!logBlock.open)return;
    const nearEnd=list.scrollHeight-list.scrollTop-list.clientHeight<30;
    const frag=document.createDocumentFragment();
    for(const line of model.log.slice(Math.max(0,idx-99),idx+1)){
      const li=el('li','rp-event rp-log-'+line.type),clock=el('time','',line.time.toFixed(1)+'초');
      li.append(clock,el('span','',line.text));frag.append(li);
    }
    list.replaceChildren(frag);if(nearEnd)list.scrollTop=list.scrollHeight;
  }
  function current(){const ms=clamp(performance.now()-start,0,duration);return battle.clock?.length?simTimeAt(battle.clock,ms):ms/duration*end;}
  function paint(){const t=current();drawUnits(t);drawEffects(t);drawLog(t);}
  function step(){if(destroyed||!root.isConnected)return;paint();if(performance.now()-start<duration)raf=requestAnimationFrame(step);}
  logBlock.addEventListener('toggle',paint);step();
  return {
    piece(uid){return details.get(uid)},
    seek(ms){if(destroyed)return;start=performance.now()-clamp(ms,0,duration);cancelAnimationFrame(raf);step();},
    destroy(){destroyed=true;cancelAnimationFrame(raf);logBlock.removeEventListener('toggle',paint);logBlock.remove();root.remove();container.classList.remove('rp-host');}
  };
}
