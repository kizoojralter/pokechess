import {asset} from './sprites.mjs';
import {allUnits as units} from './data.mjs';
import {season} from './season.mjs';

// National Pokédex numbers. Each roster entry terminates at the species in the design.
const predecessors=season.evolutions||{};
const catalog=new Map(units.map(u=>[u.id,u]));

export function speciesAt(id,star=1){
  const unit=catalog.get(id);
  if(!unit)return null;
  const prior=predecessors[id]??[];
  const tier=Math.min(3,Math.max(1,Math.trunc(Number(star))||1));
  const stage=prior[tier-1];
  const [name,dex]=stage??[id,unit.dex];
  const sprite=stage?asset('assets/evolution/'+dex+'.png',name):asset('assets/'+id+'.png',name);
  return {id,name,dex,sprite};
}
