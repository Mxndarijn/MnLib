import { Component, ChangeDetectionStrategy } from '@angular/core';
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

describe('MnTabComponent', () => {
  let fixture: ComponentFixture<MnTabComponent>;
  let component: MnTabComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MnTabComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(MnTabComponent);
    component = fixture.componentInstance;
  });

  it('selects the default tab once items are known', () => {
    component.dataSource = dataSource(['One', 'Two']);
    fixture.detectChanges();

    expect(component.currentActive).toBe(component.dataSource.items[0]);
  });

  it('selects the default tab when items load after the first render', () => {
    // The data source starts empty (data not yet fetched).
    component.dataSource = dataSource([]);
    fixture.detectChanges();
    expect(component.currentActive).toBeUndefined();

    // Items arrive in place, mirroring an async fetch resolving.
    component.dataSource.items = dataSource(['One', 'Two']).items;
    fixture.detectChanges();

    expect(component.currentActive).toBe(component.dataSource.items[0]);
  });

  it('re-resolves the active tab when the items array is rebuilt', () => {
    component.dataSource = dataSource(['One']);
    fixture.detectChanges();
    const stale = component.currentActive;

    // Rebuild with brand-new item objects (e.g. permission-dependent tabs).
    component.dataSource.items = dataSource(['One', 'Two', 'Three']).items;
    fixture.detectChanges();

    expect(component.currentActive).not.toBe(stale);
    expect(component.currentActive).toBe(component.dataSource.items[0]);
  });

  it('re-resolves the active tab when the whole data source is replaced', () => {
    component.dataSource = dataSource(['One']);
    fixture.detectChanges();

    // The consumer swaps in a new data source object after permissions resolve.
    component.dataSource = dataSource(['One', 'Two']);
    fixture.detectChanges();

    expect(component.currentActive).toBe(component.dataSource.items[0]);
    expect(component.dataSource.items.length).toBe(2);
  });

  it('honours a non-zero default active index', () => {
    component.dataSource = dataSource(['One', 'Two', 'Three'], 2);
    fixture.detectChanges();

    expect(component.currentActive).toBe(component.dataSource.items[2]);
  });

  it('falls back to the first tab when the default index is out of range', () => {
    component.dataSource = dataSource(['One', 'Two'], 5);
    fixture.detectChanges();

    expect(component.currentActive).toBe(component.dataSource.items[0]);
  });

  it('keeps the user selection across change-detection passes', () => {
    component.dataSource = dataSource(['One', 'Two', 'Three']);
    fixture.detectChanges();

    const second = component.dataSource.items[1];
    component.setActive(second);
    fixture.detectChanges();

    expect(component.currentActive).toBe(second);
  });

  it('emits, activates and deactivates when switching tabs', () => {
    const onClick = jasmine.createSpy('onClick');
    const onDeactivate = jasmine.createSpy('onDeactivate');
    const items: MnTabItem[] = [
      { label: 'One', onDeactivate },
      { label: 'Two', onClick },
    ];
    component.dataSource = { items, defaultActive: 0 };
    fixture.detectChanges();

    const emitted: MnTabItem[] = [];
    component.activeChange.subscribe((item) => emitted.push(item));

    component.setActive(items[1]);

    expect(onDeactivate).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(emitted).toEqual([items[1]]);
    expect(component.currentActive).toBe(items[1]);
  });

  it('does nothing when re-selecting the already active tab', () => {
    const onClick = jasmine.createSpy('onClick');
    const items: MnTabItem[] = [{ label: 'One', onClick }];
    component.dataSource = { items, defaultActive: 0 };
    fixture.detectChanges();

    const emit = jasmine.createSpy('emit');
    component.activeChange.subscribe(emit);

    component.setActive(items[0]);

    expect(onClick).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  /** The rendered tab elements, in order. */
  function tabElements(): HTMLElement[] {
    return Array.from(fixture.nativeElement.querySelectorAll('[role="tab"]'));
  }

  /**
   * Presses a key on a tab the way a browser delivers it: a cancelable keydown on the tab.
   * @param tab - The tab element that has focus.
   * @param key - The KeyboardEvent key value.
   * @returns The dispatched event, to check whether the tab bar claimed it.
   */
  function press(tab: HTMLElement, key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    tab.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  it('keeps one Tab stop per bar, on the active tab', () => {
    component.dataSource = dataSource(['One', 'Two', 'Three'], 1);
    fixture.detectChanges();

    expect(tabElements().map((tab) => tab.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
  });

  it('moves to and activates the next and previous tab with the arrow keys, wrapping at the ends', () => {
    component.dataSource = dataSource(['One', 'Two', 'Three']);
    fixture.detectChanges();

    const right = press(tabElements()[0], 'ArrowRight');
    expect(right.defaultPrevented).toBeTrue();
    expect(component.currentActive?.label).toBe('Two');
    expect(document.activeElement).toBe(tabElements()[1]);
    expect(tabElements().map((tab) => tab.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);

    press(tabElements()[1], 'ArrowRight');
    press(tabElements()[2], 'ArrowRight');
    expect(component.currentActive?.label).toBe('One');
    expect(document.activeElement).toBe(tabElements()[0]);

    press(tabElements()[0], 'ArrowLeft');
    expect(component.currentActive?.label).toBe('Three');
    expect(document.activeElement).toBe(tabElements()[2]);
  });

  it('jumps to the first and last tab with Home and End', () => {
    component.dataSource = dataSource(['One', 'Two', 'Three'], 1);
    fixture.detectChanges();

    press(tabElements()[1], 'End');
    expect(component.currentActive?.label).toBe('Three');
    expect(document.activeElement).toBe(tabElements()[2]);

    press(tabElements()[2], 'Home');
    expect(component.currentActive?.label).toBe('One');
    expect(document.activeElement).toBe(tabElements()[0]);
  });

  it('activates the focused tab with Enter and Space on keydown, so Space does not scroll', () => {
    component.dataSource = dataSource(['One', 'Two', 'Three']);
    fixture.detectChanges();

    press(tabElements()[2], 'Enter');
    expect(component.currentActive?.label).toBe('Three');

    const space = press(tabElements()[1], ' ');
    expect(component.currentActive?.label).toBe('Two');
    expect(space.defaultPrevented).toBeTrue();
  });

  it('leaves other keys alone, so Tab still leaves the bar', () => {
    component.dataSource = dataSource(['One', 'Two']);
    fixture.detectChanges();

    const tab = press(tabElements()[0], 'Tab');
    expect(tab.defaultPrevented).toBeFalse();
    expect(component.currentActive?.label).toBe('One');
  });

  it('paints the edge fade when tabs arrive after init, without a resize or scroll event', async () => {
    component.dataSource = dataSource([]);
    fixture.detectChanges();
    const wrapper: HTMLElement = fixture.nativeElement.querySelector('.scrollbar-hide');
    wrapper.style.width = '120px';
    wrapper.style.overflowX = 'auto';
    expect(wrapper.style.maskImage).toBe('');

    component.dataSource = dataSource([
      'Eerste tabblad',
      'Tweede tabblad',
      'Derde tabblad',
      'Vierde tabblad',
    ]);
    fixture.detectChanges();
    // Karma runs without the Tailwind stylesheet, so lay the row out inline the way the classes would.
    const row: HTMLElement = wrapper.querySelector('[role="tablist"]')!;
    row.style.display = 'flex';
    row.querySelectorAll<HTMLElement>('[role="tab"]').forEach((tab) => {
      tab.style.whiteSpace = 'nowrap';
      tab.style.flex = '0 0 auto';
      tab.style.padding = '0 1rem';
    });
    // The wrapper's box is unchanged, only its scrollable extent grew: the observers on the tabs
    // have to notice it, no resize or scroll event of the wrapper itself.
    await settleObservers();

    expect(wrapper.scrollWidth).toBeGreaterThan(wrapper.clientWidth);
    expect(wrapper.style.maskImage).toContain('linear-gradient');
  });

  it('does not read layout on a plain change-detection pass', async () => {
    component.dataSource = dataSource(['One', 'Two', 'Three']);
    fixture.detectChanges();
    await settleObservers();
    const wrapper: HTMLElement = fixture.nativeElement.querySelector('.scrollbar-hide');
    const scrollWidth = spyOnProperty(wrapper, 'scrollWidth').and.callThrough();

    for (let pass = 0; pass < 5; pass++) {
      fixture.componentRef.changeDetectorRef.markForCheck();
      fixture.detectChanges();
    }

    expect(scrollWidth).not.toHaveBeenCalled();
  });

  it('re-evaluates the edge fade when a tab is removed', async () => {
    component.dataSource = dataSource(['Eerste tabblad', 'Tweede tabblad', 'Derde tabblad']);
    fixture.detectChanges();
    const wrapper: HTMLElement = fixture.nativeElement.querySelector('.scrollbar-hide');
    wrapper.style.width = '120px';
    wrapper.style.overflowX = 'auto';
    const row: HTMLElement = wrapper.querySelector('[role="tablist"]')!;
    row.style.display = 'flex';
    row.querySelectorAll<HTMLElement>('[role="tab"]').forEach((tab) => {
      tab.style.whiteSpace = 'nowrap';
      tab.style.flex = '0 0 auto';
    });
    await settleObservers();
    expect(wrapper.style.maskImage).toContain('linear-gradient');

    component.dataSource = dataSource(['A']);
    fixture.detectChanges();
    await settleObservers();

    expect(wrapper.style.maskImage).toBe('');
  });

  describe('scroll chevrons', () => {
    /**
     * Renders the given tabs in a wrapper of `width` pixels, laid out inline the way the Tailwind
     * classes would (Karma has no stylesheet), and returns the scroll wrapper.
     * @param labels - Tab labels to render.
     * @param width - Wrapper width in pixels.
     */
    async function renderBar(labels: string[], width: number): Promise<HTMLElement> {
      component.dataSource = dataSource(labels);
      fixture.detectChanges();
      const wrapper: HTMLElement = fixture.nativeElement.querySelector('.scrollbar-hide');
      wrapper.style.width = `${width}px`;
      wrapper.style.overflowX = component.scrollable ? 'auto' : 'hidden';
      const row: HTMLElement = wrapper.querySelector('[role="tablist"]')!;
      row.style.display = 'flex';
      row.querySelectorAll<HTMLElement>('[role="tab"]').forEach((tab) => {
        tab.style.whiteSpace = 'nowrap';
        tab.style.flex = '0 0 auto';
        tab.style.padding = '0 1rem';
      });
      fixture.detectChanges();
      await settleObservers();
      fixture.detectChanges();
      return wrapper;
    }

    /**
     * The chevron for one edge, or null when it is not rendered.
     * @param edge - Which edge's chevron to look up.
     */
    function chevron(edge: 'start' | 'end'): HTMLButtonElement | null {
      return fixture.nativeElement.querySelector(`[data-mn-tab-scroll="${edge}"]`);
    }

    const LONG_LABELS = ['Eerste tabblad', 'Tweede tabblad', 'Derde tabblad', 'Vierde tabblad'];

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
      const wrapper = await renderBar(LONG_LABELS, 120);

      wrapper.scrollLeft = wrapper.scrollWidth;
      wrapper.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();

      expect(chevron('start')).not.toBeNull();
      expect(chevron('end')).toBeNull();
    });

    it('scrolls most of a visible width towards the pressed edge', async () => {
      const wrapper = await renderBar(LONG_LABELS, 120);
      // scrollBy is overloaded; pin the options-object form the component calls.
      const scrollBy = spyOn(wrapper, 'scrollBy') as jasmine.Spy<(options: ScrollToOptions) => void>;

      chevron('end')!.click();
      expect(scrollBy).toHaveBeenCalledWith(jasmine.objectContaining({ left: 90 }));

      component.scrollTabs(-1);
      expect(scrollBy).toHaveBeenCalledWith(jasmine.objectContaining({ left: -90 }));
    });

    it('keeps the chevrons out of the Tab order and the accessibility tree', async () => {
      await renderBar(LONG_LABELS, 120);
      const end = chevron('end')!;

      expect(end.getAttribute('tabindex')).toBe('-1');
      expect(end.getAttribute('aria-hidden')).toBe('true');
    });

    it('renders no chevron on a bar that is not scrollable', async () => {
      component.scrollable = false;
      await renderBar(LONG_LABELS, 120);

      expect(chevron('start')).toBeNull();
      expect(chevron('end')).toBeNull();
    });
  });
});

describe('MnTabComponent URL sync', () => {
  let fixture: ComponentFixture<MnTabComponent>;
  let component: MnTabComponent;
  let navigate: jasmine.Spy;
  let queryParams: BehaviorSubject<ParamMap>;

  /**
   * Boots the component against a stubbed router whose query string starts at
   * `params`, so tab restoration and URL writes can be asserted without a real
   * navigation.
   * @param params - Query parameters the URL starts with.
   */
  async function setup(params: Record<string, string> = {}): Promise<void> {
    queryParams = new BehaviorSubject<ParamMap>(convertToParamMap(params));
    navigate = jasmine.createSpy('navigate').and.resolveTo(true);
    const route = {
      queryParamMap: queryParams.asObservable(),
      snapshot: {
        get queryParamMap(): ParamMap {
          return queryParams.value;
        },
      },
    };

    await TestBed.configureTestingModule({
      imports: [MnTabComponent],
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigate } },
        { provide: ActivatedRoute, useValue: route },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MnTabComponent);
    component = fixture.componentInstance;
  }

  /** Lets the deferred restore announcement run. */
  async function flushRestore(): Promise<void> {
    await Promise.resolve();
  }

  it('restores the tab the URL names, slugging the label key', async () => {
    await setup({ tab: 'tab-invites' });
    const onClick = jasmine.createSpy('onClick');
    const items: MnTabItem[] = [
      { label: 'members.tabMembers' },
      { label: 'members.tabInvites', onClick },
    ];
    const emitted: MnTabItem[] = [];
    component.dataSource = { items, defaultActive: 0 };
    component.activeChange.subscribe((item) => emitted.push(item));
    fixture.detectChanges();

    expect(component.currentActive).toBe(items[1]);

    // The consumer renders the default tab, so a restore has to announce itself.
    await flushRestore();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(emitted).toEqual([items[1]]);
  });

  it('stays quiet when the URL names the tab that is default anyway', async () => {
    await setup({ tab: 'one' });
    const onClick = jasmine.createSpy('onClick');
    const emit = jasmine.createSpy('emit');
    component.dataSource = {
      items: [{ label: 'One', onClick }, { label: 'Two' }],
      defaultActive: 0,
    };
    component.activeChange.subscribe(emit);
    fixture.detectChanges();
    await flushRestore();

    expect(onClick).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('ignores a URL value that names no tab, leaving the default standing', async () => {
    await setup({ tab: 'gone' });
    component.dataSource = dataSource(['One', 'Two']);
    fixture.detectChanges();
    await flushRestore();

    expect(component.currentActive).toBe(component.dataSource.items[0]);
  });

  it('writes the clicked tab to the query string, replacing the history entry', async () => {
    await setup();
    component.dataSource = dataSource(['One', 'Two']);
    fixture.detectChanges();

    component.setActive(component.dataSource.items[1]);

    expect(navigate).toHaveBeenCalledWith([], {
      queryParams: { tab: 'two' },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });

  it('prefers an explicit id over the slugged label', async () => {
    await setup({ tab: 'entrants' });
    const items: MnTabItem[] = [
      { label: 'matches.hub.tab.overview', id: 'overview' },
      { label: 'matches.hub.tab.deelnemers', id: 'entrants' },
    ];
    component.dataSource = { items, defaultActive: 0 };
    fixture.detectChanges();

    expect(component.currentActive).toBe(items[1]);

    component.setActive(items[0]);
    expect(navigate).toHaveBeenCalledWith([], {
      queryParams: { tab: 'overview' },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });

  it('uses the configured parameter name', async () => {
    await setup({ tab: 'two', sub: 'three' });
    component.dataSource = { ...dataSource(['One', 'Two', 'Three']), urlParam: 'sub' };
    fixture.detectChanges();

    // `tab` belongs to another tab bar on the page; only `sub` is ours.
    expect(component.currentActive).toBe(component.dataSource.items[2]);

    component.setActive(component.dataSource.items[0]);
    expect(navigate).toHaveBeenCalledWith([], {
      queryParams: { sub: 'one' },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });

  it('stays out of the URL entirely when urlParam is false', async () => {
    await setup({ tab: 'two' });
    component.dataSource = { ...dataSource(['One', 'Two']), urlParam: false };
    fixture.detectChanges();
    await flushRestore();

    expect(component.currentActive).toBe(component.dataSource.items[0]);

    component.setActive(component.dataSource.items[1]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('follows a URL change made after render, as a back button or deep link does', async () => {
    await setup({ tab: 'one' });
    const onClick = jasmine.createSpy('onClick');
    const items: MnTabItem[] = [{ label: 'One' }, { label: 'Two', onClick }];
    component.dataSource = { items, defaultActive: 0 };
    fixture.detectChanges();

    queryParams.next(convertToParamMap({ tab: 'two' }));

    expect(component.currentActive).toBe(items[1]);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('keeps the clicked tab when the consumer rebuilds items before the URL lands', async () => {
    await setup();
    component.dataSource = dataSource(['One', 'Two']);
    fixture.detectChanges();

    // The click is announced synchronously, but the navigation it triggers is
    // not: the stubbed URL still says nothing while the consumer reacts.
    component.setActive(component.dataSource.items[1]);
    component.dataSource = dataSource(['One', 'Two']);
    fixture.detectChanges();

    expect(component.currentActive).toBe(component.dataSource.items[1]);
  });

  it('announces a restored tab once, not on every items rebuild', async () => {
    await setup({ tab: 'two' });
    const onClick = jasmine.createSpy('onClick');
    component.dataSource = {
      items: [{ label: 'One' }, { label: 'Two', onClick }],
      defaultActive: 0,
    };
    fixture.detectChanges();
    await flushRestore();
    expect(onClick).toHaveBeenCalledTimes(1);

    // A consumer whose data source is a computed rebuilds its items on any
    // unrelated change (a badge count, say); the same tab must not reload.
    component.dataSource = {
      items: [{ label: 'One' }, { label: 'Two', onClick }],
      defaultActive: 0,
    };
    fixture.detectChanges();
    await flushRestore();

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(component.currentActive).toBe(component.dataSource.items[1]);
  });

  it('numbers repeated slugs so every tab still round-trips', async () => {
    await setup({ tab: 'open-2' });
    const items: MnTabItem[] = [{ label: 'requests.open' }, { label: 'invites.open' }];
    component.dataSource = { items, defaultActive: 0 };
    fixture.detectChanges();

    expect(component.currentActive).toBe(items[1]);

    component.setActive(items[0]);
    expect(navigate).toHaveBeenCalledWith([], {
      queryParams: { tab: 'open' },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });
});

/** Host for the routed integration test: one tab bar on a real route. */
@Component({
  selector: 'mn-lib-tab-host',
  imports: [MnTabComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '<mn-tab [dataSource]="ds"></mn-tab>',
})
class TabHostComponent {
  /** Two tabs, keyed off their labels. */
  ds: MnTabDataSource = dataSource(['One', 'Two']);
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
   * Clicks the tab at `index` in the rendered bar.
   * @param harness - The routed harness the host is rendered in.
   * @param index - Index of the tab to click.
   */
  function clickTab(harness: RouterTestingHarness, index: number): void {
    const tabs = harness.routeNativeElement?.querySelectorAll<HTMLElement>('[role="tab"]');
    tabs?.[index].click();
  }

  it('changes only the query string, keeping the path and other parameters', async () => {
    const harness = await RouterTestingHarness.create('/members?filter=open');

    clickTab(harness, 1);
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/members?filter=open&tab=two');
  });

  it('marks the tab from the URL as selected on first render', async () => {
    const harness = await RouterTestingHarness.create('/members?tab=two');
    harness.detectChanges();

    const tabs = harness.routeNativeElement?.querySelectorAll<HTMLElement>('[role="tab"]');
    expect(tabs?.[1].getAttribute('aria-selected')).toBe('true');
    expect(tabs?.[0].getAttribute('aria-selected')).toBe('false');
  });
});
