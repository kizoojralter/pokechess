import {speciesAt} from './evolution.mjs';

const svgNS='http://www.w3.org/2000/svg';
export function installStarOutlines(){
  if(document.getElementById('star-rim-filters'))return;
  const sheet=document.createElementNS(svgNS,'svg');
  sheet.id='star-rim-filters';sheet.setAttribute('aria-hidden','true');
  sheet.style.cssText='position:absolute;width:0;height:0;pointer-events:none;overflow:hidden';
  const defs=document.createElementNS(svgNS,'defs');sheet.append(defs);
  const add=(tag,attributes,parent)=>{
    const node=document.createElementNS(svgNS,tag);
    for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);
    parent.append(node);return node;
  };
  for(const [id,shadow,bright] of [['silver','#3c576a','#e1efff'],['gold','#82581a','#ffe482']]){
    const filter=add('filter',{id:'star-rim-'+id,x:'-30%',y:'-30%',width:'160%',height:'160%','color-interpolation-filters':'sRGB'},defs);
    for(const [radius,color,key] of [[2.1,shadow,'outer'],[1.25,bright,'inner']]){
      add('feMorphology',{in:'SourceAlpha',operator:'dilate',radius,result:key+'Mask'},filter);
      add('feFlood',{'flood-color':color,result:key+'Paint'},filter);
      add('feComposite',{in:key+'Paint',in2:key+'Mask',operator:'in',result:key},filter);
    }
    const merge=add('feMerge',{},filter);
    for(const source of ['outer','inner','SourceGraphic'])add('feMergeNode',{in:source},merge);
  }
  document.body.append(sheet);
}
if(typeof document!=='undefined')installStarOutlines();

export function newMergeEvents(before,after){
  if(!before||!after||before.code!==after.code||before.me!==after.me)return [];
  const seat=after.watchSeat??after.me;
  if((before.watchSeat??before.me)!==seat)return [];
  const p=after.players.find(q=>q.seat===seat),old=before.players.find(q=>q.seat===seat);
  if(!p||!old)return [];
  return (p.mergeEvents||[]).filter(e=>e.seq>(old.mergeSeq||0)&&e.seq<=p.mergeSeq).sort((a,b)=>a.seq-b.seq);
}
function tile(seat,loc){
  if(!loc||!['board','bench'].includes(loc.zone)||!Number.isInteger(loc.slot))return null;
  return document.querySelector('[data-seat="'+seat+'"][data-zone="'+loc.zone+'"][data-slot="'+loc.slot+'"]');
}
function center(node){
  const r=node?.getBoundingClientRect();
  return r&&r.width&&r.height?{x:r.left+r.width*.5,y:r.top+r.height*.45,size:Math.min(r.width,r.height)}:null;
}
const pending=[];const seen=new Map();let displayKey='',timer;
const make=(tag,cls)=>{const el=document.createElement(tag);el.className=cls;return el;};
function displayUpgrade(seat,event){
  let target=center(tile(seat,event.at));
  if(!target)return;
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const halo=make('div','star-upgrade star-rise-'+event.star);
  const next=speciesAt(event.id,event.star),previous=speciesAt(event.id,event.star-1);
  const cap=make('span','star-rise-label');cap.textContent=next.name+' '+event.star+'성';
  halo.setAttribute('role','status');halo.setAttribute('aria-label',cap.textContent+' 승급');
  const icon=make('img','star-rise-portrait unit-art star-'+event.star);icon.src=next.sprite;icon.alt='';
  halo.style.left=target.x+'px';halo.style.top=target.y+'px';
  halo.style.setProperty('--rise-size',Math.max(33,Math.min(target.size,72))+'px');
  const inner=make('i','star-rise-ring'),star=make('span','star-rise-stars');star.textContent='★'.repeat(event.star);
  halo.append(inner,icon,star,cap);document.body.append(halo);
  if(!reduce){
    for(const origin of event.from){
      const from=center(tile(seat,origin));if(!from||origin.uid===event.uid)continue;
      const echo=make('img','star-rise-echo');echo.src=previous.sprite;echo.alt='';halo.append(echo);
      const dx=from.x-target.x,dy=from.y-target.y;
      echo.animate([{opacity:.82,transform:'translate(calc(-50% + '+dx+'px),calc(-50% + '+dy+'px)) scale(.74)'},{opacity:.64,offset:.52,transform:'translate(calc(-50% + '+dx*.5+'px),calc(-50% + '+(dy*.5-14)+'px)) scale(.6)'},{opacity:0,transform:'translate(-50%,-50%) scale(.25)'}],{duration:360,fill:'forwards',easing:'ease-in'});
    }
    for(let i=0;i<8;i++){
      const glint=make('i','star-rise-glint');glint.style.setProperty('--angle',i*45+'deg');halo.append(glint);
    }
  }
  window.setTimeout(()=>halo.remove(),1050);
}
function playQueue(){
  const next=pending.shift();if(!next){timer=null;return;}
  displayUpgrade(next.seat,next.e);timer=window.setTimeout(playQueue,735);
}
export function presentMergeReceipts(before,after){
  const key=after?.code+'|'+(after?.watchSeat??after?.me);
  if(displayKey!==key){
    window.clearTimeout(timer);pending.length=0;timer=null;displayKey=key;
    for(const node of document.querySelectorAll('.star-upgrade'))node.remove();
    seen.clear();
  }
  const seat=after?.watchSeat??after?.me;
  for(const e of newMergeEvents(before,after)){
    if(e.seq<=(seen.get(seat)||0))continue;
    seen.set(seat,e.seq);pending.push({seat,e});
  }
  if(!timer&&pending.length)playQueue();
}

// The chip is a deterministic replay envelope. A second hit resumes from the
// current trail and extends its hold; shield absorption never starts a chip.
export function healthChipTimeline(events){
  const out=[];
  for(const e of events){
    if(e.type!=='damage'||!(e.amount>0)||!Number.isFinite(e.hpAfter))continue;
    const before=e.hpAfter+e.amount;
    const from=Math.max(before,chipAt(out.at(-1),e.time,before));
    out.push({time:e.time,from,to:e.hpAfter});
  }
  return out;
}
export function chipAt(entry,t,currentHP){
  if(!entry||t<entry.time)return currentHP;
  const age=t-entry.time,f=Math.max(0,Math.min(1,(age-.30)/.62));
  return Math.max(currentHP,entry.from+(entry.to-entry.from)*f);
}
