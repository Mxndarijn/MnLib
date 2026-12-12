import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';

import { MnDropdown, MnDropdownProps } from 'mn-angular-lib';
import { MnConfigService } from 'mn-angular-lib/core';
import { MnLanguageService } from 'mn-angular-lib/core';

/** Minimal config stub — the component only calls `resolve()`, which returns an empty config here. */
const configStub: Partial<MnConfigService> = {
  resolve: () => ({}) as never,
};

/** Language stub: never-emitting locale stream and identity translation. `translateIfPresent`
 *  returns undefined so `label`/`ariaLabel` fallbacks are exercised unless a test opts into keys. */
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
 */
async function configure(
  host: unknown,
  language: Partial<MnLanguageService> = languageStub,
): Promise<void> {
  await TestBed.configureTestingModule({
    imports: [host as never],
    providers: [
      { provide: MnConfigService, useValue: configStub },
      { provide: MnLanguageService, useValue: language },
    ],
  }).compileComponents();
}

/** Host that places the dropdown inside a `transform`ed ancestor — the containing-block bug trigger. */
@Component({
  standalone: true,
  imports: [MnDropdown],
  template: `
    <div class="transformed-ancestor" style="transform: translateY(20px); position: relative;">
      <mn-lib-dropdown [datasource]="props()"></mn-lib-dropdown>
    </div>
  `,
})
class HostComponent {
  /** Runs when Edit is chosen. */
  readonly edit = vi.fn().mockName('edit');
  /** Runs when Delete is chosen. */
  readonly remove = vi.fn().mockName('remove');
  /** Runs when the disabled action is (wrongly) chosen. */
  readonly disabledRun = vi.fn().mockName('disabled');
  /** The dropdown's datasource. */
  readonly props = signal<MnDropdownProps>({
    id: 'test-dd',
    mobileSheet: false,
    actions: [
      { label: 'Edit', run: this.edit },
      { label: 'Delete', danger: true, run: this.remove },
      { label: 'Disabled', disabled: true, run: this.disabledRun },
    ],
  });
}

/** Stubs `matchMedia` so the layout under test is independent of the runner's window width. */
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

/**
 * The trigger button of the first dropdown in a fixture.
 * @param fixture - The rendered host.
 */
function triggerOf(fixture: ComponentFixture<unknown>): HTMLButtonElement {
  return fixture.nativeElement.querySelector('button[aria-haspopup]');
}

/**
 * Whether the menu is open, as its trigger announces it.
 * @param fixture - The rendered host.
 */
function isOpen(fixture: ComponentFixture<unknown>): boolean {
  return triggerOf(fixture).getAttribute('aria-expanded') === 'true';
}

/**
 * Opens the menu with a click on its trigger, as a user does, and waits for the render and the
 * focus hand-off.
 * @param fixture - The rendered host.
 */
async function clickOpen(fixture: ComponentFixture<unknown>): Promise<void> {
  triggerOf(fixture).click();
  await fixture.whenStable();
}

/**
 * Types into a dropdown's search box.
 * @param fixture - The rendered host.
 * @param id - The dropdown's id.
 * @param text - The query.
 */
async function typeSearch(
  fixture: ComponentFixture<unknown>,
  id: string,
  text: string,
): Promise<void> {
  const input = document.getElementById(`${id}-search`) as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new Event('input'));
  await fixture.whenStable();
}

/**
 * The menu items of a dropdown, wherever its menu was portalled.
 * @param id - The dropdown's id.
 */
function menuItems(id: string): HTMLButtonElement[] {
  return Array.from(document.querySelectorAll(`#${id}-menu [role="menuitem"]`));
}

/** Waits one rendering frame. */
function frame(): Promise<void> {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Scrolls the trigger into view and lets the scroll event pass, so an open menu's
 * trigger-visibility watcher never sees an off-screen trigger mid-test (see the select's
 * keyboard spec, where that raced on a slow CI run).
 * @param fixture - The rendered host.
 */
async function bringTriggerIntoView(fixture: ComponentFixture<unknown>): Promise<void> {
  triggerOf(fixture).scrollIntoView({ block: 'center' });
  await frame();
  await frame();
}

describe('MnDropdown (anchored popover)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  function menu(): HTMLElement | null {
    return document.getElementById('test-dd-menu');
  }

  function items(): HTMLButtonElement[] {
    return menuItems('test-dd');
  }

  function separators(): HTMLElement[] {
    return Array.from(menu()?.querySelectorAll('hr[role="separator"]') ?? []) as HTMLElement[];
  }

  /** Opens the menu with a click on the trigger. */
  const open = (): Promise<void> => clickOpen(fixture);

  /**
   * Replaces the datasource's actions.
   * @param props - Datasource fields merged over the current ones.
   */
  async function setProps(props: Partial<MnDropdownProps>): Promise<void> {
    host.props.set({ ...host.props(), ...props });
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await configure(HostComponent);
    stubViewport(false);
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await fixture.whenStable();
    await bringTriggerIntoView(fixture);
  });

  afterEach(() => {
    menu()?.remove();
  });

  it('renders no menu while closed', () => {
    expect(menu()).toBeNull();
    expect(isOpen(fixture)).toBe(false);
  });

  it('portals the popover to document.body (not the transformed ancestor) when opened', async () => {
    await open();

    const el = menu();
    expect(el, 'menu should render when open').not.toBeNull();
    expect(el!.parentElement).toBe(document.body);
    expect(el!.closest('.transformed-ancestor')).toBeNull();
    expect(triggerOf(fixture).getAttribute('aria-controls')).toBe('test-dd-menu');
  });

  it('positions the popover from the trigger rect via a fixed layout', async () => {
    await open();

    const el = menu()!;
    expect(el.classList.contains('fixed')).toBe(true);
    // Anchored on whichever side of the trigger has room: `top` below it, `bottom` above it.
    // The test viewport is short, so either can win; exactly one of them is a pixel value.
    const anchoredBelow = /px$/.test(el.style.top);
    const anchoredAbove = /px$/.test(el.style.bottom);
    expect(anchoredBelow !== anchoredAbove).toBe(true);
    expect(el.style.left).toMatch(/px$/);
  });

  it('renders one menuitem per action', async () => {
    await open();
    expect(items().length).toBe(3);
    expect(items()[0].textContent).toContain('Edit');
  });

  it('renders a separator entry as an <hr>, not a menuitem', async () => {
    await setProps({
      actions: [
        { label: 'Profile', run: () => undefined },
        { separator: true },
        { label: 'Logout', danger: true, run: () => undefined },
      ],
    });
    await open();

    expect(items().length, 'separators are not menuitems').toBe(2);
    expect(separators().length).toBe(1);
    // The divider sits between the two commands, in declared order.
    const rendered = Array.from(
      menu()!.querySelectorAll('[role="menuitem"], hr[role="separator"]'),
    );
    expect(rendered.map((el) => el.tagName.toLowerCase())).toEqual(['button', 'hr', 'button']);
  });

  it('skips a leading separator when Enter in the search box runs the first visible action', async () => {
    const first = vi.fn().mockName('first');
    await setProps({
      searchable: true,
      actions: [{ separator: true }, { label: 'First', run: first }],
    });
    await open();

    document
      .getElementById('test-dd-search')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(first).toHaveBeenCalledTimes(1);
  });

  it('drops separators from the filtered results while searching', async () => {
    await setProps({
      searchable: true,
      actions: [
        { label: 'Edit', run: () => undefined },
        { separator: true },
        { label: 'Delete', run: () => undefined },
      ],
    });
    await open();

    await typeSearch(fixture, 'test-dd', 'e');

    // Both commands match 'e'; the separator between them must not survive the filter.
    expect(items().length).toBe(2);
    expect(separators().length).toBe(0);
  });

  it('fires the chosen action and closes', async () => {
    await open();

    items()[0].click();
    await fixture.whenStable();

    expect(host.edit).toHaveBeenCalledTimes(1);
    expect(isOpen(fixture)).toBe(false);
    expect(menu()).toBeNull();
  });

  it('does not fire a disabled action', async () => {
    await open();

    const disabled = items()[2];
    expect(disabled.disabled).toBe(true);
    disabled.click();
    await fixture.whenStable();

    expect(host.disabledRun).not.toHaveBeenCalled();
    expect(isOpen(fixture)).toBe(true);
  });

  it('marks the danger action with the error colour class', async () => {
    await open();
    expect(items()[1].classList.contains('text-error')).toBe(true);
  });

  it('closes on an outside document click', async () => {
    await open();
    expect(isOpen(fixture)).toBe(true);

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await fixture.whenStable();

    expect(isOpen(fixture)).toBe(false);
    expect(menu()).toBeNull();
  });

  it('closes on Escape', async () => {
    await open();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();

    expect(isOpen(fixture)).toBe(false);
    expect(menu()).toBeNull();
  });

  it('closes on window scroll', async () => {
    await open();

    window.dispatchEvent(new Event('scroll'));
    await fixture.whenStable();

    expect(isOpen(fixture)).toBe(false);
    expect(menu()).toBeNull();
  });

  it('removes the portalled menu when destroyed while open', async () => {
    await open();
    expect(menu()).not.toBeNull();

    fixture.destroy();
    expect(menu()).toBeNull();
  });

  it('does not lock the panel height when not searchable', async () => {
    await open();
    await frame();
    await fixture.whenStable();

    expect(menu()!.style.height).toBe('');
  });

  it('does not open when there are no actions', async () => {
    await setProps({ actions: [] });
    await open();

    expect(isOpen(fixture)).toBe(false);
    expect(menu()).toBeNull();
  });

  describe('keyboard', () => {
    /** The ⋯ trigger button. */
    function trigger(): HTMLButtonElement {
      return triggerOf(fixture);
    }

    /** Sends a keydown to an element and waits for the render and the deferred focus move. */
    async function press(target: Element, key: string): Promise<KeyboardEvent> {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      await fixture.whenStable();
      return event;
    }

    it('takes the items out of the Tab order', async () => {
      await open();
      expect(items().every((item) => item.getAttribute('tabindex') === '-1')).toBe(true);
    });

    it('focuses the first command when the menu opens', async () => {
      await open();
      expect(document.activeElement).toBe(items()[0]);
    });

    it('opens on the first command with ArrowDown on the trigger', async () => {
      const event = await press(trigger(), 'ArrowDown');
      expect(event.defaultPrevented).toBe(true);
      expect(isOpen(fixture)).toBe(true);
      expect(document.activeElement).toBe(items()[0]);
    });

    it('opens on the last enabled command with ArrowUp on the trigger', async () => {
      await press(trigger(), 'ArrowUp');
      // The last item is disabled, so the last command that can take focus is Delete.
      expect(document.activeElement).toBe(items()[1]);
    });

    it('moves into an already open menu with the arrows on the trigger', async () => {
      await open();
      trigger().focus();

      await press(trigger(), 'ArrowUp');

      expect(document.activeElement).toBe(items()[1]);
    });

    it('steps with the arrows, wrapping and skipping disabled commands', async () => {
      await open();
      await press(items()[0], 'ArrowDown');
      expect(document.activeElement).toBe(items()[1]);
      await press(items()[1], 'ArrowDown');
      expect(document.activeElement, 'wraps past the disabled item').toBe(items()[0]);
      await press(items()[0], 'ArrowUp');
      expect(document.activeElement).toBe(items()[1]);
    });

    it('jumps to the ends with Home and End', async () => {
      await open();
      await press(items()[0], 'End');
      expect(document.activeElement).toBe(items()[1]);
      await press(items()[1], 'Home');
      expect(document.activeElement).toBe(items()[0]);
    });

    it('closes on Tab with focus on the trigger, leaving the Tab itself to the browser', async () => {
      await open();
      const event = await press(items()[0], 'Tab');
      expect(event.defaultPrevented, 'the browser moves on from the trigger').toBe(false);
      expect(isOpen(fixture)).toBe(false);
      expect(document.activeElement).toBe(trigger());
    });

    /**
     * Escape then a reopen faster than a frame: the close never renders, so the panel stays
     * mounted and no new one appears to take the focus hand-off. The reopen still has to land on
     * a command.
     */
    it('focuses the first command when reopened before the close has rendered', async () => {
      await open();
      items()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(document.activeElement).toBe(trigger());

      trigger().click();
      await fixture.whenStable();

      expect(isOpen(fixture)).toBe(true);
      expect(document.activeElement).toBe(items()[0]);
    });

    it('honours ArrowUp on a reopen before the close has rendered', async () => {
      await open();
      items()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      await press(trigger(), 'ArrowUp');

      expect(document.activeElement).toBe(items()[1]);
    });

    it('returns focus to the trigger after running a command', async () => {
      await open();
      items()[0].click();
      await fixture.whenStable();

      expect(host.edit).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(trigger());
    });
  });
});

describe('MnDropdown (mobile sheet)', () => {
  let fixture: ComponentFixture<HostComponent>;

  function menu(): HTMLElement | null {
    return document.getElementById('test-dd-menu');
  }

  function sheetHost(): HTMLElement | null {
    return document.querySelector('mn-bottom-sheet');
  }

  function backdrop(): HTMLElement | null {
    return document.querySelector('.mn-sheet-backdrop');
  }

  beforeEach(async () => {
    await configure(HostComponent);
    stubViewport(true);
    fixture = TestBed.createComponent(HostComponent);
    // The default host pins mobileSheet:false; opt back into the sheet for this suite.
    fixture.componentInstance.props.set({
      ...fixture.componentInstance.props(),
      mobileSheet: true,
    });
    await fixture.whenStable();
    await clickOpen(fixture);
  });

  afterEach(() => {
    menu()?.remove();
    sheetHost()?.remove();
  });

  it('renders the menu as a bottom sheet with a backdrop', () => {
    expect(sheetHost()).not.toBeNull();
    expect(backdrop()).not.toBeNull();
  });

  it('portals the sheet host to document.body so its fixed chrome anchors to the viewport', () => {
    expect(sheetHost()!.parentElement).toBe(document.body);
    expect(sheetHost()!.contains(menu())).toBe(true);
  });

  it('stays open on scroll/resize, which the soft keyboard triggers', async () => {
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('scroll'));
    await fixture.whenStable();

    expect(isOpen(fixture)).toBe(true);
    expect(menu()).not.toBeNull();
  });

  it('locks body scroll while open and restores it on close', async () => {
    // The lock captured the value the body had when the sheet opened, so close and reopen over
    // a known value.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    document.body.style.overflow = 'auto';

    await clickOpen(fixture);
    expect(document.body.style.overflow).toBe('hidden');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(document.body.style.overflow).toBe('auto');

    document.body.style.overflow = '';
  });
});

describe('MnDropdown (trigger presentation)', () => {
  @Component({
    standalone: true,
    imports: [MnDropdown],
    template: `<mn-lib-dropdown [datasource]="props()"></mn-lib-dropdown>`,
  })
  class TriggerHostComponent {
    /** The dropdown's datasource. */
    readonly props = signal<MnDropdownProps>({
      id: 'trig-dd',
      mobileSheet: false,
      actions: [{ label: 'Edit', run: () => undefined }],
    });
  }

  let fixture: ComponentFixture<TriggerHostComponent>;

  function trigger(): HTMLButtonElement {
    return triggerOf(fixture);
  }

  async function build(props: Partial<MnDropdownProps>): Promise<void> {
    fixture = TestBed.createComponent(TriggerHostComponent);
    fixture.componentInstance.props.set({ ...fixture.componentInstance.props(), ...props });
    await fixture.whenStable();
  }

  beforeEach(() => {
    stubViewport(false);
  });

  it('generates a stable id for the a11y wiring when none is provided', async () => {
    await configure(TriggerHostComponent);
    await build({ id: undefined });

    // The trigger button carries the generated id, so aria-controls/menu id stay valid.
    expect(trigger().id).toMatch(/^mn-dropdown-\d+$/);
    await clickOpen(fixture);
    expect(document.getElementById(`${trigger().id}-menu`)).not.toBeNull();
    document.getElementById(`${trigger().id}-menu`)?.remove();
  });

  it('defaults to an icon-only trigger with an aria-label', async () => {
    await configure(TriggerHostComponent);
    await build({});

    // No visible label (the label span carries `truncate`); the vertical-dots glyph is expected.
    expect(trigger().querySelector('span.truncate')).toBeNull();
    expect(trigger().querySelector('svg')?.classList).toContain('lucide-ellipsis-vertical');
    expect(trigger().getAttribute('aria-label')).toBe('Actions');
  });

  it('renders visible text and a trailing chevron when triggerLabel is set', async () => {
    await configure(TriggerHostComponent);
    await build({ triggerLabel: 'Actions' });

    expect(trigger().querySelector('span.truncate')?.textContent).toContain('Actions');
    expect(trigger().querySelector('svg')?.classList).toContain('lucide-chevron-down');
    // With visible text the accessible name comes from the content, so no aria-label.
    expect(trigger().getAttribute('aria-label')).toBeNull();
  });

  it('honours triggerIcon:none for a text-only trigger', async () => {
    await configure(TriggerHostComponent);
    await build({ triggerLabel: 'More', triggerIcon: 'none' });

    expect(trigger().querySelector('svg')).toBeNull();
    expect(trigger().querySelector('span')?.textContent).toContain('More');
  });

  it('resolves triggerLabelKey via the language service', async () => {
    await configure(TriggerHostComponent, {
      ...languageStub,
      translateIfPresent: (k: string) => (k === 'menu.more' ? 'Meer' : undefined),
    });
    await build({ triggerLabelKey: 'menu.more', triggerLabel: 'More' });

    expect(trigger().querySelector('span.truncate')?.textContent?.trim()).toBe('Meer');
  });
});

describe('MnDropdown (action colour)', () => {
  @Component({
    standalone: true,
    imports: [MnDropdown],
    template: `<mn-lib-dropdown [datasource]="props"></mn-lib-dropdown>`,
  })
  class ColourHostComponent {
    /** One action per colour rule. */
    readonly props: MnDropdownProps = {
      id: 'col-dd',
      mobileSheet: false,
      actions: [
        { label: 'plain', run: () => undefined },
        { label: 'danger', danger: true, run: () => undefined },
        { label: 'success', color: 'success', run: () => undefined },
        // An explicit colour wins over the danger shorthand.
        { label: 'both', color: 'primary', danger: true, run: () => undefined },
      ],
    };
  }

  it('resolves the foreground class from color, danger, then the default', async () => {
    await configure(ColourHostComponent);
    stubViewport(false);
    const fixture = TestBed.createComponent(ColourHostComponent);
    await fixture.whenStable();
    await clickOpen(fixture);

    const [plain, danger, success, both] = menuItems('col-dd');
    expect(plain.classList).toContain('text-base-content');
    expect(danger.classList).toContain('text-error');
    expect(success.classList).toContain('text-success');
    expect(both.classList).toContain('text-primary');
    expect(both.classList).not.toContain('text-error');
    document.getElementById('col-dd-menu')?.remove();
  });
});

describe('MnDropdown (custom template trigger)', () => {
  @Component({
    standalone: true,
    imports: [MnDropdown],
    template: `
      <ng-template #glyph><img class="avatar" src="" alt="" /></ng-template>
      <mn-lib-dropdown
        [datasource]="{
          id: 'tpl-dd',
          mobileSheet: false,
          triggerIcon: glyph,
          actions: [{ label: 'x', run: noop }],
        }"
      ></mn-lib-dropdown>
    `,
  })
  class TplHostComponent {
    /** The action's no-op. */
    readonly noop = (): void => undefined;
  }

  it('lets a template trigger size itself instead of forcing the preset square-box', async () => {
    await configure(TplHostComponent);
    stubViewport(false);
    const fixture = TestBed.createComponent(TplHostComponent);
    await fixture.whenStable();

    // No `h-7 w-7` square-box — the projected content defines the trigger's size.
    expect(triggerOf(fixture).classList).not.toContain('h-7');
    expect(triggerOf(fixture).classList).not.toContain('w-7');
    // The projected avatar renders inside the trigger (no triggerButton needed).
    expect(triggerOf(fixture).querySelector('img.avatar')).not.toBeNull();
  });
});

describe('MnDropdown (label resolution)', () => {
  @Component({
    standalone: true,
    imports: [MnDropdown],
    template: `<mn-lib-dropdown [datasource]="props"></mn-lib-dropdown>`,
  })
  class KeyHostComponent {
    /** One action with both a key and a literal label. */
    readonly props: MnDropdownProps = {
      id: 'key-dd',
      mobileSheet: false,
      actions: [{ labelKey: 'actions.edit', label: 'fallback', run: () => undefined }],
    };
  }

  it('prefers a resolved translation key over the literal label', async () => {
    await configure(KeyHostComponent, {
      ...languageStub,
      translateIfPresent: (key: string) => (key === 'actions.edit' ? 'Bewerken' : undefined),
    });
    stubViewport(false);
    const fixture = TestBed.createComponent(KeyHostComponent);
    await fixture.whenStable();
    await clickOpen(fixture);

    expect(menuItems('key-dd')[0].textContent?.trim()).toBe('Bewerken');
    document.getElementById('key-dd-menu')?.remove();
  });
});

describe('MnDropdown (searchable)', () => {
  @Component({
    standalone: true,
    imports: [MnDropdown],
    template: `<mn-lib-dropdown [datasource]="props"></mn-lib-dropdown>`,
  })
  class SearchHostComponent {
    /** Runs when the disabled Copy is (wrongly) chosen. */
    readonly copy = vi.fn().mockName('copy');
    /** Runs when Copy link is chosen. */
    readonly copyLink = vi.fn().mockName('copyLink');
    /** Runs when Edit is chosen. */
    readonly edit = vi.fn().mockName('edit');
    /** The searchable datasource. */
    readonly props: MnDropdownProps = {
      id: 'search-dd',
      mobileSheet: false,
      searchable: true,
      actions: [
        // A disabled action ordered before an enabled match, so "Enter picks first" can be
        // shown to skip it. Its unique keyword lets a query isolate the disabled item alone.
        { label: 'Copy', disabled: true, keywords: 'archived', run: this.copy },
        { label: 'Copy link', run: this.copyLink },
        // `keywords` lets search match beyond the visible label.
        { label: 'Edit', keywords: 'modify', run: this.edit },
      ],
    };
  }

  let fixture: ComponentFixture<SearchHostComponent>;
  let host: SearchHostComponent;

  function menu(): HTMLElement | null {
    return document.getElementById('search-dd-menu');
  }

  function items(): HTMLButtonElement[] {
    return menuItems('search-dd');
  }

  function searchInput(): HTMLInputElement | null {
    return document.getElementById('search-dd-search') as HTMLInputElement | null;
  }

  /**
   * Types a query into the search box.
   * @param text - The query.
   */
  const search = (text: string): Promise<void> => typeSearch(fixture, 'search-dd', text);

  /** Presses Enter in the search box. */
  async function enter(): Promise<void> {
    searchInput()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await configure(SearchHostComponent);
    stubViewport(false);
    fixture = TestBed.createComponent(SearchHostComponent);
    host = fixture.componentInstance;
    await fixture.whenStable();
    await bringTriggerIntoView(fixture);
    await clickOpen(fixture);
  });

  afterEach(() => {
    menu()?.remove();
  });

  it('renders the search input at the top of the popover when searchable', () => {
    expect(searchInput()).not.toBeNull();
    expect(items().length).toBe(3);
  });

  it('filters by label as the query changes', async () => {
    await search('link');

    expect(items().map((item) => item.textContent?.trim())).toEqual(['Copy link']);
  });

  it('matches keywords, not only the visible label', async () => {
    await search('modify');

    expect(items().map((item) => item.textContent?.trim())).toEqual(['Edit']);
  });

  it('shows a centered icon + label empty state when nothing matches', async () => {
    await search('nothing-here');

    expect(items().length).toBe(0);
    const empty = menu()!.querySelector('.justify-center');
    expect(empty, 'empty state is centered').not.toBeNull();
    expect(empty!.querySelector('svg'), 'empty state shows an icon').not.toBeNull();
    expect(empty!.textContent).toContain('No results');
  });

  it('Enter runs the first visible action, skipping a disabled one, and closes', async () => {
    await search('copy');

    await enter();

    expect(host.copy).not.toHaveBeenCalled();
    expect(host.copyLink).toHaveBeenCalledTimes(1);
    expect(isOpen(fixture)).toBe(false);
  });

  it('Enter is a no-op when only a disabled action matches', async () => {
    // Its unique keyword isolates the disabled "Copy" as the sole match.
    await search('archived');
    expect(items().map((item) => item.textContent?.trim())).toEqual(['Copy']);
    expect(items()[0].disabled, 'only match is disabled').toBe(true);

    await enter();

    expect(host.copy).not.toHaveBeenCalled();
    expect(isOpen(fixture), 'menu stays open when no enabled action matches').toBe(true);
  });

  it('locks the popover height so filtering does not resize it', async () => {
    // The floor is captured on the animation frame after open, with the full list.
    await frame();
    await fixture.whenStable();
    const locked = menu()!.style.height;
    expect(parseFloat(locked), 'a floor height is captured on open').toBeGreaterThan(0);

    await search('link'); // narrows to a single visible item
    await frame();
    await fixture.whenStable();

    expect(items().length).toBe(1);
    expect(menu()!.style.height, 'locked height survives filtering').toBe(locked);
  });

  it('clears the query on close, so a reopen shows the full list', async () => {
    await search('link');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    await clickOpen(fixture);

    expect(searchInput()!.value).toBe('');
    expect(items().length).toBe(3);
  });

  it('restores the full list when the field is cleared', async () => {
    await search('link');
    expect(items().length).toBe(1);

    await search('');

    expect(items().length).toBe(host.props.actions.length);
  });

  it('leaves focus to the search box on open, and ArrowDown moves into the results', async () => {
    expect(
      items().includes(document.activeElement as HTMLButtonElement),
      'no command steals focus from the search box',
    ).toBe(false);

    searchInput()!.focus();
    searchInput()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    // Copy is disabled, so the first command that can take focus is Copy link.
    expect(document.activeElement).toBe(items()[1]);
  });

  it('keeps Home and End for the caret while typing in the search box', () => {
    searchInput()!.focus();
    const event = new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true });
    searchInput()!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(searchInput());
  });
});

describe('MnDropdown (active item)', () => {
  @Component({
    standalone: true,
    imports: [MnDropdown],
    template: `<mn-lib-dropdown [datasource]="props()"></mn-lib-dropdown>`,
  })
  class ActiveHostComponent {
    /** A language picker with the current language marked active. */
    readonly props = signal<MnDropdownProps>({
      id: 'active-dd',
      mobileSheet: false,
      actions: [
        { label: 'English', run: () => undefined },
        { label: 'Nederlands', active: true, run: () => undefined },
        { label: 'Deutsch', run: () => undefined },
      ],
    });
  }

  let fixture: ComponentFixture<ActiveHostComponent>;

  function items(): HTMLButtonElement[] {
    return menuItems('active-dd');
  }

  beforeEach(async () => {
    await configure(ActiveHostComponent);
    stubViewport(false);
    fixture = TestBed.createComponent(ActiveHostComponent);
    await fixture.whenStable();
  });

  afterEach(() => {
    document.getElementById('active-dd-menu')?.remove();
  });

  it('marks only the active row with aria-current and a trailing check', async () => {
    await clickOpen(fixture);
    const rows = items();
    // aria-current is set on the active row alone; the others carry no marker.
    expect(rows.map((r) => r.getAttribute('aria-current'))).toEqual([null, 'true', null]);
    // The check svg renders inside the active row only.
    expect(rows[0].querySelector('svg')).toBeNull();
    expect(rows[1].querySelector('svg'), 'active row shows a check').not.toBeNull();
    expect(rows[2].querySelector('svg')).toBeNull();
  });

  it('highlights the active row distinctly from the hover background', async () => {
    await clickOpen(fixture);
    // The active highlight must not reuse the hover/focus background, or the active row
    // and a hovered row would be indistinguishable.
    expect(items()[1].classList.contains('bg-primary/10')).toBe(true);
  });

  it('still fires and closes on choosing the active item — it is not a toggle', async () => {
    const run = vi.fn().mockName('run');
    fixture.componentInstance.props.set({
      ...fixture.componentInstance.props(),
      actions: [{ label: 'English', active: true, run }],
    });
    await fixture.whenStable();
    await clickOpen(fixture);

    items()[0].click();
    await fixture.whenStable();

    expect(run).toHaveBeenCalledTimes(1);
    expect(isOpen(fixture)).toBe(false);
  });
});

describe('MnDropdown (placement)', () => {
  /** Host that pins the dropdown against the left or the right edge of the window. */
  @Component({
    standalone: true,
    imports: [MnDropdown],
    template: `
      <div
        style="position: fixed; top: 80px"
        [style.left.px]="side() === 'left' ? 4 : null"
        [style.right.px]="side() === 'right' ? 24 : null"
      >
        <mn-lib-dropdown [datasource]="props"></mn-lib-dropdown>
      </div>
    `,
  })
  class EdgeHostComponent {
    /** Which window edge the trigger is pinned against. */
    readonly side = signal<'left' | 'right'>('left');
    /** One long command. */
    readonly props: MnDropdownProps = {
      id: 'edge-dd',
      mobileSheet: false,
      actions: [{ label: 'A rather long command label', run: () => undefined }],
    };
  }

  let fixture: ComponentFixture<EdgeHostComponent>;
  /** A realistic menu width: the spec runner loads no Tailwind, so min-w/max-w do nothing. */
  let widthStyle: HTMLStyleElement;

  /**
   * Opens the dropdown with its trigger against the given window edge.
   * @returns The menu element and the trigger's rect. The spec runner loads no Tailwind, so the
   *   `-translate-x-full` that pulls a leftward menu back by its width has no effect here: the
   *   placement is asserted on the `left` and class the component sets, not on the menu's rect.
   */
  async function openAt(side: 'left' | 'right'): Promise<{
    menu: HTMLElement;
    trigger: DOMRect;
  }> {
    fixture.componentInstance.side.set(side);
    await fixture.whenStable();
    await clickOpen(fixture);
    const menu = document.getElementById('edge-dd-menu')!;
    const trigger = triggerOf(fixture).getBoundingClientRect();
    return { menu, trigger };
  }

  beforeEach(async () => {
    await configure(EdgeHostComponent);
    stubViewport(false);
    widthStyle = document.createElement('style');
    widthStyle.textContent = '#edge-dd-menu { width: 200px; }';
    document.head.appendChild(widthStyle);
    fixture = TestBed.createComponent(EdgeHostComponent);
  });

  afterEach(() => {
    document.getElementById('edge-dd-menu')?.remove();
    widthStyle.remove();
  });

  it('opens rightwards from a trigger near the left edge, at least 8 px from the edge', async () => {
    const { menu, trigger } = await openAt('left');
    // The trigger sits 4 px from the edge: the menu starts at its left edge, kept 8 px in.
    expect(trigger.left).toBeLessThan(8);
    expect(menu.style.left).toBe('8px');
    expect(menu.classList.contains('-translate-x-full')).toBe(false);
  });

  it('opens leftwards from the right edge of the trigger when there is room', async () => {
    const { menu, trigger } = await openAt('right');
    expect(menu.style.left).toBe(`${trigger.right}px`);
    expect(menu.classList.contains('-translate-x-full')).toBe(true);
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
 * The document click, Escape and window scroll/resize listeners exist only while the menu is
 * open. As host listeners they lived for the component's whole life, and in a zoneless app every
 * one of those events then marked the view and ticked the app, open or not.
 */
describe('MnDropdown (open-only global listeners)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let calls: {
    added: GlobalListenerCall[];
    removed: GlobalListenerCall[];
  };

  beforeEach(async () => {
    await configure(HostComponent);
    stubViewport(false);
    // Installed before the component exists, so a listener added at creation would show.
    calls = trackGlobalListeners();
    fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
  });

  afterEach(() => {
    document.getElementById('test-dd-menu')?.remove();
  });

  it('adds no document or window listener while closed', () => {
    document.body.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.dispatchEvent(new Event('resize'));

    expect(calls.added).toEqual([]);
  });

  it('listens while open and closes on an outside click', async () => {
    await clickOpen(fixture);

    const installed = calls.added.map((c) => `${c.target}:${c.type}`);
    expect(installed).toContain('document:click');
    expect(installed).toContain('document:keydown');
    expect(installed).toContain('window:scroll');
    expect(installed).toContain('window:resize');

    document.body.click();
    await fixture.whenStable();

    expect(isOpen(fixture)).toBe(false);
  });

  it('removes every listener on close, so a later Escape reaches nothing', async () => {
    await clickOpen(fixture);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();

    expect(calls.added.length).toBeGreaterThan(0);
    expect(allRemoved(calls)).toBe(true);
  });

  it('removes every listener when destroyed while open', async () => {
    await clickOpen(fixture);

    fixture.destroy();

    expect(allRemoved(calls)).toBe(true);
  });
});
