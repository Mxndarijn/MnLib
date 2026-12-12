import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';

import { MnDateSelectorBar } from 'mn-angular-lib';
import { MnLanguageService } from 'mn-angular-lib/core';

/** Minimal stub of MnLanguageService so the component needs no HttpClient. */
class LanguageStub {
  locale = 'en-US';
  locale$ = new BehaviorSubject<string>('en');
}

/**
 * Hosts the bar in a container of a given width, owning the selection the way a page does:
 * every emitted day is fed back into `selectedDate`.
 */
@Component({
  standalone: true,
  imports: [MnDateSelectorBar],
  template: `
    <div [style.width.px]="width()">
      <mn-date-selector-bar
        [selectedDate]="selected()"
        (dateSelected)="onSelected($event)"
      ></mn-date-selector-bar>
    </div>
  `,
})
class HostComponent {
  /** The container width the bar measures. */
  readonly width = signal(900);
  /** The selected day, fed to the bar. */
  readonly selected = signal(new Date());
  /** Every day the bar emitted, in order. */
  readonly emitted: Date[] = [];

  /**
   * Records an emission and makes it the selection, as a page would.
   * @param date The day the bar emitted.
   */
  onSelected(date: Date): void {
    this.emitted.push(date);
    this.selected.set(date);
  }
}

/**
 * Widths that land in each state. Everything that isn't a day tile costs 238px
 * (Today and the arrows — the month is its own header line now), and each day
 * 80px on top, so the picker takes over below 478px.
 */
const INLINE_WIDTH = 900;
/** Wide enough for a strip, too narrow for a whole week. */
const PARTIAL_WIDTH = 700;
/** Too narrow even for three days, so the picker takes over. */
const COMPACT_WIDTH = 400;

/** Saturday 15 June 2024. Its week runs Mon 10 – Sun 16 June. */
const SATURDAY_15_JUNE = new Date(2024, 5, 15);

/** Spoken label of a day, as the tiles carry it. */
function spoken(date: Date): string {
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/**
 * Stands in for the browser's ResizeObserver, which headless Chrome does not reliably deliver
 * for a page that is never painted. A resize in the spec reports the container's new width to
 * every observer, exactly as the browser would after layout.
 */
class FakeResizeObserver {
  /** Observers created since the last reset. */
  static readonly instances: FakeResizeObserver[] = [];
  /** Elements this observer watches. */
  private readonly targets: Element[] = [];

  /** @param callback The observer's callback. */
  constructor(private readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this);
  }

  /** Starts watching an element. */
  observe(target: Element): void {
    this.targets.push(target);
  }

  /** Stops watching everything. */
  disconnect(): void {
    this.targets.length = 0;
  }

  /** Stops watching one element. */
  unobserve(): void {
    this.disconnect();
  }

  /** Reports the current width of every observed element. */
  static notifyAll(): void {
    for (const observer of FakeResizeObserver.instances) {
      const entries = observer.targets.map((target) => ({
        target,
        contentRect: target.getBoundingClientRect(),
      })) as unknown as ResizeObserverEntry[];
      if (entries.length) observer.callback(entries, observer as unknown as ResizeObserver);
    }
  }
}

describe('MnDateSelectorBar', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  const realResizeObserver = window.ResizeObserver;

  afterEach(() => {
    window.ResizeObserver = realResizeObserver;
    FakeResizeObserver.instances.length = 0;
  });

  beforeEach(async () => {
    window.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: MnLanguageService, useClass: LanguageStub }],
    }).compileComponents();
  });

  /** Lets the view render, including focus moves the bar schedules after a render. */
  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise<void>((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  /** Renders the bar in a container of the given width with the given selection. */
  async function createBar(width: number, selected = SATURDAY_15_JUNE): Promise<void> {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    host.width.set(width);
    host.selected.set(selected);
    await settle();
  }

  /** Resizes the bar's container and lets the observer report it. */
  async function resizeTo(width: number): Promise<void> {
    host.width.set(width);
    await settle();
    FakeResizeObserver.notifyAll();
    await settle();
  }

  /** Re-selects the given date through the input, as a parent would. */
  async function setSelected(date: Date): Promise<void> {
    host.selected.set(date);
    await settle();
  }

  /** The bar's root element. */
  function bar(): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelector('mn-date-selector-bar')!;
  }

  /** The day tiles, in order. */
  function tiles(): HTMLButtonElement[] {
    return Array.from(
      bar().querySelectorAll<HTMLButtonElement>('[role="group"] button[aria-pressed]'),
    );
  }

  /** The spoken labels of the visible days. */
  function days(): string[] {
    return tiles().map((t) => t.getAttribute('aria-label')!);
  }

  /** The spoken label of the selected day, or null when it is not on screen. */
  function selectedDay(): string | null {
    return (
      tiles()
        .find((t) => t.getAttribute('aria-pressed') === 'true')
        ?.getAttribute('aria-label') ?? null
    );
  }

  /** The tile in the tab order. */
  function tabbable(): HTMLButtonElement[] {
    return tiles().filter((t) => t.tabIndex === 0);
  }

  /** The month header. */
  function monthCaption(): string {
    return bar().querySelector('[aria-hidden="true"]')!.textContent!.trim();
  }

  /** The compact date picker, or null while the strip shows. */
  function picker(): HTMLInputElement | null {
    return bar().querySelector('input[type="date"]');
  }

  /** Clicks a bar button by its accessible name or text, then lets the view repaint. */
  async function click(name: string): Promise<void> {
    const button = Array.from(bar().querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.getAttribute('aria-label') === name || b.textContent!.trim() === name,
    );
    if (!button) throw new Error(`no button named ${name}`);
    button.click();
    await settle();
  }

  /** Presses a key on a tile. */
  async function press(tile: HTMLButtonElement, key: string): Promise<void> {
    tile.focus();
    tile.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await settle();
  }

  /** Types a date into the compact picker. */
  async function pick(value: string): Promise<void> {
    const input = picker()!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  describe('the week', () => {
    it('runs a full seven days from Monday to Sunday', async () => {
      await createBar(INLINE_WIDTH, SATURDAY_15_JUNE);

      expect(days()).toEqual([10, 11, 12, 13, 14, 15, 16].map((d) => spoken(new Date(2024, 5, d))));
    });

    it('starts on Monday even when Sunday is selected', async () => {
      // Sunday is the end of the week, not the start of the next one — the case
      // a naive `getDay()` offset gets wrong.
      await createBar(INLINE_WIDTH, new Date(2024, 5, 16));

      expect(days()[0]).toBe('Monday, June 10, 2024');
      expect(selectedDay()).toBe('Sunday, June 16, 2024');
    });

    it('keeps Monday first after paging', async () => {
      await createBar(INLINE_WIDTH);
      await click('Show the next week');
      expect(days()[0]).toBe('Monday, June 17, 2024');

      await click('Show the previous week');
      await click('Show the previous week');
      expect(days()[0]).toBe('Monday, June 3, 2024');
    });
  });

  describe('layout', () => {
    it('shows the day strip and no picker when a week fits', async () => {
      await createBar(INLINE_WIDTH);
      expect(tiles().length).toBe(7);
      expect(picker()).toBeNull();
    });

    it('sheds days rather than adding a second row', async () => {
      await createBar(PARTIAL_WIDTH);
      const count = tiles().length;

      expect(count).toBeGreaterThanOrEqual(3);
      expect(count).toBeLessThan(7);
      expect(picker()).toBeNull();
    });

    it('swaps the days for a date picker only once even three will not fit', async () => {
      await createBar(COMPACT_WIDTH);
      expect(tiles().length).toBe(0);
      expect(picker()).not.toBeNull();
    });

    it('shows between three and seven days wherever a strip is shown', async () => {
      await createBar(580);
      for (const width of [580, 660, 740, 820, 900, 1400]) {
        await resizeTo(width);
        const count = tiles().length;
        expect(count, `at ${width}px`).toBeGreaterThanOrEqual(3);
        expect(count, `at ${width}px`).toBeLessThanOrEqual(7);
      }
    });

    it('keeps the selected day on screen across a resize', async () => {
      await createBar(INLINE_WIDTH, SATURDAY_15_JUNE);
      expect(selectedDay()).toBe('Saturday, June 15, 2024');

      await resizeTo(PARTIAL_WIDTH);
      expect(selectedDay()).toBe('Saturday, June 15, 2024');
    });

    it('realigns to Monday when the strip grows back to a full week', async () => {
      // A partial strip slides freely, so growing back must re-anchor rather than
      // keep whatever start it happened to be sitting on.
      await createBar(PARTIAL_WIDTH, SATURDAY_15_JUNE);
      expect(days()[0]).not.toMatch(/^Monday/);

      await resizeTo(INLINE_WIDTH);
      expect(tiles().length).toBe(7);
      expect(days()[0]).toBe('Monday, June 10, 2024');
    });
  });

  describe('window anchoring', () => {
    it('holds the week still when the new selection is already in it', async () => {
      await createBar(INLINE_WIDTH, SATURDAY_15_JUNE);

      // Wednesday of the same week: the strip must not move under the pointer.
      await setSelected(new Date(2024, 5, 12));

      expect(days()[0]).toBe('Monday, June 10, 2024');
      expect(selectedDay()).toBe('Wednesday, June 12, 2024');
    });

    it('moves to the new week when the selection lands outside', async () => {
      await createBar(INLINE_WIDTH, SATURDAY_15_JUNE);

      // Thursday of the following week.
      await setSelected(new Date(2024, 5, 20));

      expect(days()[0]).toBe('Monday, June 17, 2024');
      expect(selectedDay()).toBe('Thursday, June 20, 2024');
    });

    it('follows a selection jumped far away by the parent', async () => {
      await createBar(INLINE_WIDTH, SATURDAY_15_JUNE);

      await setSelected(new Date(2024, 6, 24));

      expect(days()[0]).toBe('Monday, July 22, 2024');
      expect(selectedDay()).toBe('Wednesday, July 24, 2024');
    });
  });

  describe('navigation', () => {
    it('moves a week at a time on the arrows without emitting', async () => {
      await createBar(INLINE_WIDTH);

      await click('Show the next week');
      expect(days()[0]).toBe('Monday, June 17, 2024');

      await click('Show the previous week');
      expect(days()[0]).toBe('Monday, June 10, 2024');
      expect(host.emitted.length).toBe(0);
    });

    it('turns the page when the arrow keys run off either end', async () => {
      await createBar(INLINE_WIDTH);

      // ArrowRight from Sunday lands on the following Monday.
      await press(tiles()[6], 'ArrowRight');
      expect(days()[0]).toBe('Monday, June 17, 2024');
      expect(document.activeElement).toBe(tiles()[0]);
      expect(tabbable()).toEqual([tiles()[0]]);

      // ArrowLeft from Monday lands on the preceding Sunday.
      await press(tiles()[0], 'ArrowLeft');
      expect(days()[0]).toBe('Monday, June 10, 2024');
      expect(document.activeElement).toBe(tiles()[6]);
      expect(tabbable()).toEqual([tiles()[6]]);
    });

    it('moves focus within the week without moving the week', async () => {
      await createBar(INLINE_WIDTH);

      await press(tiles()[2], 'ArrowRight');
      expect(document.activeElement).toBe(tiles()[3]);
      expect(tabbable()).toEqual([tiles()[3]]);

      await press(tiles()[3], 'End');
      expect(document.activeElement).toBe(tiles()[6]);
      await press(tiles()[6], 'Home');
      expect(document.activeElement).toBe(tiles()[0]);
      expect(days()[0]).toBe('Monday, June 10, 2024');
    });

    it('puts only the selected day in the tab order', async () => {
      await createBar(INLINE_WIDTH, SATURDAY_15_JUNE);
      expect(tabbable().map((t) => t.getAttribute('aria-label'))).toEqual([
        'Saturday, June 15, 2024',
      ]);
    });
  });

  describe('selection', () => {
    it('emits the clicked day', async () => {
      await createBar(INLINE_WIDTH);

      tiles()[2].click();
      await settle();

      expect(host.emitted.map(spoken)).toEqual(['Wednesday, June 12, 2024']);
      expect(selectedDay()).toBe('Wednesday, June 12, 2024');
    });

    it('does not re-emit when selecting the already-selected day', async () => {
      await createBar(INLINE_WIDTH, SATURDAY_15_JUNE);

      tiles()[5].click();
      await settle();

      expect(host.emitted.length).toBe(0);
    });

    it('emits today and shows its week on Today', async () => {
      await createBar(INLINE_WIDTH, new Date(2020, 0, 1));

      await click('Today');

      expect(host.emitted.map(spoken)).toEqual([spoken(new Date())]);
      expect(bar().querySelector('[aria-current="date"]')).not.toBeNull();
    });

    it('returns to this week without emitting when today is already selected', async () => {
      await createBar(INLINE_WIDTH, new Date());

      await click('Show the next week');
      expect(bar().querySelector('[aria-current="date"]')).toBeNull();

      await click('Today');
      expect(bar().querySelector('[aria-current="date"]')).not.toBeNull();
      expect(host.emitted.length).toBe(0);
    });
  });

  describe('the compact date picker', () => {
    it('emits the picked date', async () => {
      await createBar(COMPACT_WIDTH);

      await pick('2025-03-09');

      expect(host.emitted.map(spoken)).toEqual(['Sunday, March 9, 2025']);
    });

    it('moves the week to the picked day, ready for a wider screen', async () => {
      await createBar(COMPACT_WIDTH, SATURDAY_15_JUNE);

      // Wednesday 24 July 2024, whose week opens on Monday the 22nd.
      await pick('2024-07-24');
      await resizeTo(INLINE_WIDTH);

      expect(days()[0]).toBe('Monday, July 22, 2024');
      expect(selectedDay()).toBe('Wednesday, July 24, 2024');
    });

    it('does not re-emit when the picker re-picks the selected day', async () => {
      await createBar(COMPACT_WIDTH, SATURDAY_15_JUNE);

      await pick('2024-06-15');

      expect(host.emitted.length).toBe(0);
    });

    it('ignores an empty picked date', async () => {
      await createBar(COMPACT_WIDTH);

      await pick('');

      expect(host.emitted.length).toBe(0);
    });

    it('gives each bar instance its own picker id', async () => {
      await createBar(COMPACT_WIDTH);
      const first = picker()!.id;

      await createBar(COMPACT_WIDTH);
      expect(picker()!.id).toBeTruthy();
      expect(picker()!.id).not.toBe(first);
    });
  });

  describe('the month header', () => {
    it('names the month the strip is sitting in', async () => {
      await createBar(INLINE_WIDTH, SATURDAY_15_JUNE);
      expect(monthCaption()).toBe('June 2024');
    });

    it('reads as a range when the strip straddles two months', async () => {
      // Week of Mon 29 July – Sun 4 August 2024.
      await createBar(INLINE_WIDTH, new Date(2024, 6, 31));
      expect(monthCaption()).toBe('July – August 2024');
    });

    it('carries both years when the strip straddles two of those', async () => {
      // Week of Mon 30 December 2024 – Sun 5 January 2025.
      await createBar(INLINE_WIDTH, new Date(2024, 11, 31));
      expect(monthCaption()).toBe('December 2024 – January 2025');
    });

    it('names the selected month even when there is no strip to describe', async () => {
      // The compact bar has no visible range, but must still be labelled.
      await createBar(COMPACT_WIDTH, SATURDAY_15_JUNE);
      expect(tiles().length).toBe(0);
      expect(monthCaption()).toBe('June 2024');
    });

    it('follows the strip as it pages', async () => {
      await createBar(INLINE_WIDTH, SATURDAY_15_JUNE);

      // Three weeks on lands in July.
      await click('Show the next week');
      await click('Show the next week');
      await click('Show the next week');
      expect(monthCaption()).toBe('July 2024');
    });

    it('sets the first day of a new month apart, and only that one', async () => {
      await createBar(INLINE_WIDTH, new Date(2024, 6, 31));
      const breaks = tiles().filter((t) => t.classList.contains('ml-3'));

      expect(breaks.map((t) => t.getAttribute('aria-label'))).toEqual(['Thursday, August 1, 2024']);
    });

    it('sets no day apart when the strip sits inside one month', async () => {
      await createBar(INLINE_WIDTH, SATURDAY_15_JUNE);
      expect(tiles().some((t) => t.classList.contains('ml-3'))).toBe(false);
    });
  });

  describe('accessibility', () => {
    it('marks exactly one day as today', async () => {
      await createBar(INLINE_WIDTH, new Date());
      expect(bar().querySelectorAll('[aria-current="date"]').length).toBe(1);
    });
  });
});
