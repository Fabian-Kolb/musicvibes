// Automatic render resolution ("Qualität: Auto").
//
// A slow frame alone does not say what was slow. Lowering the picture's resolution only
// helps when the picture itself takes the time, so where the graphics card can tell
// (gpu = seconds it spent on the picture), that decides. gpu = 0 means unknown.

export const AUTO_MAX = 0.75;
const STEP = 0.05;

export function nextScale(scale, { frame, budget, gpu = 0, min }) {
  if (scale < min) return min;
  const pictureIsSlow = gpu <= 0 || gpu > budget * 0.5;
  if (frame > budget * 1.33 && pictureIsSlow) return Math.max(min, scale - STEP);
  // Go up again when frames arrive on time, and only if the next step still fits.
  const next = Math.min(AUTO_MAX, scale + STEP);
  const fits = gpu <= 0 || gpu * (next / scale) ** 2 < budget * 0.5;
  if (frame < budget * 1.05 && fits) return next;
  return scale;
}
