/**
 * Round controller (Phase 3.15): one room's current round and its timeline, on the server. It owns
 * every round transition and timer, and nothing else: which world, which players and how scores are
 * counted belong to the room (server/rooms.ts), which it tells about each change through
 * `RoundEvents`. Free-for-All uses it today; team modes and Infection can reuse it as it is, giving
 * their own scoring in `onFinish` (and, for Infection, calling `endEarly` when no alien is left).
 *
 *   loading ──(everyone ready, or the load timeout)──▶ countdown ──(3 s)──▶ active
 *   active ──(time up: completed, or the host: host-ended)──▶ results ──(host: Return to Lobby)──▶ returning
 *   loading / countdown / active ──(cancel)──▶ returning ──(ROUND_RETURN_MS)──▶ onReturn
 *
 * A rematch is a new Round (new id) in the same room; the old one is disposed first, so none of its
 * timers can fire into the new one. All times are server timestamps (Date.now()).
 */
import { ROUND_COUNTDOWN_MS, ROUND_LOAD_TIMEOUT_MS, ROUND_RETURN_MS, type RoundOutcome, type RoundState } from '../shared/rounds.ts';

export interface RoundEvents {
  /** Any state change (the room shows it to its players). */
  onChange(round: Round): void;
  /** The round has just ended with results (`completed` or `host-ended`): stop scoring and take the final scores. Called before onChange. */
  onFinish(round: Round): void;
  /** `returning` is over: the room goes back to its lobby. */
  onReturn(round: Round): void;
}

export interface RoundTiming {
  countdownMs: number;
  loadTimeoutMs: number;
  returnMs: number;
}

const TIMING: RoundTiming = { countdownMs: ROUND_COUNTDOWN_MS, loadTimeoutMs: ROUND_LOAD_TIMEOUT_MS, returnMs: ROUND_RETURN_MS };

export class Round {
  state: RoundState = 'loading';
  /** When the round starts (countdown end), ends (timed rounds) and ended (ms, server clock; 0 = not yet). */
  goAt = 0;
  endsAt = 0;
  endedAt = 0;
  outcome: RoundOutcome | null = null;
  /** Players the loading state still waits for. */
  private readonly waiting = new Set<object>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private readonly timing: RoundTiming;
  private readonly events: RoundEvents;
  /** Round number in its room (1, 2, … : a new one for every rematch). */
  readonly id: number;
  /** Length (s); 0 = unlimited. */
  readonly seconds: number;

  constructor(id: number, seconds: number, events: RoundEvents, timing: Partial<RoundTiming> = {}) {
    this.id = id;
    this.seconds = seconds;
    this.events = events;
    this.timing = { ...TIMING, ...timing };
  }

  /** Scoring and movement are allowed. */
  get live(): boolean {
    return this.state === 'active';
  }

  /** How many players loading still waits for. */
  get waitingFor(): number {
    return this.state === 'loading' ? this.waiting.size : 0;
  }

  /** A timer is pending (tests: a closed room must have none). */
  get pending(): boolean {
    return this.timer !== undefined;
  }

  /** Waits for each of `players` to report ready, then counts down (at most the load timeout). */
  load(players: Iterable<object>): void {
    if (this.disposed || this.state !== 'loading') return;
    for (const p of players) this.waiting.add(p);
    if (this.waiting.size === 0) return this.countdown();
    this.schedule(this.timing.loadTimeoutMs, () => this.countdown());
  }

  /** Development quick play: no countdown, the round is active at once. */
  startNow(): void {
    if (this.disposed || this.state !== 'loading') return;
    this.goAt = Date.now();
    this.activate();
  }

  /** Someone joined while loading: wait for them too. */
  expect(player: object): void {
    if (this.state === 'loading') this.waiting.add(player);
  }

  /** A player's page is ready (round:loaded). */
  ready(player: object): void {
    if (this.state !== 'loading' || !this.waiting.delete(player)) return;
    if (this.waiting.size === 0) this.countdown();
    else this.events.onChange(this); // "waiting for N": once per page, never periodic
  }

  /** Left the room or disconnected: not waited for any more. */
  forget(player: object): void {
    this.ready(player);
  }

  /** Host: ends the active round now; results follow (also how an unlimited round ends). */
  endEarly(): boolean {
    if (this.state !== 'active') return false;
    this.finish('host-ended');
    return true;
  }

  /** The mode's own rules ended the round (Infection: no survivors left): results follow, outcome `completed`. Once only. */
  complete(): boolean {
    if (this.state !== 'active') return false;
    this.finish('completed');
    return true;
  }

  /** Host: results → the lobby. */
  returnToLobby(): boolean {
    if (this.state !== 'results') return false;
    this.returning();
    return true;
  }

  /** Stops a round that hasn't finished, without results (back to the lobby). */
  cancel(): boolean {
    if (this.state !== 'loading' && this.state !== 'countdown' && this.state !== 'active') return false;
    this.outcome = 'cancelled';
    this.endedAt = Date.now();
    this.returning();
    return true;
  }

  /** Stops every timer; nothing more happens (rematch, back to the lobby, room closed). */
  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.waiting.clear();
  }

  // --- Transitions ------------------------------------------------------------------------------

  private countdown(): void {
    if (this.disposed || this.state !== 'loading') return;
    this.waiting.clear();
    this.state = 'countdown';
    this.goAt = Date.now() + this.timing.countdownMs;
    this.schedule(this.timing.countdownMs, () => this.activate());
    this.events.onChange(this);
  }

  private activate(): void {
    if (this.disposed) return;
    this.state = 'active';
    // Measured from the planned start, so every round lasts exactly its length.
    this.endsAt = this.seconds > 0 ? this.goAt + this.seconds * 1000 : 0;
    if (this.endsAt) this.scheduleAt(this.endsAt, () => this.finish('completed'));
    else this.clear();
    this.events.onChange(this);
  }

  private finish(outcome: 'completed' | 'host-ended'): void {
    if (this.disposed || this.state !== 'active') return;
    this.clear();
    this.state = 'results';
    this.outcome = outcome;
    this.endedAt = Date.now();
    this.events.onFinish(this);
    this.events.onChange(this);
  }

  private returning(): void {
    if (this.disposed) return;
    this.state = 'returning';
    this.schedule(this.timing.returnMs, () => {
      if (!this.disposed) this.events.onReturn(this);
    });
    this.events.onChange(this);
  }

  // --- Timers -------------------------------------------------------------------------------------

  private clear(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private schedule(ms: number, fn: () => void): void {
    this.clear();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      fn();
    }, Math.max(0, ms));
  }

  /** Runs `fn` at server time `at`, never early (timers may fire a millisecond before their time). */
  private scheduleAt(at: number, fn: () => void): void {
    const left = at - Date.now();
    if (left <= 0) {
      this.clear();
      fn();
      return;
    }
    this.schedule(left, () => this.scheduleAt(at, fn));
  }
}
