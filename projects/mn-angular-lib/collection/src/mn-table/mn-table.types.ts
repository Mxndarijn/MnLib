import {TemplateRef} from '@angular/core';
import {MnSkeletonProps} from 'mn-angular-lib/button';
import {MnCollectionLabels, MnSelectableCollectionDataSource} from '../mn-collection';
import {MnActionIcon, MnDropdownActionColor} from 'mn-angular-lib/forms';

// ── Column Sort Type ──
export enum ColumnSortType {
  ALPHABETICAL = 'ALPHABETICAL',
  NUMERICAL = 'NUMERICAL',
  DATE = 'DATE',
  NONE = 'NONE',
}

// ── Sort State ──
export type SortState = {
  columnKey: string;
  direction: 'asc' | 'desc';
}

// ── Appearance ──
export type TableAppearance = {
  striped?: boolean;
  /** Hover wash on clickable rows (on by default); rows that do nothing on click never get one. */
  hover?: boolean;
  compact?: boolean;
  bordered?: boolean;
  /**
   * How column widths are computed. Defaults to `stable`.
   *
   * - `stable` (default): the best of both. The first render with rows on screen
   *   uses the browser's automatic layout, so each column is sized in proportion to
   *   its real content; those measured widths are then pinned and the table switches
   *   to a fixed layout. Columns therefore keep sensible, content-derived
   *   proportions **and** stop moving when the rows change underneath — a new page,
   *   a filter or a search cannot resize them. Widths are re-measured only when the
   *   table itself is resized (or a {@link ColumnBase.hiddenBelow} column appears or
   *   disappears), never when the rows change. Content that no longer fits is
   *   truncated with an ellipsis and exposed as a `title` tooltip.
   * - `auto`: the plain browser layout. Every column is re-sized to its widest cell
   *   on every change, so the columns shift on each new page, filter and search.
   *   Use it for a static table, or when a cell must never be truncated.
   * - `fixed`: widths are **data-independent**. Nothing is measured — not the cell
   *   content, and not the header text either. Each column is either its declared
   *   {@link ColumnBase.width} or an even share of whatever is left over:
   *   `(table width − Σ declared widths) ÷ number of undeclared visible columns`.
   *   Only worth choosing over `stable` when every column declares a `width`, or
   *   when a deliberate even split is what you want: with widths undeclared, a
   *   two-character status column is handed exactly as much room as a long
   *   description.
   */
  layout?: 'auto' | 'fixed' | 'stable';
}

// ── Column Filter Type ──
/**
 * The control rendered for a column filter, and the shape of the value it produces:
 * - `text` → `string` (free-text, debounced)
 * - `select` → `string` (single choice; empty string means "no filter")
 * - `multi-select` → `string[]` (OR semantics across the chosen values)
 * - `boolean` → `boolean` (tri-state: any / true / false)
 */
export type ColumnFilterType = 'text' | 'select' | 'multi-select' | 'boolean';

// ── Column Filter Option ──
export type ColumnFilterOption = {
  label: string;
  value: string;
}

/** Every value shape a column filter can hold, discriminated by {@link ColumnFilterType}. */
export type ColumnFilterValue = string | string[] | boolean;

/** Map of column key to its current filter value. */
export type ColumnFilterState = Record<string, ColumnFilterValue | undefined>;

/**
 * One active column filter, as handed to
 * {@link TableDataSource.onColumnFilterChange}. Only columns whose filter is
 * actually set are included, so the array maps straight onto query params.
 */
export type MnColumnFilter = {
  key: string;
  type: ColumnFilterType;
  value: ColumnFilterValue;
}

// ── Column Skeleton ──
/**
 * Customizes the loading-skeleton placeholder rendered in a column's cells.
 * Either a partial {@link MnSkeletonProps} (shape/width/height/animated) or a
 * `TemplateRef` for a fully custom placeholder. When omitted, a text-shaped
 * skeleton at 75% width is used (matching the previous default).
 */
export type ColumnSkeleton = Partial<MnSkeletonProps> | TemplateRef<unknown>;

// ── Row Action ──
/**
 * A presentation value that is either fixed for the whole column or derived per row.
 *
 * The function form is what lets one action cover a state that flips — an
 * activate/deactivate toggle, a pin/unpin — instead of declaring two actions and hiding
 * one of them per row. It is only for *presentation*: visibility stays with `hidden` and
 * interactivity with `disabled`, both of which are always predicates.
 *
 * Resolved on every change detection, so the accessor must be cheap and side-effect free.
 */
export type MnRowValue<T, V> = V | ((row: T) => V);

/**
 * A per-row command rendered in an actions column (see {@link ColumnBase.actions}).
 * Unlike a cell it carries no display value — choosing it invokes {@link run} with the
 * row. The table renders actions inline as buttons; below 640px they move into the sheet a
 * tap on the row opens (a ⋯ menu inside a modal).
 */
export type MnTableRowAction<T> = {
  /** Visible label. Falls back to `labelKey`'s resolved text when omitted. */
  label?: MnRowValue<T, string>;
  /** Translation key for the label, resolved via MnLanguageService and kept updated on locale change. */
  labelKey?: MnRowValue<T, string>;
  /**
   * Optional leading icon: a template (an `<mn-icon>`, a bespoke `<svg>`, …), or lucide
   * icon data such as `LucidePencil.icon`, which the table renders itself. The data form
   * lets an action be declared without an `<ng-template>` stub and a `@ViewChild` per
   * glyph, which is what makes shared action factories practical.
   */
  icon?: MnRowValue<T, MnActionIcon>;
  /** Invoked with the row when the action is chosen. */
  run: (row: T) => void;
  /**
   * Predicate deciding whether the action is hidden for a given row. A hidden action is
   * dropped entirely for that row (not shown, not counted). When every action is hidden
   * for a row its cell is left empty — no buttons and no ⋯ menu. Use this for "row 1 has
   * actions, row 2 doesn't", or per-permission actions (e.g. only admins can delete).
   */
  hidden?: (row: T) => boolean;
  /**
   * When the action is {@link hidden} for a row, keep its place among the inline buttons as
   * an invisible slot instead of dropping it, so the actions after it stay in the same column
   * on every row (a delete never slides under another row's icon). It is still not shown,
   * not focusable, not announced and not in the ⋯ menu. Leave it off for actions that stand
   * in for each other (activate/deactivate), where a reserved slot would be a permanent gap.
   */
  keepSlot?: boolean;
  /** Predicate deciding whether the action is disabled (shown but non-interactive) for a row. */
  disabled?: (row: T) => boolean;
  /**
   * Tints the action's button and its ⋯-menu item. Defaults to `'primary'` (or
   * `'danger'` when {@link danger} is set), matching the built-in look. Whatever colour
   * an action shows inline is carried into the collapsed bottom-sheet item too.
   */
  color?: MnRowValue<T, MnDropdownActionColor>;
  /** Renders the action in a destructive style (e.g. "Delete"). Shorthand for
   *  `color: 'danger'`. */
  danger?: boolean;
};

// ── Column Definition ──
/**
 * Where a column goes once the table is narrower than 640px and renders each row as a
 * composed line instead of a grid (see {@link ColumnBase.mobile}):
 * - `'leading'` — a small block before the title (a rank, a thumbnail);
 * - `'title'` — the row's name, up to two lines;
 * - `'meta'` — the quiet second line under the title;
 * - `'trailing'` — the value at the right edge, the one you compare down the list;
 * - `'sheet'` — only in the bottom sheet a tap on the row opens;
 * - `'hidden'` — nowhere on a phone.
 */
export type MnColumnMobileSlot = 'leading' | 'title' | 'meta' | 'trailing' | 'sheet' | 'hidden';

/** Everything about a column that is independent of filtering. */
export type ColumnBase<T> = {
  key: string;
  /** Literal header text, or a template. Usually omitted in favour of {@link headerKey}. */
  header?: string | TemplateRef<unknown>;
  /** Translation key for the column header. When set, mn-table resolves it via MnLanguageService and keeps it updated on locale change. */
  headerKey?: string;
  /**
   * How a data cell is rendered — a string accessor or a `TemplateRef`. Optional only
   * because an {@link actions} column renders commands instead of a value; every value
   * column must set it.
   */
  cell?: ((row: T) => string) | TemplateRef<unknown>;
  /**
   * Turns this column into an actions column: per-row command buttons rendered inline.
   * Below 640px, where rows are composed instead of gridded, the actions move into the
   * bottom sheet a tap on the row opens (into a ⋯ menu inside a modal, where a second
   * sheet would stack). When set, {@link cell} is ignored.
   */
  actions?: MnTableRowAction<T>[];
  /**
   * How each inline action button is presented on a wide table:
   * - `'both'` (default) — icon (when provided) followed by the label;
   * - `'icon'` — icon only; the label becomes the button's accessible name and hover
   *   tooltip. An action without an icon falls back to showing its label so it is never
   *   blank;
   * - `'label'` — text only, no icon.
   *
   * The collapsed ⋯ menu always lists full labels regardless of this setting, so
   * `'icon'` still reads clearly once the actions move into the bottom sheet on mobile.
   */
  actionsInline?: 'icon' | 'label' | 'both';
  /** Alternative cell renderer shown below the given breakpoint. When set, `cell` is hidden below this breakpoint and `cellSm` is shown instead. */
  cellSm?: { below: 'sm' | 'md' | 'lg'; cell: ((row: T) => string) | TemplateRef<unknown> };
  /** How the column sorts. Omitted (or {@link ColumnSortType.NONE}), it does not. */
  sortType?: ColumnSortType;
  getRawValueToSort?: (row: T) => unknown;
  width?: string;
  align?: 'left' | 'center' | 'right';
  hiddenBelow?: 'sm' | 'md' | 'lg';
  /**
   * Overrides the slot this column gets below 640px. Leave it unset: the table derives the
   * slots from the config it already has (which columns a phone shows, {@link hiddenBelow},
   * {@link width}, {@link sortType}, {@link align}). Set it only where that guess is wrong —
   * a date that comes first but is not the row's name, an image that should not be text.
   */
  mobile?: MnColumnMobileSlot;
  /**
   * Whether this row has no value for the column. Below 640px an empty value is left off the
   * composed row and the detail sheet, label included. A string cell needs nothing: a blank or
   * lone-dash value is caught already. Set it on a template cell, whose markup the table cannot
   * read, when that template draws a placeholder ("-") for "nothing".
   */
  isEmpty?: (row: T) => boolean;
  /** Customizes the loading-skeleton placeholder shown in this column's cells while data loads. */
  skeleton?: ColumnSkeleton;
}

/** Filter presentation props shared by every filterable column. */
type ColumnFilterCommon = {
  /** Whether this column supports per-column filtering. */
  filterable: true;
  /** Placeholder text for the filter input. For `select`, it also labels the "no filter" option. */
  filterPlaceholder?: string;
  /** Translation key for the filter placeholder. When set, mn-table resolves it via MnLanguageService. */
  filterPlaceholderKey?: string;
  /** Whether the filter input is disabled. */
  filterDisabled?: boolean;
  /** Autocomplete attribute for the filter input. */
  filterAutocomplete?: string;
}

/**
 * The filter half of a {@link ColumnDefinition}, discriminated on `filterType` so
 * `filterOptions` is required exactly where it applies and `filterFn` receives the
 * value shape that filter type actually produces.
 *
 * Every branch declares every filter key (inapplicable ones as `never`) so a column
 * can be read and written generically — e.g. mn-table resolving `filterPlaceholderKey`
 * across all columns — without narrowing first.
 */
type ColumnFilterConfig<T> =
  | (ColumnFilterCommon & {
  filterType?: 'text';
  filterOptions?: never;
  /** Custom predicate. Receives the row and the trimmed text the user typed. */
  filterFn?: (row: T, filterValue: string) => boolean;
})
  | (ColumnFilterCommon & {
  filterType: 'select';
  filterOptions: ColumnFilterOption[];
  /** Custom predicate. Receives the row and the selected option value. */
  filterFn?: (row: T, filterValue: string) => boolean;
})
  | (ColumnFilterCommon & {
  filterType: 'multi-select';
  filterOptions: ColumnFilterOption[];
  /** Custom predicate. Receives the row and every selected option value. */
  filterFn?: (row: T, filterValue: string[]) => boolean;
})
  | (ColumnFilterCommon & {
  filterType: 'boolean';
  filterOptions?: never;
  /** Custom predicate. Receives the row and the chosen true/false state. */
  filterFn?: (row: T, filterValue: boolean) => boolean;
})
  | {
  filterable?: false;
  filterType?: never;
  filterOptions?: never;
  filterFn?: never;
  filterPlaceholder?: string;
  filterPlaceholderKey?: string;
  filterDisabled?: never;
  filterAutocomplete?: never;
};

export type ColumnDefinition<T> = ColumnBase<T> & ColumnFilterConfig<T>;

// ── Table Data Source ──
export type TableDataSource<T> = MnSelectableCollectionDataSource<T> & {
  /** Accessible name of the scrollable table region; without it the `mnCollection.dataTable` convention key is used. */
  ariaLabel?: string;
  columns: ColumnDefinition<T>[];

  // Sorting
  defaultSort?: SortState;

  // Row interaction
  onRowClick?: (row: T) => void;

  // Appearance
  appearance?: TableAppearance;

  // Toolbar
  /** Template rendered on the left side of the toolbar (before the search field). */
  toolbarLeftTemplate?: TemplateRef<unknown>;
  /** Template rendered on the right side of the toolbar (after the search field). */
  toolbarRightTemplate?: TemplateRef<unknown>;

  // Responsive filters
  /**
   * Label for the toggle button that opens the stacked filter panel on small
   * screens (below 640px). Defaults to "Filters".
   */
  filtersLabel?: string;
  /** Translation key for {@link filtersLabel}. Resolved via MnLanguageService. */
  filtersLabelKey?: string;
  /**
   * Label for the action that resets every column filter in the small-screen
   * panel. Defaults to "Clear all".
   */
  clearFiltersLabel?: string;
  /** Translation key for {@link clearFiltersLabel}. Resolved via MnLanguageService. */
  clearFiltersLabelKey?: string;
  /** Labels for the range / boolean filter controls. */
  filterLabels?: MnTableFilterLabels;

  // Server-side filtering
  /**
   * Callback invoked when a column filter changes (server-side filtering).
   * When provided, mn-table skips client-side column filtering entirely and
   * delegates to the consumer, exactly as {@link MnCollectionDataSource.onServerSearch}
   * does for search: the table resets to page 1 and hands over every active filter.
   *
   * Required whenever filterable columns are combined with
   * `paginationMode: 'paginated'` — client-side filtering would otherwise only
   * filter the page the server already returned, while the paginator kept
   * reporting the unfiltered `totalItems`.
   *
   * Text filters are debounced (300ms); every other filter type fires immediately.
   */
  onColumnFilterChange?: (filters: MnColumnFilter[]) => void;
}

// ── Filter control labels ──
/**
 * User-facing labels for the filter controls that need more than a placeholder.
 * Each has a `*Key` counterpart resolved via MnLanguageService on init and on
 * every locale change.
 */
export type MnTableFilterLabels = {
  /** Unset option of a boolean filter. Defaults to "Any". */
  any?: string;
  anyKey?: string;
  /** True option of a boolean filter. Defaults to "Yes". */
  yes?: string;
  yesKey?: string;
  /** False option of a boolean filter. Defaults to "No". */
  no?: string;
  noKey?: string;
  /**
   * Summary a multi-select filter collapses to from the second selection onwards.
   * The `{count}` token is replaced with how many are selected. Defaults to
   * `{count} selected`. A column header has room for about one value, so listing
   * them all would overflow the cell the moment a second one is picked.
   */
  selected?: string;
  /** Translation key for {@link selected}. */
  selectedKey?: string;
}

/** @deprecated Use {@link MnCollectionLabels}. */
export type TableLabels = MnCollectionLabels;

/**
 * An actions column: per-row command buttons, headed by the `common.actions` translation key and
 * left-aligned, which is what nearly every table wants. Anything in `options` overrides those
 * defaults (`headerKey`, `align`, `actionsInline`, `width`, …).
 *
 * ```ts
 * columns: [
 *   { key: 'name', headerKey: 'members.name', cell: (r) => r.name },
 *   actionsColumn([{ labelKey: 'common.edit', icon: ICONS.Pencil, run: (r) => this.edit(r) }],
 *                 { actionsInline: 'icon' }),
 * ]
 * ```
 * @param actions The row actions.
 * @param options Column settings that override the defaults.
 * @returns The column definition.
 */
export function actionsColumn<T>(
  actions: MnTableRowAction<T>[],
  options: Partial<Omit<ColumnBase<T>, 'actions'>> = {},
): ColumnDefinition<T> {
  return {
    key: 'actions',
    headerKey: 'common.actions',
    align: 'left',
    ...options,
    actions,
  } as ColumnDefinition<T>;
}
