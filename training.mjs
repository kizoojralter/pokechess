import {allUnits as units,traits} from './data.mjs';
import {unitId} from './eevee.mjs';
import {season} from './season.mjs';

const byId=new Map(units.map(unit=>[unit.id,unit]));
const eligible=new Set(traits.filter(t=>!(season.untrainableTraits||[]).includes(t.name)).map(t=>t.name));
const maxTraining=3;
export const trainingRounds=Object.freeze([5,13,20]);

export function getTraitCounts(board=[],training={}) {
  const counts={};
  for(const id of new Set(board.filter(Boolean).map(unitId))){
    for(const trait of byId.get(id)?.traits??[])counts[trait]=(counts[trait]??0)+1;
  }
  for(const trait of Object.keys(counts)){
    const stacks=training?.[trait];
    if(eligible.has(trait)&&Number.isInteger(stacks))counts[trait]+=Math.max(0,Math.min(maxTraining,stacks));
  }
  return counts;
}

// Each draw uses weight 3 for a deployed trait and 1 for a new trait.
export function offerTraining(player,round,random=Math.random){
  if(!trainingRounds.includes(round)||player.lastTrainingRound===round)return false;
  const counts=getTraitCounts(player.board);
  const candidates=[...eligible].filter(name=>(player.training?.[name]??0)<maxTraining);
  const weight=name=>counts[name]?3:1;
  const choices=[];
  while(candidates.length&&choices.length<3){
    let roll=random()*candidates.reduce((total,name)=>total+weight(name),0);
    const index=candidates.findIndex(name=>(roll-=weight(name))<0);
    choices.push(candidates.splice(index<0?candidates.length-1:index,1)[0]);
  }
  player.lastTrainingRound=round;
  player.trainingChoices=choices;
  return true;
}

export function claimTraining(player,choice=player.trainingChoices?.[0]){
  if(!eligible.has(choice)||!player.trainingChoices?.includes(choice))return false;
  const old=player.training?.[choice]??0;
  if(old>=maxTraining)return false;
  player.training={...player.training,[choice]:old+1};
  player.trainingChoices=[];
  return true;
}
