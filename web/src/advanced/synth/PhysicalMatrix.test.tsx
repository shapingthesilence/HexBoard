import type {ReactNode} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {expect,it,vi} from "vitest";
import {PhysicalMatrix} from "./PhysicalMatrix.tsx";
import {fxRoutePatch} from "./fxRouting.ts";
import {depthWord,fromPhysical} from "./modulation.ts";
import {initialPreset,fxTargetIds} from "./schema.ts";
import {parameterPatch} from "./physicalRoutes.ts";
import {cellOf,curvesAt,writeModifier} from "./physicalMatrixData.ts";
import {curveWordsOf,matrixCurvePresets} from "./wavetableSchema.ts";

vi.mock("./SynthPopover.tsx",()=>({SynthPopover:({children,actions}:{children:ReactNode;actions?:ReactNode})=><>{actions}{children}</>}));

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

it("counts no modifier or curve of a connection whose control is out of use",()=>{
  const cell=cellOf(23,5),words=[...Array(curvesAt).fill(0),...matrixCurvePresets.flatMap(c=>curveWordsOf(c.nodes))];
  words[0]=cell|(1<<10);
  const matrix=writeModifier(words,0,{route:cell,source:8,curve:1,depth:9000});
  const show=(exciter:number)=>renderToStaticMarkup(<PhysicalMatrix preset={{...parameterPatch(initialPreset,21,exciter),matrix}}
    disabled={false} onClose={vi.fn()} setRack={()=>true} bypass={{update:vi.fn()}} voice={()=>undefined}/>);
  expect(show(65535)).toContain("1/16 modifiers");
  expect(show(65535)).toContain("<span>Curve 1</span><small>2</small>");
  expect(show(0)).toContain("0/15 modifiers");
  expect(show(0)).toContain("<span>Curve 1</span><small></small>");
});
