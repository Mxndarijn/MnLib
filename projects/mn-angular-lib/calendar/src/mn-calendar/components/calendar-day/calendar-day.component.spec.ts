import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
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
 * Short host so a 07–22 day grid (30 × 1.5rem rows) must scroll vertically
 * (R7QVk8rz / G6pB4jWN — SuperBottie option 1).
 */
@Component({
  standalone: true,
  imports: [CalendarDayComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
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
  focusDay = new Date(2026, 10, 3, 12, 0, 0); // Tue 3 Nov 2026
  events$ = new BehaviorSubject<CalendarEvent[]>([]);
  focus$ = new BehaviorSubject<Date>(this.focusDay);
  config = resolveCalendarConfig({ startHour: 7, endHour: 22 });
}

describe('CalendarDayComponent vertical scroll (R7QVk8rz / G6pB4jWN)', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  });

  function dayDebug() {
    return fixture.debugElement.query(By.directive(CalendarDayComponent));
  }

  function day(): CalendarDayComponent {
    return dayDebug().componentInstance as CalendarDayComponent;
  }

  /** Constrain the day host like calendar-view's sized panel does in the app. */
  function constrainDayHost(): void {
    const el = dayDebug().nativeElement as HTMLElement;
    el.style.height = '200px';
    el.style.display = 'flex';
    el.style.flexDirection = 'column';
    el.style.overflow = 'hidden';
  }

  function scroller(): HTMLElement {
    return day().bodyScroller!.nativeElement;
  }

  it('lets the full startHour–endHour range scroll instead of clipping evening rows', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    constrainDayHost();
    fixture.detectChanges();

    const el = scroller();
    expect(el).withContext('body scroller should exist').toBeTruthy();
    expect(getComputedStyle(el).overflowY).toMatch(/auto|scroll/);
    expect(day().totalRows).toBe(30);

    // Fail-before: overflow-hidden + minmax(1.5rem,1fr) kept scrollHeight ≈ clientHeight.
    expect(el.scrollHeight)
      .withContext(`expected scrollable body: scroll=${el.scrollHeight} client=${el.clientHeight}`)
      .toBeGreaterThan(el.clientHeight + 100);

    el.scrollTop = el.scrollHeight;
    expect(el.scrollTop).toBeGreaterThan(0);
  }));

  /** A day that is never "today", so the now-line cannot decide the scroll. */
  const notToday = new Date(2031, 2, 4, 12, 0, 0);

  /** An evening event on {@link notToday}. */
  const eveningEvent = (): CalendarEvent => ({
    id: 'eve',
    title: 'Evening training',
    description: '',
    startTime: new Date(2031, 2, 4, 20, 0, 0),
    endTime: new Date(2031, 2, 4, 21, 0, 0),
    color: { id: 'blue', colorName: 'Blue', primaryColor: '#3366ff', secondaryColor: '#e8eeff' },
  });

  /** Renders, constrains the host, then changes the date the way calendar-view does. */
  function openThenChangeDate(): void {
    fixture.detectChanges();
    tick();
    constrainDayHost();
    fixture.detectChanges();
    // calendar-view emits the new date first and only then requests its events.
    fixture.componentInstance.focus$.next(notToday);
    fixture.detectChanges();
    tick();
  }

  it('scrolls to the first event once that date\'s events arrive after the date change', fakeAsync(() => {
    openThenChangeDate();
    const el = scroller();
    expect(el.scrollTop).withContext('no events yet: start at the top').toBe(0);

    fixture.componentInstance.events$.next([eveningEvent()]);
    fixture.detectChanges();
    tick();

    expect(el.scrollTop).toBeGreaterThan(50);
  }));

  it('keeps the user\'s position when they scroll before the events arrive', fakeAsync(() => {
    openThenChangeDate();
    const el = scroller();
    el.dispatchEvent(new WheelEvent('wheel'));
    el.scrollTop = 10;

    fixture.componentInstance.events$.next([eveningEvent()]);
    fixture.detectChanges();
    tick();

    expect(el.scrollTop).toBe(10);
  }));

  it('does not snap back to the initial row when events are re-emitted after the user scrolled', fakeAsync(() => {
    const ev = (id: string, h: number): CalendarEvent => ({
      id,
      title: id,
      description: '',
      startTime: new Date(2026, 10, 3, h, 0, 0),
      endTime: new Date(2026, 10, 3, h + 1, 0, 0),
      color: { id: 'blue', colorName: 'Blue', primaryColor: '#3366ff', secondaryColor: '#e8eeff' },
    });
    fixture.componentInstance.events$.next([ev('eve', 20)]);
    fixture.detectChanges();
    tick();
    constrainDayHost();
    fixture.detectChanges();
    day().scrollToInitialRow();

    const el = scroller();
    el.scrollTop = 10; // user scrolled away from the initial position
    fixture.componentInstance.events$.next([ev('eve', 20), ev('early', 8)]);
    fixture.detectChanges();
    tick();

    expect(el.scrollTop).toBe(10);
  }));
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

  const ev = (id: string, h: number): CalendarEvent => ({
    id,
    title: id,
    description: '',
    startTime: new Date(2026, 10, 3, h, 0, 0),
    endTime: new Date(2026, 10, 3, h + 1, 0, 0),
    color: { id: 'blue', colorName: 'Blue', primaryColor: '#3366ff', secondaryColor: '#e8eeff' },
  });

  it('labels the hour gutter through the CALENDAR_DATE_FORMATTER token', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('H7');
    expect(fixture.nativeElement.textContent).toContain('H21');
  }));

  it('updates the rendered event in place when the same event is re-emitted', fakeAsync(() => {
    fixture.componentInstance.events$.next([ev('a', 9)]);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    const first = fixture.debugElement.query(By.directive(CalendarEventDefaultComponent)).componentInstance;

    // The host re-emits its list: the view splits it into fresh `{...event}` copies.
    fixture.componentInstance.events$.next([{ ...ev('a', 9), title: 'Renamed' }]);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const renderers = fixture.debugElement.queryAll(By.directive(CalendarEventDefaultComponent));
    expect(renderers.length).toBe(1);
    expect(renderers[0].componentInstance).toBe(first);
    expect(fixture.nativeElement.textContent).toContain('Renamed');
  }));
});
