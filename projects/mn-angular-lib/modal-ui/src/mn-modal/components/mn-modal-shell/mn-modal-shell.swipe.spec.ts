import type { Mock, MockedObject } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { MnModalShellComponent } from './mn-modal-shell.component';
import { ModalBuilder } from 'mn-angular-lib';
import { MnModalRef } from 'mn-angular-lib';
import { CloseMode, ModalConfig } from 'mn-angular-lib';
import { MN_HAPTICS, MnHapticsHandler } from 'mn-angular-lib';

/** Builds a minimal confirmation config, cast to the shell's erased TResult (as the
 *  real MnModalService.open does via its generic signature). */
function confirmationConfig(): ModalConfig {
  return ModalBuilder.confirmation<boolean>()
    .title('T')
    .message('M')
    .build() as unknown as ModalConfig;
}

/**
 * Unit coverage for the shell's side of the bottom-sheet dismissal contract.
 *
 * The gesture mechanics (distance/flick thresholds, spring-back) now live in — and are
 * tested against — mn-bottom-sheet. What remains the shell's responsibility is the
 * dismissal *policy* it hands the sheet: the `dismissGuard` mirroring DISABLED/GUARDED
 * close modes, and the `(dismiss)` handler that closes the modal with a confirming haptic.
 */
describe('MnModalShellComponent sheet dismissal', () => {
  let comp: MnModalShellComponent;
  let haptics: MockedObject<MnHapticsHandler>;
  let dismiss: Mock;

  beforeEach(() => {
    haptics = {
      impact: vi.fn().mockName('haptics.impact'),
    };
    TestBed.configureTestingModule({
      providers: [{ provide: MN_HAPTICS, useValue: haptics }],
    });
    const fixture = TestBed.createComponent(MnModalShellComponent);
    comp = fixture.componentInstance;
    comp.config = confirmationConfig();
    dismiss = vi.fn().mockName('dismiss');
    comp.modalRef = { dismiss } as unknown as MnModalRef;
  });

  it('onSheetDismiss dismisses the modal with a confirming haptic', () => {
    comp.onSheetDismiss();

    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(haptics.impact).toHaveBeenCalledWith('medium');
  });

  it('lets a normal modal be swiped away', async () => {
    expect(await comp.sheetDismissGuard()).toBe(true);
  });

  it('blocks a swipe on a DISABLED modal', async () => {
    comp.config = { ...confirmationConfig(), closeMode: CloseMode.DISABLED } as ModalConfig;
    expect(await comp.sheetDismissGuard()).toBe(false);
  });

  it('defers a swipe to the close guard when GUARDED', async () => {
    const closeGuard = vi.fn().mockName('closeGuard').mockResolvedValue(false);
    comp.config = {
      ...confirmationConfig(),
      closeMode: CloseMode.GUARDED,
      closeGuard,
    } as ModalConfig;

    expect(await comp.sheetDismissGuard()).toBe(false);
    expect(closeGuard).toHaveBeenCalledTimes(1);

    closeGuard.mockResolvedValue(true);
    expect(await comp.sheetDismissGuard()).toBe(true);
  });

  it('does not emit any haptic merely on opening (only dismissal ticks)', () => {
    comp.ngAfterViewInit();
    expect(haptics.impact).not.toHaveBeenCalled();
  });
});

/**
 * The haptics hook is optional: with no MN_HAPTICS provided the shell must dismiss
 * identically and never throw.
 */
describe('MnModalShellComponent sheet dismissal without a haptics handler', () => {
  let comp: MnModalShellComponent;
  let dismiss: Mock;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    const fixture = TestBed.createComponent(MnModalShellComponent);
    comp = fixture.componentInstance;
    comp.config = confirmationConfig();
    dismiss = vi.fn().mockName('dismiss');
    comp.modalRef = { dismiss } as unknown as MnModalRef;
  });

  it('still dismisses on a sheet dismissal and does not throw', () => {
    expect(() => comp.onSheetDismiss()).not.toThrow();
    expect(dismiss).toHaveBeenCalledTimes(1);
  });
});
