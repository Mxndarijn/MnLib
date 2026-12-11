import { Component, computed, provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MnCollectionState, MnCollectionStore, MnLanguageService, MnTable, TableDataSource } from 'mn-angular-lib';

/** A plain row with an `id`, so the default `getID` applies. */
type Row = { id: number; name: string };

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
 * How the table treats its v3 data source: load-more rows that survive an edit, a data source
 * swapped after init, a debounced server search, rows without an id, and texts resolved at
 * render time instead of being written into the consumer's object.
 */
describe('MnTable data source (zoneless change detection)', () => {
  let fixture: ComponentFixture<HostComponent>;

  /** Columns every source in this spec shares. */
  const columns: TableDataSource<Row>['columns'] = [{ key: 'name', header: 'Name', cell: (row) => row.name }];

  /**
   * Renders the table on a source.
   * @param source The data source.
   */
  async function render(source: TableDataSource<Row>): Promise<void> {
    fixture.componentInstance.source.set(source);
    fixture.autoDetectChanges();
    await fixture.whenStable();
  }

  /** @returns The table component. */
  function table(): MnTable<Row> {
    return fixture.debugElement.query(By.directive(MnTable)).componentInstance as MnTable<Row>;
  }

  /** @returns The text of the rendered body rows. */
  function bodyText(): string {
    return (fixture.nativeElement.querySelector('tbody')?.textContent ?? '').trim();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideZonelessChangeDetection(), provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  });

  afterEach(() => fixture.destroy());

  it('writes load-more rows into a writable rows signal, so an edit through the store keeps them', async () => {
    const store = new MnCollectionStore<Row>([{ id: 1, name: 'Ada' }]);
    await render({
      ...store.source,
      canSearch: false,
      columns,
      paginationMode: 'load-more',
      loadAdditionalRows: async () => [{ id: 2, name: 'Grace' }],
    });

    table().loadMoreRows();
    await fixture.whenStable();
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

    table().loadMoreRows();
    await fixture.whenStable();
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

    table().onSearch('a');
    table().onSearch('ad');
    table().onSearch('ada');
    expect(searches).toEqual([]);
    expect(table().searchValue).toBe('ada');

    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(searches).toEqual(['ada']);

    // Typing a letter and erasing it again sends nothing new.
    table().onSearch('adam');
    table().onSearch('ada');
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(searches).toEqual(['ada']);
  });

  it('reports rows without an id once in dev mode', async () => {
    const errors = spyOn(console, 'error');
    await render({
      rows: signal([{ name: 'Ada' } as Row, { name: 'Grace' } as Row]),
      canSearch: false,
      columns,
    });
    const reports = errors.calls.allArgs().filter(([message]) => String(message).includes("has no 'id'"));
    expect(reports.length).toBe(1);
  });

  it('translates column headers and filter placeholders without writing into the columns', async () => {
    TestBed.inject(MnLanguageService).registerTranslations('en', { x: { name: 'Full name', any: 'Anyone' } });
    const column: TableDataSource<Row>['columns'][number] = {
      key: 'name',
      headerKey: 'x.name',
      filterPlaceholderKey: 'x.any',
      cell: (row) => row.name,
    };
    await render({ rows: signal([{ id: 1, name: 'Ada' }]), canSearch: false, columns: [column] });

    expect(fixture.nativeElement.querySelector('thead')?.textContent).toContain('Full name');
    expect(table().filterPlaceholderText(column)).toBe('Anyone');
    expect(column.header).toBeUndefined();
    expect(column.filterPlaceholder).toBeUndefined();
  });

  it('translates the error message and labels at render time without writing into the source', async () => {
    TestBed.inject(MnLanguageService).registerTranslations('en', { x: { broken: 'Broken', more: 'More' } });
    const source: TableDataSource<Row> = {
      rows: signal<Row[]>([]),
      state: signal(MnCollectionState.ERROR),
      canSearch: false,
      columns,
      errorMessageKey: 'x.broken',
      labels: { loadMoreKey: 'x.more' },
    };
    await render(source);

    expect(fixture.nativeElement.textContent).toContain('Broken');
    expect(source.errorMessage).toBeUndefined();
    expect(source.labels?.loadMore).toBeUndefined();
    expect(table().resolvedLabels?.loadMore).toBe('More');
  });
});
