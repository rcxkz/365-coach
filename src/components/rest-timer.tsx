"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  formatRest,
  REST_EVENT,
  restTimerEnabled,
  setRestTimerEnabled,
  subscribeRestPref,
  type RestDetail,
} from "@/lib/rest-timer";

type Rest = { endsAt: number; total: number; name: string };

/**
 * The rest-between-sets timer: a switch that sits with the session, and
 * a bar above the nav while resting. Time comes from a fixed end, so a
 * locked phone or a switched app doesn't lose count. When rest is up it
 * says so plainly, with a buzz and a short tone where the phone allows.
 */
export function RestTimer() {
  const enabled = useSyncExternalStore(subscribeRestPref, restTimerEnabled, () => true);
  const [rest, setRest] = useState<Rest | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const audio = useRef<AudioContext | null>(null);
  const alerted = useRef(false);

  useEffect(() => {
    function onRest(event: Event) {
      const { seconds, name } = (event as CustomEvent<RestDetail>).detail;
      if (!restTimerEnabled() || seconds <= 0) return;
      // Set up sound inside the tap, the only time phones allow it.
      try {
        audio.current ??= new AudioContext();
        void audio.current.resume();
      } catch {
        audio.current = null;
      }
      alerted.current = false;
      setNow(Date.now());
      setRest({ endsAt: Date.now() + seconds * 1000, total: seconds, name });
    }
    window.addEventListener(REST_EVENT, onRest);
    return () => window.removeEventListener(REST_EVENT, onRest);
  }, []);

  useEffect(() => {
    if (!rest) return;
    const tick = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(tick);
  }, [rest]);

  const left = rest ? (rest.endsAt - now) / 1000 : 0;
  const done = rest !== null && left <= 0;

  useEffect(() => {
    if (!done || alerted.current) return;
    alerted.current = true;
    navigator.vibrate?.([200, 100, 200]);
    const context = audio.current;
    if (context) {
      const tone = context.createOscillator();
      const gain = context.createGain();
      tone.frequency.value = 880;
      gain.gain.setValueAtTime(0.2, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.6);
      tone.connect(gain).connect(context.destination);
      tone.start();
      tone.stop(context.currentTime + 0.6);
    }
    // Out of the way once it's been seen.
    const hide = window.setTimeout(() => setRest(null), 15000);
    return () => window.clearTimeout(hide);
  }, [done]);

  function toggle() {
    const next = !enabled;
    setRestTimerEnabled(next);
    if (!next) setRest(null);
  }

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        aria-pressed={enabled}
        className="mb-3 flex items-center gap-1.5 text-xs text-muted-foreground"
      >
        <Timer className="h-3.5 w-3.5" aria-hidden />
        Rest timer: {enabled ? "on" : "off"}
        <span className="underline underline-offset-4">{enabled ? "Turn off" : "Turn on"}</span>
      </button>

      {rest && (
        <div
          role="timer"
          aria-live={done ? "assertive" : "off"}
          className={
            "fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-border " +
            (done ? "bg-highlight text-background" : "bg-background")
          }
        >
          <div className="mx-auto flex w-full max-w-md items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className={"text-xs " + (done ? "" : "text-muted-foreground")}>
                {done ? "Rest's done" : `Resting · ${rest.name}`}
              </p>
              <p className="figure text-2xl leading-tight">
                {done ? "Start your next set" : formatRest(left)}
              </p>
              {!done && (
                <div className="mt-1.5 h-1 w-full bg-border">
                  <div
                    className="h-1 bg-highlight transition-[width] duration-200"
                    style={{ width: `${Math.min(100, (left / rest.total) * 100)}%` }}
                  />
                </div>
              )}
            </div>
            {!done && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRest({ ...rest, endsAt: rest.endsAt + 30000, total: rest.total + 30 })}
              >
                +30s
              </Button>
            )}
            <Button
              variant={done ? "secondary" : "outline"}
              size="sm"
              onClick={() => setRest(null)}
            >
              {done ? "OK" : "Skip rest"}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
