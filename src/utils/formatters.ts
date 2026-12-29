/**
 * Shared display formatting helpers so delta/unit strings stay consistent
 * across Pit Wall, Drive HUD, Telemetry Lab, and Post-Race Reports.
 */
export function formatBrakeDeltaMeters(meters: number): string {
  const rounded = Math.round(Number.isFinite(meters) ? meters : 0);
  if (rounded === 0) return '0m';
  return rounded > 0 ? `+${rounded}m` : `${rounded}m`;
}

export function formatBrakeDeltaNote(meters: number): string {
  const rounded = Math.round(Number.isFinite(meters) ? meters : 0);
  if (rounded > 0) return 'Later than ref';
  if (rounded < 0) return 'Earlier than ref';
  return 'On ref mark';
}
