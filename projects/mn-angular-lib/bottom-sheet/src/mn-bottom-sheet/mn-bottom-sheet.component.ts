import {
  afterNextRender,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostBinding,
  inject,
  Input,
  OnDestroy,
  OnInit,
  Output,
  Renderer2,
  viewChild,
} from '@angular/core';
import { NgClass } from '@angular/common';
import { MN_IN_BOTTOM_SHEET, MN_IN_MODAL } from 'mn-angular-lib/core';

/** Elements the Tab trap cycles through: everything reachable with the Tab key. */
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * A viewport-anchored bottom sheet — the mobile presentation shared by the modal
 * shell and the multi-select dropdown.
 *
 * It owns only the sheet *chrome and gestures*: a bottom-anchored, full-width,
 * rounded-top surface with an optional dimming backdrop and drag grabber, a
 * slide-up entrance, swipe/flick-to-dismiss, and a promise-based slide-down exit.
 * It is deliberately presentational: the body is projected via `<ng-content>`, and
 * dismissal is reported through {@link dismiss} for the host to act on (run a close
 * guard, tear down its overlay, …) rather than being handled here.
 *
 * Positioning is `position: fixed` against the viewport, so the host relocates itself
 * to `document.body` on init and blocks scrolling behind it while open. Both are
 * unconditional: rendering viewport-fixed chrome in place made correctness depend on
 * where a consumer happened to write the tag. A `transform`/`filter`/`contain`
 * ancestor becomes the containing block and pushes the sheet to the middle of the
 * screen — which a *stacked* modal did to its own sheet — and, because `position:
 * fixed` moves where an element paints but not where it sits in the DOM, a gesture on
 * the backdrop still scrolled whichever ancestor was the scroll container.
 *
 * The multi-select and dropdown used to do the relocating themselves; that is why the
 * behaviour reads as new here but is not new to them.
 *
 * Keyboard and focus: the sheet is an `aria-modal` dialog, so on open it moves focus to
 * its container (unless the opener already put focus inside it, or a combobox that
 * `aria-controls` the sheet's content keeps it, as mn-select does), cycles Tab and
 * Shift+Tab within itself, closes on Escape when {@link dismissible}, and returns focus
 * to the previously focused element on close. Only the topmost open sheet reacts, and
 * only while focus is inside it (or lost to `body`), so a dialog stacked above it keeps
 * its keys. Inside an mn modal (`MN_IN_MODAL`) the modal shell owns Escape, initial focus
 * and focus return; the sheet then only keeps Tab inside itself, which the shell's own
 * trap cannot do because the sheet is relocated out of the shell's host.
 *
 * The drag gesture listens for `pointermove`/`pointerup`/`pointercancel` only while a
 * drag is live and writes the transform straight to the DOM, so a hovering mouse or a
 * moving finger never runs change detection.
 */
@Component({
  selector: 'mn-bottom-sheet',
  standalone: true,
  imports: [NgClass],
  templateUrl: './mn-bottom-sheet.component.html',
  styleUrl: './mn-bottom-sheet.component.css',
  // Tells the projected content it is already in a sheet, so a select inside opens a dropdown
  // rather than a second sheet on top of this one.
  providers: [{ provide: MN_IN_BOTTOM_SHEET, useValue: true }],
})
export class MnBottomSheet implements OnInit, OnDestroy {
  /** Every sheet currently open, oldest first; the last one is the topmost and the only
   *  one that answers Escape and Tab. */
  private static readonly openSheets: MnBottomSheet[] = [];
  /** Tailwind's `sm` breakpoint — at or below this the swipe gesture is armed.
   *  Kept in step with the same constant in the modal shell and multi-select. */
  private static readonly SHEET_MAX_WIDTH = 639.98;
  /** Drag distance (px) past which a release dismisses regardless of speed. */
  private static readonly SWIPE_DISMISS_THRESHOLD = 150;
  /** Downward release speed (px/ms) above which a short drag still dismisses — a "flick". */
  private static readonly FLICK_VELOCITY = 0.5;
  /** Minimum drag distance (px) a flick must cover, so an incidental fast tap never dismisses. */
  private static readonly FLICK_MIN_DISTANCE = 32;
  /** Upper bound for the exit wait if no `transitionend` fires (e.g. animation suppressed). */
  private static readonly CLOSE_FALLBACK_MS = 700;
  /** Whether to render the dimming backdrop behind the sheet (default: true).
   *  A host that already paints its own backdrop (the modal shell) sets this false. */
  @Input() showBackdrop = true;
  /** Whether to render the drag grabber handle that arms swipe-to-dismiss (default: true). */
  @Input() showGrabber = true;
  /** Whether the sheet can be dismissed by the user via swipe/flick or backdrop tap
   *  (default: true). When false the gestures are inert and the backdrop is non-closing. */
  @Input() dismissible = true;
  /** Optional `min-height` floor (px) for the container, so filtering its content
   *  shorter cannot shrink the sheet mid-interaction. Null leaves it content-sized. */
  @Input() minHeightPx: number | null = null;
  /** Cap on the sheet height as a fraction of the viewport, in vh (default: 80). */
  @Input() maxHeightVh = 80;
  /** Extra class(es) applied to the sheet container, so a host can attach the hooks
   *  its own CSS depends on (e.g. the modal shell's `modal-container`). */
  @Input() containerClass = '';
  /** Accessible name for the sheet dialog. */
  @Input() ariaLabel?: string;
  /** Id of the element that labels this dialog (takes precedence over `ariaLabel`). */
  @Input() ariaLabelledby?: string;
  /**
   * When true, the sheet grows to its `maxHeightVh` while the host app marks the soft
   * keyboard open (a `.mn-keyboard-open` class on a document ancestor), guaranteeing
   * scroll room to lift a focused field above an overlaying keyboard. Off by default so
   * a keyboard opened over an unrelated sheet (a multi-select search) does not resize it.
   */
  @Input() growWithKeyboard = false;
  /**
   * Optional async gate consulted before a user-initiated dismissal (swipe/flick/backdrop
   * tap) is committed. Resolving false aborts the dismissal and springs the sheet back —
   * used by the modal to run its close guard (e.g. an unsaved-changes prompt). A
   * programmatic {@link startClosing} bypasses it.
   */
  @Input() dismissGuard?: () => boolean | Promise<boolean>;
  /**
   * Whether the sheet moves focus into itself on open and hands it back to the previously
   * focused element on close (default: true). Ignored inside an mn modal, whose shell
   * manages focus itself. The Tab trap and Escape are unaffected.
   */
  @Input() autoFocus = true;
  /**
   * Emitted once the user has dismissed the sheet — after the slide-down exit has
   * finished, so the host can remove the sheet from the DOM without cutting the
   * animation short. The host decides what dismissal means (close, run a guard, …).
   */
  @Output() dismiss = new EventEmitter<void>();
  /** Current downward drag offset (px) applied to the sheet while swiping. */
  sheetDragY = 0;
  /** True while the user is actively dragging the grabber (disables the snap transition). */
  isDraggingSheet = false;
  /** True once a dismissal has committed — the sheet glides off-screen via its transition. */
  isDismissing = false;
  /** Used to mark the view after a dismissal or a rejected guard. */
  private readonly cdr = inject(ChangeDetectorRef);
  /** The host element, relocated to `document.body` on init. */
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Writes the drag transform and classes straight to the DOM, outside change detection. */
  private readonly renderer = inject(Renderer2);
  /** True when an mn modal hosts this sheet; its shell then owns Escape and focus. */
  private readonly hostedByModal = inject(MN_IN_MODAL);
  /** The sheet container element, used to measure its height and drive the exit. */
  private readonly containerRef = viewChild<ElementRef<HTMLElement>>('container');
  /** The drag grabber, which carries the move/up listeners while a drag is live. */
  private readonly grabberRef = viewChild<ElementRef<HTMLElement>>('grabber');
  /** Pointer Y where the current drag started. */
  private dragStartY = 0;

  /** The two most recent (y, timestamp) pointer samples, for estimating flick velocity.
   *  `t` uses the event timestamp (monotonic), so no wall-clock is read. */
  private lastSample: { y: number; t: number } | null = null;
  /** The sample before {@link lastSample}. */
  private prevSample: { y: number; t: number } | null = null;

  /** In-flight exit animation, so a swipe-dismiss and a follow-up programmatic
   *  {@link startClosing} share one glide instead of re-triggering it. */
  private exitPromise: Promise<void> | null = null;

  /** The host node once moved to `document.body`, so it is only detached if we moved it. */
  private portalledHost: HTMLElement | null = null;

  /** Blocks scroll gestures aimed at anything behind the sheet, while it is open. */
  private scrollGuard: ((event: Event) => void) | null = null;

  /** The element that had focus when the sheet opened, handed focus back on close. */
  private previousFocus: HTMLElement | null = null;

  /** True once the sheet moved focus into itself, so it only restores what it took. */
  private movedFocus = false;

  /** The element the drag listeners are attached to while a drag is live. */
  private dragTarget: HTMLElement | null = null;

  /** Native `pointermove` listener, attached only while a drag is live. */
  private readonly dragMoveListener = (event: PointerEvent): void => this.onSheetPointerMove(event);

  /** Native `pointerup`/`pointercancel` listener, attached only while a drag is live. */
  private readonly dragEndListener = (): void => this.onSheetPointerUp();

  /** Native document `keydown` listener for Escape and the Tab trap. Not an Angular
   *  listener, so a keystroke that is not ours never runs change detection. */
  private readonly keydownListener = (event: KeyboardEvent): void => this.onDocumentKeydown(event);

  /** Schedules the initial focus move for after the first render, once the opener has
   *  had its chance to place focus itself. */
  constructor() {
    afterNextRender(() => this.focusOnOpen());
  }

  /** Moves the host out to `document.body`, stops the page behind scrolling and starts
   *  listening for Escape and Tab. */
  ngOnInit(): void {
    if (typeof document === 'undefined') return;
    const active = document.activeElement;
    this.previousFocus = active instanceof HTMLElement && active !== document.body ? active : null;
    const host = this.el.nativeElement;
    document.body.appendChild(host);
    this.portalledHost = host;
    this.lockScroll();
    MnBottomSheet.openSheets.push(this);
    document.addEventListener('keydown', this.keydownListener);
  }

  /**
   * Stops pointer scrolling behind the sheet for as long as it is open.
   *
   * Cancels the gesture rather than setting `overflow: hidden` on `document.body`: an
   * app whose scroll container is a layout element (a `<main>`, a drawer body) leaves
   * `body` unscrollable, so locking it there is a no-op and the page still slides about
   * under the sheet. Cancelling `wheel` and `touchmove` before anything acts on them
   * holds regardless of which element does the scrolling.
   *
   * Gestures that begin inside the sheet are let through so its own content still
   * scrolls; `overscroll-behavior: contain` keeps those from chaining out at the ends.
   *
   * Pointer input only. Keys are covered by moving focus into the sheet on open (see
   * {@link focusOnOpen}), so Page Down and the arrows land on the sheet's own content.
   */
  private lockScroll(): void {
    const guard = (event: Event): void => {
      const target = event.target as Node | null;
      const container = this.containerRef()?.nativeElement;
      if (container && target && container.contains(target)) return;
      // Only cancellable events can be stopped; a passive listener elsewhere in the
      // chain would otherwise log a console error for a no-op preventDefault.
      if (event.cancelable) event.preventDefault();
    };
    // Capture phase, so the gesture is cancelled before any scroller sees it.
    document.addEventListener('wheel', guard, { capture: true, passive: false });
    document.addEventListener('touchmove', guard, { capture: true, passive: false });
    this.scrollGuard = guard;
  }

  /** Releases the scroll guard. Idempotent. */
  private unlockScroll(): void {
    if (!this.scrollGuard) return;
    document.removeEventListener('wheel', this.scrollGuard, { capture: true });
    document.removeEventListener('touchmove', this.scrollGuard, { capture: true });
    this.scrollGuard = null;
  }

  /**
   * Detaches the relocated host, drops the key and drag listeners and returns focus.
   *
   * Angular tears a view down by removing the nodes it created from their parent; a
   * host we moved to `body` is no longer among the parent's children, so without
   * this the sheet would outlive the view that declared it.
   */
  ngOnDestroy(): void {
    this.unlockScroll();
    this.detachDragListeners();
    const index = MnBottomSheet.openSheets.indexOf(this);
    if (index >= 0) MnBottomSheet.openSheets.splice(index, 1);
    if (typeof document !== 'undefined') {
      document.removeEventListener('keydown', this.keydownListener);
      this.restoreFocus();
    }
    this.portalledHost?.remove();
    this.portalledHost = null;
  }

  /** Host classes: the base hook plus the dismissing and keyboard-grow states. */
  @HostBinding('class') get hostClasses(): string {
    return (
      `mn-bottom-sheet${this.isDismissing ? ' is-dismissing' : ''}` +
      `${this.growWithKeyboard ? ' grow-with-keyboard' : ''}`
    );
  }

  /** Whether the viewport is currently narrow enough for the sheet to accept a swipe. */
  private get isNarrow(): boolean {
    return typeof window === 'undefined' || window.innerWidth <= MnBottomSheet.SHEET_MAX_WIDTH;
  }

  /** Whether this is the most recently opened sheet still open. */
  private get isTopmost(): boolean {
    const open = MnBottomSheet.openSheets;
    return open[open.length - 1] === this;
  }

  /**
   * Arms a drag from the grabber and only now starts listening for moves and the release,
   * so pointer movement without a drag costs nothing.
   * @param event The pointerdown on the grabber.
   */
  onSheetPointerDown(event: PointerEvent): void {
    if (!this.dismissible || !this.isNarrow) return;
    // Don't hijack drags that begin on an interactive control inside the sheet.
    if ((event.target as HTMLElement).closest('button, input, textarea, select, a')) return;
    this.isDraggingSheet = true;
    this.dragStartY = event.clientY;
    // Seed the velocity window so a fast flick that releases on the first move still measures.
    this.lastSample = { y: event.clientY, t: event.timeStamp };
    this.prevSample = this.lastSample;
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    this.attachDragListeners();
    this.applyDrag();
  }

  /**
   * Follows the finger during a drag, writing the offset straight to the container.
   * @param event The pointermove while dragging.
   */
  onSheetPointerMove(event: PointerEvent): void {
    if (!this.isDraggingSheet) return;
    // Only track downward movement.
    this.sheetDragY = Math.max(0, event.clientY - this.dragStartY);
    this.prevSample = this.lastSample;
    this.lastSample = { y: event.clientY, t: event.timeStamp };
    this.applyDrag();
  }

  /** Ends a drag: dismisses on a long drag or a flick, otherwise springs back. */
  onSheetPointerUp(): void {
    if (!this.isDraggingSheet) return;
    this.isDraggingSheet = false;
    this.detachDragListeners();

    if (this.shouldDismiss()) {
      void this.attemptDismiss();
    } else {
      this.snapBack();
    }
    this.applyDrag();

    this.lastSample = null;
    this.prevSample = null;
  }

  /** Dismisses on a tap on the backdrop (when dismissible). */
  onBackdropClick(): void {
    void this.attemptDismiss();
  }

  /** Listens for the drag's moves and release on the grabber (which holds pointer capture). */
  private attachDragListeners(): void {
    const target = this.grabberRef()?.nativeElement;
    if (!target || this.dragTarget) return;
    target.addEventListener('pointermove', this.dragMoveListener);
    target.addEventListener('pointerup', this.dragEndListener);
    target.addEventListener('pointercancel', this.dragEndListener);
    this.dragTarget = target;
  }

  /** Drops the drag listeners. Idempotent. */
  private detachDragListeners(): void {
    const target = this.dragTarget;
    if (!target) return;
    target.removeEventListener('pointermove', this.dragMoveListener);
    target.removeEventListener('pointerup', this.dragEndListener);
    target.removeEventListener('pointercancel', this.dragEndListener);
    this.dragTarget = null;
  }

  /** Writes the drag offset and the dragging class to the container. */
  private applyDrag(): void {
    const container = this.containerRef()?.nativeElement;
    if (!container) return;
    if (this.sheetDragY) {
      this.renderer.setStyle(container, 'transform', `translateY(${this.sheetDragY}px)`);
    } else {
      this.renderer.removeStyle(container, 'transform');
    }
    if (this.isDraggingSheet) {
      this.renderer.addClass(container, 'sheet-dragging');
    } else {
      this.renderer.removeClass(container, 'sheet-dragging');
    }
  }

  /**
   * Moves focus into the sheet once it has rendered, unless an mn modal hosts it, the
   * opener already put focus inside it, or the focused element is a combobox driving the
   * sheet's content through `aria-controls` (mn-select keeps focus on its trigger and
   * names the active option with `aria-activedescendant`).
   */
  private focusOnOpen(): void {
    if (!this.autoFocus || this.hostedByModal || typeof document === 'undefined') return;
    const container = this.containerRef()?.nativeElement;
    if (!container || this.isDismissing) return;
    const active = document.activeElement;
    if (active && container.contains(active)) return;
    if (active instanceof HTMLElement && this.controlsSheet(active, container)) return;
    container.focus({ preventScroll: true });
    this.movedFocus = true;
  }

  /**
   * Whether an element outside the sheet drives content inside it via `aria-controls`.
   * @param el The focused element.
   * @param container The sheet container.
   * @returns True when one of the ids it controls lives in the sheet.
   */
  private controlsSheet(el: HTMLElement, container: HTMLElement): boolean {
    const ids = el.getAttribute('aria-controls')?.split(/\s+/).filter(Boolean) ?? [];
    return ids.some((id) => {
      const controlled = document.getElementById(id);
      return !!controlled && container.contains(controlled);
    });
  }

  /** Hands focus back to the element focused before the sheet opened, if the sheet took
   *  it and focus has not since moved on elsewhere. */
  private restoreFocus(): void {
    if (!this.movedFocus) return;
    this.movedFocus = false;
    const previous = this.previousFocus;
    this.previousFocus = null;
    if (!previous || !previous.isConnected) return;
    const active = document.activeElement;
    const container = this.containerRef()?.nativeElement;
    const focusIsOurs =
      !active || active === document.body || (!!container && container.contains(active));
    if (focusIsOurs) previous.focus({ preventScroll: true });
  }

  /**
   * Escape and Tab for the topmost sheet, while focus is inside it or lost to `body`.
   * Anything focused elsewhere (a dialog stacked above, a combobox trigger driving the
   * sheet) keeps its own keys.
   * @param event The keydown.
   */
  private onDocumentKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' && event.key !== 'Tab') return;
    if (event.defaultPrevented || !this.isTopmost) return;
    const container = this.containerRef()?.nativeElement;
    if (!container) return;
    const active = document.activeElement;
    const focusLost = !active || active === document.body;
    if (!focusLost && !container.contains(active)) return;

    if (event.key === 'Escape') {
      this.onEscape(event, container);
    } else {
      this.trapTab(event, container, focusLost);
    }
  }

  /**
   * Dismisses through the same guard as a swipe, unless an mn modal hosts the sheet (its
   * shell handles Escape), the sheet is not dismissible or already leaving, or an expanded
   * control inside it (an open dropdown) is about to take the Escape.
   * @param event The Escape keydown.
   * @param container The sheet container.
   */
  private onEscape(event: KeyboardEvent, container: HTMLElement): void {
    if (this.hostedByModal || !this.dismissible || this.isDismissing) return;
    if (container.querySelector('[aria-expanded="true"]')) return;
    event.preventDefault();
    void this.attemptDismiss();
  }

  /**
   * Keeps Tab and Shift+Tab cycling within the sheet.
   * @param event The Tab keydown.
   * @param container The sheet container.
   * @param focusLost Whether focus had fallen back to `body`.
   */
  private trapTab(event: KeyboardEvent, container: HTMLElement, focusLost: boolean): void {
    const focusable = Array.from(
      container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    ).filter((el) => el.getClientRects().length > 0);
    if (focusable.length === 0) {
      event.preventDefault();
      container.focus({ preventScroll: true });
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    const onContainer = focusLost || active === container;
    if (event.shiftKey && (onContainer || active === first)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (onContainer || active === last)) {
      event.preventDefault();
      first.focus();
    }
  }

  /**
   * Plays the slide-down exit and resolves once it has finished. Exposed so a host that
   * dismisses the sheet programmatically (not via a gesture) can await the same exit
   * before tearing the sheet down. Idempotent: a swipe-dismiss already in flight and a
   * subsequent programmatic close share the one glide rather than restarting it.
   */
  startClosing(): Promise<void> {
    return this.playExit();
  }

  /**
   * Runs the optional {@link dismissGuard}, then either commits the dismissal (glide out
   * + emit) or springs the sheet back if the guard rejects. A non-dismissible sheet never
   * gets here from a gesture, but the guard is still short-circuited defensively.
   */
  private async attemptDismiss(): Promise<void> {
    if (!this.dismissible) return;
    if (this.dismissGuard) {
      const allowed = await this.dismissGuard();
      if (!allowed) {
        this.snapBack();
        this.cdr.detectChanges();
        return;
      }
    }
    this.commitDismiss();
  }

  /** Whether the release should dismiss: a long-enough drag OR a fast downward flick. */
  private shouldDismiss(): boolean {
    if (this.sheetDragY > MnBottomSheet.SWIPE_DISMISS_THRESHOLD) {
      return true;
    }
    return (
      this.releaseVelocity() > MnBottomSheet.FLICK_VELOCITY &&
      this.sheetDragY > MnBottomSheet.FLICK_MIN_DISTANCE
    );
  }

  /** Downward release speed (px/ms) from the last two pointer samples; 0 when unusable. */
  private releaseVelocity(): number {
    if (!this.lastSample || !this.prevSample) return 0;
    const dt = this.lastSample.t - this.prevSample.t;
    if (dt <= 0) return 0;
    return (this.lastSample.y - this.prevSample.y) / dt;
  }

  /** Springs the sheet back to its resting position after a drag that didn't dismiss. */
  private snapBack(): void {
    this.sheetDragY = 0;
    this.applyDrag();
  }

  /**
   * Commits a dismissal: glides the sheet the rest of the way off-screen, then emits
   * {@link dismiss} once the exit animation settles. Continuing the gesture (rather than
   * snapping back to 0 first) keeps a swipe feeling like one unbroken motion.
   */
  private commitDismiss(): void {
    void this.playExit().then(() => this.dismiss.emit());
  }

  /** Commits the exit animation exactly once and returns the shared in-flight promise.
   *  Short-circuits under reduced motion and falls back to a timeout if no event fires. */
  private playExit(): Promise<void> {
    if (this.exitPromise) return this.exitPromise;
    this.isDismissing = true;
    this.sheetDragY = window.innerHeight;
    // Applied directly as well: the host binding only refreshes when the parent view is
    // checked, and a dismissal from a native listener (drag release, Escape) schedules none.
    this.renderer.addClass(this.el.nativeElement, 'is-dismissing');
    this.applyDrag();
    this.cdr.detectChanges();
    this.exitPromise = this.awaitExit();
    return this.exitPromise;
  }

  /** Waits for the container's exit transition to end, with a reduced-motion short-circuit
   *  and a fallback timeout so it always resolves. */
  private awaitExit(): Promise<void> {
    return new Promise((resolve) => {
      if (this.prefersReducedMotion()) {
        resolve();
        return;
      }
      const container =
        this.containerRef()?.nativeElement ??
        this.el.nativeElement.querySelector<HTMLElement>('.mn-sheet-container');
      if (!container) {
        resolve();
        return;
      }
      let settled = false;
      const done = (event?: Event): void => {
        // Ignore end events bubbling up from descendant transitions.
        if (event && event.target !== container) return;
        if (settled) return;
        settled = true;
        container.removeEventListener('transitionend', done);
        clearTimeout(fallback);
        resolve();
      };
      container.addEventListener('transitionend', done);
      const fallback = setTimeout(done, MnBottomSheet.CLOSE_FALLBACK_MS);
    });
  }

  /** Whether the user asked the OS for reduced motion. */
  private prefersReducedMotion(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }
}
