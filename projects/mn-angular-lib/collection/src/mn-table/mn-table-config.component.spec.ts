import { ChangeDetectorRef, signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MnCollectionState, MnLanguageService, MnTable, TableDataSource } from 'mn-angular-lib';

/** Minimal row shape used by the configuration tests. */
type Row = {
  id: string;
  name: string;
};

/**
 * Covers what {@link MnTable} does with a *misconfigured* data source.
 *
 * A misconfiguration used to throw out of `ngOnInit`, which aborted the rest of
 * init: the rows were never filtered and the `rows` subscription was never
 * made, so the table rendered a permanently empty body that only filled in once
 * some later interaction (typing in the search box, changing a column filter)
 * happened to run the filter pass. That looked like a broken table rather than a
 * bad config — especially inside a modal, where the thrown error is easy to miss.
 * These tests pin the current contract: report loudly, repair, keep rendering.
 */
describe('MnTable data source configuration', () => {
  let fixture: ComponentFixture<MnTable<Row>>;
  let rows: WritableSignal<Row[]>;

  const ROWS: Row[] = [
    { id: '1', name: 'Alice' },
    { id: '2', name: 'Bob' },
  ];

  /** Builds a table data source with the given overrides applied. */
  function makeDataSource(overrides: Partial<TableDataSource<Row>> = {}): TableDataSource<Row> {
    return {
      rows: rows,
      getID: (row) => row.id,
      columns: [{ key: 'name', header: 'Name', cell: (row) => row.name }],
      emptyMessage: 'No items',
      state: signal(MnCollectionState.RETRIEVED),
      canSearch: false,
      ...overrides,
    };
  }

  /** Hands the table a data source, as a host binding would, and waits for the render. */
  async function render(source: TableDataSource<Row>): Promise<void> {
    fixture.componentRef.setInput('dataSource', source);
    await fixture.whenStable();
  }

  /** The table's row checkboxes, named by `selectionLabel`. */
  function checkbox(name: string): HTMLInputElement {
    return fixture.nativeElement.querySelector(
      `tbody input[type="checkbox"][aria-label="${name}"]`,
    );
  }

  /** The names on the selection summary's tags. */
  function tagNames(): string[] {
    return Array.from(fixture.nativeElement.querySelectorAll('ul li span.truncate')).map(
      (tag) => (tag as HTMLElement).textContent?.trim() ?? '',
    );
  }

  beforeEach(async () => {
    rows = signal<Row[]>([...ROWS]);
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    await TestBed.configureTestingModule({
      imports: [MnTable],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(MnTable<Row>);
  });

  it('reports a server-paginated source with no callbacks, degrades it to client-side and still renders', async () => {
    const ds = makeDataSource({ paginationMode: 'paginated', pageSize: 5 });
    await render(ds);

    expect(ds.paginationMode).toBe('client-side-pagination');
    expect(fixture.nativeElement.textContent).toContain('Alice');
    expect(fixture.nativeElement.textContent).toContain('Bob');
    expect(fixture.nativeElement.textContent).not.toContain('No items');
    expect(console.error).toHaveBeenCalled();
  });

  it('keeps server-side pagination when the full contract is provided', async () => {
    const ds = makeDataSource({
      paginationMode: 'paginated',
      pageSize: 5,
      totalItems: signal<number | undefined>(40),
      onPageChange: () => undefined,
    });
    await render(ds);

    expect(ds.paginationMode).toBe('paginated');
    expect(console.error).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Alice');
  });

  it('widens pageSizeOptions to include an off-list pageSize instead of failing', async () => {
    const ds = makeDataSource({
      paginationMode: 'client-side-pagination',
      pageSize: 8,
    });
    await render(ds);

    expect(ds.pageSizeOptions).toContain(8);
    expect(fixture.nativeElement.textContent).toContain('Alice');
    expect(console.error).toHaveBeenCalled();
  });

  it('degrades load-more with no load mechanism to no pagination', async () => {
    const ds = makeDataSource({ paginationMode: 'load-more' });
    await render(ds);

    expect(ds.paginationMode).toBe('none');
    expect(fixture.nativeElement.textContent).toContain('Alice');
  });

  it('applies table-fixed only for the fixed column layout', async () => {
    await render(makeDataSource({ appearance: { layout: 'fixed' } }));

    const table: HTMLTableElement = fixture.nativeElement.querySelector('table');
    expect(table.classList).toContain('table-fixed');
    // Cell text is truncated rather than allowed to widen the column, and the full
    // value stays reachable as a tooltip.
    const cell: HTMLTableCellElement = fixture.nativeElement.querySelector('tbody td');
    expect(cell.classList).toContain('truncate');
    expect(cell.getAttribute('title')).toBe('Alice');
  });

  it('hides responsive columns behind container queries, not viewport ones', async () => {
    await render(
      makeDataSource({
        columns: [
          { key: 'name', header: 'Name', cell: (row) => row.name },
          { key: 'sm', header: 'Sm', cell: () => 'sm', hiddenBelow: 'sm' },
          { key: 'md', header: 'Md', cell: () => 'md', hiddenBelow: 'md' },
          { key: 'lg', header: 'Lg', cell: () => 'lg', hiddenBelow: 'lg' },
        ],
      }),
    );

    // The table's chrome must declare itself a container, or the `@` variants below
    // have nothing to measure and would never match.
    expect(fixture.nativeElement.querySelector('.\\@container')).toBeTruthy();

    const classesFor = (key: string): string => {
      const index = ['name', 'sm', 'md', 'lg'].indexOf(key);
      const cells = fixture.nativeElement.querySelectorAll('tbody tr:first-child td');
      return (cells[index] as HTMLElement).className;
    };

    // Container thresholds, deliberately below the viewport breakpoints of the same
    // name: a page table sits inside a sidebar + padding and never gets the full
    // window, so reusing 1024px for `lg` would hide the column on a 1280px screen.
    expect(classesFor('sm')).toContain('@min-[480px]:table-cell');
    expect(classesFor('md')).toContain('@min-[640px]:table-cell');
    expect(classesFor('lg')).toContain('@min-[800px]:table-cell');
    // No viewport-scoped variant may survive, or a modal would reveal columns it
    // has no room for.
    for (const key of ['sm', 'md', 'lg']) {
      expect(classesFor(key)).not.toMatch(/(^|\s)(sm|md|lg):table-cell/);
    }
    expect(classesFor('name')).not.toContain('hidden');
  });

  it('leaves column widths content-driven for the explicit auto layout', async () => {
    await render(makeDataSource({ appearance: { layout: 'auto' } }));

    const table: HTMLTableElement = fixture.nativeElement.querySelector('table');
    expect(table.classList).not.toContain('table-fixed');
    const cell: HTMLTableCellElement = fixture.nativeElement.querySelector('tbody td');
    expect(cell.classList).not.toContain('truncate');
    expect(cell.getAttribute('title')).toBeNull();
  });

  it('measures widths with the automatic layout before pinning them', async () => {
    // While the rows are still loading there is nothing worth measuring: the
    // skeleton placeholders would pin the bars' widths instead of the data's.
    await render(makeDataSource({ state: signal(MnCollectionState.LOADING) }));

    const table: HTMLTableElement = fixture.nativeElement.querySelector('table');
    expect(table.classList).not.toContain('table-fixed');
  });

  it('pins the measured widths once real rows are on screen, by default', async () => {
    await render(
      makeDataSource({
        columns: [
          { key: 'name', header: 'Name', cell: (row) => row.name },
          {
            key: 'note',
            header: 'Note',
            cell: () => 'a considerably longer cell value than the name',
          },
        ],
      }),
    );

    const table: HTMLTableElement = fixture.nativeElement.querySelector('table');
    expect(table.classList).toContain('table-fixed');

    // A concrete pixel width, captured from the automatic pass — not an even split,
    // and no longer following the content.
    const headers: HTMLTableCellElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('thead th[data-column-key]'),
    );
    const pinned = headers.filter((th) => th.style.width !== '');
    expect(pinned.length).toBe(1);
    expect(pinned[0].style.width).toMatch(/^\d+px$/);

    // The widest column stays elastic so the pinned widths cannot over-subscribe the
    // container and force a horizontal scrollbar.
    const elastic = headers.filter((th) => th.style.width === '');
    expect(elastic.length).toBe(1);
    expect(elastic[0].dataset['columnKey']).toBe('note');

    const cell: HTMLTableCellElement = fixture.nativeElement.querySelector('tbody td');
    expect(cell.classList).toContain('truncate');
    expect(cell.getAttribute('title')).toBe('Alice');
  });

  it('never lets the pinned widths overflow the table', async () => {
    await render(
      makeDataSource({
        columns: [
          { key: 'name', header: 'Name', cell: (row) => row.name },
          {
            key: 'email',
            header: 'Email',
            cell: () => 'someone.with.a.long.address@example-company.com',
          },
          { key: 'role', header: 'Role', cell: () => 'Developer', width: '140px' },
        ],
      }),
    );

    const wrapper: HTMLElement = fixture.nativeElement.querySelector('.overflow-x-auto');
    // scrollWidth > clientWidth is exactly the spurious-scrollbar symptom.
    expect(wrapper.scrollWidth).toBeLessThanOrEqual(wrapper.clientWidth);
  });

  it('lets a declared width win over a pinned one', async () => {
    await render(
      makeDataSource({
        columns: [
          { key: 'name', header: 'Name', cell: (row) => row.name, width: '123px' },
          {
            key: 'note',
            header: 'Note',
            cell: () => 'a much longer value that will be the widest column',
          },
        ],
      }),
    );

    const header: HTMLTableCellElement = fixture.nativeElement.querySelector(
      'thead th[data-column-key="name"]',
    );
    expect(header.style.width).toBe('123px');
  });

  /**
   * The point of the summary: it answers "what is selected?" even when those rows
   * are not on screen. A server-paginated table holds one page, so the selection
   * has to survive the rows themselves being replaced.
   */
  it('keeps showing a selected row after its page is replaced', async () => {
    const rows = signal<Row[]>([
      { id: '1', name: 'Alice' },
      { id: '2', name: 'Bob' },
    ]);
    await render(
      makeDataSource({
        rows: rows,
        selectionMode: 'multi',
        selectionSummary: true,
        initialSelectedIds: ['1'],
        columns: [{ key: 'name', header: 'Name', cell: (row) => row.name }],
      }),
    );

    const summaryText = (): string =>
      fixture.nativeElement.querySelector('ul')?.textContent?.trim() ?? '';
    expect(summaryText()).toContain('Alice');

    // Page 2 arrives: Alice is no longer among the loaded rows.
    rows.set([
      { id: '3', name: 'Charlie' },
      { id: '4', name: 'Dana' },
    ]);
    await fixture.whenStable();

    const bodyText: string = fixture.nativeElement.querySelector('tbody').textContent ?? '';
    expect(bodyText).not.toContain('Alice');
    // ...but the summary still names her, which is the whole feature.
    expect(summaryText()).toContain('Alice');
  });

  /**
   * F160: chips / selectedIds survive a page change, but selectionChange used to
   * re-resolve only against the current page's rows. Selecting on page 2 then
   * silently dropped every page-1 pick for consumers (e.g. add-members footer).
   */
  it('emits previously selected rows that are no longer on the current page', async () => {
    const pageRows = signal<Row[]>([
      { id: '1', name: 'Alice' },
      { id: '2', name: 'Bob' },
    ]);
    const selectedRows = signal<Row[]>([]);
    const emitted: Row[][] = [];
    await render(
      makeDataSource({
        rows: pageRows,
        selectionMode: 'multi',
        selectionSummary: true,
        selectedRows,
        selectionLabel: (row) => row.name,
        columns: [{ key: 'name', header: 'Name', cell: (row) => row.name }],
      }),
    );
    fixture.componentInstance.selectionChange.subscribe((rows: Row[]) => emitted.push(rows));

    // Select Alice on page 1.
    checkbox('Alice').click();
    await fixture.whenStable();
    expect(emitted.at(-1)?.map((r) => r.id)).toEqual(['1']);
    expect(selectedRows().map((r) => r.id)).toEqual(['1']);

    // Page 2: Alice is gone from rows, but still selected.
    pageRows.set([
      { id: '3', name: 'Charlie' },
      { id: '4', name: 'Dana' },
    ]);
    await fixture.whenStable();

    // Select Charlie on page 2 — emit must keep Alice too.
    checkbox('Charlie').click();
    await fixture.whenStable();

    expect(tagNames().sort()).toEqual(['Alice', 'Charlie']);
    expect(
      emitted
        .at(-1)
        ?.map((r) => r.id)
        .sort(),
    ).toEqual(['1', '3']);
    expect(
      selectedRows()
        .map((r) => r.id)
        .sort(),
    ).toEqual(['1', '3']);
  });

  it('hides the selection summary when nothing is selected', async () => {
    await render(
      makeDataSource({
        selectionMode: 'multi',
        selectionSummary: true,
      }),
    );

    expect(fixture.nativeElement.querySelector('ul')).toBeNull();
  });

  it('names each row checkbox from selectionLabel (cVNWtAqj)', async () => {
    // Payment-request MULTI_SELECT_TABLE was nameless: props were only `{id,size}`.
    await render(
      makeDataSource({
        selectionMode: 'multi',
        selectionLabel: (row) => row.name,
        columns: [{ key: 'name', header: 'Name', cell: (row) => row.name }],
      }),
    );

    const boxes: NodeListOf<HTMLInputElement> = fixture.nativeElement.querySelectorAll(
      'tbody input[type="checkbox"]',
    );
    expect(boxes.length).toBeGreaterThan(0);
    const labels = Array.from(boxes).map((box) => box.getAttribute('aria-label'));
    expect(labels).toContain('Alice');
    expect(labels).toContain('Bob');
  });

  it('removes a single row from the selection via its tag', async () => {
    await render(
      makeDataSource({
        selectionMode: 'multi',
        selectionSummary: true,
        initialSelectedIds: ['1'],
        columns: [{ key: 'name', header: 'Name', cell: (row) => row.name }],
      }),
    );

    const remove: HTMLButtonElement = fixture.nativeElement.querySelector('ul button');
    expect(remove).toBeTruthy();
    remove.click();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('ul')).toBeNull();
  });

  it('lets the data source override the responsive tag limit', async () => {
    const many: Row[] = Array.from({ length: 30 }, (_, i) => ({ id: String(i), name: `Row ${i}` }));
    await render(
      makeDataSource({
        rows: signal<Row[]>(many),
        selectionMode: 'multi',
        selectionSummary: true,
        selectionSummaryLimit: 2,
        initialSelectedIds: many.map((row) => row.id),
        columns: [{ key: 'name', header: 'Name', cell: (row) => row.name }],
      }),
    );

    // An explicit limit wins over whatever the width would have chosen.
    expect(tagNames().length).toBe(2);
    expect(
      fixture.nativeElement.querySelector('ul button[aria-expanded]')?.textContent?.trim(),
    ).toBe('+28 more');
  });

  it('collapses a large selection behind a show-more control', async () => {
    const many: Row[] = Array.from({ length: 30 }, (_, i) => ({ id: String(i), name: `Row ${i}` }));
    await render(
      makeDataSource({
        rows: signal<Row[]>(many),
        selectionMode: 'multi',
        selectionSummary: true,
        initialSelectedIds: many.map((row) => row.id),
        columns: [{ key: 'name', header: 'Name', cell: (row) => row.name }],
      }),
    );

    const toggle = (): HTMLButtonElement =>
      fixture.nativeElement.querySelector('ul button[aria-expanded]');

    // 30 selected, but only the default 8 tags render, so the summary cannot grow
    // without bound and shove the table off screen.
    expect(tagNames().length).toBe(8);
    expect(toggle().textContent?.trim()).toBe('+22 more');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    // The heading still reports the true total: tags are hidden, information is not.
    expect(fixture.nativeElement.querySelector('span.font-medium')?.textContent).toContain('30');

    toggle().click();
    await fixture.whenStable();
    expect(tagNames().length).toBe(30);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });

  it('gives the select-all header the same background as the rest of the header row', async () => {
    await render(makeDataSource({ selectionMode: 'multi' }));

    const headers: HTMLTableCellElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('thead tr:first-child th'),
    );
    // The checkbox cell used to paint itself base-200 while every neighbour stayed
    // transparent over the row's base-100, leaving a lighter patch in the corner.
    for (const header of headers) {
      expect(header.classList).not.toContain('bg-base-200');
    }
  });

  /**
   * A consumer that adds a column after the table initialised (a permission-gated actions or
   * image column) used to keep its empty `header`: `headerKey` was only translated on init and
   * on a locale change, so the column rendered as a nameless header (axe empty-table-header).
   */
  it('shows the translated header of a column added after init', async () => {
    const lang = TestBed.inject(MnLanguageService);
    lang.registerTranslations(lang.locale, { table: { image: 'Cover image' } });
    const ds = makeDataSource();
    await render(ds);

    ds.columns.push({ key: 'image', header: '', headerKey: 'table.image', cell: () => '' });
    // Stands in for whatever next repaints the table (a row update, a locale switch): the
    // root ref of an OnPush component would only mark its host view.
    fixture.debugElement.injector.get(ChangeDetectorRef).markForCheck();
    await fixture.whenStable();

    const header: HTMLTableCellElement = fixture.nativeElement.querySelector(
      'thead th[data-column-key="image"]',
    );
    expect(header, 'the late column should render a header cell').toBeTruthy();
    expect(header.textContent?.trim()).toBe('Cover image');
  });

  /**
   * The selection column's header cell holds nothing readable of its own: a single-select table
   * leaves it empty and a multi-select one puts only a checkbox there. Both must still name the
   * column, or a screen reader announces a nameless header (axe empty-table-header).
   */
  for (const selectionMode of ['single', 'multi'] as const) {
    it(`names the selection column header in ${selectionMode}-select mode`, async () => {
      await render(makeDataSource({ selectionMode }));

      const selectionHeader: HTMLTableCellElement = fixture.nativeElement.querySelector(
        'thead tr:first-child th:not([data-column-key])',
      );
      expect(selectionHeader, 'the selection column should render a header').toBeTruthy();
      expect(selectionHeader.querySelector('.sr-only')?.textContent?.trim()).toBe('Selection');
    });
  }

  /**
   * Loading is announced: skeletons are aria-hidden, so the collection keeps a status region whose
   * text switches to the loading label and back, and marks its body busy while it loads.
   */
  it('announces loading through a status region and marks the body busy (table)', async () => {
    const state = signal(MnCollectionState.LOADING);
    await render(makeDataSource({ state }));
    const status: HTMLElement = fixture.nativeElement.querySelector('[role="status"]');
    const region: HTMLElement = fixture.nativeElement.querySelector('[role="region"]');
    expect(status.textContent?.trim()).toBe('Loading');
    expect(region.getAttribute('aria-busy')).toBe('true');

    state.set(MnCollectionState.RETRIEVED);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent?.trim()).toBe('');
    expect(fixture.nativeElement.querySelector('[role="region"]').hasAttribute('aria-busy')).toBe(
      false,
    );
  });
});
