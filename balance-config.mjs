import {bases} from './unit-bases.mjs';
import {spellTier} from './combat-profile.mjs';

export const shapes=Object.freeze({
  native:'기술 고유 판정',single:'대상 1명',radius:'대상 중심 원형',line:'시전자에서 대상까지 직선',
  cone:'시전자 정면 부채꼴',row:'대상과 같은 가로줄',board:'전장 전체'
});
export const fields=Object.freeze({
  hp:['최대 HP',1,100000],atk:['공격력',0.01,100000],ap:['특수공격',0.01,100000],
  def:['방어',0,10000],res:['특수방어',0,10000],speed:['초당 공격 횟수',0,10],
  range:['기본 공격 사거리',1,14,true],maxPp:['최대 PP',1,10000,true],pp:['시작 PP',0,10000,true],
  spellRange:['기술 시전 거리',0,14,true],radius:['효과 반경·길이',0,14,true]
});
const immutableDefaults=Object.fromEntries(Object.entries(bases).map(([id,base])=>{
  const effects=[1,2,3].map(star=>spellTier(id,star).utility);
  return [id,{...base,spellBudget:[...base.spellBudget],utility:effects.every(n=>n==null)?null:effects,
    spellRange:0,shape:'native',radius:1}];
}));
const keys=Object.keys(immutableDefaults);
export function snapshotDefaults(){return structuredClone(immutableDefaults);}
function numeric(n,label,min,max,integer=false){
  if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max||integer&&!Number.isInteger(n))
    throw Error(label+' 값은 '+min+'~'+max+(integer?' 사이의 정수':' 사이의 수')+'여야 합니다.');
  return n;
}
function triple(data,label,min,max){
  if(!Array.isArray(data)||data.length!==3)throw Error(label+'의 1·2·3성 값을 모두 입력하세요.');
  return data.map((n,i)=>numeric(n,label+' '+(i+1)+'성',min,max));
}
export function validateBalance(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||
     keys.some(id=>!Object.hasOwn(input,id)))throw Error('전체 기물 45종의 데이터가 필요합니다.');
  const output={};
  for(const id of keys){
    const row=input[id],result={};
    if(!row||typeof row!=='object'||Array.isArray(row))throw Error(id+' 데이터가 잘못되었습니다.');
    const expectedKeys=Object.keys(immutableDefaults[id]);
    if(Object.keys(row).some(k=>!expectedKeys.includes(k)))throw Error(id+'에 알 수 없는 필드가 있습니다.');
    for(const [key,[label,min,max,integer]] of Object.entries(fields))result[key]=numeric(row[key],id+' '+label,min,max,integer);
    if(result.pp>result.maxPp)throw Error(id+'의 시작 PP가 최대 PP를 넘습니다.');
    const noAttack=immutableDefaults[id].speed===0; // 기본 공격이 없는 기물(4세대: 아르세우스)
    if(result.speed===0&&!noAttack)throw Error(id+'의 공격 속도는 0보다 커야 합니다.');
    if(noAttack&&result.speed!==0)throw Error(id+'은(는) 기본 공격이 없어 공격 속도가 0입니다.');
    if(!Object.hasOwn(shapes,row.shape))throw Error(id+'의 효과 모양이 잘못되었습니다.');
    result.shape=row.shape;
    result.spellBudget=triple(row.spellBudget,id+' 기술 위력',.0001,1000000);
    if(immutableDefaults[id].utility===null&&row.utility!==null)throw Error(id+'에는 별도의 성급별 보조 효과가 없습니다.');
    const tier=spellTier(id,1);
    const boundedPercent=['피해 약화','둔화율','기술 추가 치명타','특방 감소','방어 감소'].includes(tier.utilityLabel);
    const maxUtility=boundedPercent?100:tier.utilityUnit==='초'?120:10000;
    result.utility=immutableDefaults[id].utility===null?null:triple(row.utility,id+' '+tier.utilityLabel,0,maxUtility);
    output[id]=result;
  }
  return output;
}
export function applyBalance(units){
  const state=validateBalance(units);
  for(const id of keys)Object.assign(bases[id],state[id]);
  return state;
}
