// Each anchor pairs elapsed wall milliseconds with the authoritative simulation time.
// A live equipment change pins the visible past and retimes only the remaining fight.
function interpolate(anchors,value,input,output){
  if(!anchors?.length)return 0;
  if(value<=anchors[0][input])return anchors[0][output];
  for(let i=1;i<anchors.length;i++){
    const a=anchors[i-1],b=anchors[i];
    if(value<=b[input]){
      const fraction=(value-a[input])/Math.max(1e-9,b[input]-a[input]);
      return a[output]+fraction*(b[output]-a[output]);
    }
  }
  return anchors.at(-1)[output];
}
export const simTimeAt=(anchors,ms)=>interpolate(anchors,ms,'ms','t');
export const wallTimeAt=(anchors,t)=>interpolate(anchors,t,'t','ms');
export function replayEnd(frames){
  const tail=frames.at(-1);
  return Math.max(.01,tail?.time||0,...(tail?.events||[]).map(e=>e.time))+.95;
}
export function reanchoredClock(previous,elapsed,duration,end){
  const now=Math.max(0,Math.min(elapsed,duration));
  const prefix=previous.filter(point=>point.ms<now);
  prefix.push({ms:now,t:simTimeAt(previous,now)});
  if(now<duration)prefix.push({ms:duration,t:Math.max(prefix.at(-1).t,end)});
  return prefix;
}
