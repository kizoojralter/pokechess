// 4세대 전투 규칙: 시너지 효과, 기물 기술, 기물 고유 능력.
// 엔진(combat.mjs)은 시즌 내용을 모르고, 정해진 시점마다 아래 함수들을 부릅니다.
// - 정적 규칙(rules.*): 전투 전 기물·팀 준비, 능력치 계산에 끼어드는 값
// - 전투 규칙(rules.battle(api)): 전투 한 판마다 만들어지며, api의 도구(피해·회복·제어·투사체·예약 등)를 씁니다.
// 엔진이 부르는 시점과 반환값은 seasons/_template/battle-rules.mjs에 정리되어 있습니다.
const tier=(n,...values)=>values[n-1]||0;
const has=(u,item)=>u.items.includes(item);

export const rules={
  // 역할: 기본은 역할 문자열의 마지막 단어(탱커/전사/마법사/원딜/암살자). 아르세우스는 기본 공격 없이 PP가 차는 '전문가'.
  roleOf:data=>data.id==='아르세우스'?'전문가':data.role.split(' ').at(-1),
  // 기물 생성 직후(아이템 능력치 적용 뒤)
  unitInit(u,base){
    if(u.id==='글레이시아'){u.ap*=1+(u.speed-base.speed);u.speed=base.speed}
    if(u.id==='아르세우스'){u.ccImmune=true;u.ignoreTaunt=true}
    if(u.id==='기라티나')u.lurks=true;
  },
  // 팀 시너지 단계가 정해진 뒤, 전투 시작 전 능력치 보정
  setupTeam(team){
    // 베이비친구: every star level of every deployed baby friend makes all of them stronger.
    const babyStars=team.units.filter(x=>x.data.traits.includes('베이비친구')).reduce((n,x)=>n+x.star,0);
    for(const u of team.units){
      const normal=u.data.traits.includes('노말')?team.bonus['노말']:0;
      if(normal){u.speed*=1.10;if(normal>=2){u.atk*=1.12;u.ap*=1.12}if(normal>=3)u.maxPp=Math.max(30,Math.round(u.maxPp*.9));if(normal>=4)u.stacks.normalDamage=.15}
      const baby=u.data.traits.includes('베이비친구')?team.bonus['베이비친구']:0;
      if(baby){const f=babyStars*tier(baby,.034,.036,.038);u.maxHp*=1+f;u.hp*=1+f;u.atk*=1+f;u.ap*=1+f;u.stacks.babyBonus=f}
      if(team.bonus['응고'])u.armorBuff+=tier(team.bonus['응고'],7,13,22)*(u.data.traits.includes('응고')?2:1);
    }
    const grass=team.units.find(u=>u.data.traits.includes('풀') && u.pos===3);
    if(grass && team.bonus['풀']){
      const fraction=tier(team.bonus['풀'],.09,.13,.19,.26);
      const add=Object.fromEntries(['maxHp','atk','ap','def','res','speed'].map(k=>[k,grass[k]*fraction]));
      for(const u of team.units.filter(x=>x.data.traits.includes('풀'))){for(const k in add)u[k]+=add[k];u.hp+=add.maxHp;u.grassBlessed=true}
    }
  },
  // 특수공격 배율에 더해지는 값
  powerBonus:(u,base)=>u.id==='글레이시아'?Math.max(0,u.speed-base.speed)+(has(u,'주눅구슬')&&u.hp<=u.maxHp*.5?.35:0):0,
  // 공격 속도를 고정하는 기물(없으면 undefined)
  fixedSpeed:(u,base)=>u.id==='글레이시아'?base.speed:undefined,
  // 공격 속도에 마지막으로 곱해지는 값
  speedFactor:(u,time)=>u.id==='한카리아스'&&u.buffEnd<=time&&time<u.buffEnd+2?.65:1,
  // 화면에 보여 줄 폼 이름(기라티나 오리진폼, 쉐이미 스카이/랜드폼)
  formOf:u=>u.stacks.origin?'오리진폼':u.id==='쉐이미'?(u.pos<14?'스카이폼':'랜드폼'):null,
  // '출혈' 상태로 표시할 지속 피해 이름
  bleedKeys:['상처'],
  battle,
};

function battle(api){
  const {emit,after,damage,applyHit,impact,projectile,dash,free,moveEvent,teams,all,depth,rng,burn,
    control,dot,stacks,heal,pp,living,around,distance,cone,castLine,neighbors,point,trait,
    currentAttack,currentPower,spellFootprint,castReach,bases,scaledSpellPower}=api;
  let time=0;
  function mirrorBurst(u,power){const foes=living(teams[1-u.side].units);for(let i=foes.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[foes[i],foes[j]]=[foes[j],foes[i]]}foes.slice(0,3).forEach((e,k)=>projectile(u,e,'미러코트','magic',.15+k*.08,()=>{if(e.hp<=0)return;damage(u,e,power*.6,'magic',true,false,'','미러코트');control(u,e,.75,time,'airborne')}))}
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
      case '마그마번':u.channelTarget=t;u.channelHp=u.hp;u.channelMove='화염방사';single(.72);break;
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
  function battleStart(){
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
  }
  return {
    setTime(t){time=t},
    cast,battleStart,
    // 보호막이 깨졌을 때(유크시 미러코트)
    shieldBroken(target){if(target.mirror){const m=target.mirror;target.mirror=null;mirrorBurst(target,m.power)}},
    // 피해를 받은 직후(쓰러짐 처리 뒤, 아이템 반응 전)
    afterImpact(source,target){
      if(target.hp<=0&&target.id==='유크시'&&!target.team.mystic){target.team.mystic=true; // 신비의힘: once per team, however many 유크시
        for(const e of living(teams[1-target.side].units)){for(const k of ['atk','ap','def','res'])e[k]*=.9;e.speed*=.9;}emit(target,'신비의힘',target,'cast',{move:'신비의힘'})}
      if(trait(target,'방벽') && target.hp>0 && target.hp<=target.maxHp*.6 && !target.stacks.bastion){const gain=target.maxHp*tier(trait(target,'방벽'),.14,.21,.30);target.shield+=gain;target.lastGain=gain;if(has(target,'구근'))target.bulbUntil=time+6;target.armorBuff+=18;target.resBuff+=18;target.stacks.bastion=1;emit(target,'방벽',target,'status',{status:'shield',amount:target.shield,gain:Math.round(target.lastGain)})}
    },
    // 피격 PP 보너스 비율(아이템 보너스 앞에 더해짐) / 공격 PP 보너스 비율
    hitPp:target=>target.front?tier(trait(target,'강철'),.2,.35,.5,.75):0,
    attackPp:u=>u.front?0:tier(trait(u,'강철'),.2,.35,.5,.75),
    // 치명타 확률에 차례로 더해지는 값들 / 기술 치명타 허용 개수 / 치명타 피해 추가
    critTerms:u=>[tier(trait(u,'악'),.15,.3),tier(trait(u,'약점강타'),.5,.7,1.1)*Math.max(0,1-time/12)],
    skillCrit:u=>trait(u,'악')?1:0,
    critDamage:u=>tier(trait(u,'악'),.25,.4),
    // 피해 증폭에 차례로 더해지는 값들 / 곱해지는 값 / 기술 관통 비율
    ampTerms:(u,t)=>[tier(trait(u,'왜곡'),.06,.11,.16)*distance(u,t),(u.stacks.normalDamage??0)],
    outFactor:(u,t)=>u.id==='다크라이'&&(t.stun>time||t.root>time||t.slow>time||teams[1-t.side].units.some(e=>e.hp>0&&e.taunt>time&&distance(t,e)<=2))?1.25:1,
    pierce:u=>tier(trait(u,'드래곤'),.18,.3,.5),
    // 방어 태세 중 받은 피해 기록 / 주변 아군 피해 분담 → {n,pre}
    guardTrack(t,raw){if(t.id==='바리톱스'&&t.guard>time)t.stacks.absorbed=(t.stacks.absorbed??0)+raw},
    cover(u,t,n,pre,kind,skill){
      const cover=t.team.units.find(a=>a!==t&&a.hp>0&&a.id==='바리톱스'&&a.guard>time&&distance(a,t)<=1);
      if(cover){const absorbed=n*.32;impact(u,cover,absorbed,'메탈버스트 보호',kind,false,skill,'',pre*.32);pre*=.68;cover.stacks.absorbed=(cover.stacks.absorbed??0)+absorbed;n-=absorbed}
      return {n,pre};
    },
    // 흡혈 비율(itemPart = 아이템 흡혈)
    lifeSteal:(u,itemPart)=>tier(trait(u,'야수'),.1,.18,.25)+itemPart+(u.id==='한카리아스'&&u.buffEnd>time?.22:0),
    // 기본 피해 처리 뒤(추가 피해 이름이 없는 타격만)
    afterDamage(u,t){const beast=trait(u,'야수');if(beast && t.hp>0 && t.hp<=t.maxHp*.28){const extra=u.bonusHit(t,currentAttack(u)*.12,'physical','야수');heal(u,extra,time)}},
    // 방어·특방 감소 비율
    shred:u=>tier(trait(u,'날카로움'),.12,.3,.4),
    // 기본 공격 적중(아이템 효과 앞 / 뒤), 기술 적중, 피격된 쪽
    attackHitEarly(u,t){const bite=trait(u,'부서트리기');if(bite){t.wound=Math.max(t.wound,time+4);if(!has(t,'클리어참')&&!has(t,'통굽부츠')){t.slow=Math.max(t.slow,time+4);t.slowRate=Math.max(t.slow>time?t.slowRate??0:0,tier(bite,.25,.4))}}},
    attackHitLate(u,t){if(trait(u,'악몽')&&!has(t,'클리어참')&&!t.stacks.nightmare){t.maxPp*=trait(u,'악몽')===2?1.45:1.25;t.stacks.nightmare=1}},
    skillHit(u,t){
      if(trait(u,'불꽃')){burn(u,t,tier(trait(u,'불꽃'),.01,.015,.022),5);if(!has(t,'클리어참')){t.weak=time+3;t.weakness=tier(trait(u,'불꽃'),.21,.37,.53)}}
      if(trait(u,'상처'))dot(u,t,u.ap*tier(trait(u,'상처'),.12,.19,.30),5,'상처');
    },
    hitTaken(t){if(t.team.bonus['응고']&&(t.stacks.coag??0)<20){stacks(t,'coag');t.armorBuff+=tier(t.team.bonus['응고'],1,2,3)*(trait(t,'응고')?2:1)}},
    // 매 틱 기물마다(지속 피해 처리 뒤, 행동 전)
    tickUnit(u,enemies,allies){
      if(u.team.bonus['얼음'] && time>=7 && !u.team.hail){u.team.hail=true;const ice=u.team.units.find(p=>trait(p,'얼음'));emit(ice,'싸라기눈',null,'cast',{move:'싸라기눈',to:{x:3,y:u.side?depth+depth/2-.5:depth/2-.5}});enemies.forEach(e=>damage(ice,e,tier(u.team.bonus['얼음'],200,320),'magic',true,false,'','싸라기눈'));allies.forEach(a=>{const v=tier(u.team.bonus['얼음'],17,28);a.armorBuff+=v;a.resBuff+=v*(trait(a,'얼음')?2:1)});}
    },
    // 대상 선택 뒤 일반 행동 전에 먼저 할 행동(했으면 true)
    preAct(u,t,sorted,allies){if(u.id==='기라티나'&&u.hp<=u.maxHp*.5&&!u.stacks.origin){cast(u,t,sorted,allies);return true}return false},
    // 사거리 밖일 때 이동 대신 할 행동(했으면 true)
    chase(u,t){if(u.id==='루카리오'){dash(u,t);emit(u,'코멧펀치',t,'cast');if(distance(u,t)<=1)damage(u,t,currentAttack(u)*.90,'physical',true,false,'','코멧펀치');return true}return false},
    // 기본 공격: 피해량 / 배율 / 피해 종류 / 적중 직후 / 적중 후반(아이템 효과 뒤)
    attackAmount(u,amount){
      if(u.id==='글레이시아')amount=currentPower(u)*u.spell.utility/100;
      if((u.id==='리피아'||u.id==='한카리아스')&&u.buffEnd>time)amount=u.empoweredPower;
      return amount;
    },
    attackFactor:u=>u.id==='리피아'&&u.buffEnd>time?.45:1,
    attackKind:u=>u.id==='글레이시아'?'magic':'physical',
    attackLanded(u,t,amount,strikeTargets){
      if(u.id==='리피아'&&u.buffEnd>time){for(const e of strikeTargets([t]))for(let i=1;i<=2;i++)projectile(u,e,'잎날','physical',i*.1,()=>damage(u,e,amount*.275,'physical',true,false,'','리프블레이드'))}
    },
    attackLandedLate(u,t,amount,sorted,strikeTargets){
      if(u.id==='로토무')damage(u,t,currentPower(u)*u.spell.utility/100,'magic',true);
      if(u.id==='펄기아')damage(u,t,[25,38,130][u.star-1]*currentPower(u)/100,'true',true,false,'','아공간 일격');
      if(u.id==='찌르호크'&&u.buffEnd>time)damage(u,t,u.empoweredPower,'physical',true,false,'','전광석화');
      if(u.nextAttack){for(const e of strikeTargets([t]))damage(u,e,u.nextAttack,'magic',true,false,'','독찌르기');u.nextAttack=0}
      if(u.id==='스컹탱크'&&u.buffEnd>time)for(const e of strikeTargets([t]))dot(u,e,u.empoweredPower*(1+.2*(stacks(e,'poison'+u.uid,5)-1))/4,4,'독가스');
      if(u.id==='한카리아스'&&u.buffEnd>time)emit(u,'역린 베기',t,'cast',{move:'역린 베기'});
      if(u.id==='한카리아스'&&u.buffEnd>time)for(const e of strikeTargets(cone(u,t,sorted,2)).filter(e=>e!==t))damage(u,e,amount*.65,'physical',false,false,'','역린');
    },
  };
}
