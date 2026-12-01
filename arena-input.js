// The pointer stays captured by a stable ancestor. Polling may replace any tile.
export function installArenaDrag(doc, anchor, {read, activate, target, finish, settle}) {
  let gesture=null, ghost=null;
  const dropAt=(x,y)=>{
    for(const element of doc.elementsFromPoint(x,y)) {
      const dest=element.closest?.('[data-zone],[data-item],[data-sell-drop],[data-actor-uid]');
      if(dest&&anchor.contains(dest))return dest;
    }
    return null;
  };
  const cancel=(commit=false,x=0,y=0)=>{
    if(!gesture)return;
    const current=gesture;
    // Read hit target before restoring layout or discarding the ghost.
    const dest=commit&&current.moving?dropAt(x,y):null;
    gesture=null;
    ghost?.remove();ghost=null;
    if(anchor.hasPointerCapture?.(current.id))anchor.releasePointerCapture(current.id);
    if(current.moving){
      current.source.classList.remove('drag-source');
      finish(commit,dest,current.data);
    }
    settle(current.moving);
  };
  doc.addEventListener('dragstart',e=>{
    if(e.target.closest?.('[draggable="true"]'))e.preventDefault();
  },true);
  doc.addEventListener('pointerdown',e=>{
    if(gesture||e.button!==0||e.isPrimary===false)return;
    const source=e.target.closest?.('[draggable="true"]');
    if(!source||!anchor.contains(source))return;
    const data=read(source);
    if(!data)return;
    gesture={id:e.pointerId,x:e.clientX,y:e.clientY,data,source,moving:false};
    // Touch pointers are implicitly captured by the touched element; a repaint can drop that element and
    // fire lostpointercapture mid-drag. Release it so moves keep reaching the document listeners.
    if(e.pointerType!=='mouse')try{e.target.releasePointerCapture?.(e.pointerId)}catch{}
  });
  doc.addEventListener('pointermove',e=>{
    if(!gesture||e.pointerId!==gesture.id)return;
    if(!gesture.moving){
      if(Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<5)return;
      gesture.moving=true;
      // Cloning only the picture keeps the ghost out of the arena's slot index.
      ghost=doc.createElement('div');ghost.className='arena-drag-ghost';ghost.setAttribute('aria-hidden','true');
      const sprite=gesture.source.querySelector('.piece-sprite')||gesture.source.querySelector('img');
      if(sprite)ghost.append(sprite.cloneNode(false));
      const caption=doc.createElement('span');caption.textContent=gesture.data.label;ghost.append(caption);
      doc.body.append(ghost);
      gesture.source.classList.add('drag-source');
      try{anchor.setPointerCapture(e.pointerId);}catch{/* A canceled device may already have released capture. */}
      activate(gesture.data);
    }
    e.preventDefault();
    ghost.style.left=e.clientX+'px';ghost.style.top=e.clientY+'px';
    target(dropAt(e.clientX,e.clientY));
  },{passive:false});
  doc.addEventListener('pointerup',e=>{
    if(gesture?.id===e.pointerId)cancel(true,e.clientX,e.clientY);
  });
  doc.addEventListener('pointercancel',e=>{if(gesture?.id===e.pointerId)cancel();});
  anchor.addEventListener('lostpointercapture',e=>{if(e.target===anchor&&gesture?.id===e.pointerId&&gesture.moving)cancel();});
  doc.defaultView.addEventListener('blur',()=>cancel());
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)cancel();});
  return {pending:()=>Boolean(gesture),cancel:()=>cancel()};
}
