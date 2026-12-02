// 4세대 · 신오 시즌. 이 파일이 시즌 하나의 모든 내용을 엔진에 넘겨줍니다.
import {unitRows, traits} from './units.mjs';
import {statRows} from './stats.mjs';
import * as skills from './skill-table.mjs';
import {evolutions} from './evolution.mjs';
import {unitPower} from './ai-power.mjs';
import * as traitText from './trait-text.mjs';
import {rules} from './battle-rules.mjs';
import * as fx from './fx.mjs';
import {anchorTile, onUpgrade} from './game-rules.mjs';

export default {
  // 화면 문구
  title:'신오 배틀 아레나',
  tag:'GEN IV',
  tagline:'4세대 포켓몬으로 펼치는 4인 오토체스',
  fieldLabel:'SINNOH FIELD',
  lobbyMons:[['렌트라',31,69],['루카리오',69,53],['토대부기',48,72]],
  featured:['토대부기','초염몽','엠페르트','렌트라','한카리아스'],
  // 내용
  units:unitRows,
  traits,
  stats:statRows,
  skills,
  evolutions,
  aiPower:unitPower,
  traitText,
  rules,
  fx,
  anchorTile,
  onUpgrade,
  // 폼별 그림(assets/forms/<이름>.png): '기물:폼' → 파일 이름
  formSprites:{'기라티나:오리진폼':'기라티나-오리진','쉐이미:스카이폼':'쉐이미-스카이'},
  // 기술 미리보기에서 맞는 상대 3명
  previewTargets:['바리톱스','비버통','토대부기'],
  // 시너지 카드 색 / 시너지 아이콘 파일 이름이 다른 경우
  traitColors:{풀:'#9ed496',불꽃:'#fc996e',전기:'#e8cb70',강철:'#99c5d0',노말:'#c7b9a7',악:'#a19bb5',고스트:'#bc9bd0',땅:'#c5a278',얼음:'#98d6da',드래곤:'#a4a4e2'},
  traitIconAlias:{부서트리기:'물어뜯기'},
  // 로비 배경 그림
  arenaArt:'assets/sinnoh-arena.png',
  // 이브이: 보드에서 가장 많이 활성화된 시너지에 맞춰 폼이 바뀌는 기물
  adaptive:{base:'이브이', forms:[['리피아','풀'],['글레이시아','얼음']]},
  // 증강 '시너지 강화'로 올릴 수 없는 시너지
  untrainableTraits:['깨어진세계','영원한화원'],
};
