import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MnCollectionPagination } from './mn-collection-pagination.component';

describe('MnCollectionPagination', () => {
  let fixture: ComponentFixture<MnCollectionPagination>;

  /**
   * Mirrors what MnCollectionBase feeds the component: a window of at most three
   * pages centred on the current one, clamped to the available range.
   */
  const windowAround = (current: number, total: number): number[] => {
    let start = Math.max(1, current - 1);
    let end = start + 2;
    if (end > total) {
      end = total;
      start = Math.max(1, end - 2);
    }
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  };

  /** Sets the inputs as a paginated host would, and waits for the render. */
  async function render(inputs: Record<string, unknown>): Promise<void> {
    for (const [name, value] of Object.entries({ isPaginated: true, ...inputs })) {
      fixture.componentRef.setInput(name, value);
    }
    await fixture.whenStable();
  }

  /** Renders the strip for a position and a page count. */
  async function at(
    current: number,
    total: number,
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    await render({
      currentPage: current,
      totalPages: total,
      visiblePages: windowAround(current, total),
      ...extra,
    });
  }

  /** The rendered page slots (numbers and gaps), in order. */
  function slots(): HTMLElement[] {
    return Array.from(fixture.nativeElement.querySelectorAll('span[class*="inline-flex"]'));
  }

  /** Renders the strip and reads it the way the wide layout shows it: `1 … 4 5 6 … 50`. */
  async function strip(current: number, total: number): Promise<string> {
    await at(current, total);
    return slots()
      .map((slot) => slot.textContent?.trim())
      .join(' ');
  }

  /** Renders the strip and reads the part left below 640px, where anchors and gaps are hidden. */
  async function narrowStrip(current: number, total: number): Promise<string> {
    await at(current, total);
    return slots()
      .filter((slot) => !slot.classList.contains('@min-[640px]:inline-flex'))
      .map((slot) => slot.textContent?.trim())
      .join(' ');
  }

  /** The text of an element, trimmed. */
  const text = (selector: string): string | undefined =>
    (fixture.nativeElement.querySelector(selector) as HTMLElement | null)?.textContent?.trim();

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MnCollectionPagination],
    }).compileComponents();

    fixture = TestBed.createComponent(MnCollectionPagination);
  });

  describe('page strip', () => {
    it('anchors both ends with gaps when the window is mid-range', async () => {
      expect(await strip(5, 50)).toBe('1 … 4 5 6 … 50');
    });

    it('anchors only the far end near the start', async () => {
      expect(await strip(1, 50)).toBe('1 2 3 … 50');
    });

    it('anchors only the near end at the last page', async () => {
      expect(await strip(50, 50)).toBe('1 … 48 49 50');
    });

    it('omits the gap when the anchor is adjacent to the window', async () => {
      // Window [2,3,4] sits directly against page 1, so no ellipsis is needed.
      expect(await strip(3, 5)).toBe('1 2 3 4 5');
    });

    it('adds no anchors when every page already fits in the window', async () => {
      expect(await strip(2, 3)).toBe('1 2 3');
      expect(await narrowStrip(2, 3)).toBe('1 2 3');
    });

    it('always keeps the first and last page reachable on a wide layout', async () => {
      for (const current of [1, 2, 7, 42, 99, 100]) {
        const pages = (await strip(current, 100)).split(' ');
        expect(pages[0], `page ${current}`).toBe('1');
        expect(pages.at(-1), `page ${current}`).toBe('100');
      }
    });

    it('leaves only the page window below 640px, so the strip cannot wrap', async () => {
      expect(await narrowStrip(10, 20)).toBe('9 10 11');
      expect(await narrowStrip(1, 20)).toBe('1 2 3');
      expect(await narrowStrip(20, 20)).toBe('18 19 20');
    });

    it('hides every window number below 380px, the current one too, so a lone number never reads as the page count', async () => {
      await at(5, 20);
      const window = slots().filter((slot) => !slot.classList.contains('@min-[640px]:inline-flex'));
      expect(window.length).toBe(3);
      for (const slot of window) {
        expect(slot.classList).toContain('hidden');
        expect(slot.classList).toContain('@min-[380px]:inline-flex');
      }
    });

    it('renders no numbers when the host supplies no window', async () => {
      await render({ totalPages: 5, visiblePages: [] });
      expect(slots().length).toBe(0);
    });

    it('marks the current page and emits the page a button asks for', async () => {
      const pages: number[] = [];
      fixture.componentInstance.pageChange.subscribe((page) => pages.push(page));
      await at(5, 50);

      expect(text('[aria-current="page"]')).toBe('5');
      (
        fixture.nativeElement.querySelector('button[aria-label="Next page"]') as HTMLButtonElement
      ).click();
      (
        fixture.nativeElement.querySelector('button[aria-label="Page 50"]') as HTMLButtonElement
      ).click();
      expect(pages).toEqual([6, 50]);
    });
  });

  describe('page indicator', () => {
    it('states the position and the total page count', async () => {
      await at(5, 20);
      expect(text('[aria-live="polite"]')).toBe('Page 5 of 20');
    });

    it('still states the total when every page fits in the window', async () => {
      // The strip renders no last-page anchor here, so this text is the only
      // place the total appears.
      await at(1, 2);
      expect(text('[aria-live="polite"]')).toBe('Page 1 of 2');
    });

    it('fills placeholders in a caller-supplied label', async () => {
      await at(3, 9, { labels: { pageIndicator: 'Pagina {{current}} van {{total}}' } });
      expect(text('[aria-live="polite"]')).toBe('Pagina 3 van 9');
    });
  });

  describe('item range', () => {
    it('clamps the end of the range to the item count', async () => {
      await at(2, 2, { pageSize: 10, totalItemCount: 18 });
      expect(text('span.mr-2')).toBe('11–18 of 18');
    });

    it('reports a zero range when there are no items', async () => {
      await at(1, 1, { pageSize: 10, totalItemCount: 0, isServerPaginated: true });
      expect(text('span.mr-2')).toBe('0–0 of 0');
    });

    it('fills placeholders in a caller-supplied label', async () => {
      await at(1, 4, {
        pageSize: 5,
        totalItemCount: 20,
        labels: { itemRange: '{{start}} tot {{end}} van {{total}}' },
      });
      expect(text('span.mr-2')).toBe('1 tot 5 van 20');
    });
  });

  /**
   * A paginator is routinely rendered inside a modal's `<form>` (any
   * MULTI_SELECT_TABLE field puts one there). A `<button>` with no `type`
   * defaults to `submit`, so paging would submit the form and close the modal
   * instead of turning the page.
   */
  it('declares every control as type="button" so paging cannot submit a form', async () => {
    await at(1, 5, { totalItemCount: 50, showLoadMore: true });

    const buttons: HTMLButtonElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    );
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(
        button.type,
        `"${button.getAttribute('aria-label') ?? button.textContent?.trim()}" must not submit`,
      ).toBe('button');
    }
  });
});
