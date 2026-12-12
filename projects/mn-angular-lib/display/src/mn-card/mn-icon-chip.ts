import { Component, computed, input } from '@angular/core';
import { MnIconChipTypes } from './mn-icon-chipTypes';
import { mnIconChipVariants } from './mn-icon-chipVariants';

/**
 * The tinted square that carries an icon in front of a card title, a stat or a list
 * row: the one place a colour says "what kind of thing this is". Project the icon as
 * content; the chip sizes and tints itself and never grows with the row.
 *
 * Decorative for assistive technology: the title or label beside it carries the
 * meaning, so the chip is `aria-hidden` and a screen reader never meets a bare icon.
 *
 * ```html
 * <mn-icon-chip [data]="{ color: 'success', size: 'md' }">
 *   <svg lucideCheck [size]="20"></svg>
 * </mn-icon-chip>
 * ```
 */
@Component({
  selector: 'mn-icon-chip',
  standalone: true,
  templateUrl: './mn-icon-chip.html',
  host: { 'aria-hidden': 'true', '[class]': 'hostClasses()' },
})
export class MnIconChip {
  /** Size and colour; see {@link MnIconChipTypes}. `null`/`undefined` count as `{}`. */
  readonly data = input<Partial<MnIconChipTypes>, Partial<MnIconChipTypes> | null | undefined>({}, {
    transform: (value) => value ?? {},
  });

  /**
   * The chip's own classes, recomputed only when {@link data} changes; the consumer's static
   * classes merge with them.
   */
  protected readonly hostClasses = computed(() => {
    const data = this.data();
    return mnIconChipVariants({ size: data.size, color: data.color });
  });
}
