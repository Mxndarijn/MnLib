import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MnCollectionStore, MnTable, TableDataSource } from 'mn-angular-lib';

/** A plain row with an `id`, so the default `getID` applies. */
type Row = { id: number; name: string };

/** Hosts a table bound to a store, the way a zoneless app does. Nothing marks the host. */
@Component({
  standalone: true,
  imports: [MnTable],
  template: `<div style="width: 1000px"><mn-table [dataSource]="source"></mn-table></div>`,
})
class HostComponent {
  readonly store = new MnCollectionStore<Row>();
  readonly source: TableDataSource<Row> = {
    ...this.store.source,
    canSearch: false,
    columns: [{ key: 'name', headerKey: 'x.name', cell: (row) => row.name }],
    empty: { titleKey: 'Nothing here' },
  };
}

/**
 * The v3 data-source contract: rows, state and total are signals, and writing them repaints the
 * table with no `detectChanges()`, no re-emit and no effect in the consumer. Nothing here calls
 * `detectChanges()` after the act.
 */
describe('MnTable signal data source (zoneless change detection)', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideZonelessChangeDetection(), provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
  });

  afterEach(() => fixture.destroy());

  /** @returns The text of the rendered body rows. */
  function bodyText(): string {
    return (fixture.nativeElement.querySelector('tbody')?.textContent ?? '').trim();
  }

  it('shows skeletons until the store loads, then the rows', async () => {
    expect(fixture.nativeElement.querySelector('mn-skeleton')).not.toBeNull();

    await fixture.componentInstance.store.load(async () => [{ id: 1, name: 'Ada' }]);
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('mn-skeleton')).toBeNull();
    expect(bodyText()).toContain('Ada');
  });

  it('repaints when the rows signal changes', async () => {
    fixture.componentInstance.store.set([{ id: 1, name: 'Ada' }]);
    await fixture.whenStable();
    expect(bodyText()).toContain('Ada');

    fixture.componentInstance.store.update((rows) => [...rows, { id: 2, name: 'Grace' }]);
    await fixture.whenStable();
    expect(bodyText()).toContain('Grace');
  });

  it('renders the built-in empty state once an empty load lands', async () => {
    await fixture.componentInstance.store.load(async () => []);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Nothing here');
  });

  it('shows the error placeholder when only the state signal flips', async () => {
    fixture.componentInstance.source.errorMessage = 'Broken';
    await fixture.componentInstance.store.load(async () => {
      throw new Error('offline');
    });
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Broken');
  });
});
