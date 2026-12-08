import {it,expect,vi} from 'vitest';
import {targetingEscape,sourceClickTool} from './modulationTargeting.ts';
it('cancels targeting on Escape and detaches on exit',()=>{
 const target=new EventTarget(),cancel=vi.fn(),cleanup=targetingEscape(target,cancel);
 const key=(value:string,handled=false)=>{const event=new Event('keydown',{cancelable:true});Object.defineProperty(event,'key',{value});if(handled)event.preventDefault();target.dispatchEvent(event);};
 key('Enter');key('Escape',true);expect(cancel).not.toHaveBeenCalled();key('Escape');expect(cancel).toHaveBeenCalledTimes(1);cleanup();key('Escape');expect(cancel).toHaveBeenCalledTimes(1);
});

it('toggles an active source off while explicit locking retains targeting',()=>{
 expect(sourceClickTool(false)).toBe('modulate');
 expect(sourceClickTool(true)).toBe('value');
 expect(sourceClickTool(true,true)).toBe('modulate');
 expect(sourceClickTool(false,true)).toBe('modulate');
});

it('returns to editing on a press outside anything the source can move',()=>{
 const target=new EventTarget(),cancel=vi.fn(),cleanup=targetingEscape(target,cancel);
 // An element stands in as whatever its closest() finds for the keep-targeting selector.
 const press=(kept:boolean)=>{const event=new Event('pointerdown');Object.defineProperty(event,'target',{value:{closest:(selector:string)=>{
  expect(selector).toContain('[data-mod-target]:not([data-modulatable="false"])');expect(selector).toContain('.modulation-toolbar');expect(selector).toContain('.route-menu');
  return kept?{}:null;}}});target.dispatchEvent(event);};
 press(true);expect(cancel).not.toHaveBeenCalled();
 press(false);expect(cancel).toHaveBeenCalledTimes(1);
 cleanup();press(false);expect(cancel).toHaveBeenCalledTimes(1);
});
