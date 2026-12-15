import { Component, TemplateRef, ViewChild, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ColumnSortType, MnCollectionState, MnTable, TableDataSource } from 'mn-angular-lib';

/** Minimal row for the toolbar-wrap layout check. */
type Row = {
  id: string;
  name: string;
  status: string;
};

/**
 * Hosts mn-table at ~600px with a non-wrapping left toolbar label beside search +
 * Filters — the overflow shape on announcements/slideshows (spYV0YV5 / GRRU8s1V).
 */
@Component({
  standalone: true,
  imports: [MnTable],
  template: `
    <div class="host" [style.width.px]="width()" style="overflow-x: auto">
      <ng-template #left>
        <span class="whitespace-nowrap text-lg font-semibold">Announcements list heading</span>
      </ng-template>
      <ng-template #right>
        <button type="button">Download</button>
      </ng-template>
      @if (dataSource(); as source) {
        <mn-table [dataSource]="source"></mn-table>
      }
    </div>
  `,
})
class HostComponent {
  readonly width = signal(600);
  readonly dataSource = signal<TableDataSource<Row> | null>(null);
  @ViewChild('left', { static: true })
  left!: TemplateRef<unknown>;
  /** Right toolbar slot: a Download button, as on a history table with an export. */
  @ViewChild('right', { static: true })
  right!: TemplateRef<unknown>;
}

describe('MnTable toolbar wrap (~600px, spYV0YV5)', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  });

  /**
   * Renders the table at the given width, optionally with a right toolbar template.
   */
  async function render(width = 600, withRight = false): Promise<{
    host: HTMLElement;
    toolbar: HTMLElement;
  }> {
    const hostCmp = fixture.componentInstance;
    hostCmp.width.set(width);
    hostCmp.dataSource.set({
      rows: signal<Row[]>([
        { id: '1', name: 'Alpha', status: 'Open' },
        { id: '2', name: 'Beta', status: 'Closed' },
      ]),
      getID: (row) => row.id,
      columns: [
        {
          key: 'name',
          header: 'Name',
          cell: (row) => row.name,
          sortType: ColumnSortType.ALPHABETICAL,
        },
        {
          key: 'status',
          header: 'Status',
          cell: (row) => row.status,
          filterable: true,
          filterType: 'select',
          filterOptions: [
            { value: 'Open', label: 'Open' },
            { value: 'Closed', label: 'Closed' },
          ],
        },
      ],
      emptyMessage: 'None',
      state: signal(MnCollectionState.RETRIEVED),
      paginationMode: 'none',
      canSearch: true,
      filtersLabel: 'Filters',
      isInSearch: (row, term) => row.name.toLowerCase().includes(term),
      toolbarLeftTemplate: hostCmp.left,
      toolbarRightTemplate: withRight ? hostCmp.right : undefined,
    });
    await fixture.whenStable();
    window.dispatchEvent(new Event('resize'));
    await fixture.whenStable();

    const host = fixture.nativeElement.querySelector('.host') as HTMLElement;
    const tableEl = fixture.debugElement.query(By.directive(MnTable)).nativeElement as HTMLElement;
    const toolbar = tableEl.querySelector('.mb-3') as HTMLElement;
    return { host, toolbar };
  }

  it('wraps the toolbar at 600px so search + Filters never force horizontal scroll', async () => {
    const { host, toolbar } = await render(600);

    expect(toolbar, 'toolbar should render').toBeTruthy();
    expect(toolbar.querySelector('input[type="search"]')).not.toBeNull();
    expect(toolbar.querySelector('button[aria-controls="mn-table-filters-panel"]')).not.toBeNull();
    expect(toolbar.textContent).toContain('Announcements list heading');

    // Fail-before: toolbar lacked `flex-wrap` (nowrap row at ~600px → page h-scroll).
    expect(toolbar.className.split(/\s+/)).toContain('flex-wrap');
    expect(toolbar.className.split(/\s+/)).toContain('min-w-0');

    expect(
      host.scrollWidth,
      `host overflowed: scroll=${host.scrollWidth} client=${host.clientWidth}`,
    ).toBeLessThanOrEqual(host.clientWidth + 1);
  });

  it('keeps the search row content-sized from 720px so the right toolbar stays beside it', async () => {
    const { toolbar } = await render(1200, true);

    const search = toolbar.querySelector('input[type="search"]') as HTMLElement;
    const searchRow = search.closest('mn-lib-input-field')!.parentElement as HTMLElement;
    const download = Array.from(toolbar.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Download');
    expect(download, 'right toolbar should render').toBeTruthy();

    // Fail-before: the row kept `w-full` inside a wrapping group, so at desktop widths it
    // filled the line and the Download button wrapped below the search field.
    const classes = searchRow.className.split(/\s+/);
    expect(classes).toContain('w-full');
    expect(classes).toContain('@min-[720px]:w-auto');
  });
});
