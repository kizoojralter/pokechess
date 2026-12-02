// 모든 시즌이 함께 쓰는 아이템(재료·조합표·설명). 아이템 효과 코드는 combat.mjs에 공통으로 들어 있습니다.
import {components, recipes} from './items.mjs';
import {itemNotes} from './item-text.mjs';
export const commonItems = {components, recipes, notes:itemNotes};
