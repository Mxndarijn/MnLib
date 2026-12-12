import { Component, computed, input } from '@angular/core';
import { MnBadgeTypes } from './mn-badgeTypes';
import { mnBadgeVariants } from './mn-badgeVariants';

@Component({
  selector: 'span[mnBadge]',
  standalone: true,
  templateUrl: './mn-badge.html',
  host: { '[class]': 'hostClasses()' },
})
export class MnBadge {
  /** Look of the badge. `null`/`undefined` count as `{}`. */
  readonly data = input<Partial<MnBadgeTypes>, Partial<MnBadgeTypes> | null | undefined>({}, {
    transform: (value) => value ?? {},
  });

  /** The tailwind-variants classes, recomputed only when {@link data} changes. */
  protected readonly hostClasses = computed(() => {
    const data = this.data();
    return mnBadgeVariants({
      size: data.size,
      variant: data.variant,
      color: data.color,
      wrap: data.wrap,
    });
  });
}
