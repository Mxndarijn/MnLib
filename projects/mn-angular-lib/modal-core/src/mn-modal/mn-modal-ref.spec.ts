import { MnModalRef } from './mn-modal-ref';
import { BaseModalConfig, ModalCloseEvent, ModalCloseReason, ModalKind } from './mn-modal.types';
import { ComponentRef } from '@angular/core';
import { firstValueFrom, toArray } from 'rxjs';

/** A stand-in for the shell's ComponentRef whose closing animation the test resolves by hand. */
function createShellRef() {
  let finishAnimation!: () => void;
  const startClosing = vi
    .fn()
    .mockName('startClosing')
    .mockImplementation(() => new Promise<void>((resolve) => (finishAnimation = resolve)));
  const componentRef = {
    instance: { config: {}, startClosing },
    changeDetectorRef: { detectChanges: vi.fn().mockName('detectChanges') },
    destroy: vi.fn().mockName('destroy'),
  };
  return {
    componentRef,
    startClosing,
    finishAnimation: () => finishAnimation(),
  };
}

describe('MnModalRef', () => {
  let shell: ReturnType<typeof createShellRef>;
  let ref: MnModalRef<string>;

  beforeEach(() => {
    shell = createShellRef();
    ref = new MnModalRef<string>(
      shell.componentRef as unknown as ComponentRef<unknown>,
      { kind: ModalKind.FORM } as BaseModalConfig<string>,
    );
  });

  /** Collects every close event until afterClosed$ completes. */
  function allEvents(): Promise<ModalCloseEvent<string>[]> {
    return firstValueFrom(ref.afterClosed$.pipe(toArray()));
  }

  it('closes cleanly before a shell is attached, and records the close so none gets mounted', async () => {
    const pending = new MnModalRef<string>(null, {
      kind: ModalKind.FORM,
    } as BaseModalConfig<string>);
    const closed = firstValueFrom(pending.afterClosed$);
    expect(() => pending.update({})).not.toThrow();

    pending.dismiss(ModalCloseReason.CANCELLED);

    expect((await closed).reason).toBe(ModalCloseReason.CANCELLED);
    expect(pending.isCloseRequested).toBe(true);
    expect(pending.component).toBeUndefined();
  });

  it('close() emits COMPLETED with the result once, then completes', async () => {
    const events = allEvents();
    ref.close('hello');
    shell.finishAnimation();
    expect(await events).toEqual([{ reason: ModalCloseReason.COMPLETED, result: 'hello' }]);
  });

  it('dismiss() emits the given reason without a result', async () => {
    for (const reason of [
      ModalCloseReason.CANCELLED,
      ModalCloseReason.ESCAPE,
      ModalCloseReason.BACKDROP,
    ]) {
      shell = createShellRef();
      ref = new MnModalRef<string>(
        shell.componentRef as unknown as ComponentRef<unknown>,
        { kind: ModalKind.FORM } as BaseModalConfig<string>,
      );
      const events = allEvents();
      ref.dismiss(reason);
      shell.finishAnimation();
      expect(await events, reason).toEqual([{ reason }]);
    }
  });

  describe('onCancel', () => {
    /** A ref whose config carries the given cancel handler. */
    function refWith(onCancel: (reason: ModalCloseReason) => Promise<void> | void): MnModalRef<string> {
      return new MnModalRef<string>(
        shell.componentRef as unknown as ComponentRef<unknown>,
        { kind: ModalKind.FORM, onCancel } as BaseModalConfig<string>,
      );
    }

    it('runs once with the reason, for any modal kind, before afterClosed$ emits', async () => {
      const order: string[] = [];
      ref = refWith(async (reason) => {
        order.push(`cancel:${reason}`);
      });
      ref.afterClosed$.subscribe((event) => order.push(`closed:${event.reason}`));

      ref.dismiss(ModalCloseReason.BACKDROP);
      ref.dismiss(ModalCloseReason.ESCAPE);
      await vi.waitFor(() => expect(shell.startClosing).toHaveBeenCalled());
      shell.finishAnimation();
      await vi.waitFor(() => expect(order.length).toBe(2));
      await Promise.resolve();

      // The second dismiss neither re-runs the handler nor emits again.
      expect(order).toEqual([`cancel:${ModalCloseReason.BACKDROP}`, `closed:${ModalCloseReason.BACKDROP}`]);
    });

    it('is not run when the modal completes', async () => {
      const onCancel = vi.fn();
      ref = refWith(onCancel);
      const events = allEvents();
      ref.close('done');
      shell.finishAnimation();
      await events;
      expect(onCancel).not.toHaveBeenCalled();
    });

    it('still closes the modal when the handler throws', async () => {
      // Capture the rethrow instead of letting it fail the run as an uncaught error.
      let rethrow: (() => void) | undefined;
      vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => {
        rethrow = fn;
        return 0;
      }) as unknown as typeof setTimeout);
      ref = refWith(() => {
        throw new Error('handler failed');
      });
      const events = allEvents();
      ref.dismiss(ModalCloseReason.CANCELLED);
      await vi.waitFor(() => expect(shell.startClosing).toHaveBeenCalled());
      shell.finishAnimation();

      expect(await events).toEqual([{ reason: ModalCloseReason.CANCELLED }]);
      // The error is rethrown on its own task, for global error reporting.
      expect(() => rethrow?.()).toThrowError('handler failed');
    });
  });

  it('waits for the shell closing animation before emitting and destroying it', async () => {
    let emitted = false;
    ref.afterClosed$.subscribe(() => (emitted = true));

    ref.close('x');
    expect(ref.isCloseRequested).toBe(true);
    expect(shell.startClosing).toHaveBeenCalled();
    await Promise.resolve();
    expect(emitted).toBe(false);
    expect(shell.componentRef.destroy).not.toHaveBeenCalled();

    shell.finishAnimation();
    await new Promise((resolve) => setTimeout(resolve));
    expect(emitted).toBe(true);
    expect(shell.componentRef.destroy).toHaveBeenCalled();
  });

  it('update() merges into the config and re-renders the shell', () => {
    const resolveText = vi.fn().mockName('resolveText');
    const config = { kind: ModalKind.FORM } as BaseModalConfig<string>;
    ref = new MnModalRef<string>(
      shell.componentRef as unknown as ComponentRef<unknown>,
      config,
      resolveText,
    );

    ref.update({ title: 'New Title' });

    expect(config.title).toBe('New Title');
    expect(resolveText).toHaveBeenCalledWith(config);
    expect(shell.componentRef.changeDetectorRef.detectChanges).toHaveBeenCalled();
  });
});
