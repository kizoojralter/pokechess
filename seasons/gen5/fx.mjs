// 5세대 기술 이펙트 설정. 그림은 공통 이펙트 라이브러리(move-fx.js)에서 이름으로 찾고, 없으면 단계·팔레트 기본 그림을 씁니다.
// 기술 이름: [이펙트 단계(=코스트 1~5), 팔레트]
export const specs = {
  '분노가루':[1,'seed'], '드래곤테일':[1,'cosmic'], '탁쳐서떨구기':[1,'body'], '깨트리기':[1,'body'], '히트스탬프':[1,'flame'],
  '고속이동':[1,'air'], '제비반환':[1,'air'], '최면술':[1,'mind'], '일렉트릭네트':[1,'volt'], '꽃잎댄스':[1,'bloom'],
  '물놀이':[2,'water'], '보복':[2,'dark'], '스마트혼':[2,'steel'], '셸블레이드':[2,'water'], '애크러뱃':[2,'air'],
  '브레이브버드':[2,'air'], '돌떨구기':[2,'earth'], '순풍':[2,'air'], '매지컬플레임':[2,'flame'], '방전':[2,'volt'],
  '속임수':[3,'dark'], '원시의힘':[3,'earth'], '껍질깨기':[3,'earth'], '와일드볼트':[3,'volt'], '드래곤크루':[3,'cosmic'],
  '불꽃펀치':[3,'flame'], '명상':[3,'mind'], '방전 낙뢰':[3,'volt'], '방전 돌진':[3,'volt'], '리프스톰':[3,'leaf'], 'V제네레이트':[3,'flame'],
  '베놈쇼크':[3,'toxic'], '치유파동':[3,'heal'],
  '씨뿌리기':[4,'seed'], '인파이트':[4,'body'], '시저크로스':[4,'toxic'], '리프블레이드':[4,'leaf'], '신비의칼':[4,'water'],
  '악의파동':[4,'dark'], '볼트체인지':[4,'volt'], '불꽃춤':[4,'flame'], '어시스트파워':[4,'mind'], '성스러운칼 회전':[4,'steel'], '성스러운칼 검기':[4,'steel'],
  '얼다바람':[5,'frost'], '콜드플레어':[5,'frost'], '프리즈볼트':[5,'frost'], '지진':[5,'earth'], '흙덩이':[5,'earth'],
  '엣노래':[5,'mind'], '엣노래 (스텝)':[5,'body'], '엣노래 내려찍기':[5,'body'], '테크노버스터':[5,'hyper'],
  '크로스플레임':[5,'flame'], '크로스썬더':[5,'volt'],
  // 시너지·고유 효과
  '단단한외곽':[2,'steel'], '부활':[2,'water'], '연막':[2,'dark'],
};
export const alias = {};
export const enemySide = [];
export const onLine = ['속임수','리프스톰','신비의칼','성스러운칼 검기','테크노버스터'];
export const cones = {};
export const disks = {'방전':2,'물놀이':1,'매지컬플레임':1,'V제네레이트':1,'베놈쇼크':1,'치유파동':1,'히트스탬프':1,'꽃잎댄스':1,
  '불꽃춤':3,'성스러운칼 회전':1,'지진':2,'엣노래':2,'엣노래 내려찍기':1,'크로스플레임':2,'크로스썬더':2,'단단한외곽':1};
export const material = {불:'flame',풀:'leaf',물:'water',전기:'volt',비행:'air',벌레:'toxic',격투:'body',드래곤:'cosmic'};
export const rowMoves = {};
export const cycleDisks = {};
export const fieldMoves = [];
export const special = {};
export const zoneHold = {'꽃잎댄스':.5};
export const streams = ['브레이브버드'];
export const attackFx = {};
export const moveLift = {};
export const quietCasts = ['부활'];
export const quietTicks = ['저주'];
export const healStyles = {};
