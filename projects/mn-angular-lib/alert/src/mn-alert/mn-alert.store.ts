import {inject, Injectable} from '@angular/core';
import {BehaviorSubject} from 'rxjs';
import {MnAlert, MnAlertId} from './mn-alert.types';
import {DEFAULT_MN_ALERT_CONFIG, MN_ALERT_CONFIG, MnAlertConfig} from './mn-alert.tokens';

/** One alert's auto-dismiss countdown. */
type MnAlertCountdown = {
  /** The pending timeout, or null while paused. */
  handle: ReturnType<typeof setTimeout> | null;
  /** Epoch ms at which the running countdown ends; meaningless while paused. */
  deadline: number;
  /** Ms left when last (re)started or paused. */
  remaining: number;
};

let COUNTER = 0;
const uid = () => `mn_${++COUNTER}`;

@Injectable({ providedIn: 'root' })
export class MnAlertStore {
  private readonly _alerts$ = new BehaviorSubject<MnAlert[]>([]);
  readonly alerts$ = this._alerts$.asObservable();

  /** Host configuration, when the app provided one. Only `maxVisible` is read here — the
   *  per-kind durations are resolved by {@link MnAlertService} before an alert reaches the store. */
  private readonly cfg = inject<MnAlertConfig | null>(MN_ALERT_CONFIG, {optional: true});

  /** Auto-dismiss countdowns keyed by alert id, so an alert that leaves early (dismissed by
   *  hand, or pushed out by the visible cap) never fires a stale timeout later, and a paused
   *  one keeps the time it had left. */
  private readonly timers = new Map<MnAlertId, MnAlertCountdown>();

  /** How many alerts stay on screen at once; showing more drops the oldest ones. */
  private get maxVisible(): number {
    const configured = this.cfg?.maxVisible;
    return typeof configured === 'number' && configured > 0
      ? configured
      : DEFAULT_MN_ALERT_CONFIG.maxVisible;
  }

  show(partial: Omit<MnAlert, 'id'>): MnAlertId {
    // Ensure every alert has a numeric duration: use provided or fall back to per-kind default
    const computedDuration = (partial as {
      duration?: number
    }).duration ?? (DEFAULT_MN_ALERT_CONFIG.durations as Record<string, number>)[(partial as {
      kind?: string
    }).kind ?? ''] ?? DEFAULT_MN_ALERT_CONFIG.fallbackDuration;
    const a: MnAlert = { id: uid(), ...partial, duration: computedDuration } as MnAlert;

    // Newest alert last; anything beyond the cap is trimmed off the front (the oldest still
    // visible), so a burst of alerts scrolls rather than piling up.
    const queued = [...this._alerts$.value, a];
    const overflow = queued.length - this.maxVisible;
    if (overflow > 0) {
      queued.splice(0, overflow).forEach(dropped => this.clearTimer(dropped.id));
    }
    this._alerts$.next(queued);

    if (typeof a.duration === 'number' && a.duration > 0) {
      const countdown: MnAlertCountdown = {handle: null, deadline: 0, remaining: a.duration};
      this.timers.set(a.id, countdown);
      this.run(a.id, countdown);
    }
    return a.id;
  }

  /**
   * Stops an alert's auto-dismiss countdown, keeping the time it had left, so a user reading
   * or interacting with it is not cut off (WCAG 2.2.1). A no-op for an alert without a
   * countdown or one already paused.
   * @param id The alert to hold on screen.
   */
  pause(id: MnAlertId): void {
    const countdown = this.timers.get(id);
    if (!countdown || countdown.handle === null) return;
    clearTimeout(countdown.handle);
    countdown.handle = null;
    countdown.remaining = Math.max(0, countdown.deadline - Date.now());
  }

  /**
   * Restarts a paused countdown for the time it had left, not its full duration. A no-op
   * for an alert that is not paused.
   * @param id The alert to let go again.
   */
  resume(id: MnAlertId): void {
    const countdown = this.timers.get(id);
    if (!countdown || countdown.handle !== null) return;
    this.run(id, countdown);
  }

  dismiss(id: MnAlertId) {
    const list = this._alerts$.value;
    if (list.some(x => x.id === id)) {
      this.clearTimer(id);
      this._alerts$.next(list.filter(x => x.id !== id));
    }
  }

  clear() {
    this.timers.forEach(t => {
      if (t.handle !== null) clearTimeout(t.handle);
    });
    this.timers.clear();
    this._alerts$.next([]);
  }

  private clearTimer(id: MnAlertId) {
    const timer = this.timers.get(id);
    if (timer !== undefined) {
      if (timer.handle !== null) clearTimeout(timer.handle);
      this.timers.delete(id);
    }
  }

  /**
   * Starts (or restarts) a countdown for its remaining time.
   * @param id The alert the countdown dismisses.
   * @param countdown Its countdown state.
   */
  private run(id: MnAlertId, countdown: MnAlertCountdown): void {
    countdown.deadline = Date.now() + countdown.remaining;
    countdown.handle = setTimeout(() => this.dismiss(id), countdown.remaining);
  }
}
