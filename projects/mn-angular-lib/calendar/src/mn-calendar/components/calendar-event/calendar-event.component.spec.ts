import {
  ChangeDetectionStrategy,
  Component,
  Input,
  Type,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import {
  CALENDAR_DATE_FORMATTER,
  CalendarDateFormatter,
  CalendarEvent,
  CalendarEventData,
} from 'mn-angular-lib/calendar-core';
import { CalendarEventComponent } from './calendar-event.component';
import { CalendarEventDefaultComponent } from '../calendar-event-default/calendar-event-default.component';

/** A formatter that resolves on a later microtask, the way a real async one does. */
const hourFormatter = {
  formatTime: (date: Date | undefined) =>
    Promise.resolve().then(() => (date ? `${date.getHours()}h` : '')),
} as unknown as CalendarDateFormatter;

/** A custom renderer declaring `event` as an input. */
@Component({
  selector: 'mn-test-input-renderer',
  standalone: true,
  template: '<span class="input-renderer">{{ event.title }}</span>',
})
class InputRendererComponent implements CalendarEventData {
  /** How many instances were constructed since the last reset. */
  static created = 0;
  /** The event to render. */
  @Input() event!: CalendarEvent;

  /** Counts constructions so a spec can tell an update from a rebuild. */
  constructor() {
    InputRendererComponent.created++;
  }
}

/** A custom renderer that takes `event` as a plain property, as older renderers do. */
@Component({
  selector: 'mn-test-plain-renderer',
  standalone: true,
  template: '<span class="plain-renderer">{{ event.title }}</span>',
})
class PlainRendererComponent implements CalendarEventData {
  /** The event to render. */
  event!: CalendarEvent;
}

/** Hosts a single `mn-calendar-event` the way the week/day views do. */
@Component({
  standalone: true,
  imports: [CalendarEventComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '<mn-calendar-event [event]="event()" [customComponent]="renderer()"></mn-calendar-event>',
})
class HostComponent {
  /** The event passed down; a signal so a zoneless fixture re-renders when it is set. */
  readonly event = signal(makeEvent('Training', 10));
  /** Optional renderer override; a signal for the same reason. */
  readonly renderer = signal<Type<CalendarEventData> | undefined>(undefined);
}

/**
 * Builds a one-hour event.
 * @param title Display title.
 * @param hour Start hour.
 * @returns A calendar event with id `e1`.
 */
function makeEvent(title: string, hour: number): CalendarEvent {
  return {
    id: 'e1',
    title,
    description: '',
    startTime: new Date(2026, 0, 5, hour, 0),
    endTime: new Date(2026, 0, 5, hour + 1, 0),
    color: { id: 'c', colorName: 'Blue', primaryColor: '#3366ff', secondaryColor: '#e8eeff' },
  };
}

/**
 * The renderer is created once and updated in place: an events emission hands
 * every chip a fresh copy of its event, and rebuilding the component for each
 * copy blanked the time text and re-ran its setup for every event on screen.
 */
describe('CalendarEventComponent', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: CALENDAR_DATE_FORMATTER, useValue: hourFormatter },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  });

  /** Runs change detection and lets the formatter's promises land. */
  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    await fixture.whenStable();
  }

  /** The default renderer currently on screen. */
  function defaultRenderer(): CalendarEventDefaultComponent {
    return fixture.debugElement.query(By.directive(CalendarEventDefaultComponent)).componentInstance;
  }

  it('updates the existing default renderer when a new copy of the event arrives', async () => {
    await settle();
    const first = defaultRenderer();
    expect(fixture.nativeElement.textContent).toContain('10h - 11h');

    fixture.componentInstance.event.set({ ...makeEvent('Renamed', 14) });
    await settle();

    expect(defaultRenderer()).toBe(first);
    expect(fixture.nativeElement.textContent).toContain('Renamed');
    expect(fixture.nativeElement.textContent).toContain('14h - 15h');
  });

  it('keeps the time text on screen while an unchanged time is re-emitted', async () => {
    await settle();
    fixture.componentInstance.event.set({ ...fixture.componentInstance.event(), title: 'Copy' });
    fixture.detectChanges();

    // Synchronously after the update, before any promise could resolve.
    expect(defaultRenderer().formattedTime).toBe('10h - 11h');
  });

  it('updates a custom renderer that declares `event` as an input', async () => {
    InputRendererComponent.created = 0;
    fixture.componentInstance.renderer.set(InputRendererComponent);
    await settle();
    const first = fixture.debugElement.query(By.directive(InputRendererComponent)).componentInstance;

    fixture.componentInstance.event.set(makeEvent('Second', 10));
    await settle();
    fixture.componentInstance.event.set(makeEvent('Third', 10));
    await settle();

    expect(InputRendererComponent.created).toBe(1);
    expect(fixture.debugElement.query(By.directive(InputRendererComponent)).componentInstance).toBe(first);
    expect(fixture.nativeElement.querySelector('.input-renderer').textContent).toBe('Third');
  });

  it('updates a custom renderer that takes `event` as a plain property', async () => {
    fixture.componentInstance.renderer.set(PlainRendererComponent);
    await settle();
    const first = fixture.debugElement.query(By.directive(PlainRendererComponent)).componentInstance;

    fixture.componentInstance.event.set(makeEvent('Second', 10));
    await settle();

    expect(fixture.debugElement.query(By.directive(PlainRendererComponent)).componentInstance).toBe(first);
    expect(fixture.nativeElement.querySelector('.plain-renderer').textContent).toBe('Second');
  });

  it('recreates the renderer when its component type changes', async () => {
    await settle();
    expect(fixture.debugElement.query(By.directive(CalendarEventDefaultComponent))).toBeTruthy();

    fixture.componentInstance.renderer.set(InputRendererComponent);
    await settle();

    expect(fixture.debugElement.query(By.directive(CalendarEventDefaultComponent))).toBeNull();
    expect(fixture.nativeElement.querySelector('.input-renderer').textContent).toBe('Training');
  });
});
