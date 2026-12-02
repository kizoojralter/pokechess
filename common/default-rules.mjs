// 기본 전투 규칙. 시즌의 rules가 빠뜨린 항목은 여기 값이 쓰입니다(아무 효과 없음 + 기본 단일 대상 기술).
// 새 시즌은 데이터만 넣어도 돌아가고, 시너지·기술을 하나씩 채워 가면 됩니다.
const has=(u,item)=>u.items.includes(item);

export const defaultRules={
  roleOf:data=>data.role.split(' ').at(-1),
  unitInit(){},
  setupTeam(){},
  powerBonus:()=>0,
  fixedSpeed:()=>undefined,
  speedFactor:()=>1,
  formOf:()=>null,
  bleedKeys:[],
};

export function defaultBattle(api){
  const {emit,damage,teams,stacks,living,distance,currentAttack,currentPower,spellFootprint,castReach,bases,scaledSpellPower}=api;
  let time=0;
  // 기본 기술: 현재 대상에게 1.0P 단일 피해(기물 능력치의 shape/radius가 있으면 그 범위).
  function cast(u,t,enemies){
    const label=u.data.skill.split(' / ')[0];
    const candidates=bases[u.id].spellRange?enemies.filter(e=>distance(u,e)<=castReach(u)):enemies;
    if(!candidates.length)return;
    emit(u,label,t,'cast',{move:label});
    const spent=u.pp;u.pp=0;u.manaLockUntil=time+1;emit(u,'PP 소비',u,'pp',{amount:-spent});u.casts+=1;
    const physical=u.data.role.startsWith('공격력');
    const power=scaledSpellPower(u.id,u.star,physical,currentAttack(u),currentPower(u));
    if(has(u,'속임수주사위')&&(u.stacks.dice??0)<10){stacks(u,'dice');u.powerBuff+=.09}
    const config=bases[u.id],custom=config.shape&&config.shape!=='native';
    const targets=custom?spellFootprint(config.shape,config.radius,u,t,living(teams[1-u.side].units)):[t];
    for(const e of targets)damage(u,e,power,physical?'physical':'magic',true,false,'',label);
  }
  return {
    setTime(t){time=t},
    cast,
    battleStart(){},
    shieldBroken(){},
    afterImpact(){},
    hitPp:()=>0, attackPp:()=>0,
    critTerms:()=>[], skillCrit:()=>0, critDamage:()=>0,
    ampTerms:()=>[], outFactor:()=>1, takenFactor:()=>1, pierce:()=>0,
    moveDelay:(u,base)=>base,
    guardTrack(){}, cover:(u,t,n,pre)=>({n,pre}),
    lifeSteal:(u,itemPart)=>itemPart,
    afterDamage(){}, shred:()=>0,
    attackHitEarly(){}, attackHitLate(){}, skillHit(){}, hitTaken(){},
    tickUnit(){}, preAct:()=>false, chase:()=>false,
    attackAmount:(u,amount)=>amount, attackFactor:()=>1, attackKind:()=>'physical',
    attackLanded(){}, attackLandedLate(){},
  };
}
