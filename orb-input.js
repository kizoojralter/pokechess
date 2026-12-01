// Capture the pointer on the persistent arena layer. Its buttons can be replaced
// by a room update between a touch/mouse press and its release.
export function bindOrbInput(layer, collect) {
  let press;
  const buttonAt = target => target?.closest?.('button[data-orb]');
  layer.addEventListener('pointerdown', event => {
    const button = buttonAt(event.target);
    if (!button || button.hidden || !event.isPrimary || event.button !== 0) return;
    press = {pointer: event.pointerId, id: button.dataset.orb, x:event.clientX, y:event.clientY};
    layer.setPointerCapture(event.pointerId);
  });
  layer.addEventListener('pointerup', event => {
    if (event.pointerId !== press?.pointer) return;
    const {id,x,y} = press;
    press = null;
    if (Math.hypot(event.clientX-x,event.clientY-y)>18) return;
    collect(id);
  });
  const cancel = event => { if (press?.pointer === event.pointerId) press=null; };
  layer.addEventListener('pointercancel',cancel);
  layer.addEventListener('lostpointercapture',cancel);
  // Native clicks without a pointer sequence include keyboard/assistive input.
  layer.addEventListener('click',event => {
    const button=buttonAt(event.target);
    if (!button) return;
    event.stopPropagation();
    if (event.detail===0 && !button.hidden) collect(button.dataset.orb);
  });
}
