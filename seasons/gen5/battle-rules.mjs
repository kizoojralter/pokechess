// 5세대 전투 규칙: 속성 8 · 특성 10 시너지, 47개 기술, 고유 능력 5개(신체교환·성검사·영웅의십자·유전자쐐기·카세트테이프).
// 엔진이 부르는 시점은 seasons/_template/battle-rules.mjs에 정리되어 있습니다.
import {primary} from './skill-table.mjs';

const tier=(n,...values)=>values[n-1]||0;
const has=(u,item)=>u.items.includes(item);
const adStar=[1,1.5,2.25];
const traitOf=(u,name)=>u.data.traits.includes(name)?(u.team.bonus[name]||0):0;
const SWORDS=['비리디온','테라키온','코바르온','케르디오'];
const PARTNER={레시라무:'제크로무',제크로무:'레시라무'};
const physicalRole=u=>u.data.role.startsWith('공격력');

// 기물 한 마리에 붙는 시너지 능력치(전투 시작 때, 그리고 물 시너지로 다시 나타날 때)
function setupUnit(u){
  const b=n=>traitOf(u,n);
  if(b('비행')){const n=b('비행');u.speed*=1+tier(n,.15,.25,.40,.55);u.moveRate=tier(n,.40,.80,1,1.2);u.flyAs=tier(n,.45,.65,.90,1.2);u.flyMove=tier(n,1,1.5,2,2.5)}
  // 단단한외곽: 방어·특방
  if(b('단단한외곽')){const add=tier(b('단단한외곽'),8,14,22);u.def+=add;u.res+=add}
  if(b('드래곤')&&u.items.length){
    const n=u.items.length,hp=1+n*tier(b('드래곤'),.06,.09,.14),cut=n*tier(b('드래곤'),.05,.08,.12);
    u.maxHp*=hp;u.hp*=hp;u.maxPp=Math.max(10,Math.round(u.maxPp*(1-cut)));u.pp=Math.min(u.pp,u.maxPp);
  }
  const stack=b('쌓아올리기')?Math.min(6,u.stackCount||0):0;
  if(stack){
    const t=b('쌓아올리기'),hp=1+stack*tier(t,.025,.035,.05),pow=1+stack*tier(t,.02,.03,.04),arm=stack*tier(t,3,4,5);
    u.maxHp*=hp;u.hp*=hp;u.atk*=pow;u.ap*=pow;u.def+=arm;u.res+=arm;
  }
}

export const rules={
  roleOf:data=>data.id==='거대나무줄기'?'오브젝트':data.role.split(' ').at(-1),
  // 신체교환: 짝의 별이 더 높으면 전투 동안만 별 +1(최대 짝의 별)
  prepareBoard(board){
    const find=id=>board.filter(p=>p&&p.id===id);
    const a=find('어지리더'),b=find('슈바르고');
    if(!a.length||!b.length)return board;
    const top=list=>Math.max(...list.map(p=>p.star||1));
    const ta=top(a),tb=top(b);
    return board.map(p=>{
      if(!p)return p;
      if(p.id==='어지리더'&&tb>(p.star||1))return {...p,star:Math.min(tb,(p.star||1)+1),swapped:true};
      if(p.id==='슈바르고'&&ta>(p.star||1))return {...p,star:Math.min(ta,(p.star||1)+1),swapped:true};
      return p;
    });
  },
  unitInit(u,base,piece={}){
    if(piece.obj){ // 거대나무줄기: 움직이지도 공격하지도 않는 물체
      u.inert=true;u.tree=true;u.maxHp=u.hp=piece.hp||700;u.def=u.res=40;u.speed=0;u.range=0;u.pp=0;u.maxPp=9999;u.ccImmune=true;u.crit=0;
      return;
    }
    u.stackCount=piece.stack||0;u.placed=piece.placed||0;
    if(piece.ancient){u.def+=piece.ancient;u.res+=piece.ancient;u.ancient=piece.ancient}
    if(u.id==='불비달마'){u.maxPp=9999;u.pp=0}
    if(u.id==='게노세크트'){u.cassette=0;u.baseMaxPp=u.maxPp;u.maxPp=u.baseMaxPp+20}
  },
  setupTeam(team,{recount}={}){
    // 유전자쐐기: 큐레무가 가장 가까운 아군 레시라무/제크로무를 흡수
    const extra={};
    for(const k of team.units.filter(x=>x.id==='큐레무')){
      const pick=team.units.filter(x=>x.id==='레시라무'||x.id==='제크로무').sort((a,b)=>Math.hypot(a.pos%7-k.pos%7,Math.floor(a.pos/7)-Math.floor(k.pos/7))-Math.hypot(b.pos%7-k.pos%7,Math.floor(b.pos/7)-Math.floor(k.pos/7)))[0];
      if(!pick)continue;
      team.units.splice(team.units.indexOf(pick),1);
      for(const key of ['maxHp','atk','def','res'])k[key]+=pick[key]*.4;
      k.hp=k.maxHp;
      const elem=pick.id==='레시라무'?'불':'전기';
      k.data={...k.data,traits:[...k.data.traits,elem]};
      k.fused=pick.id==='레시라무'?'white':'black';
      extra[elem]=(extra[elem]||0)+1;
    }
    if(Object.keys(extra).length)recount?.(extra);
    const ids=new Set(team.units.map(x=>x.id));
    const swords=SWORDS.filter(id=>ids.has(id)).length;
    team.swords=swords>=4?1.5:swords>=3?1:0;
    // 성검사 강화 대상: 별이 가장 높은 성검사, 같으면 가장 나중에 배치한 것
    if(team.swords){const hero=team.units.filter(x=>SWORDS.includes(x.id)).sort((a,b)=>(b.star||1)-(a.star||1)||(b.placed||0)-(a.placed||0))[0];if(hero)hero.swordHero=true}
    team.waterLeft=tier(team.bonus['물'],1,2,3,4);
    for(const u of team.units)if(!u.inert)setupUnit(u);
  },
  fixedSpeed:(u,base)=>u.id==='불비달마'?base.speed:undefined, // 불비달마 공격 속도 0.80 고정
  // 공격 속도 배율: 격투 중첩 · 암팰리스 껍질 · 테라키온 인파이트
  speedFactor(u,time){
    let f=1;
    if(u.fightStacks)f*=1+u.fightStacks*u.fightRate;
    if(u.shellRate&&u.shield>0)f*=1+u.shellRate;
    if(u.closeCombat>0)f*=2.5;
    if(u.flyAs&&time<5)f*=1+u.flyAs*(1-time/5); // 비행 시작 가속
    if(u.inert)return 0;
    return f;
  },
  formOf:u=>u.fused==='white'?'화이트큐레무':u.fused==='black'?'블랙큐레무':u.zen?'달마모드':u.id==='메로엣타'&&u.step?'스텝폼':null,
  bleedKeys:['셸블레이드 출혈'],
  battle,
};

function battle(api){
  const {emit,after,damage,impact,projectile,dash,free,moveEvent,teams,all,depth,rng,burn,
    control,dot,heal,pp,living,around,distance,castLine,neighbors,point,trait,
    currentAttack,currentPower,bases,respawn}=api;
  let time=0;
  const real=list=>list.filter(e=>!e.inert);
  const foesOf=u=>living(teams[1-u.side].units);
  const realFoes=u=>real(foesOf(u));
  const alliesOf=u=>real(living(u.team.units));
  const shuffle=list=>{const a=[...list];for(let i=a.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
  const shieldUp=(u,amount,seconds,name)=>{
    if(amount<=0||u.hp<=0)return;
    u.shield+=amount;emit(u,name,u,'status',{status:'shield',amount:Math.round(u.shield),gain:Math.round(amount)});
    if(seconds)after(seconds,()=>{u.shield=Math.max(0,u.shield-amount)});
  };
  // 시간 제한 방어·특방 감소(아이템이 건 영구 감소와 함께 계산)
  const debuff=(e,def,res,seconds)=>{if(has(e,'클리어참'))return;(e.debuffs??=[]).push({def,res,until:time+seconds})};
  const refreshDebuffs=u=>{
    if(!u.debuffs?.length&&u.myShredA===undefined)return;
    if(u.armorShred!==u.myShredA)u.itemShredA=u.armorShred;
    if(u.resShred!==u.myShredR)u.itemShredR=u.resShred;
    u.debuffs=(u.debuffs||[]).filter(d=>d.until>time);
    const a=Math.max(u.itemShredA||0,...u.debuffs.map(d=>d.def)),r=Math.max(u.itemShredR||0,...u.debuffs.map(d=>d.res));
    u.armorShred=u.myShredA=a;u.resShred=u.myShredR=r;
  };
  const slowAS=(e,rate,seconds)=>{if(has(e,'통굽부츠')||has(e,'클리어참'))return;e.slow=Math.max(e.slow,time+seconds);e.slowRate=Math.max(e.slow>time&&e.slowRate?e.slowRate:0,rate)};
  // 육각 좌표 도구
  const ax=p=>({q:p.x-Math.floor(p.y/2),r:p.y}),off=({q,r})=>({x:q+Math.floor(r/2),y:r});
  const farPoint=(from,to,len=12)=>{const a=ax(from),b=ax(to),d=Math.max(1,distance(from,to)),m=Math.ceil(len/d);return off({q:a.q+(b.q-a.q)*m,r:a.r+(b.r-a.r)*m})};
  const lineHits=(from,to,group,len)=>castLine(from,farPoint(from,to),group).filter(e=>distance(from,e)<=len);
  const sides=(t,group)=>group.filter(e=>e!==t&&e.y===t.y&&Math.abs(e.x-t.x)===1);
  const xCells=c=>{const out=[];for(const i of [1,2,4,5]){const a=neighbors(c)[i],b=neighbors(a)[i];out.push(a,b)}return out};
  const atCells=(cells,group)=>group.filter(e=>cells.some(c=>c.x===e.x&&c.y===e.y));
  const knock=(u,e,cells)=>{
    if(e.ccImmune||e.unstoppable>time||e.inert)return;
    const from=point(e);
    for(let i=0;i<cells;i++){
      const next=neighbors(e).filter(p=>free(p,e)&&distance(p,u)>distance(e,u)).sort((a,b)=>distance(b,u)-distance(a,u))[0];
      if(!next)break;e.x=next.x;e.y=next.y;
    }
    moveEvent(e,from,'밀쳐내기');
  };
  const freeNear=(p,self)=>{
    if(free(p,self))return point(p);
    const cells=[];for(let y=0;y<2*depth;y++)for(let x=0;x<7;x++)if(free({x,y},self))cells.push({x,y});
    return cells.sort((a,b)=>distance(a,p)-distance(b,p))[0]??null;
  };

  // ── 기술 ──
  function cast(u,t,enemies,allies){
    if(u.id==='불비달마'||u.inert)return;
    const S=Math.min(3,u.star||1)-1,v=arr=>arr[S];
    const physical=physicalRole(u),K=physical?'physical':'magic';
    const base=bases[u.id];
    const g=physical?currentAttack(u)/(base.atk*adStar[S]):currentPower(u)/100; // 장비·버프 배율
    const AD=arr=>v(arr)/100*currentAttack(u),AP=arr=>v(arr)*currentPower(u)/100,F=arr=>v(arr)*g;
    let label=u.data.skill.split(' / ')[0];
    if(u.id==='큐레무'&&u.fused)label=u.fused==='white'?'콜드플레어':'프리즈볼트';
    if(u.id==='메로엣타')label=u.step?'엣노래 (스텝)':'엣노래';
    const foes=real(enemies).length?real(enemies):enemies;
    // 기술 첫 연출: 자기 자리에서 시작하는 기술은 자신을, 나머지는 대상을 향합니다.
    const selfStart={저리더프:label,뽀록나:label,스완나:label,곤율거니:label,슈바르고:'스마트혼 조준',엘풍:label,메더:label,암팰리스:label,비크티니:'V제네레이트 충전',
      테라키온:label,불카모스:label,코바르온:'성스러운칼 회전',랜드로스:label,메로엣타:u.step?'엣노래 (스텝)':label,케르디오:'신비의칼 충전',제브라이카:'방전 충전',드레디어:label,맘복치:null,
      큐레무:u.fused?undefined:label,게노세크트:null};
    const first=selfStart[u.id];
    const heroBoost=!!(u.crossReady&&!u.crossUsed),hx=heroBoost?{hero:true}:{};
    if(first)emit(u,label,u,'cast',{move:first});
    else if(first===undefined){if(heroBoost)emit(u,'·영웅의십자',u,'cast',{move:'영웅의십자'});emit(u,label,t,'cast',{move:label,...hx});}
    else emit(u,label,u,'cast',{move:'_'});
    const spent=u.pp;u.pp=0;u.manaLockUntil=time+1;emit(u,'PP 소비',u,'pp',{amount:-spent});u.casts+=1;
    if(has(u,'속임수주사위')&&(u.stacks.dice??0)<10){u.stacks.dice=(u.stacks.dice??0)+1;u.powerBuff+=.09}
    // 영웅의십자: 짝이 먼저 기술을 썼다면 이번 기술 강화
    const cross=u.crossReady&&!u.crossUsed;
    if(cross){u.crossUsed=true;u.crossReady=false}
    if(PARTNER[u.id])for(const x of living(all))if(x.id===PARTNER[u.id]&&!x.crossUsed)x.crossReady=true;
    const boost=1;
    const hit=(e,amount,kind=K,name=label)=>e&&e.hp>0?damage(u,e,amount*boost,kind,true,false,'',name):0;
    const stun=(e,s,kind='stun')=>{if(e&&e.hp>0&&!e.inert)control(u,e,s,time,kind)};
    const at=(e,name=label,extra={})=>emit(u,'·'+name,e,'cast',{move:name,to:point(e),...extra}); // '·' 이름은 글자 없이 연출만
    const swords=u.swordHero?(u.team.swords||0):0; // 성검사: 강화되는 기물 하나만
    switch(u.id){
      // 1코
      case '뽀록나':{
        const near=[...foes].sort((a,b)=>distance(a,u)-distance(b,u))[0]??t;
        u.taunt=time+2.5;slowAS(near,[.25,.30,.40][S],4);shieldUp(u,AP([260,340,450]),4,label);break}
      case '크리만':hit(t,AD([180,270,405]));knock(u,t,2);stun(t,1);break;
      case '비조도':{const cut=t.pp*.4;t.pp-=cut;emit(u,'PP 감소',t,'pp',{amount:-cut});hit(t,AD([160,240,360])+cut*F([3,4,6]));break}
      case '타격귀':if(t.shield>0){t.shield=0;emit(u,'보호막 파괴',t,'status',{status:'shield',amount:0})}hit(t,AD([200,300,450]));debuff(t,.30,0,4);break;
      case '염무왕':dash(u,t);hit(t,AD([220,330,500]));for(const e of around(foes,t,1))stun(e,[1,1.25,1.5][S],'airborne');break;
      case '어지리더':{ // 유턴: 초록 미사일 → 대상이 사거리보다 가까우면 물러남 → 가장 가까운 아군 근접 공격력 증가
        const dmg=AD([180,270,405]);
        projectile(u,t,label,K,.25,()=>{if(t.hp>0)hit(t,dmg)});
        if(distance(u,t)<u.range&&u.root<=time){
          const cells=[];for(let y=0;y<2*depth;y++)for(let x=0;x<7;x++){const p={x,y};if(distance(p,u)<=2&&free(p,u)&&distance(p,t)>distance(u,t)&&distance(p,t)<=u.range)cells.push(p)}
          const spot=cells.sort((a,b)=>distance(b,t)-distance(a,t)||distance(a,u)-distance(b,u))[0];
          if(spot){const from=point(u);u.x=spot.x;u.y=spot.y;moveEvent(u,from,'유턴')}
        }
        const mate=alliesOf(u).filter(a=>a!==u&&(bases[a.id]?.range??1)<=1).sort((a,b)=>distance(a,u)-distance(b,u))[0];
        if(mate){const f=v([20,25,35])/100;mate.attackBuff+=f;after(4,()=>{mate.attackBuff-=f});at(mate,'유턴 응원')}
        break}
      case '스완나':u.critUntil=time+4;u.speedBuff=[.20,.25,.35][S];u.buffEnd=time+4;break;
      case '맘박쥐':{const dmg=AP([165,250,370]),extra=AP([30,45,70]);projectile(u,t,label,K,.3,()=>{if(t.hp<=0)return;stun(t,[1.5,1.75,2][S]);hit(t,dmg)});u.hypno={uid:t.uid,until:time+5.3,amount:extra};break}
      case '전툴라':{const dmg=AP([260,390,585]);projectile(u,t,label,K,.3,()=>{if(t.hp<=0)return;hit(t,dmg);stun(t,1.5,'root')});break}
      case '드레디어':{
        const a=ax(u),b=ax(farPoint(u,t,8)),steps=6,dps=AP([115,170,250]);
        for(let i=1;i<=steps;i++)after(i*.5,()=>{
          if(u.hp<=0)return;
          const k=i/steps,c=off({q:Math.round(a.q+(b.q-a.q)*k*.75),r:Math.round(a.r+(b.r-a.r)*k*.75)});
          emit(u,'·꽃잎댄스',u,'cast',{move:label,to:c});
          for(const e of around(realFoes(u),c,1))hit(e,dps*.5);
        });
        break}
      // 2코
      case '탱탱겔':for(const e of around(foes,t,1)){hit(e,AP([140,210,320]));debuff(e,.20,0,4)}heal(u,u.maxHp*[.09,.11,.15][S],time,u,label);break;
      case '곤율거니':{
        const add=v([40,60,90]);u.armorBuff+=add;u.resBuff+=add;
        after(2,()=>{u.armorBuff-=add;u.resBuff-=add;if(u.hp<=0)return;const e=realFoes(u).sort((a,b)=>distance(a,u)-distance(b,u))[0];if(!e)return;at(e,'보복');hit(e,AD([140,210,310])+(u.maxHp-u.hp)*[.25,.32,.45][S])});
        break}
      case '슈바르고':{
        u.busy=time+.6;
        after(.6,()=>{if(u.hp<=0)return;const e=realFoes(u).sort((a,b)=>b.hp-a.hp)[0];if(!e)return;dash(u,e);at(e);hit(e,AD([150,225,340])+e.maxHp*[.08,.10,.14][S])});
        break}
      case '대검귀':hit(t,AD([180,270,405]));debuff(t,.40,0,5);dot(u,t,F([90,135,200])/10,10,'셸블레이드 출혈','physical');break;
      case '아케오스':{
        const near=foes.filter(e=>distance(e,u)<=2).sort((a,b)=>a.hp-b.hp)[0]??t;
        dash(u,near);const per=AD([60,90,130]),pure=F([15,20,30]);
        for(let i=0;i<4;i++)after(i*.15,()=>{
          if(u.hp<=0||near.hp<=0)return;
          at(near);hit(near,per);for(const e of around(realFoes(u),near,1))if(e!==near)hit(e,per*.4);
          if(u.hp>=u.maxHp*.5)damage(u,near,pure,'true',true,false,'애크러뱃 추가');
        });
        break}
      case '워글':{const dmg=AD([150,225,340]);hit(t,dmg,'true');for(const e of sides(t,foes))hit(e,dmg*.6,'true');break}
      case '노보청':{
        const dmg=AD([160,240,360]);
        projectile(u,t,label,K,.25,()=>hit(t,dmg));
        const other=shuffle(realFoes(u).filter(e=>e!==t))[0]??t;
        after(.35,()=>{if(u.hp>0)projectile(u,other,label,K,.25,()=>hit(other,dmg))});
        break}
      case '엘풍':{
        const rate=[.25,.35,.50][S];
        for(const a of [u,...alliesOf(u).filter(a=>a!==u&&a.y===u.y&&Math.abs(a.x-u.x)<=2)]){a.speedBuff=Math.max(a.buffEnd>time?a.speedBuff:0,rate);a.buffEnd=time+5}
        u.tailwind={until:time+5,amount:AP([50,75,110])};break}
      case '샹델라':for(const e of around(foes,t,1))hit(e,AP([215,320,480])*(e===t?1.5:1));break;
      case '메더':for(const e of around(foes,u,2)){hit(e,AP([200,300,440]));stun(e,.75,'root')}break;
      // 3코
      case '버랜지나':{
        const hits=lineHits(u,t,foes,8);let sum=0;
        for(const e of hits){hit(e,AD([160,240,380]));sum+=currentAttack(e)}
        shieldUp(u,sum*[1.5,2,3][S],4,label);break}
      case '늑골라':{
        u.ancientCast=true;
        for(const e of [...realFoes(u)].sort((a,b)=>distance(a,u)-distance(b,u)).slice(0,4)){projectile(u,e,label,K,.2,()=>{u.ancientCast=true;hit(e,AP([160,240,380]));u.ancientCast=false})}
        u.ancientCast=false;break}
      case '암팰리스':u.hp*=.85;shieldUp(u,u.maxHp*[.27,.32,.40][S],0,label);u.shellRate=[.40,.50,.70][S];break;
      case '저리더프':u.wildUntil=time+[4,4,5][S];u.wildRate=[65,95,150][S]/100;break; // 와일드볼트: 일반 공격이 세 번 튕김(attackLanded)
      case '액스라이즈':{const side=sides(t,foes),mult=side.length?1:1.4,dmg=AD([250,375,600]);hit(t,dmg*mult);for(const e of side)hit(e,dmg*.5);break}
      case '제브라이카':{
        const picks=shuffle(realFoes(u)).slice(0,3);
        for(const e of picks){at(e,'방전 낙뢰');hit(e,AP([180,270,420]),K,'방전 낙뢰')}
        after(.5,()=>{if(u.hp<=0)return;const low=picks.filter(e=>e.hp>0).sort((a,b)=>a.hp-b.hp)[0];if(!low)return;dash(u,low);hit(low,AP([220,330,520]),K,'방전 돌진')});
        break}
      case '샤로다':{
        const far=[...foes].sort((a,b)=>distance(b,u)-distance(a,u))[0]??t;
        const grow=1+.12*(u.stormCount||0);u.stormCount=(u.stormCount||0)+1;
        at(far);for(const e of lineHits(u,far,foes,10))hit(e,AP([300,450,700])*grow);break}
      case '비크티니':{
        u.busy=time+1;
        after(1,()=>{
          if(u.hp<=0)return;
          const add=v([20,30,50])/100;
          for(const a of [u,...sides(u,alliesOf(u))]){a.powerBuff+=add;after(4,()=>{a.powerBuff-=add})}
          const aim=t.hp>0?t:realFoes(u).sort((a,b)=>distance(a,u)-distance(b,u))[0];if(!aim)return;
          at(aim,'V제네레이트');for(const e of around(realFoes(u),aim,1))hit(e,AP([260,390,600]));
        });
        break}
      case '펜드라':{
        const total=AP([110,165,260]);
        for(const e of around(foes,t,1)){
          const old=e.dots.find(d=>d.owner===u&&d.key==='베놈쇼크 중독'&&d.remaining>0);
          if(old){damage(u,e,old.amount*old.remaining,'magic',true,false,'베놈쇼크 폭발');old.remaining=0}
          hit(e,AP([130,195,310]));
          e.dots=e.dots.filter(d=>d.remaining>0);dot(u,e,total/8,8,'베놈쇼크 중독','magic');
        }
        break}
      case '맘복치':{
        const centers=alliesOf(u).sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp).slice(0,2);
        for(const c of centers){
          at(c,label);
          for(const a of around(alliesOf(u),c,1))heal(a,AP([150,210,320]),time,u,label);
          for(const e of around(realFoes(u),c,1))hit(e,AP([100,150,230]));
        }
        break}
      // 4코
      case '너트령':{
        const total=AP([170,260,800]),steal=v([10,15,40]);
        for(const e of shuffle(realFoes(u)).slice(0,3)){
          at(e,label);
          const takeD=Math.min(steal,e.def),takeR=Math.min(steal,e.res);e.def-=takeD;e.res-=takeR;u.def+=takeD;u.res+=takeR;
          for(let i=1;i<=8;i++)after(i*.5,()=>{if(e.hp<=0||u.hp<=0)return;const got=damage(u,e,total/8,'magic',true,false,'씨뿌리기 흡수');if(got>0)heal(u,got,time,u,label)});
        }
        break}
      case '테라키온':u.closeCombat=4;u.closeBonus=AD([80,120,360]);u.closeWave=swords?3:2;u.closePp=swords?.5*swords:0;break;
      case '아이앤트':{
        stun(t,1);const healthy=t.hp>=t.maxHp*.5;hit(t,AD([280,420,1260]));
        if(healthy){const take=Math.min(30,t.pp);t.pp-=take;pp(u,take,time,'시저크로스',true)}
        else damage(u,t,F([150,225,700]),'true',true,false,'시저크로스 추가');
        break}
      case '비리디온':{
        for(const k of ['stun','root','slow','wound','weak','blind','burnUntil','air'])u[k]=0;u.dots=[];
        const ranges=[3,2,1];if(swords)ranges.push(1);
        ranges.forEach((range,i)=>after(i*.35,()=>{
          if(u.hp<=0)return;
          const e=realFoes(u).filter(x=>distance(x,u)<=range).sort((a,b)=>b.hp-a.hp)[0];if(!e)return;
          at(e);const got=hit(e,AD([260,390,1170]));if(swords&&got>0)heal(u,got*.2*swords,time,u,label);
        }));
        break}
      case '케르디오':{
        u.busy=time+.6;
        after(.6,()=>{
          if(u.hp<=0)return;const aim=t.hp>0?t:realFoes(u)[0];if(!aim)return;
          at(aim);const len=swords?4:3;
          for(const e of lineHits(u,aim,foesOf(u),len)){hit(e,AD([300,450,1350]));damage(u,e,e.maxHp*[.06,.08,.20][S],'true',true,false,'신비의칼 관통');if(swords)stun(e,1.5*swords)}
        });
        break}
      case '삼삼드래':for(const e of shuffle(realFoes(u)).slice(0,3)){projectile(u,e,label,K,.25,()=>{hit(e,AD([185,280,850]));stun(e,[1.5,1.75,4][S])})}break;
      case '에몽가':{
        const near=[...foes].sort((a,b)=>distance(a,u)-distance(b,u))[0]??t,home=point(u);
        u.invuln=Math.max(u.invuln||0,time+.5);dash(u,near);hit(near,AP([350,525,1600]));
        after(.3,()=>{if(u.hp<=0)return;const back=freeNear(home,u);if(back){const from=point(u);u.x=back.x;u.y=back.y;moveEvent(u,from,'볼트체인지 복귀')}});
        u.speedBuff=[.30,.40,1][S];u.buffEnd=time+4;break}
      case '불카모스':{
        const list=around(foes,u,3).sort((a,b)=>distance(a,u)-distance(b,u));
        list.forEach((e,i)=>after(distance(e,u)*.12,()=>hit(e,AP([380,570,1700])*Math.max(.4,1-.12*i))));break}
      case '심보러':{
        const add=v([15,20,50])/100;for(const a of alliesOf(u)){a.powerBuff+=add;after(6,()=>{a.powerBuff-=add})}
        const n=Math.min(9,alliesOf(u).length);projectile(u,t,label,K,.25,()=>hit(t,AP([165,240,700])*n));break}
      case '코바르온':{ // 성스러운칼: 주위 적에게 물리 피해 + 방어·특방을 5초 동안 빼앗음(성검사 강화 시 더 많이)
        const take=v([20,30,70])*(1+.5*swords);
        for(const e of around(foes,u,1)){
          hit(e,AD([140,210,630]),'physical','성스러운칼 회전');
          if(e.inert||e.hp<=0)continue;
          const d=Math.min(take,e.def),r=Math.min(take,e.res);e.def-=d;e.res-=r;u.def+=d;u.res+=r;
          after(5,()=>{e.def+=d;e.res+=r;u.def-=d;u.res-=r});
        }
        break}
      // 5코
      case '큐레무':{
        if(u.fused){ // 화이트·블랙큐레무: 레시라무·제크로무 기술의 강화판, 같은 X자 범위
          const zone=atCells([point(t),...xCells(t)],foesOf(u));
          for(const e of zone){
            if(u.fused==='white'){hit(e,AP([450,675,4000]),'magic');if(e.hp>0&&!e.inert&&!has(e,'클리어참')){e.weak=time+4;e.weakness=.25}}
            else{hit(e,AD([340,510,3000]),'physical');stun(e,1.5)}
          }
          break}
        for(const e of foes.filter(e=>e.x===u.x)){hit(e,AP([300,450,2700]));stun(e,2,'root')}
        shieldUp(u,u.maxHp*[.15,.20,.60][S],4,label);break}
      case '랜드로스':{
        for(const e of around(foes,u,2)){hit(e,AD([320,480,2900]));if(!e.inert&&e.hp>0&&!e.ccImmune&&!(e.unstoppable>time))stun(e,1,'airborne')}
        const clods=[4,4,8][S],per=AD([100,150,900]);
        for(let i=0;i<clods;i++)after(.4+i*.12,()=>{
          if(u.hp<=0)return;const e=shuffle(realFoes(u))[0];if(!e)return;
          at(e,'흙덩이');hit(e,per,K,'흙덩이');slowAS(e,.30,2);e.clodUntil=time+2;
        });
        break}
      case '메로엣타':{
        if(!u.step){
          for(const e of around(foes,u,2))hit(e,AP([360,540,3300]),'magic');
          const add=v([20,25,60])/100;for(const a of around(alliesOf(u),u,2)){a.powerBuff+=add;after(5,()=>{a.powerBuff-=add})}
        }else{
          const spot=[...realFoes(u)].sort((a,b)=>around(realFoes(u),b,1).length-around(realFoes(u),a,1).length)[0]??t;
          dash(u,spot);at(spot,'엣노래 내려찍기');for(const e of around(foes,spot,1))hit(e,v([360,540,3300])/100*currentAttack(u),'physical','엣노래 내려찍기');
          const rate=[.20,.25,.60][S];for(const a of around(alliesOf(u),u,2)){a.speedBuff=Math.max(a.buffEnd>time?a.speedBuff:0,rate);a.buffEnd=time+5}
        }
        u.step=!u.step;break}
      case '게노세크트':{
        // 적이 가장 많이 한 줄에 서는 자리(2칸 안 빈칸)로 고속이동
        const cells=[point(u)];for(let y=0;y<2*depth;y++)for(let x=0;x<7;x++)if(distance({x,y},u)<=2&&free({x,y},u))cells.push({x,y});
        let best={n:-1};
        for(const c of cells)for(const e of realFoes(u)){const n=lineHits(c,e,realFoes(u),10).length;if(n>best.n)best={n,c,e}}
        if(best.c&&(best.c.x!==u.x||best.c.y!==u.y)){const from=point(u);u.x=best.c.x;u.y=best.c.y;moveEvent(u,from,'고속이동')}
        const aim=best.e??t,cassette=u.cassette||0;
        u.unstoppable=Math.max(u.unstoppable||0,time+.5);
        emit(u,'·'+label,aim,'cast',{move:label,to:point(aim),cassette});
        for(const e of lineHits(u,aim,foesOf(u),10)){
          hit(e,AD([360,540,3300]));
          if(e.hp<=0||e.inert)continue;
          if(cassette===0)burn(u,e,.02,3);
          else if(cassette===1)debuff(e,.30,0,5);
          else{slowAS(e,.35,4);e.clodUntil=time+4}
        }
        u.cassette=(cassette+1)%3;u.maxPp=Math.max(10,u.baseMaxPp+[20,-20,0][u.cassette]);
        break}
      case '레시라무':
      case '제크로무':{
        const fire=u.id==='레시라무',cells=[point(t),...xCells(t)],targets=atCells(cells,foesOf(u));
        const power=fire?AP([560,840,5000]):AD([380,570,3400]),kind=fire?'magic':'physical';
        for(const e of targets){
          hit(e,power,kind);
          if(fire){if(e.hp>0&&!e.inert)burn(u,e,.02,3)}else stun(e,1);
        }
        // 영웅의십자: 맞은 자리에서 역화염/역번개가 솟아 같은 X자 범위를 다시 공격하고 띄움
        if(cross){
          const spot=point(t),name=fire?'역화염':'역번개';
          after(.35,()=>{
            if(u.hp<=0)return;
            emit(u,'·'+name,u,'cast',{move:name,to:spot});
            for(const e of atCells([spot,...xCells(spot)],foesOf(u))){hit(e,power*.5,kind,name);stun(e,1.5,'airborne')}
          });
        }
        break}
      default:hit(t,(physical?currentAttack(u):currentPower(u))*2);
    }
    // 전투술: 추가 특수 피해 + 그만큼 회복(체력 50% 이하면 2배)
    const tactics=traitOf(u,'전투술');
    if(tactics&&t.hp>0){
      const mult=u.hp<=u.maxHp*.5?2:1,got=damage(u,t,tier(tactics,75,130,210)*currentPower(u)/100*mult,'magic',true,false,'전투술');
      if(got>0)heal(u,got,time,u,'전투술');
    }
    // 숨기: 연막
    const hide=traitOf(u,'숨기');
    if(hide)smokeUp(u,hide);
  }
  function smokeUp(u,hide){u.smoke=time+tier(hide,2.5,3,3.5);u.smokeDr=tier(hide,.40,.55,.70);u.smokeCrit=tier(hide,.50,.80,1.10);emit(u,'·연막',u,'cast',{move:'연막'})}

  // 저주: 체력이 가장 높은 적들에게 6초 저주
  function curse(team){
    const n=team.bonus['저주'];if(!n)return;
    const src=real(living(team.units)).filter(x=>x.data.traits.includes('저주')).sort((a,b)=>currentPower(b)-currentPower(a))[0];
    if(!src)return;
    const dps=tier(n,20,32,50)*currentPower(src)/100,amp=tier(n,.08,.12,.16);
    for(const e of real(living(teams[1-src.side].units)).sort((a,b)=>b.hp-a.hp).slice(0,tier(n,2,3,4))){
      e.curseUntil=time+6;e.curseAmp=amp;dot(src,e,dps/2,12,'저주','magic');emit(src,'·저주 낙인',e,'cast',{move:'저주 낙인'});
    }
  }
  function kill(source,target){
    // 추억
    const memory=traitOf(target,'추억');
    if(memory&&source&&source!==target&&source.side!==target.side&&source.hp>0&&!source.inert){
      damage(target,source,target.maxHp*tier(memory,.25,.35,.45),'true',true,false,'추억');
      if(source.hp>0){source.wound=Math.max(source.wound,time+4);slowAS(source,.30,4);if(memory>=3)control(target,source,1.5,time,'stun')}
    }
    // 늑골라 원시의힘 처치: 영구 방어·특방 +2(최대 +30)
    if(source?.id==='늑골라'&&source.ancientCast&&source.side!==target.side){
      const add=Math.min(2,30-(source.ancient||0));
      if(add>0){source.ancient=(source.ancient||0)+add;source.def+=add;source.res+=add;emit(source,'원시의힘 성장',source,'status',{status:'grow',amount:add})}
    }
    // 물: 2.5초 뒤 별 1 낮춰 다시 나타남
    if(traitOf(target,'물')&&target.team.waterLeft>0&&!target.revived){
      target.team.waterLeft--;
      const piece={id:target.id,star:Math.max(1,(target.star||1)-1),items:[],stack:target.stackCount,ancient:target.ancient};
      const mult=1+tier(target.team.bonus['물'],.15,.25,.40,.60);
      target.reviveAt=time+2.5;
      after(2.5,()=>{
        const spot=freeNear(target,target);if(!spot)return;
        respawn(target,piece,mult);target.x=spot.x;target.y=spot.y;target.revived=true;
        setupUnit(target);target.fireNext=time+2.5;
      });
    }
  }

  return {
    setTime(t){time=t},
    cast,
    battleStart(){
      for(const u of all){
        u.fireNext=2.5;
        // 위협: 주위 2칸 포켓몬 수에 비례해 공격력·특수공격
        // 위협: 주위 1칸 포켓몬(적·아군) 1명당, 4명에서 최대
        const threat=traitOf(u,'위협');
        if(threat){const n=Math.min(4,real(living(all)).filter(x=>x!==u&&distance(x,u)<=1).length),f=n*tier(threat,.05,.08,.11);u.attackBuff+=f;u.powerBuff+=f}
        const fight=traitOf(u,'격투');if(fight){u.fightRate=tier(fight,.03,.045,.06,.08);u.fightStacks=0}
        // 숨기: 전투 시작 때도 연막
        const hide=traitOf(u,'숨기');if(hide&&!u.inert)smokeUp(u,hide);
      }
      for(const team of teams){curse(team);for(let s=8;s<40;s+=8)after(s,()=>curse(team))}
    },
    preAct(u,t){
      if(u.busy>time)return true;
      // 전기: 공격 대상을 바꿀 때(대상 사망 등) 항상 발동. 앞줄은 새 대상에게 돌진, 뒷줄은 번개. 같은 기물은 0.5초에 1번.
      const volt=traitOf(u,'전기');
      if(volt&&!u.inert){
        if(u.voltTarget&&u.voltTarget!==t.uid&&(u.voltSwitch||0)<=time&&u.stun<=time){
          u.voltSwitch=time+.5;
          if(u.front&&u.root<=time&&distance(u,t)>1)dash(u,t);else emit(u,'·전기 전환',t,'cast',{move:'전기 전환'});
          damage(u,t,tier(volt,60,130,250,400),'true',true,false,'전기 전환');
        }
        u.voltTarget=t.uid;
      }
      return false;
    },
    tickUnit(u,enemies,allies){
      refreshDebuffs(u);
      if(u.tree){ // 거대나무줄기 회복
        const n=u.team.bonus['풀'];
        if(n&&Math.round(time*10)%10===0)for(const a of around(real(living(u.team.units)),u,1))heal(a,a.maxHp*tier(n,.02,.03,.045,.065),time,u,'거대나무줄기');
        return;
      }
      const fire=traitOf(u,'불');
      if(fire&&time>=u.fireNext){u.fireNext+=2.5;const f=tier(fire,.03,.05,.08,.12);u.attackBuff+=f;u.powerBuff+=f;emit(u,'·불꽃 고조',u,'cast',{move:'불꽃 고조'})}
      if(u.shellRate&&u.shield<=0)u.shellRate=0;
      // 적응변화: 체력 60% 이하
      const adapt=traitOf(u,'적응변화');
      if(adapt&&!u.adapted&&u.hp<=u.maxHp*.6){
        u.adapted=true;const tk=u.taken||{};
        u.adKind=(tk.physical||0)>=(tk.magic||0)?'physical':'magic';u.adShield=u.maxHp*tier(adapt,.25,.35,.50);
        emit(u,'·적응변화',u,'status',{status:'shield',amount:Math.round(u.adShield),gain:Math.round(u.adShield)});emit(u,'·적응변화',u,'cast',{move:'적응변화'});
        const f=tier(adapt,.15,.25,.40);if(physicalRole(u))u.atk*=1+f;else u.ap*=1+f;
      }
      // 불비달마: 체력 50% 이하에서 달마모드 명상
      if(u.id==='불비달마'&&!u.zen&&u.hp<=u.maxHp*.5){
        u.zen=true;u.busy=time+2;emit(u,'명상',u,'cast',{move:'명상'});
        after(2,()=>{if(u.hp>0)heal(u,u.maxHp*[.25,.30,.40][Math.min(3,u.star)-1],time,u,'명상')});
      }
    },
    // 전기 앞줄: 사거리 안에 적이 없으면 돌진
    chase(u,t){
      const volt=traitOf(u,'전기');
      if(!volt||!u.front||(u.voltCd||0)>time||u.root>time)return false;
      u.voltCd=time+3;dash(u,t);damage(u,t,tier(volt,60,130,250,400),'true',true,false,'전기 돌진');u.cd=time+.3;return true;
    },
    moveDelay(u,base){
      let f=1+(u.moveRate||0)+(u.flyMove&&time<5?u.flyMove*(1-time/5):0);
      if(u.shellRate&&u.shield>0)f*=1.5;
      if(u.clodUntil>time)f*=.7;
      return base/f;
    },
    // 벌레: 일반 공격마다 PP 추가(기본 10의 20/35/50/70%)
    attackPp:u=>tier(traitOf(u,'벌레'),.2,.35,.5,.7),
    ampTerms:u=>u.fightStacks?[u.fightStacks*u.fightRate]:[],
    takenFactor(u,t){
      let f=1;
      if(t.curseUntil>time)f*=1+(t.curseAmp||0);
      if(t.smoke>time)f*=1-(t.smokeDr||0);
      const grass=t.data.traits.includes('풀')?t.team.bonus['풀']:0;
      if(grass&&t.team.units.some(x=>x.tree&&x.hp>0&&distance(x,t)<=1))f*=1-tier(grass,.15,.20,.30,.40);
      return f;
    },
    critTerms:u=>(u.nextCrit||u.critUntil>time)?[1]:[],
    critDamage:u=>u.smokeCrit&&u.smoke<=time?u.smokeCrit:0,
    attackAmount:(u,amount)=>amount+(u.nextCrit?u.nextBonus||0:0),
    cover(u,t,n,pre,kind){
      (t.taken??={})[kind]=(t.taken[kind]||0)+n;
      if(t.adShield>0&&kind===t.adKind){const a=Math.min(n,t.adShield);t.adShield-=a;n-=a}
      const shell=traitOf(t,'단단한외곽');
      if(shell){ // 단단한외곽: 최대 체력 25%를 잃을 때마다 주위 1칸 적에게 물리 피해
        t.shellAcc=(t.shellAcc||0)+n;const th=t.maxHp*.25;
        while(t.shellAcc>=th){t.shellAcc-=th;const dmg=tier(shell,80,120,170);after(.1,()=>{if(t.hp<=0)return;emit(t,'·단단한외곽',t,'cast',{move:'단단한외곽'});for(const e of around(real(living(teams[1-t.side].units)),t,1))damage(t,e,dmg,'physical',true,false,'단단한외곽')})}
      }
      return {n,pre};
    },
    afterImpact(source,target){if(target.hp<=0&&!target.inert)kill(source,target)},
    // 일반 공격 적중
    attackHitEarly(u,t){
      for(const x of [u,t])if(x.fightRate&&!x.inert&&(x.fightNext||0)<=time&&x.fightStacks<20){x.fightStacks++;x.fightNext=time+.5;if(x.fightStacks%10===0)emit(x,'·투지',x,'cast',{move:'투지'})}
      const watch=traitOf(u,'눈여겨보기');
      if(watch&&!u.marked&&!t.inert){u.marked=true;const f=tier(watch,.15,.22,.30);debuff(t,f,f,99);emit(u,'·눈여겨보기',t,'cast',{move:'눈여겨보기'})}
    },
    attackHitLate(u,t){
      if(u.nextCrit){u.nextCrit=false;u.nextBonus=0}
      if(u.smokeCrit&&u.smoke<=time)u.smokeCrit=0;
      if(u.hypno&&u.hypno.uid===t.uid&&u.hypno.until>time&&t.hp>0)u.bonusHit(t,u.hypno.amount,'true','최면술 추가');
      if(u.tailwind&&u.tailwind.until>time&&t.hp>0)u.bonusHit(t,u.tailwind.amount,'magic','순풍 추가');
      // 전기 뒷줄: 붙은 적에게 맞으면 2칸 물러남
      const volt=traitOf(t,'전기');
      if(volt&&!t.front&&t.hp>0&&distance(u,t)<=1&&(t.voltCd||0)<=time&&t.root<=time&&t.stun<=time){
        const cells=[];for(let y=0;y<2*depth;y++)for(let x=0;x<7;x++){const p={x,y};if(distance(p,t)<=2&&distance(p,t)>0&&free(p,t))cells.push(p)}
        const spot=cells.sort((a,b)=>distance(b,u)-distance(a,u)||distance(a,t)-distance(b,t))[0];
        if(spot&&distance(spot,u)>1){t.voltCd=time+3;const from=point(t);t.x=spot.x;t.y=spot.y;moveEvent(t,from,'전기 후퇴');damage(t,u,tier(volt,60,130,250,400),'true',true,false,'전기 후퇴')}
      }
    },
    attackLanded(u,t,amount,strikeTargets){
      // 불비달마: 4번째(달마모드 3번째) 공격마다 불꽃펀치
      if(u.id==='불비달마'){
        u.punches=(u.punches||0)+1;
        if(u.punches>=(u.zen?3:4)&&t.hp>0){
          u.punches=0;const S=Math.min(3,u.star)-1;
          emit(u,'불꽃펀치',t,'cast',{move:'불꽃펀치'});
          damage(u,t,[230,345,540][S]/100*currentAttack(u),'physical',true,false,'','불꽃펀치');
          const tactics=traitOf(u,'전투술');if(tactics&&t.hp>0){const got=damage(u,t,tier(tactics,75,130,210)*currentPower(u)/100*(u.hp<=u.maxHp*.5?2:1),'magic',true,false,'전투술');if(got>0)heal(u,got,time)}
        }
      }
      // 저리더프 와일드볼트: 일반 공격이 강력한 전기로 바뀌어 세 번 튕기며 추가 물리 피해
      if(u.wildUntil>time){
        const dmg=currentAttack(u)*u.wildRate,seen=new Set([t.uid]);let from=t;
        for(let i=0;i<3;i++){
          const next=realFoes(u).filter(e=>!seen.has(e.uid)&&distance(e,from)<=3).sort((a,b)=>distance(a,from)-distance(b,from))[0];
          if(!next)break;seen.add(next.uid);
          const src=from;after(.08*(i+1),()=>{if(u.hp<=0||next.hp<=0)return;emit(u,'·와일드볼트 연쇄',next,'cast',{move:'와일드볼트 연쇄',from:point(src),to:point(next)});u.bonusHit(next,dmg,'physical','와일드볼트')});
          from=next;
        }
      }
      // 삼삼드래 지속: 주위 적 2명에게도
      if(u.id==='삼삼드래')for(const e of around(realFoes(u),t,1).filter(e=>e!==t).slice(0,2))u.bonusHit(e,amount*[.35,.40,.70][Math.min(3,u.star)-1],'physical','악의파동 여파');
      // 테라키온 인파이트
      if(u.closeCombat>0){
        u.closeCombat--;u.bonusHit(t,u.closeBonus,'physical','인파이트');
        const behind=lineHits(u,t,realFoes(u),distance(u,t)+u.closeWave).filter(e=>e!==t&&distance(u,e)>distance(u,t));
        for(const e of behind)u.bonusHit(e,u.closeBonus*.5,'physical','인파이트 충격파');
        if(u.closePp)pp(u,10*u.closePp,time,'인파이트');
      }
    },
    skillHit(u,t){
      const light=traitOf(u,'흔들리는빛');
      if(light&&!t.inert&&t.hp>0)t.blind=Math.max(t.blind||0,time+tier(light,2.5,3,3.5));
    },
  };
}
