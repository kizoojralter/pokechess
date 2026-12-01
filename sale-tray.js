// A bench drag can begin on a partially scrolled or zoomed game. The entire
// visible shop becomes a target; when the shop is off-screen a bottom bar does.
export function saleTrayBounds(dock,viewport) {
  const inset=6;
  const left=Math.max(dock.left,viewport.left+inset);
  const right=Math.min(dock.right,viewport.right-inset);
  const visibleTop=Math.max(dock.top,viewport.top+inset);
  const visibleBottom=Math.min(dock.bottom,viewport.bottom-inset);
  const hasDock=right-left>=90&&visibleBottom-visibleTop>=45;
  if(hasDock)return {left,top:visibleTop,width:right-left,height:visibleBottom-visibleTop};
  const height=Math.min(75,(viewport.bottom-viewport.top)*.17);
  return {left:viewport.left+inset,top:viewport.bottom-inset-height,
    width:Math.max(0,viewport.right-viewport.left-2*inset),height};
}

export function showSaleTray(tray,dock,{name,price,returned},win=window) {
  const view=win.visualViewport;
  function position(){
    const left=view?.offsetLeft||0,top=view?.offsetTop||0;
    const bounds=saleTrayBounds(dock.getBoundingClientRect(),{
      left,top,right:left+(view?.width||win.innerWidth),bottom:top+(view?.height||win.innerHeight)
    });
    for(const key of ['left','top','width','height'])tray.style[key]=bounds[key]+'px';
  }
  tray.querySelector('[data-sale-name]').textContent=name;
  tray.querySelector('[data-sale-price]').textContent=price+'G';
  tray.querySelector('[data-sale-return]').textContent=returned?'장착 아이템 '+returned+'개 반환':'';
  position();tray.hidden=false;
  dock.setAttribute('data-sell-drop','');
  win.addEventListener('scroll',position,true);win.addEventListener('resize',position);
  view?.addEventListener('resize',position);view?.addEventListener('scroll',position);
  return ()=>{
    tray.hidden=true;dock.removeAttribute('data-sell-drop');
    win.removeEventListener('scroll',position,true);win.removeEventListener('resize',position);
    view?.removeEventListener('resize',position);view?.removeEventListener('scroll',position);
  };
}
