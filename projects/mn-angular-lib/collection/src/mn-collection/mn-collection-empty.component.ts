import {Component, input} from '@angular/core';
import {LucideDynamicIcon} from '@lucide/angular';
import {MnButton} from 'mn-angular-lib/button';
import {MnResolvedEmptyState} from './mn-collection-base.directive';

/**
 * The empty state every collection renders when it has no `emptyTemplate`: a faint icon over a
 * medium title, an optional sentence and an optional outline action. Internal to the collection
 * entry point; table, list and grid feed it their {@link MnCollectionBase.emptyState}.
 */
@Component({
  selector: 'mn-collection-empty',
  standalone: true,
  imports: [LucideDynamicIcon, MnButton],
  template: `
    @let s = state();
    <!-- The same look as a section's empty state, so a page with both reads as one:
         a faint icon over a medium line in the consumer's muted text colour. -->
    <div class="flex flex-col items-center justify-center gap-3 py-16 text-center text-(--color-base-content-muted,color-mix(in_oklab,var(--color-base-content)_65%,transparent))">
      @if (s.icon) {
        <svg [lucideIcon]="s.icon" [size]="26" class="opacity-30"></svg>
      }
      <p class="text-base font-medium">{{ s.title }}</p>
      @if (s.body) {
        <p class="max-w-md px-4 text-sm">{{ s.body }}</p>
      }
      @if (s.action; as action) {
        <button mnButton type="button" class="w-full xs:w-auto"
                [data]="{variant: 'outline', color: 'primary', size: 'sm'}"
                (click)="action.run()">
          @if (action.icon) {
            <svg [lucideIcon]="action.icon" [size]="16"></svg>
          }
          {{ action.label }}
        </button>
      }
    </div>
  `,
})
export class MnCollectionEmptyView {
  /** The translated empty state to render. */
  readonly state = input.required<MnResolvedEmptyState>();
}
