import {asset} from './sprites.mjs';
import {allUnits as units} from './data.mjs';

// National Pokédex numbers. Each roster entry terminates at the species in the design.
const predecessors={
  '토대부기':[['모부기',387],['수풀부기',388]],
  '내룸벨트':[['내루미',108]],
  '렌트라':[['꼬링크',403],['럭시오',404]],
  '포푸니라':[['포푸니',215]],
  '야느와르몽':[['해골몽',355],['미라몽',356]],
  '눈여아':[['눈꼬마',361]],
  '글라이온':[['글라이거',207]],
  '슈레도롱마담':[['도롱충이',412]],
  '비버통':[['비버니',399]],
  '찌르호크':[['찌르꼬',396],['찌르버드',397]],
  '하마돈':[['히포포타스',449]],
  '이어롭':[['이어롤',427]],
  '무우마직':[['무우마',200]],
  '파비코리':[['파비코',333]],
  '마그마번':[['마그마',126]],
  '에레키블':[['에레브',125]],
  '로즈레이드':[['로젤리아',315]],
  '스컹탱크':[['스컹뿡',434]],
  '엠페르트':[['팽도리',393],['팽태자',394]],
  '눈설왕':[['눈쓰개',459]],
  '둥실라이드':[['흔들풍손',425]],
  '체리꼬':[['체리버',420]],
  '돈크로우':[['니로우',198]],
  '초염몽':[['불꽃숭이',390],['파이숭이',391]],
  '토게키스':[['토게틱',176]],
  '맘모꾸리':[['꾸꾸리',220],['메꾸리',221]],
  '드래피온':[['스콜피',451]],
  '바리톱스':[['방패톱스',410]],
  '폴리곤z':[['폴리곤',137],['폴리곤2',233]],
  '한카리아스':[['딥상어동',443],['한바이트',444]],
  '거대코뿌리':[['뿔카노',111],['코뿌리',112]],
  '이브이':[['이브이',133],['이브이',133],['이브이',133]],
  '헬가':[['델빌',228]]
};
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
