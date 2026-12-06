import type { TemplateSection } from "./templates";

/**
 * "Anything to strengthen?" (setup): a short block added to the days
 * that already load the legs, the way a physio would run it — holds
 * first (strength with almost no strain on the joint), then slow,
 * controlled single-leg work once a few sessions are banked. Little and
 * often: lower-body, full-body and recovery days, about three a week.
 */
export const STRENGTHEN_AREAS = ["knee"] as const;
export type StrengthenArea = (typeof STRENGTHEN_AREAS)[number];

export type StrengthenStage = "foundation" | "build";

/** Knee sessions logged before the single-leg work comes in (~2–3 weeks). */
export const KNEE_SESSIONS_TO_BUILD = 6;

interface Slot {
  role: string;
  foundation: string[];
  build: string[];
  /** Kept on recovery days, where the block is holds and hips only. */
  onRecovery: boolean;
}

const KNEE_BLOCK: Slot[] = [
  { role: "Knee Hold", foundation: ["wall_sit"], build: ["spanish_squat", "wall_sit"], onRecovery: true },
  {
    role: "Knee Control",
    foundation: ["terminal_knee_extension", "single_leg_balance"],
    build: ["step_down", "single_leg_balance"],
    onRecovery: false,
  },
  {
    role: "Knee Hips",
    foundation: ["side_leg_raise", "banded_side_walk"],
    build: ["banded_side_walk", "side_leg_raise"],
    onRecovery: true,
  },
];

/** Every exercise the knee block can use, for counting what's been done. */
export const KNEE_BLOCK_IDS: string[] = [
  ...new Set(KNEE_BLOCK.flatMap((slot) => [...slot.foundation, ...slot.build])),
];

const KNEE_DAYS = new Set(["lower_strength", "full_body_hybrid", "recovery"]);

/** Holds until enough sessions are banked; back to holds while the knee hurts. */
export function kneeStage(sessionsDone: number, kneePain: boolean): StrengthenStage {
  return !kneePain && sessionsDone >= KNEE_SESSIONS_TO_BUILD ? "build" : "foundation";
}

/**
 * The block's sections for a session, each limited to its own exercises.
 * Empty when the area isn't chosen or the day doesn't load the legs.
 */
export function strengthenSections(
  areas: readonly StrengthenArea[],
  templateId: string,
  stage: StrengthenStage,
): { section: TemplateSection; exerciseIds: string[] }[] {
  if (!areas.includes("knee") || !KNEE_DAYS.has(templateId)) return [];
  const recovery = templateId === "recovery";
  return KNEE_BLOCK.filter((slot) => !recovery || slot.onRecovery).map((slot) => ({
    section: { role: slot.role, placements: ["accessory"], count: 1 },
    exerciseIds: recovery ? slot.foundation : slot[stage],
  }));
}
