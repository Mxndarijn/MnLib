/**
 * Overlay plumbing shared by mn-select, mn-multi-select and mn-dropdown. All three open a panel
 * that is portalled to `document.body`, dismissed by an outside click, Escape, a page scroll or
 * a resize, and watched for its trigger disappearing; on a phone they lock the page behind a
 * sheet. The pieces here are deliberately small and stateless about the component: each one only
 * owns the DOM bookkeeping, and the component keeps deciding what "close" means.
 */
import { DestroyRef, Renderer2 } from '@angular/core';

/** What the open-time global listeners call back into. */
export type MnOverlayListenerHandlers = {
  /** A click anywhere in the document. */
  click: (event: Event) => void;
  /** Escape pressed anywhere in the document (no modifier keys, like `keydown.escape`). */
  escape: (event: KeyboardEvent) => void;
  /** The window scrolled or resized. */
  scrollOrResize: (event: Event) => void;
};

/**
 * The document click, document Escape, window scroll and window resize listeners an open panel
 * needs, installed only while it is open.
 *
 * They used to be `@HostListener`s, alive for the component's whole life. In a zoneless app every
 * template or host listener marks its view dirty and schedules an application tick, so every click
 * and scroll anywhere on a page ticked the app once per select on it, open or not. Registered
 * through `Renderer2.listen` instead, they keep the exact event semantics (`keydown.escape` still
 * goes through Angular's key-event plugin) but schedule nothing on their own: the handlers mark the
 * view themselves when they change something, which `close()` already does.
 */
export class MnOverlayListeners {
  /** The unlisten functions of the installed listeners; empty while detached. */
  private unlisteners: (() => void)[] = [];

  /**
   * @param renderer - The component's renderer, used to register and remove the listeners.
   * @param handlers - What each listener calls.
   * @param destroyRef - When given, the listeners are removed when it is destroyed.
   */
  constructor(
    private readonly renderer: Renderer2,
    private readonly handlers: MnOverlayListenerHandlers,
    destroyRef?: DestroyRef,
  ) {
    destroyRef?.onDestroy(() => this.detach());
  }

  /** Whether the listeners are currently installed. */
  get attached(): boolean {
    return this.unlisteners.length > 0;
  }

  /** Installs the listeners. Idempotent: a second call while attached does nothing. */
  attach(): void {
    if (this.attached) return;
    this.unlisteners = [
      this.renderer.listen('document', 'click', (event: Event) => this.handlers.click(event)),
      this.renderer.listen('document', 'keydown.escape', (event: KeyboardEvent) =>
        this.handlers.escape(event),
      ),
      this.renderer.listen('window', 'scroll', (event: Event) =>
        this.handlers.scrollOrResize(event),
      ),
      this.renderer.listen('window', 'resize', (event: Event) =>
        this.handlers.scrollOrResize(event),
      ),
    ];
  }

  /** Removes the listeners. Idempotent. */
  detach(): void {
    const unlisteners = this.unlisteners;
    this.unlisteners = [];
    for (const unlisten of unlisteners) unlisten();
  }
}

/**
 * Watches the trigger of an open anchored panel: an `IntersectionObserver` reports the trigger
 * no longer being visible (an ancestor hid it with `display: none`, a wizard step or tab switched
 * away), and a capture-phase `scroll` listener on the document reports any ancestor scroller
 * moving under the panel, which `window:scroll` never sees. Scrolls inside the panel itself (its
 * own option list) are ignored.
 */
export class MnTriggerWatcher {
  /** The observer on the trigger, while watching. */
  private visibilityObserver: IntersectionObserver | null = null;
  /** The capture-phase scroll listener, while watching. */
  private scrollCapture: ((event: Event) => void) | null = null;

  /**
   * Starts watching, replacing any earlier watch.
   * @param trigger - The trigger element; without one only the scroll listener is installed.
   * @param panel - Returns the panel whose own scrolls are ignored, or null when there is none.
   * @param onLost - Called when the trigger is hidden or something under the panel scrolls.
   *   Runs outside Angular's template listeners, so it must mark the view itself.
   */
  start(
    trigger: HTMLElement | null | undefined,
    panel: () => HTMLElement | null,
    onLost: () => void,
  ): void {
    this.stop();

    if (trigger && typeof IntersectionObserver !== 'undefined') {
      this.visibilityObserver = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => !entry.isIntersecting)) return;
        onLost();
      });
      this.visibilityObserver.observe(trigger);
    }

    this.scrollCapture = (event: Event) => {
      const target = event.target as Node | null;
      const panelEl = panel();
      if (target && panelEl && (panelEl === target || panelEl.contains(target))) {
        return;
      }
      onLost();
    };
    document.addEventListener('scroll', this.scrollCapture, true);
  }

  /** Stops watching. Idempotent. */
  stop(): void {
    this.visibilityObserver?.disconnect();
    this.visibilityObserver = null;
    if (this.scrollCapture) {
      document.removeEventListener('scroll', this.scrollCapture, true);
      this.scrollCapture = null;
    }
  }
}

/**
 * Freezes the page behind an open sheet. The previous inline `overflow` is captured and restored
 * verbatim, so a surrounding modal that set its own lock is left intact.
 */
export class MnBodyScrollLock {
  /** `document.body`'s inline `overflow` before the lock, or null while unlocked. */
  private previousOverflow: string | null = null;

  /** @param renderer - The component's renderer, used to write the body style. */
  constructor(private readonly renderer: Renderer2) {}

  /** Locks the body scroll. Idempotent. */
  lock(): void {
    if (this.previousOverflow !== null) return;
    this.previousOverflow = document.body.style.overflow;
    this.renderer.setStyle(document.body, 'overflow', 'hidden');
  }

  /** Restores the pre-lock `overflow`. Idempotent. */
  unlock(): void {
    if (this.previousOverflow === null) return;
    if (this.previousOverflow) {
      this.renderer.setStyle(document.body, 'overflow', this.previousOverflow);
    } else {
      this.renderer.removeStyle(document.body, 'overflow');
    }
    this.previousOverflow = null;
  }
}

/**
 * Moves an overlay element to `document.body` when it appears, and detaches it when its query
 * clears. Appending to the body root makes the element immune to ancestor
 * `transform`/`filter`/`will-change`, so `position: fixed` anchors to the viewport; without this
 * the panel lands mid-screen (and breaks outright on iOS).
 *
 * Idempotent and safe to call with `null`.
 * @param renderer - The component's renderer.
 * @param el - The element now rendered, or null when the query cleared.
 * @param current - The element portalled earlier, if any.
 * @returns The element now portalled, for the caller to store.
 */
export function portalToBody(
  renderer: Renderer2,
  el: HTMLElement | null,
  current: HTMLElement | null,
): HTMLElement | null {
  if (el) {
    if (current === el) return current;
    renderer.appendChild(document.body, el);
    return el;
  }
  if (current) {
    // Angular's view teardown may already have removed it; only detach if still attached.
    const parent = current.parentNode;
    if (parent) {
      renderer.removeChild(parent, current);
    }
  }
  return null;
}
