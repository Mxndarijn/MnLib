import { Component, TemplateRef, ViewChild, signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';

import { MnList } from './mn-list.component';
import { ListDataSource } from './mn-list.types';
import { MnCollectionState } from '../mn-collection';
import { MnLanguageService } from 'mn-angular-lib/core';

/** One row of test data. */
type Row = {
  id: string;
  name: string;
};

/**
 * Host that supplies the list with an item template plus the three toolbar
 * templates, so a test can assign any combination to the data source.
 */
@Component({
  standalone: true,
  imports: [MnList],
  template: `
    <ng-template #item let-row>
      <span class="item">{{ row.name }}</span>
    </ng-template>
    <ng-template #left><span class="left-slot">left</span></ng-template>
    <ng-template #right><span class="right-slot">right</span></ng-template>
    <ng-template #legacy><span class="legacy-slot">legacy</span></ng-template>
    @if (dataSource(); as source) {
      <mn-list [dataSource]="source"></mn-list>
    }
  `,
})
class HostComponent {
  @ViewChild('item', { static: true })
  item!: TemplateRef<unknown>;
  @ViewChild('left', { static: true })
  left!: TemplateRef<unknown>;
  @ViewChild('right', { static: true })
  right!: TemplateRef<unknown>;
  @ViewChild('legacy', { static: true })
  legacy!: TemplateRef<unknown>;

  readonly dataSource = signal<ListDataSource<Row> | undefined>(undefined);
}

describe('MnList toolbar slots', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  /**
   * Builds a minimal valid data source.
   * @param extra Fields to merge over the defaults.
   * @returns The data source.
   */
  function makeDataSource(extra: Partial<ListDataSource<Row>> = {}): ListDataSource<Row> {
    return {
      rows: signal<Row[]>([{ id: '1', name: 'Alpha' }]),
      itemTemplate: host.item,
      getID: (row: Row) => row.id,
      emptyMessage: '',
      state: signal(MnCollectionState.RETRIEVED),
      canSearch: false,
      ...extra,
    } as ListDataSource<Row>;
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
    expect(el.querySelector('input')).toBeNull();
  });

  it('renders toolbarLeftTemplate before the search group', async () => {
    host.dataSource.set(makeDataSource({ toolbarLeftTemplate: host.left, canSearch: true }));
    await fixture.whenStable();

    const el: HTMLElement = fixture.nativeElement;
    const left = el.querySelector('.left-slot');
    const search = el.querySelector('input');
    expect(left).not.toBeNull();
    expect(search).not.toBeNull();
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
});

/**
 * The multi-select header checkbox is the one label mn-list renders on its own
 * behalf and no data source can supply, so until it went through `resolveLabel` a
 * consumer had no way at all to translate it — it was a literal in the template.
 */
describe('MnList select-all label', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  /** The label rendered on the header checkbox, or null when it is not shown. */
  const selectAllLabel = (): string | null => {
    const el: HTMLElement | null = fixture.nativeElement.querySelector(
      'label[for="mn-list-select-all"], #mn-list-select-all',
    );
    return el ? ((el.closest('label')?.textContent ?? el.textContent)?.trim() ?? null) : null;
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: HttpClient, useValue: {} }],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
  });

  /**
   * Builds a multi-select data source with one row.
   * @returns The data source.
   */
  function multiSelectSource(): ListDataSource<Row> {
    return {
      rows: signal<Row[]>([{ id: '1', name: 'Alpha' }]),
      itemTemplate: host.item,
      getID: (row: Row) => row.id,
      emptyMessage: '',
      state: signal(MnCollectionState.RETRIEVED),
      canSearch: false,
      selectionMode: 'multi',
    } as ListDataSource<Row>;
  }

  it('falls back to English when the conventional key is not defined', async () => {
    host.dataSource.set(multiSelectSource());
    await fixture.whenStable();

    expect(selectAllLabel()).toBe('Select all');
  });

  it('uses mnCollection.selectAll once the app defines it', async () => {
    TestBed.inject(MnLanguageService).registerTranslations('en', {
      mnCollection: { selectAll: 'Alles selecteren' },
    });
    host.dataSource.set(multiSelectSource());
    await fixture.whenStable();

    expect(selectAllLabel()).toBe('Alles selecteren');
  });
});

/**
 * The toolbar search box follows the same auto-enable rule as mn-select's option
 * search: with `canSearch` unset it appears once the list holds 8 rows and a search
 * predicate exists. The rule itself is exercised in depth by the mn-table spec; this
 * proves the list template reads it.
 */
describe('MnList search auto-enable', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  /**
   * Builds a data source over `count` searchable rows with `canSearch` left unset.
   * @param count Number of rows to seed.
   */
  function makeDataSource(count: number): ListDataSource<Row> {
    return {
      rows: signal<Row[]>(
        Array.from({ length: count }, (_, i) => ({ id: String(i + 1), name: `Row ${i + 1}` })),
      ),
      itemTemplate: host.item,
      getID: (row: Row) => row.id,
      emptyMessage: '',
      state: signal(MnCollectionState.RETRIEVED),
      paginationMode: 'none',
      isInSearch: (row: Row, term: string) => row.name.toLowerCase().includes(term),
    } as ListDataSource<Row>;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
  });

  it('hides the search box below 8 rows', async () => {
    host.dataSource.set(makeDataSource(7));
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('input[type="search"]')).toBeNull();
  });

  it('shows the search box from 8 rows', async () => {
    host.dataSource.set(makeDataSource(8));
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('input[type="search"]')).not.toBeNull();
  });
});

/**
 * Keyboard activation of clickable items: Enter and Space both open an item, on keydown so Space
 * never scrolls the page, and keys pressed on a control inside the item are left to that control.
 */
describe('MnList (keyboard activation)', () => {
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
      itemTemplate: host.item,
      getID: (row: Row) => row.id,
      emptyMessage: '',
      state,
      canSearch: false,
      onItemClick: (row: Row) => clicked.push(row),
    } as ListDataSource<Row>);
    await fixture.whenStable();
  });

  it('opens an item with Enter and with Space, and stops Space from scrolling', async () => {
    press(items()[0], 'Enter');
    const space = press(items()[0], ' ');

    expect(clicked.map((row) => row.name)).toEqual(['Alpha', 'Alpha']);
    expect(space.defaultPrevented).toBe(true);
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
  it('announces loading through a status region and marks the body busy (list)', async () => {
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

/**
 * The hover wash and the pointer promise that clicking an item does something, so the list
 * only gives them to items that do.
 */
describe('MnList item hover', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  /**
   * Renders the list over one row with the given data-source overrides.
   * @param extra Fields to merge over the defaults.
   */
  async function render(extra: Partial<ListDataSource<Row>> = {}): Promise<void> {
    host.dataSource.set({
      rows: signal<Row[]>([{ id: '1', name: 'Alpha' }]),
      itemTemplate: host.item,
      getID: (row: Row) => row.id,
      emptyMessage: '',
      state: signal(MnCollectionState.RETRIEVED),
      canSearch: false,
      ...extra,
    } as ListDataSource<Row>);
    await fixture.whenStable();
  }

  /** The rendered list item. */
  const item = (): HTMLElement => fixture.nativeElement.querySelector('[role="listitem"]');

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
  });

  it('leaves an item that does nothing on click plain', async () => {
    await render();

    expect(item().classList).not.toContain('hover:bg-base-200');
    expect(item().classList).not.toContain('cursor-pointer');
  });

  it('washes and points at an item that opens something', async () => {
    await render({ onItemClick: () => undefined });

    expect(item().classList).toContain('hover:bg-base-200');
    expect(item().classList).toContain('cursor-pointer');
    expect(item().classList).toContain('focus-visible:ring-primary');
  });
});
