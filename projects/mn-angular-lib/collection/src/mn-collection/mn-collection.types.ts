import {Signal, TemplateRef, WritableSignal} from '@angular/core';
import {LucideIconData} from '@lucide/angular';

// ── Pagination Strategy ──
export type PaginationStrategy = {
  hasMoreRows: boolean;
  loadMore: () => Promise<void>;
  reset?: () => void;
}

export type CursorPaginationStrategy = {
  endCursor?: string;
} & PaginationStrategy

export type OffsetPaginationStrategy = {
  currentPage: number;
  pageSize: number;
  totalItems?: number;
} & PaginationStrategy

// ── Data lifecycle state ──
/**
 * Lifecycle state of a collection's data, driving which chrome the component
 * renders: skeleton placeholders ({@link LOADING}), the rows or empty state
 * ({@link RETRIEVED}), or an error placeholder ({@link ERROR}).
 *
 * The data source hands it over as a `Signal`, so a change repaints the component on its own.
 */
export enum MnCollectionState {
  /** Data is being (re)loaded; skeleton placeholders are shown. */
  LOADING = 'LOADING',
  /** Data has loaded (possibly empty); rows or the empty state are shown. */
  RETRIEVED = 'RETRIEVED',
  /** Loading failed; the error placeholder is shown. */
  ERROR = 'ERROR',
}

// ── Pagination Mode ──
export type PaginationMode =
  | 'none'
  | 'load-more'
  | 'paginated'
  | 'client-side-pagination'
  | 'infinite-scroll';

// ── Shared Labels / i18n ──
export type MnCollectionLabels = {
  loadMore?: string;
  /** Translation key for the "Load more" button label. */
  loadMoreKey?: string;
  rowsPerPage?: string;
  /** Translation key for the "Rows per page" label. */
  rowsPerPageKey?: string;
  /**
   * Page position readout, shown on narrow viewports where the item range does
   * not fit. Supports the `{{current}}` and `{{total}}` placeholders.
   * Defaults to `Page {{current}} of {{total}}`.
   */
  pageIndicator?: string;
  /** Translation key for the page position readout. */
  pageIndicatorKey?: string;
  /**
   * Item range readout. Supports the `{{start}}`, `{{end}}` and `{{total}}`
   * placeholders. Defaults to `{{start}}–{{end}} of {{total}}`.
   */
  itemRange?: string;
  /** Translation key for the item range readout. */
  itemRangeKey?: string;
}

/**
 * A built-in empty state: icon, title, one guiding sentence and an optional action, rendered by
 * the collection itself so a page needs no `<ng-template>` and no `@ViewChild` for it.
 *
 * Keys are translated by the library and follow the locale.
 */
export type MnCollectionEmpty = {
  /** Translation key for the title: what is missing, short, no full stop. */
  titleKey: string;
  /** Translation key for the sentence under the title: what will appear here, or what to do. */
  bodyKey?: string;
  /** Icon above the title (lucide icon data). Defaults to an inbox; `null` renders none. */
  icon?: LucideIconData | null;
  /** One obvious next step, rendered as an outline button under the text. Hidden on a no-match. */
  action?: MnCollectionEmptyAction;
  /**
   * What to show when a search or column filter removed every row. A search miss is not an empty
   * list, so by default the library swaps in its own "nothing matched" copy
   * (`mnCollection.noMatchTitle` / `mnCollection.noMatchBody`, English when undefined) with a
   * search icon. Pass your own keys to change it, or `false` to keep the empty copy.
   */
  noMatch?: false | { titleKey: string; bodyKey?: string; icon?: LucideIconData | null };
};

/** The action button of a {@link MnCollectionEmpty}. */
export type MnCollectionEmptyAction = {
  /** Translation key for the button label. */
  labelKey: string;
  /** Optional leading icon. */
  icon?: LucideIconData;
  /** Invoked when the button is clicked. */
  run: () => void;
};

/**
 * Chrome shared by every MnLib collection component (table, list, grid):
 * data, search, pagination, loading/skeleton, empty state and i18n. Component
 * data sources ({@link import('../mn-table').TableDataSource},
 * {@link import('../mn-list').ListDataSource},
 * {@link import('../mn-grid').GridDataSource}) extend this with their own
 * rendering contract (columns / item template / card template).
 *
 * The data itself is signals: {@link rows}, {@link state} and {@link totalItems}. The component
 * reads them and repaints whenever one changes; nothing has to be pushed or marked by hand.
 * {@link MnCollectionStore} and {@link MnPagedCollection} own those signals for you.
 */
export type MnCollectionDataSource<T> = {
  /** The rows. A plain `signal([...])` for static data, or a store's `rows`. */
  rows: Signal<T[]>;
  /** Stable id of a row, for tracking and selection. Defaults to `String(row.id)`. */
  getID?: (row: T) => string;

  /**
   * The built-in empty state (see {@link MnCollectionEmpty}). Preferred over
   * {@link emptyMessage} / {@link emptyTemplate}; a template still wins when both are set.
   */
  empty?: MnCollectionEmpty;
  /** Plain message for the default empty state. Defaults to `mnCollection.empty` ("No results"). */
  emptyMessage?: string;
  /** Translation key for the empty message. When set, the component resolves it via MnLanguageService. */
  emptyMessageKey?: string;
  /** Fully custom empty state. Wins over {@link empty}. */
  emptyTemplate?: TemplateRef<unknown>;
  /**
   * Icon rendered above {@link emptyMessage} in the default empty state. Pass any
   * lucide icon's static `.icon` data (e.g. `LucideSearchX.icon`). Defaults to an
   * inbox icon when omitted; set to `null` to render the message with no icon.
   * Ignored when {@link emptyTemplate} or {@link empty} is provided.
   */
  emptyIcon?: LucideIconData | null;

  /**
   * Lifecycle state of the data, controlling loading / error / empty rendering.
   * Omitted, the rows are taken as loaded ({@link MnCollectionState.RETRIEVED}): static data.
   * A {@link MnCollectionStore} starts in LOADING.
   */
  state?: Signal<MnCollectionState>;
  /** Number of placeholder rows rendered while data is loading. Defaults to 5. */
  skeletonRowCount?: number;

  /** Message shown in the error placeholder when {@link state} is ERROR. */
  errorMessage?: string;
  /** Translation key for {@link errorMessage}; resolved via MnLanguageService. */
  errorMessageKey?: string;
  /** Custom template rendered in place of the default error placeholder. */
  errorTemplate?: TemplateRef<unknown>;

  // Search
  /**
   * Whether to show the search box in the toolbar. When omitted, search auto-enables once
   * the collection holds at least {@link searchThreshold} rows *and* a way to search exists
   * ({@link isInSearch} or {@link onServerSearch}) — the same rule mn-select and
   * mn-multi-select apply to their option lists, so long collections stay filterable
   * without every call site opting in. Set explicitly to force it on or off.
   */
  canSearch?: boolean;
  /**
   * Number of rows at which the search box auto-enables (default: 8). Ignored when
   * {@link canSearch} is set explicitly. Server-paginated sources count {@link totalItems}.
   */
  searchThreshold?: number;
  searchPlaceholder?: string;
  /** Translation key for the search placeholder. When set, the component resolves it via MnLanguageService. */
  searchPlaceholderKey?: string;
  isInSearch?: (row: T, searchValue: string) => boolean;
  searchForAdditionalItems?: (searchValue: string) => Promise<T[]>;

  /**
   * Callback invoked when the user types in the search box (server-side search).
   * When provided, the component skips client-side filtering and delegates to the consumer.
   */
  onServerSearch?: (searchValue: string) => void;

  // Pagination
  paginationMode?: PaginationMode;
  paginationStrategy?: PaginationStrategy;
  loadAdditionalRows?: () => Promise<T[]>;

  /** Number of items per page when paginationMode is 'paginated'. Defaults to 10. */
  pageSize?: number;

  /** Options for the page-size selector dropdown. Defaults to [5, 10, 25, 50]. */
  pageSizeOptions?: number[];

  /**
   * The largest page mn-table's phone "Load more" may ask a `paginated` (server-side) consumer
   * for. Each tap grows the page by the size it started at, up to this cap; past it the pager
   * comes back. Defaults to 100, a common server limit. Client-side pagination has no cap.
   */
  maxPageSize?: number;

  /** Callback invoked when the user changes the page size via the dropdown. */
  onPageSizeChange?: (newSize: number) => void;

  /**
   * Total number of items on the server.
   * When set, pagination and infinite-scroll use this instead of filteredItems.length.
   * Required (as a signal, its value may start `undefined`) for `paginationMode: 'paginated'`.
   */
  totalItems?: Signal<number | undefined>;

  /**
   * Callback invoked when the user navigates to a different page.
   * When provided, the component delegates pagination to the consumer (server-side).
   */
  onPageChange?: (page: number) => void;

  /**
   * Callback invoked when the user scrolls to the bottom in infinite-scroll mode.
   * When provided, the component delegates loading more rows to the consumer (server-side).
   */
  onLoadMore?: () => void;

  // Labels / i18n
  labels?: MnCollectionLabels;
}

/**
 * Adds row/item selection to {@link MnCollectionDataSource}. Used by components
 * that support selection (table, list); grid intentionally omits it.
 */
export type MnSelectableCollectionDataSource<T> = MnCollectionDataSource<T> & {
  selectionMode?: 'none' | 'single' | 'multi';
  /** Written with the full selection whenever it changes. */
  selectedRows?: WritableSignal<T[]>;
  /** IDs to pre-select when the component initializes. */
  initialSelectedIds?: string[];

  /**
   * Rows behind {@link initialSelectedIds}, for collections whose rows are paged in
   * from a server. The component can only recognise a selected row once it has been
   * loaded, so on page 1 of a server-paginated table it knows the *ids* that are
   * selected but not what they are called — which is exactly what
   * {@link selectionSummary} needs to render. Supplying the rows here fills that
   * gap. Unnecessary when every row is client-side: the ids resolve against
   * `rows` on their own.
   */
  initialSelectedRows?: T[];

  /**
   * Renders an always-visible summary of the current selection above the
   * collection: a count and one removable tag per selected row.
   *
   * It exists because a selection and a paginated list answer different questions.
   * The list is for *finding* rows and is therefore filtered, searched and paged;
   * the selection is the answer the user is assembling, and hiding it on page 40
   * makes people re-pick rows they already had. The summary never pages, filters or
   * sorts — it always shows the whole selection.
   */
  selectionSummary?: boolean;

  /**
   * Label for a row inside {@link selectionSummary}. Defaults to the first column
   * that renders a plain string, falling back to the row's id.
   */
  selectionLabel?: (row: T) => string;

  /**
   * How many tags {@link selectionSummary} shows before collapsing the rest behind
   * a "+N more" control. Defaults to 8.
   *
   * A summary exists to be taken in at a glance, so it must not grow without bound:
   * left uncapped, selecting a few hundred rows turns the header into the page and
   * pushes the table — the thing being worked in — off screen entirely. The count in
   * the heading always states the true total, so collapsing hides tags, never
   * information.
   */
  selectionSummaryLimit?: number;

  /** Labels for the {@link selectionSummary} chrome. */
  selectionSummaryLabels?: {
    /** Heading, supporting a `{{count}}` placeholder. Defaults to `Selected ({{count}})`. */
    title?: string;
    /** Translation key for {@link title}. */
    titleKey?: string;
    /** Label for the clear-everything action. Defaults to `Clear all`. */
    clearAll?: string;
    /** Translation key for {@link clearAll}. */
    clearAllKey?: string;
    /** Accessible label for a tag's remove button, supporting `{{label}}`. */
    remove?: string;
    /** Translation key for {@link remove}. */
    removeKey?: string;
    /** Expand action, supporting a `{{count}}` placeholder. Defaults to `+{{count}} more`. */
    showMore?: string;
    /** Translation key for {@link showMore}. */
    showMoreKey?: string;
    /** Collapse action. Defaults to `Show less`. */
    showLess?: string;
    /** Translation key for {@link showLess}. */
    showLessKey?: string;
  };
}
