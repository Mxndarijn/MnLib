import { Component, ChangeDetectionStrategy } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Subject } from 'rxjs';

import { MnMultiSelect, MnMultiSelectOption, MnMultiSelectProps } from 'mn-angular-lib';
import { MnConfigService } from 'mn-angular-lib/core';
import { MnLanguageService } from 'mn-angular-lib/core';

/**
 * Regression coverage for the dropdown positioning fix.
 *
 * The panel uses `position: fixed`; when any ancestor has a `transform`/`filter`/
 * `will-change`, that ancestor becomes the containing block for fixed elements,
 * which used to drop the panel in the middle of the screen (and break on iOS).
 * The fix portals the panel to `document.body` while open so its coordinates
 * resolve against the viewport again. These specs assert the portal behaviour
 * plus the preserved open/close semantics.
 */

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

/** Host that places the multi-select inside a `transform`ed ancestor — the exact bug trigger. */
@Component({
  standalone: true,
  imports: [MnMultiSelect],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="transformed-ancestor" style="transform: translateY(20px); position: relative;">
      <mn-lib-multi-select [props]="props"></mn-lib-multi-select>
    </div>
  `,
})
class HostComponent {
  /**
   * Props for the multi-select under test. `mobileSheet: false` pins the anchored
   * layout: this suite asserts trigger-relative positioning and scroll-to-close, both
   * of which the sheet deliberately does not do — without the pin the assertions would
   * hinge on how wide the Karma iframe happens to be.
   */
  props: MnMultiSelectProps = {
    id: 'test-ms',
    options: [
      { label: 'Alpha', value: 'a' },
      { label: 'Beta', value: 'b' },
      { label: 'Gamma', value: 'c' },
    ],
    searchable: true,
    mobileSheet: false,
  };
}

describe('MnMultiSelect (dropdown portal positioning)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let component: MnMultiSelect;

  /** The portalled panel element, wherever it currently lives in the DOM. */
  function panel(): HTMLElement | null {
    return document.getElementById('test-ms-listbox');
  }

  /** The portalled click shield rendered under the anchored panel. */
  function shield(): HTMLElement | null {
    return document.getElementById('test-ms-shield');
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: MnConfigService, useValue: configStub },
        { provide: MnLanguageService, useValue: languageStub },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    component = fixture.debugElement.query(By.directive(MnMultiSelect)).componentInstance;
  });

  afterEach(() => {
    // Defensive: strip any leaked overlay so tests stay isolated.
    panel()?.remove();
    shield()?.remove();
  });

  it('renders no panel while closed', () => {
    expect(panel()).toBeNull();
  });

  it('portals the panel to document.body (not the transformed ancestor) when opened', () => {
    component.toggle();
    fixture.detectChanges();

    const el = panel();
    expect(el).withContext('panel should be rendered when open').not.toBeNull();
    // The whole point of the fix: the panel escapes the transformed wrapper.
    expect(el!.parentElement).toBe(document.body);
    expect(el!.closest('.transformed-ancestor'))
      .withContext('panel must not be nested inside the transformed ancestor')
      .toBeNull();
  });

  it('positions the panel from the trigger rect with a fixed layout', () => {
    component.toggle();
    fixture.detectChanges();

    const el = panel()!;
    // Uses the `fixed` utility so the (now body-anchored) panel tracks the viewport.
    // Asserted via the class list because the Tailwind stylesheet is not loaded in
    // this isolated library test harness (computed `position` would read `static`).
    expect(el.classList.contains('fixed')).toBeTrue();
    // Top/left/width are derived from the trigger rect and applied as inline styles.
    expect(el.style.width).toMatch(/px$/);
    // Anchored on whichever side of the trigger has room; exactly one of top/bottom is a pixel value.
    expect(/px$/.test(el.style.top) !== /px$/.test(el.style.bottom)).toBeTrue();
    expect(el.style.left).toMatch(/px$/);
  });

  it('removes the portalled panel from the DOM when closed', () => {
    component.toggle();
    fixture.detectChanges();
    expect(panel()).not.toBeNull();

    component.toggle();
    fixture.detectChanges();
    expect(panel()).toBeNull();
  });

  it('removes the portalled panel when the component is destroyed while open', () => {
    component.toggle();
    fixture.detectChanges();
    expect(panel()).not.toBeNull();

    fixture.destroy();
    expect(panel()).toBeNull();
  });

  it('keeps the dropdown open when clicking inside the portalled panel', () => {
    component.toggle();
    fixture.detectChanges();

    const el = panel()!;
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();

    expect(component.isOpen).toBeTrue();
    expect(panel()).not.toBeNull();
  });

  it('closes the dropdown on an outside document click', () => {
    component.toggle();
    fixture.detectChanges();
    expect(component.isOpen).toBeTrue();

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();

    expect(component.isOpen).toBeFalse();
    expect(panel()).toBeNull();
  });

  it('closes the dropdown on Escape', () => {
    component.toggle();
    fixture.detectChanges();
    expect(component.isOpen).toBeTrue();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(component.isOpen).toBeFalse();
    expect(panel()).toBeNull();
  });

  it('closes the dropdown on window scroll', () => {
    component.toggle();
    fixture.detectChanges();
    expect(component.isOpen).toBeTrue();

    component.onWindowScrollOrResize();
    fixture.detectChanges();

    expect(component.isOpen).toBeFalse();
    expect(panel()).toBeNull();
  });

  it('closes the dropdown when an inner scroll container scrolls', () => {
    component.toggle();
    fixture.detectChanges();
    expect(component.isOpen).toBeTrue();

    // `window:scroll` never fires for a nested scroller (a modal body, a scrollable
    // card), which used to leave the portalled panel floating at stale coordinates.
    const scroller = fixture.nativeElement.querySelector('.transformed-ancestor') as HTMLElement;
    scroller.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    expect(component.isOpen).toBeFalse();
    expect(panel()).toBeNull();
  });

  it("keeps the dropdown open when the panel's own option list is scrolled", () => {
    component.toggle();
    fixture.detectChanges();

    panel()!.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    expect(component.isOpen).toBeTrue();
    expect(panel()).not.toBeNull();
  });

  it('portals a click shield alongside the panel and tears it down on close', () => {
    expect(shield()).withContext('no shield while closed').toBeNull();

    component.toggle();
    fixture.detectChanges();

    const el = shield();
    expect(el).withContext('shield should be rendered when open').not.toBeNull();
    // Same escape as the panel: a fixed shield under a transformed ancestor would be
    // sized and placed against that ancestor instead of the viewport.
    expect(el!.parentElement).toBe(document.body);

    component.toggle();
    fixture.detectChanges();
    expect(shield()).toBeNull();
  });

  it('removes the shield when the component is destroyed while open', () => {
    component.toggle();
    fixture.detectChanges();
    expect(shield()).not.toBeNull();

    fixture.destroy();
    expect(shield()).toBeNull();
  });

  it('closes the dropdown when the shield is clicked', () => {
    component.toggle();
    fixture.detectChanges();

    shield()!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    fixture.detectChanges();

    expect(component.isOpen).toBeFalse();
    expect(panel()).toBeNull();
    expect(shield()).toBeNull();
  });

  it('swallows the dismissing click instead of letting it reach what is underneath', () => {
    component.toggle();
    fixture.detectChanges();

    // Stands in for a modal backdrop's own click handler: it must not fire, or dismissing
    // the dropdown would tear down the surrounding modal along with it.
    const underneath = jasmine.createSpy('underneath');
    document.body.addEventListener('click', underneath);

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    shield()!.dispatchEvent(event);
    fixture.detectChanges();
    document.body.removeEventListener('click', underneath);

    expect(underneath).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBeTrue();
  });

  it('closes the dropdown when the trigger is hidden instead of destroyed', async () => {
    component.toggle();
    fixture.detectChanges();
    expect(panel()).not.toBeNull();

    // Guard against a vacuous pass: a visible trigger must survive the observer's
    // first (initial-state) delivery, otherwise the assertion below proves nothing.
    await waitForIntersectionObserver();
    expect(component.isOpen).withContext('visible trigger must stay open').toBeTrue();

    // Exactly what a wizard step switch does: the step wrapper is display:none'd, so the
    // multi-select is never destroyed and the body-portalled panel would otherwise stay
    // on screen with no visible trigger behind it.
    const wrapper = fixture.nativeElement.querySelector('.transformed-ancestor') as HTMLElement;
    wrapper.style.display = 'none';

    await waitForIntersectionObserver();
    fixture.detectChanges();

    expect(component.isOpen).withContext('hidden trigger must close its panel').toBeFalse();
    expect(panel()).toBeNull();
  });
});

/**
 * IntersectionObserver callbacks are delivered asynchronously, after layout. Two
 * animation frames plus a macrotask is comfortably past the first delivery.
 */
async function waitForIntersectionObserver(): Promise<void> {
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
}

/**
 * Coverage for the opt-in "collapse selected to a count summary" feature: once the
 * number of selected options passes a threshold, the trigger renders a single
 * summary (e.g. "18 selected") instead of every chip.
 */
@Component({
  standalone: true,
  imports: [MnMultiSelect],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: ` <mn-lib-multi-select [props]="props"></mn-lib-multi-select> `,
})
class CollapseHostComponent {
  /** Six selectable options so tests can cross the default threshold of 5. */
  props: MnMultiSelectProps = {
    id: 'collapse-ms',
    options: [
      { label: 'One', value: 1 },
      { label: 'Two', value: 2 },
      { label: 'Three', value: 3 },
      { label: 'Four', value: 4 },
      { label: 'Five', value: 5 },
      { label: 'Six', value: 6 },
    ],
  };
}

describe('MnMultiSelect (collapse to count summary)', () => {
  let fixture: ComponentFixture<CollapseHostComponent>;
  let host: CollapseHostComponent;
  let component: MnMultiSelect;

  /**
   * The chip/summary elements rendered directly in the trigger's selected-values row.
   * Selects only the row's direct `<span>` children so nested chip buttons (which also
   * carry `inline-flex`) are not double-counted.
   */
  function chips(): HTMLElement[] {
    return Array.from(
      fixture.nativeElement.querySelectorAll('#collapse-ms > div > span'),
    ) as HTMLElement[];
  }

  /** The visible text of the trigger's selected-values row. */
  function triggerText(): string {
    return (fixture.nativeElement.querySelector('#collapse-ms') as HTMLElement).textContent!.trim();
  }

  /** Rebuilds the fixture so per-test prop tweaks are picked up before first render. */
  function build(props: Partial<MnMultiSelectProps>): void {
    fixture = TestBed.createComponent(CollapseHostComponent);
    host = fixture.componentInstance;
    host.props = { ...host.props, ...props };
    fixture.detectChanges();
    component = fixture.debugElement.query(By.directive(MnMultiSelect)).componentInstance;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CollapseHostComponent],
      providers: [
        { provide: MnConfigService, useValue: configStub },
        { provide: MnLanguageService, useValue: languageStub },
      ],
    }).compileComponents();
  });

  it('renders individual chips (feature off) by default when no collapse props are set', () => {
    build({});
    component.writeValue([1, 2, 3, 4, 5, 6]);
    fixture.detectChanges();

    expect(component.collapseEnabled).toBeFalse();
    expect(component.isCollapsed).toBeFalse();
    expect(chips().length).toBe(6);
  });

  it('renders individual chips at the threshold (count not greater than threshold)', () => {
    build({ collapsePlaceholder: '{count} selected' });
    // Exactly 5 selected == default threshold; collapse only triggers when strictly greater.
    component.writeValue([1, 2, 3, 4, 5]);
    fixture.detectChanges();

    expect(component.isCollapsed).toBeFalse();
    expect(chips().length).toBe(5);
  });

  it('collapses to the summary with the custom placeholder above the threshold', () => {
    build({ collapsePlaceholder: '{count} selected' });
    component.writeValue([1, 2, 3, 4, 5, 6]);
    fixture.detectChanges();

    expect(component.isCollapsed).toBeTrue();
    expect(chips().length).toBe(1);
    expect(component.collapseSummaryText).toBe('6 selected');
    expect(triggerText()).toContain('6 selected');
  });

  it('substitutes every {count} token in the placeholder', () => {
    build({ collapsePlaceholder: '{count} of many ({count})' });
    component.writeValue([1, 2, 3, 4, 5, 6]);
    fixture.detectChanges();

    expect(component.collapseSummaryText).toBe('6 of many (6)');
  });

  it('falls back to "{count} selected" when collapse is enabled via threshold only', () => {
    build({ collapseThreshold: 2 });
    component.writeValue([1, 2, 3]);
    fixture.detectChanges();

    expect(component.collapseEnabled).toBeTrue();
    expect(component.isCollapsed).toBeTrue();
    expect(component.collapseSummaryText).toBe('3 selected');
  });

  it('honours an explicit collapseThreshold instead of the default', () => {
    build({ collapseThreshold: 3, collapsePlaceholder: '{count} chosen' });
    component.writeValue([1, 2, 3]);
    fixture.detectChanges();
    expect(component.isCollapsed).toBeFalse();

    component.writeValue([1, 2, 3, 4]);
    fixture.detectChanges();
    expect(component.isCollapsed).toBeTrue();
    expect(component.collapseSummaryText).toBe('4 chosen');
  });

  it('says everything is selected as soon as it is, whatever the threshold', () => {
    // The whole point of the prop: a short option list never reaches a threshold, so without
    // this a fully-selected three-option field could only ever render three chips to count.
    build({ allSelectedPlaceholder: 'All selected', collapseThreshold: 99 });
    component.writeValue([1, 2, 3, 4, 5, 6]);
    fixture.detectChanges();

    expect(component.allSelected).toBeTrue();
    expect(component.isCollapsed).toBeTrue();
    expect(component.collapseSummaryText).toBe('All selected');
    expect(triggerText()).toContain('All selected');
  });

  it('enables collapsing on its own, with no other collapse prop set', () => {
    build({ allSelectedPlaceholder: 'All selected' });

    expect(component.collapseEnabled).toBeTrue();
  });

  it('goes back to chips the moment one option is deselected', () => {
    build({ allSelectedPlaceholder: 'All selected' });
    component.writeValue([1, 2, 3, 4, 5, 6]);
    fixture.detectChanges();
    expect(component.isCollapsed).toBeTrue();

    component.writeValue([1, 2, 3, 4, 5]);
    fixture.detectChanges();

    // Five of six is under the default threshold, so the summary must not linger.
    expect(component.allSelected).toBeFalse();
    expect(component.isCollapsed).toBeFalse();
  });

  it('prefers the all-selected summary over the count one', () => {
    build({ allSelectedPlaceholder: 'All selected', collapsePlaceholder: '{count} selected' });
    component.writeValue([1, 2, 3, 4, 5, 6]);
    fixture.detectChanges();
    expect(component.collapseSummaryText).toBe('All selected');

    // ...and hands back to the count summary below the full set.
    component.writeValue([1, 2, 3, 4, 5, 6].slice(0, 6));
    component.writeValue([1, 2, 3, 4, 5]);
    fixture.detectChanges();
    expect(component.collapseSummaryText).toBe('5 selected');
  });

  it('substitutes {count} in the all-selected summary too', () => {
    build({ allSelectedPlaceholder: 'All {count} selected' });
    component.writeValue([1, 2, 3, 4, 5, 6]);
    fixture.detectChanges();

    expect(component.collapseSummaryText).toBe('All 6 selected');
  });

  it('never claims everything is selected when there is nothing to select', () => {
    // "All of them" is a claim about nothing on an empty select, and an empty selection of
    // zero options would otherwise satisfy a naive length comparison.
    build({ allSelectedPlaceholder: 'All selected', options: [] });
    component.writeValue([]);
    fixture.detectChanges();

    expect(component.allSelected).toBeFalse();
    expect(component.isCollapsed).toBeFalse();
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

    it('keeps the selection when the chip body is clicked', () => {
      build({});
      component.writeValue([1, 2]);
      fixture.detectChanges();

      // The label span, i.e. the bulk of the chip's surface.
      const label = chips()[0].querySelector('span') as HTMLElement;
      label.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      fixture.detectChanges();

      expect(component.selectedValues).toEqual([1, 2]);
    });

    it('lets a chip-body click through to the trigger so it toggles the panel', () => {
      build({ mobileSheet: false });
      component.writeValue([1, 2]);
      fixture.detectChanges();

      chips()[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
      fixture.detectChanges();

      expect(component.isOpen).toBeTrue();
      expect(component.selectedValues).toEqual([1, 2]);
      component.close();
      fixture.detectChanges();
    });

    it('removes the option from the × button, without toggling the panel', () => {
      build({ mobileSheet: false });
      component.writeValue([1, 2]);
      fixture.detectChanges();

      firstChipRemoveButton().dispatchEvent(new MouseEvent('click', { bubbles: true }));
      fixture.detectChanges();

      expect(component.selectedValues).toEqual([2]);
      // removeOption stops propagation, so the trigger's toggle never sees the click.
      expect(component.isOpen).toBeFalse();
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
  changeDetection: ChangeDetectionStrategy.Eager,
  template: ` <mn-lib-multi-select [props]="props"></mn-lib-multi-select> `,
})
class SheetHostComponent {
  /** Props for the multi-select under test; each spec overrides before first render. */
  props: MnMultiSelectProps = {
    id: 'sheet-ms',
    label: 'Members',
    options: [],
  };
}

describe('MnMultiSelect (mobile sheet and search threshold)', () => {
  let fixture: ComponentFixture<SheetHostComponent>;
  let component: MnMultiSelect;

  /** Builds `count` distinct options, enough to cross whichever threshold is under test. */
  function optionsOfLength(count: number): MnMultiSelectOption[] {
    return Array.from({ length: count }, (_, i) => ({ label: `Option ${i + 1}`, value: i + 1 }));
  }

  /**
   * Forces the breakpoint the component reads at init. Stubbing `matchMedia` (rather
   * than resizing) keeps the layout under test independent of the runner's window.
   */
  function stubViewport(narrow: boolean): void {
    spyOn(window, 'matchMedia').and.returnValue({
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

  /** Rebuilds the fixture so per-test prop tweaks are picked up before first render. */
  function build(props: Partial<MnMultiSelectProps>): void {
    fixture = TestBed.createComponent(SheetHostComponent);
    fixture.componentInstance.props = { ...fixture.componentInstance.props, ...props };
    fixture.detectChanges();
    component = fixture.debugElement.query(By.directive(MnMultiSelect)).componentInstance;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SheetHostComponent],
      providers: [
        { provide: MnConfigService, useValue: configStub },
        { provide: MnLanguageService, useValue: languageStub },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    // Defensive: strip any leaked overlay so tests stay isolated.
    panel()?.remove();
    backdrop()?.remove();
    sheetHost()?.remove();
  });

  describe('search threshold', () => {
    beforeEach(() => stubViewport(false));

    it('hides the search input just below the default threshold of 8', () => {
      build({ options: optionsOfLength(7) });
      component.toggle();
      fixture.detectChanges();

      expect(component.isSearchable).toBeFalse();
      expect(searchInput()).toBeNull();
    });

    it('auto-enables the search input at the default threshold of 8', () => {
      build({ options: optionsOfLength(8) });
      component.toggle();
      fixture.detectChanges();

      expect(component.isSearchable).toBeTrue();
      expect(searchInput()).not.toBeNull();
    });

    it('lets an explicit searchable:false suppress search on a long list', () => {
      build({ options: optionsOfLength(20), searchable: false });
      component.toggle();
      fixture.detectChanges();

      expect(component.isSearchable).toBeFalse();
      expect(searchInput()).toBeNull();
    });

    it('lets an explicit searchable:true force search on a short list', () => {
      build({ options: optionsOfLength(2), searchable: true });
      component.toggle();
      fixture.detectChanges();

      expect(component.isSearchable).toBeTrue();
      expect(searchInput()).not.toBeNull();
    });

    it('honours a custom searchThreshold instead of the default', () => {
      build({ options: optionsOfLength(3), searchThreshold: 3 });
      component.toggle();
      fixture.detectChanges();

      expect(component.isSearchable).toBeTrue();
      expect(searchInput()).not.toBeNull();
    });

    it('still filters the option list through the auto-enabled input', () => {
      build({ options: optionsOfLength(10) });
      component.toggle();
      component.onSearch('Option 1');
      fixture.detectChanges();

      // "Option 1" and "Option 10" — a substring match, so both survive.
      expect(component.filteredOptions.map((o) => o.label)).toEqual(['Option 1', 'Option 10']);
    });
  });

  describe('narrow viewport', () => {
    beforeEach(() => stubViewport(true));

    it('renders the panel as a sheet with a backdrop', () => {
      build({ options: optionsOfLength(10) });
      component.toggle();
      fixture.detectChanges();

      expect(component.isSheet).toBeTrue();
      expect(sheet()).not.toBeNull();
      expect(backdrop()).not.toBeNull();
    });

    it('portals the sheet host to document.body so its fixed chrome anchors to the viewport', () => {
      build({ options: optionsOfLength(10) });
      component.toggle();
      fixture.detectChanges();

      // The whole mn-bottom-sheet host (backdrop + container) is relocated as one unit.
      expect(sheetHost()!.parentElement).toBe(document.body);
      expect(sheetHost()!.contains(backdrop())).toBeTrue();
      expect(sheetHost()!.contains(panel())).toBeTrue();
    });

    it('drops the trigger-relative inline position that only the anchored panel needs', () => {
      build({ options: optionsOfLength(10) });
      component.toggle();
      fixture.detectChanges();

      const el = panel()!;
      expect(el.style.top).toBe('');
      expect(el.style.left).toBe('');
      expect(el.style.width).toBe('');
    });

    it('stays open on scroll and resize, which the soft keyboard triggers', () => {
      build({ options: optionsOfLength(10) });
      component.toggle();
      fixture.detectChanges();

      // Focusing the search field fires `resize` on Android; closing there would
      // dismiss the sheet the instant the user tries to search.
      component.onWindowScrollOrResize();
      fixture.detectChanges();

      expect(component.isOpen).toBeTrue();
      expect(panel()).not.toBeNull();
    });

    it('closes on an outside click and tears down both overlays', () => {
      build({ options: optionsOfLength(10) });
      component.toggle();
      fixture.detectChanges();

      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      fixture.detectChanges();

      expect(component.isOpen).toBeFalse();
      expect(panel()).toBeNull();
      expect(backdrop()).toBeNull();
    });

    it('removes both overlays when destroyed while open', () => {
      build({ options: optionsOfLength(10) });
      component.toggle();
      fixture.detectChanges();

      fixture.destroy();

      expect(panel()).toBeNull();
      expect(backdrop()).toBeNull();
    });

    it('locks body scroll while open and restores the previous value on close', () => {
      document.body.style.overflow = 'auto';
      build({ options: optionsOfLength(10) });

      component.toggle();
      fixture.detectChanges();
      expect(document.body.style.overflow).toBe('hidden');

      component.close();
      fixture.detectChanges();
      expect(document.body.style.overflow).toBe('auto');

      document.body.style.overflow = '';
    });

    it('captures a min-height floor once the sheet has opened', async () => {
      build({ options: optionsOfLength(10) });
      component.toggle();
      fixture.detectChanges();

      // The floor is measured on the next frame, so it is still null synchronously.
      expect(component.sheetFloorPx).toBeNull();

      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      fixture.detectChanges();

      expect(component.sheetFloorPx).not.toBeNull();
      expect(component.sheetFloorPx!).toBeGreaterThanOrEqual(0);
    });

    it('clears the floor when the sheet closes so the next open re-measures', async () => {
      build({ options: optionsOfLength(10) });
      component.toggle();
      fixture.detectChanges();
      await new Promise<void>((r) => requestAnimationFrame(() => r()));

      component.close();
      fixture.detectChanges();

      expect(component.sheetFloorPx).toBeNull();
    });

    it('keeps the anchored panel when mobileSheet is disabled', () => {
      build({ options: optionsOfLength(10), mobileSheet: false });
      component.toggle();
      fixture.detectChanges();

      expect(component.isSheet).toBeFalse();
      expect(backdrop()).toBeNull();
      // Anchored on whichever side of the trigger has room; exactly one of top/bottom is a pixel value.
      expect(
        /px$/.test(anchoredPanel()!.style.top) !== /px$/.test(anchoredPanel()!.style.bottom),
      ).toBeTrue();
    });
  });

  describe('wide viewport', () => {
    beforeEach(() => stubViewport(false));

    it('keeps the trigger-anchored panel and renders no backdrop', () => {
      build({ options: optionsOfLength(10) });
      component.toggle();
      fixture.detectChanges();

      expect(component.isSheet).toBeFalse();
      expect(sheet()).toBeNull();
      expect(backdrop()).toBeNull();
      // Anchored on whichever side of the trigger has room; exactly one of top/bottom is a pixel value.
      expect(
        /px$/.test(anchoredPanel()!.style.top) !== /px$/.test(anchoredPanel()!.style.bottom),
      ).toBeTrue();
    });

    it('leaves body scroll untouched', () => {
      build({ options: optionsOfLength(10) });
      component.toggle();
      fixture.detectChanges();

      expect(document.body.style.overflow).toBe('');
    });

    it('never captures a sheet floor for the anchored panel', async () => {
      build({ options: optionsOfLength(10) });
      component.toggle();
      fixture.detectChanges();
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      fixture.detectChanges();

      expect(component.sheetFloorPx).toBeNull();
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
 * before falling back to English, or an app can only translate them by repeating the
 * same literal at every instance — which is how they stayed English here.
 */
describe('MnMultiSelect (own labels)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let component: MnMultiSelect;

  /** Translations the language stub reports as defined for this spec. */
  let bundle: Record<string, string>;

  /** Config the config stub resolves for the multi-select in this spec. */
  let config: Record<string, string>;

  /** Builds the component with the current `bundle`/`config`, opened and rendered. */
  async function build(props?: Partial<MnMultiSelectProps>): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: MnConfigService, useValue: { resolve: () => config as never } },
        {
          provide: MnLanguageService,
          useValue: {
            locale$: new Subject<string>().asObservable(),
            translate: (key: string) => bundle[key] ?? key,
            t: (key: string) => bundle[key] ?? key,
            translateIfPresent: (key: string) => bundle[key],
          } as Partial<MnLanguageService>,
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    if (props) {
      fixture.componentInstance.props = { ...fixture.componentInstance.props, ...props };
    }
    fixture.detectChanges();
    component = fixture.debugElement.query(By.directive(MnMultiSelect)).componentInstance;
  }

  beforeEach(() => {
    TestBed.resetTestingModule();
    bundle = {};
    config = {};
  });

  afterEach(() => {
    document.getElementById('test-ms-listbox')?.remove();
    document.getElementById('test-ms-shield')?.remove();
  });

  it('falls back to English when nothing is configured and no key is defined', async () => {
    await build();

    expect(component.searchPlaceholderLabel).toBe('Search...');
    expect(component.placeholderLabel).toBe('Select...');
    expect(component.noOptionsLabel).toBe('No options found');
  });

  it('uses the conventional keys once the app defines them', async () => {
    bundle = {
      'mnMultiSelect.search': 'Zoeken...',
      'mnMultiSelect.placeholder': 'Selecteer...',
      'mnMultiSelect.noOptions': 'Geen opties gevonden',
    };
    await build();

    expect(component.searchPlaceholderLabel).toBe('Zoeken...');
    expect(component.placeholderLabel).toBe('Selecteer...');
    expect(component.noOptionsLabel).toBe('Geen opties gevonden');
  });

  it('prefers resolved config over the conventional key', async () => {
    bundle = { 'mnMultiSelect.search': 'from key' };
    config = { searchPlaceholder: 'from config' };
    await build();

    expect(component.searchPlaceholderLabel).toBe('from config');
  });

  it('prefers an explicit prop over both config and the key', async () => {
    bundle = { 'mnMultiSelect.search': 'from key' };
    config = { searchPlaceholder: 'from config' };
    await build({ searchPlaceholder: 'from props' });

    expect(component.searchPlaceholderLabel).toBe('from props');
  });

  it('puts the resolved search placeholder on the rendered input', async () => {
    bundle = { 'mnMultiSelect.search': 'Zoeken...' };
    await build();
    component.toggle();
    fixture.detectChanges();

    const input = document.getElementById('test-ms-search') as HTMLInputElement | null;
    expect(input).withContext('search input should render when searchable').not.toBeNull();
    expect(input!.getAttribute('placeholder')).toBe('Zoeken...');
    expect(input!.getAttribute('aria-label')).toBe('Zoeken...');
  });

  it('resolves the collapsed summary through the key, keeping the count token', async () => {
    bundle = { 'mnMultiSelect.selectedCount': '{count} geselecteerd' };
    await build({ collapseThreshold: 1 });
    component.toggleOption({ label: 'Alpha', value: 'a' } as MnMultiSelectOption);
    component.toggleOption({ label: 'Beta', value: 'b' } as MnMultiSelectOption);

    expect(component.collapseSummaryText).toBe('2 geselecteerd');
  });
});

/**
 * Keyboard use of the multi-select, the WAI-ARIA combobox pattern: options are not Tab stops, the
 * arrow keys move `aria-activedescendant`, and Enter or Space toggles without closing the list.
 * Reuses the portal suite's host, which is pinned to the anchored layout.
 */
describe('MnMultiSelect (keyboard)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let component: MnMultiSelect;

  /** The combobox trigger. */
  function trigger(): HTMLElement {
    return fixture.nativeElement.querySelector('[role="combobox"]');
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
  function press(target: HTMLElement, key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: MnConfigService, useValue: configStub },
        { provide: MnLanguageService, useValue: languageStub },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    component = fixture.debugElement.query(By.directive(MnMultiSelect)).componentInstance;
  });

  afterEach(() => {
    document.getElementById('test-ms-listbox')?.remove();
    document.getElementById('test-ms-shield')?.remove();
  });

  it('opens on ArrowDown with the first option active and no option in the Tab order', () => {
    const event = press(trigger(), 'ArrowDown');

    expect(event.defaultPrevented).toBeTrue();
    expect(component.isOpen).toBeTrue();
    expect(trigger().getAttribute('aria-activedescendant')).toBe('test-ms-option-0');
    expect(options().every((option) => option.getAttribute('tabindex') === null)).toBeTrue();
  });

  it('toggles the active option with Enter and Space and stays open', () => {
    press(trigger(), 'ArrowDown');
    press(trigger(), 'ArrowDown');

    const enter = press(trigger(), 'Enter');
    expect(enter.defaultPrevented).toBeTrue();
    expect(component.selectedValues).toEqual(['b']);
    expect(component.isOpen).toBeTrue();

    press(trigger(), 'ArrowDown');
    press(trigger(), ' ');
    expect(component.selectedValues).toEqual(['b', 'c']);

    press(trigger(), ' ');
    expect(component.selectedValues).withContext('Space again removes it').toEqual(['b']);
  });

  it('skips options blocked by maxSelections', () => {
    fixture.componentInstance.props = { ...fixture.componentInstance.props, maxSelections: 1 };
    fixture.detectChanges();

    press(trigger(), 'ArrowDown');
    press(trigger(), 'Enter');
    expect(component.selectedValues).toEqual(['a']);

    press(trigger(), 'ArrowDown');
    expect(component.activeIndex).withContext('Beta and Gamma are blocked at the maximum').toBe(0);
  });

  it('closes on Escape and ignores keys pressed on a chip remove button', () => {
    press(trigger(), 'ArrowDown');
    press(trigger(), 'Enter');
    press(trigger(), 'Escape');
    expect(component.isOpen).toBeFalse();

    const remove = trigger().querySelector('button') as HTMLElement;
    const event = press(remove, 'ArrowDown');
    expect(event.defaultPrevented).toBeFalse();
    expect(component.isOpen).toBeFalse();
  });
});

/**
 * The chip ✕ is named for a screen reader. It went through no translation at all, so a Dutch
 * page read "Remove Bardienst"; it now resolves mnMultiSelect.removeOption like every other label.
 */
describe('MnMultiSelect remove label', () => {
  let component: MnMultiSelect;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: MnConfigService, useValue: configStub },
        { provide: MnLanguageService, useValue: languageStub },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    component = fixture.debugElement.query(By.directive(MnMultiSelect)).componentInstance;
  });

  it('falls back to English when the app defines no key', () => {
    expect(component.removeOptionLabel({ label: 'Alpha', value: 'a' })).toBe('Remove Alpha');
  });

  it('uses the translated template with the option filled in', () => {
    spyOn(languageStub as MnLanguageService, 'translateIfPresent').and.callFake((key: string) =>
      key === 'mnMultiSelect.removeOption' ? '{label} verwijderen' : undefined,
    );
    expect(component.removeOptionLabel({ label: 'Alpha', value: 'a' })).toBe('Alpha verwijderen');
  });
});

/** The event types of the open-only dismissal listeners. */
const DISMISS_TYPES = ['click', 'keydown', 'scroll', 'resize'];

/** One dismissal-type `addEventListener`/`removeEventListener` call on `document` or `window`. */
type GlobalListenerCall = { target: 'document' | 'window'; type: string; listener: unknown };

/**
 * Records every dismissal-type listener added to or removed from `document` and `window` from now
 * on, still installing and removing them for real.
 * @returns The calls seen so far, live.
 */
function trackGlobalListeners(): { added: GlobalListenerCall[]; removed: GlobalListenerCall[] } {
  const added: GlobalListenerCall[] = [];
  const removed: GlobalListenerCall[] = [];
  const targets: ['document' | 'window', EventTarget][] = [
    ['document', document],
    ['window', window],
  ];
  for (const [name, target] of targets) {
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    spyOn(target, 'addEventListener').and.callFake(
      (type: string, listener: EventListenerOrEventListenerObject | null, options?: unknown) => {
        if (DISMISS_TYPES.includes(type)) added.push({ target: name, type, listener });
        add(type, listener, options as AddEventListenerOptions);
      },
    );
    spyOn(target, 'removeEventListener').and.callFake(
      (type: string, listener: EventListenerOrEventListenerObject | null, options?: unknown) => {
        if (DISMISS_TYPES.includes(type)) removed.push({ target: name, type, listener });
        remove(type, listener, options as EventListenerOptions);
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
function allRemoved(calls: { added: GlobalListenerCall[]; removed: GlobalListenerCall[] }): boolean {
  return calls.added.every((a) =>
    calls.removed.some((r) => r.target === a.target && r.type === a.type && r.listener === a.listener),
  );
}

/**
 * The document click, Escape and window scroll/resize listeners exist only while the panel is
 * open. As host listeners they lived for the component's whole life, and in a zoneless app every
 * one of those events then marked the view and ticked the app, open or not.
 */
describe('MnMultiSelect (open-only global listeners)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let component: MnMultiSelect;
  let calls: { added: GlobalListenerCall[]; removed: GlobalListenerCall[] };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: MnConfigService, useValue: configStub },
        { provide: MnLanguageService, useValue: languageStub },
      ],
    }).compileComponents();

    // Installed before the component exists, so a listener added at creation would show.
    calls = trackGlobalListeners();
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    component = fixture.debugElement.query(By.directive(MnMultiSelect)).componentInstance;
  });

  afterEach(() => {
    document.getElementById('test-ms-listbox')?.remove();
    document.getElementById('test-ms-shield')?.remove();
  });

  it('adds no document or window listener while closed', () => {
    const onClick = spyOn(component, 'onDocumentClick').and.callThrough();
    const onEscape = spyOn(component, 'onEscape').and.callThrough();

    document.body.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.dispatchEvent(new Event('scroll'));

    expect(calls.added).toEqual([]);
    expect(onClick).not.toHaveBeenCalled();
    expect(onEscape).not.toHaveBeenCalled();
  });

  it('listens while open and closes on an outside click', () => {
    component.toggle();
    fixture.detectChanges();

    const installed = calls.added.map((c) => `${c.target}:${c.type}`);
    expect(installed).toContain('document:click');
    expect(installed).toContain('document:keydown');
    expect(installed).toContain('window:scroll');
    expect(installed).toContain('window:resize');

    document.body.click();
    fixture.detectChanges();

    expect(component.isOpen).toBeFalse();
  });

  it('closes on Escape while open', () => {
    component.toggle();
    fixture.detectChanges();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(component.isOpen).toBeFalse();
  });

  it('removes every listener on close', () => {
    component.toggle();
    fixture.detectChanges();
    component.close();

    expect(calls.added.length).toBeGreaterThan(0);
    expect(allRemoved(calls)).toBeTrue();

    const onClick = spyOn(component, 'onDocumentClick');
    document.body.click();
    expect(onClick).not.toHaveBeenCalled();
  });

  it('removes every listener when destroyed while open', () => {
    component.toggle();
    fixture.detectChanges();

    fixture.destroy();

    expect(allRemoved(calls)).toBeTrue();
  });
});

describe('MnMultiSelect (memoised selection and errors)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let component: MnMultiSelect;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: MnConfigService, useValue: configStub },
        { provide: MnLanguageService, useValue: languageStub },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    component = fixture.debugElement.query(By.directive(MnMultiSelect)).componentInstance;
  });

  it('hands back the same selectedOptions array until the selection changes', () => {
    component.writeValue(['c', 'a']);
    const first = component.selectedOptions;

    expect(component.selectedOptions).toBe(first);
    // Option order, not selection order.
    expect(first.map((o) => o.value)).toEqual(['a', 'c']);
    expect(component.isSelected({ label: 'Alpha', value: 'a' })).toBeTrue();
    expect(component.isSelected({ label: 'Beta', value: 'b' })).toBeFalse();

    component.toggleOption({ label: 'Beta', value: 'b' });

    expect(component.selectedOptions).not.toBe(first);
    expect(component.selectedOptions.map((o) => o.value)).toEqual(['a', 'b', 'c']);
  });

  it('sees an array the form changed in place and wrote back', () => {
    const value = ['a'];
    component.writeValue(value);
    expect(component.selectedOptions.length).toBe(1);

    value.push('b');
    component.writeValue(value);

    expect(component.selectedOptions.map((o) => o.value)).toEqual(['a', 'b']);
  });

  it('recomputes when the options change', () => {
    component.writeValue(['d']);
    expect(component.selectedOptions).toEqual([]);

    fixture.componentInstance.props = {
      ...fixture.componentInstance.props,
      options: [...fixture.componentInstance.props.options, { label: 'Delta', value: 'd' }],
    };
    fixture.detectChanges();

    expect(component.selectedOptions.map((o) => o.value)).toEqual(['d']);
  });

  it('hands back the same errorMessages array while nothing changed', () => {
    // No control here, so the messages are the empty list; it must still be one stable array.
    expect(component.errorMessages).toBe(component.errorMessages);
  });
});
