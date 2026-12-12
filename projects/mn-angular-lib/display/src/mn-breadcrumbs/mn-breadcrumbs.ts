import { Component, computed, EventEmitter, inject, input, Output } from '@angular/core';
import { LucideDynamicIcon } from '@lucide/angular';
import { MnLanguageService, MnTranslatePipe } from 'mn-angular-lib/core';
import { MnBreadcrumbItem, MnBreadcrumbsData } from './mn-breadcrumbsTypes';
import { mnBreadcrumbsVariants } from './mn-breadcrumbsVariants';
import * as lucide from 'lucide';
import { lucideIcons } from 'mn-angular-lib/core';

/** Lucide icons this file renders. */
const ICONS = lucideIcons({ ChevronLeft: lucide.ChevronLeft, ChevronRight: lucide.ChevronRight });

/**
 * A flexible breadcrumb trail.
 *
 * Given crumbs it renders a linkable trail (`root › … › current`) where the last
 * crumb is the current page and is never a link. Given no crumbs it degrades to
 * a single "Back" control — the two are mutually exclusive.
 *
 * The one thing a width decides is how much of the trail shows: below `sm` the
 * crumbs give way to the parent crumb alone, drawn as a back control, unless
 * `data.collapse` is `'never'`. That measures nothing — both renderings sit in
 * the DOM and a Tailwind breakpoint hides one — and there is deliberately no
 * scroll machinery: on a phone a hierarchy is a way up rather than a map, and a
 * trail that scrolls sideways buries the one link anybody reaches for.
 *
 * Navigation stays router- and history-agnostic where possible: a crumb (or the
 * Back control) with an `href` renders a plain `<a>` and navigates natively;
 * otherwise clicks emit outputs for the app to handle. Only the Back fallback
 * with no `href` reaches for `history.back()`.
 */
@Component({
  selector: 'mn-breadcrumbs',
  standalone: true,
  imports: [MnTranslatePipe, LucideDynamicIcon],
  templateUrl: './mn-breadcrumbs.html',
})
export class MnBreadcrumbs {
  /** Lucide icons the template renders. */
  protected readonly icons = ICONS;

  /** Trail crumbs and Back-fallback configuration. */
  readonly data = input<MnBreadcrumbsData>({ items: [] });

  /** Emits the crumb that was clicked (non-current crumbs only). */
  @Output() crumbClick = new EventEmitter<MnBreadcrumbItem>();

  /** Emits when the fallback "Back" control is activated. */
  @Output() back = new EventEmitter<void>();

  /** Conventional key an app defines to translate the Back control's label. */
  private static readonly BACK_LABEL_KEY = 'mnBreadcrumbs.back';
  /** Conventional key an app defines to name the navigation landmark. */
  private static readonly NAV_LABEL_KEY = 'mnBreadcrumbs.label';
  /** Resolves this component's own labels against the app's bundle. */
  private readonly lang = inject(MnLanguageService);

  /** Whether the parent crumb replaces the trail below `sm`. */
  private readonly collapses = computed(
    () => this.data().collapse !== 'never' && (this.data().items?.length ?? 0) > 1,
  );

  /**
   * Resolved class strings of every slot, recomputed only when the size or the collapse mode
   * changes rather than on every change-detection pass, so tailwind-variants runs once per
   * configuration.
   */
  protected readonly classes = computed(() => {
    const styles = mnBreadcrumbsVariants({
      size: this.data().size,
      collapsible: this.collapses(),
    });
    return {
      root: styles.root(),
      list: styles.list(),
      link: styles.link(),
      current: styles.current(),
      separator: styles.separator(),
      back: styles.back(),
      collapsed: styles.collapsed(),
    };
  });

  /** Whether the parent crumb replaces the trail below `sm`. */
  get collapsesToParent(): boolean {
    return this.collapses();
  }

  /**
   * The crumb one level above the current page, or `null` when the trail stays
   * whole: a single crumb has nowhere to go up to, and `'never'` asks for every
   * crumb at every width.
   */
  get parentCrumb(): MnBreadcrumbItem | null {
    if (!this.collapsesToParent) {
      return null;
    }
    const items = this.data().items;
    return items[items.length - 2];
  }

  /**
   * Accessible name of the `<nav>` landmark.
   *
   * A landmark's name is announced verbatim, so leaving it as a hardcoded English
   * "Breadcrumb" put one English word into every page of a translated app — in the
   * one place only screen-reader users hear.
   */
  get navLabel(): string {
    return this.lang.translateIfPresent(MnBreadcrumbs.NAV_LABEL_KEY) ?? 'Breadcrumb';
  }

  /** Whether a linkable trail should render (vs the Back fallback). */
  get hasTrail(): boolean {
    return (this.data().items?.length ?? 0) > 0;
  }

  /**
   * Text of the Back control, already translated.
   *
   * `data.backLabel` is a key (or a literal, which `translate` passes through
   * unchanged). Without one this falls back to the conventional key and then to
   * English — never to a raw key: the old default was the bare key `'back'`, which
   * the template's translate pipe echoed as lowercase "back" in every app that had
   * not happened to define it.
   */
  get backLabel(): string {
    const backLabel = this.data().backLabel;
    if (backLabel) {
      return this.lang.translate(backLabel);
    }
    return this.lang.translateIfPresent(MnBreadcrumbs.BACK_LABEL_KEY) ?? 'Back';
  }

  /** The last crumb is the current page and is rendered as plain text. */
  isCurrent(index: number): boolean {
    return index === this.data().items.length - 1;
  }

  /** Runs a crumb's own callback and notifies listeners of the click. */
  onCrumb(item: MnBreadcrumbItem): void {
    item.onClick?.();
    this.crumbClick.emit(item);
  }

  /**
   * Fallback Back action. Always emits `back` for listeners; when no `backHref`
   * anchor is carrying the navigation, steps back through browser history.
   */
  onBack(): void {
    this.back.emit();
    if (!this.data().backHref) {
      window.history.back();
    }
  }
}
