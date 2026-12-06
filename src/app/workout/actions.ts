"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { describeForToday, generateDay, swapExerciseForToday } from "@/ai/generate-day";
import {
  upsertExerciseUserState,
} from "@/data/repos/exercises";
import { addPainFlag, resolvePainFlag } from "@/data/repos/pain";
import { getDayActions, setActionStatus } from "@/data/repos/today";
import {
  deleteSetLog,
  deleteUnloggedWorkoutExercise,
  getWorkoutByDate,
  includeAllExercises,
  insertWorkoutExercise,
  logSet,
  setIncludedExercises,
  setWorkoutStatus,
  updateWorkoutExercise,
  workoutExerciseExists,
} from "@/data/repos/workouts";
import { shortenWorkout } from "@/domain/shorten";
import { addDaysISO, todayInTimeZone } from "@/domain/dates";
import { GONE } from "@/lib/offline-queue";
import { requireSession } from "@/lib/require-session";

function refresh() {
  revalidatePath("/workout");
  revalidatePath("/workout/past");
  revalidatePath("/");
}

/**
 * Every session action takes the date it applies to. Today is the
 * common case, but the same buttons drive a backdated session on
 * /workout?date=…, and hardcoding "today" is what made backdating
 * impossible in the first place.
 */
function workoutPath(date: string, today: string): string {
  return date === today ? "/workout" : `/workout?date=${date}`;
}

export async function logSetAction(
  exerciseId: number,
  setNumber: number,
  reps: number,
  weightKg: number | null,
): Promise<typeof GONE | void> {
  await requireSession();
  // The exercise can be gone by the time a queued tap replays (removed
  // with "Not for me", or a different session): nothing to log against.
  if (!(await workoutExerciseExists(exerciseId))) return GONE;
  await logSet(exerciseId, { setNumber, reps, weightKg });
  refresh();
}

export async function unlogSetAction(
  exerciseId: number,
  setNumber: number,
): Promise<void> {
  await requireSession();
  await deleteSetLog(exerciseId, setNumber);
  refresh();
}

export async function shortenSession(date: string): Promise<void> {
  await requireSession();
  const workout = await getWorkoutByDate(date);
  if (!workout) return;
  const kept = shortenWorkout(workout.exercises);
  await setIncludedExercises(
    workout.id,
    kept.map((exercise) => exercise.id),
  );
  refresh();
}

export async function restoreFullSession(date: string): Promise<void> {
  await requireSession();
  const workout = await getWorkoutByDate(date);
  if (!workout) return;
  await includeAllExercises(workout.id);
  refresh();
}

export async function finishWorkout(date: string): Promise<void> {
  await requireSession();
  const workout = await getWorkoutByDate(date);
  if (!workout) return;
  await setWorkoutStatus(workout.id, "completed");
  const actions = await getDayActions(date);
  const workoutAction = actions.find(
    (action) => action.workoutId === workout.id,
  );
  if (workoutAction) await setActionStatus(workoutAction.id, "done");
  refresh();
  redirect(date === todayInTimeZone() ? "/" : "/workout/past?logged=1");
}

/**
 * Not today. Marks the session skipped rather than leaving it hanging
 * as planned forever — and because a skipped session doesn't consume
 * its rotation slot (T1), the same session comes round again rather
 * than being quietly lost from the fortnight.
 */
export async function skipSession(date: string): Promise<void> {
  await requireSession();
  const workout = await getWorkoutByDate(date);
  if (!workout) return;
  await setWorkoutStatus(workout.id, "skipped");

  const actions = await getDayActions(date);
  const workoutAction = actions.find(
    (action) => action.workoutId === workout.id,
  );
  if (workoutAction) await setActionStatus(workoutAction.id, "skipped");

  refresh();
  redirect(date === todayInTimeZone() ? "/?skipped=1" : "/workout/past");
}

/** Changed your mind — the session goes back to being today's. */
export async function unskipSession(date: string): Promise<void> {
  await requireSession();
  const workout = await getWorkoutByDate(date);
  if (!workout) return;
  await setWorkoutStatus(workout.id, "planned");

  const actions = await getDayActions(date);
  const workoutAction = actions.find(
    (action) => action.workoutId === workout.id,
  );
  if (workoutAction) await setActionStatus(workoutAction.id, "pending");

  refresh();
  redirect(workoutPath(date, todayInTimeZone()));
}

/**
 * Ask for a different session. generateDay deletes the day's workout
 * before rewriting it, which cascades to set logs — so this refuses
 * outright once anything is logged (T2). Adapting the session is the
 * right tool at that point, and it's already built.
 */
export async function resuggestSession(date: string): Promise<void> {
  await requireSession();
  const today = todayInTimeZone();
  const base = workoutPath(date, today);
  const join = base.includes("?") ? "&" : "?";

  const workout = await getWorkoutByDate(date);
  if (!workout) redirect(base);

  const logged = workout.exercises.some(
    (exercise) => exercise.sets.length > 0,
  );
  if (logged) redirect(`${base}${join}resuggest=logged`);

  const before = workout.exercises.flatMap((exercise) =>
    exercise.libraryExerciseId
      ? [{ libraryExerciseId: exercise.libraryExerciseId, name: exercise.name }]
      : [],
  );
  // Same session type, different exercises: a session they picked
  // stays picked.
  await generateDay(date, { swapOut: before, entryKey: workout.rotationKey ?? undefined });
  refresh();
  // When the gated list had nothing else to offer, say so rather than
  // claim a change that didn't happen.
  const after = await getWorkoutByDate(date);
  const oldIds = new Set(before.map((exercise) => exercise.libraryExerciseId));
  const changed = after?.exercises.some(
    (exercise) => !exercise.libraryExerciseId || !oldIds.has(exercise.libraryExerciseId),
  );
  redirect(`${base}${join}resuggest=${changed ? "done" : "same"}`);
}

/**
 * Train a different session from the plan today (a push day instead of
 * mobility). Same rule as the swap: refused once sets are logged. The
 * rotation isn't touched, so the session passed over stays next.
 */
export async function chooseSession(date: string, entryKey: string): Promise<void> {
  await requireSession();
  const today = todayInTimeZone();
  const base = workoutPath(date, today);
  const join = base.includes("?") ? "&" : "?";

  const workout = await getWorkoutByDate(date);
  if (!workout) redirect(base);
  if (workout.exercises.some((exercise) => exercise.sets.length > 0)) {
    redirect(`${base}${join}resuggest=logged`);
  }

  await generateDay(date, { entryKey });
  refresh();
  const after = await getWorkoutByDate(date);
  redirect(`${base}${join}resuggest=${after?.rotationKey === entryKey ? "chosen" : "held"}`);
}

export async function addPainFlagAction(
  location: string,
  severity: number,
): Promise<void> {
  await requireSession();
  await addPainFlag({ location, severity });
  refresh();
}

export async function resolvePainFlagAction(id: number): Promise<void> {
  await requireSession();
  await resolvePainFlag(id);
  refresh();
}

/** How long "skip for now" keeps an exercise out of plans. */
const SKIP_FOR_NOW_DAYS = 28;

/**
 * "Not for me" means not today: swap in another option for the same
 * slot. Future plans are untouched.
 */
export async function swapExercise(date: string, workoutExerciseId: number): Promise<void> {
  await requireSession();
  const today = todayInTimeZone();
  const base = workoutPath(date, today);
  const join = base.includes("?") ? "&" : "?";
  const before = (await getWorkoutByDate(date))?.exercises.find((e) => e.id === workoutExerciseId);
  const result = await swapExerciseForToday(date, workoutExerciseId);
  refresh();
  // What it was, so the notice can offer to put it back.
  const undo =
    result === "swapped" && before?.libraryExerciseId
      ? `&row=${workoutExerciseId}&was=${before.libraryExerciseId}&kg=${before.targetWeightKg ?? ""}`
      : `&row=${workoutExerciseId}`;
  redirect(`${base}${join}exercise=${result}${undo}#exercise-change`);
}

/**
 * "Skip for now": out of today's session and out of plans for about
 * four weeks, then it comes back on its own. Settings can bring it back
 * sooner.
 */
export async function skipExerciseForNow(
  date: string,
  workoutExerciseId: number,
  libraryExerciseId: string,
): Promise<void> {
  await requireSession();
  const today = todayInTimeZone();
  const base = workoutPath(date, today);
  const join = base.includes("?") ? "&" : "?";
  const before = (await getWorkoutByDate(date))?.exercises.find((e) => e.id === workoutExerciseId);
  const removed = await deleteUnloggedWorkoutExercise(workoutExerciseId);
  if (!removed) redirect(`${base}${join}exercise=logged`);
  await upsertExerciseUserState({
    exerciseId: libraryExerciseId,
    restUntil: addDaysISO(today, SKIP_FOR_NOW_DAYS),
  });
  refresh();
  redirect(
    `${base}${join}exercise=skipped&pos=${before?.position ?? 0}&was=${libraryExerciseId}&kg=${before?.targetWeightKg ?? ""}#exercise-change`,
  );
}

/** Undo "not for me": the swapped-in exercise goes back to what it was. */
export async function undoSwap(
  date: string,
  workoutExerciseId: number,
  libraryExerciseId: string,
  weightKg: string,
): Promise<void> {
  await requireSession();
  const base = workoutPath(date, todayInTimeZone());
  const join = base.includes("?") ? "&" : "?";
  const row = (await getWorkoutByDate(date))?.exercises.find((e) => e.id === workoutExerciseId);
  const was = await describeForToday(date, libraryExerciseId, parseKg(weightKg));
  // Once sets are logged on the swap, it stays — undoing would lose them.
  if (row && row.sets.length === 0 && was) {
    await updateWorkoutExercise(row.id, {
      libraryExerciseId: was.libraryExerciseId,
      name: was.name,
      targetSets: was.targetSets,
      targetReps: was.targetReps,
      targetWeightKg: was.targetWeightKg ?? null,
      note: was.note ?? null,
    });
  }
  refresh();
  redirect(`${base}${join}exercise=restored&row=${workoutExerciseId}#exercise-change`);
}

/** Undo "skip for now": back in today's session where it was, and no rest. */
export async function undoSkip(
  date: string,
  position: number,
  libraryExerciseId: string,
  weightKg: string,
): Promise<void> {
  await requireSession();
  const base = workoutPath(date, todayInTimeZone());
  const join = base.includes("?") ? "&" : "?";
  const workout = await getWorkoutByDate(date);
  const was = await describeForToday(date, libraryExerciseId, parseKg(weightKg));
  const already = workout?.exercises.some((e) => e.libraryExerciseId === libraryExerciseId);
  if (workout && was && !already) {
    await insertWorkoutExercise(workout.id, position, was);
  }
  await upsertExerciseUserState({ exerciseId: libraryExerciseId, restUntil: null });
  refresh();
  redirect(`${base}${join}exercise=restored#exercise-change`);
}

function parseKg(value: string): number | null {
  const kg = Number.parseFloat(value);
  return Number.isFinite(kg) && kg > 0 ? kg : null;
}
