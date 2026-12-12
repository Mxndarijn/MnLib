import { signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MnCollectionState, MnTable, TableDataSource } from 'mn-angular-lib';

/** Minimal row shape used by the search auto-enable tests. */
type Row = {
  id: string;
  name: string;
};

/**
 * Builds `count` rows named `Row 1` … `Row n`.
 * @param count Number of rows to build.
 */
function makeRows(count: number): Row[] {
  return Array.from({ length: count }, (_, i) => ({ id: String(i + 1), name: `Row ${i + 1}` }));
}

/**
 * Verifies the search box's auto-enable rule on {@link MnTable}: with `canSearch` unset the
 * box appears once the row count reaches the threshold (default 8), only when the source can
 * actually search, and an explicit `canSearch` always wins. Mirrors the mn-select /
 * mn-multi-select `searchable` / `searchThreshold` contract.
 */
describe('MnTable search auto-enable', () => {
  let fixture: ComponentFixture<MnTable<Row>>;

  /**
   * Builds a table data source over `rowCount` rows with a client search predicate.
   * @param rowCount Number of rows to seed.
   * @param extra Fields merged over the defaults (e.g. `canSearch`, `searchThreshold`).
   */
  function makeDataSource(
    rowCount: number,
    extra: Partial<TableDataSource<Row>> = {},
  ): TableDataSource<Row> {
    return {
      rows: signal<Row[]>(makeRows(rowCount)),
      getID: (row) => row.id,
      columns: [{ key: 'name', header: 'Name', cell: (row) => row.name }],
      emptyMessage: 'No items',
      state: signal(MnCollectionState.RETRIEVED),
      paginationMode: 'none',
      isInSearch: (row, term) => row.name.toLowerCase().includes(term),
      ...extra,
    };
  }

  /** The toolbar's search input, or `null` when the box is not rendered. */
  function searchInput(): HTMLInputElement | null {
    return fixture.nativeElement.querySelector('input[type="search"]');
  }

  /** Hands the table a data source and waits for the render. */
  async function render(source: TableDataSource<Row>): Promise<void> {
    fixture.componentRef.setInput('dataSource', source);
    await fixture.whenStable();
  }

  /** Types a term into the search box and waits out its debounce. */
  async function type(term: string): Promise<void> {
    const input = searchInput()!;
    input.value = term;
    input.dispatchEvent(new Event('input'));
    await new Promise((resolve) => setTimeout(resolve, 350));
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MnTable],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(MnTable<Row>);
  });

  it('hides the search box below the default threshold when canSearch is unset', async () => {
    await render(makeDataSource(7));

    expect(searchInput()).toBeNull();
  });

  it('shows the search box once the row count reaches the default threshold of 8', async () => {
    await render(makeDataSource(8));

    expect(searchInput()).not.toBeNull();
  });

  it('honours a custom searchThreshold', async () => {
    await render(makeDataSource(3, { searchThreshold: 3 }));

    expect(searchInput()).not.toBeNull();
  });

  it('never auto-enables when the source has no way to search', async () => {
    await render(makeDataSource(20, { isInSearch: undefined }));

    expect(searchInput()).toBeNull();
  });

  it('auto-enables for a server-searched source without a client predicate', async () => {
    await render(makeDataSource(8, {
      isInSearch: undefined,
      onServerSearch: () => undefined,
    }));

    expect(searchInput()).not.toBeNull();
  });

  it('counts totalItems, not the current page, for a server-paginated source', async () => {
    await render(makeDataSource(5, {
      paginationMode: 'paginated',
      totalItems: signal<number | undefined>(40),
      onPageChange: () => undefined,
    }));

    expect(searchInput()).not.toBeNull();
  });

  it('lets an explicit canSearch: false suppress the box on a long list', async () => {
    await render(makeDataSource(20, { canSearch: false }));

    expect(searchInput()).toBeNull();
  });

  it('lets an explicit canSearch: true force the box on a short list', async () => {
    await render(makeDataSource(2, { canSearch: true }));

    expect(searchInput()).not.toBeNull();
  });

  it('keeps the box while a term is typed even if the rows drop below the threshold', async () => {
    const ds = makeDataSource(8);
    await render(ds);

    await type('Row 1');
    // A server-side search would replace rows with the (shorter) result set.
    (ds.rows as WritableSignal<Row[]>).set(makeRows(2));
    await fixture.whenStable();

    expect(searchInput()).not.toBeNull();
  });

  it('filters rows through isInSearch once auto-enabled', async () => {
    await render(makeDataSource(10));

    await type('row 10');

    const shown = Array.from(fixture.nativeElement.querySelectorAll('tbody tr'))
      .map((row) => (row as HTMLElement).textContent?.trim());
    expect(shown).toEqual(['Row 10']);
  });

  // The search box is a text field, and a cleared text field emits null: the no-match check
  // read `.length` off it and threw in change detection.
  it('clears a client search without throwing and shows every row again', async () => {
    await render(makeDataSource(10, { empty: { titleKey: 'empty.title' } }));
    const errors = vi.spyOn(console, 'error');

    await type('nobody');
    await type('');

    expect(errors).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(10);
  });

  it('hands a server search an empty term, not null, when the box is cleared', async () => {
    const onServerSearch = vi.fn();
    await render(makeDataSource(10, { onServerSearch, empty: { titleKey: 'empty.title' } }));
    const errors = vi.spyOn(console, 'error');

    await type('nobody');
    await type('');

    expect(errors).not.toHaveBeenCalled();
    expect(onServerSearch).toHaveBeenLastCalledWith('');
  });
});
