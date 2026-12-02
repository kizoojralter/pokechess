// 활성 시즌의 기물·시너지와 (시즌이 덮어쓰지 않았다면) 공통 아이템을 내보내는 얇은 통로.
import {season} from './season.mjs';
const allUnitRows = season.units;
export const traits = season.traits;
export const components = season.items.components;
export const recipes = season.items.recipes;
// Shop roster excludes evolved forms; lookups that may see a form id use allUnits.
export const allUnits = allUnitRows;
export const units = allUnitRows.filter(u => !u.form);
export const formUnits = allUnitRows.filter(u => u.form);
