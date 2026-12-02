// Adaptive unit (4세대: 이브이) is one shop unit that evolves into whichever of its forms' main traits is the most
// activated on the board (Eevee counted), like Set 10 Akali. With none active it keeps its last form.
import {allUnits, traits} from './data.mjs';
import {season} from './season.mjs';

// 시즌 설정 adaptive: {base: 변신하는 기물 id, forms: [[폼 기물 id, 기준 시너지], ...]}. 없으면 이 규칙은 꺼집니다.
export const EEVEE = season.adaptive?.base ?? null;
export const EEVEE_FORMS = season.adaptive?.forms ?? [];
const thresholds = Object.fromEntries(traits.map(t => [t.name, t.thresholds]));
const byId = new Map(allUnits.map(u => [u.id, u]));

export const unitId = p => p && p.id === EEVEE && p.form ? p.form : p?.id;
export const unitOf = p => byId.get(unitId(p));

export function eeveeForm(board, bonus = {}, current = null){
  const counts = {};
  for(const id of new Set(board.filter(p => p && p.id !== EEVEE).map(unitId)))
    for(const t of byId.get(id)?.traits ?? []) counts[t] = (counts[t] ?? 0) + 1;
  let best = null;
  for(const [form, trait] of EEVEE_FORMS){
    const n = (counts[trait] ?? 0) + 1 + Math.min(3, Number(bonus?.[trait]) || 0);
    if(!thresholds[trait].some(v => n >= v)) continue;
    if(!best || n > best.n || (n === best.n && form === current)) best = {form, n};
  }
  return best?.form ?? current;
}

export function syncEevee(player){
  const board = player?.board;
  if(!board?.some(p => p?.id === EEVEE)) return;
  const current = board.find(p => p?.id === EEVEE && p.form)?.form ?? null;
  const form = eeveeForm(board, player.training, current);
  for(const p of board) if(p?.id === EEVEE){ if(form) p.form = form; else delete p.form; }
}
