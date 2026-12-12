import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import {
  ColumnDefinition,
  ColumnSortType,
  MN_IN_MODAL,
  MnTable,
  TableDataSource,
} from 'mn-angular-lib';

/** A member row, wide enough for every slot. */
type Member = {
  id: string;
  name: string;
  email: string;
  roles: string;
  since: string;
  lanes: string;
  notes: string;
};

const MEMBERS: Member[] = [
  {
    id: '1',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    roles: 'Board',
    since: '2019-03-03',
    lanes: '3',
    notes: 'Keyholder',
  },
  {
    id: '2',
    name: 'Alan Turing',
    email: 'alan@example.com',
    roles: 'Member',
    since: '2021-06-01',
    lanes: '1',
    notes: '',
  },
];

/** Hosts the table in a box of a given width, the way a page or a modal does. */
@Component({
  standalone: true,
  imports: [MnTable],
  template: `
    @if (dataSource(); as source) {
      <div [style.width.px]="width()"><mn-table [dataSource]="source"></mn-table></div>
    }
  `,
})
class HostComponent {
  readonly width = signal(375);
  readonly dataSource = signal<TableDataSource<Member> | undefined>(undefined);
}

/**
 * Covers the composed-row layout mn-table switches to below 640px: what a row shows, what a
 * tap does in each kind of table, the detail sheet with its actions, the modal exception and
 * sorting from the filter sheet. The slot rule itself is covered by mn-table-row-layout.util.spec.
 *
 * The sheet clears itself after an `await` (its exit animation), with no event behind the
 * clearing, so a closed sheet is waited for, never forced with `detectChanges()`: an OnPush view
 * that forgot its own markForCheck would leave the sheet on screen in a zoneless app.
 */
describe('MnTable row mode (below 640px)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let edited: Member[];
  let deleted: Member[];

  /**
   * The members table: one column on a phone today, the rest hidden below sm/md/lg, plus actions.
   * @param extra Data-source settings for the test at hand.
   * @param lanesShownToday Whether the bare-figure `lanes` column is shown on phones today.
   * @returns The data source.
   */
  function dataSource(
    extra: Partial<TableDataSource<Member>> = {},
    lanesShownToday = false,
  ): TableDataSource<Member> {
    return {
      rows: signal<Member[]>(MEMBERS),
      getID: (m) => m.id,
      columns: [
        { key: 'name', header: 'Name', cell: (m) => m.name, sortType: ColumnSortType.ALPHABETICAL },
        { key: 'email', header: 'E-mail', cell: (m) => m.email, hiddenBelow: 'sm' },
        { key: 'roles', header: 'Roles', cell: (m) => m.roles, hiddenBelow: 'sm' },
        {
          key: 'since',
          header: 'Member since',
          cell: (m) => m.since,
          hiddenBelow: 'sm',
          sortType: ColumnSortType.DATE,
        },
        {
          key: 'lanes',
          header: 'Lanes',
          cell: (m) => m.lanes,
          ...(lanesShownToday ? {} : { hiddenBelow: 'md' as const }),
        },
        { key: 'notes', header: 'Notes', cell: (m) => m.notes, hiddenBelow: 'lg' },
        {
          key: 'actions',
          header: 'Actions',
          actions: [
            { label: 'Edit', run: (m) => edited.push(m) },
            { label: 'Delete', danger: true, run: (m) => deleted.push(m) },
          ],
        } as ColumnDefinition<Member>,
      ],
      emptyMessage: 'No members',
      canSearch: false,
      ...extra,
    };
  }

  /**
   * Renders the host at a width.
   * @param source The table's data source.
   * @param width The box width in px.
   */
  async function render(source: TableDataSource<Member>, width = 375): Promise<void> {
    fixture.componentInstance.dataSource.set(source);
    fixture.componentInstance.width.set(width);
    await fixture.whenStable();
    // Re-measure once laid out, as a real resize would: the first measurement can run before
    // the box has its final width.
    window.dispatchEvent(new Event('resize'));
    await fixture.whenStable();
  }

  /**
   * Waits until a condition holds, letting Angular's scheduler and the sheet's exit run.
   * @param condition The condition.
   * @returns Whether it held within the time allowed.
   */
  async function waitFor(condition: () => boolean): Promise<boolean> {
    for (let i = 0; i < 40; i++) {
      await fixture.whenStable();
      if (condition()) return true;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return condition();
  }

  /**
   * Taps a row's detail button and waits for the sheet.
   * @param index The row.
   */
  async function openSheet(index: number): Promise<HTMLElement> {
    (rows()[index].querySelector('button[aria-haspopup="dialog"]') as HTMLButtonElement).click();
    expect(await waitFor(() => sheet() !== null), 'the sheet opens').toBe(true);
    return sheet()!;
  }

  /** @returns The composed rows. */
  function rows(): HTMLLIElement[] {
    return Array.from(
      fixture.nativeElement.querySelectorAll('[role="region"] ul > li'),
    ) as HTMLLIElement[];
  }

  /** @returns The open bottom sheet, wherever it renders, or null. */
  function sheet(): HTMLElement | null {
    return document.querySelector('mn-bottom-sheet');
  }

  /**
   * Configures the testing module.
   * @param inModal Whether the table renders inside an mn modal.
   */
  async function setup(inModal = false): Promise<void> {
    edited = [];
    deleted = [];
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        ...(inModal ? [{ provide: MN_IN_MODAL, useValue: true }] : []),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  }

  afterEach(() => fixture?.destroy());

  describe('outside a modal', () => {
    beforeEach(() => setup());

    it('renders composed rows instead of a grid', async () => {
      await render(dataSource());
      expect(fixture.nativeElement.querySelector('table')).toBeNull();
      expect(fixture.nativeElement.querySelector('thead')).toBeNull();
      expect(rows().length).toBe(2);
    });

    it('lifts the columns hidden on a phone today onto the row', async () => {
      await render(dataSource());
      const text = rows()[0].textContent ?? '';
      expect(text).toContain('Ada Lovelace');
      expect(text).toContain('ada@example.com');
      expect(text).toContain('Board');
      expect(text).toContain('2019-03-03');
      // Hidden below lg: only in the sheet.
      expect(text).not.toContain('Keyholder');
    });

    it('renders the grid again from 640px', async () => {
      await render(dataSource(), 800);
      expect(fixture.nativeElement.querySelector('table')).not.toBeNull();
      expect(rows().length).toBe(0);
    });

    it('opens a sheet with the whole record and the actions on a tap', async () => {
      await render(dataSource());
      const open = await openSheet(0);

      const terms = Array.from(open!.querySelectorAll('dt')).map((dt) => dt.textContent?.trim());
      expect(terms).toEqual(['E-mail', 'Roles', 'Lanes', 'Notes']);
      expect(open!.querySelector('h2')?.textContent).toContain('Ada Lovelace');
      const labels = Array.from(open!.querySelectorAll('button[mnButton]')).map((b) =>
        b.textContent?.trim(),
      );
      expect(labels).toEqual(['Edit', 'Delete']);
    });

    it('closes the sheet and runs the chosen action with its row', async () => {
      await render(dataSource());
      const open = await openSheet(1);

      const edit = Array.from(open.querySelectorAll('button[mnButton]')).find(
        (b) => b.textContent?.trim() === 'Edit',
      ) as HTMLButtonElement;
      edit.click();

      expect(await waitFor(() => edited.length > 0 && sheet() === null)).toBe(true);
      expect(edited).toEqual([MEMBERS[1]]);
    });

    it('removes the sheet again after Escape', async () => {
      await render(dataSource());
      const open = await openSheet(0);

      (open.querySelector('h2') as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );

      expect(await waitFor(() => sheet() === null)).toBe(true);
      expect(edited).toEqual([]);
    });

    it("keeps a row's own click handler and adds a ⋯ button for the sheet", async () => {
      const clicked: Member[] = [];
      await render(dataSource({ onRowClick: (m) => clicked.push(m) }));

      const main = rows()[0].querySelector('button:not([aria-label])') as HTMLButtonElement;
      main.click();
      await fixture.whenStable();
      expect(clicked).toEqual([MEMBERS[0]]);
      expect(sheet()).toBeNull();

      const more = rows()[0].querySelector(
        'button[aria-label="Details for Ada Lovelace"]',
      ) as HTMLButtonElement;
      expect(more).not.toBeNull();
      more.click();
      expect(await waitFor(() => sheet() !== null)).toBe(true);
    });

    it('selects a row on a tap in a selection table, with the sheet behind ⋯', async () => {
      await render(dataSource({ selectionMode: 'multi' }));
      const main = rows()[0].querySelector('div.cursor-pointer') as HTMLElement;
      main.click();
      await fixture.whenStable();

      expect((rows()[0].querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(
        true,
      );
      expect(sheet()).toBeNull();
      expect(rows()[0].querySelector('button[aria-haspopup="dialog"]')).not.toBeNull();
    });

    it('is not a button when a row has nothing more to show', async () => {
      const source = dataSource();
      source.columns = source.columns.filter((c) => c.key === 'name' || c.key === 'email');
      await render(source);
      expect(rows()[0].querySelector('button')).toBeNull();
    });

    it('labels the right-side value with its column name', async () => {
      await render(dataSource());
      expect(rows()[0].textContent).toContain('Member since');
    });

    it('leaves an empty or dash value off the row', async () => {
      const source = dataSource({}, true);
      source.rows = signal<Member[]>([{ ...MEMBERS[0], lanes: '-' }, MEMBERS[1]]);
      await render(source);
      expect(rows()[0].textContent).not.toContain('- ');
      expect(rows()[0].querySelectorAll('.truncate').length).toBeLessThan(
        rows()[1].querySelectorAll('.truncate').length,
      );
    });

    it('shows the full cell on a row, not the short cellSm form', async () => {
      const source = dataSource();
      source.columns = source.columns.map((c) =>
        c.key === 'name'
          ? { ...c, cellSm: { below: 'sm' as const, cell: (m: Member) => m.name.slice(0, 3) } }
          : c,
      );
      await render(source);
      expect(rows()[0].textContent).toContain('Ada Lovelace');
    });

    it('gives a row with its own click handler no ⋯ when it has no actions', async () => {
      const source = dataSource({ onRowClick: () => undefined });
      source.columns = source.columns.filter((c) => !c.actions);
      await render(source);
      expect(rows()[0].querySelector('button[aria-label^="Details for"]')).toBeNull();
    });

    it('hides search, the filter button and the pagination over a one-row list', async () => {
      const source = dataSource({
        paginationMode: 'client-side-pagination',
        pageSize: 10,
        canSearch: true,
      });
      source.rows = signal<Member[]>([MEMBERS[0]]);
      await render(source);
      expect(fixture.nativeElement.querySelector('#mn-table-search')).toBeNull();
      expect(
        fixture.nativeElement.querySelector('button[aria-controls="mn-table-filters-panel"]'),
      ).toBeNull();
      expect(fixture.nativeElement.querySelector('mn-collection-pagination')).toBeNull();
    });

    it('keeps search over a longer list', async () => {
      await render(dataSource({ canSearch: true }));
      expect(fixture.nativeElement.querySelector('#mn-table-search')).not.toBeNull();
    });

    it('leaves an empty value out of the sheet', async () => {
      await render(dataSource());
      const terms = Array.from((await openSheet(1)).querySelectorAll('dt')).map((dt) =>
        dt.textContent?.trim(),
      );
      // Alan Turing has no notes: the Notes row is left out.
      expect(terms).not.toContain('Notes');
    });
    it('leaves a value the column calls empty out of the sheet, label and all', async () => {
      // What a template column does: its markup draws a placeholder the table cannot read.
      const source = dataSource();
      source.columns = source.columns.map((c) =>
        c.key === 'notes' ? { ...c, isEmpty: (m: Member) => m.id === '1' } : c,
      );
      await render(source);
      // Ada's notes would read "Keyholder"; the column says there is nothing, so no Notes row.
      const terms = Array.from((await openSheet(0)).querySelectorAll('dt')).map((dt) =>
        dt.textContent?.trim(),
      );
      expect(terms).not.toContain('Notes');
      expect(terms).toContain('Lanes');
    });

    it('offers sorting in the filter sheet, since the header row is gone', async () => {
      await render(dataSource());
      const filterButton = fixture.nativeElement.querySelector(
        'button[aria-controls="mn-table-filters-panel"]',
      ) as HTMLButtonElement;
      expect(filterButton).not.toBeNull();
      filterButton.click();
      expect(await waitFor(() => sheet() !== null)).toBe(true);

      // One radio per sortable column plus "Default order", inline: no second sheet.
      const radios = Array.from(
        sheet()!.querySelectorAll('input[type="radio"]'),
      ) as HTMLInputElement[];
      expect(radios.length).toBe(3);
      expect(radios[0].checked).toBe(true);
      expect(sheet()!.querySelector('mn-lib-select')).toBeNull();
      // The direction lives on the chosen column's row; the default order has none.
      const directionButton = () =>
        sheet()!.querySelector('fieldset button[mnButton]') as HTMLButtonElement | null;
      expect(directionButton()).toBeNull();

      radios[1].click();
      await fixture.whenStable();
      expect(rows()[0].textContent).toContain('Ada Lovelace');
      expect(directionButton()?.textContent?.trim()).toBe('Ascending');

      directionButton()!.click();
      await fixture.whenStable();
      expect(rows()[0].textContent).toContain('Alan Turing');
      expect(directionButton()?.textContent?.trim()).toBe('Descending');
    });
  });

  describe('inside a modal', () => {
    beforeEach(() => setup(true));

    it('opens no sheet over the modal and keeps the actions in a ⋯ menu', async () => {
      await render(dataSource());
      expect(rows()[0].querySelector('button[aria-haspopup="dialog"]')).toBeNull();
      expect(rows()[0].querySelector('mn-lib-dropdown')).not.toBeNull();
    });

    it('lists only what a row can do in its ⋯ menu, leaving out a kept-slot placeholder', async () => {
      const source = dataSource();
      source.columns = source.columns.map((c) =>
        c.actions
          ? {
              ...c,
              actions: [
                { label: 'Share', run: () => undefined },
                {
                  label: 'Keys',
                  hidden: (m: Member) => m.notes === '',
                  keepSlot: true,
                  run: () => undefined,
                },
                { label: 'Delete', run: () => undefined },
              ],
            }
          : c,
      );
      await render(source);

      const trigger = rows()[1].querySelector('mn-lib-dropdown button') as HTMLButtonElement;
      // On screen first, as for a user: an open dropdown closes when its trigger leaves the viewport.
      trigger.scrollIntoView({ block: 'center' });
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      trigger.click();
      expect(await waitFor(() => document.querySelectorAll('[role="menuitem"]').length > 0)).toBe(
        true,
      );
      const items = Array.from(document.querySelectorAll('[role="menuitem"]')).map((i) =>
        i.textContent?.trim(),
      );
      expect(items).toEqual(['Share', 'Delete']);
    });
  });
});
