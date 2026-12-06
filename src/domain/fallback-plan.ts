import type { Candidate, SectionCandidates } from "./candidates";
import type { ExerciseCategory } from "./exercises";
import type { SessionTemplate, SessionType } from "./templates";

/**
 * Rules-only session composition (doc 12 failure behaviour, decision
 * D11): when AI is unavailable, the rotation still produces a complete,
 * safe session from the filtered candidates — the morning is never
 * empty. No judgment, no prompts: deterministic picks with the
 * library's prescription defaults.
 */

export interface FallbackExercise {
  libraryExerciseId: string;
  name: string;
  targetSets: number;
  targetReps: string;
  inShortVersion: boolean;
  note: string | null;
}

/** Sections whose exercises survive the shortened 30-minute variant. */
const SHORT_VERSION_ROLES = new Set([
  "Primary Pull",
  "Primary Push",
  "Row",
  "Press",
  // Split days keep a second main lift, so a bodyweight setup with no
  // row or press still gets a real 30-minute session.
  "Second Pull",
  "Second Press",
  // Holds take a couple of minutes and are the point of the knee block.
  "Knee Hold",
  "Primary Squat",
  "Hinge",
  "Upper Compound",
  "Lower Compound",
  "Skill Practice",
  "Zone 2",
  "Core",
  "Mobility",
  "Light Movement",
]);

/**
 * Working sections prefer exercises native to the session's type — a
 * strength slot shouldn't fall to a loaded mobility drill just because
 * it scores as "harder".
 */
const PREFERRED_CATEGORIES: Record<SessionType, ExerciseCategory[]> = {
  strength: ["strength", "calisthenics"],
  hybrid: ["strength", "calisthenics", "athleticism"],
  skill: ["calisthenics"],
  athletic: ["athleticism"],
  conditioning: ["conditioning"],
  recovery: ["mobility", "restoration", "conditioning"],
};

/** Sections that prepare or restore — pick easy, not capable. */
const GENTLE_PLACEMENTS = new Set([
  "warm_up",
  "activation",
  "cooldown",
  "restoration",
]);

function isGentleSection(placements: string[]): boolean {
  return placements.every((placement) => GENTLE_PLACEMENTS.has(placement));
}

/**
 * Deterministic pick without a coach's judgment. Working sections take
 * the most capable option within difficulty ≤ 3 and risk ≤ 3 (lowest
 * risk on ties; falls back to lowest risk if the cap excludes all).
 * Gentle sections (warm-up, activation, cooldown, restoration) take the
 * lowest recovery cost and difficulty instead — an ice bath should
 * never beat the sauna just for being harder.
 */
function pickCandidate(
  candidates: Candidate[],
  usedIds: Set<string>,
  gentle: boolean,
  preferredCategories: ExerciseCategory[],
  avoidIds: ReadonlySet<string>,
): Candidate | null {
  const unused = candidates.filter((c) => !usedIds.has(c.exercise.id));
  if (unused.length === 0) return null;
  // Asked for something different: anything new beats a repeat, and a
  // repeat beats an empty slot.
  const different = unused.filter((c) => !avoidIds.has(c.exercise.id));
  const fresh = different.length > 0 ? different : unused;

  if (gentle) {
    return fresh.reduce((best, current) => {
      const b = best.exercise;
      const c = current.exercise;
      if (c.recoveryCost !== b.recoveryCost) {
        return c.recoveryCost < b.recoveryCost ? current : best;
      }
      if (c.difficulty !== b.difficulty) {
        return c.difficulty < b.difficulty ? current : best;
      }
      return c.riskLevel < b.riskLevel ? current : best;
    });
  }

  let capped = fresh.filter(
    (c) => c.exercise.difficulty <= 3 && c.exercise.riskLevel <= 3,
  );
  const preferred = capped.filter((c) =>
    preferredCategories.includes(c.exercise.category),
  );
  if (preferred.length > 0) capped = preferred;
  const pool = capped.length > 0 ? capped : fresh;
  return pool.reduce((best, current) => {
    if (capped.length === 0) {
      return current.exercise.riskLevel < best.exercise.riskLevel
        ? current
        : best;
    }
    if (current.exercise.difficulty !== best.exercise.difficulty) {
      return current.exercise.difficulty > best.exercise.difficulty
        ? current
        : best;
    }
    return current.exercise.riskLevel < best.exercise.riskLevel
      ? current
      : best;
  });
}

/**
 * A push-led session ("Push-dominant" in the rotation's emphasis) puts
 * each push block ahead of the pull block it's paired with, so a push
 * day opens with pressing even without the coach.
 */
function orderForEmphasis(
  sections: SectionCandidates[],
  emphasis: string | undefined,
): SectionCandidates[] {
  if (!emphasis || !/push/i.test(emphasis)) return sections;
  const ordered = [...sections];
  for (let i = 0; i < ordered.length - 1; i++) {
    if (/pull/i.test(ordered[i].section.role) && /push/i.test(ordered[i + 1].section.role)) {
      [ordered[i], ordered[i + 1]] = [ordered[i + 1], ordered[i]];
      i++;
    }
  }
  return ordered;
}

/**
 * `avoidIds` (the session being swapped out) steers each slot to a
 * different exercise where the gated list has one, so "suggest a
 * different one" never hands back the same session.
 */
export function composeFallbackSession(
  template: SessionTemplate,
  sections: SectionCandidates[],
  avoidIds: readonly string[] = [],
  emphasis?: string,
): FallbackExercise[] {
  const avoid = new Set(avoidIds);
  const usedIds = new Set<string>();
  const exercises: FallbackExercise[] = [];
  const preferredCategories = PREFERRED_CATEGORIES[template.sessionType];

  for (const { section, candidates } of orderForEmphasis(sections, emphasis)) {
    if (section.optional) continue;
    const gentle = isGentleSection(section.placements);
    for (let slot = 0; slot < section.count; slot++) {
      const pick = pickCandidate(candidates, usedIds, gentle, preferredCategories, avoid);
      if (!pick) break;
      usedIds.add(pick.exercise.id);
      exercises.push(toFallbackExercise(pick, section.role));
    }
  }
  return exercises;
}

export function toFallbackExercise(pick: Candidate, role: string): FallbackExercise {
  // Cautions on their own line, so the card can set them apart from the cue.
  const note = [pick.exercise.cues, ...pick.cautions].filter(Boolean).join("\n") || null;
  return {
    libraryExerciseId: pick.exercise.id,
    name: pick.exercise.name,
    targetSets: pick.exercise.setsMin,
    targetReps: pick.exercise.repsTarget,
    inShortVersion: SHORT_VERSION_ROLES.has(role),
    note,
  };
}

/**
 * "Not for me" on one exercise: another option for the same slot today,
 * from the same gated list, never one already in the session. Null when
 * the slot has nothing else to offer (or the exercise isn't on today's
 * list any more).
 */
export function pickAlternative(
  template: SessionTemplate,
  sections: SectionCandidates[],
  currentId: string,
  inSessionIds: readonly string[],
): FallbackExercise | null {
  const slot = sections.find(({ candidates }) =>
    candidates.some((candidate) => candidate.exercise.id === currentId),
  );
  if (!slot) return null;
  const pick = pickCandidate(
    slot.candidates,
    new Set([currentId, ...inSessionIds]),
    isGentleSection(slot.section.placements),
    PREFERRED_CATEGORIES[template.sessionType],
    new Set(),
  );
  return pick ? toFallbackExercise(pick, slot.section.role) : null;
}
