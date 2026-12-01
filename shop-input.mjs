// Only a press that began on the same paid control may complete that purchase.
// Keep the pressed shop DOM alive through the click even when a poll arrives.
export function trackShopInput(doc, offer, repaint){
  let press=null, deferred=false, releaseTimer;
  function release(){
    const redraw=deferred;
    press=null;deferred=false;
    if(redraw)repaint();
  }
  doc.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.button!==0)return;
    clearTimeout(releaseTimer);
    if(press)release();
    const button=event.target.closest?.('.shop-deck button');
    if(button)press={button,id:event.pointerId,offer:offer(button)};
  },true);
  doc.addEventListener('pointerup',event=>{
    if(press?.id===event.pointerId)releaseTimer=setTimeout(release,450);
  },true);
  doc.addEventListener('click',()=>{
    if(press){clearTimeout(releaseTimer);releaseTimer=setTimeout(release,0);}
  },true);
  doc.addEventListener('pointercancel',release,true);
  doc.defaultView.addEventListener('blur',release);
  return {
    defer(){if(!press)return false;deferred=true;return true;},
    accepts(event,button){
      if(event.detail===0)return true;
      return press?.button===button&&press.offer===offer(button);
    }
  };
}
