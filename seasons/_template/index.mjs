// 새 시즌 템플릿. 이 폴더를 seasons/<새 id>/로 복사하고 내용을 바꾼 뒤 seasons/index.mjs에 등록하세요.
// 필수: units · traits · stats. 나머지는 빠지면 기본값으로 돌아갑니다.
import {unitRows, traits} from './units.mjs';
import {statRows} from './stats.mjs';
import * as skills from './skill-table.mjs';
import * as traitText from './trait-text.mjs';
import {rules} from './battle-rules.mjs';
import * as fx from './fx.mjs';

export default {
  title:'새 시즌 아레나',
  tag:'NEW',
  tagline:'새 세대 포켓몬으로 펼치는 4인 오토체스',
  fieldLabel:'NEW FIELD',
  lobbyMons:[['화염 기사',31,69],['바다 왕',69,53],['견습 방패',48,72]],
  featured:['견습 방패','불씨 술사','파도 술사','화염 기사','태양 용'],
  units:unitRows,
  traits,
  stats:statRows,
  skills,
  traitText,
  rules,
  fx,
  traitColors:{불:'#fc996e', 물:'#8cc4f0', 수호:'#c7b9a7'},
  // 선택 항목(4세대 예시 참고): evolutions, aiPower, adaptive, untrainableTraits, anchorTile, onUpgrade,
  // formSprites, previewTargets, traitIconAlias, arenaArt, items(공통 아이템 덮어쓰기)
};
