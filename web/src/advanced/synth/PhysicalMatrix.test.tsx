import type {ReactNode} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {expect,it,vi} from "vitest";
import {PhysicalMatrix} from "./PhysicalMatrix.tsx";
import {fxRoutePatch} from "./fxRouting.ts";
import {depthWord,fromPhysical} from "./modulation.ts";
import {initialPreset,fxTargetIds} from "./schema.ts";

vi.mock("./SynthPopover.tsx",()=>({SynthPopover:({children}:{children:ReactNode})=><>{children}</>}));

it("shows SkyBow source IDs for voice, rack and bypassed connections",()=>{
  const target=fxTargetIds[0], effects=fxRoutePatch(initialPreset.effects,target,11,16000);
  const markup=renderToStaticMarkup(<PhysicalMatrix preset={{...initialPreset,effects}}
    disabled={false} onClose={vi.fn()} setRack={()=>true}
    bypass={{routes:{[`fx:${target}:7`]:depthWord(-12000,0)},update:vi.fn()}}
    voice={(id,source)=>id===2&&source===9?{
      destination:"Striker hardness",source:fromPhysical(source),depth:15000,range:0,text:"23%",bypassed:false,
      swaps:[{id:0,label:"Velocity"}],setDepth:vi.fn(),remove:vi.fn(),setSource:vi.fn(),setRange:vi.fn(),toggle:vi.fn(),
    }:undefined}/>);
  expect(markup).toContain("Edit curve 4");
  expect(markup).toContain("+ Modifier");
  expect(markup).toContain("Mod Spring → Striker hardness: curve");
  expect(markup).toContain("Remove Mod Spring → Striker hardness");
  expect(markup).toContain("Bypass LFO 2 → FX");
  expect(markup).toContain("Bring back Joystick → FX");
  expect(markup.match(/role="switch"/g)).toHaveLength(3);
  expect(markup).not.toContain("No connections yet");
});
