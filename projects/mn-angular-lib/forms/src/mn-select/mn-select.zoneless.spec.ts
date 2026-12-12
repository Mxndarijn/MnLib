import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { BehaviorSubject } from 'rxjs';

import { MnSelect } from './mn-select';
import { MnSelectProps } from './mn-selectTypes';
import { MnConfigService, MnLanguageService } from 'mn-angular-lib/core';

/** The config the stub currently resolves for the select; a locale change rewrites it. */
let resolved: Record<string, string>;

/** Locale changes the language stub publishes. It replays the current locale on subscribe,
 *  like the real service, because the components skip(1) that first value. */
let locale$: BehaviorSubject<string>;

/** Host binding the select to a reactive control, which is how an app drives one. */
@Component({
  standalone: true,
  imports: [MnSelect, ReactiveFormsModule],
  template: `<mn-lib-select [props]="props()" [formControl]="control"></mn-lib-select>`,
})
class HostComponent {
  readonly control = new FormControl<string | null>(null, Validators.required);
  /** The select's props. */
  readonly props = signal<MnSelectProps>({
    id: 'zoneless-select',
    options: [
      { label: 'Alpha', value: 'a' },
      { label: 'Beta', value: 'b' },
    ],
    mobileSheet: false,
  });
}

/**
 * Regression coverage for the two ways this control's state changes with no event behind it.
 *
 * The component is OnPush, so a value pushed in by the forms API and a config re-resolved on a
 * locale change both have to mark the view themselves; a zoneless app skips a view nobody marked.
 * Neither spec calls `detectChanges()` after the act — forcing a render is what would hide the bug.
 */
describe('MnSelect (zoneless change detection)', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    resolved = {};
    locale$ = new BehaviorSubject<string>('en');

    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: MnConfigService, useValue: { resolve: () => resolved as never } },
        {
          provide: MnLanguageService,
          useValue: {
            locale$: locale$.asObservable(),
            translate: (key: string) => key,
            t: (key: string) => key,
            translateIfPresent: () => undefined,
          } as Partial<MnLanguageService>,
        },
      ],
    }).compileComponents();
  });

  /** Renders the host and hands change detection to Angular's own scheduler. */
  async function render(): Promise<void> {
    fixture = TestBed.createComponent(HostComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
  }

  /** Everything the select currently renders, whitespace collapsed. */
  function rendered(): string {
    return (fixture.nativeElement.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  it('shows a value the form writes in', async () => {
    await render();
    expect(rendered()).not.toContain('Beta');

    // setValue reaches the component through writeValue, not through a listener.
    fixture.componentInstance.control.setValue('b');
    await fixture.whenStable();

    expect(rendered()).toContain('Beta');
  });

  it('renders the disabled state the form pushes in', async () => {
    await render();
    // The trigger is not a <button>; the disabled state shows as aria-disabled, a greyed-out
    // class and a removed tab stop.
    const trigger = (): HTMLElement => fixture.nativeElement.querySelector('#zoneless-select');
    expect(trigger().getAttribute('aria-disabled')).toBeNull();
    expect(trigger().getAttribute('tabindex')).toBe('0');

    // disable() reaches the component through setDisabledState, the same way setValue reaches
    // writeValue: from the forms API, with no event behind it.
    fixture.componentInstance.control.disable();
    await fixture.whenStable();

    expect(trigger().getAttribute('aria-disabled')).toBe('true');
    expect(trigger().getAttribute('tabindex')).toBe('-1');
    expect(trigger().classList).toContain('opacity-60');
  });

  it('reveals the error state when the form marks the control touched', async () => {
    await render();
    // `showError` drives aria-describedby; the control is required and still empty, so the
    // only thing missing is `touched`.
    const trigger = (): HTMLElement => fixture.nativeElement.querySelector('#zoneless-select');
    expect(trigger().getAttribute('aria-describedby')).toBeNull();

    // What a form does when the user tries to submit an incomplete page.
    fixture.componentInstance.control.markAsTouched();
    await fixture.whenStable();

    expect(trigger().getAttribute('aria-describedby')).toBe('zoneless-select-error');
  });

  it('re-renders its label when the locale changes', async () => {
    resolved = { label: 'Country' };
    await render();
    expect(rendered()).toContain('Country');

    // The language service publishes the new locale and calls appRef.tick(); under OnPush that
    // tick passes over every view that did not ask to be checked.
    resolved = { label: 'Land' };
    locale$.next('nl');
    await fixture.whenStable();

    expect(rendered()).toContain('Land');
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
 * The document click, Escape and window scroll/resize listeners exist only while the list is
 * open. As host listeners they lived for the component's whole life, so every click, key and
 * scroll anywhere on a zoneless page marked the select's view and scheduled an app tick.
 * These run zoneless and never call `detectChanges()`, so a close that forgot to mark the view
 * would leave the list on screen.
 */
describe('MnSelect (open-only global listeners, zoneless)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let calls: {
    added: GlobalListenerCall[];
    removed: GlobalListenerCall[];
  };

  beforeEach(async () => {
    resolved = {};
    locale$ = new BehaviorSubject<string>('en');

    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: MnConfigService, useValue: { resolve: () => resolved as never } },
        {
          provide: MnLanguageService,
          useValue: {
            locale$: locale$.asObservable(),
            translate: (key: string) => key,
            t: (key: string) => key,
            translateIfPresent: () => undefined,
          } as Partial<MnLanguageService>,
        },
      ],
    }).compileComponents();

    // Installed before the component exists, so a listener added at creation would show.
    calls = trackGlobalListeners();
    fixture = TestBed.createComponent(HostComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    listbox()?.remove();
    document.getElementById('zoneless-select-shield')?.remove();
  });

  /** Whether the list is open, as the trigger announces it. */
  function isOpen(): boolean {
    return (
      fixture.nativeElement.querySelector('#zoneless-select').getAttribute('aria-expanded') ===
      'true'
    );
  }

  /** The portalled option list, wherever it lives. */
  function listbox(): HTMLElement | null {
    return document.getElementById('zoneless-select-listbox');
  }

  /** Opens the list the way a user does: a click on the trigger, which bubbles to the document. */
  async function openByClick(): Promise<void> {
    (fixture.nativeElement.querySelector('#zoneless-select') as HTMLElement).click();
    await fixture.whenStable();
  }

  it('adds no document or window listener while closed', () => {
    document.body.click();
    window.dispatchEvent(new Event('scroll'));

    expect(calls.added).toEqual([]);
  });

  it('stays open after the opening click reaches the document, then closes on an outside click', async () => {
    await openByClick();
    expect(listbox(), 'the opening click must not close it again').not.toBeNull();

    document.body.click();
    await fixture.whenStable();

    expect(isOpen()).toBe(false);
    expect(listbox()).toBeNull();
  });

  it('closes on Escape and re-renders without a manual change detection', async () => {
    await openByClick();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();

    expect(isOpen()).toBe(false);
    expect(listbox()).toBeNull();
  });

  it('removes every listener on close', async () => {
    await openByClick();
    document.body.click();
    await fixture.whenStable();

    expect(calls.added.map((c) => c.type)).toContain('resize');
    expect(allRemoved(calls)).toBe(true);
  });

  it('removes every listener when destroyed while open', async () => {
    await openByClick();

    fixture.destroy();

    expect(allRemoved(calls)).toBe(true);
  });
});
