// 기물 목록. 상점에는 form이 없는 행만 나옵니다.
// id: 고유 이름(그림 파일 assets/<id>.png와 같음) · cost: 1~5 · traits: 시너지 이름 목록
// role: '<공격력|특수공격> <탱커|전사|마법사|원딜|암살자>' — 피해 종류와 대상 선택·PP 규칙이 여기서 정해집니다.
// skill: 기술 이름(이펙트·기술 설명과 연결) · description: 도감에 보이는 설명 · dex: 도감 번호(진화 그림에 사용)
// 코스트마다 최소 1종은 있어야 상점이 돌아갑니다. 실제 시즌은 코스트별 5~13종 정도가 적당합니다.
export const unitRows = [
  {id:'견습 방패', name:'견습 방패', cost:1, traits:['수호','물'], role:'특수공격 탱커', skill:'물의 장벽', description:'대상에게 피해를 줍니다.', dex:1},
  {id:'견습 검사', name:'견습 검사', cost:1, traits:['불'], role:'공격력 전사', skill:'불꽃 베기', description:'대상에게 피해를 줍니다.', dex:2},
  {id:'물방울 궁수', name:'물방울 궁수', cost:2, traits:['물'], role:'공격력 원딜', skill:'물대포', description:'대상에게 피해를 줍니다.', dex:3},
  {id:'불씨 술사', name:'불씨 술사', cost:2, traits:['불'], role:'특수공격 마법사', skill:'불꽃세례', description:'대상 주변에 피해를 줍니다.', dex:4},
  {id:'바위 수호자', name:'바위 수호자', cost:3, traits:['수호'], role:'공격력 탱커', skill:'단단해지기', description:'대상에게 피해를 줍니다.', dex:5},
  {id:'파도 술사', name:'파도 술사', cost:3, traits:['물'], role:'특수공격 마법사', skill:'파도타기', description:'대상에게 피해를 줍니다.', dex:6},
  {id:'화염 기사', name:'화염 기사', cost:4, traits:['불','수호'], role:'공격력 전사', skill:'화염 돌진', description:'대상에게 피해를 줍니다.', dex:7},
  {id:'심해 현자', name:'심해 현자', cost:4, traits:['물'], role:'특수공격 원딜', skill:'하이드로펌프', description:'대상에게 피해를 줍니다.', dex:8},
  {id:'태양 용', name:'태양 용', cost:5, traits:['불'], role:'특수공격 마법사', skill:'오버히트', description:'대상에게 큰 피해를 줍니다.', dex:9},
  {id:'바다 왕', name:'바다 왕', cost:5, traits:['물','수호'], role:'공격력 탱커', skill:'해일', description:'대상에게 피해를 줍니다.', dex:10},
];

// 시너지: thresholds = 단계별 필요 인원. 효과는 battle-rules.mjs, 설명 문구는 trait-text.mjs에 넣습니다.
export const traits = [
  {name:'불', description:'불 기물의 기술이 적을 불태웁니다.', thresholds:[2,4]},
  {name:'물', description:'물 기물이 기술을 쓰면 PP를 돌려받습니다.', thresholds:[2,4,6]},
  {name:'수호', description:'아군 전체가 방어를 얻습니다.', thresholds:[2,3]},
];
