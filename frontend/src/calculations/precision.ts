/** Width rounding/precision settings — requested as a new "Précisions" tab:
 * a construction-tolerance-style rounding (step in millimeters, always up or
 * always down, never to the nearest — "round down" means never overstate
 * the available width, "round up" the opposite, so the direction is a real
 * engineering choice, not cosmetic) applied to every measured width before
 * any downstream calculation (ratios, comparatif, both exports), plus a
 * separate, purely cosmetic number of displayed decimals. */

import type { Band, WidthSample } from "../types/domain";
import type { LogEntry } from "../engine/log";
import { minOf, maxOf } from "../engine/arrayUtils";

export type RoundingDirection = "up" | "down";

export interface PrecisionSettings {
  decimals: 0 | 1 | 2 | 3;
  roundingStepMm: number;
  roundingDirection: RoundingDirection;
}

export const DEFAULT_PRECISION: PrecisionSettings = {
  decimals: 2,
  roundingStepMm: 1,
  roundingDirection: "down",
};

/** Rounds a width (in meters) to the nearest multiple of the configured
 * step (entered in millimeters — the usual unit for a construction
 * tolerance), always in the requested direction. A step of 0 (or less)
 * disables rounding entirely rather than dividing by zero. The small
 * epsilon nudge guards against a width that's already (within float
 * error) an exact multiple of the step from rounding the wrong way. */
export function roundWidth(widthM: number, stepMm: number, direction: RoundingDirection): number {
  if (!(stepMm > 0)) return widthM;
  const stepM = stepMm / 1000;
  const steps = widthM / stepM;
  const rounded = direction === "up" ? Math.ceil(steps - 1e-9) : Math.floor(steps + 1e-9);
  return rounded * stepM;
}

export function applyRoundingToSamples(samples: WidthSample[], settings: PrecisionSettings): WidthSample[] {
  if (!(settings.roundingStepMm > 0)) return samples;
  return samples.map((s) =>
    s.width_m == null ? s : { ...s, width_m: roundWidth(s.width_m, settings.roundingStepMm, settings.roundingDirection) },
  );
}

/** Recomputes each band's width_min/width_mean/width_max from its own
 * (already-rounded) samples, rather than rounding the extractor's original
 * min/mean/max independently — a sample sitting right at a rounding
 * boundary can change which one is actually the min or max. */
export function recomputeBandStats(bands: Band[], samples: WidthSample[]): Band[] {
  const widthsByBand = new Map<string, number[]>();
  for (const s of samples) {
    if (s.width_m == null || !s.band_id) continue;
    if (!widthsByBand.has(s.band_id)) widthsByBand.set(s.band_id, []);
    widthsByBand.get(s.band_id)!.push(s.width_m);
  }
  return bands.map((b) => {
    const widths = widthsByBand.get(b.band_id) ?? [];
    return {
      ...b,
      width_min: widths.length ? minOf(widths) : null,
      width_max: widths.length ? maxOf(widths) : null,
      width_mean: widths.length ? widths.reduce((a, c) => a + c, 0) / widths.length : null,
    };
  });
}

/** `value == null ? "–" : value.toFixed(decimals)`, factored out so every
 * table/export reads the same configurable decimal count instead of a
 * hardcoded .toFixed(2) sprinkled across components. */
export function formatWidth(value: number | null | undefined, decimals: number): string {
  return value == null ? "–" : value.toFixed(decimals);
}

/** Records the currently active précisions settings as a journal entry —
 * requested explicitly ("rajoute ces informations dans le journal") so
 * anyone reading the journal later knows how the widths they're looking at
 * were rounded, without having to go check the Précisions tab. Recomputed
 * live (not captured once at extraction time) so it never goes stale if the
 * settings are changed afterward without re-extracting. */
export function precisionLogEntry(settings: PrecisionSettings): LogEntry {
  const roundingText =
    settings.roundingStepMm > 0
      ? `arrondies au ${settings.roundingStepMm} mm le plus proche, toujours ${
          settings.roundingDirection === "up" ? "vers le haut" : "vers le bas"
        }`
      : "non arrondies";
  return {
    context: "Paramètres de précision",
    message: `Largeurs ${roundingText}, affichées avec ${settings.decimals} décimale(s).`,
  };
}
