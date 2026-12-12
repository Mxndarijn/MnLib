import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { Subject } from 'rxjs';

import { MnMultiSelect, MnMultiSelectOption, MnMultiSelectProps } from 'mn-angular-lib';
import { MnConfigService } from 'mn-angular-lib/core';
import { MnLanguageService } from 'mn-angular-lib/core';

/** Minimal config stub — the component only calls `resolve()`, which returns an empty config here. */
const configStub: Partial<MnConfigService> = {
  resolve: () => ({}) as never,
};

/**
 * Language stub with a never-emitting locale stream and identity translation.
 * `translateIfPresent` answers "not defined" for every key, which is what puts the
 * component on its English defaults — the state the label specs below contrast against.
 */
const languageStub: Partial<MnLanguageService> = {
  locale$: new Subject<string>().asObservable(),
  translate: (key: string) => key,
  t: (key: string) => key,
  translateIfPresent: () => undefined,
};

/**
 * Configures the testing module for a host.
 * @param host - The host component.
 * @param language - The language service stand-in.
 * @param config - The config service stand-in.
 */
async function configure(
  host: unknown,
  language: Partial<MnLanguageService> = languageStub,
  config: Partial<MnConfigService> = configStub,
): Promise<void> {
  await TestBed.configureTestingModule({
    imports: [host as never],
    providers: [
      { provide: MnConfigService, useValue: config },
      { provide: MnLanguageService, useValue: language },
    ],
  }).compileComponents();
}

/** The props the portal, label, keyboard and listener suites start from. */
const PORTAL_PROPS: MnMultiSelectProps = {
  id: 'test-ms',
  options: [
    { label: 'Alpha', value: 'a' },
    { label: 'Beta', value: 'b' },
    { label: 'Gamma', value: 'c' },
  ],
  searchable: true,
  // Pins the anchored layout: these suites assert trigger-relative positioning and
  // scroll-to-close, which the sheet deliberately does not do.
  mobileSheet: false,
};

/**
 * Host that places the multi-select inside a `transform`ed ancestor — the exact bug trigger for
 * the portal — and binds it to a form value, as an app does.
 */
@Component({
  standalone: true,
  imports: [MnMultiSelect, FormsModule],
  template: `
    <div class="transformed-ancestor" style="transform: translateY(20px); position: relative;">
      <mn-lib-multi-select
        [props]="props()"
        [ngModel]="value()"
        (ngModelChange)="value.set($event)"
      ></mn-lib-multi-select>
    </div>
  `,
})
class HostComponent {
  /** Props for the multi-select under test. */
  readonly props = signal<MnMultiSelectProps>(PORTAL_PROPS);
  /** The form value. */
  readonly value = signal<unknown[] | null>(null);
}

/**
 * The combobox trigger of the multi-select in a fixture.
 * @param fixture - The rendered host.
 */
function triggerOf(fixture: ComponentFixture<unknown>): HTMLElement {
  return fixture.nativeElement.querySelector('[role="combobox"]');
}

/**
 * Whether the list is open, as the trigger announces it.
 * @param fixture - The rendered host.
 */
function isOpen(fixture: ComponentFixture<unknown>): boolean {
  return triggerOf(fixture).getAttribute('aria-expanded') === 'true';
}

/**
 * Opens (or closes) the list with a click on the trigger, as a user does. A user's trigger is
 * on screen when they click it, so it is scrolled into view first: an open list closes itself
 * when its trigger leaves the viewport.
 * @param fixture - The rendered host.
 */
async function clickTrigger(fixture: ComponentFixture<unknown>): Promise<void> {
  // Only before opening: scrolling with the list open would close it, and the click reopen it.
  if (!isOpen(fixture)) await bringTriggerIntoView(fixture);
  triggerOf(fixture).click();
  await fixture.whenStable();
}

/** Waits one rendering frame. */
function frame(): Promise<void> {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Scrolls the trigger into view and lets the scroll event pass, so an open list's
 * trigger-visibility watcher never sees an off-screen trigger mid-test.
 * @param fixture - The rendered host.
 */
async function bringTriggerIntoView(fixture: ComponentFixture<unknown>): Promise<void> {
  triggerOf(fixture).scrollIntoView({ block: 'center' });
  await frame();
  await frame();
}

/**
 * Types into a search box.
 * @param fixture - The rendered host.
 * @param input - The search input.
 * @param text - The query.
 */
async function type(
  fixture: ComponentFixture<unknown>,
  input: HTMLInputElement,
  text: string,
): Promise<void> {
  input.value = text;
  input.dispatchEvent(new Event('input'));
  await fixture.whenStable();
}

/**
 * Regression coverage for the dropdown positioning fix.
 *
 * The panel uses `position: fixed`; when any ancestor has a `transform`/`filter`/
 * `will-change`, that ancestor becomes the containing block for fixed elements,
 * which used to drop the panel in the middle of the screen (and break on iOS).
 * The fix portals the panel to `document.body` while open so its coordinates
 * resolve against the viewport again.
 */
describe('MnMultiSelect (dropdown portal positioning)', () => {
  let fixture: ComponentFixture<HostComponent>;

  /** The portalled panel element, wherever it currently lives in the DOM. */
  function panel(): HTMLElement | null {
    return document.getElementById('test-ms-listbox');
  }

  /** The portalled click shield rendered under the anchored panel. */
  function shield(): HTMLElement | null {
    return document.getElementById('test-ms-shield');
  }

  /** Opens the list. */
  const open = (): Promise<void> => clickTrigger(fixture);

  beforeEach(async () => {
    await configure(HostComponent);
    fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
    await bringTriggerIntoView(fixture);
  });

  afterEach(() => {
    // Defensive: strip any leaked overlay so tests stay isolated.
    panel()?.remove();
    shield()?.remove();
  });

  it('renders no panel while closed', () => {
    expect(panel()).toBeNull();
  });

  it('portals the panel to document.body (not the transformed ancestor) when opened', async () => {
    await open();

    const el = panel();
    expect(el, 'panel should be rendered when open').not.toBeNull();
    // The whole point of the fix: the panel escapes the transformed wrapper.
    expect(el!.parentElement).toBe(document.body);
    expect(
      el!.closest('.transformed-ancestor'),
      'panel must not be nested inside the transformed ancestor',
    ).toBeNull();
  });

  it('positions the panel from the trigger rect with a fixed layout', async () => {
    await open();

    const el = panel()!;
    // Asserted via the class list because the Tailwind stylesheet is not loaded in
    // this isolated library test harness (computed `position` would read `static`).
    expect(el.classList.contains('fixed')).toBe(true);
    expect(el.style.width).toMatch(/px$/);
    // Anchored on whichever side of the trigger has room; exactly one of top/bottom is a pixel value.
    expect(/px$/.test(el.style.top) !== /px$/.test(el.style.bottom)).toBe(true);
    expect(el.style.left).toMatch(/px$/);
  });

  it('removes the portalled panel from the DOM when closed', async () => {
    await open();
    expect(panel()).not.toBeNull();

    await clickTrigger(fixture);
    expect(panel()).toBeNull();
  });

  it('removes the portalled panel and shield when the component is destroyed while open', async () => {
    await open();
    expect(panel()).not.toBeNull();
    expect(shield()).not.toBeNull();

    fixture.destroy();
    expect(panel()).toBeNull();
    expect(shield()).toBeNull();
  });

  it('keeps the dropdown open when clicking inside the portalled panel', async () => {
    await open();

    panel()!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await fixture.whenStable();

    expect(isOpen(fixture)).toBe(true);
    expect(panel()).not.toBeNull();
  });

  it('closes the dropdown on an outside document click', async () => {
    await open();
    expect(isOpen(fixture)).toBe(true);

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await fixture.whenStable();

    expect(isOpen(fixture)).toBe(false);
    expect(panel()).toBeNull();
  });

  it('closes the dropdown on Escape', async () => {
    await open();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();

    expect(isOpen(fixture)).toBe(false);
    expect(panel()).toBeNull();
  });

  it('closes the dropdown on window scroll', async () => {
    await open();

    window.dispatchEvent(new Event('scroll'));
    await fixture.whenStable();

    expect(isOpen(fixture)).toBe(false);
    expect(panel()).toBeNull();
  });

  it('closes the dropdown when an inner scroll container scrolls', async () => {
    await open();

    // `window:scroll` never fires for a nested scroller (a modal body, a scrollable
    // card), which used to leave the portalled panel floating at stale coordinates.
    const scroller = fixture.nativeElement.querySelector('.transformed-ancestor') as HTMLElement;
    scroller.dispatchEvent(new Event('scroll'));
    await fixture.whenStable();

    expect(isOpen(fixture)).toBe(false);
    expect(panel()).toBeNull();
  });

  it("keeps the dropdown open when the panel's own option list is scrolled", async () => {
    await open();

    panel()!.dispatchEvent(new Event('scroll'));
    await fixture.whenStable();

    expect(isOpen(fixture)).toBe(true);
    expect(panel()).not.toBeNull();
  });

  it('portals a click shield alongside the panel and tears it down on close', async () => {
    expect(shield(), 'no shield while closed').toBeNull();

    await open();

    const el = shield();
    expect(el, 'shield should be rendered when open').not.toBeNull();
    // Same escape as the panel: a fixed shield under a transformed ancestor would be
    // sized and placed against that ancestor instead of the viewport.
    expect(el!.parentElement).toBe(document.body);

    await clickTrigger(fixture);
    expect(shield()).toBeNull();
  });

  it('closes the dropdown when the shield is clicked', async () => {
    await open();

    shield()!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await fixture.whenStable();

    expect(isOpen(fixture)).toBe(false);
    expect(panel()).toBeNull();
    expect(shield()).toBeNull();
  });

  it('swallows the dismissing click instead of letting it reach what is underneath', async () => {
    await open();

    // Stands in for a modal backdrop's own click handler: it must not fire, or dismissing
    // the dropdown would tear down the surrounding modal along with it.
    const underneath = vi.fn().mockName('underneath');
    document.body.addEventListener('click', underneath);

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    shield()!.dispatchEvent(event);
    await fixture.whenStable();
    document.body.removeEventListener('click', underneath);

    expect(underneath).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it('closes the dropdown when the trigger is hidden instead of destroyed', async () => {
    await open();
    expect(panel()).not.toBeNull();

    // Guard against a vacuous pass: a visible trigger must survive the observer's
    // first (initial-state) delivery, otherwise the assertion below proves nothing.
    await waitForIntersectionObserver();
    expect(isOpen(fixture), 'visible trigger must stay open').toBe(true);

    // Exactly what a wizard step switch does: the step wrapper is display:none'd, so the
    // multi-select is never destroyed and the body-portalled panel would otherwise stay
    // on screen with no visible trigger behind it.
    const wrapper = fixture.nativeElement.querySelector('.transformed-ancestor') as HTMLElement;
    wrapper.style.display = 'none';

    await waitForIntersectionObserver();
    await fixture.whenStable();

    expect(isOpen(fixture), 'hidden trigger must close its panel').toBe(false);
    expect(panel()).toBeNull();
  });
});

/**
 * IntersectionObserver callbacks are delivered asynchronously, after layout. Two
 * animation frames plus a short real delay is comfortably past the first delivery.
 */
async function waitForIntersectionObserver(): Promise<void> {
  await frame();
  await frame();
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
}

/**
 * Coverage for the opt-in "collapse selected to a count summary" feature: once the
 * number of selected options passes a threshold, the trigger renders a single
 * summary (e.g. "18 selected") instead of every chip.
 */
@Component({
  standalone: true,
  imports: [MnMultiSelect, FormsModule],
  template: ` <mn-lib-multi-select
    [props]="props()"
    [ngModel]="value()"
    (ngModelChange)="value.set($event)"
  ></mn-lib-multi-select>`,
})
class CollapseHostComponent {
  /** Six selectable options so tests can cross the default threshold of 5. */
  readonly props = signal<MnMultiSelectProps>({
    id: 'collapse-ms',
    options: [
      { label: 'One', value: 1 },
      { label: 'Two', value: 2 },
      { label: 'Three', value: 3 },
      { label: 'Four', value: 4 },
      { label: 'Five', value: 5 },
      { label: 'Six', value: 6 },
    ],
  });
  /** The form value. */
  readonly value = signal<unknown[] | null>(null);
}

describe('MnMultiSelect (collapse to count summary)', () => {
  let fixture: ComponentFixture<CollapseHostComponent>;

  /**
   * The chip/summary elements rendered directly in the trigger's selected-values row.
   * Selects only the row's direct `<span>` children so nested chip buttons are not
   * double-counted.
   */
  function chips(): HTMLElement[] {
    return Array.from(fixture.nativeElement.querySelectorAll('#collapse-ms > div > span'));
  }

  /** The visible text of the trigger's selected-values row. */
  function triggerText(): string {
    return (fixture.nativeElement.querySelector('#collapse-ms') as HTMLElement).textContent!.trim();
  }

  /**
   * Builds the host with per-test props.
   * @param props - Props merged over the defaults.
   */
  async function build(props: Partial<MnMultiSelectProps>): Promise<void> {
    fixture = TestBed.createComponent(CollapseHostComponent);
    fixture.componentInstance.props.set({ ...fixture.componentInstance.props(), ...props });
    await fixture.whenStable();
  }

  /**
   * Writes a selection in through the form.
   * @param values - The selected values.
   */
  async function select(values: unknown[]): Promise<void> {
    fixture.componentInstance.value.set(values);
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await configure(CollapseHostComponent);
  });

  it('renders individual chips by default when no collapse props are set', async () => {
    await build({});
    await select([1, 2, 3, 4, 5, 6]);

    expect(chips().length).toBe(6);
  });

  it('renders individual chips at the threshold (count not greater than threshold)', async () => {
    await build({ collapsePlaceholder: '{count} selected' });
    // Exactly 5 selected == default threshold; collapse only triggers when strictly greater.
    await select([1, 2, 3, 4, 5]);

    expect(chips().length).toBe(5);
  });

  it('collapses to the summary with the custom placeholder above the threshold', async () => {
    await build({ collapsePlaceholder: '{count} selected' });
    await select([1, 2, 3, 4, 5, 6]);

    expect(chips().length).toBe(1);
    expect(triggerText()).toBe('6 selected');
  });

  it('substitutes every {count} token in the placeholder', async () => {
    await build({ collapsePlaceholder: '{count} of many ({count})' });
    await select([1, 2, 3, 4, 5, 6]);

    expect(triggerText()).toBe('6 of many (6)');
  });

  it('falls back to "{count} selected" when collapse is enabled via threshold only', async () => {
    await build({ collapseThreshold: 2 });
    await select([1, 2, 3]);

    expect(chips().length).toBe(1);
    expect(triggerText()).toBe('3 selected');
  });

  it('honours an explicit collapseThreshold instead of the default', async () => {
    await build({ collapseThreshold: 3, collapsePlaceholder: '{count} chosen' });
    await select([1, 2, 3]);
    expect(chips().length).toBe(3);

    await select([1, 2, 3, 4]);
    expect(triggerText()).toBe('4 chosen');
  });

  it('says everything is selected as soon as it is, whatever the threshold', async () => {
    // A short option list never reaches a threshold, so without this a fully-selected
    // three-option field could only ever render three chips to count.
    await build({ allSelectedPlaceholder: 'All selected', collapseThreshold: 99 });
    await select([1, 2, 3, 4, 5, 6]);

    expect(chips().length).toBe(1);
    expect(triggerText()).toBe('All selected');
  });

  it('enables collapsing on its own, with no other collapse prop set', async () => {
    await build({ allSelectedPlaceholder: 'All selected' });
    await select([1, 2, 3, 4, 5, 6]);

    expect(triggerText()).toBe('All selected');
  });

  it('goes back to chips the moment one option is deselected', async () => {
    await build({ allSelectedPlaceholder: 'All selected' });
    await select([1, 2, 3, 4, 5, 6]);

    await select([1, 2, 3, 4, 5]);

    // Five of six is under the default threshold, so the summary must not linger.
    expect(chips().length).toBe(5);
  });

  it('prefers the all-selected summary over the count one, and hands back below the full set', async () => {
    await build({
      allSelectedPlaceholder: 'All selected',
      collapsePlaceholder: '{count} selected',
      collapseThreshold: 4,
    });
    await select([1, 2, 3, 4, 5, 6]);
    expect(triggerText()).toBe('All selected');

    await select([1, 2, 3, 4, 5]);
    expect(triggerText()).toBe('5 selected');
  });

  it('substitutes {count} in the all-selected summary too', async () => {
    await build({ allSelectedPlaceholder: 'All {count} selected' });
    await select([1, 2, 3, 4, 5, 6]);

    expect(triggerText()).toBe('All 6 selected');
  });

  it('never claims everything is selected when there is nothing to select', async () => {
    // An empty selection of zero options would otherwise satisfy a naive length comparison.
    await build({ allSelectedPlaceholder: 'All selected', options: [] });
    await select([]);

    expect(triggerText()).not.toContain('All selected');
  });

  /**
   * The trigger doubles as the dismiss target for an open panel, so a click on it must be
   * safe. Removal is the × button's job alone — a chip body that removed on click turned
   * every attempt to close the dropdown into a silent deletion.
   */
  describe('chip removal', () => {
    /** The × button inside the first rendered chip. */
    function firstChipRemoveButton(): HTMLElement {
      return chips()[0].querySelector('button') as HTMLElement;
    }

    it('keeps the selection when the chip body is clicked', async () => {
      await build({});
      await select([1, 2]);

      // The label span, i.e. the bulk of the chip's surface.
      const label = chips()[0].querySelector('span') as HTMLElement;
      label.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await fixture.whenStable();

      expect(fixture.componentInstance.value()).toEqual([1, 2]);
      expect(chips().length).toBe(2);
    });

    it('lets a chip-body click through to the trigger so it toggles the panel', async () => {
      await build({ mobileSheet: false });
      await select([1, 2]);

      chips()[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await fixture.whenStable();

      expect(isOpen(fixture)).toBe(true);
      expect(fixture.componentInstance.value()).toEqual([1, 2]);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();
    });

    it('removes the option from the × button, without toggling the panel', async () => {
      await build({ mobileSheet: false });
      await select([1, 2]);

      firstChipRemoveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await fixture.whenStable();

      expect(fixture.componentInstance.value()).toEqual([2]);
      expect(isOpen(fixture)).toBe(false);
    });
  });
});

/**
 * Coverage for the mobile bottom sheet and the auto-enabling search input.
 *
 * The sheet exists because the anchored panel sits at the trigger's bottom edge, which
 * on a phone is exactly where the soft keyboard appears once the search field is
 * focused. Viewport width is stubbed rather than measured so neither suite depends on
 * the size of the Karma iframe.
 */
@Component({
  standalone: true,
  imports: [MnMultiSelect],
  template: ` <mn-lib-multi-select [props]="props()"></mn-lib-multi-select> `,
})
class SheetHostComponent {
  /** Props for the multi-select under test; each spec overrides before first render. */
  readonly props = signal<MnMultiSelectProps>({
    id: 'sheet-ms',
    label: 'Members',
    options: [],
  });
}

describe('MnMultiSelect (mobile sheet and search threshold)', () => {
  let fixture: ComponentFixture<SheetHostComponent>;

  /** Builds `count` distinct options, enough to cross whichever threshold is under test. */
  function optionsOfLength(count: number): MnMultiSelectOption[] {
    return Array.from({ length: count }, (_, i) => ({ label: `Option ${i + 1}`, value: i + 1 }));
  }

  /**
   * Forces the breakpoint the component reads at init. Stubbing `matchMedia` (rather
   * than resizing) keeps the layout under test independent of the runner's window.
   */
  function stubViewport(narrow: boolean): void {
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: narrow,
      media: '',
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    } as unknown as MediaQueryList);
  }

  /** The portalled panel, wherever it currently lives in the DOM. */
  function panel(): HTMLElement | null {
    return document.getElementById('sheet-ms-listbox');
  }

  /** The portalled sheet backdrop, if one is rendered. */
  function backdrop(): HTMLElement | null {
    return document.querySelector('.mn-sheet-backdrop');
  }

  /** The shared bottom-sheet container (mn-bottom-sheet's chrome), if in sheet mode. */
  function sheet(): HTMLElement | null {
    return document.querySelector('.mn-sheet-container');
  }

  /** The mn-bottom-sheet host element that gets portalled to the body in sheet mode. */
  function sheetHost(): HTMLElement | null {
    return document.querySelector('mn-bottom-sheet');
  }

  /** The anchored popover wrapper (the trigger-positioned panel), if in popover mode. */
  function anchoredPanel(): HTMLElement | null {
    return document.querySelector('.max-h-60');
  }

  /** The search input inside the panel, if one is rendered (rendered by mn-lib-input-field). */
  function searchInput(): HTMLInputElement | null {
    return panel()?.querySelector('mn-lib-input-field input') ?? null;
  }

  /**
   * Builds the host with per-test props and opens the list.
   * @param props - Props merged over the defaults.
   */
  async function openWith(props: Partial<MnMultiSelectProps>): Promise<void> {
    fixture = TestBed.createComponent(SheetHostComponent);
    fixture.componentInstance.props.set({ ...fixture.componentInstance.props(), ...props });
    await fixture.whenStable();
    await clickTrigger(fixture);
  }

  /** Closes the list with Escape. */
  async function closeWithEscape(): Promise<void> {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await configure(SheetHostComponent);
  });

  afterEach(() => {
    // Defensive: strip any leaked overlay so tests stay isolated.
    panel()?.remove();
    backdrop()?.remove();
    sheetHost()?.remove();
  });

  describe('search threshold', () => {
    beforeEach(() => stubViewport(false));

    it('hides the search input just below the default threshold of 8', async () => {
      await openWith({ options: optionsOfLength(7) });
      expect(searchInput()).toBeNull();
    });

    it('auto-enables the search input at the default threshold of 8', async () => {
      await openWith({ options: optionsOfLength(8) });
      expect(searchInput()).not.toBeNull();
    });

    it('lets an explicit searchable:false suppress search on a long list', async () => {
      await openWith({ options: optionsOfLength(20), searchable: false });
      expect(searchInput()).toBeNull();
    });

    it('lets an explicit searchable:true force search on a short list', async () => {
      await openWith({ options: optionsOfLength(2), searchable: true });
      expect(searchInput()).not.toBeNull();
    });

    it('honours a custom searchThreshold instead of the default', async () => {
      await openWith({ options: optionsOfLength(3), searchThreshold: 3 });
      expect(searchInput()).not.toBeNull();
    });

    it('still filters the option list through the auto-enabled input', async () => {
      await openWith({ options: optionsOfLength(10) });

      await type(fixture, searchInput()!, 'Option 1');

      // "Option 1" and "Option 10" — a substring match, so both survive.
      const labels = Array.from(panel()!.querySelectorAll('[role="option"]')).map((o) =>
        o.textContent?.trim(),
      );
      expect(labels).toEqual(['Option 1', 'Option 10']);
    });
  });

  describe('narrow viewport', () => {
    beforeEach(() => stubViewport(true));

    it('renders the panel as a sheet with a backdrop', async () => {
      await openWith({ options: optionsOfLength(10) });

      expect(sheet()).not.toBeNull();
      expect(backdrop()).not.toBeNull();
    });

    it('portals the sheet host to document.body so its fixed chrome anchors to the viewport', async () => {
      await openWith({ options: optionsOfLength(10) });

      // The whole mn-bottom-sheet host (backdrop + container) is relocated as one unit.
      expect(sheetHost()!.parentElement).toBe(document.body);
      expect(sheetHost()!.contains(backdrop())).toBe(true);
      expect(sheetHost()!.contains(panel())).toBe(true);
    });

    it('drops the trigger-relative inline position that only the anchored panel needs', async () => {
      await openWith({ options: optionsOfLength(10) });

      const el = panel()!;
      expect(el.style.top).toBe('');
      expect(el.style.left).toBe('');
      expect(el.style.width).toBe('');
    });

    it('stays open on scroll and resize, which the soft keyboard triggers', async () => {
      await openWith({ options: optionsOfLength(10) });

      // Focusing the search field fires `resize` on Android; closing there would
      // dismiss the sheet the instant the user tries to search.
      window.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('scroll'));
      await fixture.whenStable();

      expect(isOpen(fixture)).toBe(true);
      expect(panel()).not.toBeNull();
    });

    it('closes on an outside click and tears down both overlays', async () => {
      await openWith({ options: optionsOfLength(10) });

      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await fixture.whenStable();

      expect(isOpen(fixture)).toBe(false);
      expect(panel()).toBeNull();
      expect(backdrop()).toBeNull();
    });

    it('removes both overlays when destroyed while open', async () => {
      await openWith({ options: optionsOfLength(10) });

      fixture.destroy();

      expect(panel()).toBeNull();
      expect(backdrop()).toBeNull();
    });

    it('locks body scroll while open and restores the previous value on close', async () => {
      document.body.style.overflow = 'auto';
      await openWith({ options: optionsOfLength(10) });
      expect(document.body.style.overflow).toBe('hidden');

      await closeWithEscape();
      expect(document.body.style.overflow).toBe('auto');

      document.body.style.overflow = '';
    });

    it('captures a min-height floor once the sheet has opened, and re-measures on the next open', async () => {
      await openWith({ options: optionsOfLength(10) });
      // The floor is measured on the next frame, so it is not set yet.
      expect(sheet()!.style.minHeight).toBe('');

      await frame();
      await fixture.whenStable();
      expect(sheet()!.style.minHeight).toMatch(/px$/);

      await closeWithEscape();
      await clickTrigger(fixture);
      expect(sheet()!.style.minHeight, 'cleared on close').toBe('');
    });

    it('keeps the anchored panel when mobileSheet is disabled', async () => {
      await openWith({ options: optionsOfLength(10), mobileSheet: false });

      expect(backdrop()).toBeNull();
      // Anchored on whichever side of the trigger has room; exactly one of top/bottom is a pixel value.
      expect(
        /px$/.test(anchoredPanel()!.style.top) !== /px$/.test(anchoredPanel()!.style.bottom),
      ).toBe(true);
    });
  });

  describe('wide viewport', () => {
    beforeEach(() => stubViewport(false));

    it('keeps the trigger-anchored panel, renders no backdrop and leaves body scroll alone', async () => {
      await openWith({ options: optionsOfLength(10) });

      expect(sheet()).toBeNull();
      expect(backdrop()).toBeNull();
      expect(document.body.style.overflow).toBe('');
      // Anchored on whichever side of the trigger has room; exactly one of top/bottom is a pixel value.
      expect(
        /px$/.test(anchoredPanel()!.style.top) !== /px$/.test(anchoredPanel()!.style.bottom),
      ).toBe(true);
    });
  });
});

/**
 * Label resolution for the strings the component renders itself.
 *
 * These are the labels no call site is forced to pass: search auto-enables at
 * `searchThreshold` options, so its placeholder appears on screen without anyone
 * opting in, and the trigger's empty text and the "nothing matched" line likewise.
 * Each has to resolve through the config layer and a conventional translation key
 * before falling back to English.
 */
describe('MnMultiSelect (own labels)', () => {
  let fixture: ComponentFixture<HostComponent>;

  /** Translations the language stub reports as defined for this spec. */
  let bundle: Record<string, string>;

  /** Config the config stub resolves for the multi-select in this spec. */
  let config: Record<string, string>;

  /**
   * Builds the component with the current `bundle`/`config`.
   * @param props - Props merged over the defaults.
   */
  async function build(props?: Partial<MnMultiSelectProps>): Promise<void> {
    await configure(
      HostComponent,
      {
        locale$: new Subject<string>().asObservable(),
        translate: (key: string) => bundle[key] ?? key,
        t: (key: string) => bundle[key] ?? key,
        translateIfPresent: (key: string) => bundle[key],
      },
      { resolve: () => config as never },
    );
    fixture = TestBed.createComponent(HostComponent);
    if (props) fixture.componentInstance.props.set({ ...PORTAL_PROPS, ...props });
    await fixture.whenStable();
  }

  /** The search box inside the open panel. */
  const search = (): HTMLInputElement =>
    document.getElementById('test-ms-search') as HTMLInputElement;

  /** The text the closed trigger shows. */
  const triggerText = (): string => triggerOf(fixture).textContent!.trim();

  /** Types a query nobody matches and returns the panel's text. */
  async function emptyListText(): Promise<string> {
    await type(fixture, search(), 'zzz');
    return document.getElementById('test-ms-listbox')!.textContent!.trim();
  }

  beforeEach(() => {
    bundle = {};
    config = {};
  });

  afterEach(() => {
    document.getElementById('test-ms-listbox')?.remove();
    document.getElementById('test-ms-shield')?.remove();
  });

  it('falls back to English when nothing is configured and no key is defined', async () => {
    await build();
    expect(triggerText()).toBe('Select...');

    await clickTrigger(fixture);
    expect(search().getAttribute('placeholder')).toBe('Search...');
    expect(await emptyListText()).toBe('No options found');
  });

  it('uses the conventional keys once the app defines them, on the placeholder and the aria-label', async () => {
    bundle = {
      'mnMultiSelect.search': 'Zoeken...',
      'mnMultiSelect.placeholder': 'Selecteer...',
      'mnMultiSelect.noOptions': 'Geen opties gevonden',
    };
    await build();
    expect(triggerText()).toBe('Selecteer...');

    await clickTrigger(fixture);
    expect(search().getAttribute('placeholder')).toBe('Zoeken...');
    expect(search().getAttribute('aria-label')).toBe('Zoeken...');
    expect(await emptyListText()).toBe('Geen opties gevonden');
  });

  it('prefers resolved config over the conventional key', async () => {
    bundle = { 'mnMultiSelect.search': 'from key' };
    config = { searchPlaceholder: 'from config' };
    await build();
    await clickTrigger(fixture);

    expect(search().getAttribute('placeholder')).toBe('from config');
  });

  it('prefers an explicit prop over both config and the key', async () => {
    bundle = { 'mnMultiSelect.search': 'from key' };
    config = { searchPlaceholder: 'from config' };
    await build({ searchPlaceholder: 'from props' });
    await clickTrigger(fixture);

    expect(search().getAttribute('placeholder')).toBe('from props');
  });

  it('resolves the collapsed summary through the key, keeping the count token', async () => {
    bundle = { 'mnMultiSelect.selectedCount': '{count} geselecteerd' };
    await build({ collapseThreshold: 1 });
    fixture.componentInstance.value.set(['a', 'b']);
    await fixture.whenStable();

    expect(triggerText()).toBe('2 geselecteerd');
  });
});

/**
 * Keyboard use of the multi-select, the WAI-ARIA combobox pattern: options are not Tab stops, the
 * arrow keys move `aria-activedescendant`, and Enter or Space toggles without closing the list.
 * Reuses the portal suite's host, which is pinned to the anchored layout.
 */
describe('MnMultiSelect (keyboard)', () => {
  let fixture: ComponentFixture<HostComponent>;

  /** The combobox trigger. */
  function trigger(): HTMLElement {
    return triggerOf(fixture);
  }

  /** The rendered options in the portalled panel. */
  function options(): HTMLElement[] {
    return Array.from(document.querySelectorAll('#test-ms-listbox [role="option"]'));
  }

  /**
   * Presses a key the way a browser delivers it and lets the view update.
   * @param target - The focused element.
   * @param key - The KeyboardEvent key value.
   * @returns The event, to check whether the field claimed it.
   */
  async function press(target: HTMLElement, key: string): Promise<KeyboardEvent> {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    await fixture.whenStable();
    return event;
  }

  beforeEach(async () => {
    await configure(HostComponent);
    fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
    await bringTriggerIntoView(fixture);
  });

  afterEach(() => {
    document.getElementById('test-ms-listbox')?.remove();
    document.getElementById('test-ms-shield')?.remove();
  });

  it('opens on ArrowDown with the first option active and no option in the Tab order', async () => {
    const event = await press(trigger(), 'ArrowDown');

    expect(event.defaultPrevented).toBe(true);
    expect(isOpen(fixture)).toBe(true);
    expect(trigger().getAttribute('aria-activedescendant')).toBe('test-ms-option-0');
    expect(options().every((option) => option.getAttribute('tabindex') === null)).toBe(true);
  });

  it('toggles the active option with Enter and Space and stays open', async () => {
    await press(trigger(), 'ArrowDown');
    await press(trigger(), 'ArrowDown');

    const enter = await press(trigger(), 'Enter');
    expect(enter.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.value()).toEqual(['b']);
    expect(isOpen(fixture)).toBe(true);

    await press(trigger(), 'ArrowDown');
    await press(trigger(), ' ');
    expect(fixture.componentInstance.value()).toEqual(['b', 'c']);

    await press(trigger(), ' ');
    expect(fixture.componentInstance.value(), 'Space again removes it').toEqual(['b']);
  });

  it('skips options blocked by maxSelections', async () => {
    fixture.componentInstance.props.set({ ...PORTAL_PROPS, maxSelections: 1 });
    await fixture.whenStable();

    await press(trigger(), 'ArrowDown');
    await press(trigger(), 'Enter');
    expect(fixture.componentInstance.value()).toEqual(['a']);

    await press(trigger(), 'ArrowDown');
    expect(
      trigger().getAttribute('aria-activedescendant'),
      'Beta and Gamma are blocked at the maximum',
    ).toBe('test-ms-option-0');
  });

  it('closes on Escape and ignores keys pressed on a chip remove button', async () => {
    await press(trigger(), 'ArrowDown');
    await press(trigger(), 'Enter');
    await press(trigger(), 'Escape');
    expect(isOpen(fixture)).toBe(false);

    const remove = trigger().querySelector('button') as HTMLElement;
    const event = await press(remove, 'ArrowDown');
    expect(event.defaultPrevented).toBe(false);
    expect(isOpen(fixture)).toBe(false);
  });
});

/**
 * The chip ✕ is named for a screen reader. It went through no translation at all, so a Dutch
 * page read "Remove Bardienst"; it now resolves mnMultiSelect.removeOption like every other label.
 */
describe('MnMultiSelect remove label', () => {
  /**
   * Renders the select with Alpha chosen and returns its chip's remove button.
   * @param language - The language service stand-in.
   */
  async function removeButton(language: Partial<MnLanguageService>): Promise<HTMLElement> {
    await configure(HostComponent, language);
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.value.set(['a']);
    await fixture.whenStable();
    return triggerOf(fixture).querySelector('button') as HTMLElement;
  }

  it('falls back to English when the app defines no key', async () => {
    expect((await removeButton(languageStub)).getAttribute('aria-label')).toBe('Remove Alpha');
  });

  it('uses the translated template with the option filled in', async () => {
    const button = await removeButton({
      ...languageStub,
      translateIfPresent: (key: string) =>
        key === 'mnMultiSelect.removeOption' ? '{label} verwijderen' : undefined,
    });
    expect(button.getAttribute('aria-label')).toBe('Alpha verwijderen');
  });
});

/** The event types of the open-only dismissal listeners. */
const DISMISS_TYPES = ['click', 'keydown', 'scroll', 'resize'];

/** One dismissal-type `addEventListener`/`removeEventListener` call on `document` or `window`. */
type GlobalListenerCall = {
  target: 'document' | 'window';
  type: string;
  listener: unknown;
};

/**
 * Records every dismissal-type listener added to or removed from `document` and `window` from now
 * on, still installing and removing them for real.
 * @returns The calls seen so far, live.
 */
function trackGlobalListeners(): {
  added: GlobalListenerCall[];
  removed: GlobalListenerCall[];
} {
  const added: GlobalListenerCall[] = [];
  const removed: GlobalListenerCall[] = [];
  const targets: ['document' | 'window', EventTarget][] = [
    ['document', document],
    ['window', window],
  ];
  // The real methods come from the prototype, never from `target`: if a spy from an earlier test
  // were still installed there, binding `target.addEventListener` would bind that spy, and this
  // implementation would call itself until the stack overflows.
  const { addEventListener: add, removeEventListener: remove } = EventTarget.prototype;
  for (const [name, target] of targets) {
    vi.spyOn(target, 'addEventListener').mockImplementation(
      (type: string, listener: EventListenerOrEventListenerObject | null, options?: unknown) => {
        if (DISMISS_TYPES.includes(type)) added.push({ target: name, type, listener });
        add.call(target, type, listener, options as AddEventListenerOptions);
      },
    );
    vi.spyOn(target, 'removeEventListener').mockImplementation(
      (type: string, listener: EventListenerOrEventListenerObject | null, options?: unknown) => {
        if (DISMISS_TYPES.includes(type)) removed.push({ target: name, type, listener });
        remove.call(target, type, listener, options as EventListenerOptions);
      },
    );
  }
  return { added, removed };
}

/**
 * Whether every listener in `added` was removed again with the same target, type and function.
 * @param calls - The tracked calls.
 * @returns True when nothing is left installed.
 */
function allRemoved(calls: {
  added: GlobalListenerCall[];
  removed: GlobalListenerCall[];
}): boolean {
  return calls.added.every((a) =>
    calls.removed.some(
      (r) => r.target === a.target && r.type === a.type && r.listener === a.listener,
    ),
  );
}

/**
 * The document click, Escape and window scroll/resize listeners exist only while the panel is
 * open. As host listeners they lived for the component's whole life, and in a zoneless app every
 * one of those events then marked the view and ticked the app, open or not.
 */
describe('MnMultiSelect (open-only global listeners)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let calls: {
    added: GlobalListenerCall[];
    removed: GlobalListenerCall[];
  };

  beforeEach(async () => {
    await configure(HostComponent);
    // Installed before the component exists, so a listener added at creation would show.
    calls = trackGlobalListeners();
    fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
  });

  afterEach(() => {
    document.getElementById('test-ms-listbox')?.remove();
    document.getElementById('test-ms-shield')?.remove();
  });

  it('adds no document or window listener while closed', () => {
    document.body.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.dispatchEvent(new Event('scroll'));

    expect(calls.added).toEqual([]);
  });

  it('listens while open and closes on an outside click', async () => {
    await clickTrigger(fixture);

    const installed = calls.added.map((c) => `${c.target}:${c.type}`);
    expect(installed).toContain('document:click');
    expect(installed).toContain('document:keydown');
    expect(installed).toContain('window:scroll');
    expect(installed).toContain('window:resize');

    document.body.click();
    await fixture.whenStable();

    expect(isOpen(fixture)).toBe(false);
  });

  it('removes every listener on close', async () => {
    await clickTrigger(fixture);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();

    expect(calls.added.length).toBeGreaterThan(0);
    expect(allRemoved(calls)).toBe(true);
  });

  it('removes every listener when destroyed while open', async () => {
    await clickTrigger(fixture);

    fixture.destroy();

    expect(allRemoved(calls)).toBe(true);
  });
});

/** Host binding the multi-select to a reactive control, for writes the form makes itself. */
@Component({
  standalone: true,
  imports: [MnMultiSelect, ReactiveFormsModule],
  template: `<mn-lib-multi-select [props]="props()" [formControl]="control"></mn-lib-multi-select>`,
})
class ControlHostComponent {
  /** The control the field is bound to. */
  readonly control = new FormControl<string[] | null>(null);
  /** The field's props. */
  readonly props = signal<MnMultiSelectProps>({ ...PORTAL_PROPS, id: 'ctl-ms' });
}

describe('MnMultiSelect (selection the form writes in)', () => {
  let fixture: ComponentFixture<ControlHostComponent>;

  /** The labels of the chips the trigger shows, in order. */
  const chipLabels = (): string[] =>
    Array.from(fixture.nativeElement.querySelectorAll('#ctl-ms > div > span > span[title]')).map(
      (label) => (label as HTMLElement).textContent!.trim(),
    );

  beforeEach(async () => {
    await configure(ControlHostComponent);
    fixture = TestBed.createComponent(ControlHostComponent);
    await fixture.whenStable();
  });

  it('lists the chips in option order, not selection order', async () => {
    fixture.componentInstance.control.setValue(['c', 'a']);
    await fixture.whenStable();

    expect(chipLabels()).toEqual(['Alpha', 'Gamma']);
  });

  it('sees an array the form changed in place and wrote back', async () => {
    const value = ['a'];
    fixture.componentInstance.control.setValue(value);
    await fixture.whenStable();
    expect(chipLabels()).toEqual(['Alpha']);

    value.push('b');
    fixture.componentInstance.control.setValue(value);
    await fixture.whenStable();

    expect(chipLabels()).toEqual(['Alpha', 'Beta']);
  });

  it('shows a selected value once its option arrives', async () => {
    fixture.componentInstance.control.setValue(['d']);
    await fixture.whenStable();
    expect(chipLabels()).toEqual([]);

    const props = fixture.componentInstance.props();
    fixture.componentInstance.props.set({
      ...props,
      options: [...props.options, { label: 'Delta', value: 'd' }],
    });
    await fixture.whenStable();

    expect(chipLabels()).toEqual(['Delta']);
  });
});
