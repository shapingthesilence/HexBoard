// Scale degree colors, as the browser shows them and as painting changes them.
import {
  clampScaleDegreeColor,
  ColorMode,
  type ColorModeValue,
  normalizeScaleDegreeColors,
  type ScaleDegreeColor,
  type TuningBundle,
  type TuningBundleButtonOverride
} from "../../catalogs/index.ts";
import {
  clampInteger,
  overrideHasColor,
  overrideHasCustomBehavior,
  removeOverrideColor,
  withProtectedAllNotesScale
} from "./bundle.ts";

export const colorModeOptions: Array<{ value: ColorModeValue; label: string }> = [
  { value: ColorMode.Rainbow, label: "Rainbow" },
  { value: ColorMode.Diatonic, label: "Diatonic" },
  { value: ColorMode.Alt, label: "Alt" },
  { value: ColorMode.Fifths, label: "Fifths" },
  { value: ColorMode.Piano, label: "Piano" },
  { value: ColorMode.AltPiano, label: "Alt Piano" },
  { value: ColorMode.Filament, label: "Filament" },
  { value: ColorMode.Custom, label: "Custom" }
];

export function withCycleColors(bundle: TuningBundle, cycleLength: number): TuningBundle {
  const safeCycleLength = Math.max(1, Math.round(cycleLength));
  return withProtectedAllNotesScale({
    ...bundle,
    palette: {
      ...bundle.palette,
      degreeColors: normalizeScaleDegreeColors(bundle.palette.degreeColors, safeCycleLength)
    },
    layouts: bundle.layouts.map((layout) => ({
      ...layout,
      deviceRotationSteps: clampInteger(layout.deviceRotationSteps ?? 0, 0, 3),
      layoutRotationSteps: clampInteger(layout.layoutRotationSteps ?? 0, 0, 5)
    })),
  }, safeCycleLength);
}

export function colorToCss(color: ScaleDegreeColor): string {
  return scaleDegreeColorToHex(color);
}

export function scaleDegreeColorToHex(color: ScaleDegreeColor): string {
  const hue = (((color.hueTenthDegrees / 10) % 360) + 360) % 360;
  const saturation = color.saturation / 255;
  const value = color.value / 255;
  const chroma = value * saturation;
  const huePrime = hue / 60;
  const intermediate = chroma * (1 - Math.abs((huePrime % 2) - 1));
  const match = value - chroma;
  let red = 0;
  let green = 0;
  let blue = 0;

  if (huePrime < 1) {
    red = chroma;
    green = intermediate;
  } else if (huePrime < 2) {
    red = intermediate;
    green = chroma;
  } else if (huePrime < 3) {
    green = chroma;
    blue = intermediate;
  } else if (huePrime < 4) {
    green = intermediate;
    blue = chroma;
  } else if (huePrime < 5) {
    red = intermediate;
    blue = chroma;
  } else {
    red = chroma;
    blue = intermediate;
  }

  return [red, green, blue]
    .map((channel) => Math.round((channel + match) * 255).toString(16).padStart(2, "0"))
    .join("")
    .replace(/^/, "#");
}

export function hexToScaleDegreeColor(hex: string, fallback: ScaleDegreeColor): ScaleDegreeColor {
  const normalized = /^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : null;
  if (!normalized) {
    return fallback;
  }
  const red = Number.parseInt(normalized.slice(0, 2), 16) / 255;
  const green = Number.parseInt(normalized.slice(2, 4), 16) / 255;
  const blue = Number.parseInt(normalized.slice(4, 6), 16) / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  let hue = 0;

  if (delta !== 0 && max === red) {
    hue = 60 * (((green - blue) / delta) % 6);
  } else if (delta !== 0 && max === green) {
    hue = 60 * (((blue - red) / delta) + 2);
  } else if (delta !== 0) {
    hue = 60 * (((red - green) / delta) + 4);
  }

  return clampScaleDegreeColor({
    degree: fallback.degree,
    hueTenthDegrees: Math.round((((hue + 360) % 360) * 10)),
    saturation: max === 0 ? 0 : Math.round((delta / max) * 255),
    value: Math.round(max * 255)
  });
}

export function paintScaleDegreeColor(
  degreeColors: ScaleDegreeColor[],
  cycleLength: number,
  degree: number,
  brushColor: ScaleDegreeColor
): ScaleDegreeColor[] {
  return normalizeScaleDegreeColors(degreeColors, cycleLength).map((color) =>
    color.degree === degree
      ? clampScaleDegreeColor({
          ...color,
          hueTenthDegrees: brushColor.hueTenthDegrees,
          saturation: brushColor.saturation,
          value: brushColor.value
        })
      : color
  );
}

export function clearColorOverridesForScaleDegree(
  overrides: TuningBundleButtonOverride[],
  degreeByButtonIndex: ReadonlyMap<number, number>,
  degree: number
): TuningBundleButtonOverride[] {
  return overrides.flatMap((override) => {
    if (!overrideHasColor(override) || degreeByButtonIndex.get(override.buttonIndex) !== degree) {
      return [override];
    }
    const withoutColor = removeOverrideColor(override);
    const shouldRemove = !overrideHasCustomBehavior(withoutColor);
    return shouldRemove ? [] : [withoutColor];
  });
}

export function resetOverridesToScaleDegreeColors(overrides: TuningBundleButtonOverride[]): TuningBundleButtonOverride[] {
  return overrides.flatMap((override) => {
    if (!overrideHasColor(override)) {
      return [override];
    }
    const withoutColor = removeOverrideColor(override);
    const shouldRemove = !overrideHasCustomBehavior(withoutColor);
    return shouldRemove ? [] : [withoutColor];
  });
}
