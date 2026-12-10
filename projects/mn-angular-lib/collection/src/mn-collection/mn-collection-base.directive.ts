import {
  afterEveryRender,
  ChangeDetectorRef,
  Directive,
  DoCheck,
  effect,
  EffectRef,
  ElementRef,
  inject,
  Injector,
  Input,
  OnDestroy,
  OnInit,
  TemplateRef,
  untracked,
} from '@angular/core';

import {debounceTime, skip, Subject, Subscription} from 'rxjs';
import {LucideIconData} from '@lucide/angular';
import {MnLanguageService} from 'mn-angular-lib/core';
import {MnSelectOption} from 'mn-angular-lib/forms';
import {MnCollectionDataSource, MnCollectionState} from './mn-collection.types';
import * as lucide from 'lucide';
import { lucideIcons } from 'mn-angular-lib/core';

/** Lucide icons this file renders. */
const ICONS = lucideIcons({ Inbox: lucide.Inbox, SearchX: lucide.SearchX });

/**
 * The id of a row when the data source declares no `getID`: its `id` property, as a string.
 * @param row The row.
 * @returns The row's id.
 */
export function mnDefaultRowId(row: unknown): string {
  return String((row as { id?: unknown } | null)?.id);
}

/** The empty state a collection renders, already translated. */
export type MnResolvedEmptyState = {
  icon: LucideIconData | null;
  title: string;
  body?: string;
  action?: { label: string; icon?: LucideIconData; run: () => void };
};

/**
 * Shared chrome for MnLib collection components (table, list, grid):
 * data subscription, client/server search, every pagination mode, load-more,
 * skeleton-row count, empty-state plumbing, common i18n key resolution and
 * toolbar change-detection.
 *
 * Concrete components extend this (or {@link MnSelectableCollectionBase}) and
 * implement only their rendering. The class is decorated `@Directive()` so it can
 * declare `@Input`s and use `inject()` while remaining abstract.
 *
 * Init runs in a fixed order (see {@link ngOnInit}); subclasses hook in via the
 * `protected` template methods rather than overriding `ngOnInit`.
 */
@Directive()
export abstract class MnCollectionBase<T, DS extends MnCollectionDataSource<T>>
  implements OnInit, OnDestroy, DoCheck {
  @Input() dataSource!: DS;

  /** Row count at which the search box auto-enables when `canSearch` is unset. */
  private static readonly DEFAULT_SEARCH_THRESHOLD = 8;

  filteredItems: T[] = [];
  paginatedItems: T[] = [];
  searchValue = '';
  loadingMoreRows = false;

  /** Fallback empty-state icon used when a data source doesn't set `emptyIcon`. */
  protected readonly defaultEmptyIcon = ICONS.Inbox;

  currentPage = 1;
  pageSize = 10;

  /**
   * Measured pixel height of the body container, applied as a `min-height` floor
   * while a server reload is in flight so the container can't collapse when the
   * data rows are swapped for skeletons. Released in {@link ngDoCheck} the moment
   * the loading state clears. `0` means no lock.
   */
  lockedMinHeight = 0;

  /**
   * Measured pixel height of one full page, applied as a persistent `min-height` floor
   * while paginated so a short page (the last page, or after a row is removed/filtered)
   * can't collapse the body and jump the layout below it. Blank space fills the remaindernpm
   * at the bottom. Captured once a full page is actually on screen; `0` means unmeasured.
   * Distinct from the transient {@link lockedMinHeight} reload lock — both combine in
   * {@link bodyMinHeight} via `Math.max`.
   */
  fullPageHeight = 0;

  /** Write-once guard so {@link fullPageHeight} is measured once per pageSize. */
  private pageHeightMeasured = false;

  protected readonly cdr = inject(ChangeDetectorRef);
  private readonly collectionInjector = inject(Injector);
  /** Repaints when the data source's signals change; created in {@link ngOnInit}. */
  private dataEffect?: EffectRef;
  /** The rows array last filtered in, so a state-only change does not re-filter. */
  private lastSourceRows?: T[];
  /**
   * Rows appended by the built-in load-more (`loadAdditionalRows`), merged over the source's
   * rows until the source itself changes. Kept here because `rows` is a read-only signal.
   */
  private appendedRows: T[] | null = null;
  protected readonly lang = inject(MnLanguageService);
  /** Prefix used in validation error messages, e.g. `MnList`. Overridden by subclasses. */
  protected readonly componentName: string = 'MnCollection';
  private searchSubject = new Subject<string>();
  private searchSubscription?: Subscription;
  private langSubscription?: Subscription;
  /** Tracks the previous toolbar template reference for change detection. */
  private previousToolbarTemplate?: TemplateRef<unknown>;

  constructor() {
    // Measure the body's height once a full page is on screen and cache it as the persistent
    // {@link fullPageHeight} floor. Runs after every render (outside change detection, so
    // writing the bound field can't trigger `ExpressionChangedAfterItHasBeenChecked`); the
    // {@link pageHeightMeasured} guard limits the actual measurement to once per pageSize.
    afterEveryRender(() => {
      if (this.pageHeightMeasured || !this.isPaginated || this.isLoadingState) return;
      if (this.paginatedItems.length !== this.pageSize) return;
      const el = this.collectionBody?.nativeElement;
      if (!el) return;
      this.fullPageHeight = el.offsetHeight;
      this.pageHeightMeasured = true;
      this.cdr.markForCheck();
    });
  }

  // ── Data lifecycle state ──

  /**
   * Single source of truth for the data lifecycle: the explicit
   * {@link MnCollectionDataSource.state}, defaulting to RETRIEVED when unset.
   * Every internal loading check routes through this.
   */
  get collectionState(): MnCollectionState {
    return this.dataSource.state?.() ?? MnCollectionState.RETRIEVED;
  }

  /** Whether the collection is currently loading (skeleton placeholders shown). */
  get isLoadingState(): boolean {
    return this.collectionState === MnCollectionState.LOADING;
  }

  /** Accessible name for the loading placeholder, and the text the status region announces. */
  get loadingLabel(): string {
    return this.resolveLabel(undefined, 'mnCollection.loading', 'Loading');
  }

  /** Whether loading failed (the error placeholder is shown instead of rows/empty). */
  get isErrorState(): boolean {
    return this.collectionState === MnCollectionState.ERROR;
  }

  // ── Template-method hooks ──

  /** Whether the component delegates search to the consumer (server-side). */
  get isServerSearched(): boolean {
    return !!this.dataSource.onServerSearch;
  }

  /**
   * Whether the search box is shown: the explicit `canSearch` when set, otherwise
   * auto-enabled once the row count reaches `searchThreshold` and the source can actually
   * search (a client predicate or a server callback — a box that filters nothing is noise).
   * A non-empty term keeps the box even when the (server-)filtered result drops below the
   * threshold, so the user can always clear what they typed.
   */
  get isSearchable(): boolean {
    if (this.dataSource.canSearch !== undefined) return this.dataSource.canSearch;
    if (!this.dataSource.isInSearch && !this.isServerSearched) return false;
    if (this.searchValue.length > 0) return true;
    const threshold = this.dataSource.searchThreshold ?? MnCollectionBase.DEFAULT_SEARCH_THRESHOLD;
    const total = this.dataSource.totalItems?.();
    const rowCount = this.isServerPaginated && total != null ? total : this.sourceRows.length;
    return rowCount >= threshold;
  }

  get isPaginated(): boolean {
    const mode = this.dataSource.paginationMode;
    return mode === 'paginated' || mode === 'client-side-pagination';
  }

  /** Whether the component delegates pagination to the consumer (server-side). */
  get isServerPaginated(): boolean {
    const mode = this.dataSource.paginationMode ?? 'load-more';
    return mode === 'paginated' || mode === 'load-more';
  }

  get showLoadMore(): boolean {
    const mode = this.dataSource.paginationMode ?? 'load-more';
    // Server-side load-more: check if there are more items to load.
    if (this.dataSource.onLoadMore) {
      const totalItems = this.dataSource.totalItems?.() ?? 0;
      return mode === 'load-more' && this.filteredItems.length < totalItems;
    }
    const strategy = this.dataSource.paginationStrategy;
    const hasMore = strategy ? strategy.hasMoreRows : !!this.dataSource.loadAdditionalRows;
    return mode === 'load-more' && hasMore;
  }

  // ── Height stabilization ──

  /**
   * The measured full-page {@link fullPageHeight} floor, but only while it should apply:
   * paginated, not loading, with rows present. Keeps a short page from collapsing the body.
   */
  get reservedPageHeight(): number {
    if (this.isPaginated && !this.isLoadingState && this.filteredItems.length > 0) {
      return this.fullPageHeight;
    }
    return 0;
  }

  /**
   * `min-height` (px) applied to the body: the larger of the transient reload lock and the
   * persistent full-page floor, so neither can shrink the body below the other. `null` clears it.
   */
  get bodyMinHeight(): number | null {
    return Math.max(this.lockedMinHeight, this.reservedPageHeight) || null;
  }

  // ── Lifecycle ──

  /** Total number of items, accounting for server-side pagination. */
  get totalItemCount(): number {
    const total = this.dataSource.totalItems?.();
    if (this.isServerPaginated && total != null) {
      return total;
    }
    return this.filteredItems.length;
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.totalItemCount / this.pageSize));
  }

  get resolvedPageSizeOptions(): number[] {
    return this.dataSource.pageSizeOptions ?? [5, 10, 25, 50];
  }

  // ── Search ──

  /** Page-size options formatted for mn-select. */
  get pageSizeSelectOptions(): MnSelectOption<number>[] {
    return this.resolvedPageSizeOptions.map(opt => ({label: String(opt), value: opt}));
  }

  get visiblePages(): number[] {
    const total = this.totalPages;
    const current = this.currentPage;
    const maxVisible = 3;
    let start = Math.max(1, current - Math.floor(maxVisible / 2));
    let end = start + maxVisible - 1;
    if (end > total) {
      end = total;
      start = Math.max(1, end - maxVisible + 1);
    }
    const pages: number[] = [];
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    return pages;
  }

  // ── Pagination ──
  /**
   * Body container wrapping the skeleton/data swap region, used to measure its
   * height for {@link lockBodyHeight}. Implemented by each component with a
   * `@ViewChild('collectionBody')` so the template reference resolves there.
   */
  protected abstract collectionBody?: ElementRef<HTMLElement>;

  /** The toolbar template whose identity is watched in change detection. */
  protected abstract get trackedToolbarTemplate(): TemplateRef<unknown> | undefined;

  get skeletonRows(): number[] {
    // Explicit override wins; otherwise match the rows currently on screen so the
    // skeleton fills the same space on a reload; fall back to 5 on the first load.
    const count = this.dataSource.skeletonRowCount ?? (this.paginatedItems.length || 5);
    return Array.from({length: count});
  }

  ngOnInit(): void {
    this.normalizeDataSource();
    this.resolveTranslationKeys();
    this.pageSize = this.dataSource.pageSize ?? 10;
    this.beforeInitialFilter();

    this.applyFilter(false);

    this.lastSourceRows = this.dataSource.rows();

    // Re-filter whenever the rows (or the server total) change. State is read by the template
    // through `collectionState`, which marks the view on its own.
    this.dataEffect = effect(() => {
      const rows = this.dataSource.rows();
      this.dataSource.totalItems?.();
      untracked(() => {
        if (rows === this.lastSourceRows) return;
        this.lastSourceRows = rows;
        this.appendedRows = null;
        this.applyFilter(false);
        this.onRowsChanged();
        this.cdr.markForCheck();
      });
    }, {injector: this.collectionInjector});

    this.searchSubscription = this.searchSubject
      .pipe(debounceTime(300))
      .subscribe(value => {
        this.searchValue = value;
        this.applyFilter(true);
        this.cdr.markForCheck();
      });

    // Re-resolve translation keys whenever the locale changes.
    this.langSubscription = this.lang.locale$.pipe(skip(1)).subscribe(() => {
      this.resolveTranslationKeys();
      this.cdr.markForCheck();
    });
  }

  ngDoCheck(): void {
    // Release the height lock as soon as loading ends — same CD cycle that clears
    // the skeleton, so the lock can never outlive the skeleton it protects.
    if (this.lockedMinHeight && !this.isLoadingState) {
      this.lockedMinHeight = 0;
    }
    const currentTemplate = this.trackedToolbarTemplate;
    if (currentTemplate !== this.previousToolbarTemplate) {
      this.previousToolbarTemplate = currentTemplate;
      this.cdr.markForCheck();
    }
  }

  ngOnDestroy(): void {
    this.dataEffect?.destroy();
    this.searchSubscription?.unsubscribe();
    this.langSubscription?.unsubscribe();
  }

  onSearch(searchString: string): void {
    this.currentPage = 1;
    if (this.isServerSearched) {
      this.lockBodyHeight();
      this.searchValue = searchString;
      this.dataSource.onServerSearch?.(searchString);
      this.cdr.markForCheck();
    } else {
      this.searchSubject.next(searchString);
    }
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.totalPages) return;
    this.currentPage = page;
    if (this.dataSource.paginationMode === 'client-side-pagination') {
      this.applyPagination();
    } else {
      this.lockBodyHeight();
      this.dataSource.onPageChange?.(page);
    }
    this.cdr.markForCheck();
  }

  onPageSizeChange(newSize: number): void {
    this.invalidatePageHeight();
    this.pageSize = newSize;
    this.currentPage = 1;
    if (this.dataSource.paginationMode === 'client-side-pagination') {
      this.applyPagination();
    } else {
      this.lockBodyHeight();
      this.dataSource.onPageSizeChange?.(newSize);
    }
    this.cdr.markForCheck();
  }

  loadMoreRows(): void {
    // Server-side infinite scroll: delegate to consumer callback.
    if (this.dataSource.onLoadMore) {
      this.dataSource.onLoadMore();
      return;
    }

    if (!this.dataSource.loadAdditionalRows || this.loadingMoreRows) return;

    this.loadingMoreRows = true;
    const promise = (this.searchValue && this.searchValue.length > 0 && this.dataSource.searchForAdditionalItems)
      ? this.dataSource.searchForAdditionalItems(this.searchValue)
      : this.dataSource.loadAdditionalRows();

    promise
      .then(rows => this.processLoadedRows(rows))
      .catch(() => {
        // The resolved path is repainted by processLoadedRows; a rejection reaches
        // nothing, which would leave the load-more button spinning with no way to retry.
        this.loadingMoreRows = false;
        this.cdr.markForCheck();
      });
  }

  isTemplateRef(value: unknown): value is TemplateRef<unknown> {
    return value instanceof TemplateRef;
  }

  trackByID = (_index: number, item: T): string => {
    return this.rowId(item);
  };

  /**
   * The id of a row: the data source's `getID`, or `String(row.id)`.
   * @param row The row.
   * @returns Its id.
   */
  rowId(row: T): string {
    return (this.dataSource.getID ?? mnDefaultRowId)(row);
  }

  /** The rows to filter: the source's rows, plus any the built-in load-more appended. */
  protected get sourceRows(): T[] {
    return this.appendedRows ?? this.dataSource.rows() ?? [];
  }

  // ── Empty state ──

  /**
   * Whether a search (or, on a table, a column filter) is narrowing the rows, so an empty result
   * is a miss rather than an empty collection.
   */
  get isNarrowed(): boolean {
    return this.searchValue.length > 0;
  }

  /**
   * The built-in empty state, translated: the data source's {@link MnCollectionDataSource.empty},
   * its no-match variant while {@link isNarrowed}, or the plain `emptyMessage` fallback.
   * Read at render time, so it follows the locale.
   */
  get emptyState(): MnResolvedEmptyState {
    const empty = this.dataSource.empty;
    if (empty) {
      if (this.isNarrowed && empty.noMatch !== false) {
        const noMatch = empty.noMatch;
        if (noMatch) {
          return {
            icon: noMatch.icon === undefined ? ICONS.SearchX : noMatch.icon,
            title: this.lang.t(noMatch.titleKey),
            body: noMatch.bodyKey ? this.lang.t(noMatch.bodyKey) : undefined,
          };
        }
        return {
          icon: ICONS.SearchX,
          title: this.resolveLabel(undefined, 'mnCollection.noMatchTitle', 'No matches'),
          body: this.resolveLabel(undefined, 'mnCollection.noMatchBody', 'Try a different search or clear the filters.'),
        };
      }
      return {
        icon: empty.icon === undefined ? this.defaultEmptyIcon : empty.icon,
        title: this.lang.t(empty.titleKey),
        body: empty.bodyKey ? this.lang.t(empty.bodyKey) : undefined,
        action: empty.action
          ? {label: this.lang.t(empty.action.labelKey), icon: empty.action.icon, run: empty.action.run}
          : undefined,
      };
    }
    const icon = this.dataSource.emptyIcon;
    return {
      icon: icon === undefined ? this.defaultEmptyIcon : icon,
      title: this.dataSource.emptyMessageKey
        ? this.lang.t(this.dataSource.emptyMessageKey)
        : this.dataSource.emptyMessage ?? this.resolveLabel(undefined, 'mnCollection.empty', 'No results'),
    };
  }

  // ── Skeleton ──

  /** Applies search/sort/filtering and pagination to the current rows. */
  protected abstract applyFilter(searchForItems: boolean): void;

  // ── Template helpers ──

  /** Runs after pageSize is set but before the first {@link applyFilter}. */
  protected beforeInitialFilter(): void {
    // no-op by default
  }

  /**
   * Runs after a fresh batch of rows has been filtered in, for work that needs the
   * rows to exist. Subclasses override to react to data arriving late; call `super`
   * to keep the default (currently nothing).
   */
  protected onRowsChanged(): void {
    // no-op by default
  }

  /**
   * Resolves a label three ways, in order: the consumer's explicit key, a
   * conventional `mnCollection.*` key when the app defines one, and finally a
   * readable English default.
   *
   * The middle step is what makes the components translatable out of the box: an
   * app that adds the `mnCollection` namespace to its locale files gets every
   * table, list and grid translated at once, with no per-call-site wiring across
   * dozens of data sources. An app that does not keeps today's English text rather
   * than leaking raw keys into the UI.
   *
   * @param consumerKey The data source's own translation key, if it set one.
   * @param defaultKey The conventional key this label falls back to.
   * @param fallback The English text used when neither key resolves.
   * @param params Optional interpolation values.
   * @returns The resolved label.
   */
  protected resolveLabel(
    consumerKey: string | undefined,
    defaultKey: string,
    fallback: string,
    params?: Record<string, string | number>,
  ): string {
    if (consumerKey) return this.lang.t(consumerKey, params);
    return this.lang.translateIfPresent(defaultKey, params) ?? fallback;
  }

  /**
   * Resolves translation keys to display strings via {@link MnLanguageService}.
   * Subclasses override to resolve their own keys; call `super` to keep these.
   */
  protected resolveTranslationKeys(): void {
    if (this.dataSource.errorMessageKey) {
      this.dataSource.errorMessage = this.lang.t(this.dataSource.errorMessageKey);
    }
    if (this.dataSource.searchPlaceholderKey) {
      this.dataSource.searchPlaceholder = this.lang.t(this.dataSource.searchPlaceholderKey);
    }
    if (this.dataSource.labels) {
      if (this.dataSource.labels.loadMoreKey) {
        this.dataSource.labels.loadMore = this.lang.t(this.dataSource.labels.loadMoreKey);
      }
      if (this.dataSource.labels.rowsPerPageKey) {
        this.dataSource.labels.rowsPerPage = this.lang.t(this.dataSource.labels.rowsPerPageKey);
      }
      // Resolved without params so the `{{current}}` / `{{start}}` placeholders
      // survive; MnCollectionPagination fills them in per render.
      if (this.dataSource.labels.pageIndicatorKey) {
        this.dataSource.labels.pageIndicator = this.lang.t(this.dataSource.labels.pageIndicatorKey);
      }
      if (this.dataSource.labels.itemRangeKey) {
        this.dataSource.labels.itemRange = this.lang.t(this.dataSource.labels.itemRangeKey);
      }
    }
  }

  // ── Shared internals ──

  /**
   * Captures the body container's current height into {@link lockedMinHeight} so it
   * holds while a server reload swaps the data rows for skeletons. Must be called
   * while the old rows are still rendered (before delegating to the consumer), and
   * only locks when rows are present — the first load has nothing to preserve.
   */
  protected lockBodyHeight(): void {
    const el = this.collectionBody?.nativeElement;
    if (el && this.paginatedItems.length > 0) {
      this.lockedMinHeight = el.offsetHeight;
    }
  }

  /**
   * Drops the cached {@link fullPageHeight} floor so it is re-measured on the next full page.
   * Must run whenever the page size changes (the old floor is for a different row count).
   */
  protected invalidatePageHeight(): void {
    this.fullPageHeight = 0;
    this.pageHeightMeasured = false;
  }

  protected applyPagination(): void {
    if (this.dataSource.paginationMode === 'client-side-pagination') {
      const start = (this.currentPage - 1) * this.pageSize;
      this.paginatedItems = this.filteredItems.slice(start, start + this.pageSize);
    } else {
      // Server always provides the correct page/slice — no client-side slicing.
      this.paginatedItems = this.filteredItems;
    }
  }

  /** Client-side search filtering shared by list and grid. */
  protected applySearchFilter(items: T[]): T[] {
    if (!this.isServerSearched && this.dataSource.isInSearch && this.isSearchable && this.searchValue && this.searchValue.length > 0) {
      const term = this.searchValue.toLowerCase();
      return items.filter(row => this.dataSource.isInSearch!(row, term));
    }
    return items;
  }

  protected processLoadedRows(rows: T[]): void {
    const merged = [...new Map(
      [...this.sourceRows, ...rows].map(item => [this.rowId(item), item])
    ).values()];
    this.appendedRows = merged;
    this.loadingMoreRows = false;
    this.applyFilter(false);
    this.onRowsChanged();
    this.cdr.markForCheck();
  }

  /**
   * Reports every misconfigured pagination setting and repairs it in place.
   *
   * This deliberately does **not** throw. It runs first in {@link ngOnInit}, and a
   * throw there aborts the rest of init — the data subscription is never made and
   * {@link applyFilter} never runs, so the component renders a permanently empty
   * body that only "heals" once some later interaction happens to call
   * {@link applyFilter}. That failure mode reads as "the table is broken" rather
   * than "the data source is misconfigured", and inside a modal the thrown error
   * is easy to miss entirely. Logging loudly and degrading to the nearest working
   * mode keeps the misconfiguration visible while still rendering the rows.
   */
  protected normalizeDataSource(): void {
    const mode = this.dataSource.paginationMode;

    // Server-side pagination without the server half of the contract: there is no
    // way to fetch another page, so paginate the rows we were handed instead.
    if (mode === 'paginated') {
      const missing: string[] = [];
      if (!this.dataSource.onPageChange) missing.push('onPageChange');
      if (this.dataSource.totalItems == null) missing.push('totalItems');
      if (missing.length > 0) {
        this.reportConfigError(
          `paginationMode is 'paginated' but ${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} missing. ` +
          `Server-side pagination requires both; falling back to 'client-side-pagination'.`,
        );
        this.dataSource.paginationMode = 'client-side-pagination';
      }
    }

    if (mode === 'load-more' || mode === 'infinite-scroll') {
      if (!this.dataSource.onLoadMore && !this.dataSource.loadAdditionalRows && !this.dataSource.paginationStrategy) {
        this.reportConfigError(
          `paginationMode is '${mode}' but no load-more mechanism is provided. ` +
          `Provide 'onLoadMore', 'loadAdditionalRows', or 'paginationStrategy'; falling back to 'none'.`,
        );
        this.dataSource.paginationMode = 'none';
      }
    }

    // A pageSize outside the selector's options would leave the dropdown with no
    // matching entry; widen the options rather than override the consumer's size.
    if (this.dataSource.paginationMode && this.dataSource.paginationMode !== 'none') {
      const options = this.resolvedPageSizeOptions;
      const size = this.dataSource.pageSize ?? 10;
      if (!options.includes(size)) {
        this.reportConfigError(
          `pageSize '${size}' is not one of pageSizeOptions [${options.join(', ')}]. ` +
          `Adding it so the rows-per-page selector can show it.`,
        );
        this.dataSource.pageSizeOptions = [...options, size].sort((a, b) => a - b);
      }
    }
  }

  /**
   * Logs a data-source configuration problem, prefixed with the component name.
   * @param message What is wrong and how it was compensated for.
   */
  private reportConfigError(message: string): void {
    console.error(`[${this.componentName}] ${message}`);
  }
}
