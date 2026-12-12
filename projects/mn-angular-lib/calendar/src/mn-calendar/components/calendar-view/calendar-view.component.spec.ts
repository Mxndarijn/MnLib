import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';

import { CalendarViewComponent } from './calendar-view.component';
import { CalendarView } from 'mn-angular-lib/calendar-core';
import { MnLanguageService } from 'mn-angular-lib/core';

/** Minimal stub of MnLanguageService so the component needs no HttpClient. */
class LanguageStub {
  locale = 'en-US';
  locale$ = new BehaviorSubject<string>('en');

  /**
   * Mirrors the real service: `undefined` means "this key is not translated",
   * which is what lets a component fall back to its English default instead of
   * rendering the raw key. The stub defines no keys, so every lookup takes that
   * path — exactly the state of an app that has not adopted the label keys.
   */
  translateIfPresent(): string | undefined {
    return undefined;
  }
}

/**
 * Stand-in for the `MediaQueryList` the calendar watches for its mobile breakpoint,
 * so a spec decides the viewport class instead of the Karma window's real size.
 */
class FakeMediaQueryList {
  /** Whether the viewport is below the mobile breakpoint. */
  matches = false;
  /** Listeners currently attached for `change`. */
  readonly listeners = new Set<() => void>();

  /**
   * @param media The query string the component asked for.
   */
  constructor(readonly media: string) {}

  /** Records a `change` listener. */
  addEventListener(_type: string, listener: () => void): void {
    this.listeners.add(listener);
  }

  /** Drops a `change` listener. */
  removeEventListener(_type: string, listener: () => void): void {
    this.listeners.delete(listener);
  }

  /** Simulates the viewport crossing the breakpoint. */
  cross(matches: boolean): void {
    this.matches = matches;
    this.listeners.forEach((listener) => listener());
  }
}

/** Wednesday 15 January 2025. Its week runs Mon 13 – Sun 19 January. */
const WEDNESDAY_15_JAN = new Date(2025, 0, 15);

describe('CalendarViewComponent', () => {
  let fixture: ComponentFixture<CalendarViewComponent>;
  let mediaQuery: FakeMediaQueryList | undefined;

  /**
   * Builds the calendar focused on a given day in a given view. Neither is an input: the
   * calendar opens on today in week view, so a spec places it before the first render.
   */
  async function createCalendar(view: CalendarView, focus = WEDNESDAY_15_JAN): Promise<void> {
    fixture = TestBed.createComponent(CalendarViewComponent);
    fixture.componentInstance.currentView = view;
    fixture.componentInstance.focusDay = new Date(focus);
    await fixture.whenStable();
  }

  /** The calendar's root element. */
  function root(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  /** The period label in the toolbar. */
  function periodLabel(): string {
    return root().querySelector('h2')!.textContent!.trim();
  }

  /** Clicks a toolbar button by its accessible name or text, then lets the view repaint. */
  async function clickButton(name: string): Promise<void> {
    const button = Array.from(root().querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.getAttribute('aria-label') === name || b.textContent!.trim() === name,
    );
    if (!button) throw new Error(`no button named ${name}`);
    button.click();
    await fixture.whenStable();
  }

  /** Types a date into the toolbar's date picker. */
  async function pickDate(value: string): Promise<void> {
    const input = root().querySelector<HTMLInputElement>('input[type="date"]')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  /** The view tabs. */
  function tabs(): HTMLElement[] {
    return Array.from(root().querySelectorAll<HTMLElement>('[role="tablist"] [role="tab"]'));
  }

  /** The label of the selected view tab. */
  function selectedTab(): string {
    return tabs()
      .find((t) => t.getAttribute('aria-selected') === 'true')!
      .textContent!.trim();
  }

  beforeEach(async () => {
    // These specs exercise the desktop view logic (month/week switching, period labels). Pin a
    // desktop viewport so the responsive mobile breakpoint — which forces day view on a narrow
    // window — doesn't override the view under test on whatever size the Karma browser opens at.
    mediaQuery = undefined;
    vi.spyOn(window, 'matchMedia').mockImplementation((media: string) => {
      mediaQuery = new FakeMediaQueryList(media);
      return mediaQuery as unknown as MediaQueryList;
    });
    await TestBed.configureTestingModule({
      imports: [CalendarViewComponent],
      providers: [{ provide: MnLanguageService, useClass: LanguageStub }],
    }).compileComponents();
  });

  describe('view switcher', () => {
    it('keeps inactive tabs on base-content and marks the active tab bold', async () => {
      await createCalendar(CalendarView.WEEK);

      const active = tabs().find((t) => t.getAttribute('aria-selected') === 'true')!;
      const inactive = tabs().filter((t) => t !== active);

      expect(active.classList).toContain('font-semibold');
      expect(inactive.length).toBe(2);
      inactive.forEach((t) => expect(t.classList).toContain('text-base-content!'));
    });

    it('switches the rendered view and the period label without moving the focus day', async () => {
      await createCalendar(CalendarView.DAY);
      expect(root().querySelector('mn-calendar-day')).not.toBeNull();

      await clickButton('Month');

      expect(selectedTab()).toBe('Month');
      expect(root().querySelector('mn-calendar-month')).not.toBeNull();
      expect(root().querySelector('mn-calendar-day')).toBeNull();
      expect(periodLabel()).toBe('January 2025');

      await clickButton('Day');
      expect(periodLabel()).toBe('January 15, 2025');
    });
  });

  describe('navigating', () => {
    it('steps a day at a time in day view', async () => {
      await createCalendar(CalendarView.DAY);

      await clickButton('Next');
      expect(periodLabel()).toBe('January 16, 2025');

      await clickButton('Previous');
      await clickButton('Previous');
      expect(periodLabel()).toBe('January 14, 2025');
    });

    it('steps a week at a time in week view', async () => {
      await createCalendar(CalendarView.WEEK);

      await clickButton('Next');
      expect(periodLabel()).toBe('20 – Jan 26, 2025');

      await clickButton('Previous');
      expect(periodLabel()).toBe('13 – Jan 19, 2025');
    });

    it('steps a month at a time in month view', async () => {
      await createCalendar(CalendarView.MONTH);

      await clickButton('Next');
      expect(periodLabel()).toBe('February 2025');
    });

    it('does not overshoot a short month', async () => {
      // 31 January plus a month is 28 February — `setMonth` alone would land on
      // 3 March, silently skipping the month the user asked for.
      await createCalendar(CalendarView.MONTH, new Date(2025, 0, 31));

      await clickButton('Next');
      await clickButton('Day');
      expect(periodLabel()).toBe('February 28, 2025');
    });

    it('asks for fresh events on open and whenever the focus day moves', async () => {
      const requested: Date[] = [];
      fixture = TestBed.createComponent(CalendarViewComponent);
      fixture.componentInstance.currentView = CalendarView.DAY;
      fixture.componentInstance.focusDay = new Date(WEDNESDAY_15_JAN);
      fixture.componentInstance.RequestNewCalendarItemsEvent.subscribe((d) => requested.push(d));
      await fixture.whenStable();

      await clickButton('Next');
      await clickButton('Today');
      await pickDate('2025-03-09');

      expect(requested.length).toBe(4);
      expect(requested[0].getDate()).toBe(15);
      expect(requested[3].getMonth()).toBe(2);
      expect(requested[3].getDate()).toBe(9);
    });

    it('returns to today', async () => {
      await createCalendar(CalendarView.DAY, new Date(2020, 0, 1));

      await clickButton('Today');

      const today = new Date();
      const expected = today.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
      expect(periodLabel()).toBe(expected);
    });

    it('jumps to a picked date and ignores an empty or invalid one', async () => {
      await createCalendar(CalendarView.DAY);

      await pickDate('');
      expect(periodLabel()).toBe('January 15, 2025');

      await pickDate('2025-03-09');
      expect(periodLabel()).toBe('March 9, 2025');
    });
  });

  describe('the period label', () => {
    it('names the day without its weekday', async () => {
      // 2025 is not the current year, so the year still shows.
      await createCalendar(CalendarView.DAY);
      expect(periodLabel()).toBe('January 15, 2025');
    });

    it('drops the year in day view while it is the obvious one', async () => {
      const thisYear = new Date();
      thisYear.setMonth(7, 24);
      await createCalendar(CalendarView.DAY, thisYear);
      expect(periodLabel()).toBe('August 24');
    });

    it('names the month in month view', async () => {
      await createCalendar(CalendarView.MONTH);
      expect(periodLabel()).toBe('January 2025');
    });

    it('names the week as a range in week view', async () => {
      await createCalendar(CalendarView.WEEK);
      // Mon 13 – Sun 19 January: one month, so the start needs no month of its own.
      expect(periodLabel()).toBe('13 – Jan 19, 2025');
    });

    it('spells out both months when the week straddles two', async () => {
      // Mon 27 January – Sun 2 February 2025.
      await createCalendar(CalendarView.WEEK, new Date(2025, 0, 29));
      expect(periodLabel()).toBe('Jan 27 – Feb 2, 2025');
    });
  });

  describe('accessibility', () => {
    it("ties each calendar's tabs to its own panel and date picker", async () => {
      await createCalendar(CalendarView.WEEK);
      const firstPanel = root().querySelector('[role="tabpanel"]')!.id;
      expect(tabs().every((t) => t.getAttribute('aria-controls') === firstPanel)).toBe(true);
      expect(root().querySelector('input[type="date"]')!.id).toBe(`${firstPanel}-date`);

      await createCalendar(CalendarView.WEEK);
      const secondPanel = root().querySelector('[role="tabpanel"]')!.id;
      expect(secondPanel).not.toBe(firstPanel);
      expect(tabs().every((t) => t.getAttribute('aria-controls') === secondPanel)).toBe(true);
    });
  });

  describe('the mobile breakpoint', () => {
    it('watches the breakpoint through matchMedia instead of a window resize listener', async () => {
      const addListener = vi.spyOn(window, 'addEventListener');
      await createCalendar(CalendarView.WEEK);

      expect(mediaQuery?.media).toBe('not all and (min-width: 768px)');
      expect(mediaQuery?.listeners.size).toBe(1);
      expect(vi.mocked(addListener).mock.calls.some(([type]) => type === 'resize')).toBe(false);
    });

    it('switches to day view below the breakpoint and keeps the switcher usable (gM2XdeMo)', async () => {
      await createCalendar(CalendarView.WEEK);
      expect(selectedTab()).toBe('Week');

      mediaQuery!.cross(true);
      await fixture.whenStable();

      expect(selectedTab()).toBe('Day');
      expect(root().querySelector('mn-calendar-day')).not.toBeNull();
      expect(tabs().length).toBe(3);

      await clickButton('Week');
      expect(selectedTab()).toBe('Week');
    });

    it('stops listening when the calendar is destroyed', async () => {
      await createCalendar(CalendarView.WEEK);
      const query = mediaQuery!;

      fixture.destroy();

      expect(query.listeners.size).toBe(0);
    });
  });
});
