import { Component, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { MN_IN_MODAL } from 'mn-angular-lib/core';
import { MnBottomSheet } from './mn-bottom-sheet.component';

/**
 * Host that projects a marker body into the sheet, so the tests can exercise the
 * component through its real content-projection surface and read its emitted events.
 */
@Component({
  standalone: true,
  imports: [MnBottomSheet],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <mn-bottom-sheet
      [showBackdrop]="showBackdrop"
      [showGrabber]="showGrabber"
      [dismissible]="dismissible"
      [minHeightPx]="minHeightPx"
      [maxHeightVh]="maxHeightVh"
      [containerClass]="containerClass"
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
  @ViewChild(MnBottomSheet) sheet!: MnBottomSheet;
  showBackdrop = true;
  showGrabber = true;
  dismissible = true;
  minHeightPx: number | null = null;
  maxHeightVh = 80;
  containerClass = '';
  dismissed = 0;
}

/** A synthetic pointer event good enough for the handlers (they read a small surface). */
function ptr(clientY: number, timeStamp: number): PointerEvent {
  return {
    clientY,
    timeStamp,
    pointerId: 1,
    target: { closest: () => null, setPointerCapture: () => undefined },
  } as unknown as PointerEvent;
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

  function container(): HTMLElement | null {
    return sheetEl().querySelector('.mn-sheet-container');
  }

  function backdrop(): HTMLElement | null {
    return sheetEl().querySelector('.mn-sheet-backdrop');
  }

  function grabber(): HTMLElement | null {
    return sheetEl().querySelector('.cursor-grab');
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

  it('hides the backdrop when showBackdrop is false', () => {
    host.showBackdrop = false;
    fixture.detectChanges();
    expect(backdrop()).toBeNull();
  });

  it('hides the grabber when showGrabber is false', () => {
    host.showGrabber = false;
    fixture.detectChanges();
    expect(grabber()).toBeNull();
  });

  it('applies the min-height floor and max-height cap to the container', () => {
    host.minHeightPx = 240;
    host.maxHeightVh = 92;
    fixture.detectChanges();
    expect(container()!.style.minHeight).toBe('240px');
    expect(container()!.style.maxHeight).toBe('92vh');
  });

  it('passes containerClass through to the sheet container', () => {
    host.containerClass = 'modal-container';
    fixture.detectChanges();
    expect(container()!.classList.contains('modal-container')).toBeTrue();
  });

  it('follows the finger while dragging and snaps back on a short, slow drag', () => {
    forceNarrow();
    const sheet = host.sheet;

    sheet.onSheetPointerDown(ptr(500, 0));
    expect(sheet.isDraggingSheet).toBeTrue();

    sheet.onSheetPointerMove(ptr(560, 200)); // 60px, well under the 150px threshold
    expect(sheet.sheetDragY).toBe(60);
    expect(container()!.style.transform).toBe('translateY(60px)');
    expect(container()!.classList.contains('sheet-dragging')).toBeTrue();

    sheet.onSheetPointerUp();
    expect(sheet.isDraggingSheet).toBeFalse();
    expect(sheet.sheetDragY).toBe(0); // snapped back
    expect(container()!.style.transform).toBe('');
    expect(container()!.classList.contains('sheet-dragging')).toBeFalse();
    expect(sheet.isDismissing).toBeFalse();
    expect(host.dismissed).toBe(0);
  });

  it('dismisses on a drag past the distance threshold', fakeAsync(() => {
    forceNarrow();
    const sheet = host.sheet;

    sheet.onSheetPointerDown(ptr(500, 0));
    sheet.onSheetPointerMove(ptr(700, 400)); // 200px > 150px threshold
    sheet.onSheetPointerUp();

    expect(sheet.isDismissing).toBeTrue();
    tick(700); // drain the exit fallback timer
    expect(host.dismissed).toBe(1);
  }));

  it('dismisses on a fast downward flick even below the distance threshold', fakeAsync(() => {
    forceNarrow();
    const sheet = host.sheet;

    sheet.onSheetPointerDown(ptr(500, 0));
    // 40px over 20ms => 2 px/ms, far above the 0.5 px/ms flick threshold, and past the
    // 32px minimum flick distance.
    sheet.onSheetPointerMove(ptr(520, 10));
    sheet.onSheetPointerMove(ptr(540, 20));
    sheet.onSheetPointerUp();

    expect(sheet.isDismissing).toBeTrue();
    tick(700);
    expect(host.dismissed).toBe(1);
  }));

  it('dismisses on a backdrop tap', fakeAsync(() => {
    host.sheet.onBackdropClick();
    expect(host.sheet.isDismissing).toBeTrue();
    tick(700);
    expect(host.dismissed).toBe(1);
  }));

  it('ignores gestures and backdrop taps when not dismissible', () => {
    forceNarrow();
    host.dismissible = false;
    fixture.detectChanges();

    host.sheet.onSheetPointerDown(ptr(500, 0));
    expect(host.sheet.isDraggingSheet).toBeFalse();

    host.sheet.onBackdropClick();
    expect(host.sheet.isDismissing).toBeFalse();
    expect(host.dismissed).toBe(0);
  });

  it('startClosing resolves after playing the exit', fakeAsync(() => {
    let resolved = false;
    host.sheet.startClosing().then(() => (resolved = true));
    expect(host.sheet.isDismissing).toBeTrue();
    tick(700);
    expect(resolved).toBeTrue();
  }));

  describe('placement', () => {
    it('relocates the host to document.body, out of any page scroll container', () => {
      const sheet = sheetEl();
      expect(sheet.parentElement).toBe(document.body);
      expect(fixture.nativeElement.contains(sheet)).toBeFalse();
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
      expect(wheelFrom(document.body)).toBeTrue();
    });

    it('lets the sheet scroll its own content', () => {
      const body = sheetEl().querySelector('.projected-body')!;
      expect(body).not.toBeNull();
      expect(wheelFrom(body)).toBeFalse();
    });

    it('releases the page once the sheet is destroyed', () => {
      fixture.destroy();
      expect(wheelFrom(document.body)).toBeFalse();
    });
  });

  describe('drag listeners', () => {
    /** Dispatches a real pointer event of the given type on an element. */
    function pointer(target: HTMLElement, type: string, clientY: number): void {
      target.dispatchEvent(new PointerEvent(type, { clientY, pointerId: 1, bubbles: true }));
    }

    it('only listens for pointer moves while a drag is live', () => {
      forceNarrow();
      const sheet = host.sheet;
      const handle = grabber()!;
      // A synthetic pointer id cannot really be captured; the capture itself is not under test.
      handle.setPointerCapture = () => undefined;
      const move = spyOn(sheet, 'onSheetPointerMove').and.callThrough();

      pointer(handle, 'pointermove', 520); // hover, no drag
      expect(move).not.toHaveBeenCalled();

      pointer(handle, 'pointerdown', 500);
      pointer(handle, 'pointermove', 540);
      expect(move).toHaveBeenCalledTimes(1);
      expect(container()!.style.transform).toBe('translateY(40px)');

      pointer(handle, 'pointerup', 540);
      // Back-to-back synthetic events read as a flick, so the release dismisses; what matters
      // here is that a move after the release is no longer handled.
      pointer(handle, 'pointermove', 600); // after release
      expect(move).toHaveBeenCalledTimes(1);
    });
  });

  describe('keyboard and focus', () => {
    /** Presses a key on an element (bubbling to the document) and reports whether it was claimed. */
    function press(target: EventTarget, key: string, shiftKey = false): boolean {
      const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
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

    it('closes on Escape', fakeAsync(() => {
      container()!.focus();
      expect(press(container()!, 'Escape')).toBeTrue();
      expect(host.sheet.isDismissing).toBeTrue();
      tick(700);
      expect(host.dismissed).toBe(1);
    }));

    it('ignores Escape when not dismissible', () => {
      host.dismissible = false;
      fixture.detectChanges();
      container()!.focus();
      expect(press(container()!, 'Escape')).toBeFalse();
      expect(host.sheet.isDismissing).toBeFalse();
    });

    it('leaves Escape to whatever has focus outside the sheet', () => {
      outside.focus();
      expect(press(outside, 'Escape')).toBeFalse();
      expect(host.sheet.isDismissing).toBeFalse();
    });

    it('cycles Tab and Shift+Tab within the sheet', () => {
      const first = sheetEl().querySelector<HTMLElement>('.first-btn')!;
      const last = sheetEl().querySelector<HTMLElement>('.last-btn')!;

      last.focus();
      expect(press(last, 'Tab')).toBeTrue();
      expect(document.activeElement).toBe(first);

      expect(press(first, 'Tab', true)).toBeTrue();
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
    const sheetContainer = document.body.querySelector<HTMLElement>(
      ':scope > mn-bottom-sheet .mn-sheet-container',
    )!;
    expect(document.activeElement).not.toBe(sheetContainer);

    sheetContainer.focus();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    sheetContainer.dispatchEvent(event);
    expect(event.defaultPrevented).toBeFalse();
    expect(fixture.componentInstance.sheet.isDismissing).toBeFalse();
  });
});
