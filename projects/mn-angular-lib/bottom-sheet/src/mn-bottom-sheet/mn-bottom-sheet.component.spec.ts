import { Component, ViewChild, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MN_IN_MODAL } from 'mn-angular-lib/core';
import { MnBottomSheet } from './mn-bottom-sheet.component';

/**
 * Host that projects a marker body into the sheet, so the tests can exercise the
 * component through its real content-projection surface and read its emitted events.
 */
@Component({
  standalone: true,
  imports: [MnBottomSheet],
  template: `
    <mn-bottom-sheet
      [showBackdrop]="showBackdrop()"
      [showGrabber]="showGrabber()"
      [dismissible]="dismissible()"
      [minHeightPx]="minHeightPx()"
      [maxHeightVh]="maxHeightVh()"
      [containerClass]="containerClass()"
      (dismiss)="dismissed = dismissed + 1"
    >
      <div class="projected-body">
        Body
        <button class="first-btn" type="button">First</button>
        <button class="last-btn" type="button">Last</button>
      </div>
    </mn-bottom-sheet>
  `,
})
class HostComponent {
  /** The sheet under test, for its programmatic `startClosing()`. */
  @ViewChild(MnBottomSheet)
  sheet!: MnBottomSheet;
  /** Bound to `showBackdrop`. */
  readonly showBackdrop = signal(true);
  /** Bound to `showGrabber`. */
  readonly showGrabber = signal(true);
  /** Bound to `dismissible`. */
  readonly dismissible = signal(true);
  /** Bound to `minHeightPx`. */
  readonly minHeightPx = signal<number | null>(null);
  /** Bound to `maxHeightVh`. */
  readonly maxHeightVh = signal(80);
  /** Bound to `containerClass`. */
  readonly containerClass = signal('');
  /** How many times `(dismiss)` fired. */
  dismissed = 0;
}

/** The exit-animation fallback the sheet waits for when no `transitionend` fires. */
const EXIT_FALLBACK_MS = 700;

/** Lets the promise chain after a resolved exit run (dismiss is emitted in a `.then`). */
async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe('MnBottomSheet', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  /** Original innerWidth, restored after tests that force the narrow breakpoint. */
  let originalWidth: number;

  /** The sheet host, which the component relocates to `document.body` on init. */
  function sheetEl(): HTMLElement {
    const el = document.body.querySelector<HTMLElement>(':scope > mn-bottom-sheet');
    if (!el) throw new Error('bottom sheet was not attached to document.body');
    return el;
  }

  /** The sheet container. */
  function container(): HTMLElement | null {
    return sheetEl().querySelector('.mn-sheet-container');
  }

  /** The dimming backdrop. */
  function backdrop(): HTMLElement | null {
    return sheetEl().querySelector('.mn-sheet-backdrop');
  }

  /** The drag grabber. A synthetic pointer id cannot really be captured, so capture is stubbed. */
  function grabber(): HTMLElement | null {
    const el = sheetEl().querySelector<HTMLElement>('.cursor-grab');
    if (el) el.setPointerCapture = () => undefined;
    return el;
  }

  /** Whether the sheet is playing (or has played) its exit. */
  function isDismissing(): boolean {
    return sheetEl().classList.contains('is-dismissing');
  }

  /**
   * Dispatches a real pointer event with a pinned timestamp, so the flick velocity the sheet
   * measures does not depend on how fast the test runs.
   */
  function pointer(target: HTMLElement, type: string, clientY: number, timeStamp: number): void {
    const event = new PointerEvent(type, { clientY, pointerId: 1, bubbles: true });
    Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    target.dispatchEvent(event);
  }

  /** Forces the viewport to the narrow width the swipe gesture requires to arm. */
  function forceNarrow(): void {
    Object.defineProperty(window, 'innerWidth', { value: 375, configurable: true });
  }

  beforeEach(async () => {
    originalWidth = window.innerWidth;
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { value: originalWidth, configurable: true });
  });

  it('renders the container, backdrop, grabber and projected body by default', () => {
    expect(container()).not.toBeNull();
    expect(backdrop()).not.toBeNull();
    expect(grabber()).not.toBeNull();
    expect(sheetEl().querySelector('.projected-body')).not.toBeNull();
  });

  it('hides the backdrop when showBackdrop is false', async () => {
    host.showBackdrop.set(false);
    await fixture.whenStable();
    expect(backdrop()).toBeNull();
  });

  it('hides the grabber when showGrabber is false', async () => {
    host.showGrabber.set(false);
    await fixture.whenStable();
    expect(grabber()).toBeNull();
  });

  it('applies the min-height floor and max-height cap to the container', async () => {
    host.minHeightPx.set(240);
    host.maxHeightVh.set(92);
    await fixture.whenStable();
    expect(container()!.style.minHeight).toBe('240px');
    expect(container()!.style.maxHeight).toBe('92vh');
  });

  it('passes containerClass through to the sheet container', async () => {
    host.containerClass.set('modal-container');
    await fixture.whenStable();
    expect(container()!.classList.contains('modal-container')).toBe(true);
  });

  describe('swipe to dismiss', () => {
    beforeEach(() => {
      forceNarrow();
      vi.useFakeTimers();
    });

    afterEach(() => vi.useRealTimers());

    it('follows the finger only during a drag and snaps back on a short, slow drag', () => {
      const handle = grabber()!;

      pointer(handle, 'pointermove', 520, 0); // hover, no drag
      expect(container()!.style.transform).toBe('');

      pointer(handle, 'pointerdown', 500, 0);
      expect(container()!.classList.contains('sheet-dragging')).toBe(true);

      pointer(handle, 'pointermove', 560, 100); // 60px, well under the 150px threshold
      expect(container()!.style.transform).toBe('translateY(60px)');
      pointer(handle, 'pointermove', 560, 200); // held still: no release velocity

      pointer(handle, 'pointerup', 560, 200);
      expect(container()!.style.transform).toBe(''); // snapped back
      expect(container()!.classList.contains('sheet-dragging')).toBe(false);
      expect(isDismissing()).toBe(false);

      pointer(handle, 'pointermove', 600, 300); // after release
      expect(container()!.style.transform).toBe('');
      expect(host.dismissed).toBe(0);
    });

    it('dismisses on a drag past the distance threshold', async () => {
      const handle = grabber()!;
      pointer(handle, 'pointerdown', 500, 0);
      pointer(handle, 'pointermove', 700, 400); // 200px > 150px threshold, 0.5 px/ms
      pointer(handle, 'pointerup', 700, 400);

      expect(isDismissing()).toBe(true);
      expect(host.dismissed).toBe(0); // only after the exit has played
      vi.advanceTimersByTime(EXIT_FALLBACK_MS);
      await flushMicrotasks();
      expect(host.dismissed).toBe(1);
    });

    it('dismisses on a fast downward flick even below the distance threshold', async () => {
      const handle = grabber()!;
      pointer(handle, 'pointerdown', 500, 0);
      // 20px over 10ms => 2 px/ms, far above the 0.5 px/ms flick threshold, and 40px is past
      // the 32px minimum flick distance.
      pointer(handle, 'pointermove', 520, 10);
      pointer(handle, 'pointermove', 540, 20);
      pointer(handle, 'pointerup', 540, 20);

      expect(isDismissing()).toBe(true);
      vi.advanceTimersByTime(EXIT_FALLBACK_MS);
      await flushMicrotasks();
      expect(host.dismissed).toBe(1);
    });

    it('dismisses on a backdrop tap', async () => {
      backdrop()!.click();
      expect(isDismissing()).toBe(true);
      vi.advanceTimersByTime(EXIT_FALLBACK_MS);
      await flushMicrotasks();
      expect(host.dismissed).toBe(1);
    });

    it('ignores gestures and backdrop taps when not dismissible', async () => {
      host.dismissible.set(false);
      // Fake timers also mock the setTimeout the zoneless scheduler renders with, so
      // whenStable() would never settle here: render synchronously instead.
      fixture.detectChanges();

      pointer(grabber()!, 'pointerdown', 500, 0);
      expect(container()!.classList.contains('sheet-dragging')).toBe(false);

      backdrop()!.click();
      expect(isDismissing()).toBe(false);
      vi.advanceTimersByTime(EXIT_FALLBACK_MS);
      await flushMicrotasks();
      expect(host.dismissed).toBe(0);
    });

    it('startClosing resolves after playing the exit', async () => {
      let resolved = false;
      void host.sheet.startClosing().then(() => (resolved = true));
      expect(isDismissing()).toBe(true);
      await flushMicrotasks();
      expect(resolved).toBe(false);
      vi.advanceTimersByTime(EXIT_FALLBACK_MS);
      await flushMicrotasks();
      expect(resolved).toBe(true);
    });
  });

  describe('placement', () => {
    it('relocates the host to document.body, out of any page scroll container', () => {
      const sheet = sheetEl();
      expect(sheet.parentElement).toBe(document.body);
      expect(fixture.nativeElement.contains(sheet)).toBe(false);
    });

    it('detaches the relocated host when the declaring view is destroyed', () => {
      expect(document.body.querySelectorAll(':scope > mn-bottom-sheet').length).toBe(1);

      fixture.destroy();

      expect(document.body.querySelectorAll(':scope > mn-bottom-sheet').length).toBe(0);
    });
  });

  describe('scroll lock', () => {
    /** Dispatches a cancellable wheel from a node and reports whether it was blocked. */
    function wheelFrom(node: EventTarget): boolean {
      const event = new WheelEvent('wheel', { bubbles: true, cancelable: true });
      node.dispatchEvent(event);
      return event.defaultPrevented;
    }

    it('cancels a wheel aimed at the page behind the sheet', () => {
      expect(wheelFrom(document.body)).toBe(true);
    });

    it('lets the sheet scroll its own content', () => {
      const body = sheetEl().querySelector('.projected-body')!;
      expect(body).not.toBeNull();
      expect(wheelFrom(body)).toBe(false);
    });

    it('releases the page once the sheet is destroyed', () => {
      fixture.destroy();
      expect(wheelFrom(document.body)).toBe(false);
    });
  });

  describe('keyboard and focus', () => {
    /** Presses a key on an element (bubbling to the document) and reports whether it was claimed. */
    function press(target: EventTarget, key: string, shiftKey = false): boolean {
      const event = new KeyboardEvent('keydown', {
        key,
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    }

    /** A focusable element outside the sheet, removed again after each test. */
    let outside: HTMLButtonElement;

    beforeEach(() => {
      outside = document.createElement('button');
      outside.textContent = 'Outside';
      document.body.appendChild(outside);
    });

    afterEach(() => outside.remove());

    it('moves focus into the sheet once it has rendered', async () => {
      await fixture.whenStable();
      expect(document.activeElement).toBe(container());
    });

    it('closes on Escape', async () => {
      vi.useFakeTimers();
      try {
        container()!.focus();
        expect(press(container()!, 'Escape')).toBe(true);
        expect(isDismissing()).toBe(true);
        vi.advanceTimersByTime(EXIT_FALLBACK_MS);
        await flushMicrotasks();
        expect(host.dismissed).toBe(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('ignores Escape when not dismissible', async () => {
      host.dismissible.set(false);
      await fixture.whenStable();
      container()!.focus();
      expect(press(container()!, 'Escape')).toBe(false);
      expect(isDismissing()).toBe(false);
    });

    it('leaves Escape to whatever has focus outside the sheet', () => {
      outside.focus();
      expect(press(outside, 'Escape')).toBe(false);
      expect(isDismissing()).toBe(false);
    });

    it('cycles Tab and Shift+Tab within the sheet', () => {
      const first = sheetEl().querySelector<HTMLElement>('.first-btn')!;
      const last = sheetEl().querySelector<HTMLElement>('.last-btn')!;

      last.focus();
      expect(press(last, 'Tab')).toBe(true);
      expect(document.activeElement).toBe(first);

      expect(press(first, 'Tab', true)).toBe(true);
      expect(document.activeElement).toBe(last);
    });

    it('returns focus to the element that had it when the sheet opened', async () => {
      fixture.destroy();
      outside.focus();

      const reopened = TestBed.createComponent(HostComponent);
      reopened.detectChanges();
      await reopened.whenStable();
      expect(document.activeElement).toBe(container());

      reopened.destroy();
      expect(document.activeElement).toBe(outside);
    });
  });
});

describe('MnBottomSheet inside an mn modal', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: MN_IN_MODAL, useValue: true }],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
  });

  it('leaves Escape and initial focus to the modal shell', async () => {
    await fixture.whenStable();
    const sheet = document.body.querySelector<HTMLElement>(':scope > mn-bottom-sheet')!;
    const sheetContainer = sheet.querySelector<HTMLElement>('.mn-sheet-container')!;
    expect(document.activeElement).not.toBe(sheetContainer);

    sheetContainer.focus();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    sheetContainer.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(sheet.classList.contains('is-dismissing')).toBe(false);
  });
});
