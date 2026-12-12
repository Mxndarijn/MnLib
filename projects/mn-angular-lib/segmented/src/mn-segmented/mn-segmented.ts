import {
  Component,
  EventEmitter,
  inject,
  Input,
  Output,
  TemplateRef,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { LucideDynamicIcon } from '@lucide/angular';
import { MnLanguageService, MnTranslatePipe } from 'mn-angular-lib/core';
import { MnButton, MnButtonTypes } from 'mn-angular-lib/button';
import { MnSegmentedDataSource, MnSegmentedItem } from './mn-segmentedTypes';
import { MnSegmentedVariants, mnSegmentedVariants } from './mn-segmentedVariants';

/** Icon edge length per size, so a segment's glyph matches its own text. */
const ICON_SIZE: Record<'sm' | 'md', number> = { sm: 16, md: 18 };

/**
 * Segment radius per track radius: one step tighter, so a filled segment nests
 * inside the track's corner instead of poking out of it. A pill has no tighter
 * step, so its segments are pills too.
 */
const SEGMENT_RADIUS: Record<
  NonNullable<MnSegmentedVariants['borderRadius']>,
  NonNullable<MnButtonTypes['borderRadius']>
> = {
  none: 'none',
  xs: 'none',
  sm: 'xs',
  md: 'sm',
  lg: 'md',
  xl: 'lg',
  two_xl: 'xl',
  three_xl: 'two_xl',
  four_xl: 'three_xl',
  full: 'full',
};

/**
 * Resolved class strings, keyed by the variant inputs that produce them. They are pure
 * functions of a handful of tokens, so every control on the page shares one small cache and
 * tailwind-variants runs once per combination rather than once per segment per check.
 */
const CLASS_CACHE = new Map<string, string>();

/**
 * Looks a class string up in {@link CLASS_CACHE}, computing it on the first request.
 * @param key - The variant combination, unique per slot.
 * @param resolve - Computes the class string for that combination.
 */
function cachedClass(key: string, resolve: () => string): string {
  let value = CLASS_CACHE.get(key);
  if (value === undefined) {
    value = resolve();
    CLASS_CACHE.set(key, value);
  }
  return value;
}

/**
 * A segmented control: two or three mutually exclusive choices sharing one
 * track, of which exactly one is active — a view switch (list ⇄ calendar), a
 * scope switch (mine ⇄ everyone), a range switch (week ⇄ month).
 *
 * The selection is **controlled**: the component renders whatever
 * {@link value} says and emits {@link valueChange} on a click, so the consumer's
 * own state stays the single source of truth for what is on screen. It keeps no
 * copy of the selection, and — unlike `mn-tab` — it does not mirror one into the
 * URL, so it can sit on a page that already has a tab bar without the two
 * fighting over the query string.
 *
 * Each segment is an `mnButton` — a filled primary one when active, a ghost one
 * otherwise — so the control inherits the button's sizes, colours and disabled
 * look rather than maintaining a parallel set.
 *
 * For switching between panes of a page, reach for `mn-tab`; this is for
 * switching how one pane is rendered.
 */
@Component({
  selector: 'mn-segmented',
  standalone: true,
  imports: [MnButton, MnTranslatePipe, NgTemplateOutlet, LucideDynamicIcon],
  templateUrl: './mn-segmented.html',
})
export class MnSegmented {
  /** The choices and how the group is labelled and scaled. */
  @Input({ required: true }) dataSource!: MnSegmentedDataSource;

  /**
   * Value of the active segment. No value (or one naming no segment) leaves the
   * control with nothing active, which is what an unresolved selection should
   * look like — the component never picks one on the consumer's behalf.
   */
  @Input() value?: string;

  /**
   * Whether the segments stretch to fill the available width. Defaults to false,
   * so the control hugs its content and can be parked at the end of a row; turn
   * it on where it should span its container, typically on a narrow screen.
   */
  @Input() justified = false;

  /** Emits the picked segment's value. The consumer decides what to do with it. */
  @Output() valueChange = new EventEmitter<string>();

  /** Resolves this control's own accessible names against the app's bundle. */
  private readonly lang = inject(MnLanguageService);

  /**
   * `mnButton` configurations already handed out, keyed by everything they depend on, so a
   * segment whose state did not change passes the very same object on every check and the
   * button's own computed classes stay cached.
   */
  private readonly buttonCache = new Map<string, Partial<MnButtonTypes>>();

  /**
   * Resolved slot functions for the current rounding and layout. Runs tailwind-variants on every
   * call; the template reads the memoised {@link rootClass} and {@link segmentClass} instead.
   */
  get styles() {
    return mnSegmentedVariants({
      borderRadius: this.dataSource.borderRadius,
      justified: this.justified,
    });
  }

  /** Class string of the track, resolved once per rounding and layout. */
  get rootClass(): string {
    const borderRadius = this.dataSource.borderRadius;
    const justified = this.justified;
    return cachedClass(`root|${borderRadius}|${justified}`, () =>
      mnSegmentedVariants({ borderRadius, justified }).root(),
    );
  }

  /** Icon edge length matching the control's text size. */
  get iconSize(): number {
    return ICON_SIZE[this.dataSource.size ?? 'md'];
  }

  /** Accessible name of the group, or null when the consumer named nothing. */
  get groupLabel(): string | null {
    const key = this.dataSource.ariaLabel;
    return key ? this.lang.translate(key) : null;
  }

  /**
   * Whether `item` is the active choice.
   * @param item - The segment to test.
   */
  isActive(item: MnSegmentedItem): boolean {
    return item.value === this.value;
  }

  /**
   * Layout classes for one segment — how it sits in the track. Its size, colour,
   * radius and disabled look come from the button itself; see
   * {@link segmentButton}.
   * @param item - The segment to style.
   */
  segmentClass(item: MnSegmentedItem): string {
    const justified = this.justified;
    const active = this.isActive(item);
    return cachedClass(`segment|${justified}|${active}`, () =>
      mnSegmentedVariants({ justified, active }).segment(),
    );
  }

  /**
   * The `mnButton` configuration of one segment: a filled primary button when it
   * is the active choice, a ghost button otherwise, at the control's size and one
   * radius step inside the track. The active segment has no hover — re-picking it
   * does nothing, so nothing should invite the click.
   *
   * Memoised: the same object comes back for as long as the size, rounding, selection and
   * disabled state of the segment stay the same, so binding it as `[data]` does not hand the
   * button a fresh object (and a class recomputation) on every change-detection pass.
   * @param item - The segment to configure.
   */
  segmentButton(item: MnSegmentedItem): Partial<MnButtonTypes> {
    const active = this.isActive(item);
    const size = this.dataSource.size ?? 'md';
    const borderRadius = SEGMENT_RADIUS[this.dataSource.borderRadius ?? 'lg'];
    const disabled = item.disabled ?? false;
    const key = `${size}|${borderRadius}|${active}|${disabled}`;
    let config = this.buttonCache.get(key);
    if (!config) {
      config = {
        size,
        variant: active ? 'fill' : 'ghost',
        color: active ? 'primary' : 'gray',
        hover: !active,
        borderRadius,
        disabled,
      };
      this.buttonCache.set(key, config);
    }
    return config;
  }

  /**
   * Accessible name for an icon-only segment, or null when the segment shows a
   * label — that label already names it, and a second name would only compete.
   * @param item - The segment to name.
   */
  segmentLabel(item: MnSegmentedItem): string | null {
    if (item.label || !item.ariaLabel) return null;
    return this.lang.translate(item.ariaLabel);
  }

  /**
   * Whether an icon was supplied as a `TemplateRef` rather than lucide icon data.
   * @param value - The icon to test.
   */
  isTemplateRef(value: unknown): value is TemplateRef<unknown> {
    return value instanceof TemplateRef;
  }

  /**
   * Announces a click. Re-picking the active segment is silent: it is not a
   * change, and a consumer that reloads on every emission would refetch for
   * nothing.
   * @param item - The segment that was clicked.
   */
  select(item: MnSegmentedItem): void {
    if (item.disabled || this.isActive(item)) return;
    this.valueChange.emit(item.value);
  }
}
