"use client";

import { useState, useTransition } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { logSetAction, unlogSetAction } from "@/app/workout/actions";
import { Button } from "@/components/ui/button";
import type { SetLog } from "@/data/repos/workouts";
import { defaultRepsFor, measureFor } from "@/domain/targets";
import { dropQueued, enqueue } from "@/lib/offline-queue";
import { startRest } from "@/lib/rest-timer";

type LocalSet = { setNumber: number; reps: number; weightKg: number | null };

/**
 * Tap-first set logging: tapping a set chip logs it at the current
 * stepper values (pre-filled from the plan), so a session that went
 * exactly to plan is one tap per set. Tapping a logged chip un-logs it
 * again, so a mistap is never stuck.
 *
 * Taps apply locally first and are queued if the write fails — gym
 * signal drops mid-session and the log must survive it (offline-queue).
 */
export function SetLogger({
  exerciseId,
  targetSets,
  targetReps,
  targetWeightKg,
  sets,
  disabled,
  restSeconds,
  name,
}: {
  exerciseId: number;
  targetSets: number;
  targetReps: string;
  targetWeightKg: number | null;
  sets: SetLog[];
  disabled?: boolean;
  /** Suggested rest after each set; starts the rest timer when logged. */
  restSeconds?: number;
  name?: string;
}) {
  const measure = measureFor(targetReps);
  const [reps, setReps] = useState(() => defaultRepsFor(targetReps));
  const [weight, setWeight] = useState<number | null>(targetWeightKg);
  const [isPending, startTransition] = useTransition();
  // Local truth for this session; server rows seed it, taps update it
  // instantly so the UI never waits on the network.
  const [local, setLocal] = useState<LocalSet[]>(() =>
    sets.map((set) => ({
      setNumber: set.setNumber,
      reps: set.reps,
      weightKg: set.weightKg,
    })),
  );

  const logged = new Map(local.map((set) => [set.setNumber, set]));
  const allLogged = logged.size >= targetSets;

  function logSet(setNumber: number) {
    setLocal((current) => [
      ...current.filter((set) => set.setNumber !== setNumber),
      { setNumber, reps, weightKg: weight },
    ]);
    if (restSeconds) startRest({ seconds: restSeconds, name: name ?? "next set" });
    startTransition(async () => {
      try {
        await logSetAction(exerciseId, setNumber, reps, weight);
        dropQueued(exerciseId, setNumber);
      } catch {
        enqueue({
          action: "log",
          exerciseId,
          setNumber,
          reps,
          weightKg: weight,
        });
      }
    });
  }

  function unlogSet(set: LocalSet) {
    // Re-seed the steppers so adjust-and-relog is natural.
    setReps(set.reps);
    setWeight(set.weightKg);
    setLocal((current) =>
      current.filter((item) => item.setNumber !== set.setNumber),
    );
    startTransition(async () => {
      try {
        await unlogSetAction(exerciseId, set.setNumber);
        dropQueued(exerciseId, set.setNumber);
      } catch {
        enqueue({
          action: "unlog",
          exerciseId,
          setNumber: set.setNumber,
          reps: set.reps,
          weightKg: set.weightKg,
        });
      }
    });
  }

  return (
    <div className="mt-3 flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: targetSets }, (_, index) => {
          const setNumber = index + 1;
          const set = logged.get(setNumber);
          return (
            <Button
              key={setNumber}
              // Done reads at a glance mid-set: filled with a tick, against
              // outlined to-do sets. Tapping a done set still undoes it.
              variant={set ? "default" : "outline"}
              size="sm"
              disabled={disabled}
              onClick={() => (set ? unlogSet(set) : logSet(setNumber))}
              aria-label={
                set
                  ? `Set ${setNumber} logged: ${measure.format(set.reps)} — tap to undo`
                  : `Log set ${setNumber}`
              }
            >
              {set
                ? `${measure.unit === "reps" ? set.reps : measure.format(set.reps)}${set.weightKg ? ` × ${set.weightKg}kg` : ""}`
                : `Set ${setNumber}`}
              {set && <Check className="h-3.5 w-3.5" aria-hidden />}
            </Button>
          );
        })}
      </div>
      {!allLogged && !disabled && (
        <div className="flex items-center gap-4 text-sm text-muted-foreground">
          <span className="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label={`Less (${measure.unit})`} onClick={() => setReps((r) => Math.max(1, r - measure.step))}>
              <Minus className="h-3 w-3" />
            </Button>
            {measure.format(reps)}
            <Button variant="ghost" size="icon-sm" aria-label={`More (${measure.unit})`} onClick={() => setReps((r) => r + measure.step)}>
              <Plus className="h-3 w-3" />
            </Button>
          </span>
          {/* Always there: a lift with no planned load still gets one logged. */}
          <span className="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label="Less weight" onClick={() => setWeight((w) => (w ? Math.max(0, w - 1) : null))}>
              <Minus className="h-3 w-3" />
            </Button>
            <label className="flex items-center gap-0.5">
              <span className="sr-only">Weight in kilograms</span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step={0.5}
                placeholder="—"
                value={weight ?? ""}
                onChange={(event) => setWeight(parseWeight(event.target.value))}
                className="figure w-12 rounded-md border border-border bg-transparent px-1.5 py-1 text-center text-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
              />
              kg
            </label>
            <Button variant="ghost" size="icon-sm" aria-label="More weight" onClick={() => setWeight((w) => (w ?? 0) + 1)}>
              <Plus className="h-3 w-3" />
            </Button>
          </span>
          {isPending && <span className="sr-only">Saving</span>}
        </div>
      )}
    </div>
  );
}

/** Empty means no weight (bodyweight); anything else is kg, never negative. */
export function parseWeight(text: string): number | null {
  const value = Number.parseFloat(text.replace(",", "."));
  if (!text.trim() || !Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 2) / 2;
}
