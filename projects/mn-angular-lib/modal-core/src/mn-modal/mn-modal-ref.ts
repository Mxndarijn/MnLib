import { Observable, Subject } from 'rxjs';
import {ComponentRef} from '@angular/core';
import {
  ModalRef,
  ModalCloseEvent,
  ModalCloseReason,
  BaseModalConfig,
} from './mn-modal.types';
import {copyModalTextTargets} from './mn-modal-text';

export class MnModalRef<TResult = unknown> implements ModalRef<TResult> {
  private readonly closeSubject = new Subject<ModalCloseEvent<TResult>>();
  public readonly afterClosed$: Observable<ModalCloseEvent<TResult>> = this.closeSubject.asObservable();

  /** Whether close() or dismiss() has run, so a shell that finishes loading afterwards is never shown. */
  private closeRequested = false;

  /**
   * @param componentRef The rendered modal shell, or null while `MnModalService` is still
   * loading the modal components (`mn-angular-lib/modal-ui`); it is attached with {@link attach}.
   * @param config The modal's mutable working config, shared with the shell.
   * @param resolveText Fills translation keys (`titleKey`, `labelKey`, …) into their texts; run
   *   again after every {@link update}, so an update may carry keys too.
   */
  constructor(
    private componentRef: ComponentRef<unknown> | null,
    private config: BaseModalConfig<TResult>,
    private readonly resolveText?: (config: object) => void,
  ) {}

  close(result?: TResult): void {
    const event: ModalCloseEvent<TResult> = {
      reason: ModalCloseReason.COMPLETED,
      result,
    };
    this.animateAndDestroy(event);
  }

  /**
   * Closes the modal without a result. Every modal kind runs its `onCancel` handler here, once,
   * with the reason, before `afterClosed$` emits; a second dismiss does not run it again.
   * @param reason Why the modal closed (cancel button, backdrop, Escape, programmatic, …).
   */
  dismiss(reason: ModalCloseReason): void {
    const event: ModalCloseEvent<TResult> = {
      reason,
    };
    const onCancel = this.closeRequested ? undefined : this.config.onCancel;
    this.animateAndDestroy(event, onCancel && (() => onCancel(reason)));
  }

  /**
   * Plays the shell's closing animation, then emits and destroys.
   * @param event What `afterClosed$` emits.
   * @param beforeClose Awaited first. A handler that throws still lets the modal close; its error
   *   is rethrown on its own task, so it reaches the global error reporting instead of vanishing.
   */
  private async animateAndDestroy(
    event: ModalCloseEvent<TResult>,
    beforeClose?: () => Promise<void> | void,
  ): Promise<void> {
    this.closeRequested = true;
    if (beforeClose) {
      try {
        await beforeClose();
      } catch (error) {
        setTimeout(() => {
          throw error;
        });
      }
    }
    const shell = this.componentRef?.instance as { startClosing?: () => Promise<void> } | undefined;
    if (shell && typeof shell.startClosing === 'function') {
      await shell.startClosing();
    }
    this.closeSubject.next(event);
    this.closeSubject.complete();
    this.destroy();
  }

  update(config: Partial<BaseModalConfig<TResult>>): void {
    // Copied first, so the keys in an update are filled into the modal's own objects.
    Object.assign(this.config, copyModalTextTargets(config));
    this.resolveText?.(this.config);
    // Trigger change detection on the shell component, once it is rendered
    this.componentRef?.changeDetectorRef.detectChanges();
  }

  /** The rendered shell component, or undefined while the modal components are still loading. */
  get component(): unknown {
    return this.componentRef?.instance;
  }

  /** Whether close() or dismiss() has been called. */
  get isCloseRequested(): boolean {
    return this.closeRequested;
  }

  /**
   * Attaches the rendered shell once `MnModalService` has loaded the modal components.
   * @param componentRef The created shell.
   */
  attach(componentRef: ComponentRef<unknown>): void {
    this.componentRef = componentRef;
  }

  private destroy(): void {
    this.componentRef?.destroy();
  }
}
