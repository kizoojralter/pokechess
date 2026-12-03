// 5세대 · 하나 시즌. 이 파일이 시즌 하나의 모든 내용을 엔진에 넘겨줍니다.
import {unitRows, traits} from './units.mjs';
import {statRows} from './stats.mjs';
import * as skills from './skill-table.mjs';
import {evolutions} from './evolution.mjs';
import {unitPower} from './ai-power.mjs';
import * as traitText from './trait-text.mjs';
import {rules} from './battle-rules.mjs';
import * as fx from './fx.mjs';
import {uniqueTraits} from './unique.mjs';
import {decorateBoard, afterCombat, traitStatus, syncPlayer} from './game-rules.mjs';

export default {
  title:'하나 배틀 아레나',
  tag:'GEN V',
  tagline:'5세대 포켓몬으로 펼치는 4인 오토체스',
  fieldLabel:'UNOVA FIELD',
  lobbyMons:[['제크로무',31,69],['레시라무',69,53],['샤로다',48,72]],
  featured:['샤로다','염무왕','대검귀','레시라무','제크로무'],
  units:unitRows,
  traits,
  stats:statRows,
  skills,
  evolutions,
  aiPower:unitPower,
  traitText,
  rules,
  fx,
  decorateBoard,
  afterCombat,
  traitStatus,
  uniqueTraits,
  syncPlayer,
  formSprites:{'큐레무:화이트큐레무':'화이트큐레무','큐레무:블랙큐레무':'블랙큐레무','불비달마:달마모드':'불비달마-달마모드','메로엣타:스텝폼':'메로엣타-스텝폼'},
  previewTargets:['곤율거니','암팰리스','늑골라'],
  traitColors:{불:'#fc996e',풀:'#9ed496',물:'#8cc4f0',전기:'#e8cb70',비행:'#b6c8f0',벌레:'#bcd27a',격투:'#e0a080',드래곤:'#a4a4e2'},
  traitIconAlias:{불:'불꽃'},
  // 거대나무줄기는 상점·증강 대상이 아닙니다.
  untrainableTraits:[],
  // 전투 때만 놓이는 물체(도감·상점·AI 표에서 빠짐)
  objects:['거대나무줄기'],
};
