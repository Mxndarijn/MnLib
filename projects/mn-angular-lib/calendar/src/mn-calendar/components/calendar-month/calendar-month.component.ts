import {
  ChangeDetectorRef,
  Component,
  EventEmitter,
  inject,
  Input,
  OnDestroy,
  OnInit,
  Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Observable, Subject, takeUntil } from 'rxjs';
import { CalendarEvent } from 'mn-angular-lib/calendar-core';
import {
  CalendarConfig,
  DEFAULT_CALENDAR_CONFIG,
  MonthItem,
  resolveCalendarConfig,
} from 'mn-angular-lib/calendar-core';
import { CALENDAR_DATE_FORMATTER, CalendarDateFormatter } from 'mn-angular-lib/calendar-core';
import { DefaultCalendarDateFormatter } from 'mn-angular-lib/calendar-core';
import { MnLanguageService } from 'mn-angular-lib/core';

/** Most event chips a month cell shows before collapsing the rest into "+N more". */
const MAX_VISIBLE_EVENTS = 3;

/** A month cell with everything its template needs resolved when the grid is built. */
type MonthCell = MonthItem & {
  /** Stable `@for` key (the date's timestamp). */
  key: number;
  /** The first {@link MAX_VISIBLE_EVENTS} events, rendered as chips. */
  visibleEvents: CalendarEvent[];
  /** Number of events beyond {@link visibleEvents}; `0` hides the overflow pill. */
  overflowCount: number;
  /** Accessible name of the cell. */
  ariaLabel: string;
};

/**
 * Month grid view showing a 7Ã—6 grid of day cells.
 *
 * Each cell displays the day number and up to 3 coloured dots representing
 * events on that day. Clicking a cell emits `dayClicked`.
 */
@Component({
  selector: 'mn-calendar-month',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './calendar-month.component.html',
})
export class CalendarMonthComponent implements OnInit, OnDestroy {
  private readonly lang = inject(MnLanguageService);
  private readonly cdr = inject(ChangeDetectorRef);

  /**
   * Accessible name for this control. Resolved through the conventional
   * `mnCalendar.monthView` key so an app can translate it, falling back to English when the
   * key is not defined rather than leaking the raw key into the UI.
   */
  get monthViewLabel(): string {
    return this.lang.translateIfPresent('mnCalendar.monthView') ?? 'Month view';
  }

  /** The date whose month is displayed. */
  @Input() focusDay!: Date;
  /** Observable that emits the full event list whenever it changes. */
  @Input() eventsChanged!: Observable<CalendarEvent[]>;
  /** Observable that emits when the focus day changes. */
  @Input() focusDayChanged!: Observable<Date>;
  /** Resolved calendar configuration passed from the parent view. */
  @Input() config?: CalendarConfig;
  /** Emits the date of a clicked day cell. */
  @Output() dayClicked = new EventEmitter<Date>();

  monthItems: MonthCell[] = [];
  /** Short weekday column headers (e.g. "Mon"), kept compact for the narrow columns. */
  weekdayLabels: string[];
  /** Word shown after the "+N" overflow count (e.g. "more"), from config. */
  moreEventsLabel = DEFAULT_CALENDAR_CONFIG.moreEventsLabel;

  private events: CalendarEvent[] = [];
  private destroy$ = new Subject<void>();
  /** Date formatter; the consumer's {@link CALENDAR_DATE_FORMATTER} when provided. */
  private readonly formatter: CalendarDateFormatter =
    inject<CalendarDateFormatter | null>(CALENDAR_DATE_FORMATTER, { optional: true }) ??
    new DefaultCalendarDateFormatter();

  constructor() {
    this.weekdayLabels = DEFAULT_CALENDAR_CONFIG.shortDayNames;
  }

  ngOnInit() {
    const resolved = this.config
      ? resolveCalendarConfig(this.config)
      : { ...DEFAULT_CALENDAR_CONFIG };
    this.weekdayLabels = resolved.shortDayNames;
    this.moreEventsLabel = resolved.moreEventsLabel;
    this.buildMonth();

    // Both subscriptions mark the view: the grid is rebuilt into plain fields, so in a zoneless
    // app nothing else tells Angular this component has to be re-rendered. Without it a month
    // whose events arrive from a stream — a fetch, a parent seeding its list — stays blank until
    // some unrelated interaction happens to trigger change detection.
    if (this.eventsChanged) {
      this.eventsChanged.pipe(takeUntil(this.destroy$)).subscribe((events) => {
        this.events = events;
        this.buildMonth();
        this.cdr.markForCheck();
      });
    }

    if (this.focusDayChanged) {
      this.focusDayChanged.pipe(takeUntil(this.destroy$)).subscribe((date) => {
        this.focusDay = date;
        this.buildMonth();
        this.cdr.markForCheck();
      });
    }
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Emits the clicked day's date. */
  onDayClick(date: Date) {
    this.dayClicked.emit(date);
  }

  /** Builds the 42-cell month grid (6 rows Ã— 7 columns). */
  private buildMonth() {
    if (!this.focusDay) return;

    const year = this.focusDay.getFullYear();
    const month = this.focusDay.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    let startOffset = firstDay.getDay() - 1;
    if (startOffset < 0) startOffset = 6;

    const today = new Date();
    this.monthItems = [];

    for (let i = startOffset - 1; i >= 0; i--) {
      const date = new Date(year, month, -i);
      this.monthItems.push(this.createMonthItem(date, false, today));
    }

    for (let d = 1; d <= lastDay.getDate(); d++) {
      const date = new Date(year, month, d);
      this.monthItems.push(this.createMonthItem(date, true, today));
    }

    const remaining = 42 - this.monthItems.length;
    for (let i = 1; i <= remaining; i++) {
      const date = new Date(year, month + 1, i);
      this.monthItems.push(this.createMonthItem(date, false, today));
    }
  }

  /** Builds one cell, resolving its events, overflow count and label up front. */
  private createMonthItem(date: Date, isCurrentMonth: boolean, today: Date): MonthCell {
    const isToday = this.formatter.isSameDay(date, today);
    const dayEvents = this.events.filter(
      (e) =>
        this.formatter.isSameDay(e.startTime, date) ||
        this.formatter.isSameDay(e.endTime, date) ||
        (e.startTime < date && e.endTime > date),
    );

    return {
      date,
      dayNumber: date.getDate(),
      isCurrentMonth,
      isToday,
      events: dayEvents,
      key: date.getTime(),
      visibleEvents: dayEvents.slice(0, MAX_VISIBLE_EVENTS),
      overflowCount: Math.max(0, dayEvents.length - MAX_VISIBLE_EVENTS),
      ariaLabel: date.toDateString(),
    };
  }
}
