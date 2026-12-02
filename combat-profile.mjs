import {bases} from './unit-bases.mjs';
import {season} from './season.mjs';
export {skillProfiles};

// P is cast power before per-target resistances, crits and traits.
const {skillProfiles, spellRows, healingUtility = []} = season.skills;
export const skillFormula=id=>skillProfiles[id]??'';

// Each display coefficient denotes the portion of the Set 13-calibrated cast budget shown in the tooltip.
// The cast engine uses exactly this budget; the remaining columns describe the unit-specific secondary effect.
export const hpStar=[1,1.8,3.24];
export const adStar=[1,1.5,2.25];
export const spellTier=(id,star)=>{
  const row=spellRows[id]??(bases[id]?[1,'기술 피해']:null); // 표에 없는 기물은 1.0P 단일 피해로 표시
  if(!row)throw Error('알 수 없는 기물 '+id);
  const index=Math.min(3,Math.max(1,Math.floor(star||1)))-1;
  const [coefficient,label,utilityLabel,utilityValues,utilityUnit]=row;
  const budget=bases[id].spellBudget;
  return {scale:budget[index]/budget[0],budget:budget[index],coefficient,label,utility:(bases[id].utility??utilityValues)?.[index],utilityLabel,utilityUnit};
};
export function scaledSpellPower(id,star,physical,atk,ap){
  const tier=spellTier(id,star);
  const baseline=bases[id];
  const gearFactor=physical?atk/(baseline.atk*adStar[star-1]):ap/baseline.ap;
  return tier.budget/tier.coefficient*gearFactor;
}
export function previewSpell(id,star,physical,atk,ap){
  const tier=spellTier(id,star);
  const skillPower=scaledSpellPower(id,star,physical,atk,ap);
  const effects=[];
  if(tier.coefficient)effects.push({label:tier.label,value:Math.round(skillPower*tier.coefficient),unit:'피해'});
  if(tier.utility!==undefined){
    const isValue=tier.utilityUnit==='P';
    effects.push({label:tier.utilityLabel,value:isValue?Math.round(skillPower*tier.utility):tier.utility,unit:isValue?(healingUtility.includes(id)?'HP':'피해'):tier.utilityUnit});
  }
  return {skillPower,effects,skillSummary:effects.map(e=>e.label+' '+e.value+(e.unit==='피해'?'':e.unit)).join(' · ')};
}
