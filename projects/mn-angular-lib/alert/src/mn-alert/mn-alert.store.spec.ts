import { TestBed } from '@angular/core/testing';
import { take } from 'rxjs';
import { MnAlert } from './mn-alert.types';
import { MnAlertStore } from './mn-alert.store';
import { MN_ALERT_CONFIG } from './mn-alert.tokens';

describe('MnAlertStore', () => {
  let store: MnAlertStore;

  /** Builds a store through DI, optionally with a host config provided. */
  function makeStore(maxVisible?: number): MnAlertStore {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers:
        maxVisible === undefined ? [] : [{ provide: MN_ALERT_CONFIG, useValue: { maxVisible } }],
    });
    return TestBed.inject(MnAlertStore);
  }

  /** The alert list as it stands right now (the store is a BehaviorSubject, so this is sync). */
  function current(): MnAlert[] {
    let list: MnAlert[] = [];
    store.alerts$.pipe(take(1)).subscribe((l) => (list = l));
    return list;
  }

  /** Whether the alert is still in the list right now. */
  function present(id: string): boolean {
    return current().some((a) => a.id === id);
  }

  beforeEach(() => {
    // The countdown reads Date.now() to keep the time left across a pause, so the date is
    // mocked along with the timers.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 1));
    store = makeStore();
  });

  afterEach(() => {
    store.clear();
    vi.useRealTimers();
  });

  it('shows an alert with an id and the per-kind default duration', () => {
    expect(current()).toEqual([]);

    const id = store.show({ title: 'Hello', kind: 'info' });

    expect(current()).toEqual([
      expect.objectContaining({ id, title: 'Hello', kind: 'info', duration: 4000 }),
    ]);
  });

  it('dismisses an alert by id', () => {
    const id1 = store.show({ title: 'A', kind: 'success' });
    const id2 = store.show({ title: 'B', kind: 'error' });

    store.dismiss(id1);

    expect(current().map((a) => a.id)).toEqual([id2]);
  });

  it('clears all alerts', () => {
    store.show({ title: 'A', kind: 'success' });
    store.show({ title: 'B', kind: 'error' });

    store.clear();

    expect(current()).toEqual([]);
  });

  it('auto-dismisses an alert once its duration has passed', () => {
    const id = store.show({ title: 'Timed', kind: 'warning', duration: 10 });

    vi.advanceTimersByTime(9);
    expect(present(id)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(present(id)).toBe(false);
  });

  it('keeps an alert with duration 0 until it is dismissed', () => {
    const id = store.show({ title: 'Sticky', kind: 'info', duration: 0 });

    vi.advanceTimersByTime(60000);

    expect(present(id)).toBe(true);
  });

  it('keeps only the three newest alerts by default, dropping the oldest', () => {
    store.show({ title: 'A', kind: 'info' });
    store.show({ title: 'B', kind: 'info' });
    store.show({ title: 'C', kind: 'info' });
    store.show({ title: 'D', kind: 'info' });

    expect(current().map((a) => a.title)).toEqual(['B', 'C', 'D']);
  });

  it('honours a configured maxVisible over the default', () => {
    store = makeStore(2);

    store.show({ title: 'A', kind: 'info' });
    store.show({ title: 'B', kind: 'info' });
    store.show({ title: 'C', kind: 'info' });

    expect(current().map((a) => a.title)).toEqual(['B', 'C']);
  });

  it('does not re-emit when an alert pushed out by the cap later times out', () => {
    store = makeStore(1);

    store.show({ title: 'Pushed out', kind: 'info', duration: 20 });
    store.show({ title: 'Survivor', kind: 'info', duration: 1000 });

    const emissions: number[] = [];
    const sub = store.alerts$.subscribe((list) => emissions.push(list.length));

    // The evicted alert's own timeout would have fired here; it must be a no-op.
    vi.advanceTimersByTime(30);

    expect(emissions).toEqual([1]);
    expect(current().map((a) => a.title)).toEqual(['Survivor']);
    sub.unsubscribe();
  });

  describe('pausing the auto-dismiss', () => {
    it('holds an alert past its lifetime while paused', () => {
      const id = store.show({ title: 'Read me', kind: 'info', duration: 1000 });
      vi.advanceTimersByTime(400);
      store.pause(id);

      vi.advanceTimersByTime(5000);
      expect(present(id)).toBe(true);
    });

    it('resumes with the time that was left, not a full restart', () => {
      const id = store.show({ title: 'Read me', kind: 'info', duration: 1000 });
      vi.advanceTimersByTime(400);
      store.pause(id);
      vi.advanceTimersByTime(3000);
      store.resume(id);

      vi.advanceTimersByTime(599);
      expect(present(id)).toBe(true);
      vi.advanceTimersByTime(1);
      expect(present(id)).toBe(false);
    });

    it('treats a repeated pause or resume as a no-op', () => {
      const id = store.show({ title: 'Read me', kind: 'info', duration: 1000 });
      store.resume(id); // not paused: must not start a second timer
      vi.advanceTimersByTime(300);
      store.pause(id);
      store.pause(id);
      store.resume(id);
      store.resume(id);

      vi.advanceTimersByTime(699);
      expect(present(id)).toBe(true);
      vi.advanceTimersByTime(1);
      expect(present(id)).toBe(false);
    });
  });
});
