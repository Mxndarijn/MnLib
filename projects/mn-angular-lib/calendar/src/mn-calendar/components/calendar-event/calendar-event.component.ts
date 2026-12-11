import {
  ChangeDetectorRef,
  Component,
  ComponentRef,
  Input,
  Output,
  EventEmitter,
  ViewChild,
  ViewContainerRef,
  AfterViewInit,
  Type,
  OnChanges,
  SimpleChanges,
  reflectComponentType,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { CalendarEvent } from 'mn-angular-lib/calendar-core';
import { CalendarEventData } from 'mn-angular-lib/calendar-core';
import { CalendarEventDefaultComponent } from '../calendar-event-default/calendar-event-default.component';

/**
 * Dynamic event renderer that injects a custom or default event component
 * into its view container.
 *
 * The component to render is resolved in this order:
 * 1. `customComponent` input (set on the parent week/day view)
 * 2. `event.component` (per-event override)
 * 3. {@link CalendarEventDefaultComponent} (library default)
 *
 * The rendered component is created once and then updated in place: a new
 * `event` only replaces the instance when it resolves to a different renderer
 * type, so a re-emitted event list does not tear down and rebuild every chip.
 */
@Component({
  selector: 'mn-calendar-event',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './calendar-event.component.html',
})
export class CalendarEventComponent implements AfterViewInit, OnChanges {
  /** The event data to render. */
  @Input() event!: CalendarEvent;
  /** Optional custom component type that overrides the default renderer. */
  @Input() customComponent?: Type<CalendarEventData>;
  /** Emits when the rendered event is clicked. */
  @Output() eventClicked = new EventEmitter<CalendarEvent>();

  /** Container the renderer component is created into. */
  @ViewChild('eventContainer', { read: ViewContainerRef, static: true })
  eventContainer!: ViewContainerRef;

  /** The currently rendered renderer component, once the view is initialised. */
  private componentRef?: ComponentRef<unknown>;
  /** The component type {@link componentRef} was created from. */
  private renderedType?: Type<unknown>;
  /** Whether the rendered type declares `event` as an input (so `setInput` applies). */
  private eventIsInput = false;

  /** Renders the initial event component once the container exists. */
  ngAfterViewInit(): void {
    this.renderComponent();
  }

  /** Re-renders (or updates in place) when the event or renderer type changes. */
  ngOnChanges(changes: SimpleChanges): void {
    if (this.componentRef && (changes['event'] || changes['customComponent'])) {
      this.renderComponent();
    }
  }

  /** Emits the event click. */
  onEventClick(): void {
    this.eventClicked.emit(this.event);
  }

  /**
   * Creates the renderer component when none exists or its type changed;
   * otherwise hands the new event to the existing instance.
   */
  private renderComponent(): void {
    if (!this.eventContainer) return;
    const type: Type<unknown> =
      this.customComponent ?? this.event?.component ?? CalendarEventDefaultComponent;

    if (this.componentRef && this.renderedType === type) {
      this.pushEvent(this.componentRef);
      return;
    }

    this.eventContainer.clear();
    const ref = this.eventContainer.createComponent(type);
    this.componentRef = ref;
    this.renderedType = type;
    this.eventIsInput =
      reflectComponentType(type)?.inputs.some((input) => input.templateName === 'event') ?? false;
    this.pushEvent(ref);
    ref.changeDetectorRef.detectChanges();
  }

  /**
   * Passes the current event to a rendered component. Renderers that declare
   * `event` as an input receive it through `setInput` (running their
   * `ngOnChanges`); plain-property renderers get it assigned and marked dirty.
   */
  private pushEvent(ref: ComponentRef<unknown>): void {
    if (this.eventIsInput) {
      ref.setInput('event', this.event);
    } else {
      (ref.instance as CalendarEventData).event = this.event;
      // `ref.changeDetectorRef` is the host view: marking it leaves an OnPush
      // renderer's own view clean, so mark the component's view itself.
      ref.injector.get(ChangeDetectorRef).markForCheck();
    }
  }
}
