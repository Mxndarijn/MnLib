import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  EventEmitter,
  inject,
  Input,
  OnDestroy,
  OnInit,
  Output,
  Type,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideDynamicIcon } from '@lucide/angular';
import { BehaviorSubject, skip, Subject, takeUntil } from 'rxjs';
import { CalendarButton, CalendarEvent } from 'mn-angular-lib/calendar-core';
import { CalendarEventData } from 'mn-angular-lib/calendar-core';
import {
  CALENDAR_CONFIG,
  CalendarConfig,
  CalendarView,
  DEFAULT_CALENDAR_CONFIG,
  MN_CALENDAR_CONFIG,
  provideMnCalendarConfig,
  resolveCalendarConfig,
} from 'mn-angular-lib/calendar-core';
import { MnLanguageService } from 'mn-angular-lib/core';
import { CalendarMonthComponent } from '../calendar-month/calendar-month.component';
import { CalendarWeekComponent } from '../calendar-week/calendar-week.component';
import { CalendarDayComponent } from '../calendar-day/calendar-day.component';
import { UpcomingEventsComponent } from '../upcoming-events/upcoming-events.component';
import { MnButton } from 'mn-angular-lib/button';
import { MnDatetime } from 'mn-angular-lib/forms';
import * as lucide from 'lucide';
import { lucideIcons } from 'mn-angular-lib/core';

/** Lucide icons this file renders. */
const ICONS = lucideIcons({ ChevronLeft: lucide.ChevronLeft, ChevronRight: lucide.ChevronRight });

/** Gives each calendar instance a unique id to tie its tabs to its view panel. */
let instanceCounter = 0;

/**
 * Main calendar orchestrator component.
 *
 * Provides a toolbar with view switching (month / week / day), date navigation,
 * and an optional action button. The active view and an upcoming-events sidebar
 * are rendered inside a responsive grid layout.
 *
 * All configuration (visible hours, locale, labels, mobile breakpoint) is read
 * from the `mn-config.json5` system via {@link MN_CALENDAR_CONFIG}, falling back
 * to the legacy {@link CALENDAR_CONFIG} injection token, then to built-in defaults.
 * Date formatting is delegated to the {@link CALENDAR_DATE_FORMATTER} token.
 *
 * @example
 * ```html
 * <mn-calendar-view
 *   [showButton]="true"
 *   [buttonTitle]="'New Event'"
 *   [NewCalendarItemsEvent]="eventsEmitter"
 *   (RequestNewCalendarItemsEvent)="loadEvents($event)"
 *   (CalendarItemClickedEvent)="onEventClick($event)"
 *   (ButtonClickedEvent)="openModal()">
 * </mn-calendar-view>
 * ```
 */
@Component({
  selector: 'mn-calendar-view',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    CalendarMonthComponent,
    CalendarWeekComponent,
    CalendarDayComponent,
    UpcomingEventsComponent,
    MnButton,
    MnDatetime,
    LucideDynamicIcon,
  ],
  templateUrl: './calendar-view.component.html',
  providers: [provideMnCalendarConfig(DEFAULT_CALENDAR_CONFIG)],
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        width: 100%;
        height: 100%;
      }
    `,
  ],
})
export class CalendarViewComponent implements OnInit, OnDestroy {
  /** Lucide icons the template renders. */
  protected readonly icons = ICONS;

  /**
   * Accessible name for this control. Resolved through the conventional
   * `mnCalendar.calendarView` key so an app can translate it, falling back to English when the
   * key is not defined rather than leaking the raw key into the UI.
   */
  get calendarViewLabel(): string {
    return this.lang.translateIfPresent('mnCalendar.calendarView') ?? 'Calendar view';
  }

  /** Whether to show the action button in the toolbar. */
  @Input() showButton = false;
  /** Label text for the action button. */
  @Input() buttonTitle = '';
  /** Array of buttons to display in the toolbar's top-right area. */
  @Input() buttons: CalendarButton[] = [];
  /** Custom event renderer component type. */
  @Input() CalendarEventComponent?: Type<CalendarEventData>;
  /** Observable or EventEmitter that pushes new event arrays into the calendar. */
  @Input() NewCalendarItemsEvent?: EventEmitter<CalendarEvent[]>;

  /** Emits when the calendar needs fresh event data (e.g. after navigation). */
  @Output() RequestNewCalendarItemsEvent = new EventEmitter<Date>();
  /** Emits when a calendar event is clicked. */
  @Output() CalendarItemClickedEvent = new EventEmitter<CalendarEvent>();
  /** Emits when the action button is clicked. */
  @Output() ButtonClickedEvent = new EventEmitter<void>();

  readonly CalendarView = CalendarView;
  /** Ties the view tabs to the panel they control, uniquely per calendar. */
  readonly panelId = `mn-calendar-panel-${++instanceCounter}`;
  currentView = CalendarView.WEEK;
  focusDay = new Date();
  viewOptions: { value: CalendarView; label: string }[] = [];
  isMobileView = false;

  /** BehaviorSubject so late-subscribing child views receive the last emitted events. */
  internalEventsChanged = new BehaviorSubject<CalendarEvent[]>([]);
  /** Subject for broadcasting focus-day changes to child views. */
  internalFocusDayChanged = new Subject<Date>();

  private destroy$ = new Subject<void>();
  protected config: CalendarConfig;
  /** Reference to the injected mn-config object (mutated in-place on locale change). */
  private readonly mnConfigRef: CalendarConfig | null;
  private readonly destroyRef = inject(DestroyRef);
  private readonly lang = inject(MnLanguageService);
  private readonly cdr = inject(ChangeDetectorRef);

  /** Media query matching widths below the configured mobile breakpoint, while listened to. */
  private mobileQuery?: MediaQueryList;
  /** The breakpoint {@link mobileQuery} was built for. */
  private mobileQueryBreakpoint?: number;
  /** Change listener attached to {@link mobileQuery}. */
  private readonly onMobileQueryChange = (): void => {
    this.checkMobileView();
    this.cdr.markForCheck();
  };

  /** Inputs the cached {@link periodLabel} was computed from. */
  private periodLabelKey = '';
  /** Cached result of {@link periodLabel}. */
  private periodLabelValue = '';

  constructor() {
    const mnConfig = inject<CalendarConfig | null>(MN_CALENDAR_CONFIG, { optional: true });
    const legacyConfig = inject<CalendarConfig | null>(CALENDAR_CONFIG, { optional: true });

    // Keep a reference to the injected config so we can re-read it after locale changes.
    this.mnConfigRef = mnConfig;
    // Priority: mn-config system > legacy CALENDAR_CONFIG > built-in defaults
    const raw = mnConfig ?? legacyConfig ?? undefined;
    this.config = resolveCalendarConfig(raw as Partial<CalendarConfig> | undefined);
  }

  /**
   * Re-evaluates the mobile layout. Kept for callers that invoke it directly; the
   * component itself reacts to the mobile breakpoint through a `matchMedia` listener,
   * which fires only when the breakpoint is crossed rather than on every resize event.
   */
  onResize() {
    this.checkMobileView();
  }

  ngOnInit() {
    this.rebuildFromConfig();

    // Re-resolve config when locale changes (supports $translate in mn-config). Marked because
    // the labels it rebuilds are plain fields: a locale switch arrives on a stream, which in a
    // zoneless app is not by itself a reason for Angular to re-render the toolbar.
    const sub = this.lang.locale$.pipe(skip(1)).subscribe(() => {
      this.rebuildFromConfig();
      this.listenToMobileBreakpoint();
      this.cdr.markForCheck();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    this.destroyRef.onDestroy(() => this.stopListeningToMobileBreakpoint());

    this.listenToMobileBreakpoint();
    this.checkMobileView();
    this.RequestNewCalendarItemsEvent.emit(this.focusDay);

    if (this.NewCalendarItemsEvent) {
      this.NewCalendarItemsEvent.pipe(takeUntil(this.destroy$)).subscribe((events) => {
        this.internalEventsChanged.next(events);
      });
    }
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Switches the active view (gM2XdeMo: allowed on mobile too). */
  switchView(view: CalendarView) {
    this.currentView = view;
  }

  /**
   * Names the stretch of time on screen — the day, the week, or the month. It is
   * the toolbar's orientation: without it, navigating leaves you somewhere with
   * no label. Announced politely, so stepping through says where you landed.
   */
  get periodLabel(): string {
    // Read on every check: only re-run the locale formatting when what it depends on moved.
    const key = `${this.currentView}|${this.focusDay.getTime()}|${this.config.locale}`;
    if (key !== this.periodLabelKey) {
      this.periodLabelKey = key;
      this.periodLabelValue = this.computePeriodLabel();
    }
    return this.periodLabelValue;
  }

  /** Formats {@link periodLabel} for the current view, focus day and locale. */
  private computePeriodLabel(): string {
    const locale = this.config.locale;

    if (this.currentView === CalendarView.MONTH) {
      return this.focusDay.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    }

    if (this.currentView === CalendarView.DAY) {
      // No weekday: the view's own column header already says which day it is,
      // and the year only earns its place once it stops being the obvious one.
      return this.focusDay.toLocaleDateString(locale, {
        day: 'numeric',
        month: 'long',
        ...(this.focusDay.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
      });
    }

    const start = this.startOfWeek(this.focusDay);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    // Only repeat what actually changes across the week's two ends.
    const from =
      start.getFullYear() !== end.getFullYear()
        ? start.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
        : start.toLocaleDateString(locale, {
            day: 'numeric',
            ...(start.getMonth() !== end.getMonth() ? { month: 'short' } : {}),
          });
    const to = end.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
    return `${from} – ${to}`;
  }

  /** The focus day as YYYY-MM-DD, for the toolbar's date picker. */
  get focusDayString(): string {
    const pad = (n: number) => n.toString().padStart(2, '0');
    const d = this.focusDay;
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /**
   * Steps the calendar by one unit of whatever is on screen: a day in day view,
   * a week in week view, a month in month view. Navigating by the visible unit is
   * what makes one pair of arrows serve all three.
   */
  navigate(step: number) {
    const next = new Date(this.focusDay);

    switch (this.currentView) {
      case CalendarView.DAY:
        next.setDate(next.getDate() + step);
        break;
      case CalendarView.WEEK:
        next.setDate(next.getDate() + step * 7);
        break;
      default:
        this.setFocusDay(this.addMonths(this.focusDay, step));
        return;
    }

    this.setFocusDay(next);
  }

  /** Returns the calendar to today. */
  goToToday() {
    this.setFocusDay(new Date());
  }

  /**
   * Handles the toolbar date picker.
   * @param value The date string in YYYY-MM-DD format.
   */
  onPickDate(value: string) {
    if (!value) return;
    const picked = new Date(value + 'T00:00:00');
    if (isNaN(picked.getTime())) return;
    this.setFocusDay(picked);
  }

  /** Handles a day click from the month view â€” switches to day view. */
  onMonthDayClick(date: Date) {
    this.currentView = CalendarView.DAY;
    this.setFocusDay(date);
  }

  /** Forwards a child event click to the parent output. */
  onEventClick(event: CalendarEvent) {
    this.CalendarItemClickedEvent.emit(event);
  }

  /** Rebuilds view options and labels from the current config. */
  private rebuildFromConfig() {
    // Re-resolve from the injected config reference which is mutated in-place by the provider on locale change.
    if (this.mnConfigRef) {
      this.config = resolveCalendarConfig(this.mnConfigRef as Partial<CalendarConfig>);
    }
    this.viewOptions = [
      { value: CalendarView.MONTH, label: this.config.viewLabels['MONTH'] ?? 'Month' },
      { value: CalendarView.WEEK, label: this.config.viewLabels['WEEK'] ?? 'Week' },
      { value: CalendarView.DAY, label: this.config.viewLabels['DAY'] ?? 'Day' },
    ];
  }

  /**
   * Listens for the viewport crossing the configured mobile breakpoint. A media
   * query's `change` event fires once per crossing, where a `window:resize`
   * listener ticked the app on every resize frame. Rebuilt when a config change
   * moves the breakpoint.
   */
  private listenToMobileBreakpoint(): void {
    const breakpoint = this.config.mobileBreakpoint;
    if (this.mobileQuery && this.mobileQueryBreakpoint === breakpoint) return;
    this.stopListeningToMobileBreakpoint();
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    // `not all and (min-width)` is exactly `width < breakpoint`, with no fractional-pixel gap.
    this.mobileQuery = window.matchMedia(`not all and (min-width: ${breakpoint}px)`);
    this.mobileQueryBreakpoint = breakpoint;
    this.mobileQuery.addEventListener('change', this.onMobileQueryChange);
  }

  /** Detaches the breakpoint listener, if any. */
  private stopListeningToMobileBreakpoint(): void {
    this.mobileQuery?.removeEventListener('change', this.onMobileQueryChange);
    this.mobileQuery = undefined;
    this.mobileQueryBreakpoint = undefined;
  }

  /** Updates {@link isMobileView}, switching to day view on entering the mobile width. */
  private checkMobileView() {
    const wasMobile = this.isMobileView;
    // Honour the configured mobile breakpoint (default 768) rather than a hard-coded
    // width: a seven-column week is cramped well before a phone's width, so the day
    // view takes over earlier — and consumers can tune where via `mobileBreakpoint`.
    this.isMobileView = this.mobileQuery
      ? this.mobileQuery.matches
      : typeof window !== 'undefined' && window.innerWidth < this.config.mobileBreakpoint;
    if (this.isMobileView && !wasMobile) {
      this.currentView = CalendarView.DAY;
    }
  }

  /**
   * Adds months without the end-of-month overflow `setMonth` alone produces —
   * 31 January plus one month is 28 February, not 3 March.
   */
  private addMonths(date: Date, months: number): Date {
    const day = date.getDate();
    const shifted = new Date(date);
    shifted.setDate(1);
    shifted.setMonth(shifted.getMonth() + months);
    const lastDayOfMonth = new Date(shifted.getFullYear(), shifted.getMonth() + 1, 0).getDate();
    shifted.setDate(Math.min(day, lastDayOfMonth));
    return shifted;
  }

  /** Monday of the week containing `date`, matching the grid the views draw. */
  private startOfWeek(date: Date): Date {
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return start;
  }

  private setFocusDay(date: Date) {
    this.focusDay = date;
    this.internalFocusDayChanged.next(date);
    this.RequestNewCalendarItemsEvent.emit(date);
  }
}
