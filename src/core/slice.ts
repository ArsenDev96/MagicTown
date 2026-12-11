/**
 * Lets the browser handle input, paint and run its other tasks (Phase 3.18.2B): the town is built in the background
 * while the welcome screen is in use, so long work is cut into slices of a few milliseconds.
 */
export function yieldToMain(): Promise<void> {
  const sched = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (sched?.yield) return sched.yield();
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** A time budget for sliced work: `await slice.tick()` yields to the browser when the current slice is used up. */
export function sliceBudget(ms = 6) {
  let start = performance.now();
  return {
    async tick(): Promise<void> {
      if (performance.now() - start < ms) return;
      await yieldToMain();
      start = performance.now();
    },
  };
}

/** Runs a generator that yields between steps, giving the browser a turn whenever a slice of `ms` is used up. */
export async function runSliced(steps: Generator<void, void, void>, ms = 6): Promise<void> {
  let start = performance.now();
  for (;;) {
    if (steps.next().done) return;
    if (performance.now() - start >= ms) {
      await yieldToMain();
      start = performance.now();
    }
  }
}
