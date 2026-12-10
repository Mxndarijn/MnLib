import {signal, WritableSignal} from '@angular/core';
import {MnCollectionState, PaginationMode} from '../mn-collection/mn-collection.types';
import {MnColumnFilter} from '../mn-table/mn-table.types';

/** One page of a collection as a fetch returns it: the rows, and the server's total when it pages. */
export type MnCollectionPage<T> = {
  /** Rows of this page. */
  data: T[];
  /** Total number of items across every page (server-side pagination). */
  totalItems?: number;
};

/** The data-source fields a {@link MnCollectionStore} drives. */
export type MnStoreSource<T> = {
  rows: WritableSignal<T[]>;
  state: WritableSignal<MnCollectionState>;
  totalItems: WritableSignal<number | undefined>;
};

/**
 * Owns the three signals a collection data source reads, `rows`, `state` and `totalItems`, and
 * drives them through a load:
 *
 * ```ts
 * readonly members = new MnCollectionStore<Member>();
 * dataSource: TableDataSource<Member> = { ...this.members.source, columns: [...] };
 * ngOnInit() { this.members.load(() => this.api.members()); }
 * ```
 *
 * It starts in LOADING, so the skeleton shows until the first load lands. Later loads keep the
 * current rows on screen until the new ones arrive (stale-while-revalidate): a refresh after an
 * edit does not flash to skeletons and back. A response that a newer load has overtaken is
 * dropped, so a slow first search can never overwrite a fast second one.
 *
 * Plain signals, so it needs no injection context: a field initialiser is fine.
 */
export class MnCollectionStore<T> {
  /** The rows. */
  readonly rows: WritableSignal<T[]>;
  /** Lifecycle state: LOADING until the first load lands, then RETRIEVED or ERROR. */
  readonly state = signal<MnCollectionState>(MnCollectionState.LOADING);
  /** The server's total, once a load reported one. */
  readonly totalItems = signal<number | undefined>(undefined);

  /** The fields to spread into a data source: `{ ...store.source, columns }`. */
  readonly source: MnStoreSource<T>;

  /** Bumped per load, so a response that a later load overtook is discarded. */
  private ticket = 0;

  /**
   * @param initialRows Rows to start with. Given, the store starts RETRIEVED instead of LOADING.
   */
  constructor(initialRows?: T[]) {
    this.rows = signal(initialRows ?? []);
    if (initialRows) this.state.set(MnCollectionState.RETRIEVED);
    this.source = {rows: this.rows, state: this.state, totalItems: this.totalItems};
  }

  /**
   * Loads the rows. Skeletons show only while there are no rows yet; otherwise the current rows
   * stay until the new ones land. On failure the rows empty, the state turns ERROR (the
   * collection shows its error placeholder) and `onError` gets the error.
   * @param fetch Loads the rows: a plain array, or a page with its total.
   * @param onError Reporter for a failed load (log, toast).
   * @returns Whether this load's result was applied (false when it failed or was overtaken).
   */
  async load(
    fetch: () => Promise<T[] | MnCollectionPage<T>>,
    onError?: (error: unknown) => void,
  ): Promise<boolean> {
    const ticket = ++this.ticket;
    if (this.rows().length === 0) this.state.set(MnCollectionState.LOADING);
    try {
      const result = await fetch();
      if (ticket !== this.ticket) return false;
      const page = Array.isArray(result) ? {data: result} : result;
      if (page.totalItems != null) this.totalItems.set(page.totalItems);
      this.rows.set(page.data);
      this.state.set(MnCollectionState.RETRIEVED);
      return true;
    } catch (error) {
      if (ticket !== this.ticket) return false;
      this.rows.set([]);
      this.state.set(MnCollectionState.ERROR);
      onError?.(error);
      return false;
    }
  }

  /** Shows the skeleton now, ahead of a load started elsewhere (a page change, a new search). */
  markLoading(): void {
    this.state.set(MnCollectionState.LOADING);
  }

  /**
   * Replaces the rows directly, for data that is already at hand.
   * @param rows The new rows.
   * @param totalItems The new server total, if it changed.
   */
  set(rows: T[], totalItems?: number): void {
    this.ticket++;
    if (totalItems != null) this.totalItems.set(totalItems);
    this.rows.set(rows);
    this.state.set(MnCollectionState.RETRIEVED);
  }

  /**
   * Updates the rows in place (an edit, a removal) without a round trip.
   * @param fn Maps the current rows to the new ones.
   */
  update(fn: (rows: T[]) => T[]): void {
    this.rows.update(fn);
  }
}

/** What a server-paged collection asks its loader for. */
export type MnPagedQuery = {
  /** 1-based page number. */
  page: number;
  /** Rows per page. */
  pageSize: number;
  /** The search term, `''` when none. */
  search: string;
  /** The active column filters (only those that are set). */
  filters: MnColumnFilter[];
};

/** Options of a {@link MnPagedCollection}. */
export type MnPagedCollectionOptions<T> = {
  /** Fetches one page. */
  load: (query: MnPagedQuery) => Promise<MnCollectionPage<T>>;
  /** Rows per page to start with. Defaults to 10. */
  pageSize?: number;
  /** Choices of the rows-per-page selector. Defaults to the collection's own (5, 10, 25, 50). */
  pageSizeOptions?: number[];
  /** Reporter for a failed load (log, toast). */
  onError?: (error: unknown) => void;
};

/** The data-source fields a {@link MnPagedCollection} wires: spread them in. */
export type MnPagedSource<T> = MnStoreSource<T> & {
  paginationMode: PaginationMode;
  pageSize: number;
  pageSizeOptions?: number[];
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onServerSearch: (search: string) => void;
  onColumnFilterChange: (filters: MnColumnFilter[]) => void;
};

/**
 * A server-paged collection: a {@link MnCollectionStore} that also owns the query (page, page
 * size, search, column filters) and reloads when the collection changes any of them. Spread
 * {@link source} into a table, list or grid data source and call {@link reload} once:
 *
 * ```ts
 * readonly history = new MnPagedCollection<Entry>({
 *   pageSize: 25,
 *   load: (q) => this.api.history({ page: q.page, limit: q.pageSize, search: q.search }),
 * });
 * dataSource: TableDataSource<Entry> = { ...this.history.source, columns: [...] };
 * ngOnInit() { this.history.reload(); }
 * ```
 *
 * A page, search, page-size or filter change shows the skeleton and fetches; {@link reload}
 * (after an edit) keeps the current rows on screen until the new page arrives. A new search or
 * filter starts again at page 1, as the collection itself does.
 */
export class MnPagedCollection<T> extends MnCollectionStore<T> {
  /** The current 1-based page. */
  readonly page = signal(1);
  /** Rows per page. */
  readonly pageSize: WritableSignal<number>;
  /** The current search term. */
  readonly search = signal('');
  /** The active column filters. */
  readonly filters = signal<MnColumnFilter[]>([]);

  /** The data-source fields this collection drives. */
  override readonly source: MnPagedSource<T>;

  /**
   * @param options The loader and the starting page size.
   */
  constructor(private readonly options: MnPagedCollectionOptions<T>) {
    super();
    this.pageSize = signal(options.pageSize ?? 10);
    this.source = {
      rows: this.rows,
      state: this.state,
      totalItems: this.totalItems,
      paginationMode: 'paginated',
      pageSize: this.pageSize(),
      pageSizeOptions: options.pageSizeOptions,
      onPageChange: (page) => {
        this.page.set(page);
        this.refetch();
      },
      onPageSizeChange: (size) => {
        this.pageSize.set(size);
        this.page.set(1);
        this.refetch();
      },
      onServerSearch: (search) => {
        this.search.set(search ?? '');
        this.page.set(1);
        this.refetch();
      },
      onColumnFilterChange: (filters) => {
        this.filters.set(filters);
        this.page.set(1);
        this.refetch();
      },
    };
  }

  /** The query the next load sends. */
  get query(): MnPagedQuery {
    return {page: this.page(), pageSize: this.pageSize(), search: this.search(), filters: this.filters()};
  }

  /**
   * Fetches the current page again, keeping the rows on screen until it lands. Call it once to
   * load the first page, and after anything that changes the data (a create, an edit).
   * @returns Whether the result was applied.
   */
  reload(): Promise<boolean> {
    return this.load(() => this.options.load(this.query), this.options.onError);
  }

  /** Shows the skeleton and fetches: what a page, search or filter change does. */
  private refetch(): void {
    this.markLoading();
    void this.reload();
  }
}
