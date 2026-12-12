import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import {
  actionsColumn,
  ColumnSortType,
  MnLanguageService,
  MnTable,
  TableDataSource,
} from 'mn-angular-lib';

/** A row with a numeric `id`, which the default `getID` reads. */
type Row = {
  id: number;
  name: string;
};

const ROWS: Row[] = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Grace' },
];

/**
 * The v3 defaults: no `header`, `sortType`, `emptyMessage`, `state` or `getID` is required, the
 * built-in `empty` state replaces an `emptyTemplate`, and `actionsColumn()` fills in the usual
 * actions column.
 */
describe('MnTable defaults', () => {
  let fixture: ComponentFixture<MnTable<Row>>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MnTable],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();
    TestBed.inject(MnLanguageService).registerTranslations('en', {
      people: {
        name: 'Name',
        emptyTitle: 'No people yet',
        emptyBody: 'Invite someone.',
        invite: 'Invite',
      },
      common: { actions: 'Actions', edit: 'Edit' },
    });
    fixture = TestBed.createComponent(MnTable<Row>);
  });

  /**
   * Renders the table with a minimal source.
   * @param extra Settings on top of the minimum.
   */
  async function render(extra: Partial<TableDataSource<Row>> = {}): Promise<void> {
    const source: TableDataSource<Row> = {
      rows: signal(ROWS),
      columns: [{ key: 'name', headerKey: 'people.name', cell: (r) => r.name }],
      canSearch: false,
      ...extra,
    };
    fixture.componentRef.setInput('dataSource', source);
    await fixture.whenStable();
  }

  /** Types a term into the table's search box and waits out its debounce. */
  async function search(term: string): Promise<void> {
    const input = fixture.nativeElement.querySelector('#mn-table-search') as HTMLInputElement;
    input.value = term;
    input.dispatchEvent(new Event('input'));
    await new Promise((resolve) => setTimeout(resolve, 350));
    await fixture.whenStable();
  }

  it('renders a minimal source: header from its key, rows, no skeleton', async () => {
    await render();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Name');
    expect(text).toContain('Ada');
    expect(fixture.nativeElement.querySelector('mn-skeleton')).toBeNull();
  });

  it('identifies rows by row.id when no getID is given', async () => {
    await render({
      selectionMode: 'multi',
      selectionLabel: (r) => r.name,
      initialSelectedIds: ['2'],
    });
    const box = (name: string) =>
      fixture.nativeElement.querySelector(
        `tbody input[type="checkbox"][aria-label="${name}"]`,
      ) as HTMLInputElement;
    expect(box('Ada').checked).toBe(false);
    expect(box('Grace').checked).toBe(true);
  });

  it('builds an actions column headed by common.actions, left-aligned', async () => {
    const edited: Row[] = [];
    const column = actionsColumn<Row>([{ labelKey: 'common.edit', run: (r) => edited.push(r) }], {
      width: '6rem',
    });
    expect(column).toEqual(
      expect.objectContaining({
        key: 'actions',
        headerKey: 'common.actions',
        align: 'left',
        width: '6rem',
      }),
    );
    expect(column.sortType ?? ColumnSortType.NONE).toBe(ColumnSortType.NONE);

    await render({
      columns: [{ key: 'name', headerKey: 'people.name', cell: (r) => r.name }, column],
    });
    expect(fixture.nativeElement.textContent).toContain('Actions');
  });

  it('falls back to a readable empty message', async () => {
    await render({ rows: signal([]) });
    expect(fixture.nativeElement.textContent).toContain('No results');
  });

  it('renders the built-in empty state with its action', async () => {
    let invited = 0;
    await render({
      rows: signal([]),
      empty: {
        titleKey: 'people.emptyTitle',
        bodyKey: 'people.emptyBody',
        action: { labelKey: 'people.invite', run: () => invited++ },
      },
    });
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('No people yet');
    expect(text).toContain('Invite someone.');
    const button = Array.from(
      fixture.nativeElement.querySelectorAll(
        'mn-collection-empty button',
      ) as NodeListOf<HTMLButtonElement>,
    );
    expect(button.length).toBe(1);
    button[0].click();
    expect(invited).toBe(1);
  });

  it('swaps in the no-match copy while a search narrows the rows', async () => {
    await render({ rows: signal([]), canSearch: true, empty: { titleKey: 'people.emptyTitle' } });
    await search('zz');
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('No matches');
    expect(text).not.toContain('No people yet');
  });

  it('keeps the empty copy on a miss when noMatch is false', async () => {
    await render({
      rows: signal([]),
      canSearch: true,
      empty: { titleKey: 'people.emptyTitle', noMatch: false },
    });
    await search('zz');
    expect(fixture.nativeElement.textContent).toContain('No people yet');
  });
});
