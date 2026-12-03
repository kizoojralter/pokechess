import './offline.mjs';
import {net,netAvailable,hostRoom,joinRoom,closeNet,onDisconnect} from './net.mjs';
import {asset} from './sprites.mjs';
import {saleValue} from './economy.mjs';
import {simTimeAt} from './battle-clock.mjs';
import {trackShopInput} from './shop-input.mjs';
import {bindOrbInput} from './orb-input.js';
import {showSaleTray} from './sale-tray.js';
import {targetKey,projectCommand,projectState,visibleState,canReplayCommand} from './action-preview.mjs';
import {presentMergeReceipts} from './star-fx.js';
import {speciesAt} from './evolution.mjs';
import {arenaPoint,arenaGrid,localCell} from './arena-space.js';
import {installArenaDrag} from './arena-input.js';
import {units,allUnits,components,recipes,traits} from './data.mjs';
import {unitId,EEVEE,EEVEE_FORMS} from './eevee.mjs';
import {season,seasonId,SEASONS,switchSeason} from './season.mjs';
import {getUnitStats,skillFormula,getStarProgression,getTeamStats} from './combat.mjs';
import {itemNotes,traitNotes,traitTiers} from './effects.mjs';
import {mountReplay} from './replay.js';
const byId=new Map(allUnits.map(u=>[u.id,u]));
const $=s=>document.querySelector(s), app=$('#app'),dialog=$('#dialog');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tone=season.traitColors||{};
const featured=season.featured||[];
const ANCHOR=season.anchorTile||null;
const coin='<span class="coin" aria-label="골드">◉</span>';
let inspectFull=false;
let mode='quick',state=null,session=null,selection=null,itemSel=null,busy=false,polling=false,timer=null,lastRendered='',now=Date.now(),clockOffset=0;
let scoutSeat=null, inspected=null, drag=null, fusion=null, replay=null, replayNode=null, replayKey='', flash=null, suppressClick=0;
let nickname=localStorage.getItem('poke-name')||'',roomCode='';
let savedRoom=null;
try{
  const saved=JSON.parse(sessionStorage.getItem('poke-room'));
  if(typeof saved?.code==='string'&&typeof saved?.token==='string')savedRoom=saved;
}catch{/* Unavailable or obsolete browser storage does not block the lobby. */}
function rememberRoom(room,phase){
  const next={code:room.code,token:room.token,phase,net:net.role};
  if(savedRoom?.code===next.code&&savedRoom?.token===next.token&&savedRoom?.phase===phase&&savedRoom?.net===next.net)return;
  savedRoom=next;
  try{sessionStorage.setItem('poke-room',JSON.stringify(next));}catch{}
}
function forgetRoom(){savedRoom=null;try{sessionStorage.removeItem('poke-room');}catch{}}
const src=(id,star=1)=>speciesAt(id,star).sprite;
const monName=piece=>speciesAt(unitId(piece),piece.star||1).name;
function picture(id,cls='',star=1,uid=''){
  const species=speciesAt(id,star);
  return '<img class="'+cls+'" '+(uid?'data-piece-uid="'+esc(uid)+'" ':'')+'src="'+esc(species.sprite)+'" alt="'+esc(species.name)+'" loading="lazy">';
}
document.addEventListener('error',e=>{if(e.target.tagName==='IMG'){const img=e.target;if(img.classList.contains('arena-mon')){img.hidden=true;return}const badge=document.createElement('span');badge.className='fallback';badge.textContent=img.alt.slice(0,2);img.replaceWith(badge)}},true);
function traitTags(names) {
  return names.map(name=>'<span class="card-trait">'+traitIcon(name)+'<span>'+esc(name)+'</span></span>').join('');
}
function card(id,buy=null,star=1){
  const u=byId.get(id),species=speciesAt(id,star);
  if(!u)return '<div class="empty-shop">구매 완료</div>';
  return '<button class="card" style="--tone:'+(tone[u.traits[0]]||'#aac4c1')+';--tier:'+rarity[u.cost]+'" '+(buy===null?'data-unit="'+esc(id)+'" data-star="'+star+'"':'data-buy="'+buy+'"')+'>'+
    '<span class="card-meta"><small>No.'+String(species.dex).padStart(3,'0')+'</small><b>'+u.cost+'코스트</b></span>'+
    '<span class="art"><span class="card-figure">'+picture(id,'',star)+'</span></span>'+
    '<span class="card-body"><strong>'+esc(species.name)+'</strong><small class="card-family">'+star+'성 · '+esc(u.id)+' 계열</small><span class="card-traits">'+traitTags(u.traits)+'</span></span></button>';
}
function toast(s){const el=$('#toast');el.textContent=s;el.style.display='block';clearTimeout(timer);timer=setTimeout(()=>el.style.display='none',3200)}
// Window stack: opening a window from inside another keeps the previous one (its live nodes, so search
// boxes and listeners survive); "← 뒤로" or Esc returns to it, × closes them all.
const modalStack=[];
function modal(title,body,kind=''){
  const bodyEl=$('#dialogbody'),curTitle=$('#dialogtitle').textContent,curKind=dialog.dataset.kind||'';
  if(!dialog.open)modalStack.length=0;
  else if(kind==='fusion'||curKind==='fusion'||(curTitle===title&&curKind===kind)){/* refresh in place */}
  else{
    const again=modalStack.findIndex(m=>m.title===title&&m.kind===kind);
    if(again>=0)modalStack.length=again;
    else modalStack.push({title:curTitle,kind:curKind,nodes:[...bodyEl.childNodes],scroll:bodyEl.scrollTop,outer:dialog.scrollTop});
  }
  dialog.dataset.kind=kind;$('#dialogtitle').textContent=title;bodyEl.innerHTML=body;bodyEl.scrollTop=0;
  syncBack();if(!dialog.open)dialog.showModal();
}
function syncBack(){const b=$('#back');if(b)b.hidden=!modalStack.length}
function modalBack(){
  const prev=modalStack.pop();if(!prev){dialog.close();return}
  const bodyEl=$('#dialogbody');dialog.dataset.kind=prev.kind;$('#dialogtitle').textContent=prev.title;bodyEl.replaceChildren(...prev.nodes);
  requestAnimationFrame(()=>{bodyEl.scrollTop=prev.scroll;dialog.scrollTop=prev.outer});syncBack();
}
$('#close').onclick=()=>dialog.close();dialog.onclick=e=>{if(e.target===dialog)dialog.close()};
$('#back')?.addEventListener('click',modalBack);
dialog.addEventListener('cancel',e=>{if(modalStack.length){e.preventDefault();modalBack()}});
dialog.addEventListener('close',()=>{modalStack.length=0;syncBack()});
function dex(){
  modal('포켓몬 도감','<div class="dex-filter"><input class="search" id="search" placeholder="진화 단계 이름 또는 시너지 검색" aria-label="포켓몬 검색"><select id="costfilter" aria-label="코스트"><option value="">모든 코스트</option>'+[1,2,3,4,5].map(v=>'<option value="'+v+'">'+v+'코스트</option>').join('')+'</select></div><div class="dexgrid" id="dexgrid"></div>');
  function filter(){
    const query=$('#search').value.trim(),price=Number($('#costfilter').value);
    const cards=[];
    for(const u of units){
      if(price&&u.cost!==price)continue;
      const stages=[1,2,3].map(s=>speciesAt(u.id,s).name);
      const idx=query?stages.findIndex(n=>n.includes(query)):0;
      if(query&&idx<0&&!u.id.includes(query)&&!u.traits.some(t=>t.includes(query)))continue;
      cards.push(card(u.id,null,idx>=0?idx+1:1));
    }
    $('#dexgrid').innerHTML=cards.join('')||'<p class="muted">검색 결과가 없습니다.</p>';
  }
  filter();$('#search').oninput=filter;$('#costfilter').onchange=filter;
}
function guide(){modal('플레이 가이드','<div class="guides">'+[['매칭','빠른 매칭은 AI 트레이너 3명과 바로 시작합니다. 경기는 이 브라우저 안에서 진행되며, 포켓몬 그림은 상단의 그림 팩 버튼으로 불러올 수 있습니다.'],['구매와 배치','준비 단계에서 상점의 포켓몬을 선택해 구매하세요. 대기석의 포켓몬을 누른 뒤 전장의 빈 칸을 눌러 배치합니다. 레벨만큼 출전할 수 있습니다. 기물을 끌면 상점 전체가 판매 영역으로 바뀝니다. 표시된 가격을 확인한 뒤 놓거나, 기물을 선택하고 대기석의 판매 버튼을 누르세요.'],['승급과 시너지','같은 별 등급과 계열의 포켓몬 세 마리가 모이면 자동 승급합니다. 3단 진화 계열은 각 별에서 진화하고, 2단 진화 계열은 2성에 진화한 뒤 3성에도 그 모습을 유지합니다. 진화가 없는 기물도 승급하면 능력치가 성장합니다. 이브이는 전장의 풀·얼음 중 더 많이 활성화된 시너지에 맞춰 리피아나 글레이시아로 진화합니다. 서로 다른 포켓몬이 같은 속성이나 특성을 공유하면 시너지가 활성화됩니다.'],['아이템','소지품에서 재료 두 개를 차례로 선택해 조합하거나, 재료를 선택한 뒤 포켓몬을 눌러 장착하세요.'],['단축키','D 상점 새로고침 · F 경험치 구매 · E 선택하거나 가리킨 포켓몬 판매 · W 출전 또는 대기석 복귀 · Q / R 정찰 · Space 내 전장 · Esc 선택 해제. 마우스 오른쪽 버튼으로 상세 정보를 볼 수 있습니다.'],['자동 전투','시간이 끝나거나 모두 준비하면 자동으로 전투를 시작합니다. 패배(무승부 포함) 시 스테이지 기본 피해(2단계 2 · 3단계 6 · 4단계 7 · 5단계 10 · 6단계 12 · 7단계 17)에 살아남은 상대 기물 수만큼 트레이너 체력(100)이 감소하며, 마지막까지 살아남으면 승리합니다.']].map(([h,p])=>'<article><h3>'+h+'</h3><p>'+p+'</p></article>').join('')+'</div>')}
function itemBook(){modal('아이템 조합','<div class="dex-filter"><select id="matfilter" aria-label="조합 재료"><option value="">모든 재료</option>'+components.map(c=>'<option value="'+esc(c)+'">'+esc(materials[c]?.[1]||c)+'</option>').join('')+'</select></div><div id="recipe-list"></div>');const filter=()=>{$('#recipe-list').innerHTML=recipes.filter(r=>!$('#matfilter').value||[r.a,r.b].includes($('#matfilter').value)).map(r=>'<div class="recipe">'+itemIcon(r.name)+'<strong>'+esc(r.name)+'</strong>　'+esc(materials[r.a]?.[1]||r.a)+' + '+esc(materials[r.b]?.[1]||r.b)+'<small>'+esc(r.description)+'</small><small class="formula">'+esc(noteText(itemNotes[r.name]))+'</small></div>').join('')};filter();$('#matfilter').onchange=filter}
function top(eyebrow,title){return '<section class="pagehead"><div class="eyebrow">'+eyebrow+'</div><h1>'+title+'</h1></section>'}
function stage(){return '<section class="stage panel"><div class="view"><span class="area-label">'+esc(season.fieldLabel||'')+'</span>'+(season.lobbyMons||[]).map(([id,x,y])=>'<img class="arena-mon" alt="" src="'+src(id)+'" style="left:'+x+'%;top:'+y+'%">').join('')+'</div><div class="stage-info"><div><h2>'+esc(season.title)+'</h2><p>'+esc(season.tagline||'')+'</p></div><b>4인 대전</b></div></section>'}
// 로비 시즌 선택: 바꾸면 그 시즌으로 다시 불러옵니다. 온라인 방은 방장과 같은 시즌이어야 들어갈 수 있습니다.
function seasonPicker(){return '<label class="field season-field">시즌<select id="season-pick" aria-label="시즌 선택"'+(SEASONS.length<2?' disabled':'')+'>'+SEASONS.map(x=>'<option value="'+esc(x.id)+'"'+(x.id===seasonId?' selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></label>'}
function renderHome(){
  const resume=savedRoom
    ?'<section class="panel match"><h2>이전 대전</h2><p class="match-note">방 코드 <b>'+esc(savedRoom.code)+'</b> · 이 탭에서 참가한 방입니다.</p><button id="resume" class="primary">'+(savedRoom.phase==='ended'?'최종 순위 보기':'이전 방 이어하기')+'</button><button class="secondary" id="discard-room">'+(savedRoom.phase==='ended'?'새 대전 선택':'이전 방 나가고 새 대전 선택')+'</button></section>'
    :'';
  const note={quick:'대전 찾기를 누르면 AI 트레이너 3명과 바로 경기를 시작합니다.',create:netAvailable()?'온라인 방을 만듭니다. 방 코드와 비밀번호를 친구에게 알려 주세요. 경기 시작을 누르면 빈자리에 AI가 참가합니다. 방장이 창을 닫으면 경기가 끝납니다.':'이 기기에서만 쓰는 방입니다. 친구와 함께하는 온라인 방은 깃허브 페이지 버전에서 열 수 있습니다.',code:netAvailable()?'친구에게 받은 방 코드와 비밀번호를 입력하세요.':'온라인 방 입장은 깃허브 페이지 버전에서 할 수 있습니다. 여기서는 이 탭에서 만든 방 코드로만 입장합니다.'};
  const options='<section class="panel match"><h2>대전 참가</h2><div class="switch">'+[['quick','빠른 매칭'],['create','방 만들기'],['code','코드 입장']].map(([k,n])=>'<button data-mode="'+k+'" class="'+(k===mode?'on':'')+'">'+n+'</button>').join('')+'</div>'+seasonPicker()+'<label class="field">트레이너 이름<input maxlength="16" id="nick" autocomplete="nickname" placeholder="닉네임 입력" value="'+esc(nickname)+'"></label>'+(mode==='code'?'<label class="field">초대 코드<input id="code" placeholder="방 코드 입력" maxlength="6" value="'+esc(roomCode)+'"></label>':'')+((mode==='code'||mode==='create')&&netAvailable()?'<label class="field">비밀번호'+(mode==='create'?' (선택)':'')+'<input id="roompw" type="password" maxlength="20" autocomplete="off" placeholder="'+(mode==='create'?'비워 두면 코드만으로 입장':'방 비밀번호')+'"></label>':'')+'<button id="join" class="primary">'+({quick:'대전 찾기',create:'초대방 만들기',code:'대기실 입장'})[mode]+'</button><p class="match-note">'+note[mode]+'</p></section>';
  app.innerHTML=top('BATTLE LOBBY','대전 로비')+'<div class="lobbygrid">'+stage()+(resume||options)+'</div><div class="section-head"><h2>참전 포켓몬</h2><button class="text-btn" data-nav="dex">전체 도감 보기　›</button></div><div class="roster">'+featured.map(x=>card(x)).join('')+'</div>';
}
function waitRoom(){
  const occupied=state.players.length, host=state.me===0;
  const note=state.private
    ?(host?'친구가 입장하면 경기 시작을 누르세요. 혼자 시작해도 남은 자리에 AI가 참가합니다.':esc(state.players[0].name)+' 방장의 시작을 기다립니다.')
    :'<b class="clock"></b> 후 빈자리에 AI가 참가합니다. 네 자리가 차면 바로 시작합니다.';
  const seats=Array.from({length:4},(_,i)=>{
    const p=state.players[i];
    return '<div class="seat"><span class="seatno">'+(i+1)+'</span><strong>'+esc(p?.name||'참가 대기 중')+'</strong><small>'+(!p?'빈자리':[i===0?'방장':'',i===state.me?'나':''].filter(Boolean).join(' · ')||'참가')+'</small></div>';
  }).join('');
  return top('MATCH LOBBY',state.private?'초대방 대기실':'빠른 매칭 중')+'<div class="lobbygrid">'+stage()+'<section class="panel match"><div class="flex between"><h2>참가 트레이너</h2><span class="time">'+occupied+' / 4</span></div><div class="seatlist">'+seats+'</div><button class="secondary" id="copy">초대 코드　'+esc(state.code)+'　⧉</button>'+(net.role==='host'?'<p class="match-note online-note">온라인 방 열림 · '+(roomPassword?'비밀번호 설정됨':'비밀번호 없음')+' · 친구에게 이 페이지 주소와 방 코드'+(roomPassword?', 비밀번호':'')+'를 알려 주세요.</p>':net.role==='guest'?'<p class="match-note online-note">온라인 방에 접속했습니다.</p>':'')+'<p class="match-note">'+note+'</p>'+(host?'<button class="primary" data-act="start">'+(state.private?'경기 시작':'지금 시작')+'</button>':'')+'<button class="text-btn" id="leave">'+(state.private?'대기실 나가기':'매칭 취소')+'</button></section></div>';
}
function myPlayer(){return state.players.find(p=>p.seat===state.me)}
const materials={체:['♥','체력'],공:['⚔','공격력'],특공:['✴','특수공격'],방:['⬟','방어'],특방:['⬡','특수방어'],속:['»','공격 속도'],마나:['♦','PP'],치명타:['◎','치명타']};
const rarity=['','#a8b9ad','#84cf93','#74bce4','#c398e7','#f0c873'];
const recipeMap=new Map(recipes.map(r=>[r.name,r]));
const traitMap=new Map(traits.map(t=>[t.name,t]));
// 시즌 고유 시너지(특정 기물끼리만 이어지는 능력): 시너지 칸에 함께 보이고 일반 시너지 수에는 세지 않습니다.
const UNIQUE=season.uniqueTraits||[],uniqueMap=new Map(UNIQUE.map(t=>[t.name,t]));
for(const t of UNIQUE)traitMap.set(t.name,{name:t.name,thresholds:t.thresholds,description:t.summary,unique:true});
const traitHas=(name,id)=>uniqueMap.has(name)?uniqueMap.get(name).members.includes(id):!!byId.get(id)?.traits.includes(name);
const uniqueIcon=name=>'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9" fill="#3a2f12" stroke="#e8c65a" stroke-width="1.5"/><text x="10" y="14" font-size="11" font-weight="700" text-anchor="middle" fill="#f5dc8a" font-family="sans-serif">'+name[0]+'</text></svg>');
const recipeOf=(a,b)=>recipes.find(r=>(r.a===a&&r.b===b)||(r.a===b&&r.b===a));
const statsOf=piece=>getUnitStats({id:piece.id,form:piece.form,star:piece.star||1,items:piece.items||[]});
const fnum=n=>Number.isFinite(Number(n))?Number(Number(n).toFixed(2)).toLocaleString('ko-KR'):'—';
const timeLeft=()=>Math.max(0,Math.ceil((state.deadline-Date.now()-clockOffset)/1000));
function viewed(){return state.players.find(p=>p.seat===scoutSeat)||myPlayer()}
function ownArena(){return viewed().seat===state.me}
function editable(){const p=myPlayer();return state.phase==='prep'&&p.hp>0&&!p.ready}
function commerceOpen(){return editable()||(state.phase==='combat'&&myPlayer().hp>0)}
function canSell(zone){return editable()||(zone==='bench'&&commerceOpen())}
const TRAIT_ICON_ALIAS=season.traitIconAlias||{};
function traitIcon(name){return '<img class="trait-icon" src="'+esc(uniqueMap.has(name)?uniqueIcon(name):asset('assets/traits/'+(TRAIT_ICON_ALIAS[name]||name)+'.png'))+'" alt="">'}
function itemIcon(name){const mat=materials[name];return mat?'<img class="material-icon" src="'+esc(asset('assets/components/'+name+'.png'))+'" title="'+esc(mat[1])+'" alt="">':'<img class="item-icon" src="'+esc(asset('assets/items/'+name+'.png'))+'" alt="">'}
function noteText(n){return Array.isArray(n)?n.join(' · '):typeof n==='string'?n:''}
function traitCount(p){
  const c=new Map();
  for(const id of new Set(p.board.filter(Boolean).map(unitId))){
    for(const t of byId.get(id)?.traits||[])c.set(t,(c.get(t)||0)+1);
  }
  const ids=new Set(p.board.filter(u=>u&&!u.obj).map(unitId));
  for(const t of UNIQUE){const n=t.count?t.count(ids):t.members.filter(id=>ids.has(id)).length;if(n)c.set(t.name,n)}
  return [...c].map(([name,distinct])=>{
    const bonus=uniqueMap.has(name)?0:Number(p.training?.[name]||0),count=distinct+bonus;
    const thresholds=traitMap.get(name)?.thresholds||[];
    return {name,count,distinct,bonus,thresholds,level:thresholds.filter(x=>x<=count).length,next:thresholds.find(x=>x>count)};
  }).sort((a,b)=>b.level-a.level||b.count-a.count||a.name.localeCompare(b.name,'ko'));
}
// Badge colour follows the reached breakpoint, like the TFT tracker: bronze → silver → gold → prismatic.
function traitTier(t){
  if(!t.level)return 'none';
  const total=t.thresholds.length;
  if(total===1)return 'gold';
  if(t.level===total)return total>=4?'prismatic':'gold';
  return t.level>=2?'silver':'bronze';
}
function traitSteps(t){
  return t.thresholds.map((v,i)=>'<i class="'+(i===t.level-1?'cur':i<t.level?'on':'')+'">'+v+'</i>').join('<em>›</em>');
}
function traitBody(name,row,compact=false){
  const t=traitMap.get(name),ui=uniqueMap.get(name)||traitTiers[name]||{summary:noteText(traitNotes[name])||t.description,tiers:[]};
  const count=row?.count||0,level=row?.level||0;
  const tiers=t.thresholds.map((v,i)=>'<li class="'+(i===level-1?'cur':i<level?'on':'')+'"><b>('+v+')</b><span>'+esc(ui.tiers[i]||'')+'</span></li>').join('');
  const deployed=new Set(),owned=new Set();
  if(state&&['prep','combat'].includes(state.phase)){for(const u of viewed().board.filter(Boolean))deployed.add(unitId(u));for(const u of [...viewed().board,...viewed().bench].filter(Boolean)){owned.add(unitId(u));if(u.id===EEVEE)for(const [f] of EEVEE_FORMS)owned.add(f)}}
  const roster=allUnits.filter(u=>uniqueMap.has(name)?!u.form&&traitHas(name,u.id):u.traits.includes(name)).sort((a,b)=>a.cost-b.cost);
  const extra=state&&season.traitStatus?season.traitStatus(name,viewed()):'';
  return '<p class="trait-summary">'+esc(ui.summary)+'</p>'+(extra?'<p class="trait-status">'+esc(extra)+'</p>':'')+'<ol class="trait-tiers">'+tiers+'</ol>'+
    '<div class="trait-roster">'+roster.map(u=>'<button class="trait-unit '+(deployed.has(u.id)?'on':owned.has(u.id)?'own':'')+'" '+(compact?'':'data-unit="'+esc(u.id)+'"')+' style="--tier:'+rarity[u.cost]+'" title="'+esc(speciesAt(u.id,1).name+' · '+u.cost+'코스트')+'">'+picture(u.id,'tip-art')+'<small>'+esc(speciesAt(u.id,1).name)+'</small></button>').join('')+'</div>';
}
function traitHead(name,row){
  const t=traitMap.get(name),r=row||{name,count:0,level:0,thresholds:t.thresholds,bonus:0};
  return '<div class="trait-head tier-'+traitTier(r)+'"><span class="syn-badge">'+traitIcon(name)+'</span><div><strong>'+esc(name)+'</strong><span class="syn-steps">'+traitSteps(r)+'</span></div><span class="trait-count">'+r.count+(r.bonus?'<sup>증강 +'+r.bonus+'</sup>':'')+'</span></div>';
}
function currentTeamPieces(){
  const byFamily=new Map();
  if(state&&['prep','combat'].includes(state.phase)){
    for(const piece of viewed().board.filter(Boolean))if(!byFamily.has(piece.id)||byFamily.get(piece.id).star<piece.star)byFamily.set(piece.id,piece);
  }
  return byFamily;
}
function traitDetails(name){
  const t=traitMap.get(name);if(!t)return;
  const row=state&&['prep','combat'].includes(state.phase)?traitCount(viewed()).find(x=>x.name===name):null;
  const back=isMobile()&&state&&['prep','combat'].includes(state.phase)?'<button class="plain-link m-back" data-hud="synergy">← 전체 시너지</button>':'';
  modal(t.name,'<div class="trait-sheet">'+traitHead(name,row)+traitBody(name,row)+'</div>'+back,'trait');
}
function effectText(effect) {
  return effect.label+' '+fnum(effect.value)+(effect.unit==='피해'?'':effect.unit);
}
// TFT-style: per-star values (current star bright) coloured by the stat they scale with, plus the ratio.
function skillLine(p){
  const rows=getStarProgression(p),cur=Math.min(2,(p.star||1)-1),u=byId.get(unitId(p));if(!rows.length)return '';
  const phys=u.role.startsWith('공격력'),key=phys?'atk':'ap',label=phys?'공격력':'특수공격';
  return rows[cur].effects.map((e,k)=>{
    const scales=e.unit==='피해'||e.unit==='HP',vals=rows.map(r=>r.effects[k]?.value);
    const per=vals.map((v,i)=>'<span class="'+(i===cur?'cur':'')+'">'+fnum(v)+'</span>').join('<i>/</i>');
    const ratio=scales&&rows[cur].stats[key]?' <span class="st-'+key+'">('+label+' '+Math.round(e.value/rows[cur].stats[key]*100)+'%)</span>':'';
    return '<span class="sk-eff">'+esc(e.label)+' <b class="sk-vals '+(scales?'st-'+key:'')+'">'+per+'</b>'+(scales?(e.unit==='HP'?' HP':''):esc(e.unit))+ratio+'</span>';
  }).join('');
}
function statBundle(p){
  const base=getUnitStats({id:p.id,form:p.form,star:p.star||1,items:[]}),gear=statsOf(p);
  const holder=state&&['prep','combat'].includes(state.phase)?[viewed(),...state.players].find(q=>q.board.some(v=>v&&v.uid===p.uid)):null;
  const team=holder?getTeamStats(holder.board,holder.training).get(p.uid)||gear:gear;
  return {base,gear,team,cur:{...team,...(p.live||{})}};
}
const STAT_KEYS={maxHp:'hp',hp:'hp',atk:'atk',ap:'ap',def:'def',res:'res',speed:'as',crit:'crit',range:'range',pp:'pp'};
function skillText(p,rows=getStarProgression(p)){
  const row=rows[(p.star||1)-1];
  return row.effects.map(effectText).join(' · ')+'　기준 위력 P '+fnum(row.skillPower)+' (방어·치명타·전투 중 효과 적용 전)';
}
// Current value, with the bonus over the naked unit in green parentheses (red if lowered).
// Hover shows where it comes from: base · items · traits/augments (or combat effects while fighting).
function statGrid(p){
  const base=getUnitStats({id:p.id,form:p.form,star:p.star||1,items:[]}),gear=statsOf(p);
  const holder=state&&['prep','combat'].includes(state.phase)?[viewed(),...state.players].find(q=>q.board.some(v=>v&&v.uid===p.uid)):null;
  const team=holder?getTeamStats(holder.board,holder.training).get(p.uid)||gear:gear;
  const cur={...team,...(p.live||{})};
  const row=(label,key,fmt=fnum,scale=1,suffix='')=>{
    const b=base[key]*scale,g=gear[key]*scale,t=team[key]*scale,c=cur[key]*scale,d=c-b;
    const parts=['기본 '+fmt(b)+suffix];
    if(Math.abs(g-b)>.005)parts.push('장비 '+(g>b?'+':'')+fmt(g-b)+suffix);
    if(Math.abs(t-g)>.005)parts.push('시너지·증강 '+(t>g?'+':'')+fmt(t-g)+suffix);
    if(p.live&&Math.abs(c-t)>.005)parts.push('전투 효과 '+(c>t?'+':'')+fmt(c-t)+suffix);
    const bonus=Math.abs(d)>.005?'<span class="stat-bonus '+(d>0?'up':'down')+'">('+(d>0?'+':'')+fmt(d)+suffix+')</span>':'';
    return '<div class="st-'+(STAT_KEYS[key]||key)+'" title="'+esc(parts.join(' · '))+'"><dt>'+label+'</dt><dd>'+fmt(c)+suffix+bonus+'</dd></div>';
  };
  const hp='<div title="'+esc('기본 '+fnum(base.maxHp)+(Math.abs(gear.maxHp-base.maxHp)>.5?' · 장비 +'+fnum(gear.maxHp-base.maxHp):'')+(Math.abs(team.maxHp-gear.maxHp)>.5?' · 시너지·증강 +'+fnum(team.maxHp-gear.maxHp):''))+'" class="st-hp"><dt>체력</dt><dd>'+fnum(cur.hp)+(Math.round(cur.hp)!==Math.round(cur.maxHp)?' / '+fnum(cur.maxHp):'')+(cur.maxHp-base.maxHp>.5?'<span class="stat-bonus up">(+'+fnum(cur.maxHp-base.maxHp)+')</span>':'')+'</dd></div>';
  return '<dl class="stat-grid">'+hp+
    '<div class="st-pp"><dt>PP</dt><dd>'+fnum(cur.pp)+' / '+fnum(cur.maxPp)+(Math.round(cur.maxPp)!==Math.round(base.maxPp)?'<span class="stat-bonus '+(cur.maxPp<base.maxPp?'up':'down')+'">('+(cur.maxPp>base.maxPp?'+':'')+fnum(cur.maxPp-base.maxPp)+')</span>':'')+'</dd></div>'+
    row('공격력','atk')+row('특수공격','ap')+row('방어','def')+row('특수방어','res')+
    row('공격 속도','speed',v=>fnum(v),1,'/초')+row('사거리','range',v=>fnum(v),1,'칸')+row('치명타','crit',v=>fnum(v),100,'%')+
    '<div><dt>평타 PP</dt><dd>'+fnum(cur.ppPerAttack)+'</dd></div><div><dt>초당 PP</dt><dd>'+fnum(cur.ppPerSecond)+'</dd></div></dl>';
}
let sheetPiece=null;
function evolutionTable(p,rows){
  const fields=[
    ['체력',r=>fnum(r.stats.maxHp)],['공격력 / 특수공격',r=>fnum(r.stats.atk)+' / '+fnum(r.stats.ap)],
    ['방어 / 특방',r=>fnum(r.stats.def)+' / '+fnum(r.stats.res)],['공격 속도',r=>fnum(r.stats.speed)+'/초'],
    ['사거리',r=>fnum(r.stats.range)+'칸'],['시작 / 최대 PP',r=>fnum(r.stats.pp)+' / '+fnum(r.stats.maxPp)],
    ['기술 위력 P',r=>fnum(r.skillPower)],['기술 효과',r=>r.effects.map(effectText).join(' · ')]
  ];
  return '<h3 class="mini-title">별 등급별 성장</h3><div class="evo-scroll"><table class="evo-table"><thead><tr><th>등급</th>'+rows.map(r=>{
    const species=speciesAt(p.id,r.star);
    return '<th class="'+(r.star===p.star?'evo-current':'')+'"><button data-detail-star="'+r.star+'" aria-label="'+esc(species.name)+' '+r.star+'성 상세">'+picture(p.id,'',r.star)+'<b>'+esc(species.name)+'</b><span>'+'★'.repeat(r.star)+'</span></button></th>';
  }).join('')+'</tr></thead><tbody><tr><th>필요 수량</th>'+rows.map(r=>'<td>'+r.copies+'마리</td>').join('')+'</tr>'+fields.map(([label,fmt])=>'<tr><th>'+label+'</th>'+rows.map(r=>'<td class="'+(r.star===p.star?'evo-current':'')+'">'+esc(fmt(r))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function unitDetail(arg,selectedStar){
  const initial=typeof arg==='string'?{id:arg,star:1,items:[]}:arg;
  if(!initial||!byId.has(initial.id))return;
  sheetPiece={...initial,star:initial.star||1,items:[...(initial.items||[])]};
  const p={...sheetPiece,star:selectedStar||sheetPiece.star},u=byId.get(p.id),species=speciesAt(p.id,p.star);
  const rows=getStarProgression(p);
  modal(species.name,'<div class="unit-sheet"><div class="unit-cover" style="--tone:'+rarity[u.cost]+'">'+picture(p.id,'',p.star)+'<span>'+'★'.repeat(p.star)+'</span></div><div><div class="type-line">'+u.cost+'코스트 · '+roleTag(u.role)+' · '+esc(u.id)+' 계열</div><h3>'+esc(species.name)+'</h3><div class="tags">'+[...u.traits,...UNIQUE.filter(t=>t.members.includes(u.id)).map(t=>t.name)].map(t=>'<button class="tag" data-trait="'+esc(t)+'">'+traitIcon(t)+' '+esc(t)+'</button>').join('')+'</div></div></div>'+statGrid(p)+
    '<article class="technique"><h3>'+esc(u.skill)+'</h3><p>'+esc(u.description)+'</p><p class="formula">'+esc(skillText(p,rows))+'</p><details class="skill-base"><summary>1성 기술 동작과 계수</summary><p>'+esc(skillFormula(p.id))+'</p></details><button type="button" class="lightbtn" data-preview-move="'+esc(u.id)+'" data-preview-star="'+p.star+'">기술 미리보기</button></article>'+
    evolutionTable(p,rows)+(p.items?.length?'<h3 class="mini-title">장착 아이템</h3>'+p.items.map(a=>'<button class="item-chip" data-item-info="'+esc(a)+'">'+itemIcon(a)+esc(a)+'</button>').join(''):''));
}
function itemDetail(name){const r=recipeMap.get(name);modal(materials[name]?.[1]||name,'<div class="item-detail">'+itemIcon(name)+' <b>'+esc(materials[name]?.[1]||name)+'</b></div>'+(r?'<p class="muted">'+esc(materials[r.a]?.[1]||r.a)+' + '+esc(materials[r.b]?.[1]||r.b)+'</p><p class="effect-desc">'+esc(r.description)+'</p>':'')+'<p class="formula">'+esc(noteText(itemNotes[name]))+'</p>'+(r?'':'<h3 class="mini-title">조합 가능 아이템</h3><div class="unit-pills">'+recipes.filter(k=>k.a===name||k.b===name).map(k=>'<button data-item-info="'+esc(k.name)+'">'+itemIcon(k.name)+' '+esc(k.name)+'</button>').join('')+'</div>'))}
function positionStyle(p) {
  return 'left:'+p.x+'%;top:'+p.y+'%;width:'+p.width+'%;height:'+p.height+'%';
}
function pieceCell(zone,index,p,display) {
  const mine=display.seat===state.me;
  const chosen=mine&&selection?.from===zone&&selection.slot===index;
  const board=zone==='board',label=(board?'전장':'대기석')+' '+(index+1)+'번 '+(p?monName(p)+' '+p.star+'성':'빈칸');
  const u=byId.get(unitId(p)),gear=p?.items||[];
  const style='--tier:'+(rarity[u?.cost]||'#a3b5ae')+';'+(board?positionStyle(arenaPoint(localCell(index))):'');
  const stars=p?'<span class="starbar">'+'★'.repeat(p.star)+'</span>'+(mine&&p.star===1&&readyIds.has(p.id)?'<span class="merge-badge" title="상점에서 사면 2성">▲</span>':''):'';
  const equipment='<span class="gearbar">'+gear.map(itemIcon).join('')+'</span>';
  const portrait=p?'<span class="piece-shadow"></span><span class="piece-frame">'+picture(unitId(p),'piece-sprite unit-art star-'+p.star,p.star,p.uid)+'</span>':'';
  const name=p?'<span class="piece-name">'+esc(monName(p))+'</span>':'';
  const content=board?portrait+stars+equipment+name:'<span class="bench-badges">'+stars+equipment+'</span>'+portrait+name;
  const ready=mine&&p&&p.star===1&&readyIds.has(p.id);
  return '<button class="tile '+zone+'-tile '+(p?'unit-on ':'')+(ready?'merge-ready ':'')+(chosen?'selected ':'')+(board&&index===ANCHOR?.slot?'grass-tile':'')+'" style="'+style+'" data-zone="'+zone+'" data-slot="'+index+'" data-seat="'+display.seat+'" '+(p&&mine&&canSell(zone)?'draggable="true"':'')+' aria-label="'+esc(label)+'" title="'+esc(u?monName(p)+' · '+u.skill:label)+'">'+content+'</button>';
}
function synergyPane(p){
  const rows=traitCount(p);
  const row=t=>'<button class="syn tier-'+traitTier(t)+'" data-trait="'+esc(t.name)+'" aria-label="'+esc(t.name+' '+t.count+(t.next?' / 다음 '+t.next:''))+'">'+
    '<span class="syn-badge">'+traitIcon(t.name)+'</span>'+
    '<span class="syn-count">'+t.count+(t.bonus?'<sup>+'+t.bonus+'</sup>':'')+'</span>'+
    '<span class="syn-body"><b>'+esc(t.name)+'</b><span class="syn-steps">'+traitSteps(t)+'</span></span></button>';
  const active=rows.filter(t=>t.level),idle=rows.filter(t=>!t.level);
  return '<section class="hud-panel synergy-pane"><h2>시너지 <small>'+active.length+'개 활성</small></h2><div class="syn-list">'+
    (rows.length?active.map(row).join('')+(idle.length&&active.length?'<div class="syn-sep"></div>':'')+idle.map(row).join(''):'<p class="hud-empty">출전한 포켓몬 없음</p>')+'</div></section>';
}
// Tools of the same kind share one slot with a ×N count (the slot acts on the first copy).
const STACKED_ITEMS=new Set(['재조합기','자석제거기']);
function bagEntries(items){const out=[],seen=new Map();items.forEach((n,i)=>{if(STACKED_ITEMS.has(n)&&seen.has(n)){seen.get(n).count++;return}const e={n,i,count:1};if(STACKED_ITEMS.has(n))seen.set(n,e);out.push(e)});return out}
const bagCount=e=>e.count>1?'<b class="bag-count">×'+e.count+'</b>':'';
function bagPane(p){
  const hasSelection=itemSel!==null&&p.items[itemSel];
  return '<section class="hud-panel bag-pane"><h2>아이템 <button class="plain-link" data-nav="items">조합표</button></h2>'+
    '<div class="bag-grid">'+(p.items.length?bagEntries(p.items).map(({n,i,count})=>'<button class="bag-slot '+(itemSel===i?'selected':'')+'" data-item="'+i+'" '+(commerceOpen()&&ownArena()?'draggable="true"':'')+' aria-label="'+esc(materials[n]?.[1]||n)+(count>1?' '+count+'개':'')+'" title="'+esc(materials[n]?.[1]||n)+'">'+itemIcon(n)+bagCount({count})+'<small>'+esc(materials[n]?.[1]||n)+'</small></button>').join(''):'<span class="muted">비어 있음</span>')+
    '</div><div class="gear-tip" id="gear-tip">'+(hasSelection?'장착할 포켓몬 또는 조합 재료를 선택하세요.':'')+'</div>'+
    (hasSelection?'<button class="plain-link" data-item-info="'+esc(p.items[itemSel])+'">'+esc(materials[p.items[itemSel]]?.[1]||p.items[itemSel])+' 효과</button>':'')+'</section>';
}
function ranksPane(){
  const max=state.economy.startHp;
  const rows=state.rank.map((seat,index)=>{
    const p=state.players.find(v=>v.seat===seat),result=p.lastResult;
    const recent=result?.round===(state.phase==='ended'?state.round:state.round-1);
    const loss=recent?Math.min(max-p.hp,result.damage||0):0;
    const hp=Math.max(0,Math.min(max,p.hp));
    return '<button class="rank-row '+(seat===viewed().seat?'looking ':'')+(hp===0?'eliminated':'')+'" data-scout="'+seat+'" aria-label="'+esc(p.name+' 체력 '+hp+' / '+max+(loss?', 직전 피해 '+loss:''))+'"><span class="rank-index">'+(index+1)+'</span><span class="rank-main"><strong>'+esc(p.name)+' <small>'+(seat===state.me?'나':p.ai?'AI':'')+'</small></strong><span class="rank-sub"><b>Lv.'+p.level+'</b>'+(p.streak>=2?'<em class="win">'+p.streak+'연승</em>':p.streak<=-2?'<em class="loss">'+(-p.streak)+'연패</em>':'')+traitCount(p).filter(t=>t.level).slice(0,3).map(t=>'<i title="'+esc(t.name+' '+t.count)+'">'+traitIcon(t.name)+t.count+'</i>').join('')+'</span><span class="hp" style="--hp:'+100*hp/max+'%;--loss:'+100*loss/max+'%"><i></i></span></span><b>'+hp+(loss?'<small class="hp-delta">−'+loss+'</small>':'')+'</b></button>';
  });
  return '<section class="hud-panel ranks-pane"><h2>트레이너 <small>체력 / '+max+'</small></h2>'+rows.join('')+'</section>';
}
function inspection(){
  if(!inspected)return '';
  const live=state?.phase==='combat'?replay?.piece?.(inspected.uid):null;
  const roster=[...viewed().board,...viewed().bench].find(p=>p?.uid===inspected.uid);
  const p=live?{...live,live}:roster||inspected,u=byId.get(unitId(p));
  const gear=(p.items||[]).map(name=>'<button class="ins-gear" data-item-info="'+esc(name)+'">'+itemIcon(name)+esc(materials[name]?.[1]||name)+'</button>').join('');
  if(isMobile()&&!inspectFull){
    const {base,cur}=statBundle(p);
    const cell=(k,label,key,cmp=key)=>{const d=(cur[cmp]??0)-(base[cmp]??0),v=key==='hp'?(cur.hp??cur.maxHp):cur[key];return '<div class="st-'+k+'"><dt>'+label+'</dt><dd>'+fnum(v)+(Math.abs(d)>.005?'<span class="stat-bonus '+(d>0?'up':'down')+'">('+(d>0?'+':'')+fnum(d)+')</span>':'')+'</dd></div>'};
    return '<div class="ins-card"><div class="ins-title"><strong>'+esc(monName(p))+'</strong><span class="ins-stars">'+'★'.repeat(p.star||1)+'</span><button data-close-inspect aria-label="기물 정보 닫기">×</button></div>'+
      '<div class="ins-sub">'+u.cost+'코 · '+roleTag(u.role)+' · '+esc(u.traits.join(' · ')||'시너지 없음')+'</div>'+
      '<div class="ins-skill sk-line"><b class="sk-name">'+esc(u.skill)+'</b>'+skillLine(p)+'</div>'+
      ((p.items||[]).length?'<div class="ins-equipped">'+(p.items||[]).map(n=>'<button class="ins-gear" data-item-info="'+esc(n)+'">'+itemIcon(n)+'</button>').join('')+'</div>':'')+
      '<dl class="ins-mini">'+cell('hp','체력','hp','maxHp')+cell('atk','공격','atk')+cell('ap','특공','ap')+cell('def','방어','def')+cell('res','특방','res')+cell('as','공속','speed')+'</dl>'+
      '<button class="ins-more" data-inspect-full>자세히</button></div>';
  }
  return '<div class="ins-title"><strong>'+esc(monName(p))+'</strong>'+(isMobile()?'<button class="ins-less" data-inspect-full>간단히</button>':'')+'<button data-close-inspect aria-label="기물 정보 닫기">×</button></div>'+
    '<div class="ins-sub">'+ '★'.repeat(p.star||1)+' · '+u.cost+'코스트 · '+roleTag(u.role)+'</div><p>'+esc(u.traits.join(' · '))+'</p>'+
    '<h3>'+esc(u.skill)+'</h3><p>'+esc(u.description)+'</p><p class="ins-formula sk-line">'+skillLine(p)+'</p>'+
    '<h3>장착 아이템</h3><div class="ins-equipped">'+(gear||'없음')+'</div><h3>능력치</h3>'+statGrid(p);
}
function selectInspect(piece,paint=true){
  if(!piece||!byId.has(piece.id))return;
  inspected={...piece,items:[...(piece.items||[])]};
  if(paint&&$('#inspect-panel')){$('#inspect-panel').innerHTML=inspection();placeInspect()}
}
// Portrait phones: the info card floats inside the battlefield — on the enemy half when an own/bench/shop
// piece was tapped, on the bottom when something in the upper half was tapped — so the top bar stays visible.
let lastTapY=null;
document.addEventListener('pointerdown',e=>{if(!e.target.closest?.('.right-rail'))lastTapY=e.clientY},true);
function placeInspect(){
  if(!document.documentElement.classList.contains('m-port'))return;
  requestAnimationFrame(()=>{
    const panel=$('#inspect-panel'),rail=panel?.closest('.right-rail'),cam=$('#arena-shell')||$('#arena-camera');
    if(!rail||!cam||!panel.innerHTML.trim())return;
    const r=cam.getBoundingClientRect(),max=Math.max(140,r.height-8);
    rail.style.setProperty('--ins-max',max+'px');
    const h=Math.min(rail.offsetHeight,max),upper=lastTapY!=null&&lastTapY>=r.top&&lastTapY<r.top+r.height*.5;
    rail.style.setProperty('--ins-top',Math.max(4,upper?r.bottom-h-4:r.top+4)+'px');
  });
}
const fieldGridMarkup=arenaGrid();
const pendingOrbs=new Set();
function collectFieldOrb(id){
  const owner=myPlayer();
  if(!ownArena()||!owner?.lootOrbs?.some(o=>o.id===id)||pendingOrbs.has(id))return;
  pendingOrbs.add(id);tick();
  Promise.resolve(act('pickup',{orbId:id})).finally(()=>{pendingOrbs.delete(id);tick()});
}
const augmentInfo={
  anvil:['재료 모루 2개','◆◆','모루를 열 때마다 재료 3개 중 하나를 골라 얻습니다. 2개를 받습니다.'],
  gold:['골드 10 + 이자 상한 +1','G+','즉시 10골드를 얻고, 이자로 받을 수 있는 최대 골드가 1 늘어납니다.'],
  trait:['시너지 강화','+1','지금 출전 중인 시너지 2개 중 하나를 골라, 그 시너지의 기물 수를 영구히 +1 합니다.']
};
function augmentPane(p){
  const round=state.stage?.label||'';
  if(p.augmentChoices?.length){
    return '<div class="carousel augment-pane"><div class="carousel-head"><b>증강 선택</b><small>'+esc(round)+' · 하나를 고르세요 · 안 고르면 전투 시작 때 골드 증강</small></div><div class="augment-row">'+p.augmentChoices.map(k=>{const [t,ic,d]=augmentInfo[k];return '<button class="augment-card" data-augment="'+k+'"><i>'+ic+'</i><strong>'+esc(t)+'</strong><small>'+esc(d)+'</small></button>'}).join('')+'</div></div>';
  }
  if(p.augmentTraitChoices?.length){
    const rows=traitCount(p);
    return '<div class="carousel augment-pane"><div class="carousel-head"><b>시너지 강화</b><small>+1 할 시너지를 고르세요</small></div><div class="augment-row">'+p.augmentTraitChoices.map(t=>{const r=rows.find(x=>x.name===t),n=r?.count||0,th=traitMap.get(t)?.thresholds||[],next=th.find(x=>x>n);return '<button class="augment-card trait" data-augment-trait="'+esc(t)+'" style="--tone:'+(tone[t]||'#b9adc9')+'"><i>'+traitIcon(t)+'</i><strong>'+esc(t)+'</strong><small>'+n+' → '+(n+1)+(next?' · 다음 단계 '+next:' · 최고 단계')+(next===n+1?' (지금 바로 활성!)':'')+'</small></button>'}).join('')+'</div></div>';
  }
  return '<div class="carousel augment-pane anvil"><div class="carousel-head"><b>재료 모루</b><small>남은 모루 '+p.anvils+'개 · 재료 하나를 고르세요</small></div><div class="augment-row">'+p.anvilChoices.map(n=>'<button class="augment-card item" data-anvil="'+esc(n)+'" data-tip-item="'+esc(n)+'">'+itemIcon(n)+'<strong>'+esc(materials[n]?.[1]||n)+'</strong></button>').join('')+'</div></div>';
}
function carouselPane(){
  const c=state.carousel,me=state.me;
  const cards=c.options.map((o,i)=>{
    const u=byId.get(o.id),taker=o.takenBy!=null?state.players.find(q=>q.seat===o.takenBy):null;
    return '<button class="carousel-card'+(taker?' taken':'')+'" data-carousel="'+i+'" style="--tier:'+rarity[u.cost]+'" '+(taker||c.picked!=null?'disabled':'')+' aria-label="'+esc(monName({id:o.id,star:1})+' · '+(materials[o.item]?.[1]||o.item))+'">'+
      '<span class="carousel-cost">'+u.cost+'</span>'+picture(o.id,'carousel-art')+'<strong>'+esc(monName({id:o.id,star:1}))+'</strong>'+
      '<span class="carousel-item" data-tip-item="'+esc(o.item)+'">'+itemIcon(o.item)+'<small>'+esc(materials[o.item]?.[1]||o.item)+'</small></span>'+
      (taker?'<em>'+esc(taker.name)+'</em>':'')+'</button>';
  }).join('');
  const order=c.order.map(({seat})=>{const q=state.players.find(v=>v.seat===seat);const done=c.options.some(o=>o.takenBy===seat);return '<span class="'+(done?'done':'')+(seat===me?' me':'')+'">'+esc(q?.name)+(done?' ✓':'')+'</span>';}).join('');
  return '<div class="carousel" data-unlock="'+(c.unlockAt||0)+'" data-picked="'+(c.picked!=null)+'"><div class="carousel-head"><b>'+esc(stageModes[state.stage?.kind]||'회전초밥')+'</b><small id="carousel-turn"></small><span class="carousel-order">'+order+'</span></div><div class="carousel-row">'+cards+'</div></div>';
}
function orbLayer(display){
  if(display.seat!==state.me)return '';
  const supplies=state.phase==='prep'&&(display.augmentChoices?.length||display.augmentTraitChoices?.length||display.anvilChoices?.length)?augmentPane(display):state.carousel&&state.phase==='prep'?carouselPane():state.stage?.kind==='supply'&&state.phase==='prep'&&display.lootChoices?.length
    ?'<div class="field-supply"><b>공동 보급 · 하나 선택</b><div>'+display.lootChoices.map(n=>'<button data-loot="'+esc(n)+'">'+itemIcon(n)+' '+esc(materials[n]?.[1]||n)+'</button>').join('')+'</div></div>':'';
  return supplies+(display.lootOrbs||[]).map((o,i,all)=>{
    const pos=arenaPoint(o);
    // Stacked knockouts may share a hex. Spread their click targets slightly.
    const n=all.slice(0,i).filter(v=>v.x===o.x&&v.y===o.y).length;
    const x=pos.x+(n%2?1:-1)*Math.ceil(n/2)*3.5, y=pos.y-(n?2:0);
    const name=o.kind==='gold'?o.amount+'골드':(materials[o.item]?.[1]||o.item)+' 재료';
    const hidden=o.availableAt>Date.now()+clockOffset||pendingOrbs.has(o.id);
    return '<button class="field-orb '+o.kind+'" data-orb="'+esc(o.id)+'" data-at="'+o.availableAt+'" style="left:'+x+'%;top:'+y+'%" '+(hidden?'hidden':'')+' title="'+esc(name)+' 획득" aria-label="'+esc(name)+' 구슬 획득"><span>'+(o.kind==='gold'?'G':'◆')+'</span><small>'+esc(name)+' 받기</small></button>';
  }).join('');
}
// The grass hex only lights up while 풀 is active for that side (like TFT's trait-marked hexes).
const GRASS_SHARE=ANCHOR?.share||[];
function grassLevel(p){return p&&ANCHOR?traitCount(p).find(t=>t.name===ANCHOR.trait)?.level||0:0}
function grassMarks(display,rival,prep){
  const mark=(p,away)=>{
    const lv=grassLevel(p);if(!lv)return '';
    const pt=arenaPoint(localCell(ANCHOR.slot,away)),holder=p.board[ANCHOR.slot],ok=holder&&byId.get(unitId(holder))?.traits.includes(ANCHOR.trait);
    const text=ok?GRASS_SHARE[lv]+'%':(prep&&!away?ANCHOR.hintPrep:ANCHOR.hintEmpty);
    return '<span class="grass-mark '+(away?'away ':'')+(ok?'':'empty')+'" style="left:'+pt.x+'%;top:'+pt.y+'%"><i></i><b>'+esc(text)+'</b></span>';
  };
  return mark(display,false)+(rival?mark(rival,true):'');
}
function arenaShell(display,showFight,enemy) {
  const mine=display.seat===state.me,prep=state.phase==='prep';
  const pending=!prep&&!showFight,enc=state.encounter;
  const matchup=state.watchSeat===display.seat?state.stage:null;
  const rival=matchup?.opponentSeat!=null?state.players.find(q=>q.seat===matchup.opponentSeat):null;
  const enemies=enc?.units||rival?.board.map((u,pos)=>u&&({...u,pos})).filter(Boolean)||[];
  const wild=prep?enemies.map(u=>{
    const position=arenaPoint(localCell(u.pos,true)), owner=enc?'야생':rival.name;
    return '<button class="tile board-tile wild-piece '+(enc?'wild-enemy ':'')+'unit-on" data-unit="'+esc(u.id)+'" data-star="'+u.star+'" style="'+positionStyle(position)+'" aria-label="'+esc(owner+' · '+monName(u))+'"><span class="piece-shadow"></span><span class="piece-frame">'+picture(u.id,'piece-sprite unit-art star-'+u.star,u.star,u.uid||'wild-'+u.pos)+'</span><span class="starbar">'+'★'.repeat(u.star)+'</span><span class="piece-name">'+esc(monName(u))+'</span></button>';
  }).join(''):'';
  const previous=display.lastResult?.round===state.round-1?display.lastResult:null;
  const recap=resultCaption(previous);
  const foe=enc?.name||rival?.name||enemy;
  const caption=enc?'야생전 · '+enc.name+' · '+enc.reward:prep?(foe?'상대 · '+foe+(matchup?.ghost?' (분신)':''):(state.stage?.name||'배치 단계')):pending?'선택한 전투를 불러오는 중':enemy?'상대 · '+enemy:'자동 전투';
  const grassOn=(grassLevel(display)?' grass-home':'')+(!enc&&grassLevel(rival)?' grass-away':'');
  return '<div id="arena-shell" class="arena-shell'+grassOn+'"><div id="arena-camera" class="arena-camera"><div class="arena-ground"></div>'+fieldGridMarkup+
    '<div id="grass-marks">'+(enc?grassMarks(display,null,prep):grassMarks(display,rival,prep))+'</div>'+
    '<div class="field-banner"><b>'+esc(mine?'내 전장':display.name+'의 전장')+'</b><small>'+esc(caption)+'</small></div>'+
    '<div class="deployment-zones" '+(prep?'':'hidden')+'><span class="enemy-label">상대 진영 · 배치 불가</span><span class="ally-label">'+(mine?'아군 배치 구역':'정찰 중 · 배치 불가')+'</span></div>'+
    '<div id="prep-actors" '+(prep?'':'hidden')+'>'+wild+(prep?display.board.map((p,i)=>pieceCell('board',i,p,display)).join(''):'')+'</div>'+
    '<div id="fight" '+(showFight?'':'hidden')+'></div><div id="loot-orbs">'+orbLayer(display)+'</div></div><div class="arena-caption"><div id="arena-identity">'+
    (mine?'<b>'+esc(display.name)+'</b>':'<button data-scout="'+state.me+'">내 전장 복귀 <kbd>Space</kbd></button>')+
    '<small>'+esc(prep?display.board.filter(u=>u&&!u.obj).length+' / '+display.level+' 배치':pending?'정찰 연결 중':'자동 전투')+'</small></div>'+
    '<span id="round-result" class="round-result" title="'+esc(recap)+'">'+esc(recap)+'</span>'+'<div id="arena-feed"></div></div></div>';
}
function shopCard(id,slot,p,can){
  if(!id)return '<div class="shop-empty"><i>◇</i><small>'+(p.shopRefreshing?'갱신 중':'구매 완료')+'</small></div>';
  const u=byId.get(id),species=speciesAt(id,1);
  const copies=[...p.board,...p.bench,...(p.pendingCopies||[])].filter(piece=>piece?.id===id);
  const owned=copies.length>0, upgrade=copies.filter(piece=>piece.star===1).length%3===2;
  const hint=upgrade?'승급':owned?'보유':'';

  const planned=activePlanIds().has(id);
  return '<div class="shop-unit '+(owned?'owned ':'')+(upgrade?'upgrade':'')+(planned?' planned':'')+'" style="--tier:'+rarity[u.cost]+'">'+(planned?'<span class="plan-star" title="팀 플래너 프리셋">★</span>':'')+
    '<div class="shop-meta">'+(hint?'<span class="'+(upgrade?'upgrade-hint':'owned-hint')+'">'+hint+'</span>':'')+
    '<button class="shop-pay" data-buy="'+slot+'" data-offer-id="'+esc(id)+'" '+(!can||p.gold<u.cost?'disabled':'')+' aria-label="'+esc(species.name)+' '+u.cost+'골드 구매"><span class="pay-word">구매 </span>'+coin+' '+u.cost+'</button></div>'+
    '<button class="shop-purchase" data-shop-detail="'+slot+'" title="눌러서 구매 · 오른쪽 클릭으로 정보" aria-label="'+esc(species.name)+' '+u.cost+'골드 구매">'+
    '<span class="shop-portrait"><span class="card-figure">'+picture(id)+'</span></span>'+
    '<span class="shop-title"><strong>'+esc(species.name)+'</strong></span>'+'<span class="shop-traits">'+traitTags(u.traits)+'</span></button></div>';
}
function salePrice(piece){return saleValue(byId.get(piece.id).cost,piece.star)}
let goldChange=null;
function treasury(p,e){
  const cap=p.interestCap??e.interestCap,interest=Math.min(cap,Math.floor(p.gold/e.interestStep));
  const markers=Array.from({length:cap},(_,i)=>'<i class="'+(i<interest?'earned':'')+'"></i>').join('');
  const delta=goldChange?.code===state.code&&goldChange.until>Date.now()?goldChange.value:0;
  return '<button class="treasury" data-econ="gold" aria-label="'+p.gold+'골드, 이자 '+interest+'골드, 수입 내역" title="보유 골드 · 현재 잔액 기준 이자 +'+interest+'G"><span class="treasury-value"><i class="coin-stack" aria-hidden="true"></i><strong>'+p.gold+'</strong></span><span class="interest-ticks" aria-hidden="true">'+markers+'</span>'+
    (delta?'<span class="gold-change '+(delta>0?'gain':'spend')+'">'+(delta>0?'+':'−')+Math.abs(delta)+'</span>':'')+'</button>';
}
function shopDeck(p){
  const paid=pendingActions.filter(c=>['buy','reroll','xp','sell'].includes(c.action));
  const pending=paid.length?'<small role="status">'+({buy:'구매',reroll:'새로고침',xp:'경험치 구매',sell:'판매'}[paid[0].action])+' 처리 중'+(paid.length>1?' · '+paid.length+'건':'')+'</small>':'';
  const e=state.economy,can=commerceOpen(),max=p.level>=e.maxLevel;
  return '<section class="shop-deck"><div class="wallet">'+
    '<button class="level-line" data-econ="level" title="경험치와 코스트별 등장 확률"><strong>Lv. '+p.level+'</strong><small>'+ (max?'MAX':p.xp+' / '+p.xpNext+' XP')+'</small></button>'+
    '<div class="xp-track"><i style="width:'+(max?100:100*p.xp/p.xpNext)+'%"></i></div>'+
    '<button class="deck-action" data-act="xp" '+(!can||max||p.gold<e.xpFee?'disabled':'')+'><kbd>F</kbd> 경험치 <b>'+e.xpFee+'G</b></button>'+
    '<button class="deck-action" data-act="reroll" '+(!can||p.gold<e.rerollFee?'disabled':'')+'><kbd>D</kbd> 새로고침 <b>'+e.rerollFee+'G</b></button></div>'+
    '<div class="shop-stock"><div class="stock-head"><h2>상점</h2><div class="odds-row" title="현재 레벨의 코스트별 등장 확률">'+(p.poolOdds||p.shopOdds||[]).map((v,i)=>'<span style="--tier:'+rarity[i+1]+'" class="'+(v?'':'zero')+'"><i></i>'+(i+1)+'코 '+fnum(v)+'%</span>').join('')+'</div>'+pending+treasury(p,e)+
    '<button class="odds-toggle" data-econ="level">등장 확률</button><button class="lock '+(p.locked?'locked':'')+'" data-act="lock" '+(!can?'disabled':'')+' aria-pressed="'+!!p.locked+'">'+(p.locked?'잠금 해제':'상점 잠금')+'</button></div>'+
    '<div class="stock-grid">'+p.shop.map((id,i)=>shopCard(id,i,p,can)).join('')+'</div></div></section>';
}
function saleOverlay(){
  return '<div id="sale-tray" data-sell-drop hidden><div class="sale-symbol" aria-hidden="true">⇣</div><div class="sale-message"><strong>놓아서 판매</strong><span data-sale-name></span><small data-sale-return></small></div><b data-sale-price></b></div>';
}
function bench(display){
  const u=selection&&display.seat===state.me?display[selection.from]?.[selection.slot]:null;
  const self=display.seat===state.me&&canSell(selection?.from||'bench');
  const pending=state.phase==='combat'&&display.pendingStars?.length?'<span class="merge-queue">전투 후 승급 · '+display.pendingStars.map(u=>esc(monName(u))+' '+u.star+'★').join(' / ')+'</span>':'';
  return '<div class="reserve-rail"><div class="bench-caption">' + pending + '<strong>대기석</strong><span>'+display.bench.filter(Boolean).length+'/'+display.bench.length+'</span>'+
    (self&&u?'<div class="bench-selection"><button data-inspect-full>'+esc(monName(u))+' 정보</button><button class="tap-sell" data-act="sell">판매　'+salePrice(u)+'G <kbd>E</kbd></button></div>':
    self?'<small>상점으로 끌어 판매</small>':'')+'</div><div class="reserve-slots">'+display.bench.map((piece,i)=>pieceCell('bench',i,piece,display)).join('')+'</div></div>';
}
const stageModes={opening:'첫 회전초밥',wild:'야생전',pvp:'트레이너 대전',supply:'회전초밥'};
const stageIcons={opening:'◎',wild:'◆',pvp:'⚔',supply:'◎'};
function resultCaption(r){
  if(!r)return '';
  const outcome=r.kind==='wild'?(r.outcome==='clear'?'야생 무리 격파':'야생 '+(r.defeated??0)+'/'+(r.total??0)+' 처치'):({win:'승리',loss:'패배',draw:'무승부'}[r.outcome]||'종료');
  const detail=[r.opponent,outcome,r.damage?'받은 피해 '+r.damage:r.dealt?'가한 피해 '+r.dealt:''].filter(Boolean);
  return detail.join(' · ');
}
function gameBar(p,prep){
  const stage=state.stage||{},label=stage.label||String(state.round);
  const road=Array.from({length:stage.stage===1?4:7},(_,i)=>{
    const step=i+1,kind=stage.stage===1?(step===1?'opening':'wild'):step===4?'supply':step===7?'wild':'pvp';
    return '<span class="road-node '+(step===stage.step?'current':step<stage.step?'past':'future')+' '+kind+'" title="'+stage.stage+'-'+step+' '+stageModes[kind]+'" aria-label="'+stage.stage+'-'+step+' '+stageModes[kind]+'" '+(step===stage.step?'aria-current="step"':'')+'><i aria-hidden="true">'+stageIcons[kind]+'</i><small>'+step+'</small></span>';
  }).join('');
  return '<div class="matchbar"><div class="stage-chip"><strong>'+esc(label)+'</strong><span>'+esc(stageModes[stage.kind]||'대전')+'</span></div>'+
    '<button class="stage-road" data-rounds aria-label="라운드 일정과 전투 결과 보기">'+road+'</button>'+
    '<div class="phase-label"><b>'+(prep?'준비':'전투')+'</b></div><div class="round-clock"><i class="clock-bar"></i><b class="clock">'+timeLeft()+'초</b></div>'+
    '<button class="ready-button" data-act="ready" '+(!prep||p.hp<=0?'disabled':'')+'>'+(p.ready?'준비 취소':'준비 완료')+'</button></div>';
}
function compactControls(display,p){
  // Phones: active synergies and the item bag stay visible above the board (tap a synergy for details,
  // tap an item then a Pokémon to equip). Everything else stays behind buttons.
  const rows=traitCount(display).filter(t=>t.count>0).sort((a,b)=>b.level-a.level||b.count-a.count);
  const chips=rows.map(t=>'<button class="m-syn tier-'+traitTier(t)+(t.level?'':' idle')+'" data-trait="'+esc(t.name)+'"><span class="syn-badge">'+traitIcon(t.name)+'</span><b>'+t.count+'</b><small>'+esc(t.name)+'</small></button>').join('');
  const own=ownArena(), sel=itemSel!==null&&p.items[itemSel];
  const bag=bagEntries(p.items).map(({n,i,count})=>'<button class="bag-slot m-bag '+(itemSel===i?'selected':'')+'" data-item="'+i+'" aria-label="'+esc(materials[n]?.[1]||n)+(count>1?' '+count+'개':'')+'">'+itemIcon(n)+bagCount({count})+'</button>').join('');
  return '<div class="compact-controls"><div class="m-syn-strip" aria-label="활성 시너지">'+(chips||'<span class="m-empty">시너지 없음</span>')+'<button class="m-all" data-hud="synergy">전체</button></div>'+
    (own?'<div class="m-bag-strip" aria-label="소지품">'+(bag||'<span class="m-empty">아이템 없음</span>')+'</div>':'')+
    '<div class="m-btns"><button data-meter-open>그래프</button><button data-hud="scout">정찰</button>'+(p.augmentChoices?.length||p.augmentTraitChoices?.length||p.anvilChoices?.length?'<button data-hud="train">증강·모루</button>':'')+'</div>'+
    (sel?'<div class="m-equip-hint">'+itemIcon(p.items[itemSel])+'<span><b>'+esc(materials[p.items[itemSel]]?.[1]||p.items[itemSel])+'</b> — 장착할 포켓몬이나 조합할 재료를 누르세요</span><button class="plain-link" data-item-info="'+esc(p.items[itemSel])+'">효과</button><button class="plain-link" data-item="'+itemSel+'">취소</button></div>':'')+'</div>';
}
function lootPane(p){if(!p.lootChoices?.length||state.phase!=='prep'||state.stage?.kind==='supply')return '';return '<div class="loot-tray"><b>보급품</b><small>재료 1개 선택</small>'+p.lootChoices.map(n=>'<button data-loot="'+esc(n)+'">'+itemIcon(n)+' '+esc(materials[n]?.[1]||n)+'</button>').join('')+'</div>'}
function trainingPane(p){if(!p.trainingChoices?.length||state.phase!=='prep')return '';return '<div class="loot-tray training-tray"><b>트레이너 훈련</b><small>출전 중인 시너지에 가상 기물 +1</small>'+p.trainingChoices.map(t=>'<button data-train="'+esc(t)+'">'+traitIcon(t)+' '+esc(t)+'</button>').join('')+'</div>'}
function economyPanel(type){const p=myPlayer(),e=state.economy;if(type==='level'){
  modal('레벨과 상점 확률','<div class="number-banner"><b>Lv. '+p.level+'</b><span>'+ (p.level>=e.maxLevel?'최고 레벨':p.xp+' / '+p.xpNext+' XP · 다음 레벨까지 구매 비용 '+(Math.ceil((p.xpNext-p.xp)/e.xpBuy)*e.xpFee)+'G')+'</span></div><p class="muted">라운드 자동 경험치 +'+(e.passiveXp??0)+' XP · 레벨에 따라 등장 확률과 최대 출전 수가 달라집니다.</p><table class="odds-table"><thead><tr><th>레벨</th>'+rarity.slice(1).map((c,i)=>'<th style="color:'+c+'">'+(i+1)+'코</th>').join('')+'</tr></thead><tbody>'+e.odds.map((row,i)=>'<tr class="'+(p.level===i+1?'current':'')+'"><th>'+ (i+1)+'</th>'+row.map(n=>'<td>'+n+'%</td>').join('')+'</tr>').join('')+'</tbody><tfoot><tr><th>종별 총량</th>'+e.poolCopies.slice(1).map(n=>'<td>'+n+'장</td>').join('')+'</tr></tfoot></table><p class="muted">현재 공유 풀 잔량을 반영한 확률　'+(p.poolOdds||p.shopOdds).map(n=>fnum(n)+'%').join(' / ')+'</p>');return}
  const inc=p.income||{};modal('골드와 연승·연패','<div class="number-banner"><b>'+p.gold+'G</b><span>예상 이자 +'+p.interest+'G · '+(p.streak>0?p.streak+'연승':p.streak<0?(-p.streak)+'연패':'연속 기록 없음')+'</span></div><p class="effect-desc">'+e.interestStep+'G마다 이자 1G를 받습니다. 최대 '+(myPlayer()?.interestCap??e.interestCap)+'G입니다. 연승 또는 연패가 '+e.streakThresholds.join(' / ')+'회에 도달할 때 추가 수입이 증가합니다.</p><h3 class="mini-title">직전 라운드 수입</h3><dl class="stat-grid">'+[['기본',inc.base],['승리',inc.win],['이자',inc.interest],['연속 기록',inc.streak],['총수입',inc.total]].map(([l,n])=>'<div><dt>'+l+'</dt><dd>'+fnum(n??0)+'G</dd></div>').join('')+'</dl>');
}
function game(){readyIds=mergeReadyIds(myPlayer());const p=myPlayer(),display=viewed(),prep=state.phase==='prep',mine=ownArena(),b=state.battle,showFight=!prep&&b&&(state.watchSeat??state.me)===display.seat;
 const enemy=b?.npcName||b?.seats?.filter(s=>s!==display.seat).map(s=>state.players.find(q=>q.seat===s)?.name).filter(Boolean).join(' / ');
 return '<div class="arena-ui">'+gameBar(p,prep)+compactControls(display,p)+'<div class="arena-layout"><aside class="left-rail">'+synergyPane(display)+bagPane(p)+damagePane()+'</aside><section class="center-arena">'+arenaShell(display,showFight,enemy)+bench(display)+'</section><aside class="right-rail">'+ranksPane()+'<section id="inspect-panel" class="hud-panel inspect-pane">'+inspection()+'</section></aside></div>'+shopDeck(p)+saleOverlay()+'</div>';
}

function result(){
  // TFT-style final standings: place, trainer, level, the final board (stars + items) and its active synergies.
  const myPlace=state.rank.indexOf(state.me)+1;
  const rows=state.rank.map((seat,i)=>{const p=state.players.find(q=>q.seat===seat);if(!p)return '';
    const f=p.final||{board:p.board.filter(Boolean),level:p.level};
    const board=f.board.slice().sort((a,b)=>(byId.get(unitId(b))?.cost||0)-(byId.get(unitId(a))?.cost||0)||b.star-a.star);
    const units=board.map(u=>{const d=byId.get(unitId(u));return '<button class="final-unit" data-unit="'+esc(unitId(u))+'" data-star="'+u.star+'" style="--tier:'+rarity[d?.cost||1]+'" title="'+esc(monName(u))+'"><span class="final-stars">'+'★'.repeat(u.star)+'</span>'+picture(unitId(u),'final-art',u.star)+'<span class="final-items">'+(u.items||[]).map(n=>itemIcon(n)).join('')+'</span></button>'}).join('')||'<span class="muted">기물 없음</span>';
    const traits=traitCount({board,training:p.training||{}}).filter(t=>t.level>0).sort((a,b)=>b.level-a.level||b.count-a.count).map(t=>'<span class="final-trait tier-'+traitTier(t)+'" title="'+esc(t.name)+' '+t.count+'"><span class="syn-badge">'+traitIcon(t.name)+'</span><b>'+t.count+'</b><small>'+esc(t.name)+'</small></span>').join('')||'<span class="muted">활성 시너지 없음</span>';
    return '<div class="final-row'+(seat===state.me?' me':'')+' place-'+(i+1)+'"><div class="final-place">'+(i+1)+'<small>위</small></div><div class="final-who"><strong>'+esc(p.name)+'</strong><small>'+(seat===state.me?'나 · ':p.ai?'AI · ':'')+'Lv.'+(f.level||p.level)+'</small></div><div class="final-body"><div class="final-traits">'+traits+'</div><div class="final-board">'+units+'</div></div></div>'}).join('');
  return top('MATCH RESULT','최종 순위')+'<section class="panel final-standings"><div class="final-head"><h2>내 순위 · '+myPlace+'위</h2><button id="reset" class="primary">대전 로비로</button></div>'+rows+'</section>';
}
function tick(){
  now=Date.now()+clockOffset;
  if(!state)return;
  for(const orb of document.querySelectorAll('#loot-orbs [data-orb]'))orb.hidden=Number(orb.dataset.at)>now||pendingOrbs.has(orb.dataset.orb);
  const time=timeLeft();const c=$('.clock');
  if(c)c.textContent=time+'초';
  const bar=$('.clock-bar');
  if(bar){const duration=state.phase==='combat'?(state.deadline-(state.battle?.started||now)):(state.stage?.prepMs||state.economy.prepMs);bar.style.width=Math.max(0,Math.min(100,100*time*1000/duration))+'%'}
  paintMeter();paintCarouselTurn();
  if(state.phase!=='combat'||!$('#fight')||$('#fight').hidden||!state.battle?.frames?.length)return;
  const b=state.battle,key=(state.battleKey||state.code+':'+state.round+':'+b.started)+':'+viewed().seat;
  if(replayKey!==key||replayNode!==$('#fight')){
    replay?.destroy();replayNode=$('#fight');replayKey=key;
    const equipment=Object.fromEntries(state.players.flatMap(q=>q.board.filter(Boolean).map(v=>[v.uid,v.items])));
    replay=mountReplay(replayNode,b,{equipment,inspect:piece=>itemSel!==null&&ownArena()?equipLive(itemSel,piece.uid):selectInspect(piece),logHost:$('#arena-feed'),elapsedMs:Math.max(0,now-b.started),durationMs:Math.max(1,state.deadline-b.started),perspective:b.seats[1]===viewed().seat?1:0});
  }
}
function refreshLiveInspector(){
  if(state?.phase!=='combat'||!inspected||!replay?.piece?.(inspected.uid))return;
  const panel=$('#inspect-panel'),current=panel?.querySelector('.stat-grid');
  if(!current)return;
  const live=replay.piece(inspected.uid),temp=document.createElement('template');
  temp.innerHTML=statGrid({...live,live});const next=temp.content.firstElementChild;
  if(current.innerHTML!==next.innerHTML)current.replaceChildren(...next.childNodes);
}
const shopInput=trackShopInput(document,button=>{
  const slot=button.dataset.buy??button.dataset.shopDetail;const offer=slot===undefined?'':myPlayer()?.shop[Number(slot)];
  return [state?.code,state?.round,state?.phase,offer].join('/');
},()=>{if(state&&['prep','combat'].includes(state.phase))render()});
function patchGame(markup) {
  if(!$('#arena-shell')){app.innerHTML=markup;bindOrbInput($('#loot-orbs'),collectFieldOrb);return}
  const template=document.createElement('template');
  template.innerHTML=markup;
  const next=template.content;
  const shell=$('#arena-shell'),nextShell=next.querySelector('#arena-shell');
  if(shell&&nextShell)for(const c of ['grass-home','grass-away'])shell.classList.toggle(c,nextShell.classList.contains(c));
  for(const selector of ['#grass-marks','.matchbar','.compact-controls','.left-rail','.field-banner','.deployment-zones','#prep-actors','#loot-orbs','#arena-identity','#round-result','.reserve-rail','.right-rail','.shop-deck']){
    const current=app.querySelector(selector),replacement=next.querySelector(selector);
    if(selector==='.shop-deck'&&shopInput.defer())continue;
    current.hidden=replacement.hidden;
    if(current.innerHTML!==replacement.innerHTML)current.replaceChildren(...replacement.childNodes);
  }
  $('#fight').hidden=next.querySelector('#fight').hidden;
}
let readyIds=new Set();
function mergeReadyIds(pl){
  const out=new Set();if(!pl)return out;
  for(const id of pl.shop||[]){if(!id)continue;const ones=[...pl.board,...pl.bench,...(pl.pendingCopies||[])].filter(u=>u?.id===id&&u.star===1).length;if(ones%3===2)out.add(id);}
  return out;
}
// ---- damage meter: totals each piece dealt so far, split by damage type
const METER_TABS={deal:'가한 피해',taken:'받은 피해',support:'회복·보호막'};
const METER_KEYS={deal:[['phys','물리'],['magic','특수'],['true','고정']],taken:[['phys','물리'],['magic','특수'],['true','고정']],support:[['heal','회복'],['shield','보호막']]};
let meterTab='deal';
function meterBody(){return '<div class="dmg-tabs" role="tablist">'+Object.entries(METER_TABS).map(([k,v])=>'<button role="tab" data-meter-tab="'+k+'" class="'+(k===meterTab?'on':'')+'">'+v+'</button>').join('')+'</div><div class="dmg-meter"><p class="hud-empty">전투가 시작되면 표시됩니다.</p></div>'}
function damagePane(){return '<section class="hud-panel damage-pane"><h2>전투 그래프 <small class="dmg-caption"></small></h2>'+meterBody()+'</section>'}
function meterSheet(){modal('전투 그래프','<div class="damage-pane meter-sheet">'+meterBody()+'</div>','hud');meterHtml='';paintMeter()}
let meterCache={key:'',events:[],units:new Map()},lastMeter=null,meterHtml='';
function meterAdd(tot,uid,k,v,units){if(!(v>0))return;const u=units.get(uid);if(!u)return;const r=tot.get(uid)||{u};r[k]=(r[k]||0)+v;tot.set(uid,r)}
function paintMeter(){
  const els=[...document.querySelectorAll('.dmg-meter')];if(!els.length||!state)return;
  document.querySelectorAll('[data-meter-tab]').forEach(b=>b.classList.toggle('on',b.dataset.meterTab===meterTab));
  const seat=viewed().seat;let b=null,t=Infinity,live=false;
  if(state.phase==='combat'&&state.battle?.frames?.length&&(state.watchSeat??state.me)===seat){b=state.battle;t=simTimeAt(b.clock,now-b.started);live=true;lastMeter={b,seat};}
  else if(lastMeter&&lastMeter.seat===seat)b=lastMeter.b;
  const put=html=>{if(html!==meterHtml){els.forEach(el=>el.innerHTML=html);meterHtml=html}else els.forEach(el=>{if(el.innerHTML!==html)el.innerHTML=html})};
  if(!b){put('<p class="hud-empty">전투가 시작되면 표시됩니다.</p>');return;}
  const key=b.started+':'+seat;
  if(meterCache.key!==key){meterCache={key,units:new Map(b.frames[0].units.filter(u=>!u.obj).map(u=>[u.uid,u])),events:b.frames.flatMap(f=>f.events).filter(e=>(e.type==='damage'&&(e.amount>0||e.absorbed>0))||(e.type==='heal'&&e.amount>0)||(e.status==='shield'&&e.gain>0)).sort((x,y)=>x.time-y.time)};}
  const mine=b.seats[1]===seat?1:0,tot=new Map(),units=meterCache.units,keys=METER_KEYS[meterTab];
  for(const e of meterCache.events){
    if(e.time>t)break;
    if(e.type==='damage'){
      if(meterTab==='support')continue;
      const k=e.kind==='physical'?'phys':e.kind==='true'?'true':'magic';
      meterAdd(tot,meterTab==='deal'?e.source:e.target,k,(e.amount||0)+(e.absorbed||0),units);
    }else if(meterTab==='support')meterAdd(tot,e.source,e.type==='heal'?'heal':'shield',e.type==='heal'?e.amount:e.gain,units);
  }
  const rows=[...units.values()].map(u=>{const r=tot.get(u.uid)||{u};return {...r,sum:keys.reduce((n,[k])=>n+(r[k]||0),0)}});
  const max=Math.max(1,...rows.map(r=>r.sum));
  const side=s=>rows.filter(r=>r.u.side===s).sort((a,b)=>b.sum-a.sum).map(r=>'<div class="dmg-row"><span class="dmg-name">'+esc(monName(r.u))+'<small>'+'★'.repeat(r.u.star)+'</small></span><span class="dmg-bar">'+keys.map(([k,label])=>r[k]?'<i class="'+k+'" style="width:'+(100*r[k]/max).toFixed(1)+'%" title="'+label+' '+Math.round(r[k])+'"></i>':'').join('')+'</span><b>'+Math.round(r.sum).toLocaleString('ko-KR')+'</b></div>').join('');
  const enemy=b.npcName||state.players.find(q=>q.seat===b.seats[1-mine])?.name||'상대';
  const legend='<div class="dmg-legend">'+keys.map(([k,label])=>'<i class="'+k+'"></i>'+label).join('')+'</div>';
  document.querySelectorAll('.dmg-caption').forEach(c=>c.textContent=live?'실시간':'직전 전투');
  put('<div class="meter-'+meterTab+'">'+legend+'<h3 class="dmg-side">아군</h3>'+side(mine)+'<h3 class="dmg-side foe">'+esc(enemy)+'</h3>'+side(1-mine)+'</div>');
}
// ---- hover tips: traits highlight their pieces, components list what they build
const hudTip=document.createElement('div');hudTip.id='hud-tip';hudTip.hidden=true;document.body.append(hudTip);
let tipPinned=null;
function placeTip(anchor){
  const r=anchor.getBoundingClientRect(),w=hudTip.offsetWidth,h=hudTip.offsetHeight;
  let x=r.right+10;if(x+w>innerWidth-8)x=Math.max(8,r.left-w-10);
  const y=Math.min(Math.max(8,r.top),innerHeight-h-8);
  hudTip.style.left=x+'px';hudTip.style.top=y+'px';
}
function clearHighlights(){document.querySelectorAll('.trait-hl,.same-hl').forEach(n=>n.classList.remove('trait-hl','same-hl'));$('#arena-shell')?.classList.remove('trait-focus');$('.shop-deck')?.classList.remove('trait-focus')}
function hideTip(){hudTip.hidden=true;tipPinned=null;clearHighlights()}
function traitTip(anchor,pin=false){
  const name=anchor.dataset.trait,t=traitMap.get(name);if(!t)return;
  if(pin&&tipPinned===anchor){hideTip();return}
  const row=traitCount(viewed()).find(x=>x.name===name);
  hudTip.innerHTML='<div class="trait-sheet compact">'+traitHead(name,row)+traitBody(name,row,true)+'</div>';
  hudTip.hidden=false;placeTip(anchor);tipPinned=pin?anchor:null;
  clearHighlights();
  const has=id=>traitHas(name,id);
  for(const tile of document.querySelectorAll('.tile[data-zone][data-seat="'+viewed().seat+'"]')){const u=viewed()[tile.dataset.zone]?.[Number(tile.dataset.slot)];if(u&&has(unitId(u)))tile.classList.add('trait-hl')}
  for(const card of document.querySelectorAll('.shop-unit')){const id=card.querySelector('[data-offer-id]')?.dataset.offerId;if(id&&has(id))card.classList.add('trait-hl')}
  $('#arena-shell')?.classList.add('trait-focus');$('.shop-deck')?.classList.add('trait-focus');
}
function itemTip(anchor,name,index=null){
  const p=myPlayer(),label=n=>materials[n]?.[1]||n;
  let body;
  if(components.includes(name)){
    const others=p.items.filter((n,i)=>i!==index);
    body='<p class="tip-sub">조합 가능한 아이템 · 밝은 줄은 지금 바로 조합 가능</p><div class="tip-recipes">'+recipes.filter(r=>r.a===name||r.b===name).map(r=>{const other=r.a===name?r.b:r.a,can=others.includes(other);return '<div class="'+(can?'can':'')+'">'+itemIcon(r.name)+'<b>'+esc(r.name)+'</b><small>+ '+esc(label(other))+'</small></div>'}).join('')+'</div>';
  }else{
    const r=recipeMap.get(name);
    body=(r?'<p class="tip-sub">'+itemIcon(r.a)+esc(label(r.a))+' + '+itemIcon(r.b)+esc(label(r.b))+'</p>':'')+'<p>'+esc(noteText(itemNotes[name])||r?.description||'')+'</p>';
  }
  hudTip.innerHTML='<div class="tip-head">'+itemIcon(name)+'<b>'+esc(label(name))+'</b></div>'+body;
  hudTip.hidden=false;placeTip(anchor);
}
document.addEventListener('pointerover',e=>{
  // Touch has no hover: a tap would open a tooltip that never closes and blocks the board.
  if(e.pointerType==='touch'||e.pointerType==='pen')return;
  if(!state||!['prep','combat'].includes(state.phase)||drag)return;
  const syn=e.target.closest('.syn-list [data-trait]');
  if(syn){if(!tipPinned)traitTip(syn);return}
  const bag=e.target.closest('.bag-slot[data-item]');
  if(bag){const i=Number(bag.dataset.item);const n=myPlayer().items[i];if(n)itemTip(bag,n,i);return}
  const it=e.target.closest('[data-tip-item]');
  if(it){itemTip(it,it.dataset.tipItem);return}
  const shop=e.target.closest('.shop-unit');
  if(shop){const id=shop.querySelector('[data-offer-id]')?.dataset.offerId;clearHighlights();if(id)for(const tile of document.querySelectorAll('.tile[data-zone][data-seat="'+state.me+'"]')){const u=myPlayer()[tile.dataset.zone]?.[Number(tile.dataset.slot)];if(u?.id===id)tile.classList.add('same-hl')}return}
});
document.addEventListener('pointerout',e=>{
  const from=e.target.closest('.syn-list [data-trait],.bag-slot[data-item],[data-tip-item],.shop-unit');
  if(!from||(e.relatedTarget&&from.contains(e.relatedTarget)))return;
  if(tipPinned)return;
  hideTip();
});
document.addEventListener('pointerdown',e=>{if((tipPinned||e.pointerType==='touch')&&!hudTip.hidden&&!e.target.closest('#hud-tip,.syn-list'))hideTip()},true);
function paintCarouselTurn(){
  const c=$('#choice-sheet .carousel')||$('.carousel');if(!c)return;
  const el=$('#choice-sheet #carousel-turn')||$('#carousel-turn'),at=Number(c.dataset.unlock),picked=c.dataset.picked==='true';
  const wait=Math.ceil((at-now)/1000);
  if(el)el.textContent=picked?'선택 완료':wait>0?wait+'초 후 내 차례':'지금 고르세요!';
  c.classList.toggle('my-turn',!picked&&wait<=0);
  for(const b of c.querySelectorAll('.carousel-card:not(.taken)'))b.disabled=picked||wait>0;
}
function render(){
  const arena=!!state&&['prep','combat'].includes(state.phase);
  document.body.classList.toggle('playing',arena);
  $('nav [data-nav="lobby"]').textContent=arena?'경기 나가기':state?.phase==='lobby'?'대기실 나가기':'대전 로비';
  const key=state?.phase==='combat'&&(state.watchSeat??state.me)===viewed().seat&&state.battle?
    (state.battleKey||state.code+':'+state.round+':'+state.battle.started)+':'+viewed().seat:'';
  if(replay&&key!==replayKey){replay.destroy();replay=null;replayNode=null;replayKey=''}
  if(!state){renderHome();return}
  const previousScroll=$('.syn-list')?.scrollTop||0;
  if(arena)patchGame(game());else app.innerHTML=state.phase==='lobby'?waitRoom():result();
  if(previousScroll&&$('.syn-list'))$('.syn-list').scrollTop=previousScroll;
  syncChoiceSheet();
  placeInspect();
  if(flash&&flash.until>Date.now()){
    const el=$(flash.selector);if(el)el.classList.add('success-flash');
  }
  tick();
}
function afterAction(action,parameters,next,previous=state){
  const p=previous.players[previous.me],nextP=next?.players?.find(q=>q.seat===state.me);
  const byUid=u=>[...(nextP?.board||[]),...(nextP?.bench||[])].find(q=>q?.uid===u);
  const cells=nextP?[...nextP.board,...nextP.bench].filter(Boolean):[];
  const old=new Map([...p.board,...p.bench].filter(Boolean).map(q=>[q.uid,q.star]));
  const upgraded=cells.find(q=>q.star>(old.get(q.uid)||1));
  const id=action==='buy'?p.shop[parameters.slot]:null;
  const feedback={buy:(id?speciesAt(id,1).name:'')+' 영입',reroll:'상점을 새로고쳤습니다.',xp:nextP?.level>p.level?'레벨 '+nextP.level+' 달성':'경험치 +'+(state.economy?.xpBuy||0),lock:nextP?.locked?'상점 잠금':'상점 잠금 해제',sell:'판매 +'+((nextP?.gold||0)-p.gold)+'G',equip:'아이템 장착',combine:'아이템 조합 완료',loot:'보급 재료 획득',augment:'증강 선택 완료',augmentTrait:'시너지 강화 +1',anvil:'모루에서 재료 획득',pickup:nextP?.lastPickup?.kind==='gold'?'구슬에서 '+nextP.lastPickup.amount+'골드 획득':'구슬에서 '+(materials[nextP?.lastPickup?.item]?.[1]||'재료')+' 획득',train:'시너지 훈련 완료',ready:nextP?.ready?'준비 완료':'준비 취소'};
  const prevName=upgraded?speciesAt(upgraded.id,old.get(upgraded.uid)||upgraded.star-1).name:'';
  const message=upgraded?(prevName!==monName(upgraded)?prevName+' → '+monName(upgraded)+' 진화!':monName(upgraded)+' 승급!')+'　'+'★'.repeat(upgraded.star):feedback[action];
  if(message)toast(message);
  if(upgraded&&(!inspected||inspected.uid===upgraded.uid))selectInspect(upgraded,false);
  else if(id&&!inspected)selectInspect(cells.find(q=>q.id===id)||{id},false);
  else if(action==='equip'){const u=byUid(p[parameters.from]?.[parameters.slot]?.uid);if(u)selectInspect(u,false)}
  const selector={buy:'.reserve-rail',reroll:'.stock-grid',xp:'.wallet',equip:'.arena-shell',combine:'.bag-pane',loot:'.bag-pane',move:'.reserve-rail'}[action];
  if(selector)flash={selector,until:Date.now()+450};
}

let loadedBalance=-1,pendingBalance=null;
async function syncBalance(revision){
  if(Number.isInteger(revision)&&loadedBalance>=revision)return;
  if(!pendingBalance)pendingBalance=(async()=>{
    const response=await fetch('./api/balance?since='+loadedBalance,{cache:'no-store'});
    if(!response.ok)throw Error('밸런스 문서를 불러오지 못했습니다.');
    const book=await response.json();
    if(book.unchanged||book.revision<=loadedBalance)return;
    const {applyBalance}=await import('./balance-config.mjs');
    applyBalance(book.units);loadedBalance=book.revision;render();
  })().finally(()=>{pendingBalance=null;});
  await pendingBalance;
  if(revision>loadedBalance)await syncBalance(revision);
}
const checkBook=()=>{syncBalance().catch(()=>{});};
window.addEventListener('focus',checkBook);
setInterval(()=>{if(!session&&!document.hidden)checkBook();},4000);
checkBook();
async function req(path,payload,signal){const res=await fetch('./api/'+path,{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});let d;try{d=await res.json()}catch{throw Error('서버에 연결할 수 없습니다. 잠시 후 다시 시도하세요.')}if(!res.ok||d.error){const e=Error(d.error||'요청을 처리할 수 없습니다.');e.status=res.status;e.retryAt=d.retryAt;throw e}if(Number.isInteger(d.balanceRevision)&&d.balanceRevision>loadedBalance)syncBalance(d.balanceRevision).catch(()=>{});if(d.now)clockOffset=d.now-Date.now();return d}
let repaintDeferred=false, pollSequence=0, pollController=null;
function apply(s,force=false){
  if(!s)return;
  if(s.sameBattle&&s.battleKey===confirmed?.battleKey)s={...s,battle:confirmed.battle};
  const sameRoom=state?.code===s.code;
  if(sameRoom&&Number.isInteger(s.revision)&&s.revision<state.revision)return;
  const transition=!sameRoom||state.phase!==s.phase||state.round!==s.round;
  if(s.serverTime)clockOffset=s.serverTime-Date.now();
  if(transition){
    arenaDrag.cancel();selection=null;itemSel=null;fusion=null;
    if(dialog.open&&dialog.dataset.kind==='fusion')dialog.close();
  }
  if(!sameRoom||!s.players.some(p=>p.seat===scoutSeat))scoutSeat=null;
  const priorVersion=state?.players[state.me]?.actionVersion;
  const previousAuthority=confirmed;
  if(previousAuthority?.code===s.code&&previousAuthority.phase!=='lobby'){
    const delta=s.players[s.me].gold-previousAuthority.players[s.me].gold;
    if(delta)goldChange={code:s.code,value:delta,until:Date.now()+1200};
  }
  confirmed=s;
  state=visibleState(s,pendingActions);
  if(!transition&&arenaDrag.pending()&&priorVersion!==state.players[state.me]?.actionVersion)arenaDrag.cancel();
  if(previousAuthority!==s)requestAnimationFrame(()=>{if(state?.code===s.code)presentMergeReceipts(previousAuthority,s)});
  if(session)rememberRoom(session,s.phase);
  const key=[s.code,s.revision,s.watchSeat,s.round,s.phase].join(':');
  if(key===lastRendered&&!force)return;
  lastRendered=key;
  if(arenaDrag.pending())repaintDeferred=true;
  else{repaintDeferred=false;render();}
}

function reset(){closeNet();rejectPending();confirmed=null;document.body.classList.remove('awaiting-action');pollController?.abort();pollSequence++;polling=false;arenaDrag.cancel();repaintDeferred=false;scoutSeat=null;inspected=null;session=null;state=null;selection=null;itemSel=null;lastRendered='';forgetRoom();if(dialog.open)dialog.close();render()}
const pendingActions=[];
let sendingActions=false,confirmed=null;
function rejectPending(){
  for(const cmd of pendingActions.splice(0))cmd.finish(false);
}
function paintPending(){
  state=visibleState(confirmed,pendingActions);
  document.body.classList.toggle('awaiting-action',pendingActions.length>0);
  if(arenaDrag.pending())repaintDeferred=true;
  else render();
}
async function sendActions(){
  if(sendingActions)return;
  sendingActions=true;
  try{
    while(pendingActions.length&&session){
      const cmd=pendingActions[0],base=confirmed,room=session;
      const p=base.players[base.me];
      if(!canReplayCommand(base,cmd)){
        pendingActions.shift();cmd.finish(false);paintPending();toast('상태가 변경된 입력을 취소했습니다.');continue;
      }
      const payload={...room,action:cmd.action,...cmd.params,watchSeat:scoutSeat??base.me,
        round:cmd.round,phase:cmd.phase,knownBattleKey:base.battleKey,actionVersion:p.actionVersion,requestId:cmd.requestId};
      try{
        let response;
        try{response=await req('action',payload,AbortSignal.timeout(10000));}
        catch(error){
          if(cmd.action==='pickup'&&Number.isFinite(error.retryAt)){
            const wait=Math.max(30,error.retryAt-(Date.now()+clockOffset)+50);
            if(wait>1800)throw error;
            await new Promise(resolve=>setTimeout(resolve,wait));
          }else if(error.status&&error.status<500)throw error;
          response=await req('action',payload,AbortSignal.timeout(10000)); // The server deduplicates this exact request ID.
        }
        if(room!==session||pendingActions[0]!==cmd)break;
        pendingActions.shift();
        cmd.finish(true);
        apply(response.state,true);
        afterAction(cmd.action,cmd.params,response.state,base);
      }catch(error){
        if(room!==session)break;
        if(pendingActions[0]===cmd){pendingActions.shift();cmd.finish(false);}
        try{
          const fresh=await req('state',{...room,watchSeat:scoutSeat??base.me});
          if(room===session)apply(fresh.state,true);
        }catch{rejectPending();paintPending();}
        toast(error.message);
      }
    }
  }finally{
    sendingActions=false;
    document.body.classList.toggle('awaiting-action',pendingActions.length>0);
    if(pendingActions.length)sendActions();
    else if(session&&state&&(scoutSeat??state.me)!==state.watchSeat)poll(true);
  }
}
function act(action,params={}){
  if(!session||!confirmed||busy)return Promise.resolve(false);
  const p=myPlayer(),cmd={...params,action,params,round:state.round,phase:state.phase,
    requestId:globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random()};
  const trading=['buy','xp','lock','reroll'].includes(action);
  if(!p||(trading&&!commerceOpen())||(action==='sell'&&!canSell(params.from))||
      (action==='move'&&!editable())||(['equip','combine'].includes(action)&&!commerceOpen())){
    toast(state.phase==='combat'?'전투 중에는 배치를 변경할 수 없습니다.':'준비 상태를 확인하세요.');return Promise.resolve(false);
  }
  cmd.target=targetKey(p,cmd);
  try{
    const reserved=projectState(confirmed,pendingActions).players[confirmed.me];
    if(targetKey(reserved,cmd)!==cmd.target)throw Error('앞선 입력을 처리하고 있습니다.');
    if(action==='buy'&&(!cmd.expectedId||cmd.expectedId!==p.shop[cmd.slot]))throw Error('상점이 갱신되었습니다. 다시 선택하세요.');
    projectCommand(structuredClone(reserved),cmd);
  }catch(error){toast(error.message);return Promise.resolve(false)}
  const done=new Promise(resolve=>{cmd.finish=resolve});
  pendingActions.push(cmd);selection=null;itemSel=null;
  if(!sendingActions){pollController?.abort();pollSequence++;polling=false;}
  paintPending();sendActions();
  return done;
}
async function join(){if(busy)return;nickname=$('#nick').value.trim();if(mode==='code'){roomCode=$('#code').value.trim().toUpperCase();if(!roomCode){$('#code').focus();return}}
  const online=netAvailable()&&mode!=='quick', password=($('#roompw')?.value||'').trim();
  busy=true;$('#join').disabled=true;
  try{
    if(online&&mode==='code'){toast('방장에게 연결하는 중…');await joinRoom(roomCode)}else closeNet();
    const d=await req('join',{name:nickname||'트레이너',season:seasonId,...(mode==='create'?{private:true}:{}),...(mode==='code'?{code:roomCode,password}:{})});
    if(online&&mode==='create'){toast('온라인 방을 여는 중…');await hostRoom(d.code,password);roomPassword=password}
    localStorage.setItem('poke-name',nickname);session={code:d.code,token:d.token};rememberRoom(session,d.state.phase);apply(d.state,true)
  }catch(e){if(net.role==='guest')closeNet();toast(e.message)}finally{busy=false;if($('#join'))$('#join').disabled=false}}
let roomPassword='';
onDisconnect(message=>{toast(message);reset();render()});
const expiredRoom=e=>[403,404,410].includes(e.status)||/방을 찾지 못|접속 정보가 만료/.test(e.message);
async function resumeRoom(){
  if(busy||!savedRoom)return;
  const room={code:savedRoom.code,token:savedRoom.token};
  busy=true;const button=$('#resume');if(button)button.disabled=true;
  try{
    if(savedRoom.net==='guest'&&netAvailable()&&net.role!=='guest')await joinRoom(room.code);
    const {state:next}=await req('state',room);
    session=room;apply(next,true);
  }catch(e){if(expiredRoom(e))reset();toast(e.message);}
  finally{busy=false;if($('#resume'))$('#resume').disabled=false;}
}
async function exitRoom(){
  if(busy)return;
  if(pendingActions.length){const last=pendingActions.at(-1);await new Promise(resolve=>{const done=last.finish;last.finish=value=>{done(value);resolve()}});}
  const room=session||savedRoom;
  if(!room){reset();return;}
  pollController?.abort();pollSequence++;polling=false;busy=true;
  try{
    await req('action',{code:room.code,token:room.token,action:'leave'});
    reset();
  }catch(e){if(expiredRoom(e)){reset();}else toast(e.message);}
  finally{busy=false;}
}
function confirmExit(){
  if(state?.phase==='lobby'||state?.phase==='ended'||savedRoom?.phase==='ended'){exitRoom();return;}
  modal('대전에서 나가기','<p class="effect-desc">대기실에서는 자리를 비웁니다. 진행 중인 경기에서는 AI가 내 포켓몬을 이어받아 끝까지 플레이합니다.</p><button class="secondary" id="stay-room">취소</button><button class="primary" id="confirm-exit">나가기</button>','leave');
}
async function poll(force=false){
  if(!session||pendingActions.length||state?.phase==='ended'||(!force&&(polling||busy)))return;
  if(force)pollController?.abort();
  const request=++pollSequence,room=session,seat=scoutSeat??state?.me;
  const controller=new AbortController();pollController=controller;polling=true;
  try{
    const d=await req('state',{...room,knownBattleKey:confirmed?.battleKey,knownRevision:state?.revision,watchSeat:seat,knownWatchSeat:state?.watchSeat},controller.signal);
    if(request!==pollSequence||room!==session||busy||pendingActions.length)return;
    if(d.unchanged){if(d.serverTime)clockOffset=d.serverTime-Date.now();return;}
    apply(d.state);
  }catch(e){
    if(request!==pollSequence||controller.signal.aborted||room!==session)return;
    if(expiredRoom(e)){reset();toast(e.message);}
    else if(!state||force)toast(e.message);
  }finally{if(request===pollSequence){polling=false;pollController=null;}}
}
function chooseScout(seat){
  if(!state?.players.some(p=>p.seat===seat))return;
  arenaDrag.cancel();scoutSeat=seat;itemSel=null;selection=null;inspected=null;
  render();
  // Formations are in every snapshot. Fetch immediately for the live duel and
  // supersede an in-flight response for a previously selected trainer.
  poll(true);
}
function previewFusion(first,second,target=null){
  const p=myPlayer(),a=p.items[first],b=target?target.item:p.items[second],r=recipeOf(a,b);
  if(!r){toast('조합할 수 있는 기본 재료 두 개를 선택하세요.');return}
  fusion={first,second,target,round:state.round,version:p.actionVersion};
  modal('아이템 조합','<div class="fusion-view"><span>'+itemIcon(a)+' '+esc(materials[a]?.[1]||a)+'</span><b>+</b><span>'+itemIcon(b)+' '+esc(materials[b]?.[1]||b)+'</span></div><div class="fusion-result">'+itemIcon(r.name)+'<strong>'+esc(r.name)+'</strong></div><p class="effect-desc">'+esc(r.description)+'</p><p class="formula">'+esc(noteText(itemNotes[r.name]))+'</p><button class="primary" data-confirm-fusion>'+esc(target?monName(target.piece)+'에게 조합 장착':'아이템 조합')+'</button>','fusion');
}
function equipLive(index,uid){
  const slot=myPlayer().board.findIndex(u=>u&&String(u.uid)===String(uid));
  if(slot>=0&&ownArena()&&commerceOpen())equipTo(index,'board',slot);else toast('내 전장의 포켓몬에게 장착할 수 있습니다.');
}
function equipTo(index,zone,slot){
  const p=myPlayer(),u=p[zone]?.[slot];if(!u){toast('장착할 포켓몬을 선택하세요.');return}
  const partial=components.includes(p.items[index])&&u.items.find(n=>components.includes(n));
  if(partial){previewFusion(index,null,{from:zone,slot,item:partial,piece:u});return}
  act('equip',{item:index,from:zone,slot});
}
function cellClick(zone,slot,seat){
  const disp=state.players.find(p=>p.seat===seat),u=disp?.[zone]?.[slot];
  if(ownArena()&&itemSel!==null&&commerceOpen()){equipTo(itemSel,zone,slot);return}
  if(!ownArena()||!editable()){
    if(u){selectInspect(u,false);selection=ownArena()&&canSell(zone)?{from:zone,slot}:null;render()}return;
  }
  if(selection&&u&&selection.from!==undefined&&(selection.from!==zone||selection.slot!==slot)){
    selectInspect(u,false);selection={from:zone,slot};render();return;
  }
  if(selection){
    if(selection.from===zone&&selection.slot===slot){selection=null;if(isMobile()){inspected=null;inspectFull=false}render()}
    else act('move',{...selection,to:zone,dest:slot});
    return;
  }
  if(u){selectInspect(u,false);selection={from:zone,slot};render()}
}
function inspectTarget(b){
  if(!b)return null;
  if(b.dataset.zone){return state.players.find(p=>p.seat===Number(b.dataset.seat))?.[b.dataset.zone]?.[Number(b.dataset.slot)]}
  if(b.dataset.buy!==undefined||b.dataset.shopDetail!==undefined){const slot=Number(b.dataset.buy??b.dataset.shopDetail);const id=myPlayer()?.shop[slot];return id?{id,star:1,items:[]}:null}
  return null;
}
function dragStart(b){
  if(!state||busy||!ownArena()||!(b.dataset.item!==undefined?commerceOpen():canSell(b.dataset.zone)))return null;
  if(b.dataset.zone&&myPlayer()[b.dataset.zone][Number(b.dataset.slot)])return {kind:'piece',from:b.dataset.zone,slot:Number(b.dataset.slot),label:monName(myPlayer()[b.dataset.zone][Number(b.dataset.slot)]),version:myPlayer().actionVersion};
  if(b.dataset.item!==undefined)return {kind:'item',item:Number(b.dataset.item),label:materials[myPlayer().items[Number(b.dataset.item)]]?.[1]||myPlayer().items[Number(b.dataset.item)],version:myPlayer().actionVersion};
  return null;
}
let closeSaleTray=null;
function endDrag(){closeSaleTray?.();closeSaleTray=null;drag=null;document.body.classList.remove('dragging-piece','dragging-item');document.querySelectorAll('.drop-over').forEach(el=>el.classList.remove('drop-over'));const tip=$('#gear-tip');if(tip)tip.textContent=itemSel===null?'':'장착할 포켓몬 또는 조합할 재료를 선택하세요.'}
function dragFeedback(b){
  document.querySelectorAll('.drop-over').forEach(el=>el.classList.remove('drop-over'));
  if(!b||!drag)return;
  if(drag.kind==='piece'&&((editable()&&b.dataset.zone)||b.hasAttribute('data-sell-drop'))){b.classList.add('drop-over');return}
  if(drag.kind!=='item')return;
  const p=myPlayer(),a=p.items[drag.item],u=b.dataset.zone?p[b.dataset.zone]?.[Number(b.dataset.slot)]:null;
  if(b.dataset.actorUid){if(p.board.some(v=>v&&String(v.uid)===b.dataset.actorUid))b.classList.add('drop-over');return}
  const other=b.dataset.item!==undefined?p.items[Number(b.dataset.item)]:u?.items?.find(n=>components.includes(n));
  if(!u&&b.dataset.item===undefined)return;
  const r=recipeOf(a,other);b.classList.add('drop-over');
  const tip=$('#gear-tip');if(tip)tip.textContent=r?esc(a)+' + '+esc(other)+' = '+r.name:(u?monName(u)+'에게 '+a+' 장착':'기본 재료끼리 조합할 수 있습니다.');
}
function commitDrop(b,d){
  if(!d||!b||!(d.kind==='item'?commerceOpen():canSell(d.from))||!ownArena())return;
  if(d.version!==myPlayer().actionVersion){toast('전장 상태가 변경되었습니다. 다시 선택하세요.');return}
  if(d.kind==='piece'){
    if(b.hasAttribute('data-sell-drop')||b.classList.contains('shop-deck'))act('sell',{from:d.from,slot:d.slot});
    else if(editable()&&b.dataset.zone&&(b.dataset.zone!==d.from||Number(b.dataset.slot)!==d.slot))act('move',{from:d.from,slot:d.slot,to:b.dataset.zone,dest:Number(b.dataset.slot)});
  }else if(b.dataset.actorUid){equipLive(d.item,b.dataset.actorUid)}
  else if(b.dataset.zone)equipTo(d.item,b.dataset.zone,Number(b.dataset.slot));
  else if(b.dataset.item!==undefined&&d.item!==Number(b.dataset.item))previewFusion(d.item,Number(b.dataset.item));
}
const arenaDrag=installArenaDrag(document,app,{
  read:dragStart,
  activate(data){
    drag=data;document.body.classList.add('dragging-'+data.kind);
    if(data.kind==='piece'){
      const u=myPlayer()[data.from][data.slot];
      closeSaleTray=showSaleTray($('#sale-tray'),$('.shop-deck'),{name:monName(u),price:salePrice(u),returned:u.items.length});
    }
  },
  target:dragFeedback,
  finish(commit,target,data){
    suppressClick=Date.now()+300;
    endDrag();
    if(commit)commitDrop(target,data);
  },
  settle(){
    // A tap still needs its click on the original element before a deferred paint.
    if(repaintDeferred)setTimeout(()=>{if(repaintDeferred&&!arenaDrag.pending()){repaintDeferred=false;render();}},0);
  }
});
document.addEventListener('contextmenu',e=>{
  if(!state||!['prep','combat'].includes(state.phase))return;
  const b=e.target.closest('[data-zone],[data-buy],[data-shop-detail],[data-item],[data-unit]');
  if(b?.dataset.unit&&!b.dataset.zone){e.preventDefault();selectInspect({id:b.dataset.unit,star:Number(b.dataset.star)||1,items:[]});return}if(!b)return;
  e.preventDefault();if(b.dataset.item!==undefined){itemDetail(myPlayer().items[Number(b.dataset.item)]);return}const u=inspectTarget(b);if(u)selectInspect(u);
});
function hover(e){
  if(drag||selection||!state||!['prep','combat'].includes(state.phase))return;
  const b=e.target.closest('[data-zone],[data-buy]');if(!b||e.relatedTarget&&b.contains(e.relatedTarget))return;
  const u=inspectTarget(b);
  if(itemSel!==null&&u&&b.dataset.zone){
    const a=myPlayer().items[itemSel],old=u.items.find(n=>components.includes(n)),r=recipeOf(a,old);
    const tip=$('#gear-tip');if(tip)tip.textContent=r?a+' + '+old+' = '+r.name:monName(u)+'에게 '+a+' 장착';
  }
}
// Touch: tap a piece to see its card (drag still moves it). Hold a shop card or bag item ~0.45s for its info.
let holdTimer=null,holdStart=null;
document.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='touch'||!state||!['prep','combat'].includes(state.phase))return;
  const b=e.target.closest('[data-buy],[data-shop-detail],[data-item]');if(!b||b.closest('dialog'))return;
  holdStart={x:e.clientX,y:e.clientY};clearTimeout(holdTimer);
  holdTimer=setTimeout(()=>{
    holdTimer=null;if(arenaDrag.pending())arenaDrag.cancel();suppressClick=Date.now()+600;
    if(b.dataset.item!==undefined){itemDetail(myPlayer().items[Number(b.dataset.item)]);return}
    const u=inspectTarget(b);if(u){selectInspect(u);render()}
    navigator.vibrate?.(15);
  },450);
},true);
document.addEventListener('pointermove',e=>{if(holdTimer&&holdStart&&Math.hypot(e.clientX-holdStart.x,e.clientY-holdStart.y)>5){clearTimeout(holdTimer);holdTimer=null}},true);
for(const ev of ['pointerup','pointercancel'])document.addEventListener(ev,()=>{clearTimeout(holdTimer);holdTimer=null},true);
document.addEventListener('pointerover',hover);document.addEventListener('focusin',hover);
document.addEventListener('pointerdown',()=>{suppressClick=0},true);
document.addEventListener('click',e=>{
  if(e.detail!==0&&Date.now()<suppressClick){suppressClick=0;e.preventDefault();return}
  const b=e.target.closest('button,a.brand');if(!b)return;
  if((b.hasAttribute('data-buy')||b.hasAttribute('data-shop-detail')||['xp','reroll'].includes(b.dataset.act))&&!shopInput.accepts(e,b))return;
  if(b.matches('.brand')){e.preventDefault();if(state){confirmExit();return}if(dialog.open)dialog.close();window.scrollTo({top:0,behavior:'smooth'});return}
  if(b.dataset.nav){if(b.dataset.nav==='planner')teamPlanner();else if(b.dataset.nav==='dex')dex();else if(b.dataset.nav==='items')itemBook();else if(b.dataset.nav==='help')guide();else if(state){confirmExit()}else{if(dialog.open)dialog.close();window.scrollTo({top:0,behavior:'smooth'})}return}
  if(b.hasAttribute('data-meter-open')){meterSheet();return}
  if(b.dataset.meterTab){meterTab=b.dataset.meterTab;meterHtml='';paintMeter();return}
  if(b.dataset.hud){
    const panel=b.dataset.hud;
    const view={synergy:['팀 시너지',()=>synergyPane(viewed())],items:['소지품',()=>bagPane(myPlayer())],scout:['트레이너 정찰',ranksPane],train:['증강·모루',()=>augmentPane(myPlayer())]}[panel];
    if(view)modal(view[0],view[1](),'hud');
    return;
  }
  if(dialog.open&&dialog.dataset.kind==='hud'&&(b.dataset.scout!==undefined||b.dataset.item!==undefined||b.dataset.train))dialog.close();
  if(b.dataset.detailStar&&sheetPiece){unitDetail(sheetPiece,Number(b.dataset.detailStar));return}
  if(b.dataset.unit&&state&&['prep','combat'].includes(state.phase)&&!dialog.open){selectInspect({id:b.dataset.unit,star:Number(b.dataset.star)||1,items:[]});return}
  if(b.dataset.unit){unitDetail({id:b.dataset.unit,star:Number(b.dataset.star)||1,items:[]});return}if(b.dataset.trait){if(isMobile()){traitDetails(b.dataset.trait);return}if(state&&['prep','combat'].includes(state.phase)&&b.closest('.syn-list')){traitTip(b,true);return}traitDetails(b.dataset.trait);return}if(b.dataset.itemInfo){itemDetail(b.dataset.itemInfo);return}
  if(b.dataset.mode){nickname=$('#nick').value;roomCode=$('#code')?.value||roomCode;mode=b.dataset.mode;render();return}
  if(b.id==='resume'){resumeRoom();return}
  if(b.id==='discard-room'){confirmExit();return}
  if(b.id==='stay-room'){dialog.close();return}
  if(b.id==='confirm-exit'){exitRoom();return}
  if(b.id==='join'){join();return}
  if(b.id==='copy'){if(!navigator.clipboard){toast('초대 코드 '+state.code);return}navigator.clipboard.writeText(state.code).then(()=>toast('초대 코드를 복사했습니다.')).catch(()=>toast('초대 코드 '+state.code));return}
  if(b.id==='leave'||b.id==='reset'){exitRoom();return}if(!state)return;
  if(b.dataset.scout!==undefined){chooseScout(Number(b.dataset.scout));return}
  if(b.hasAttribute('data-close-inspect')){inspected=null;inspectFull=false;render();return}
  if(b.hasAttribute('data-inspect-full')){inspectFull=!inspectFull;render();return}
  if(b.hasAttribute('data-inspect-full')&&inspected){selectInspect(inspected);return}
  if(b.dataset.shopDetail!==undefined){const slot=Number(b.dataset.shopDetail),id=myPlayer()?.shop[slot];if(!id)return;if(commerceOpen())act('buy',{slot,expectedId:id});else{selectInspect({id,star:1,items:[]});}return}
  if(b.hasAttribute('data-rounds')){const st=state.stage;modal('라운드 진행 상황','<div class="stage-summary"><h3>'+esc(st.label)+' · '+esc(stageModes[st.kind])+'</h3><p>'+esc(st.name||'')+'</p><h3>다음 일정</h3>'+(st.upcoming||[]).map(r=>'<p><b>'+esc(r.label)+'</b>　'+esc(stageModes[r.kind])+'</p>').join('')+'<h3>직전 결과</h3><p>'+esc(resultCaption(viewed().lastResult)||'첫 경기를 준비하고 있습니다.')+'</p></div>');return}
  if(b.dataset.econ){economyPanel(b.dataset.econ);return}
  if(b.dataset.train){act('train',{choice:b.dataset.train});return}
  if(b.dataset.loot){act('loot',{choice:b.dataset.loot});return}
  if(b.dataset.carousel!==undefined){act('carousel',{index:Number(b.dataset.carousel)});return}
  if(b.dataset.augment){act('augment',{choice:b.dataset.augment});return}
  if(b.dataset.augmentTrait){act('augmentTrait',{choice:b.dataset.augmentTrait});return}
  if(b.dataset.anvil){act('anvil',{choice:b.dataset.anvil});return}
  if(b.hasAttribute('data-confirm-fusion')){const f=fusion;if(!f)return;dialog.close();fusion=null;
    if(f.round!==state.round||f.version!==myPlayer().actionVersion){toast('재료 상태가 변경되었습니다. 다시 선택하세요.');return}
    if(f.target)act('equip',{item:f.first,from:f.target.from,slot:f.target.slot});else act('combine',{first:f.first,second:f.second});return}
  if(b.dataset.act){if(b.dataset.act==='sell'&&!selection)return;act(b.dataset.act,b.dataset.act==='sell'?selection:{});return}
  if(b.dataset.buy!==undefined){if(commerceOpen())act('buy',{slot:Number(b.dataset.buy),expectedId:b.dataset.offerId});return}
  if(b.dataset.zone){cellClick(b.dataset.zone,Number(b.dataset.slot),Number(b.dataset.seat));return}
  if(b.dataset.item!==undefined){const i=Number(b.dataset.item);if(!commerceOpen()||!ownArena()){itemDetail(myPlayer().items[i]);return}
    if(itemSel===i){itemSel=null;render();return}if(itemSel!==null){previewFusion(itemSel,i);return}itemSel=i;selection=null;render()}
});
document.addEventListener('keydown',e=>{
  if(e.repeat||e.isComposing||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||dialog.open||e.target.closest?.('input,select,textarea,[contenteditable=true]')||!state||!['prep','combat'].includes(state.phase))return;
  const p=myPlayer(),k=e.key.toLowerCase();
  if(k==='escape'){arenaDrag.cancel();itemSel=null;selection=null;render();return}
  if(k===' '&&(!ownArena()||!e.target.closest('button'))){e.preventDefault();chooseScout(state.me);return}
  if(k==='q'||k==='r'){const i=state.players.findIndex(q=>q.seat===viewed().seat);chooseScout(state.players[(i+(k==='q'?-1:1)+state.players.length)%state.players.length].seat);return}
  if(!commerceOpen()||busy)return;
  if((k==='d'||k==='f')&&e.target.closest?.('button,[role=button]')&&!e.target.closest('.shop-deck'))return;
  if(k==='d')act('reroll');else if(k==='f')act('xp');
  else if(ownArena()&&(k==='e'||(editable()&&k==='w'))){
    const el=document.querySelector('.tile:hover')||document.activeElement;
    const target=selection||(el?.dataset.zone&&p[el.dataset.zone]?.[Number(el.dataset.slot)]?{from:el.dataset.zone,slot:Number(el.dataset.slot)}:null);
    if(!target)return;
    if(k==='e'){if(canSell(target.from))act('sell',target);return}
    const to=target.from==='bench'?'board':'bench',dest=p[to].indexOf(null);if(dest>=0)act('move',{...target,to,dest});
  }
});

render();setInterval(poll,1300);setInterval(()=>{tick();refreshLiveInspector()},220);

// ---------------------------------------------------------------- mobile mode
// Decided in script, not only by media queries: inside an embedding frame the CSS viewport can differ
// from the phone screen, so touch + a small physical screen picks the phone layouts.
function deviceShape(){
  const root=document.documentElement,coarse=matchMedia('(pointer:coarse)').matches||navigator.maxTouchPoints>0;
  const w=innerWidth,h=innerHeight,long=Math.max(screen.width,screen.height),short=Math.min(screen.width,screen.height);
  const phone=coarse&&(short<=600||Math.min(w,h)<=600);
  root.classList.toggle('touch',coarse);
  root.classList.toggle('m-phone',phone);
  root.classList.toggle('m-land',phone&&w>h);
  root.classList.toggle('m-port',phone&&w<=h);
  // A frame that lays out wider than the screen is being scaled down: zoom back so text stays legible.
  const scaled=phone&&w>h&&w>long*1.25;
  root.style.zoom=scaled?String(Math.min(1.6,w/long)):'';
  root.classList.toggle('in-frame',window.top!==window.self);
}
function isMobile(){return document.documentElement.classList.contains('m-phone')}
deviceShape();
addEventListener('resize',()=>{deviceShape()});
screen.orientation?.addEventListener?.('change',()=>setTimeout(deviceShape,120));
async function goFullscreen(){
  const el=document.documentElement,req=el.requestFullscreen||el.webkitRequestFullscreen;
  if(document.fullscreenElement||document.webkitFullscreenElement){(document.exitFullscreen||document.webkitExitFullscreen).call(document);return}
  if(req&&(document.fullscreenEnabled??document.webkitFullscreenEnabled??true)){
    try{await req.call(el,{navigationUI:'hide'});await screen.orientation?.lock?.('landscape').catch(()=>{});return}catch{}
  }
  if(window.top!==window.self){
    if(confirm('이 화면 안에서는 전체화면이 막혀 있어요. 게임을 새 탭에서 열까요? (그림 팩은 새 탭에서 한 번 더 불러와야 할 수 있어요)'))window.open(location.href,'_blank');
    return;
  }
  toast('이 브라우저는 전체화면을 지원하지 않아요. 휴대폰을 가로로 돌려 주세요.');
}
{
  const fs=document.createElement('button');fs.className='fs-button';fs.type='button';fs.title='전체화면';fs.setAttribute('aria-label','전체화면');fs.textContent='⛶';
  fs.addEventListener('click',goFullscreen);
  const help=document.querySelector('.headerinner .help');help?.before(fs);
}

// ── Touch item drag (TFT-mobile style): press an item in the phone bag, drag it onto a Pokémon to
// equip (or onto another component to combine). A plain tap still selects the item.
{
  let td=null, suppressClick=false;
  const ghostOf=slot=>{const g=slot.cloneNode(true);g.className='m-bag-ghost';document.body.append(g);return g};
  document.addEventListener('pointerdown',e=>{
    const slot=e.target.closest?.('.m-bag[data-item]');
    if(!slot||e.pointerType==='mouse'||!state||!commerceOpen()||!ownArena())return;
    td={slot,index:Number(slot.dataset.item),x:e.clientX,y:e.clientY,id:e.pointerId,ghost:null};
  },true);
  document.addEventListener('pointermove',e=>{
    if(!td||e.pointerId!==td.id)return;
    if(!td.ghost&&Math.hypot(e.clientX-td.x,e.clientY-td.y)<8)return;
    if(!td.ghost){td.ghost=ghostOf(td.slot);document.body.classList.add('dragging-item');}
    e.preventDefault();
    td.ghost.style.transform='translate('+(e.clientX-22)+'px,'+(e.clientY-56)+'px)';
    document.querySelectorAll('.drop-over').forEach(el=>el.classList.remove('drop-over'));
    const over=document.elementFromPoint(e.clientX,e.clientY)?.closest('.tile.unit-on[data-zone],.rp-unit,.m-bag[data-item]');
    if(over&&over!==td.slot)over.classList.add('drop-over');
  },{passive:false,capture:true});
  const finish=e=>{
    if(!td||e.pointerId!==td.id)return;
    const t=td;td=null;
    if(!t.ghost)return;
    t.ghost.remove();document.body.classList.remove('dragging-item');
    document.querySelectorAll('.drop-over').forEach(el=>el.classList.remove('drop-over'));
    suppressClick=true;setTimeout(()=>suppressClick=false,350);
    if(e.type==='pointercancel')return;
    const over=document.elementFromPoint(e.clientX,e.clientY);
    const tile=over?.closest('.tile.unit-on[data-zone]'), actor=over?.closest('.rp-unit'), other=over?.closest('.m-bag[data-item]');
    if(tile&&Number(tile.dataset.seat)===state.me){equipTo(t.index,tile.dataset.zone,Number(tile.dataset.slot));return}
    if(actor?.dataset.actorUid){equipLive(t.index,actor.dataset.actorUid);return}
    if(other&&other!==t.slot){previewFusion(t.index,Number(other.dataset.item));return}
  };
  document.addEventListener('pointerup',finish,true);document.addEventListener('pointercancel',finish,true);
  document.addEventListener('click',e=>{if(suppressClick&&e.target.closest?.('.m-bag,.tile,.rp-unit')){e.stopPropagation();e.preventDefault();suppressClick=false}},true);
}

// ── Team planner (TFT style) ──
// Build a comp of up to 10 Pokémon, see its traits, save presets; the active preset puts a star on
// matching shop cards. Presets live in this browser (localStorage, guarded).
const PLAN_KEY='pokechess.plans.v1'+(seasonId==='gen4'?'':':'+seasonId), PLAN_MAX=10; // 팀 플래너 프리셋은 시즌별로 따로
let planStore=(()=>{try{const v=JSON.parse(localStorage.getItem(PLAN_KEY)||'null');if(v&&Array.isArray(v.list))return v}catch{}return {list:[],active:null}})();
let planDraft={id:null,name:'',units:[]}, planFilter='', planCost=0;
function savePlans(){try{localStorage.setItem(PLAN_KEY,JSON.stringify(planStore))}catch{}}
function activePlanIds(){const p=planStore.list.find(x=>x.id===planStore.active);return new Set(p?.units||[])}
function planTraits(ids){
  const c=new Map();for(const id of new Set(ids))for(const t of byId.get(id)?.traits||[])c.set(t,(c.get(t)||0)+1);
  return [...c].map(([name,count])=>{const thresholds=traitMap.get(name)?.thresholds||[];return {name,count,distinct:count,bonus:0,thresholds,level:thresholds.filter(x=>x<=count).length,next:thresholds.find(x=>x>count)}})
    .sort((a,b)=>b.level-a.level||b.count-a.count||a.name.localeCompare(b.name,'ko'));
}
function plannerBody(){
  const slots=Array.from({length:PLAN_MAX},(_,i)=>{const id=planDraft.units[i];if(!id)return '<span class="plan-slot empty"></span>';const u=byId.get(id);
    return '<button class="plan-slot" data-plan-remove="'+i+'" style="--tier:'+rarity[u.cost]+'" title="빼기">'+picture(id,'plan-art')+'<small>'+esc(speciesAt(id,1).name)+'</small></button>'}).join('');
  const traitsHtml=planTraits(planDraft.units).map(t=>'<span class="plan-trait tier-'+traitTier(t)+'"><span class="syn-badge">'+traitIcon(t.name)+'</span><b>'+t.count+'</b><span>'+esc(t.name)+'<em class="syn-steps">'+traitSteps(t)+'</em></span></span>').join('')||'<span class="muted">포켓몬을 골라 조합을 짜 보세요.</span>';
  const q=planFilter.trim(), chosen=new Set(planDraft.units);
  const pool=units.filter(u=>(!planCost||u.cost===planCost)&&(!q||speciesAt(u.id,1).name.includes(q)||u.id.includes(q)||u.traits.some(t=>t.includes(q)))).sort((a,b)=>a.cost-b.cost||speciesAt(a.id,1).name.localeCompare(speciesAt(b.id,1).name,'ko'));
  const grid=pool.map(u=>'<button class="plan-pick'+(chosen.has(u.id)?' on':'')+'" data-plan-add="'+esc(u.id)+'" style="--tier:'+rarity[u.cost]+'" title="'+esc(speciesAt(u.id,1).name+' · '+u.traits.join('/'))+'">'+picture(u.id,'plan-art')+'<small>'+esc(speciesAt(u.id,1).name)+'</small><i>'+u.traits.map(t=>traitIcon(t)).join('')+'</i></button>').join('');
  const saved=planStore.list.map(p=>'<div class="plan-row'+(p.id===planStore.active?' active':'')+'"><button class="plan-star-btn" data-plan-activate="'+p.id+'" title="'+(p.id===planStore.active?'활성 해제':'상점에 별 표시')+'">'+(p.id===planStore.active?'★':'☆')+'</button><b>'+esc(p.name)+'</b><span class="plan-mini">'+p.units.map(id=>picture(id,'plan-mini-art')).join('')+'</span><button class="plain-link" data-plan-load="'+p.id+'">편집</button><button class="plain-link" data-plan-delete="'+p.id+'">삭제</button></div>').join('')||'<p class="muted">저장된 프리셋이 없습니다.</p>';
  return '<div class="planner"><div class="plan-top"><div class="plan-slots">'+slots+'</div><div class="plan-traits">'+traitsHtml+'</div>'+
    '<div class="plan-save"><input id="plan-name" maxlength="20" placeholder="프리셋 이름" value="'+esc(planDraft.name)+'"><button class="primary" data-plan-save>'+(planDraft.id?'덮어쓰기':'저장')+'</button>'+(planDraft.id?'<button data-plan-save-new>새로 저장</button>':'')+'<button data-plan-clear>비우기</button></div></div>'+
    '<div class="plan-filter"><input id="plan-search" placeholder="이름·시너지 검색" value="'+esc(planFilter)+'">'+[0,1,2,3,4,5].map(c=>'<button class="'+(planCost===c?'on':'')+'" data-plan-cost="'+c+'">'+(c?c+'코':'전체')+'</button>').join('')+'</div>'+
    '<div class="plan-grid">'+grid+'</div><h3 class="plan-h">프리셋 <small>★ 활성 프리셋의 포켓몬은 상점에서 별로 표시됩니다</small></h3><div class="plan-list">'+saved+'</div></div>';
}
function teamPlanner(){modal('팀 플래너',plannerBody(),'planner')}
function refreshPlanner(focus){
  if(!dialog.open||dialog.dataset.kind!=='planner')return;
  const grid=$('.plan-grid'),scroll=grid?.scrollTop||0;
  $('#dialogbody').innerHTML=plannerBody();
  if($('.plan-grid'))$('.plan-grid').scrollTop=scroll;
  if(focus){const el=$(focus);if(el){el.focus();const n=el.value.length;el.setSelectionRange?.(n,n)}}
}
dialog.addEventListener('input',e=>{
  if(e.target.id==='plan-search'){planFilter=e.target.value;refreshPlanner('#plan-search')}
  else if(e.target.id==='plan-name')planDraft.name=e.target.value;
});
dialog.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||dialog.dataset.kind!=='planner')return;
  const d=b.dataset;
  if(d.planAdd){const i=planDraft.units.indexOf(d.planAdd);if(i>=0)planDraft.units.splice(i,1);else if(planDraft.units.length<PLAN_MAX)planDraft.units.push(d.planAdd);else toast('프리셋에는 최대 '+PLAN_MAX+'마리까지 담을 수 있습니다.');}
  else if(d.planRemove!==undefined)planDraft.units.splice(Number(d.planRemove),1);
  else if(d.planCost!==undefined)planCost=Number(d.planCost);
  else if(d.planClear!==undefined)planDraft={id:null,name:'',units:[]};
  else if(d.planSave!==undefined||d.planSaveNew!==undefined){
    if(!planDraft.units.length){toast('포켓몬을 한 마리 이상 담아 주세요.');return}
    const name=(planDraft.name||'').trim()||('프리셋 '+(planStore.list.length+1));
    const old=d.planSave!==undefined&&planDraft.id?planStore.list.find(p=>p.id===planDraft.id):null;
    if(old){old.name=name;old.units=[...planDraft.units]}else{const id='p'+Date.now().toString(36);planStore.list.push({id,name,units:[...planDraft.units]});planDraft.id=id;if(!planStore.active)planStore.active=id}
    planDraft.name=name;savePlans();toast('프리셋을 저장했습니다.');
  }
  else if(d.planLoad){const p=planStore.list.find(x=>x.id===d.planLoad);if(p)planDraft={id:p.id,name:p.name,units:[...p.units]};}
  else if(d.planDelete){planStore.list=planStore.list.filter(x=>x.id!==d.planDelete);if(planStore.active===d.planDelete)planStore.active=null;if(planDraft.id===d.planDelete)planDraft.id=null;savePlans();}
  else if(d.planActivate){planStore.active=planStore.active===d.planActivate?null:d.planActivate;savePlans();if(state)render();}
  else return;
  e.stopPropagation();refreshPlanner();
});

// Small screens: the carousel / augment overlay sits inside the (transformed, clipped) arena, so a
// copy is shown as a centered sheet at the page root; clicks are delegated, so the copy works as-is.
const smallScreen=matchMedia('(max-width:1100px),(max-height:700px)');
function syncChoiceSheet(){
  let host=document.getElementById('choice-sheet');
  const src=smallScreen.matches&&state&&['prep','combat'].includes(state.phase)?document.querySelector('.arena-ui .carousel'):null;
  if(!src){host?.remove();return}
  if(!host){host=document.createElement('div');host.id='choice-sheet';document.body.append(host)}
  if(host.dataset.html!==src.outerHTML){host.dataset.html=src.outerHTML;host.innerHTML=src.outerHTML}
}
smallScreen.addEventListener?.('change',()=>syncChoiceSheet());

// Role shown as two coloured badges: class (탱커 in the health colour) + damage type (공격력/특수공격 colours).
const ROLE_CLASS={탱커:['탱커','🛡'],전사:['전사','⚔'],마법사:['마법사','✦'],원딜:['원거리 딜러','➶'],암살자:['암살자','✧']};
function roleTag(role){
  const [type,cls]=String(role||'').split(' '),c=ROLE_CLASS[cls]||[cls||'',''],phys=type==='공격력';
  return '<span class="role-tags"><span class="role-cls '+(cls==='탱커'?'role-tank':phys?'role-phys':'role-magic')+'">'+c[1]+' '+esc(c[0])+'</span>'+
    '<span class="role-dmg '+(phys?'role-phys':'role-magic')+'">'+(phys?'공격력':'특수공격')+' 계열</span></span>';
}

// ---- 시즌: 제목·탭 이름을 활성 시즌에 맞추고, 로비에서 시즌을 바꾸면 다시 불러옵니다.
document.title='포켓체스 · '+season.title;
{const tag=document.querySelector('.version');if(tag)tag.textContent=season.tag||'';}
document.addEventListener('change',e=>{if(e.target?.id==='season-pick'&&!state)switchSeason(e.target.value)});
