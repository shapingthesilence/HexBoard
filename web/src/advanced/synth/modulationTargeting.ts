/** Where a click keeps a source selected: a control it can modulate, the
 * modulation toolbar, and the menus and windows opened from them. */
const keepsTargeting = '[data-mod-target]:not([data-modulatable="false"]),.modulation-toolbar,.route-menu,.synth-popover,[role="dialog"],[role="menu"]';

/** Attach only while targeting; return cleanup for exit/unmount. Escape, or a
 * press anywhere that cannot take the source, returns to editing values. */
export function targetingEscape(target:EventTarget,cancel:()=>void){
 const key=(event:Event)=>{if((event as KeyboardEvent).key==='Escape'&&!event.defaultPrevented)cancel();};
 const press=(event:Event)=>{const at=event.target as Element|null;if(at?.closest&&!at.closest(keepsTargeting))cancel();};
 target.addEventListener('keydown',key);
 target.addEventListener('pointerdown',press,{capture:true});
 return ()=>{target.removeEventListener('keydown',key);target.removeEventListener('pointerdown',press,{capture:true});};
}

/** A repeated ordinary click exits targeting; explicit locking keeps it selected. */
export const sourceClickTool = (active: boolean, lock = false): 'value' | 'modulate' => active && !lock ? 'value' : 'modulate';
