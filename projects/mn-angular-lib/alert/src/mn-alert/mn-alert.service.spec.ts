import { TestBed } from '@angular/core/testing';
import { take } from 'rxjs';
import {
  DEFAULT_MN_ALERT_CONFIG,
  MN_ALERT_CONFIG,
  MnAlert,
  MnAlertConfig,
  MnAlertService,
  MnAlertStore,
} from '.';

describe('MnAlertService', () => {
  let service: MnAlertService;
  let store: MnAlertStore;

  /** Builds the service over a real store, optionally with a host config. */
  function setup(cfg?: MnAlertConfig): void {
    TestBed.configureTestingModule({
      providers: cfg ? [{ provide: MN_ALERT_CONFIG, useValue: cfg }] : [],
    });
    service = TestBed.inject(MnAlertService);
    store = TestBed.inject(MnAlertStore);
  }

  /** The alerts the store holds right now. */
  function shown(): MnAlert[] {
    let list: MnAlert[] = [];
    store.alerts$.pipe(take(1)).subscribe((l) => (list = l));
    return list;
  }

  /** The most recently shown alert. */
  function last(): MnAlert {
    const list = shown();
    return list[list.length - 1];
  }

  afterEach(() => store.clear());

  it('fills a kind helper from the default config', () => {
    setup();

    service.info('Hello');

    expect(last()).toEqual(
      expect.objectContaining({
        title: 'Hello',
        subTitle: undefined,
        kind: 'info',
        duration: DEFAULT_MN_ALERT_CONFIG.durations.info,
        cssClass: DEFAULT_MN_ALERT_CONFIG.cssClasses.info,
      }),
    );
  });

  it('merges a provided config over the defaults and applies finalize()', () => {
    setup({
      durations: { info: 123, default: 999 },
      cssClasses: { info: 'custom-info' },
      icons: { info: { name: 'i' } },
      fallbackDuration: 111,
      finalize: (a) => ({ ...a, meta: { ...(a.meta ?? {}), finalized: true } }),
    });

    service.info('Hi', 'Sub', { meta: { x: 1 } });

    const shownAlert = last();
    expect(shownAlert).toEqual(
      expect.objectContaining({
        title: 'Hi',
        subTitle: 'Sub',
        kind: 'info',
        duration: 123,
        cssClass: 'custom-info',
        icon: { name: 'i' },
      }),
    );
    expect(shownAlert.meta).toEqual(expect.objectContaining({ x: 1, finalized: true }));
  });

  it('falls back to fallbackDuration when the per-kind duration is null or missing', () => {
    setup({ durations: { success: null }, fallbackDuration: 321 });

    service.success('S');
    expect(last().duration).toBe(321);

    service.warning('W');
    expect(last().duration).toBe(321);
  });

  it('lets an explicit duration and cssClass on a kind helper win over the config', () => {
    setup({ durations: { error: 50 }, cssClasses: { error: 'cfg' } });

    service.error('E', undefined, { duration: 0, cssClass: 'mine' });

    expect(last()).toEqual(
      expect.objectContaining({ kind: 'error', duration: 0, cssClass: 'mine' }),
    );
  });

  it('show() passes the input through and returns the id of the shown alert', () => {
    setup();

    const id = service.show({
      title: 'T',
      subTitle: 'S',
      duration: 10,
      kind: 'error',
      cssClass: 'c',
      icon: 'i',
      meta: { a: 1 },
    });

    expect(last()).toEqual(
      expect.objectContaining({
        id,
        title: 'T',
        subTitle: 'S',
        duration: 10,
        kind: 'error',
        cssClass: 'c',
        icon: 'i',
        meta: { a: 1 },
      }),
    );
  });

  it('dismisses one alert by id and clears all', () => {
    setup();
    const first = service.success('A');
    service.info('B');

    service.dismiss(first);
    expect(shown().map((a) => a.title)).toEqual(['B']);

    service.clear();
    expect(shown()).toEqual([]);
  });
});
