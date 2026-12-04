/**
 * Rest between sets: logging a set starts a countdown, so it's clear
 * when to rest and when to go again. A window event keeps the logger
 * and the on-screen timer apart; the timer bar listens.
 */
export const REST_EVENT = "p365:rest";
export const REST_TIMER_KEY = "p365.restTimer";

export type RestDetail = { seconds: number; name: string };

export function startRest(detail: RestDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<RestDetail>(REST_EVENT, { detail }));
}

/** On unless turned off on this device. */
export function restTimerEnabled(): boolean {
  if (sessionChoice !== null) return sessionChoice;
  try {
    return window.localStorage.getItem(REST_TIMER_KEY) !== "off";
  } catch {
    return true;
  }
}

const PREF_EVENT = "p365:rest-pref";
let sessionChoice: boolean | null = null;

export function setRestTimerEnabled(on: boolean): void {
  sessionChoice = on;
  try {
    window.localStorage.setItem(REST_TIMER_KEY, on ? "on" : "off");
  } catch {
    // Private mode: it still holds for this visit.
  }
  window.dispatchEvent(new Event(PREF_EVENT));
}

/** For useSyncExternalStore: the switch, kept in step across cards. */
export function subscribeRestPref(onChange: () => void): () => void {
  window.addEventListener(PREF_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(PREF_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** "1:30", "0:45" */
export function formatRest(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
