import { signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MnCollectionState, MnTable, TableDataSource } from 'mn-angular-lib';

/** Minimal row shape used by the state-rendering tests. */
type Row = {
  id: string;
  name: string;
};

/**
 * Verifies that {@link MnTable} renders the correct chrome for each
 * {@link MnCollectionState}: skeletons while LOADING, the error placeholder on
 * ERROR, and the empty state on RETRIEVED-with-no-rows. The ERROR test also proves
 * that `state` is a signal: setting it repaints the table on its own, with no
 * re-emit on `rows`.
 */
describe('MnTable data lifecycle state', () => {
  let fixture: ComponentFixture<MnTable<Row>>;
  let rows: WritableSignal<Row[]>;

  /**
   * Builds a minimal table data source in the given state.
   * @param state The lifecycle state to render.
   */
  function makeDataSource(state?: MnCollectionState): TableDataSource<Row> {
    return {
      rows: rows,
      getID: (row) => row.id,
      columns: [{ key: 'name', header: 'Name', cell: (row) => row.name }],
      emptyMessage: 'No items',
      errorMessage: 'Could not load',
      state: state === undefined ? undefined : signal(state),
      canSearch: false,
    };
  }

  beforeEach(async () => {
    rows = signal<Row[]>([]);
    await TestBed.configureTestingModule({
      imports: [MnTable],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(MnTable<Row>);
  });

  it('renders skeleton placeholders while LOADING', async () => {
    fixture.componentRef.setInput('dataSource', makeDataSource(MnCollectionState.LOADING));
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('mn-skeleton')).toBeTruthy();
    expect(fixture.nativeElement.textContent).not.toContain('Could not load');
  });

  it('renders the empty state when RETRIEVED with no rows', async () => {
    fixture.componentRef.setInput('dataSource', makeDataSource(MnCollectionState.RETRIEVED));
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('No items');
    expect(fixture.nativeElement.querySelector('mn-skeleton')).toBeNull();
  });

  it('shows the error placeholder when the state signal flips to ERROR', async () => {
    const ds = makeDataSource(MnCollectionState.RETRIEVED);
    fixture.componentRef.setInput('dataSource', ds);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('No items');

    // A failed reload: only the state changes.
    (ds.state as WritableSignal<MnCollectionState>).set(MnCollectionState.ERROR);
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('Could not load');
    expect(fixture.nativeElement.textContent).not.toContain('No items');
  });
});
