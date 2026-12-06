import { Fragment } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronDown, ChevronRight, Clock, RefreshCw } from "lucide-react";
import { listSessionChoices } from "@/ai/generate-day";
import {
  finishWorkout,
  resolvePainFlagAction,
  restoreFullSession,
  chooseSession,
  resuggestSession,
  skipExerciseForNow,
  swapExercise,
  undoSkip,
  undoSwap,
  shortenSession,
  skipSession,
  unskipSession,
} from "./actions";
import { ExerciseGuide } from "@/components/exercise-guide";
import { PainQuickAdd } from "@/components/pain-quick-add";
import { RestTimer } from "@/components/rest-timer";
import { SetLogger } from "@/components/set-logger";
import { Badge } from "@/components/ui/badge";
import { PendingButton } from "@/components/pending-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { UnitMark } from "@/components/unit-mark";
import { EXERCISE_LIBRARY } from "@/data/library";
import { listOpenPainFlags } from "@/data/repos/pain";
import { getProfile } from "@/data/repos/profile";
import { getWorkoutByDate } from "@/data/repos/workouts";
import { RAMP_SESSIONS } from "@/domain/comeback";
import { todayInTimeZone } from "@/domain/dates";

export const dynamic = "force-dynamic";

/**
 * A button here re-suggests the session with the coach — model calls that take tens of
 * seconds. Server actions inherit the page's limit, and the platform
 * default cut planning off part-way (the nightly cron hit the same
 * thing on 31 July), so the ceiling is stated rather than inherited.
 */
export const maxDuration = 300;

export const metadata = { title: "Workout" };

const LIBRARY_BY_ID = new Map(EXERCISE_LIBRARY.map((exercise) => [exercise.id, exercise]));

const RESUGGEST_NOTICE: Record<string, string> = {
  logged:
    "Sets are already logged for this one, so it stays put — swapping it now would delete them. Shorten it or adjust it from the check-in instead.",
  done: "Here's a different take on the same session: new exercises, same aim. Nothing lost.",
  chosen: "Your pick, built for today. The session it replaced stays next in line.",
  held: "Today's check-in points to an easier day, so the rotation's session stays. Try it another day.",
  same: "Today's options are narrow (equipment, or what you're protecting), so this is still the best fit. Adjust it from the check-in if you'd like it lighter.",
};

const EXERCISE_NOTICE: Record<string, string> = {
  swapped: "Swapped for another option in the same slot, just for today. Your plans don't change.",
  restored: "Put back as it was.",
  none: "Nothing else fits that slot today (equipment, or what you're protecting). Keep it light, or skip it for now.",
  skipped: "Left out for about four weeks, then it comes back on its own.",
  logged: "Sets are logged for that one, so it stays.",
};

export default async function WorkoutPage({
  searchParams,
}: {
  searchParams: Promise<{
    resuggest?: string;
    date?: string;
    exercise?: string;
    row?: string;
    pos?: string;
    was?: string;
    kg?: string;
  }>;
}) {
  const { resuggest, date: dateParam, exercise: exerciseNotice, row, pos, was, kg } = await searchParams;
  const today = todayInTimeZone();
  // A past date turns this into the backdating screen — same session,
  // same logger, just not today's.
  const date = dateParam && dateParam < today ? dateParam : today;
  const isPast = date !== today;
  const [workout, painFlags, choices] = await Promise.all([
    getWorkoutByDate(date),
    listOpenPainFlags(),
    isPast ? Promise.resolve([]) : listSessionChoices(date),
  ]);

  if (!workout) {
    return (
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
        <BackLink isPast={isPast} />
        <p className="mt-6 text-sm text-muted-foreground">
          {isPast
            ? "Nothing was planned that day, so there's no session to record against it."
            : "No workout planned for today. Rest counts as training too."}
        </p>
      </main>
    );
  }

  const otherSessions = choices.filter((choice) => choice.key !== workout.rotationKey);
  const included = workout.exercises.filter((e) => e.included);
  const notice = exerciseNoticeFor(
    { kind: exerciseNotice, row: Number(row), pos: Number(pos), was, kg: kg ?? "" },
    included,
    date,
  );
  const excluded = workout.exercises.filter((e) => !e.included);
  const shortened = excluded.length > 0;
  const completed = workout.status === "completed";
  const skipped = workout.status === "skipped";
  const totalSetsLogged = workout.exercises.reduce(
    (count, exercise) => count + exercise.sets.length,
    0,
  );
  const targetSetTotal = included.reduce(
    (count, exercise) => count + exercise.targetSets,
    0,
  );

  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <BackLink isPast={isPast} />

      <header className="mt-4 mb-6">
        <p className="eyebrow">
          {isPast
            ? formatPastDate(date)
            : completed
              ? "Session complete"
              : skipped
                ? "Skipped today"
                : "Today's session"}
        </p>
        <div className="mt-1.5 flex items-center gap-2">
          <h1 className="text-[1.75rem] font-normal leading-none">
            {workout.title}
          </h1>
          {completed && <Badge variant="secondary">Completed</Badge>}
          {workout.returnSession && !completed && (
            <Badge variant="secondary">
              Easing back in · {workout.returnSession} of {RAMP_SESSIONS}
            </Badge>
          )}
        </div>
        <div className="mt-3">
          <UnitMark
            filled={totalSetsLogged}
            total={targetSetTotal}
            tone={totalSetsLogged >= targetSetTotal ? "go" : "neutral"}
            label={`${totalSetsLogged} of ${targetSetTotal} sets logged`}
          />
        </div>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
          <Clock className="h-3.5 w-3.5" />
          {shortened
            ? "~30 min · shortened session"
            : `~${workout.durationMinutes ?? 45} min`}
          {workout.focus && <> · {workout.focus}</>}
        </p>
        {workout.rationale && (
          <p className="mt-2 text-sm text-muted-foreground">
            {workout.rationale}
          </p>
        )}
      </header>

      {resuggest && RESUGGEST_NOTICE[resuggest] && (
        <p className="mb-6 rounded-lg bg-secondary p-4 text-sm">
          {RESUGGEST_NOTICE[resuggest]}
        </p>
      )}

      {completed && (
        <p className="mb-6 rounded-lg bg-secondary p-4 text-sm">
          {workout.returnSession === 1
            ? `First session back — the hardest one is done. ${totalSetsLogged} sets logged.`
            : `Session banked — ${totalSetsLogged} sets logged.`}
          {shortened && " The shorter version was the right call today."}
        </p>
      )}

      {skipped && (
        <div className="mb-6 rounded-lg bg-secondary p-4">
          <p className="text-sm">
            Not today. This session stays due and will come round again — the
            rotation hasn&apos;t moved past it.
          </p>
          <form className="mt-3">
            <Button
              formAction={unskipSession.bind(null, date)}
              variant="outline"
              size="sm"
              type="submit"
            >
              Actually, I&apos;ll do it
            </Button>
          </form>
        </div>
      )}

      {!completed && workout.notes && (
        <p className="mb-6 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">
            Adjusted for today.{" "}
          </span>
          {workout.notes}
        </p>
      )}

      {!isPast && !completed && !skipped && <RestTimer />}
      <ul className="flex flex-col gap-3">
        {included.map((exercise, index) => (
          <Fragment key={exercise.id}>
          {notice && index === notice.at && <ExerciseNotice text={notice.text} undo={notice.undo} />}
          <li id={`exercise-${exercise.id}`} className="scroll-mt-4">
            <Card className="py-0">
              <CardContent className="p-4">
                <ExerciseGuide
                  name={exercise.name}
                  libraryExerciseId={exercise.libraryExerciseId}
                  cues={
                    exercise.libraryExerciseId
                      ? (LIBRARY_BY_ID.get(exercise.libraryExerciseId)?.cues ?? null)
                      : null
                  }
                  note={exercise.note}
                />
                <p className="figure mt-0.5 text-xs text-muted-foreground">
                  {exercise.targetSets} × {exercise.targetReps}
                  {exercise.targetWeightKg ? ` · ${exercise.targetWeightKg}kg` : ""}
                </p>
                {exercise.note &&
                  exercise.note.split("\n").map((line, index) =>
                    index === 0 ? (
                      <p key={index} className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                        {line}
                      </p>
                    ) : (
                      // Cautions sit apart from the cue, marked, so they're seen.
                      <p key={index} className="mt-1.5 flex gap-2 text-xs leading-relaxed">
                        <span aria-hidden className="mt-[0.4rem] h-1.5 w-1.5 shrink-0 rounded-full bg-highlight" />
                        {line}
                      </p>
                    ),
                  )}
                <SetLogger
                  // A swapped exercise keeps its row; start its logger fresh.
                  key={`${exercise.id}-${exercise.libraryExerciseId}`}
                  exerciseId={exercise.id}
                  targetSets={exercise.targetSets}
                  targetReps={exercise.targetReps}
                  targetWeightKg={exercise.targetWeightKg}
                  sets={exercise.sets}
                  disabled={completed || skipped}
                  restSeconds={
                    isPast
                      ? undefined
                      : exercise.libraryExerciseId
                        ? (LIBRARY_BY_ID.get(exercise.libraryExerciseId)?.restSeconds ?? 90)
                        : 90
                  }
                  name={exercise.name}
                />
                {exercise.libraryExerciseId &&
                  exercise.sets.length === 0 &&
                  !completed &&
                  !skipped &&
                  !isPast && (
                    <div className="mt-2 flex justify-end gap-4">
                      <form>
                        <PendingButton
                          pendingLabel="Finding another…"
                          formAction={swapExercise.bind(null, date, exercise.id)}
                          variant="link"
                          size="sm"
                          className="h-auto p-0 text-xs text-muted-foreground"
                          type="submit"
                        >
                          Not for me
                        </PendingButton>
                      </form>
                      <form>
                        <PendingButton
                          pendingLabel="Skipping…"
                          formAction={skipExerciseForNow.bind(null, date, exercise.id, exercise.libraryExerciseId)}
                          variant="link"
                          size="sm"
                          className="h-auto p-0 text-xs text-muted-foreground"
                          type="submit"
                        >
                          Skip for now
                        </PendingButton>
                      </form>
                    </div>
                  )}
              </CardContent>
            </Card>
          </li>
          </Fragment>
        ))}
        {notice && notice.at >= included.length && <ExerciseNotice text={notice.text} undo={notice.undo} />}
      </ul>

      {shortened && excluded.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Not today: {excluded.map((e) => e.name).join(", ")}
        </p>
      )}

      {!completed && !skipped && (
        <div className="mt-6 flex flex-col gap-3">
          <form>
            {shortened ? (
              <Button formAction={restoreFullSession.bind(null, date)} variant="outline" className="w-full" type="submit">
                Do the full session after all
              </Button>
            ) : (
              <Button formAction={shortenSession.bind(null, date)} variant="outline" className="w-full" type="submit">
                Short on time? Do the 30-minute version
              </Button>
            )}
          </form>
          <form>
            <Button formAction={finishWorkout.bind(null, date)} className="w-full" type="submit">
              Finish workout
            </Button>
          </form>

          <div className="flex gap-3">
            {/* Offered only while nothing is logged — swapping the session
                deletes it, so past that point the honest answer is no. */}
            {totalSetsLogged === 0 && (
              <form className="flex-1">
                <PendingButton pendingLabel="Finding another session…"
                  formAction={resuggestSession.bind(null, date)}
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  type="submit"
                >
                  <RefreshCw className="h-4 w-4" />
                  Suggest a different one
                </PendingButton>
              </form>
            )}
            <form className="flex-1">
              <Button
                formAction={skipSession.bind(null, date)}
                variant="ghost"
                size="sm"
                className="w-full"
                type="submit"
              >
                Not today
              </Button>
            </form>
          </div>
          <p className="text-center text-xs text-muted-foreground">
            Skipping doesn&apos;t lose the session — it comes round again.
          </p>

          {totalSetsLogged === 0 && !isPast && otherSessions.length > 0 && (
            <details className="group/pick rounded-lg border border-border">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
                Train something else today
                <ChevronDown aria-hidden className="h-4 w-4 text-muted-foreground transition-transform group-open/pick:rotate-180" />
              </summary>
              <div className="px-4 pb-4">
                <p className="mb-3 text-xs text-muted-foreground">
                  Pick any session from your plan. {workout.title} stays next in line, so nothing is missed.
                </p>
                <div className="flex flex-col gap-2">
                  {otherSessions.map((choice) =>
                    choice.allowed ? (
                      <form key={choice.key}>
                        <PendingButton
                          pendingLabel="Building it…"
                          formAction={chooseSession.bind(null, date, choice.key)}
                          variant="outline"
                          size="sm"
                          className="w-full justify-start"
                          type="submit"
                        >
                          {choice.label}
                        </PendingButton>
                      </form>
                    ) : (
                      <p key={choice.key} className="px-3 py-1.5 text-sm text-muted-foreground">
                        {choice.label} · not today, your check-in says go easier
                      </p>
                    ),
                  )}
                </div>
              </div>
            </details>
          )}
        </div>
      )}

      {!isPast && (
        <Link
          href="/workout/past"
          className="mt-8 flex items-center gap-3 border-y border-border py-4 transition-colors hover:bg-foreground/[0.02]"
        >
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Earlier sessions</p>
            <p className="mt-0.5 font-medium leading-snug">
              Trained and didn&apos;t log it?
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Record a past session in one tap.
            </p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Link>
      )}

      <section className="mt-8">
        <h2 className="eyebrow mb-3">
          Anything hurting?
        </h2>
        {painFlags.length > 0 && (
          <ul className="mb-3 flex flex-col gap-2">
            {painFlags.map((flag) => (
              <li key={flag.id} className="flex items-center justify-between text-sm">
                <span className="capitalize">
                  {flag.location} ({flag.severity}/5)
                  {flag.aggravatingMovement && (
                    <span className="text-muted-foreground"> — {flag.aggravatingMovement}</span>
                  )}
                </span>
                <form>
                  <Button formAction={resolvePainFlagAction.bind(null, flag.id)} variant="ghost" size="sm" type="submit">
                    Feeling fine now
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <PainQuickAdd protect={(await getProfile()).profile.protect} />
      </section>
    </main>
  );
}

function BackLink({ isPast }: { isPast: boolean }) {
  return (
    <Link
      href={isPast ? "/workout/past" : "/"}
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" /> {isPast ? "Earlier sessions" : "Today"}
    </Link>
  );
}

function formatPastDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(`${date}T00:00:00Z`));
}

type NoticeParams = { kind?: string; row: number; pos: number; was?: string; kg: string };

/**
 * Where the swap/skip message sits — in place of the exercise, so it's
 * in view after the tap — and what its Undo does.
 */
function exerciseNoticeFor(
  params: NoticeParams,
  included: { id: number; position: number; libraryExerciseId: string | null }[],
  date: string,
): { at: number; text: string; undo?: () => Promise<void> } | null {
  const text = params.kind ? EXERCISE_NOTICE[params.kind] : undefined;
  if (!text) return null;
  const byRow = included.findIndex((e) => e.id === params.row);
  const byWas = included.findIndex((e) => e.libraryExerciseId === params.was);
  const afterGap = included.findIndex((e) => e.position > params.pos);
  const at =
    byRow !== -1
      ? byRow
      : params.kind === "skipped"
        ? afterGap === -1 ? included.length : afterGap
        : byWas !== -1 ? byWas : 0;
  const undo =
    params.kind === "swapped" && params.was && byRow !== -1
      ? undoSwap.bind(null, date, params.row, params.was, params.kg)
      : params.kind === "skipped" && params.was
        ? undoSkip.bind(null, date, params.pos, params.was, params.kg)
        : undefined;
  return { at, text, undo };
}

function ExerciseNotice({ text, undo }: { text: string; undo?: () => Promise<void> }) {
  return (
    <li id="exercise-change" className="flex scroll-mt-4 items-center gap-3 rounded-lg bg-secondary p-4 text-sm">
      <p className="min-w-0 flex-1">{text}</p>
      {undo && (
        <form className="shrink-0">
          <PendingButton pendingLabel="Undoing…" formAction={undo} variant="outline" size="sm" type="submit">
            Undo
          </PendingButton>
        </form>
      )}
    </li>
  );
}
