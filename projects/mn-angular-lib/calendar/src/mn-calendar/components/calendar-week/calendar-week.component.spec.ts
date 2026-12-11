import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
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

@Component({
  standalone: true,
  imports: [CalendarWeekComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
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
  focusDay = new Date(2026, 10, 3, 12, 0, 0);
  events$ = new BehaviorSubject<CalendarEvent[]>([]);
  focus$ = new BehaviorSubject<Date>(this.focusDay);
  config = resolveCalendarConfig({ startHour: 7, endHour: 22 });
}

describe('CalendarWeekComponent vertical scroll', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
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

  it('scrolls to the first event once the new week\'s events arrive after the date change', fakeAsync(() => {
    const notThisWeek = new Date(2031, 2, 4, 12, 0, 0);
    fixture.detectChanges();
    tick();
    const debug = fixture.debugElement.query(By.directive(CalendarWeekComponent));
    const host = debug.nativeElement as HTMLElement;
    host.style.height = '200px';
    host.style.display = 'flex';
    host.style.flexDirection = 'column';
    host.style.overflow = 'hidden';
    fixture.detectChanges();
    const el = (debug.componentInstance as CalendarWeekComponent).bodyScroller!.nativeElement;

    // calendar-view emits the new date first and only then requests its events.
    fixture.componentInstance.focus$.next(notThisWeek);
    fixture.detectChanges();
    tick();
    expect(el.scrollTop).withContext('no events yet: start at the top').toBe(0);

    fixture.componentInstance.events$.next([
      {
        ...ev('eve', 20),
        startTime: new Date(2031, 2, 4, 20, 0, 0),
        endTime: new Date(2031, 2, 4, 21, 0, 0),
      },
    ]);
    fixture.detectChanges();
    tick();

    expect(el.scrollTop).toBeGreaterThan(50);
  }));

  it('does not snap back to the initial row when events are re-emitted after the user scrolled', fakeAsync(() => {
    fixture.componentInstance.events$.next([ev('eve', 20)]);
    fixture.detectChanges();
    tick();
    const debug = fixture.debugElement.query(By.directive(CalendarWeekComponent));
    const host = debug.nativeElement as HTMLElement;
    host.style.height = '200px';
    host.style.display = 'flex';
    host.style.flexDirection = 'column';
    host.style.overflow = 'hidden';
    fixture.detectChanges();
    const week = debug.componentInstance as CalendarWeekComponent;
    week.scrollToInitialRow();

    const el = week.bodyScroller!.nativeElement;
    el.scrollTop = 10;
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

describe('CalendarWeekComponent rendering', () => {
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

  it('keeps each split segment of a multi-day event on its own renderer', fakeAsync(() => {
    const multiDay: CalendarEvent = {
      ...ev('long', 20),
      endTime: new Date(2026, 10, 4, 10, 0, 0),
    };
    fixture.componentInstance.events$.next([multiDay]);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    const before = fixture.debugElement
      .queryAll(By.directive(CalendarEventDefaultComponent))
      .map((d) => d.componentInstance);
    expect(before.length).toBe(2);

    fixture.componentInstance.events$.next([{ ...multiDay }]);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const after = fixture.debugElement
      .queryAll(By.directive(CalendarEventDefaultComponent))
      .map((d) => d.componentInstance);
    expect(after).toEqual(before);
  }));
});
