// Standard TFT economy (Set 18 values) for a four-seat lobby. All gold amounts are integers.
export const economy = Object.freeze({
  players:4, startHp:100, startGold:0, startLevel:1, boardWidth:7, boardRows:4,
  benchSlots:9, itemSlots:3, shopSlots:5, maxLevel:10, rerollFee:2, xpFee:4, xpBuy:4,
  passiveXp:2, passiveMultiplier:1, baseIncome:5, earlyIncome:[2,2,3,4], winGold:1, interestStep:10, interestCap:5,
  poolCopies:[0,22,18,13,10,9], xpCost:[0,2,2,6,10,20,36,56,68,68],
  odds:[[100,0,0,0,0],[100,0,0,0,0],[75,25,0,0,0],[55,30,15,0,0],
        [45,33,20,2,0],[30,40,25,5,0],[19,30,40,10,1],[18,25,32,22,3],
        [10,20,25,35,10],[5,10,20,40,25]],
  streakThresholds:[3,5,6], lobbyMs:40000,
  prepMs:35000, maxRounds:54, minCombatMs:6000, maxCombatMs:35000, playbackRate:1.5
});
// TFT player damage: stage base damage + 1 per surviving enemy unit (stage 8+ ends the game).
export const stageDamage = stage => stage >= 8 ? 150 : [0,0,2,6,7,10,12,17][stage];
export function interest(bank,cap=economy.interestCap) { return Math.min(cap??economy.interestCap,Math.floor(bank/economy.interestStep)); }
export function streakGold(streak) { return economy.streakThresholds.filter(n=>Math.abs(streak)>=n).length; }
// Arcane rule: 2★/3★ pieces of 2-cost or higher sell for one gold less than their copies.
export function saleValue(cost,star) { const v=cost*3**(star-1); return star>1&&cost>1?v-1:v; }

// Standard TFT income: 2/2/3/4 gold after rounds 1-1..1-4, then 5 base gold.
// Interest (1 per 10 banked, max 5), +1 for a PvP win, streak gold 3-4:+1, 5:+2, 6+:+3.
export function roundIncome(player,round,pvp){
  const win=pvp&&player.lastWin?economy.winGold:0;
  const uncollected=(player.lootOrbs||[]).filter(o=>o.round<=round&&o.kind==='gold').reduce((n,o)=>n+o.amount,0);
  const bank=player.gold+win+uncollected;
  const base=economy.earlyIncome[round-1]??economy.baseIncome, streak=pvp?streakGold(player.streak):0;
  const bankInterest=interest(bank,player.interestCap), total=base+win+bankInterest+streak;
  return {round,base,win,bank,uncollected,interest:bankInterest,streak,boost:0,carry:0,total};
}
export function pendingStarUpgrades(player){
  const counts=new Map();
  for(const unit of [...player.board,...player.bench,...(player.pendingCopies||[])]){
    if(!unit||unit.star>2)continue;
    if(!counts.has(unit.id))counts.set(unit.id,[0,0,0]);
    counts.get(unit.id)[unit.star]++;
  }
  const out=[];
  for(const [id,stars] of counts){
    for(const star of [1,2]){
      const count=Math.floor(stars[star]/3);
      if(!count)continue;
      out.push({id,star:star+1,count});if(star===1)stars[2]+=count;
    }
  }
  return out;
}
// In-place star upgrade used by shop purchases and baby-friend grants.
// The deployed copy stays in its original cell. Existing references to its uid remain valid.
export function mergeCopies(player,id,components,makeItem,onUpgrade=()=>{}){
  for(let star=1;star<=2;star++){
    for(;;){
      const matches=[];
      for(const slots of [player.board,player.bench]){
        slots.forEach((unit,index)=>{
          if(unit?.id===id && unit.star===star)matches.push({slots,index,unit});
        });
      }
      if(matches.length<3)break;
      const group=matches.slice(0,3),keep=group[0].unit;
      const held=group.flatMap(({unit})=>unit.items);
      // Preserve completed loadouts first, then pair loose components while space remains.
      const complete=held.filter(item=>!components.includes(item));
      const loose=held.filter(item=>components.includes(item));
      keep.items=complete.slice(0,economy.itemSlots);
      player.items.push(...complete.slice(economy.itemSlots));
      while(loose.length&&keep.items.length<economy.itemSlots){
        const item=loose.shift();
        if(loose.length)keep.items.push(makeItem(item,loose.shift()));
        else keep.items.push(item);
      }
      player.items.push(...loose);
      for(const {slots,index} of group.slice(1))slots[index]=null;
      keep.star=star+1;
      const origins=group.map(({slots,index,unit})=>({zone:slots===player.board?'board':'bench',slot:index,uid:unit.uid}));
      onUpgrade(keep,{id:keep.id,uid:keep.uid,star:keep.star,at:origins[0],from:origins});
    }
  }
}
