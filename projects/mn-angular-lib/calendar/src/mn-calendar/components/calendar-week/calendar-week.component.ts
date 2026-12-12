import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  inject,
  Input,
  OnDestroy,
  OnInit,
  Output,
  Type,
  ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Observable, Subject, takeUntil } from 'rxjs';
import { CalendarEvent } from 'mn-angular-lib/calendar-core';
import { CalendarEventData } from 'mn-angular-lib/calendar-core';
import {
  CalendarConfig,
  ColumnDay,
  DEFAULT_CALENDAR_CONFIG,
  HourRow,
  resolveCalendarConfig,
} from 'mn-angular-lib/calendar-core';
import { CALENDAR_DATE_FORMATTER, CalendarDateFormatter } from 'mn-angular-lib/calendar-core';
import { DefaultCalendarDateFormatter } from 'mn-angular-lib/calendar-core';
import { CalendarEventLayoutService } from 'mn-angular-lib/calendar-core';
import { CalendarUtility } from 'mn-angular-lib/calendar-core';
import { CalendarEventComponent } from '../calendar-event/calendar-event.component';
import { MnLanguageService } from 'mn-angular-lib/core';

/** Extended hour row with a pre-resolved display label. */
type DisplayHourRow = {
  /** Formatted hour label shown in the gutter. */
  hourLabel: string;
} & HourRow;

/** One rendered event segment with its grid placement resolved ahead of change detection. */
type WeekEventLayout = {
  /** Stable `@for` key: the event id plus the segment start (split segments share an id). */
  key: string;
  /** The (possibly split) event segment handed to the renderer. */
  event: CalendarEvent;
  /** CSS `grid-row` value. */
  gridRow: string;
  /** CSS `grid-column` value. */
  gridColumn: string;
};

/**
 * Week grid view showing 7 day columns with half-hour time slots.
 *
 * Overlapping events within the same day are laid out in sub-columns
 * so they appear side-by-side rather than stacked.
 */
@Component({
  selector: 'mn-calendar-week',
  standalone: true,
  imports: [CommonModule, CalendarEventComponent],
  templateUrl: './calendar-week.component.html',
  providers: [CalendarEventLayoutService],
  host: { class: 'flex h-full min-h-0 flex-col overflow-hidden' },
})
export class CalendarWeekComponent implements OnInit, AfterViewInit, OnDestroy {
  /** Fixed half-hour row height (px) matching the template `1.5rem` rows. */
  static readonly ROW_HEIGHT_PX = 24;

  private readonly lang = inject(MnLanguageService);

  /**
   * Accessible name for this control. Resolved through the conventional
   * `mnCalendar.weekView` key so an app can translate it, falling back to English when the
   * key is not defined rather than leaking the raw key into the UI.
   */
  get weekViewLabel(): string {
    return this.lang.translateIfPresent('mnCalendar.weekView') ?? 'Week view';
  }

  private layoutService = inject(CalendarEventLayoutService);
  private cdr = inject(ChangeDetectorRef);

  /** Scrollable week body — vertical scroll for the full hour range (R7QVk8rz). */
  @ViewChild('bodyScroller') bodyScroller?: ElementRef<HTMLElement>;

  /**
   * True from open / a date change until that week's first events batch lands,
   * which then decides the initial scroll; later batches leave the user's scroll alone.
   * An empty batch does not count: the host replays its last (often still empty) list on
   * subscribe, before the real load lands.
   */
  private pendingInitialScroll = true;

  /** The user scrolled (wheel, touch, scrollbar) before events landed: keep their position. */
  onUserScrollIntent(): void {
    this.pendingInitialScroll = false;
  }

  /** The date around which the week is centred. */
  @Input() focusDay!: Date;
  /** Observable that emits the full event list whenever it changes. */
  @Input() eventsChanged!: Observable<CalendarEvent[]>;
  /** Observable that emits when the focus day changes. */
  @Input() focusDayChanged!: Observable<Date>;
  /** Resolved calendar configuration passed from the parent view. */
  @Input() config?: CalendarConfig;
  /** Optional custom event renderer component. */
  @Input() calendarEventComponent?: Type<CalendarEventData>;
  /** Emits when a calendar event is clicked. */
  @Output() eventClicked = new EventEmitter<CalendarEvent>();

  columns: ColumnDay[] = [];
  hourRows: DisplayHourRow[] = [];
  displayEvents: CalendarEvent[] = [];
  /** {@link displayEvents} with their grid placement precomputed, as the template renders them. */
  eventLayouts: WeekEventLayout[] = [];
  /** CSS `grid-column` value per day header, precomputed alongside {@link eventLayouts}. */
  headerColumns: string[] = [];
  totalRows = 0;
  currentTimeRow = 0;
  currentTimeCol = '';
  /** The current time, formatted for the label riding the now-line. */
  currentTimeLabel = '';
  gridTemplateColumns = 'repeat(7, 1fr)';

  private dayColumnMap: { subColumns: number; startCol: number }[] = [];
  private events: CalendarEvent[] = [];
  private destroy$ = new Subject<void>();
  /** Date formatter; the consumer's {@link CALENDAR_DATE_FORMATTER} when provided. */
  private readonly formatter: CalendarDateFormatter =
    inject<CalendarDateFormatter | null>(CALENDAR_DATE_FORMATTER, { optional: true }) ??
    new DefaultCalendarDateFormatter();
  private resolvedConfig!: CalendarConfig;
  private currentTimeInterval?: ReturnType<typeof setInterval>;

  ngOnInit() {
    this.resolvedConfig = this.config
      ? resolveCalendarConfig(this.config)
      : { ...DEFAULT_CALENDAR_CONFIG };
    this.buildColumns();
    this.updateCurrentTime();
    this.currentTimeInterval = setInterval(() => this.updateCurrentTime(), 60000);

    if (this.eventsChanged) {
      this.eventsChanged.pipe(takeUntil(this.destroy$)).subscribe((events) => {
        this.events = events;
        this.refreshEvents();
        // The host loads a week's events after the date change; the first batch
        // after open / date change is the one the initial scroll should see.
        if (this.pendingInitialScroll && events.length > 0) {
          this.pendingInitialScroll = false;
          this.scrollToInitialRow();
        }
        this.cdr.markForCheck();
      });
    }

    if (this.focusDayChanged) {
      this.focusDayChanged.pipe(takeUntil(this.destroy$)).subscribe((date) => {
        // A replay of the date already shown is not a date change: keep the scroll.
        const dateChanged = date.toDateString() !== this.focusDay?.toDateString();
        this.focusDay = date;
        this.buildColumns();
        this.refreshEvents();
        this.updateCurrentTime();
        if (dateChanged) {
          this.pendingInitialScroll = true;
          this.scrollToInitialRow();
        }
        this.cdr.markForCheck();
      });
    }

    // Build hour rows asynchronously (formatTimeI returns a Promise).
    this.buildHourRows().then(() => {
      this.cdr.markForCheck();
      this.scrollToInitialRow();
    });
  }

  ngAfterViewInit(): void {
    this.scrollToInitialRow();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.currentTimeInterval) clearInterval(this.currentTimeInterval);
  }

  /** Returns the CSS `grid-row` value for an event based on its start/end times. */
  getEventRow(event: CalendarEvent): string {
    const startRow = CalendarUtility.getCorrectRow(
      event.startTime.getHours(),
      event.startTime.getMinutes(),
      this.resolvedConfig.startHour,
    );
    const endRow = CalendarUtility.getCorrectRow(
      event.endTime.getHours(),
      event.endTime.getMinutes(),
      this.resolvedConfig.startHour,
    );
    return `${startRow} / ${Math.max(endRow, startRow + 1)}`;
  }

  /** Returns the CSS `grid-column` span for a day header, accounting for sub-columns. */
  getHeaderColumn(dayIndex: number): string {
    if (!this.dayColumnMap.length) return `${dayIndex + 2} / span 1`;
    const dayInfo = this.dayColumnMap[dayIndex];
    return `${dayInfo.startCol + 1} / span ${dayInfo.subColumns}`;
  }

  /** Returns the CSS `grid-column` value for an event within its day's sub-columns. */
  getEventColumn(event: CalendarEvent): string {
    const dayIdx = this.columns.findIndex((c) => this.formatter.isSameDay(c.date, event.startTime));
    if (dayIdx < 0) return '1 / span 1';
    const dayInfo = this.dayColumnMap[dayIdx];
    const subCol = (event.column ?? 0) + dayInfo.startCol;
    const width = event.width ?? 1;
    return `${subCol} / span ${width}`;
  }

  /** Forwards event click to parent. */
  onEventClick(event: CalendarEvent) {
    this.eventClicked.emit(event);
  }

  private async buildHourRows() {
    const hours = this.resolvedConfig.endHour - this.resolvedConfig.startHour;
    this.totalRows = hours * 2;

    const rows: DisplayHourRow[] = [];
    for (let i = 0; i < hours; i++) {
      const hour = this.resolvedConfig.startHour + i;
      const label = await this.formatter.formatTimeI(hour, 0);
      rows.push({
        hour,
        topRow: i * 2 + 1,
        bottomRow: i * 2 + 3,
        hourLabel: label,
      });
    }
    this.hourRows = rows;
  }

  /** Builds the 7 day columns for the current week (Mondayâ€“Sunday). */
  private buildColumns() {
    if (!this.focusDay) return;

    const shortNames = this.resolvedConfig.shortDayNames;
    const today = new Date();

    const day = this.focusDay.getDay();
    const mondayOffset = day === 0 ? -6 : 1 - day;
    const monday = new Date(this.focusDay);
    monday.setDate(this.focusDay.getDate() + mondayOffset);

    this.columns = [];
    for (let i = 0; i < 7; i++) {
      const date = new Date(monday);
      date.setDate(monday.getDate() + i);
      this.columns.push({
        date,
        dayName: shortNames[i],
        dayNumber: date.getDate(),
        isToday: this.formatter.isSameDay(date, today),
      });
    }
    this.refreshViewModel();
  }

  /** Filters, splits, and lays out events for the current week. */
  private refreshEvents() {
    if (!this.columns.length) return;

    const rangeStart = this.columns[0].date;
    const rangeEnd = new Date(this.columns[6].date);
    rangeEnd.setHours(23, 59, 59, 999);

    const filtered = this.events.filter((e) =>
      this.layoutService.eventsOverlap(e.startTime, e.endTime, rangeStart, rangeEnd),
    );

    this.displayEvents = this.layoutService.calculateMultiDayEvents(
      filtered,
      this.resolvedConfig.startHour,
      this.resolvedConfig.endHour,
      rangeStart,
      rangeEnd,
    );

    // Assign columns per day so overlapping events within a day get sub-columns
    for (let i = 0; i < 7; i++) {
      const dayStart = new Date(this.columns[i].date);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(this.columns[i].date);
      dayEnd.setHours(23, 59, 59, 999);

      const dayEvents = this.displayEvents.filter((e) =>
        this.formatter.isSameDay(e.startTime, this.columns[i].date),
      );

      this.layoutService.assignColumnsToEvents(dayEvents);
      this.layoutService.assignWidthsToEvents(dayEvents, dayStart, dayEnd);
    }

    this.buildGridColumns();
    this.updateCurrentTime();
    this.refreshViewModel();
  }

  /**
   * Resolves the header spans and every event's grid placement into plain fields,
   * so the template reads values instead of re-running the lookups on each check.
   */
  private refreshViewModel(): void {
    this.headerColumns = this.columns.map((_, i) => this.getHeaderColumn(i));
    this.eventLayouts = this.displayEvents.map((event) => ({
      key: `${event.id}|${event.startTime.getTime()}`,
      event,
      gridRow: this.getEventRow(event),
      gridColumn: this.getEventColumn(event),
    }));
  }

  /**
   * Scrolls the body to the current hour (when today is in the week) or the first
   * event (SuperBottie option 1 / R7QVk8rz).
   */
  scrollToInitialRow(): void {
    const el = this.bodyScroller?.nativeElement;
    if (!el || this.totalRows <= 0) {
      return;
    }
    const targetRow = this.resolveInitialScrollRow();
    if (targetRow <= 1) {
      el.scrollTop = 0;
      return;
    }
    const rowPx = CalendarWeekComponent.ROW_HEIGHT_PX;
    const offset = (targetRow - 1) * rowPx - el.clientHeight / 3;
    el.scrollTop = Math.max(0, offset);
  }

  /** 1-based grid row to land on: now-line, else earliest event, else top. */
  private resolveInitialScrollRow(): number {
    if (this.currentTimeRow > 0) {
      return this.currentTimeRow;
    }
    let earliest = Number.POSITIVE_INFINITY;
    for (const event of this.displayEvents) {
      const row = CalendarUtility.getCorrectRow(
        event.startTime.getHours(),
        event.startTime.getMinutes(),
        this.resolvedConfig.startHour,
      );
      if (row > 0 && row < earliest) {
        earliest = row;
      }
    }
    return Number.isFinite(earliest) ? earliest : 1;
  }

  /** Computes the CSS grid-template-columns string based on per-day sub-column counts. */
  private buildGridColumns() {
    this.dayColumnMap = [];
    let currentCol = 1;

    for (let i = 0; i < 7; i++) {
      const dayEvents = this.displayEvents.filter((e) =>
        this.formatter.isSameDay(e.startTime, this.columns[i].date),
      );

      let maxSubCols = 1;
      for (const e of dayEvents) {
        maxSubCols = Math.max(maxSubCols, (e.column ?? 0) + (e.width ?? 1));
      }

      this.dayColumnMap.push({ subColumns: maxSubCols, startCol: currentCol });
      currentCol += maxSubCols;
    }

    // Each overlap column gets at least 0.8 of a day: a day with two overlapping events grows
    // to 1.6 days instead of splitting one day in two, which left ~40px blocks reading "V…".
    const parts: string[] = [];
    for (const day of this.dayColumnMap) {
      const share = Math.max(1 / day.subColumns, 0.8);
      for (let j = 0; j < day.subColumns; j++) {
        parts.push(`${share}fr`);
      }
    }
    this.gridTemplateColumns = parts.join(' ');
  }

  /** Updates the current-time red line position. */
  private updateCurrentTime() {
    const now = new Date();
    const dayIdx = this.columns.findIndex((c) => this.formatter.isSameDay(c.date, now));
    if (dayIdx >= 0 && this.dayColumnMap.length > 0) {
      const dayInfo = this.dayColumnMap[dayIdx];
      this.currentTimeCol = `${dayInfo.startCol} / span ${dayInfo.subColumns}`;
      // Hide when outside the visible hours — getCorrectRow would clamp onto row 1 (l2tTCjLe).
      this.currentTimeRow = CalendarUtility.getCurrentTimeRow(
        now.getHours(),
        now.getMinutes(),
        this.resolvedConfig.startHour,
        this.resolvedConfig.endHour,
      );
      // formatTime is async; refresh the label and re-render when it resolves.
      this.formatter.formatTime(now).then((label) => {
        this.currentTimeLabel = label;
        this.cdr.markForCheck();
      });
    } else {
      this.currentTimeCol = '';
      this.currentTimeRow = 0;
      this.currentTimeLabel = '';
    }
    // See calendar-day: the setInterval tick marks nothing by itself.
    this.cdr.markForCheck();
  }
}
