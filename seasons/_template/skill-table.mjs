// 기술 설명(기술 위력 P 기준 계산식)과 표시 계수.
export const skillProfiles = {
  '불씨 술사':'대상 반경 1칸에 0.80P.',
};
// [표시 계수, 피해 이름, 부가 효과 이름, [1/2/3성 부가 수치], 단위] — 표에 없는 기물은 1.0P 단일 피해로 표시됩니다.
export const spellRows = {
  '불씨 술사':[.80,'범위 피해'],
};
// 부가 수치가 회복량(HP)으로 보이는 기물
export const healingUtility = [];
