export function clampRpe(value: number): number {
  if (!Number.isFinite(value)) return 8;
  return Math.max(6, Math.min(10, value));
}

export function clampWeightKg(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, value);
}

export function roundToIncrementKg(weightKg: number, incrementKg: number): number {
  const inc = incrementKg > 0 ? incrementKg : 2.5;
  return Math.round(weightKg / inc) * inc;
}

export function estimateE1rmKg(weightKg: number, reps: number): number {
  // 0 rep : série chronométrée ou de distance (gainage, farmer walk), sans e1RM.
  if (!(reps >= 1)) return 0;
  const w = clampWeightKg(weightKg);
  const r = Math.max(1, Math.min(20, Math.floor(reps)));
  // Epley formula
  return w * (1 + r / 30);
}
