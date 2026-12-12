import {
  MnCollectionState,
  MnCollectionStore,
  MnPagedCollection,
  MnPagedQuery,
} from 'mn-angular-lib';

/** A promise with its resolver exposed, to finish loads in any order. */
function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('MnCollectionStore', () => {
  it('starts LOADING with no rows, or RETRIEVED with initial rows', () => {
    expect(new MnCollectionStore<number>().state()).toBe(MnCollectionState.LOADING);
    const seeded = new MnCollectionStore<number>([1]);
    expect(seeded.state()).toBe(MnCollectionState.RETRIEVED);
    expect(seeded.rows()).toEqual([1]);
  });

  it('applies a page and its total', async () => {
    const store = new MnCollectionStore<number>();
    await store.load(async () => ({ data: [1, 2], totalItems: 40 }));
    expect(store.rows()).toEqual([1, 2]);
    expect(store.totalItems()).toBe(40);
    expect(store.state()).toBe(MnCollectionState.RETRIEVED);
  });

  it('keeps the rows and the state while a reload is in flight', async () => {
    const store = new MnCollectionStore<number>([1]);
    const next = deferred<number[]>();
    const loading = store.load(() => next.promise);
    expect(store.state()).toBe(MnCollectionState.RETRIEVED);
    expect(store.rows()).toEqual([1]);
    next.resolve([2]);
    await loading;
    expect(store.rows()).toEqual([2]);
  });

  it('drops a response that a later load overtook', async () => {
    const store = new MnCollectionStore<string>();
    const slow = deferred<string[]>();
    const fast = deferred<string[]>();
    const first = store.load(() => slow.promise);
    const second = store.load(() => fast.promise);
    fast.resolve(['new']);
    await second;
    slow.resolve(['old']);
    expect(await first).toBe(false);
    expect(store.rows()).toEqual(['new']);
  });

  it('turns ERROR when the first load fails, and reports the error', async () => {
    const store = new MnCollectionStore<number>();
    const errors: unknown[] = [];
    await store.load(
      async () => {
        throw new Error('offline');
      },
      (e) => errors.push(e),
    );
    expect(store.state()).toBe(MnCollectionState.ERROR);
    expect(store.rows()).toEqual([]);
    expect(errors.length).toBe(1);
  });

  it('keeps the rows on screen when a refresh fails, and still reports the error', async () => {
    const store = new MnCollectionStore<number>([1]);
    const errors: unknown[] = [];
    expect(
      await store.load(
        async () => {
          throw new Error('offline');
        },
        (e) => errors.push(e),
      ),
    ).toBe(false);
    expect(store.state()).toBe(MnCollectionState.RETRIEVED);
    expect(store.rows()).toEqual([1]);
    expect(errors.length).toBe(1);
  });

  it('turns ERROR when a load after markLoading fails: the rows on screen are the wrong page', async () => {
    const store = new MnCollectionStore<number>([1]);
    store.markLoading();
    await store.load(async () => {
      throw new Error('offline');
    });
    expect(store.state()).toBe(MnCollectionState.ERROR);
    expect(store.rows()).toEqual([]);
  });

  it('aborts the signal of a load once a newer load or a set() overtakes it', async () => {
    const store = new MnCollectionStore<number>();
    const signals: AbortSignal[] = [];
    const pending = deferred<number[]>();
    void store.load((signal) => {
      signals.push(signal);
      return pending.promise;
    });
    void store.load((signal) => {
      signals.push(signal);
      return pending.promise;
    });
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    store.set([7]);
    expect(signals[1].aborted).toBe(true);
  });
});

describe('MnPagedCollection', () => {
  /**
   * @returns A paged collection whose loader records every query.
   */
  function make(): {
    paged: MnPagedCollection<number>;
    queries: MnPagedQuery[];
  } {
    const queries: MnPagedQuery[] = [];
    const paged = new MnPagedCollection<number>({
      pageSize: 25,
      load: async (q) => {
        queries.push(q);
        return { data: [q.page], totalItems: 100 };
      },
    });
    return { paged, queries };
  }

  it('wires server pagination into the data source', () => {
    const { paged } = make();
    expect(paged.source.paginationMode).toBe('paginated');
    expect(paged.source.pageSize).toBe(25);
    expect(paged.source.rows).toBe(paged.rows);
  });

  it('fetches the requested page and shows the skeleton meanwhile', async () => {
    const { paged, queries } = make();
    await paged.reload();
    paged.source.onPageChange(3);
    expect(paged.state()).toBe(MnCollectionState.LOADING);
    await Promise.resolve();
    await Promise.resolve();
    expect(queries.at(-1)).toEqual({ page: 3, pageSize: 25, search: '', filters: [] });
  });

  it('starts again at page 1 on a new search, filter or page size', async () => {
    const { paged, queries } = make();
    paged.source.onPageChange(4);
    paged.source.onServerSearch('ada');
    expect(queries.at(-1)).toEqual({ page: 1, pageSize: 25, search: 'ada', filters: [] });
    paged.source.onPageChange(2);
    paged.source.onColumnFilterChange([{ key: 'role', type: 'select', value: 'admin' }]);
    expect(queries.at(-1)?.page).toBe(1);
    expect(queries.at(-1)?.filters.length).toBe(1);
    paged.source.onPageSizeChange(50);
    expect(queries.at(-1)).toEqual(expect.objectContaining({ page: 1, pageSize: 50 }));
  });

  it('hands the loader an abort signal that a newer page aborts', () => {
    const signals: AbortSignal[] = [];
    const paged = new MnPagedCollection<number>({
      load: (_q, signal) => {
        signals.push(signal);
        return new Promise(() => undefined);
      },
    });
    paged.source.onPageChange(2);
    paged.source.onPageChange(3);
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
  });

  it('reload keeps the current rows on screen', async () => {
    const { paged } = make();
    await paged.reload();
    const loading = paged.reload();
    expect(paged.state()).toBe(MnCollectionState.RETRIEVED);
    expect(paged.rows()).toEqual([1]);
    await loading;
  });
});
