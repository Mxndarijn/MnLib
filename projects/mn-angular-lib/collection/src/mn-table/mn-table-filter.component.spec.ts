import { Component, signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ColumnDefinition, MnColumnFilter, MnTable, TableDataSource } from 'mn-angular-lib';

/** Minimal row shape used by the column-filter tests. */
type Row = {
  id: string;
  name: string;
  age: number;
};

/** Hosts the table in a box of a given width, the way a page does. */
@Component({
  standalone: true,
  imports: [MnTable],
  template: `
    @if (source(); as source) {
      <div [style.width.px]="width()"><mn-table [dataSource]="source"></mn-table></div>
    }
  `,
})
class HostComponent {
  readonly width = signal(1000);
  readonly source = signal<TableDataSource<Row> | undefined>(undefined);
}

/**
 * Covers {@link MnTable}'s per-column filtering: local filtering when the table
 * owns the data, and delegation to the consumer when `onColumnFilterChange` is
 * set — the mode a server-paginated table must use, because filtering the rows
 * it holds would only narrow the page the server already returned.
 */
describe('MnTable column filters', () => {
  let fixture: ComponentFixture<HostComponent>;
  let rows: WritableSignal<Row[]>;

  const ROWS: Row[] = [
    { id: '1', name: 'Ada', age: 36 },
    { id: '2', name: 'Grace', age: 45 },
    { id: '3', name: 'Alan', age: 41 },
  ];

  /** Builds a data source with the given columns, optionally server-filtered. */
  function makeDataSource(
    columns: ColumnDefinition<Row>[],
    onColumnFilterChange?: (filters: MnColumnFilter[]) => void,
    extra: Partial<TableDataSource<Row>> = {},
  ): TableDataSource<Row> {
    return {
      rows: rows,
      getID: (row) => row.id,
      columns,
      emptyMessage: 'No items',
      canSearch: false,
      onColumnFilterChange,
      ...extra,
    };
  }

  /** A plain text-filterable name column. */
  function nameColumn(): ColumnDefinition<Row> {
    return { key: 'name', header: 'Name', cell: (row) => row.name, filterable: true };
  }

  /** A multi-select-filterable age column. */
  function ageColumn(): ColumnDefinition<Row> {
    return {
      key: 'age',
      header: 'Age',
      cell: (row) => String(row.age),
      getRawValueToSort: (row) => row.age,
      filterable: true,
      filterType: 'multi-select',
      filterOptions: [
        { label: '36', value: '36' },
        { label: '41', value: '41' },
        { label: '45', value: '45' },
      ],
    };
  }

  /** An age column filtered with a single-value select. */
  function ageSelectColumn(filterPlaceholder?: string): ColumnDefinition<Row> {
    return {
      key: 'age',
      header: 'Age',
      cell: (row) => String(row.age),
      filterable: true,
      filterType: 'select',
      filterPlaceholder,
      filterOptions: [{ label: '36', value: '36' }],
    };
  }

  /** Renders the table on a source at a width. */
  async function render(source: TableDataSource<Row>, width = 1000): Promise<void> {
    fixture.componentInstance.width.set(width);
    fixture.componentInstance.source.set(source);
    await fixture.whenStable();
  }

  /** The names in the rendered body rows. */
  function names(): string[] {
    return Array.from(fixture.nativeElement.querySelectorAll('tbody tr td:first-child')).map(
      (cell) => (cell as HTMLElement).textContent?.trim() ?? '',
    );
  }

  /** Types into a column's text filter. */
  async function typeFilter(key: string, text: string, scope = 'inline'): Promise<void> {
    const input = document.querySelector(`#mn-table-filter-${scope}-${key}`) as HTMLInputElement;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  /** Opens the age multi-select filter and toggles the options with the given labels. */
  async function toggleAges(labels: string[]): Promise<void> {
    const trigger = fixture.nativeElement.querySelector(
      '#mn-table-filter-inline-age',
    ) as HTMLElement;
    if (trigger.getAttribute('aria-expanded') !== 'true') {
      trigger.click();
      await fixture.whenStable();
    }
    for (const label of labels) {
      const option = Array.from(document.querySelectorAll('[role="option"]')).find(
        (o) => o.textContent?.trim() === label,
      ) as HTMLElement;
      option.click();
      await fixture.whenStable();
    }
  }

  /** Waits past the 300ms debounce of server-side text filters. */
  const pastDebounce = () => new Promise((resolve) => setTimeout(resolve, 350));

  beforeEach(async () => {
    rows = signal<Row[]>(ROWS);
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  });

  afterEach(() => fixture.destroy());

  /**
   * The inline filter controls are form fields, not headings: their cells are `td` at normal
   * weight. A `th` here made every column without a filter an empty header, which assistive
   * tech announces as a nameless column (axe `empty-table-header`).
   */
  it('renders the inline filter row as normal-weight data cells, not headers', async () => {
    const plain: ColumnDefinition<Row> = {
      key: 'age',
      header: 'Age',
      cell: (row) => String(row.age),
    };
    await render(makeDataSource([nameColumn(), plain]));

    const filterRow: HTMLTableRowElement =
      fixture.nativeElement.querySelector('thead tr:nth-child(2)');
    expect(filterRow, 'inline filter row should be rendered').toBeTruthy();

    expect(filterRow.cells.length).toBe(2);
    for (const cell of Array.from(filterRow.cells)) {
      expect(cell.tagName).toBe('TD');
      expect(cell.classList).toContain('font-normal');
    }

    // The heading row itself must stay bold.
    const header: HTMLTableCellElement = fixture.nativeElement.querySelector(
      'thead tr:first-child th[data-column-key]',
    );
    expect(header.classList).not.toContain('font-normal');
  });

  it('filters rows locally when the consumer does not own filtering', async () => {
    await render(makeDataSource([nameColumn()]));

    await typeFilter('name', 'a');
    expect(names()).toEqual(['Ada', 'Grace', 'Alan']);

    await typeFilter('name', 'al');
    expect(names()).toEqual(['Alan']);
  });

  it('combines filters across columns', async () => {
    await render(makeDataSource([nameColumn(), ageColumn()]));

    await typeFilter('name', 'a');
    await toggleAges(['45', '41']);
    expect(names()).toEqual(['Grace', 'Alan']);
  });

  it('delegates a set filter to onColumnFilterChange and leaves the rows untouched', async () => {
    const received: MnColumnFilter[][] = [];
    await render(makeDataSource([ageColumn()], (filters) => received.push(filters)));

    await toggleAges(['45']);

    expect(received).toEqual([[{ key: 'age', type: 'multi-select', value: ['45'] }]]);
    // The rows the consumer supplied must be left untouched — they are already the
    // filtered page, and filtering them again here would drop rows a second time.
    expect(names().length).toBe(3);
  });

  it('debounces server-side text filters but not other types', async () => {
    const received: MnColumnFilter[][] = [];
    await render(makeDataSource([nameColumn(), ageColumn()], (filters) => received.push(filters)));

    await typeFilter('name', 'a');
    await typeFilter('name', 'ad');
    await typeFilter('name', 'ada');
    expect(received.length).toBe(0);

    // A non-text filter is not debounced, so it fires straight away.
    await toggleAges(['45']);
    expect(received.length).toBe(1);

    await pastDebounce();
    expect(received.length).toBe(2);
    // One request for the whole run of keystrokes, carrying the final text.
    expect(received[1]).toEqual([
      { key: 'name', type: 'text', value: 'ada' },
      { key: 'age', type: 'multi-select', value: ['45'] },
    ]);
  });

  it('omits unset filters from the delegated payload', async () => {
    const received: MnColumnFilter[][] = [];
    await render(makeDataSource([nameColumn(), ageColumn()], (filters) => received.push(filters)));

    await toggleAges(['45']);
    await toggleAges(['45']);

    expect(received.at(-1)).toEqual([]);
  });

  it('resets to the first page when a filter changes', async () => {
    await render(
      makeDataSource([nameColumn()], undefined, {
        paginationMode: 'client-side-pagination',
        pageSize: 1,
        pageSizeOptions: [1],
      }),
    );
    (
      fixture.nativeElement.querySelector('button[aria-label="Last page"]') as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe(
      '3',
    );

    await typeFilter('name', 'a');
    expect(fixture.nativeElement.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe(
      '1',
    );
  });

  it('clears every filter from the filter sheet, telling the consumer and showing all rows again', async () => {
    const received: MnColumnFilter[][] = [];
    await render(
      makeDataSource([nameColumn()], (filters) => received.push(filters)),
      375,
    );
    (
      fixture.nativeElement.querySelector(
        'button[aria-controls="mn-table-filters-panel"]',
      ) as HTMLButtonElement
    ).click();
    await fixture.whenStable();

    await typeFilter('name', 'ada', 'panel');
    await pastDebounce();
    expect(received.at(-1)).toEqual([{ key: 'name', type: 'text', value: 'ada' }]);

    const clear = Array.from(document.querySelectorAll('mn-bottom-sheet button')).find(
      (b) => b.textContent?.trim() === 'Clear all',
    ) as HTMLButtonElement;
    expect(clear, 'a clear-all button while a filter is set').toBeTruthy();
    clear.click();
    await fixture.whenStable();

    expect(received.at(-1)).toEqual([]);
    expect(
      Array.from(document.querySelectorAll('mn-bottom-sheet button')).some(
        (b) => b.textContent?.trim() === 'Clear all',
      ),
    ).toBe(false);
  });

  /**
   * Every filter type renders as an ordinary control in the header row. Rich types
   * used to hide behind a button that opened a floating panel; that cost a click to
   * discover and a click to apply, and gave no hint a column was filterable at all.
   */
  it('renders every filter type inline, with no popover trigger', async () => {
    const columns = [nameColumn(), ageColumn()];
    await render(makeDataSource(columns));

    const filterRow: HTMLTableRowElement =
      fixture.nativeElement.querySelector('thead tr:nth-child(2)');
    expect(filterRow).toBeTruthy();

    // A real control per filterable column, not a trigger button.
    const controls = filterRow.querySelectorAll('input, select, mn-lib-multi-select');
    expect(controls.length).toBeGreaterThanOrEqual(columns.length);

    // Nothing anywhere opens a floating layer any more.
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
  });

  /**
   * A table is routinely rendered inside a modal's `<form>`. Enter in a text input
   * triggers the browser's implicit form submission, so searching or filtering would
   * complete the wizard instead of narrowing the rows. The table's own controls are
   * chrome, not form data, and must never submit.
   */
  it('does not let Enter in the search or filter inputs submit a surrounding form', async () => {
    await render(makeDataSource([nameColumn()], undefined, { canSearch: true }));

    const inputs: HTMLInputElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('input[type="search"], input[type="text"]'),
    );
    expect(inputs.length).toBe(2);

    for (const input of inputs) {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      input.dispatchEvent(event);
      expect(event.defaultPrevented, `Enter in ${input.type} input must not submit`).toBe(true);
    }
  });

  /**
   * Every row, the last one included, ends in the same light divider. The last row used to get
   * a black border, a line no other row has.
   */
  it('gives the last row the same light divider as the others, not a black line', async () => {
    await render(makeDataSource([nameColumn()]));

    const bodyRows: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('tbody tr'));
    expect(bodyRows.length).toBe(ROWS.length);
    for (const row of bodyRows) {
      expect(row.classList).toContain('border-base-300');
      expect(row.classList).not.toContain('border-black');
    }
  });

  /** The text the select filter's trigger shows. */
  function selectFilterText(): string {
    const trigger: HTMLElement = fixture.nativeElement.querySelector(
      'thead tr:nth-child(2) [role="combobox"]',
    );
    return trigger?.textContent?.trim() ?? '';
  }

  /**
   * An unfiltered select column reads "All" like the multi-select beside it. mn-select shows its
   * placeholder for an empty value, so without being handed the column's "All" it read the
   * generic "Select...", as if the filter still wanted a choice.
   */
  it('shows the column\'s own "All" label on an unfiltered select filter', async () => {
    await render(makeDataSource([ageSelectColumn('Alle')]));

    expect(selectFilterText()).toContain('Alle');
  });

  it('falls back to "All", never "Select...", when the column sets no placeholder', async () => {
    await render(makeDataSource([ageSelectColumn()]));

    expect(selectFilterText()).toContain('All');
    expect(selectFilterText()).not.toContain('Select');
  });
});
