import { Component, computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import {
  MnCollectionState,
  MnCollectionStore,
  MnLanguageService,
  MnTable,
  TableDataSource,
} from 'mn-angular-lib';

/** A plain row with an `id`, so the default `getID` applies. */
type Row = {
  id: number;
  name: string;
};

/** Hosts a table on a data source the test swaps in, the way a zoneless app does. */
@Component({
  standalone: true,
  imports: [MnTable],
  template: `<div style="width: 1000px"><mn-table [dataSource]="source()"></mn-table></div>`,
})
class HostComponent {
  readonly source = signal<TableDataSource<Row>>({
    rows: signal<Row[]>([]),
    canSearch: false,
    columns: [{ key: 'name', header: 'Name', cell: (row) => row.name }],
  });
}

/**
 * The v3 data-source contract: rows, state and total are signals, and writing them repaints the
 * table with no `detectChanges()`, no re-emit and no effect in the consumer. Also: load-more rows
 * that survive an edit, a source swapped after init, a debounced server search, rows without an
 * id, and texts resolved at render time instead of being written into the consumer's object.
 */
describe('MnTable data source', () => {
  let fixture: ComponentFixture<HostComponent>;

  /** Columns every source in this spec shares. */
  const columns: TableDataSource<Row>['columns'] = [
    { key: 'name', header: 'Name', cell: (row) => row.name },
  ];

  /**
   * Renders the table on a source.
   * @param source The data source.
   */
  async function render(source: TableDataSource<Row>): Promise<void> {
    fixture.componentInstance.source.set(source);
    await fixture.whenStable();
  }

  /** @returns The text of the rendered body rows. */
  function bodyText(): string {
    return (fixture.nativeElement.querySelector('tbody')?.textContent ?? '').trim();
  }

  /** @returns The button whose text is `label`, or null. */
  function button(label: string): HTMLButtonElement | null {
    return (
      (Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[]).find(
        (b) => b.textContent?.trim() === label,
      ) ?? null
    );
  }

  /** Taps "Load more" and waits for the rows it adds. */
  async function loadMore(label = 'Load more'): Promise<void> {
    button(label)!.click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  /** Types into the search box without waiting for its debounce. */
  function type(term: string): void {
    const input = fixture.nativeElement.querySelector('#mn-table-search') as HTMLInputElement;
    input.value = term;
    input.dispatchEvent(new Event('input'));
  }

  /** Waits past the 300ms search debounce. */
  const pastDebounce = () => new Promise((resolve) => setTimeout(resolve, 350));

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  });

  afterEach(() => fixture.destroy());

  describe('bound to a store', () => {
    let store: MnCollectionStore<Row>;

    beforeEach(async () => {
      store = new MnCollectionStore<Row>();
      await render({
        ...store.source,
        canSearch: false,
        columns: [{ key: 'name', headerKey: 'x.name', cell: (row) => row.name }],
        empty: { titleKey: 'Nothing here' },
        errorMessage: 'Broken',
      });
    });

    it('shows skeletons until the store loads, then the rows', async () => {
      expect(fixture.nativeElement.querySelector('mn-skeleton')).not.toBeNull();

      await store.load(async () => [{ id: 1, name: 'Ada' }]);
      await fixture.whenStable();

      expect(fixture.nativeElement.querySelector('mn-skeleton')).toBeNull();
      expect(bodyText()).toContain('Ada');
    });

    it('repaints when the rows signal changes', async () => {
      store.set([{ id: 1, name: 'Ada' }]);
      await fixture.whenStable();
      expect(bodyText()).toContain('Ada');

      store.update((rows) => [...rows, { id: 2, name: 'Grace' }]);
      await fixture.whenStable();
      expect(bodyText()).toContain('Grace');
    });

    it('renders the built-in empty state once an empty load lands', async () => {
      await store.load(async () => []);
      await fixture.whenStable();
      expect(fixture.nativeElement.textContent).toContain('Nothing here');
    });

    it('shows the error placeholder when only the state signal flips', async () => {
      await store.load(async () => {
        throw new Error('offline');
      });
      await fixture.whenStable();
      expect(fixture.nativeElement.textContent).toContain('Broken');
    });
  });

  it('writes load-more rows into a writable rows signal, so an edit through the store keeps them', async () => {
    TestBed.inject(MnLanguageService).registerTranslations('en', { x: { more: 'More' } });
    const store = new MnCollectionStore<Row>([{ id: 1, name: 'Ada' }]);
    const source: TableDataSource<Row> = {
      ...store.source,
      canSearch: false,
      columns,
      paginationMode: 'load-more',
      loadAdditionalRows: async () => [{ id: 2, name: 'Grace' }],
      labels: { loadMoreKey: 'x.more' },
    };
    await render(source);

    // The label is resolved at render time, not written into the consumer's labels.
    await loadMore('More');
    expect(source.labels?.loadMore).toBeUndefined();
    expect(store.rows().map((r) => r.id)).toEqual([1, 2]);

    store.update((rows) => rows.map((r) => (r.id === 1 ? { ...r, name: 'Ada L.' } : r)));
    await fixture.whenStable();
    expect(bodyText()).toContain('Ada L.');
    expect(bodyText()).toContain('Grace');
  });

  it('keeps load-more rows of a read-only (computed) rows signal across a source change', async () => {
    const base = signal<Row[]>([{ id: 1, name: 'Ada' }]);
    await render({
      rows: computed(() => base()),
      canSearch: false,
      columns,
      paginationMode: 'load-more',
      loadAdditionalRows: async () => [{ id: 2, name: 'Grace' }],
    });

    await loadMore();
    base.set([{ id: 1, name: 'Ada L.' }]);
    await fixture.whenStable();

    expect(bodyText()).toContain('Ada L.');
    expect(bodyText()).toContain('Grace');
  });

  it('follows a data source swapped after init', async () => {
    await render({ rows: signal([{ id: 1, name: 'Ada' }]), canSearch: false, columns });
    expect(bodyText()).toContain('Ada');

    await render({ rows: signal([{ id: 2, name: 'Grace' }]), canSearch: false, columns });
    expect(bodyText()).toContain('Grace');
    expect(bodyText()).not.toContain('Ada');
  });

  it('hands the server one debounced search, not one per keystroke', async () => {
    const searches: string[] = [];
    await render({
      rows: signal([{ id: 1, name: 'Ada' }]),
      canSearch: true,
      columns,
      onServerSearch: (term) => searches.push(term),
    });

    type('a');
    type('ad');
    type('ada');
    expect(searches).toEqual([]);

    await pastDebounce();
    expect(searches).toEqual(['ada']);

    // Typing a letter and erasing it again sends nothing new.
    type('adam');
    type('ada');
    await pastDebounce();
    expect(searches).toEqual(['ada']);
  });

  it('reports rows without an id once in dev mode', async () => {
    const errors = vi.spyOn(console, 'error').mockReturnValue(undefined);
    await render({
      rows: signal([{ name: 'Ada' } as Row, { name: 'Grace' } as Row]),
      canSearch: false,
      columns,
    });
    const reports = vi
      .mocked(errors)
      .mock.calls.filter(([message]) => String(message).includes("has no 'id'"));
    expect(reports.length).toBe(1);
  });

  it('translates column headers and filter placeholders without writing into the columns', async () => {
    TestBed.inject(MnLanguageService).registerTranslations('en', {
      x: { name: 'Full name', any: 'Anyone' },
    });
    const column: TableDataSource<Row>['columns'][number] = {
      key: 'name',
      headerKey: 'x.name',
      filterable: true,
      filterPlaceholderKey: 'x.any',
      cell: (row) => row.name,
    };
    await render({ rows: signal([{ id: 1, name: 'Ada' }]), canSearch: false, columns: [column] });

    expect(fixture.nativeElement.querySelector('thead')?.textContent).toContain('Full name');
    expect(
      fixture.nativeElement
        .querySelector('#mn-table-filter-inline-name')
        ?.getAttribute('placeholder'),
    ).toBe('Anyone');
    expect(column.header).toBeUndefined();
    expect(column.filterPlaceholder).toBeUndefined();
  });

  it('translates the error message at render time without writing into the source', async () => {
    TestBed.inject(MnLanguageService).registerTranslations('en', { x: { broken: 'Broken' } });
    const source: TableDataSource<Row> = {
      rows: signal<Row[]>([]),
      state: signal(MnCollectionState.ERROR),
      canSearch: false,
      columns,
      errorMessageKey: 'x.broken',
    };
    await render(source);

    expect(fixture.nativeElement.textContent).toContain('Broken');
    expect(source.errorMessage).toBeUndefined();
  });
});
