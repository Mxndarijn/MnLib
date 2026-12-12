import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { BehaviorSubject } from 'rxjs';
import { CalendarWeekComponent } from './calendar-week.component';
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
 * Short host so the week grid must scroll vertically. The bound fields never change: the test
 * drives the view through the two streams, as calendar-view does.
 */
@Component({
  standalone: true,
  imports: [CalendarWeekComponent],
  template: `
    <div class="host" style="height: 200px; width: 600px">
      <mn-calendar-week
        [focusDay]="focusDay"
        [eventsChanged]="events$"
        [focusDayChanged]="focus$"
        [config]="config"
      ></mn-calendar-week>
    </div>
  `,
})
class HostComponent {
  /** The day first shown: Tue 3 Nov 2026. */
  readonly focusDay = new Date(2026, 10, 3, 12, 0, 0);
  /** The event stream the week view subscribes to. */
  readonly events$ = new BehaviorSubject<CalendarEvent[]>([]);
  /** The date stream the week view subscribes to. */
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

describe('CalendarWeekComponent vertical scroll', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  });

  /** Renders, then constrains the week host like calendar-view's sized panel does in the app. */
  async function renderConstrained(): Promise<HTMLElement> {
    fixture.detectChanges();
    const host = fixture.debugElement.query(By.directive(CalendarWeekComponent))
      .nativeElement as HTMLElement;
    host.style.height = '200px';
    host.style.display = 'flex';
    host.style.flexDirection = 'column';
    host.style.overflow = 'hidden';
    await settle(fixture);
    const grid = host.querySelector('[role="grid"]')!;
    const body = Array.from(grid.children).find((c) =>
      /auto|scroll/.test(getComputedStyle(c).overflowY),
    );
    if (!body) throw new Error('the week grid has no scrolling body');
    return body as HTMLElement;
  }

  it("scrolls to the first event once the new week's events arrive after the date change", async () => {
    const notThisWeek = new Date(2031, 2, 4, 12, 0, 0);
    const el = await renderConstrained();

    // calendar-view emits the new date first and only then requests its events.
    fixture.componentInstance.focus$.next(notThisWeek);
    await settle(fixture);
    expect(el.scrollTop, 'no events yet: start at the top').toBe(0);

    fixture.componentInstance.events$.next([
      {
        ...ev('eve', 20),
        startTime: new Date(2031, 2, 4, 20, 0, 0),
        endTime: new Date(2031, 2, 4, 21, 0, 0),
      },
    ]);
    await settle(fixture);

    expect(el.scrollTop).toBeGreaterThan(50);
  });

  it('does not snap back to the initial row when events are re-emitted after the user scrolled', async () => {
    fixture.componentInstance.events$.next([ev('eve', 20)]);
    const el = await renderConstrained();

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

describe('CalendarWeekComponent rendering', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: CALENDAR_DATE_FORMATTER, useFactory: markerFormatter }],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  });

  /** The event renderer elements, in DOM order. */
  function renderers(): HTMLElement[] {
    return fixture.debugElement
      .queryAll(By.directive(CalendarEventDefaultComponent))
      .map((d) => d.nativeElement as HTMLElement);
  }

  it('labels the hour gutter through the CALENDAR_DATE_FORMATTER token', async () => {
    await settle(fixture);

    expect(fixture.nativeElement.textContent).toContain('H7');
    expect(fixture.nativeElement.textContent).toContain('H21');
  });

  it('updates the rendered event in place when the same event is re-emitted', async () => {
    fixture.componentInstance.events$.next([ev('a', 9)]);
    await settle(fixture);
    const [first] = renderers();

    // The host re-emits its list: the view splits it into fresh `{...event}` copies.
    fixture.componentInstance.events$.next([{ ...ev('a', 9), title: 'Renamed' }]);
    await settle(fixture);

    expect(renderers()).toEqual([first]);
    expect(fixture.nativeElement.textContent).toContain('Renamed');
  });

  it('keeps each split segment of a multi-day event on its own renderer', async () => {
    const multiDay: CalendarEvent = {
      ...ev('long', 20),
      endTime: new Date(2026, 10, 4, 10, 0, 0),
    };
    fixture.componentInstance.events$.next([multiDay]);
    await settle(fixture);
    const before = renderers();
    expect(before.length).toBe(2);

    fixture.componentInstance.events$.next([{ ...multiDay }]);
    await settle(fixture);

    expect(renderers()).toEqual(before);
  });
});
