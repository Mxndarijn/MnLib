import type { Mock } from 'vitest';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import {
  ActivatedRoute,
  convertToParamMap,
  ParamMap,
  provideRouter,
  Router,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { BehaviorSubject } from 'rxjs';
import { MnTabComponent } from 'mn-angular-lib';
import { MnCollectionState } from 'mn-angular-lib/collection';
import { MnTabDataSource, MnTabItem } from './mn-tab.types';

/**
 * Builds a data source with the given labels and an optional default index.
 * @param labels - Tab labels to create items for.
 * @param defaultActive - Index of the tab active by default.
 */
function dataSource(labels: string[], defaultActive = 0): MnTabDataSource {
  return {
    items: labels.map((label) => ({ label })),
    defaultActive,
  };
}

/**
 * Waits until the resize and mutation observers have delivered: a mutation record arrives as a
 * microtask, and a ResizeObserver reports after layout in the next rendering frame.
 */
async function settleObservers(): Promise<void> {
  for (let frame = 0; frame < 2; frame++) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

/** Host that binds a tab bar the way a page does and records what it announces. */
@Component({
  standalone: true,
  imports: [MnTabComponent],
  template: `<mn-tab
    [dataSource]="ds()"
    [scrollable]="scrollable()"
    (activeChange)="emitted.push($event)"
  ></mn-tab>`,
})
class HostComponent {
  /** The tabs the bar renders. */
  readonly ds = signal<MnTabDataSource>(dataSource([]));
  /** Whether the bar scrolls sideways. */
  readonly scrollable = signal(true);
  /** Every tab the bar announced, in order. */
  readonly emitted: MnTabItem[] = [];
}

/**
 * Creates the host after the testing module is configured.
 * @param ds - The data source to start with.
 */
async function render(ds: MnTabDataSource): Promise<ComponentFixture<HostComponent>> {
  const fixture = TestBed.createComponent(HostComponent);
  fixture.componentInstance.ds.set(ds);
  await fixture.whenStable();
  return fixture;
}

/**
 * The rendered tab elements, in order.
 * @param fixture - The rendered host.
 */
function tabElements(fixture: ComponentFixture<HostComponent>): HTMLElement[] {
  return Array.from(fixture.nativeElement.querySelectorAll('[role="tab"]'));
}

/**
 * The label of the tab marked selected, or undefined when none is.
 * @param fixture - The rendered host.
 */
function selected(fixture: ComponentFixture<HostComponent>): string | undefined {
  return fixture.nativeElement
    .querySelector('[role="tab"][aria-selected="true"]')
    ?.textContent?.trim();
}

describe('MnTabComponent', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('selects the default tab once items are known', async () => {
    fixture = await render(dataSource(['One', 'Two']));

    expect(selected(fixture)).toBe('One');
  });

  it('selects the default tab when items load after the first render', async () => {
    // The data source starts empty (data not yet fetched).
    fixture = await render(dataSource([]));
    expect(selected(fixture)).toBeUndefined();

    fixture.componentInstance.ds.set(dataSource(['One', 'Two']));
    await fixture.whenStable();

    expect(selected(fixture)).toBe('One');
  });

  it('clears the selection when every tab goes away', async () => {
    fixture = await render(dataSource(['One', 'Two']));

    fixture.componentInstance.ds.set(dataSource([]));
    await fixture.whenStable();
    expect(selected(fixture)).toBeUndefined();

    fixture.componentInstance.ds.set(dataSource(['Three', 'Four'], 1));
    await fixture.whenStable();

    expect(selected(fixture)).toBe('Four');
  });

  it('honours a non-zero default active index', async () => {
    fixture = await render(dataSource(['One', 'Two', 'Three'], 2));

    expect(selected(fixture)).toBe('Three');
  });

  describe('a single tab', () => {
    const tabBar = () => fixture.nativeElement.querySelector('mn-tab') as HTMLElement;

    it('hides the bar but still selects the lone tab', async () => {
      fixture = await render(dataSource(['Only']));

      expect(tabBar().style.display).toBe('none');
      expect(selected(fixture)).toBe('Only');
    });

    it('shows the bar once a second tab arrives, and hides it when one is left again', async () => {
      fixture = await render(dataSource(['One']));
      expect(tabBar().style.display).toBe('none');

      fixture.componentInstance.ds.set(dataSource(['One', 'Two']));
      await fixture.whenStable();
      expect(tabBar().style.display).toBe('');

      fixture.componentInstance.ds.set(dataSource(['One']));
      await fixture.whenStable();
      expect(tabBar().style.display).toBe('none');
    });

    it('keeps a lone tab visible when hideSingleTab is false', async () => {
      fixture = await render({ ...dataSource(['Only']), hideSingleTab: false });

      expect(tabBar().style.display).toBe('');
    });

    it('decides on the skeleton count while loading, so a one-tab set never flashes a bar', async () => {
      fixture = await render({ ...dataSource(['Only']), state: MnCollectionState.LOADING });
      expect(tabBar().style.display).toBe('none');

      fixture.componentInstance.ds.set({ ...dataSource([]), state: MnCollectionState.LOADING });
      await fixture.whenStable();
      expect(tabBar().style.display).toBe('');
    });
  });

  it('falls back to the first tab when the default index is out of range', async () => {
    fixture = await render(dataSource(['One', 'Two'], 5));

    expect(selected(fixture)).toBe('One');
  });

  it('emits, activates and deactivates when a tab is clicked', async () => {
    const onClick = vi.fn().mockName('onClick');
    const onDeactivate = vi.fn().mockName('onDeactivate');
    const items: MnTabItem[] = [
      { label: 'One', onDeactivate },
      { label: 'Two', onClick },
    ];
    fixture = await render({ items, defaultActive: 0 });

    tabElements(fixture)[1].click();
    await fixture.whenStable();

    expect(onDeactivate).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.emitted).toEqual([items[1]]);
    expect(selected(fixture)).toBe('Two');
  });

  it('does nothing when the already active tab is clicked again', async () => {
    const onClick = vi.fn().mockName('onClick');
    fixture = await render({ items: [{ label: 'One', onClick }], defaultActive: 0 });

    tabElements(fixture)[0].click();

    expect(onClick).not.toHaveBeenCalled();
    expect(fixture.componentInstance.emitted).toEqual([]);
  });

  /**
   * Presses a key on a tab the way a browser delivers it: a cancelable keydown on the tab.
   * @param tab - The tab element that has focus.
   * @param key - The KeyboardEvent key value.
   * @returns The dispatched event, to check whether the tab bar claimed it.
   */
  async function press(tab: HTMLElement, key: string): Promise<KeyboardEvent> {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    tab.dispatchEvent(event);
    await fixture.whenStable();
    return event;
  }

  it('keeps one Tab stop per bar, on the active tab', async () => {
    fixture = await render(dataSource(['One', 'Two', 'Three'], 1));

    expect(tabElements(fixture).map((tab) => tab.getAttribute('tabindex'))).toEqual([
      '-1',
      '0',
      '-1',
    ]);
  });

  it('moves to and activates the next and previous tab with the arrow keys, wrapping at the ends', async () => {
    fixture = await render(dataSource(['One', 'Two', 'Three']));
    const tabs = (): HTMLElement[] => tabElements(fixture);

    const right = await press(tabs()[0], 'ArrowRight');
    expect(right.defaultPrevented).toBe(true);
    expect(selected(fixture)).toBe('Two');
    expect(document.activeElement).toBe(tabs()[1]);
    expect(tabs().map((tab) => tab.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);

    await press(tabs()[1], 'ArrowRight');
    await press(tabs()[2], 'ArrowRight');
    expect(selected(fixture)).toBe('One');
    expect(document.activeElement).toBe(tabs()[0]);

    await press(tabs()[0], 'ArrowLeft');
    expect(selected(fixture)).toBe('Three');
    expect(document.activeElement).toBe(tabs()[2]);
  });

  it('jumps to the first and last tab with Home and End', async () => {
    fixture = await render(dataSource(['One', 'Two', 'Three'], 1));
    const tabs = (): HTMLElement[] => tabElements(fixture);

    await press(tabs()[1], 'End');
    expect(selected(fixture)).toBe('Three');
    expect(document.activeElement).toBe(tabs()[2]);

    await press(tabs()[2], 'Home');
    expect(selected(fixture)).toBe('One');
    expect(document.activeElement).toBe(tabs()[0]);
  });

  it('activates the focused tab with Enter and Space on keydown, so Space does not scroll', async () => {
    fixture = await render(dataSource(['One', 'Two', 'Three']));
    const tabs = (): HTMLElement[] => tabElements(fixture);

    await press(tabs()[2], 'Enter');
    expect(selected(fixture)).toBe('Three');

    const space = await press(tabs()[1], ' ');
    expect(selected(fixture)).toBe('Two');
    expect(space.defaultPrevented).toBe(true);
  });

  it('leaves other keys alone, so Tab still leaves the bar', async () => {
    fixture = await render(dataSource(['One', 'Two']));

    const tab = await press(tabElements(fixture)[0], 'Tab');
    expect(tab.defaultPrevented).toBe(false);
    expect(selected(fixture)).toBe('One');
  });

  /**
   * Lays the rendered row out inline the way the Tailwind classes would (Karma loads no
   * stylesheet), in a wrapper of `width` pixels, and returns the scroll wrapper.
   * @param width - Wrapper width in pixels.
   */
  function layOut(width: number): HTMLElement {
    const wrapper: HTMLElement = fixture.nativeElement.querySelector('.scrollbar-hide');
    wrapper.style.width = `${width}px`;
    wrapper.style.overflowX = fixture.componentInstance.scrollable() ? 'auto' : 'hidden';
    const row: HTMLElement = wrapper.querySelector('[role="tablist"]')!;
    row.style.display = 'flex';
    row.querySelectorAll<HTMLElement>('[role="tab"]').forEach((tab) => {
      tab.style.whiteSpace = 'nowrap';
      tab.style.flex = '0 0 auto';
      tab.style.padding = '0 1rem';
    });
    return wrapper;
  }

  const LONG_LABELS = ['Eerste tabblad', 'Tweede tabblad', 'Derde tabblad', 'Vierde tabblad'];

  it('paints the edge fade when tabs arrive after init, without a resize or scroll event', async () => {
    fixture = await render(dataSource([]));
    const wrapper = layOut(120);
    expect(wrapper.style.maskImage).toBe('');

    fixture.componentInstance.ds.set(dataSource(LONG_LABELS));
    await fixture.whenStable();
    layOut(120);
    // The wrapper's box is unchanged, only its scrollable extent grew: the observers on the tabs
    // have to notice it, no resize or scroll event of the wrapper itself.
    await settleObservers();

    expect(wrapper.scrollWidth).toBeGreaterThan(wrapper.clientWidth);
    expect(wrapper.style.maskImage).toContain('linear-gradient');
  });

  it('does not read layout on a plain change-detection pass', async () => {
    fixture = await render(dataSource(['One', 'Two', 'Three']));
    await settleObservers();
    const wrapper: HTMLElement = fixture.nativeElement.querySelector('.scrollbar-hide');
    const scrollWidth = vi.spyOn(wrapper, 'scrollWidth', 'get');

    for (let pass = 0; pass < 5; pass++) {
      fixture.componentRef.changeDetectorRef.markForCheck();
      fixture.detectChanges();
    }

    expect(scrollWidth).not.toHaveBeenCalled();
  });

  it('re-evaluates the edge fade when a tab is removed', async () => {
    fixture = await render(dataSource(LONG_LABELS.slice(0, 3)));
    const wrapper = layOut(120);
    await settleObservers();
    expect(wrapper.style.maskImage).toContain('linear-gradient');

    fixture.componentInstance.ds.set(dataSource(['A']));
    await fixture.whenStable();
    await settleObservers();

    expect(wrapper.style.maskImage).toBe('');
  });

  describe('scroll chevrons', () => {
    /**
     * Renders the given tabs laid out in a wrapper of `width` pixels and returns the wrapper.
     * @param labels - Tab labels to render.
     * @param width - Wrapper width in pixels.
     */
    async function renderBar(labels: string[], width: number): Promise<HTMLElement> {
      fixture = await render(dataSource(labels));
      const wrapper = layOut(width);
      await settleObservers();
      await fixture.whenStable();
      return wrapper;
    }

    /**
     * The chevron for one edge, or null when it is not rendered.
     * @param edge - Which edge's chevron to look up.
     */
    function chevron(edge: 'start' | 'end'): HTMLButtonElement | null {
      return fixture.nativeElement.querySelector(`[data-mn-tab-scroll="${edge}"]`);
    }

    /** Scrolls the wrapper to its far end the way a user's swipe would. */
    async function scrollToEnd(wrapper: HTMLElement): Promise<void> {
      wrapper.scrollLeft = wrapper.scrollWidth;
      wrapper.dispatchEvent(new Event('scroll'));
      await fixture.whenStable();
    }

    it('renders no chevron when every tab fits', async () => {
      await renderBar(['One', 'Two'], 800);

      expect(chevron('start')).toBeNull();
      expect(chevron('end')).toBeNull();
    });

    it('shows only the end chevron while the bar sits at its start', async () => {
      await renderBar(LONG_LABELS, 120);

      expect(chevron('start')).toBeNull();
      expect(chevron('end')).not.toBeNull();
    });

    it('swaps to the start chevron once the bar is scrolled to its end', async () => {
      await scrollToEnd(await renderBar(LONG_LABELS, 120));

      expect(chevron('start')).not.toBeNull();
      expect(chevron('end')).toBeNull();
    });

    it('scrolls most of a visible width towards the pressed edge', async () => {
      const wrapper = await renderBar(LONG_LABELS, 120);
      // scrollBy is overloaded; pin the options-object form the component calls.
      const scrollBy = vi.spyOn(wrapper, 'scrollBy').mockReturnValue(undefined) as Mock;

      chevron('end')!.click();
      expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: 90 }));

      await scrollToEnd(wrapper);
      chevron('start')!.click();
      expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: -90 }));
    });

    it('keeps the chevrons out of the Tab order and the accessibility tree', async () => {
      await renderBar(LONG_LABELS, 120);
      const end = chevron('end')!;

      expect(end.getAttribute('tabindex')).toBe('-1');
      expect(end.getAttribute('aria-hidden')).toBe('true');
    });

    it('renders no chevron on a bar that is not scrollable', async () => {
      fixture = TestBed.createComponent(HostComponent);
      fixture.componentInstance.scrollable.set(false);
      fixture.componentInstance.ds.set(dataSource(LONG_LABELS));
      await fixture.whenStable();
      layOut(120);
      await settleObservers();
      await fixture.whenStable();

      expect(chevron('start')).toBeNull();
      expect(chevron('end')).toBeNull();
    });
  });
});

describe('MnTabComponent URL sync', () => {
  let fixture: ComponentFixture<HostComponent>;
  let navigate: Mock;
  let queryParams: BehaviorSubject<ParamMap>;

  /**
   * Configures a stubbed router whose query string starts at `params`, so tab restoration and
   * URL writes can be asserted without a real navigation.
   * @param params - Query parameters the URL starts with.
   */
  async function setup(params: Record<string, string> = {}): Promise<void> {
    queryParams = new BehaviorSubject<ParamMap>(convertToParamMap(params));
    navigate = vi.fn().mockName('navigate').mockResolvedValue(true);
    const route = {
      queryParamMap: queryParams.asObservable(),
      snapshot: {
        get queryParamMap(): ParamMap {
          return queryParams.value;
        },
      },
    };

    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigate } },
        { provide: ActivatedRoute, useValue: route },
      ],
    }).compileComponents();
  }

  /**
   * The navigation the bar asks for when it writes `key` under `param`.
   * @param param - The query parameter name.
   * @param key - The tab's URL key.
   */
  const urlWrite = (param: string, key: string): unknown[] => [
    [],
    { queryParams: { [param]: key }, queryParamsHandling: 'merge', replaceUrl: true },
  ];

  it('restores the tab the URL names, slugging the label key, and announces it', async () => {
    await setup({ tab: 'tab-invites' });
    const onClick = vi.fn().mockName('onClick');
    const items: MnTabItem[] = [
      { label: 'members.tabMembers' },
      { label: 'members.tabInvites', onClick },
    ];
    fixture = await render({ items, defaultActive: 0 });

    expect(selected(fixture)).toBe('members.tabInvites');
    // The consumer renders the default tab, so a restore has to announce itself.
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.emitted).toEqual([items[1]]);
  });

  it('stays quiet when the URL names the tab that is default anyway', async () => {
    await setup({ tab: 'one' });
    const onClick = vi.fn().mockName('onClick');
    fixture = await render({
      items: [{ label: 'One', onClick }, { label: 'Two' }],
      defaultActive: 0,
    });

    expect(onClick).not.toHaveBeenCalled();
    expect(fixture.componentInstance.emitted).toEqual([]);
  });

  it('ignores a URL value that names no tab, leaving the default standing', async () => {
    await setup({ tab: 'gone' });
    fixture = await render(dataSource(['One', 'Two']));

    expect(selected(fixture)).toBe('One');
  });

  it('writes the clicked tab to the query string, replacing the history entry', async () => {
    await setup();
    fixture = await render(dataSource(['One', 'Two']));

    tabElements(fixture)[1].click();

    expect(navigate).toHaveBeenCalledWith(...urlWrite('tab', 'two'));
  });

  it('prefers an explicit id over the slugged label', async () => {
    await setup({ tab: 'entrants' });
    fixture = await render({
      items: [
        { label: 'matches.hub.tab.overview', id: 'overview' },
        { label: 'matches.hub.tab.deelnemers', id: 'entrants' },
      ],
      defaultActive: 0,
    });

    expect(selected(fixture)).toBe('matches.hub.tab.deelnemers');

    tabElements(fixture)[0].click();
    expect(navigate).toHaveBeenCalledWith(...urlWrite('tab', 'overview'));
  });

  it('uses the configured parameter name', async () => {
    await setup({ tab: 'two', sub: 'three' });
    fixture = await render({ ...dataSource(['One', 'Two', 'Three']), urlParam: 'sub' });

    // `tab` belongs to another tab bar on the page; only `sub` is ours.
    expect(selected(fixture)).toBe('Three');

    tabElements(fixture)[0].click();
    expect(navigate).toHaveBeenCalledWith(...urlWrite('sub', 'one'));
  });

  it('stays out of the URL entirely when urlParam is false', async () => {
    await setup({ tab: 'two' });
    fixture = await render({ ...dataSource(['One', 'Two']), urlParam: false });

    expect(selected(fixture)).toBe('One');

    tabElements(fixture)[1].click();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('follows a URL change made after render, as a back button or deep link does', async () => {
    await setup({ tab: 'one' });
    const onClick = vi.fn().mockName('onClick');
    fixture = await render({
      items: [{ label: 'One' }, { label: 'Two', onClick }],
      defaultActive: 0,
    });

    // The URL moves with no click landing on this component; nothing forces a render here,
    // because forcing one is exactly what would hide a missing markForCheck.
    queryParams.next(convertToParamMap({ tab: 'two' }));
    await fixture.whenStable();

    expect(selected(fixture)).toBe('Two');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('keeps the clicked tab when the consumer rebuilds items before the URL lands', async () => {
    await setup();
    fixture = await render(dataSource(['One', 'Two']));
    // The navigation is still in flight: the URL says nothing yet while the consumer reacts.
    navigate.mockReturnValue(new Promise<boolean>(() => undefined));

    tabElements(fixture)[1].click();
    fixture.componentInstance.ds.set(dataSource(['One', 'Two']));
    await fixture.whenStable();

    expect(selected(fixture)).toBe('Two');
  });

  it('announces a restored tab once, not on every items rebuild', async () => {
    await setup({ tab: 'two' });
    const onClick = vi.fn().mockName('onClick');
    /** A fresh copy of the same two tabs, as a computed data source would produce. */
    const rebuild = (): MnTabDataSource => ({
      items: [{ label: 'One' }, { label: 'Two', onClick }],
      defaultActive: 0,
    });
    fixture = await render(rebuild());
    expect(onClick).toHaveBeenCalledTimes(1);

    // A consumer whose data source is a computed rebuilds its items on any
    // unrelated change (a badge count, say); the same tab must not reload.
    fixture.componentInstance.ds.set(rebuild());
    await fixture.whenStable();

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(selected(fixture)).toBe('Two');
  });

  it('numbers repeated slugs so every tab still round-trips', async () => {
    await setup({ tab: 'open-2' });
    fixture = await render({
      items: [{ label: 'requests.open' }, { label: 'invites.open' }],
      defaultActive: 0,
    });

    expect(selected(fixture)).toBe('invites.open');

    tabElements(fixture)[0].click();
    expect(navigate).toHaveBeenCalledWith(...urlWrite('tab', 'open'));
  });
});

/** Host for the routed integration test: one tab bar on a real route. */
@Component({
  selector: 'mn-lib-tab-host',
  imports: [MnTabComponent],
  template: '<mn-tab [dataSource]="ds()"></mn-tab>',
})
class TabHostComponent {
  /** Two tabs, keyed off their labels. */
  readonly ds = signal<MnTabDataSource>(dataSource(['One', 'Two']));
}

describe('MnTabComponent URL sync (routed)', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        provideRouter([{ path: 'members', component: TabHostComponent }]),
      ],
    }).compileComponents();
  });

  /**
   * The rendered tabs of the routed bar.
   * @param harness - The routed harness the host is rendered in.
   */
  function tabs(harness: RouterTestingHarness): HTMLElement[] {
    return Array.from(
      harness.routeNativeElement?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [],
    );
  }

  it('changes only the query string, keeping the path and other parameters', async () => {
    const harness = await RouterTestingHarness.create('/members?filter=open');

    tabs(harness)[1].click();
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/members?filter=open&tab=two');
  });

  it('marks the tab from the URL as selected on first render', async () => {
    const harness = await RouterTestingHarness.create('/members?tab=two');
    await harness.fixture.whenStable();

    expect(tabs(harness)[1].getAttribute('aria-selected')).toBe('true');
    expect(tabs(harness)[0].getAttribute('aria-selected')).toBe('false');
  });
});
