import {fight,getUnitStats} from './combat.mjs';
import {mountReplay} from './replay.js';
import {season} from './season.mjs';

function team(entries) {
  const board=Array(28).fill(null);
  for (const [slot,piece] of entries) board[slot]=piece;
  return board;
}

// Run the real simulator in isolation. This preview has no room, network actions or rewards.
export function moveExample(id,star) {
  const caster={id,star,uid:'demo-caster',items:['파워풀허브','파워풀허브']};
  const opponents=season.previewTargets.map((name,i)=>[
    [3,4,10][i],{id:name,star:3,uid:'demo-target-'+i,items:i===0?['기합의띠']:[]}
  ]);
  const position=getUnitStats(caster).range>=3?17:3;
  const battle=fight(team([[position,caster]]),team(opponents),5);
  const cast=battle.frames.flatMap(frame=>frame.events).find(e=>e.type==='cast'&&e.uid===caster.uid);
  if(!cast) return null;
  const until=battle.frames.findIndex(frame=>frame.time>=cast.time+4);
  const frames=until<0?battle.frames:battle.frames.slice(0,until+1);
  return {battle:{...battle,frames},startMs:Math.max(0,cast.time-.75)*1000,durationMs:frames.at(-1).time*1000};
}

let active;
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-preview-move]');
  if(!button)return;
  const star=Math.min(3,Math.max(1,Number(button.dataset.previewStar)||1));
  const sample=moveExample(button.dataset.previewMove,star);
  if(!sample)return;
  active?.destroy();
  const previous=document.querySelector('.move-example');
  previous?.remove();
  const host=document.createElement('div');
  host.className='move-example';
  host.setAttribute('aria-label','기술 연출 미리보기');
  button.after(host);
  active=mountReplay(host,sample.battle,{elapsedMs:sample.startMs,durationMs:sample.durationMs});
  host.scrollIntoView({block:'nearest'});
});
document.getElementById('dialog').addEventListener('close',()=>{
  active?.destroy();
  active=null;
});
