import {initialPreset,physicalPresetFromUnknown} from './schema.ts';
import {wavetableFromUnknown, type WavetablePreset} from './wavetableSchema.ts';
import {factoryWavetablePresets} from './assets/factorySounds.ts';
export const wavetableDraftKey = 'hexboard.wavetable.draft.v8';
export function wavetableDraft(): WavetablePreset {
  try { const raw = localStorage.getItem(wavetableDraftKey); if (raw) return wavetableFromUnknown(JSON.parse(raw)); } catch { /* Use the first factory sound. */ }
  return factoryWavetablePresets[0];
}
export function editorDraft(_engine:2=2){try{const raw=localStorage.getItem('hexboard.physical.draft.v1');if(raw)return physicalPresetFromUnknown(JSON.parse(raw));}catch{/* Use Init when an offline draft cannot be restored. */}return physicalPresetFromUnknown(initialPreset);}

export function engineDraftKey(engine:2|7){
  return engine===7?wavetableDraftKey:'hexboard.physical.draft.v1';
}
