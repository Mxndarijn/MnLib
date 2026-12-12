import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { BehaviorSubject } from 'rxjs';
import { CalendarDayComponent } from './calendar-day.component';
import {
  CALENDAR_DATE_FORMATTER,
  CalendarDateFormatter,
  CalendarEvent,
  DefaultCalendarDateFormatter,
  resolveCalendarConfig,
} from 'mn-angular-lib/calendar-core';
import { CalendarEventDefaultComponent } from '../calendar-event-default/calendar-event-default.component';

/**
 * Lets the view render and its async work land: the hour labels come from a Promise-returning
 * formatter, and the initial scroll waits for them.
 */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  await new Promise((resolve) => setTimeout(resolve));
  await fixture.whenStable();
}

/**
 * Short host so a 07–22 day grid (30 × 1.5rem rows) must scroll vertically
 * (R7QVk8rz / G6pB4jWN — SuperBottie option 1). The bound fields never change: the test
 * drives the view through the two streams, as calendar-view does.
 */
@Component({
  standalone: true,
  imports: [CalendarDayComponent],
  template: `
    <div class="host" style="height: 200px; width: 400px">
      <mn-calendar-day
        [focusDay]="focusDay"
        [eventsChanged]="events$"
        [focusDayChanged]="focus$"
        [config]="config"
      ></mn-calendar-day>
    </div>
  `,
})
class HostComponent {
  /** The day first shown: Tue 3 Nov 2026. */
  readonly focusDay = new Date(2026, 10, 3, 12, 0, 0);
  /** The event stream the day view subscribes to. */
  readonly events$ = new BehaviorSubject<CalendarEvent[]>([]);
  /** The date stream the day view subscribes to. */
  readonly focus$ = new BehaviorSubject<Date>(this.focusDay);
  /** A 07–22 window. */
  readonly config = resolveCalendarConfig({ startHour: 7, endHour: 22 });
}

/** A one-hour event on 3 Nov 2026 starting at hour `h`. */
const ev = (id: string, h: number): CalendarEvent => ({
  id,
  title: id,
  description: '',
  startTime: new Date(2026, 10, 3, h, 0, 0),
  endTime: new Date(2026, 10, 3, h + 1, 0, 0),
  color: { id: 'blue', colorName: 'Blue', primaryColor: '#3366ff', secondaryColor: '#e8eeff' },
});

describe('CalendarDayComponent vertical scroll (R7QVk8rz / G6pB4jWN)', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  });

  /** The day view's host element. */
  function dayEl(): HTMLElement {
    return fixture.debugElement.query(By.directive(CalendarDayComponent))
      .nativeElement as HTMLElement;
  }

  /** The grid's vertically scrolling body. */
  function scroller(): HTMLElement {
    const grid = dayEl().querySelector('[role="grid"]')!;
    const body = Array.from(grid.children).find((c) =>
      /auto|scroll/.test(getComputedStyle(c).overflowY),
    );
    if (!body) throw new Error('the day grid has no scrolling body');
    return body as HTMLElement;
  }

  /** Renders, then constrains the day host like calendar-view's sized panel does in the app. */
  async function renderConstrained(): Promise<void> {
    fixture.detectChanges();
    const el = dayEl();
    el.style.height = '200px';
    el.style.display = 'flex';
    el.style.flexDirection = 'column';
    el.style.overflow = 'hidden';
    await settle(fixture);
  }

  it('lets the full startHour–endHour range scroll instead of clipping evening rows', async () => {
    await renderConstrained();

    const el = scroller();
    // Fail-before: overflow-hidden + minmax(1.5rem,1fr) kept scrollHeight ≈ clientHeight.
    expect(
      el.scrollHeight,
      `expected scrollable body: scroll=${el.scrollHeight} client=${el.clientHeight}`,
    ).toBeGreaterThan(el.clientHeight + 100);

    el.scrollTop = el.scrollHeight;
    expect(el.scrollTop).toBeGreaterThan(0);
  });

  /** A day that is never "today", so the now-line cannot decide the scroll. */
  const notToday = new Date(2031, 2, 4, 12, 0, 0);

  /** An evening event on {@link notToday}. */
  const eveningEvent = (): CalendarEvent => ({
    ...ev('eve', 20),
    title: 'Evening training',
    startTime: new Date(2031, 2, 4, 20, 0, 0),
    endTime: new Date(2031, 2, 4, 21, 0, 0),
  });

  /** Renders, constrains the host, then changes the date the way calendar-view does. */
  async function openThenChangeDate(): Promise<void> {
    await renderConstrained();
    // calendar-view emits the new date first and only then requests its events.
    fixture.componentInstance.focus$.next(notToday);
    await settle(fixture);
  }

  it("scrolls to the first event once that date's events arrive after the date change", async () => {
    await openThenChangeDate();
    const el = scroller();
    expect(el.scrollTop, 'no events yet: start at the top').toBe(0);

    fixture.componentInstance.events$.next([eveningEvent()]);
    await settle(fixture);

    expect(el.scrollTop).toBeGreaterThan(50);
  });

  it("keeps the user's position when they scroll before the events arrive", async () => {
    await openThenChangeDate();
    const el = scroller();
    el.dispatchEvent(new WheelEvent('wheel'));
    el.scrollTop = 10;

    fixture.componentInstance.events$.next([eveningEvent()]);
    await settle(fixture);

    expect(el.scrollTop).toBe(10);
  });

  it('does not snap back to the initial row when events are re-emitted after the user scrolled', async () => {
    fixture.componentInstance.events$.next([ev('eve', 20)]);
    await renderConstrained();

    const el = scroller();
    el.scrollTop = 10; // user scrolled away from the initial position
    // A re-scroll would land on the 08:00 event, at the top.
    fixture.componentInstance.events$.next([ev('eve', 20), ev('early', 8)]);
    await settle(fixture);

    expect(el.scrollTop).toBe(10);
  });
});

/** A formatter whose labels are recognisably not the default `Intl` output. */
function markerFormatter(): CalendarDateFormatter {
  const base = new DefaultCalendarDateFormatter();
  return {
    formatTimeI: (hour: number) => Promise.resolve(`H${hour}`),
    formatTime: (date: Date | undefined) => Promise.resolve(date ? `T${date.getHours()}` : ''),
    formatDateTime: (date: Date) => base.formatDateTime(date),
    formatDate: (date: Date) => base.formatDate(date),
    formatDateForFormControl: (date: Date) => base.formatDateForFormControl(date),
    isSameDay: (a: Date, b: Date) => base.isSameDay(a, b),
    formatMonthName: (date: Date) => base.formatMonthName(date),
  };
}

describe('CalendarDayComponent rendering', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: CALENDAR_DATE_FORMATTER, useFactory: markerFormatter }],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  });

  it('labels the hour gutter through the CALENDAR_DATE_FORMATTER token', async () => {
    await settle(fixture);

    expect(fixture.nativeElement.textContent).toContain('H7');
    expect(fixture.nativeElement.textContent).toContain('H21');
  });

  it('updates the rendered event in place when the same event is re-emitted', async () => {
    fixture.componentInstance.events$.next([ev('a', 9)]);
    await settle(fixture);
    const first = fixture.debugElement.query(
      By.directive(CalendarEventDefaultComponent),
    ).nativeElement;

    // The host re-emits its list: the view splits it into fresh `{...event}` copies.
    fixture.componentInstance.events$.next([{ ...ev('a', 9), title: 'Renamed' }]);
    await settle(fixture);

    const renderers = fixture.debugElement.queryAll(By.directive(CalendarEventDefaultComponent));
    expect(renderers.length).toBe(1);
    expect(renderers[0].nativeElement).toBe(first);
    expect(fixture.nativeElement.textContent).toContain('Renamed');
  });
});
