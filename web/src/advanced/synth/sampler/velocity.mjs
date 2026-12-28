// How loud a strike plays. A region's curve code is the board's: 0 follows
// velocity, 1 its square, 2 ignores it, and 3-103 raise it to a power of
// 0-2 in steps of 0.02. The sound's sensitivity scales every region's power,
// so one control softens or sharpens the response of the whole sound and a
// region that ignores velocity keeps ignoring it.
export const maximumSensitivity = 2;
export const curvePower = (code = 0) =>
  code === 2 ? 0 : code === 1 ? 2 : code >= 3 ? (code - 3) * 0.02 : 1;
// The power the board can play: it stops at velocity squared.
export const playedPower = (code = 0, sensitivity = 1) =>
  Math.min(2, curvePower(code) * sensitivity);
// The code stored for a region, with the sound's sensitivity folded in.
export const storedCurve = (code = 0, sensitivity = 1) =>
  sensitivity === 1 || code === 2
    ? code
    : 3 + Math.round(50 * playedPower(code, sensitivity));
export const velocityLevel = (code = 0, velocity = 127, sensitivity = 1) =>
  (velocity / 127) ** curvePower(storedCurve(code, sensitivity));
export const curveName = (code = 0) =>
  code === 0
    ? "Follows velocity"
    : code === 1 || code === 103
      ? "Velocity squared"
      : code === 2
        ? "Ignores velocity"
        : `Power ${curvePower(code).toFixed(2)}`;
