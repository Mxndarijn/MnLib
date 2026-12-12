import { Component, TemplateRef, ViewChild, signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MnGrid } from './mn-grid.component';
import { GridDataSource } from './mn-grid.types';
import { MnCollectionState } from '../mn-collection';

/** One row of test data. */
type Row = {
  id: string;
  name: string;
};

/**
 * Host that supplies the grid with a card template plus the three toolbar
 * templates, so a test can assign any combination to the data source.
 */
@Component({
  standalone: true,
  imports: [MnGrid],
  template: `
    <ng-template #card let-row>
      <span class="card">{{ row.name }}</span>
    </ng-template>
    <ng-template #left><span class="left-slot">left</span></ng-template>
    <ng-template #right><span class="right-slot">right</span></ng-template>
    <ng-template #legacy><span class="legacy-slot">legacy</span></ng-template>
    @if (dataSource(); as source) {
      <mn-grid [dataSource]="source"></mn-grid>
    }
  `,
})
class HostComponent {
  @ViewChild('card', { static: true })
  card!: TemplateRef<unknown>;
  @ViewChild('left', { static: true })
  left!: TemplateRef<unknown>;
  @ViewChild('right', { static: true })
  right!: TemplateRef<unknown>;
  @ViewChild('legacy', { static: true })
  legacy!: TemplateRef<unknown>;

  readonly dataSource = signal<GridDataSource<Row> | undefined>(undefined);
}

describe('MnGrid', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  /**
   * Builds a minimal valid data source.
   * @param extra Fields to merge over the defaults.
   * @returns The data source.
   */
  function makeDataSource(extra: Partial<GridDataSource<Row>> = {}): GridDataSource<Row> {
    return {
      rows: signal<Row[]>([{ id: '1', name: 'Alpha' }]),
      cardTemplate: host.card,
      getID: (row: Row) => row.id,
      emptyMessage: '',
      state: signal(MnCollectionState.RETRIEVED),
      canSearch: false,
      ...extra,
    } as GridDataSource<Row>;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
  });

  it('renders nothing for the toolbar when there is no search and no template', async () => {
    host.dataSource.set(makeDataSource());
    await fixture.whenStable();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.left-slot')).toBeNull();
    expect(el.querySelector('.right-slot')).toBeNull();
    expect(el.querySelector('input[type="search"]')).toBeNull();
  });

  it('renders toolbarLeftTemplate before the search group', async () => {
    host.dataSource.set(makeDataSource({ toolbarLeftTemplate: host.left, canSearch: true }));
    await fixture.whenStable();

    const el: HTMLElement = fixture.nativeElement;
    const left = el.querySelector('.left-slot');
    const search = el.querySelector('input');
    expect(left).not.toBeNull();
    expect(search).not.toBeNull();
    // The left slot must precede the search field in document order.
    expect(left!.compareDocumentPosition(search!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders toolbarRightTemplate after the search field', async () => {
    host.dataSource.set(makeDataSource({ toolbarRightTemplate: host.right, canSearch: true }));
    await fixture.whenStable();

    const el: HTMLElement = fixture.nativeElement;
    const right = el.querySelector('.right-slot');
    const search = el.querySelector('input');
    expect(right).not.toBeNull();
    expect(search!.compareDocumentPosition(right!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('still honours the deprecated toolbarTemplate, in the right slot', async () => {
    host.dataSource.set(makeDataSource({ toolbarTemplate: host.legacy, canSearch: true }));
    await fixture.whenStable();

    const el: HTMLElement = fixture.nativeElement;
    const legacy = el.querySelector('.legacy-slot');
    const search = el.querySelector('input');
    expect(legacy).not.toBeNull();
    expect(
      search!.compareDocumentPosition(legacy!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('prefers toolbarRightTemplate over the deprecated toolbarTemplate', async () => {
    host.dataSource.set(
      makeDataSource({
        toolbarRightTemplate: host.right,
        toolbarTemplate: host.legacy,
      }),
    );
    await fixture.whenStable();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.right-slot')).not.toBeNull();
    expect(el.querySelector('.legacy-slot')).toBeNull();
  });

  it('renders both slots at once', async () => {
    host.dataSource.set(
      makeDataSource({
        toolbarLeftTemplate: host.left,
        toolbarRightTemplate: host.right,
      }),
    );
    await fixture.whenStable();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.left-slot')).not.toBeNull();
    expect(el.querySelector('.right-slot')).not.toBeNull();
  });

  describe('layout', () => {
    /**
     * Renders the grid with the given layout and returns the card container.
     * @param layout The `layout` passed on the data source.
     * @returns The element carrying the grid classes/styles.
     */
    async function renderGrid(layout: GridDataSource<Row>['layout']): Promise<HTMLElement> {
      host.dataSource.set(makeDataSource({ layout }));
      await fixture.whenStable();
      return fixture.nativeElement.querySelector('[aria-label="Card grid"]') as HTMLElement;
    }

    it('emits one column utility per configured breakpoint, and none for the others', async () => {
      const grid = await renderGrid({ cols: { base: 1, md: 2, lg: 3 } });

      expect(grid.classList).toContain('grid-cols-1');
      expect(grid.classList).toContain('md:grid-cols-2');
      expect(grid.classList).toContain('lg:grid-cols-3');
      // Unset breakpoints inherit the next-smaller class rather than getting their own.
      expect(grid.className).not.toContain('sm:grid-cols');
      expect(grid.className).not.toContain('xl:grid-cols');
    });

    it('defaults to a single base column and a 1rem gap when no layout is given', async () => {
      const grid = await renderGrid(undefined);

      expect(grid.classList).toContain('grid-cols-1');
      expect(grid.style.gap).toBe('1rem');
      expect(grid.style.gridTemplateColumns).toBe('');
    });

    it('clamps a column count above the generated range', async () => {
      const grid = await renderGrid({ cols: { base: 99 } });

      expect(grid.classList).toContain('grid-cols-12');
    });

    it('drives the auto-fit layout from an inline style and drops the column utilities', async () => {
      const grid = await renderGrid({
        cols: { base: 1, md: 2 },
        minCardWidth: '16rem',
        gap: '2rem',
      });

      expect(grid.style.gridTemplateColumns).toBe('repeat(auto-fit, minmax(16rem, 1fr))');
      expect(grid.style.gap).toBe('2rem');
      // `cols` is ignored when `minCardWidth` is set; no utility may fight the inline style.
      expect(grid.className).not.toContain('grid-cols');
    });

    it('applies the same layout to the loading skeleton', async () => {
      host.dataSource.set(
        makeDataSource({
          state: signal(MnCollectionState.LOADING),
          layout: { cols: { base: 2 }, gap: '0.5rem' },
        }),
      );
      await fixture.whenStable();

      const skeleton = fixture.nativeElement.querySelector('[aria-label="Loading"]') as HTMLElement;
      expect(skeleton.classList).toContain('grid-cols-2');
      expect(skeleton.style.gap).toBe('0.5rem');
    });
  });
});

/**
 * Keyboard activation of clickable items: Enter and Space both open an item, on keydown so Space
 * never scrolls the page, and keys pressed on a control inside the item are left to that control.
 */
describe('MnGrid (keyboard activation)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let clicked: Row[];
  let state: WritableSignal<MnCollectionState>;

  /** The rendered item elements. */
  function items(): HTMLElement[] {
    return Array.from(fixture.nativeElement.querySelectorAll('[role="listitem"]'));
  }

  /**
   * Presses a key on an element the way a browser delivers it.
   * @param target - The focused element.
   * @param key - The KeyboardEvent key value.
   * @returns The event, to check whether the item claimed it.
   */
  function press(target: HTMLElement, key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    clicked = [];
    state = signal(MnCollectionState.RETRIEVED);
    host.dataSource.set({
      rows: signal<Row[]>([{ id: '1', name: 'Alpha' }]),
      cardTemplate: host.card,
      getID: (row: Row) => row.id,
      emptyMessage: '',
      state,
      canSearch: false,
      onItemClick: (row: Row) => clicked.push(row),
    } as GridDataSource<Row>);
    await fixture.whenStable();
  });

  it('opens an item with Enter and with Space, and stops Space from scrolling', async () => {
    press(items()[0], 'Enter');
    const space = press(items()[0], ' ');

    expect(clicked.map((row) => row.name)).toEqual(['Alpha', 'Alpha']);
    expect(space.defaultPrevented).toBe(true);
  });

  it('shows the primary focus ring on a clickable item, the same ring a lifting card shows', async () => {
    expect(items()[0].getAttribute('tabindex')).toBe('0');
    expect(items()[0].classList).toContain('focus-visible:ring-primary');
  });

  it('leaves other keys and keys pressed inside the item alone', async () => {
    press(items()[0], 'Tab');
    const inner = items()[0].querySelector('span') as HTMLElement;
    const event = press(inner, ' ');

    expect(clicked).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });

  /**
   * Loading is announced: skeletons are aria-hidden, so the collection keeps a status region whose
   * text switches to the loading label and back, and marks its body busy while it loads.
   */
  it('announces loading through a status region and marks the body busy (grid)', async () => {
    state.set(MnCollectionState.LOADING);
    await fixture.whenStable();
    const status: HTMLElement = fixture.nativeElement.querySelector('[role="status"]');
    expect(status.textContent?.trim()).toBe('Loading');
    expect(fixture.nativeElement.querySelector('[aria-busy="true"]')).not.toBeNull();

    state.set(MnCollectionState.RETRIEVED);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent?.trim()).toBe('');
    expect(fixture.nativeElement.querySelector('[aria-busy="true"]')).toBeNull();
  });
});
