// 시너지 문구는 활성 시즌에서, 아이템 문구는 시즌이 덮어쓰지 않았다면 공통 표에서 가져옵니다.
import {season} from './season.mjs';
export const traitNotes = season.traitText.traitNotes;
export const traitTiers = season.traitText.traitTiers;
export const itemNotes = season.items.notes;
