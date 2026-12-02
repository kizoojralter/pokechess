// 시즌 목록. 새 시즌을 만들면 seasons/<id>/ 폴더를 추가하고 여기에 한 줄 등록하세요.
// id는 폴더 이름과 같아야 합니다. 첫 번째 항목이 기본 시즌입니다.
export const SEASONS = [
  {id:'gen4', name:'4세대 · 신오', tag:'GEN IV'},
  {id:'gen5', name:'5세대 · 하나', tag:'GEN V'},
];
export const DEFAULT_SEASON = SEASONS[0].id;
