// 기술 이펙트 설정. 그림은 공통 이펙트 라이브러리(move-fx.js)에서 기술 이름으로 찾습니다.
// 같은 이름이 라이브러리에 있으면 그 그림을, 없으면 단계·팔레트에 맞춘 기본 그림을 씁니다.
// 팔레트: leaf seed flame volt frost water ghost dark mind earth steel toxic body air cosmic space sun gold rage time hyper heal bloom
export const specs = {
  '물의 장벽':[1,'water'], '불꽃 베기':[1,'flame'], '물대포':[2,'water'], '불꽃세례':[2,'flame'], '단단해지기':[3,'earth'],
  '파도타기':[3,'water'], '화염 돌진':[4,'flame'], '하이드로펌프':[4,'water'], '오버히트':[5,'hyper'], '해일':[5,'water'],
};
export const disks = {'불꽃세례':1};           // 원형 범위(반경 칸)
export const cones = {};                       // 부채꼴 범위
export const onLine = [];                      // 직선
export const material = {불:'flame', 물:'water', 수호:'steel'}; // 시너지 → 기본 공격 색
