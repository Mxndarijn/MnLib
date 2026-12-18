import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  DoCheck,
  ElementRef,
  EventEmitter,
  inject,
  Input,
  isSignal,
  OnDestroy,
  Output,
  signal,
  ViewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { LucideDynamicIcon } from '@lucide/angular';
import * as lucide from 'lucide';
import { lucideIcons, MnTranslatePipe } from 'mn-angular-lib/core';
import { MnCollectionState } from 'mn-angular-lib/collection';
import { MnTabDataSource, MnTabItem } from './mn-tab.types';
import { CommonModule } from '@angular/common';
import { MnBadge } from 'mn-angular-lib/button';
import { MnSkeleton } from 'mn-angular-lib/button';

/** Lucide icons this file renders. */
const ICONS = lucideIcons({ ChevronLeft: lucide.ChevronLeft, ChevronRight: lucide.ChevronRight });

/** Share of the visible width one chevron press scrolls, so the last tab in view stays as an anchor. */
const CHEVRON_SCROLL_RATIO = 0.75;

/** Fallback number of skeleton tabs when no items are known and no count is given. */
const DEFAULT_SKELETON_TAB_COUNT = 3;

/** Query parameter the active tab is mirrored in unless the data source names another. */
const DEFAULT_TAB_URL_PARAM = 'tab';

/** Key used for a label that slugs to nothing (e.g. punctuation only). */
const FALLBACK_TAB_URL_KEY = 'tab';

/**
 * Slugs a tab label into the value it takes in the URL: the last segment of a
 * translation key, kebab-cased. `matches.hub.tab.entrants` → `entrants`,
 * `members.tabMembers` → `tab-members`.
 * @param label - The tab's label or translation key.
 */
function tabUrlKey(label: string): string {
  const segment = label.split('.').pop() ?? label;
  const slug = segment
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return slug || FALLBACK_TAB_URL_KEY;
}

/**
 * Tab component that renders a horizontal tab bar.
 * Supports translation keys for labels via MnTranslatePipe.
 *
 * The active tab is mirrored in the URL query string by default, so a reload,
 * a back button or a shared link lands on the same tab; see
 * {@link MnTabDataSource.urlParam} to rename that parameter or switch it off.
 */
@Component({
  selector: 'mn-tab',
  standalone: true,
  imports: [MnTranslatePipe, CommonModule, MnBadge, MnSkeleton, LucideDynamicIcon],
  templateUrl: './mn-tab.component.html',
  // Hide the host rather than drop the template: an empty host would still take a gap slot
  // in the page's flex column, and the view children (resize observer, indicator) must stay
  // in place for when a second tab arrives.
  host: { '[style.display]': "isHidden ? 'none' : null" },
})
export class MnTabComponent implements DoCheck, AfterViewInit, OnDestroy {
  /**
   * Router the active tab is written to. Optional: a tab bar used outside a
   * routed application still works, it just has no URL to mirror into.
   */
  private readonly router = inject(Router, { optional: true });

  /** Route the tab value is read back from; absent for the same reason as {@link router}. */
  private readonly route = inject(ActivatedRoute, { optional: true });

  /**
   * Marks the view whenever {@link currentActive} moves. The selection changes from three
   * places Angular does not notice under OnPush: the query-parameter subscription, the
   * {@link ngDoCheck} re-resolve, and a stale item being dropped — only a click arrives
   * through a listener that dirties the view by itself.
   */
  private readonly cdr = inject(ChangeDetectorRef);

  /** Watches the URL so a deep link, a back button or an in-app link moves the tab bar. */
  private readonly queryParamsSub?: Subscription;

  /**
   * URL keys of the current items, memoised on the items array so a slug is
   * computed once per tab set rather than on every change-detection pass.
   */
  private urlKeyCache?: { items: MnTabItem[]; keys: string[] };

  /** URL key of {@link currentActive}, so a rebuilt tab set can be recognised as the same tab. */
  private currentKey?: string;

  /**
   * Key of a selection whose URL write has not landed yet. Navigation is
   * asynchronous, so a consumer that rebuilds its tabs in response to the click
   * can be resolved against a URL that still names the previous tab; until the
   * write completes, this is the truth about what the user picked.
   */
  private pendingKey?: string;

  /** Set on destroy so a deferred restore can't announce a tab nobody is showing. */
  private destroyed = false;

  /** The horizontally-scrolling wrapper the edge fade is painted onto. */
  @ViewChild('scrollContainer') private scrollContainer?: ElementRef<HTMLElement>;

  /** The tab row; queried for the active tab so the indicator can measure it. */
  @ViewChild('tabList') private tabList?: ElementRef<HTMLElement>;

  /** The shared underline that slides to the active tab. */
  @ViewChild('indicator') private indicator?: ElementRef<HTMLElement>;

  /** Pending indicator remeasure, cancelled on destroy so a post-destroy frame can't read a detached ref. */
  private indicatorFrame?: number;

  /**
   * True while a click-initiated slide is animating. The active tab's
   * `font-bold` widens the row, which fires {@link resizeObserver}; without
   * this guard the observer's snap ({@link updateIndicator} with `animate:
   * false`) would land the indicator at its target the same frame the slide
   * starts, so the transition never paints. Set synchronously in
   * {@link setActive} — before the frame runs — so the guard doesn't depend on
   * rAF-vs-ResizeObserver callback ordering.
   */
  private sliding = false;

  /** Clears {@link sliding} after the slide finishes; re-armed per click, cancelled on destroy. */
  private slidingTimer?: number;

  /** Slide duration in ms; matches the indicator's `duration-300` transition. */
  private static readonly SLIDE_MS = 300;

  /** How far the fade reaches in from each overflowing edge. */
  private static readonly FADE = '2rem';
  /** Data source containing tab items and default active index. */
  @Input() dataSource!: MnTabDataSource;

  /**
   * Whether to enable horizontal scrolling when items overflow.
   * When true, tabs scroll horizontally instead of overflowing their container.
   *
   * Defaults to `true`: the tab bar never wraps (`flex-nowrap`), so without
   * scrolling an overflowing bar would clip its last tabs or push the page width
   * on narrow screens. When the tabs already fit, `overflow-x-auto` is a no-op,
   * so this default only ever changes behaviour for the overflow case it fixes.
   */
  @Input() scrollable = true;

  /**
   * Whether tabs should stretch to fill the available width.
   * Defaults to false, so tabs only take as much space as their content.
   */
  @Input() justified = false;

  /** Icons rendered by the template. */
  protected readonly icons = ICONS;

  /**
   * Whether tabs are scrolled out of view past the start edge, which shows the start chevron.
   * A signal, so a write from the scroll handler or the resize observer marks the view by itself.
   */
  readonly canScrollStart = signal(false);

  /** Whether tabs are hidden past the end edge, which shows the end chevron. */
  readonly canScrollEnd = signal(false);

  /** Emits the newly activated tab item whenever the active tab changes. */
  @Output() activeChange = new EventEmitter<MnTabItem>();

  /** The currently active tab item. */
  currentActive?: MnTabItem;

  /**
   * Watches the wrapper, the tab row and every tab (or skeleton tab) in it, so the fade and the
   * indicator re-evaluate on a viewport change, a relabelled tab or a badge appearing. The row
   * itself keeps its parent's width while its tabs overflow inside it, so only the tabs' own boxes
   * reveal a change to the scrollable extent.
   */
  private resizeObserver?: ResizeObserver;

  /**
   * Watches the tab row's children, so a tab that is added or removed (permission-gated tabs,
   * skeleton → loaded) is observed by {@link resizeObserver} and re-evaluates the fade. Replaces a
   * per-check `scrollWidth` read that forced a reflow on every application tick.
   */
  private mutationObserver?: MutationObserver;

  /**
   * Whether the tab bar is loading and should render skeleton tabs, from
   * {@link MnTabDataSource.state}.
   */
  get isLoadingState(): boolean {
    return this.dataSource.state === MnCollectionState.LOADING;
  }

  /**
   * Whether the bar is hidden because it would show fewer than two tabs
   * ({@link MnTabDataSource.hideSingleTab}). While loading, the skeleton count decides, so a
   * set known to hold one tab never flashes a placeholder bar.
   */
  get isHidden(): boolean {
    if (!this.dataSource || this.dataSource.hideSingleTab === false) return false;
    const count = this.isLoadingState ? this.skeletonTabs.length : this.dataSource.items.length;
    return count < 2;
  }

  /**
   * Index array sizing the loading skeleton: `skeletonCount` when provided,
   * otherwise the number of known items, falling back to a default when none.
   */
  get skeletonTabs(): number[] {
    const count =
      this.dataSource.skeletonCount ?? (this.dataSource.items.length || DEFAULT_SKELETON_TAB_COUNT);
    return Array.from({ length: count }, (_, index) => index);
  }

  constructor() {
    // The URL is a second source of truth for the selection: a deep link, an
    // in-app link into another tab of the page already on screen, or the back
    // button all change it without a click landing on this component.
    this.queryParamsSub = this.route?.queryParamMap.subscribe((params) => {
      const param = this.urlParam();
      if (param) this.activateUrlKey(params.get(param));
    });
  }

  /**
   * Re-resolves the active tab on every change-detection pass.
   *
   * The data source is often populated or rebuilt asynchronously (tabs that
   * depend on fetched data or permissions). Resolving the active tab only once
   * at init would leave {@link currentActive} pointing at a stale item — the
   * tab bar would then highlight nothing and swallow the first click — so the
   * selection is kept in sync with whatever the data source currently holds.
   */
  ngDoCheck(): void {
    this.syncActiveTab();
  }

  /**
   * Starts watching the scroll wrapper so the edge fade stays honest. A scroll
   * moves the fade to whichever side now hides tabs; a resize (viewport change),
   * a change to a tab's width (relabelled, badge count) or a tab added or removed
   * (tabs arriving late, skeleton → loaded) re-checks whether either edge
   * overflows at all. Layout is only read when one of those observers fires,
   * never on a plain change-detection pass.
   */
  ngAfterViewInit(): void {
    const el = this.scrollContainer?.nativeElement;
    if (!el) return;
    const resizeObserver = new ResizeObserver(() => {
      this.updateEdgeFades();
      // Tabs may have reflowed (viewport change, justified widths); snap the
      // indicator to the new geometry — animating a resize tick reads as jank.
      // But skip the snap mid-slide: a click's own `font-bold` resizes the row
      // and fires this observer, and snapping there kills the slide it triggered.
      if (!this.sliding) this.updateIndicator(false);
    });
    this.resizeObserver = resizeObserver;
    resizeObserver.observe(el);
    const list = this.tabList?.nativeElement;
    if (list) {
      resizeObserver.observe(list);
      this.observeTabs(list);
      this.mutationObserver = new MutationObserver((records) => {
        for (const record of records) {
          record.removedNodes.forEach((node) => {
            if (node instanceof Element) resizeObserver.unobserve(node);
          });
        }
        // Newly observed tabs report their first size on the next frame, which re-runs the fade
        // and the indicator; a removal alone reports nothing, so evaluate the fade now as well.
        this.observeTabs(list);
        this.updateEdgeFades();
      });
      this.mutationObserver.observe(list, { childList: true });
    }
    this.updateEdgeFades();
    // Place the indicator on the default tab without a slide-in from zero.
    this.updateIndicator(false);
  }

  /**
   * Hands every element child of the tab row except the sliding indicator to
   * {@link resizeObserver}. Observing an element twice is a no-op, so this is safe to call after
   * every mutation. The indicator is skipped: its width animates on every slide, and reacting to
   * those frames would snap the slide it belongs to.
   * @param list - The tab row element.
   */
  private observeTabs(list: HTMLElement): void {
    const indicator = this.indicator?.nativeElement;
    for (const child of Array.from(list.children)) {
      if (child !== indicator) this.resizeObserver?.observe(child);
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.queryParamsSub?.unsubscribe();
    this.resizeObserver?.disconnect();
    this.mutationObserver?.disconnect();
    if (this.indicatorFrame !== undefined) cancelAnimationFrame(this.indicatorFrame);
    if (this.slidingTimer !== undefined) clearTimeout(this.slidingTimer);
  }

  /**
   * Paints a fade over whichever edge has tabs scrolled out of view — a soft
   * dissolve that reads as "more this way", the affordance a hidden scrollbar
   * otherwise costs us. Uses a mask (content → transparent) rather than a
   * background-coloured overlay, so it needs no knowledge of the theme.
   *
   * The fade alone only reads as "more" when it dissolves a tab cut off
   * mid-label. When a tab boundary lands exactly on the edge it merely softens
   * a complete label and the hidden tabs go unnoticed, so the same overflow
   * also shows a chevron in the faded strip ({@link canScrollStart},
   * {@link canScrollEnd}).
   */
  updateEdgeFades(): void {
    const el = this.scrollContainer?.nativeElement;
    if (!el) return;
    const fadeStart = el.scrollLeft > 1;
    const fadeEnd = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    this.canScrollStart.set(this.scrollable && fadeStart);
    this.canScrollEnd.set(this.scrollable && fadeEnd);
    const f = MnTabComponent.FADE;
    let mask = '';
    if (this.scrollable && fadeStart && fadeEnd) {
      mask = `linear-gradient(to right, transparent 0, #000 ${f}, #000 calc(100% - ${f}), transparent 100%)`;
    } else if (this.scrollable && fadeStart) {
      mask = `linear-gradient(to right, transparent 0, #000 ${f}, #000 100%)`;
    } else if (this.scrollable && fadeEnd) {
      mask = `linear-gradient(to right, #000 0, #000 calc(100% - ${f}), transparent 100%)`;
    }
    el.style.maskImage = mask;
    el.style.setProperty('-webkit-mask-image', mask);
  }

  /**
   * Scrolls the bar by most of its visible width towards one edge, from a chevron press. The
   * scroll event that follows moves the fade and hides the chevron whose edge has been reached.
   * Jumps instead of gliding for a user who asked for reduced motion.
   * @param direction - -1 towards the start, 1 towards the end.
   */
  scrollTabs(direction: -1 | 1): void {
    const el = this.scrollContainer?.nativeElement;
    if (!el) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({
      left: direction * el.clientWidth * CHEVRON_SCROLL_RATIO,
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  }

  /**
   * Sets the given tab item as active, invoking deactivate/activate callbacks,
   * and records the selection in the URL so it survives a reload or a share.
   * @param item - The tab item to activate.
   */
  setActive(item: MnTabItem): void {
    if (this.currentActive === item) {
      return;
    }
    this.activate(item);
    this.writeUrl(item);
  }

  /**
   * Whether a tab is the bar's single Tab stop: the active tab, or the first tab while none is
   * active yet. Every other tab is reached with the arrow keys, so Tab leaves the bar in one press.
   * @param item - The tab to check.
   * @returns True for the one tab that keeps `tabindex="0"`.
   */
  isTabStop(item: MnTabItem): boolean {
    return this.currentActive ? this.currentActive === item : this.dataSource?.items[0] === item;
  }

  /**
   * Keyboard handling on a tab. Left and Right move to the previous or next tab and wrap at the
   * ends, Home and End jump to the first and last; the tab moved to is activated at once
   * (automatic activation) and receives focus. Enter and Space activate the focused tab, handled
   * on keydown so Space does not scroll the page first. Other keys are left alone.
   * @param event - The keydown on a tab.
   * @param item - The tab the key was pressed on.
   */
  onTabKeydown(event: KeyboardEvent, item: MnTabItem): void {
    const items = this.dataSource?.items ?? [];
    const index = items.indexOf(item);
    if (index < 0) return;

    let target: number;
    switch (event.key) {
      case 'ArrowRight':
        target = (index + 1) % items.length;
        break;
      case 'ArrowLeft':
        target = (index - 1 + items.length) % items.length;
        break;
      case 'Home':
        target = 0;
        break;
      case 'End':
        target = items.length - 1;
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        this.setActive(item);
        return;
      default:
        return;
    }

    event.preventDefault();
    this.setActive(items[target]);
    this.focusTab(target);
  }

  /**
   * Moves focus to the tab at `index` and scrolls it into view inside a scrollable bar. Focusing
   * works before change detection has moved `tabindex="0"` onto it, because a script may focus an
   * element with `tabindex="-1"`.
   * @param index - Position of the tab in the data source's items.
   */
  private focusTab(index: number): void {
    const tabs = this.tabList?.nativeElement.querySelectorAll<HTMLElement>('[role="tab"]');
    const tab = tabs?.[index];
    if (!tab) return;
    tab.focus();
    tab.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  /**
   * Moves the selection to `item` and tells the consumer about it: the
   * deactivate/activate/emit sequence a click produces, shared by the click
   * path and the URL-driven ones (deep link, back button), which owe the
   * consumer the same notifications.
   * @param item - The tab item to activate.
   */
  private activate(item: MnTabItem): void {
    this.currentActive?.onDeactivate?.();
    item.onClick?.();
    this.select(item);
    this.activeChange.emit(item);
    // Slide the underline to the new tab. Measure on the next frame, after
    // change detection has applied the active tab's `font-bold` (which widens
    // it) so the indicator lands on the final, bolded geometry. Guard the slide
    // against the resize snap the same `font-bold` triggers (see {@link sliding}).
    this.beginSlide();
    this.scheduleIndicator(true);
  }

  /**
   * Marks a click-driven slide as in progress and schedules the guard to lift
   * once the transition has finished. A timeout (not `transitionend`) so the
   * flag still clears under `motion-reduce`, where no transition event fires.
   */
  private beginSlide(): void {
    this.sliding = true;
    if (this.slidingTimer !== undefined) clearTimeout(this.slidingTimer);
    this.slidingTimer = setTimeout(() => {
      this.slidingTimer = undefined;
      this.sliding = false;
    }, MnTabComponent.SLIDE_MS) as unknown as number;
  }

  /**
   * Moves the shared underline to the active tab. When `animate` is false the
   * move is snapped (no slide) by disabling the transition for one reflow —
   * used on init, async selection and resize, where a slide would read as jank.
   * @param animate - Whether the move should slide (true) or snap (false).
   */
  private updateIndicator(animate: boolean): void {
    const bar = this.indicator?.nativeElement;
    const list = this.tabList?.nativeElement;
    if (!bar || !list) return;
    const active = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!active) {
      bar.style.opacity = '0';
      return;
    }
    if (!animate) bar.style.transition = 'none';
    bar.style.opacity = '1';
    bar.style.width = `${active.offsetWidth}px`;
    bar.style.transform = `translateX(${active.offsetLeft}px)`;
    if (!animate) {
      // Force a reflow so the snapped values apply before the transition is
      // restored, then hand animation back to the CSS class.
      void bar.offsetWidth;
      bar.style.transition = '';
    }
    this.revealActiveTab(active);
  }

  /**
   * Scrolls the strip so the active tab is fully in view, clear of the 2rem edge the fade and
   * the scroll chevron cover. Only keyboard focus used to scroll, so a deep link to a tab past
   * the fold ("?tab=results" on a phone) opened with the strip at its start and the selected
   * tab out of sight. Sets scrollLeft on the strip itself rather than calling scrollIntoView,
   * which would scroll the page too.
   * @param active - The selected tab element.
   */
  private revealActiveTab(active: HTMLElement): void {
    const box = this.scrollContainer?.nativeElement;
    if (!this.scrollable || !box || box.scrollWidth <= box.clientWidth) return;
    const edge = 32;
    const boxRect = box.getBoundingClientRect();
    const tabRect = active.getBoundingClientRect();
    if (tabRect.left < boxRect.left + edge) {
      box.scrollLeft -= boxRect.left + edge - tabRect.left;
    } else if (tabRect.right > boxRect.right - edge) {
      box.scrollLeft += tabRect.right - (boxRect.right - edge);
    }
    this.updateEdgeFades();
  }

  /**
   * Remeasures the indicator on the next animation frame, so the read happens
   * after layout reflects the latest active-tab classes. Coalesces bursts and
   * is cancellable on destroy.
   * @param animate - Whether the resulting move should slide.
   */
  private scheduleIndicator(animate: boolean): void {
    if (this.indicatorFrame !== undefined) cancelAnimationFrame(this.indicatorFrame);
    this.indicatorFrame = requestAnimationFrame(() => {
      this.indicatorFrame = undefined;
      this.updateIndicator(animate);
    });
  }

  /**
   * Returns the resolved badge value for a tab item, supporting both plain numbers and Signal<number>.
   * @param item - The tab item whose badge to resolve.
   */
  getBadge(item: MnTabItem): number | undefined {
    if (isSignal(item.badge)) return item.badge();
    return item.badge;
  }

  /**
   * Ensures {@link currentActive} references a tab that still exists in the data
   * source, preferring the tab named in the URL and falling back to the
   * configured default tab when the current selection is missing or stale
   * (e.g. after the items array is replaced).
   */
  private syncActiveTab(): void {
    const items = this.dataSource?.items;
    if (!items || items.length === 0) {
      if (this.currentActive !== undefined) {
        this.currentActive = undefined;
        this.currentKey = undefined;
        this.cdr.markForCheck();
        this.scheduleIndicator(false);
      }
      return;
    }
    if (this.currentActive && items.includes(this.currentActive)) {
      return;
    }
    const defaultIndex = this.dataSource.defaultActive;
    const index = defaultIndex >= 0 && defaultIndex < items.length ? defaultIndex : 0;
    const fallback = items[index];
    const restored = this.itemFromUrl(items);
    const previousKey = this.currentKey;
    this.select(restored ?? fallback);
    // Selection resolved from data (not a user click): snap, don't slide.
    this.scheduleIndicator(false);
    if (restored && restored !== fallback && this.currentKey !== previousKey) {
      // The URL asks for a tab the consumer has not rendered, so this selection
      // has to be announced like a click's would be — but only the first time,
      // or a consumer that rebuilds its items array would re-run the tab's
      // callbacks on every rebuild. Deferred out of the change-detection pass
      // that resolved it: the consumer will flip its own state in response, and
      // doing that mid-pass writes to bindings that have already been checked.
      queueMicrotask(() => this.announceRestored(restored));
    }
  }

  /**
   * Records `item` as the selection, remembering its URL key so the same tab is
   * recognised after the consumer rebuilds the items array.
   * @param item - The newly selected tab.
   */
  private select(item: MnTabItem): void {
    const items = this.dataSource.items;
    this.currentActive = item;
    this.currentKey = this.urlKeys(items)[items.indexOf(item)];
    this.cdr.markForCheck();
  }

  /**
   * Runs the restored tab's callbacks a change-detection pass later, unless the
   * selection moved on in the meantime (a click, or another tab set arriving).
   * @param item - The tab restored from the URL.
   */
  private announceRestored(item: MnTabItem): void {
    if (this.destroyed || this.currentActive !== item) return;
    item.onClick?.();
    this.activeChange.emit(item);
  }

  /**
   * Activates the tab a URL value names, when it is not the tab already on
   * screen. Values naming no known tab are ignored: another tab bar on the page
   * may own that parameter, and a stale link should leave the default standing.
   * @param key - The value read from the query parameter, if any.
   */
  private activateUrlKey(key: string | null): void {
    const items = this.dataSource?.items;
    if (!key || !items?.length) return;
    const item = items[this.urlKeys(items).indexOf(key)];
    if (!item || item === this.currentActive) return;
    this.activate(item);
  }

  /**
   * The query parameter this tab bar mirrors into, or undefined when there is
   * nothing to mirror into (no router) or the consumer switched it off.
   */
  private urlParam(): string | undefined {
    if (!this.router || !this.route) return undefined;
    const param = this.dataSource?.urlParam ?? DEFAULT_TAB_URL_PARAM;
    return param === false || param === '' ? undefined : param;
  }

  /**
   * The tab the current URL asks for, if it names one of `items`.
   * @param items - The tab set to resolve the URL value against.
   */
  private itemFromUrl(items: MnTabItem[]): MnTabItem | undefined {
    const param = this.urlParam();
    if (!param) return undefined;
    const key = this.pendingKey ?? this.route?.snapshot.queryParamMap.get(param);
    if (!key) return undefined;
    const index = this.urlKeys(items).indexOf(key);
    return index === -1 ? undefined : items[index];
  }

  /**
   * Records the active tab in the query string, replacing the current history
   * entry: switching tabs is not a navigation to walk back through, and back
   * should leave the page rather than retrace its tabs.
   * @param item - The tab that just became active.
   */
  private writeUrl(item: MnTabItem): void {
    const param = this.urlParam();
    if (!param || !this.router) return;
    const items = this.dataSource.items;
    const key = this.urlKeys(items)[items.indexOf(item)];
    if (!key) return;
    this.pendingKey = key;
    // No path commands and no `relativeTo`, so only the query string changes.
    // That holds wherever the tab bar sits, including a modal body, which has
    // no route of its own to be relative to.
    void this.router
      .navigate([], {
        queryParams: { [param]: key },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      })
      .catch(() => undefined)
      .then(() => {
        // Only clear our own write; a later click already owns the pending key.
        if (this.pendingKey === key) this.pendingKey = undefined;
      });
  }

  /**
   * The URL key of every tab, in item order: the item's `id`, else a slug of
   * its label. Repeats are numbered so each tab still round-trips through the
   * URL; give such tabs an explicit `id` to choose the value yourself.
   * @param items - The tab set to key.
   */
  private urlKeys(items: MnTabItem[]): string[] {
    if (this.urlKeyCache?.items === items) return this.urlKeyCache.keys;
    const used = new Map<string, number>();
    const keys = items.map((item) => {
      const base = item.id ?? tabUrlKey(item.label);
      const taken = used.get(base) ?? 0;
      used.set(base, taken + 1);
      return taken === 0 ? base : `${base}-${taken + 1}`;
    });
    this.urlKeyCache = { items, keys };
    return keys;
  }
}
