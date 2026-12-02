// 전투 규칙: 시너지 효과와 기물 기술. 넣지 않은 항목은 common/default-rules.mjs의 기본값(효과 없음,
// 기본 기술 = 대상 1.0P 단일 피해)이 쓰입니다. 4세대 예시는 seasons/gen4/battle-rules.mjs를 보세요.
const tier=(n,...values)=>values[n-1]||0;

export const rules={
  // 전투 시작 전 팀 보정. team.bonus[시너지] = 켜진 단계(0이면 꺼짐)
  setupTeam(team){
    const guard=tier(team.bonus['수호'],15,30);
    if(guard)for(const u of team.units){u.armorBuff+=guard;u.resBuff+=guard}
  },
  // 그 밖의 정적 규칙: roleOf(data), unitInit(u,base), powerBonus(u,base), fixedSpeed(u,base), speedFactor(u,time), formOf(u), bleedKeys
  battle,
};

// 전투 한 판마다 불립니다. api에는 엔진 도구가 들어 있습니다:
//   emit(기물,이름,대상,종류,추가) · after(초,함수) · damage(시전자,대상,피해,'physical'|'magic'|'true',기술?,확정치명?,추가피해이름,기술이름)
//   heal(기물,양,시각,준기물,이름) · pp(기물,양,시각,이유) · control(시전자,대상,초,시각,'stun'|'root'|'airborne') · dot(...) · burn(시전자,대상,비율,초)
//   projectile(시전자,대상,이름,종류,초,함수) · dash · free · teams · all · depth · rng · living · around · distance · cone · castLine · trait(기물,시너지)
//   currentAttack · currentPower · scaledSpellPower · spellFootprint · castReach · bases
function battle(api){
  const {emit,damage,burn,pp,living,around,trait,teams,currentAttack,currentPower,scaledSpellPower,castReach,distance,bases}=api;
  let time=0;
  // 기술: 기물마다 직접 쓰고 싶은 것만 넣으면 됩니다. 나머지는 기본 기술.
  function cast(u,t,enemies){
    const label=u.data.skill;
    emit(u,label,t,'cast',{move:label});
    const spent=u.pp;u.pp=0;u.manaLockUntil=time+1;emit(u,'PP 소비',u,'pp',{amount:-spent});u.casts+=1;
    const physical=u.data.role.startsWith('공격력'),kind=physical?'physical':'magic';
    const power=scaledSpellPower(u.id,u.star,physical,currentAttack(u),currentPower(u));
    switch(u.id){
      case '불씨 술사':for(const e of around(enemies,t,1))damage(u,e,power*.8,kind,true,false,'',label);break;
      default:damage(u,t,power,kind,true,false,'',label);
    }
    // 물: 기술을 쓰면 PP를 돌려받음
    const water=tier(trait(u,'물'),10,20,30);
    if(water)pp(u,water,time,'물 시너지',true);
  }
  return {
    setTime(t){time=t},
    cast,
    // 기술 적중 시: 불 시너지
    skillHit(u,t){const fire=tier(trait(u,'불'),.01,.02);if(fire)burn(u,t,fire,5)},
    // 그 밖의 시점(넣지 않으면 효과 없음):
    // battleStart() · afterImpact(source,target) · shieldBroken(target) · hitPp(target) · attackPp(u)
    // critTerms(u) · skillCrit(u) · critDamage(u) · ampTerms(u,t) · outFactor(u,t) · pierce(u)
    // guardTrack(t,raw) · cover(u,t,n,pre,kind,skill) · lifeSteal(u,itemPart) · afterDamage(u,t) · shred(u)
    // attackHitEarly(u,t) · attackHitLate(u,t) · hitTaken(t) · tickUnit(u,enemies,allies) · preAct(u,t,sorted,allies)
    // chase(u,t) · attackAmount(u,amount) · attackFactor(u) · attackKind(u) · attackLanded(...) · attackLandedLate(...)
  };
}
