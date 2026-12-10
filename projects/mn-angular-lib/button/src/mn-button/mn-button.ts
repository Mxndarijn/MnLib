import { Component, computed, input } from '@angular/core';
import { MnButtonTypes } from './mn-buttonTypes';
import { mnButtonVariants } from './mn-buttonVariants';

@Component({
  selector: 'button[mnButton], a[mnButton]',
  standalone: true,
  templateUrl: './mn-button.html',
  host: {
    '[class]': 'hostClasses()',
    // Signals assistive tech that the control is busy while a loading action runs.
    '[attr.aria-busy]': 'data().loading ? "true" : null',
    // For accessibility (works for both <button> and <a>).
    '[attr.aria-disabled]': 'data().disabled ? "true" : null',
    // Only meaningful for <button>. For <a> it does nothing semantically.
    '[attr.disabled]': 'isBlocked() ? "" : null',
    // Make disabled/loading anchors unfocusable + prevent activation.
    '[attr.tabindex]': 'isBlocked() ? "-1" : null',
  },
})
export class MnButton {
  /** Look and state of the button. `null`/`undefined` count as `{}`. */
  readonly data = input<Partial<MnButtonTypes>, Partial<MnButtonTypes> | null | undefined>({}, {
    transform: (value) => value ?? {},
  });

  /**
   * The tailwind-variants classes, recomputed only when {@link data} changes, not on every change
   * detection pass as the v2 getter was.
   */
  protected readonly hostClasses = computed(() => {
    const data = this.data();
    return mnButtonVariants({
      size: data.size,
      variant: data.variant,
      color: data.color,
      borderRadius: data.borderRadius,
      shape: data.shape,
      disabled: data.disabled,
      loading: data.loading,
      wrap: data.wrap,
      hover: data.hover,
    });
  });

  /**
   * A loading button is treated as non-interactive: it blocks clicks and is unfocusable, so an
   * in-flight action cannot be triggered a second time.
   */
  protected readonly isBlocked = computed(() => !!(this.data().disabled || this.data().loading));
}
