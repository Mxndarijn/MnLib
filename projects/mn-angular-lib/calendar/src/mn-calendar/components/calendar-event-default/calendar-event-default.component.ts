import { ChangeDetectorRef, Component, Input, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CalendarEventData } from 'mn-angular-lib/calendar-core';
import { CalendarEvent } from 'mn-angular-lib/calendar-core';
import { CALENDAR_DATE_FORMATTER, CalendarDateFormatter } from 'mn-angular-lib/calendar-core';
import { DefaultCalendarDateFormatter } from 'mn-angular-lib/calendar-core';

/**
 * Default event renderer used when no custom component is provided.
 *
 * Displays the event title, formatted time range, and optional description
 * with the event's colour scheme applied as background and left-border accent.
 */
@Component({
  selector: 'mn-calendar-event-default',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './calendar-event-default.component.html',
})
export class CalendarEventDefaultComponent implements CalendarEventData {
  /** Marks the view when an asynchronously formatted time range lands. */
  private readonly cdr = inject(ChangeDetectorRef);

  /** Formats the time range; the consumer's {@link CALENDAR_DATE_FORMATTER} when provided. */
  private readonly formatter: CalendarDateFormatter =
    inject<CalendarDateFormatter | null>(CALENDAR_DATE_FORMATTER, { optional: true }) ??
    new DefaultCalendarDateFormatter();

  /** Backing field for {@link event}. */
  private currentEvent!: CalendarEvent;

  /** The `startTime`/`endTime` pair (ms) the current {@link formattedTime} was requested for. */
  private formattedFor = '';

  /** Increments per format request so a late, stale result never overwrites a newer one. */
  private formatRequest = 0;

  /** The rendered time range (e.g. "09:00 AM - 10:00 AM"). */
  formattedTime = '';

  /**
   * The event to render. Set by {@link CalendarEventComponent}, which updates it
   * in place when the event list is re-emitted. The time text is re-formatted only
   * when the times actually change, and the previous text stays on screen until
   * the new one resolves, so an update never blanks it.
   */
  @Input()
  set event(value: CalendarEvent) {
    this.currentEvent = value;
    this.updateFormattedTime();
  }

  /** The event currently rendered. */
  get event(): CalendarEvent {
    return this.currentEvent;
  }

  /** Requests a new time-range text when the event's start or end time changed. */
  private updateFormattedTime(): void {
    const event = this.currentEvent;
    if (!event) return;
    const key = `${event.startTime?.getTime()}|${event.endTime?.getTime()}`;
    if (key === this.formattedFor) return;
    this.formattedFor = key;

    const request = ++this.formatRequest;
    Promise.all([
      this.formatter.formatTime(event.startTime),
      this.formatter.formatTime(event.endTime),
    ]).then(([start, end]) => {
      if (request !== this.formatRequest) return;
      this.formattedTime = `${start} - ${end}`;
      this.cdr.markForCheck();
    });
  }
}
