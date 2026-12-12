import { Component, computed, input } from '@angular/core';
import { MnSkeletonProps } from './mn-skeletonTypes';
import { mnSkeletonVariants } from './mn-skeletonVariants';

@Component({
  selector: 'mn-skeleton',
  standalone: true,
  templateUrl: './mn-skeleton.html',
  styleUrls: ['./mn-skeleton.css'],
  host: {
    // Skeletons are decorative loading placeholders; hide them from assistive tech.
    // The container that swaps skeleton↔content should carry aria-busy / a live region.
    'aria-hidden': 'true',
    '[class]': 'hostClasses()',
    '[style.width]': 'data().width ?? null',
    '[style.height]': 'data().height ?? null',
    // The caller's appearDelay, overriding the stylesheet's 300 ms.
    '[style.animation-delay]': 'appearDelay()',
  },
})
export class MnSkeleton {
  /** Shape and size of the placeholder. `null`/`undefined` count as `{}`. */
  readonly data = input<Partial<MnSkeletonProps>, Partial<MnSkeletonProps> | null | undefined>({}, {
    transform: (value) => value ?? {},
  });

  /** The tailwind-variants classes, recomputed only when {@link data} changes. */
  protected readonly hostClasses = computed(() => mnSkeletonVariants({ shape: this.data().shape }));

  /** {@link MnSkeletonProps.appearDelay} as a CSS time, or null for the stylesheet's default. */
  protected readonly appearDelay = computed(() => {
    const delay = this.data().appearDelay;
    return delay == null ? null : `${delay}ms`;
  });

  /** Whether the shimmer runs. */
  readonly isAnimated = computed(() => this.data().animated !== false);
}
