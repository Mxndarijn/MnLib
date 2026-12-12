import { FieldKind, ModalBuilder, ValidationStatus } from 'mn-angular-lib';
import { renderForm, renderWizard } from './testing/modal-body-harness';

type LayoutModel = {
  a: string;
  b: string;
  c: string;
  d: string;
};

describe('Integration: FormModalBuilder → MnFormBodyComponent', () => {
  it('lays out the rows built with row()/addToRow(), with their columns and spans', async () => {
    const form = await renderForm(
      ModalBuilder.form<LayoutModel>()
        .row(3)
        .addToRow({ kind: FieldKind.TEXT, key: 'a', label: 'A' })
        .addToRow({ kind: FieldKind.TEXT, key: 'b', label: 'B' }, 2)
        .row(2)
        .addToRow({ kind: FieldKind.TEXT, key: 'c', label: 'C' })
        .addToRow({ kind: FieldKind.TEXT, key: 'd', label: 'D' })
        .build(),
    );

    const rows = Array.from(form.root.querySelectorAll<HTMLElement>('.mn-form-row'));
    expect(rows.map((r) => r.style.getPropertyValue('--mn-form-cols'))).toEqual(['3', '2']);
    expect(rows.map((r) => r.querySelectorAll('input').length)).toEqual([2, 2]);
    const cellOfB = form.control('B').closest<HTMLElement>('.mn-form-cell')!;
    expect(cellOfB.style.getPropertyValue('--mn-form-span')).toBe('2');
  });
});

describe('Integration: WizardModalBuilder → MnWizardBodyComponent', () => {
  /** A text-only wizard with three steps. */
  function threeSteps() {
    return ModalBuilder.wizard()
      .title('Wizard')
      .addStep('Step 1', (s) => s.body('First'))
      .addStep('Step 2', (s) => s.body('Second'))
      .addStep('Step 3', (s) => s.body('Third'))
      .build();
  }

  /** The footer buttons' texts. */
  function footer(wizard: Awaited<ReturnType<typeof renderWizard>>): string[] {
    return wizard.footerButtons().map((b) => b.textContent!.trim());
  }

  it('opens on the first step, offering Close and Next', async () => {
    const wizard = await renderWizard(threeSteps());

    expect(wizard.currentStep()).toBe('Step 1');
    expect(wizard.text()).toContain('First');
    expect(footer(wizard)).toEqual(['Close', 'Next']);
  });

  it('walks forward to Complete on the last step, and back again', async () => {
    const wizard = await renderWizard(threeSteps());

    await wizard.next();
    expect(wizard.currentStep()).toBe('Step 2');
    expect(footer(wizard)).toEqual(['Back', 'Next']);

    await wizard.next();
    expect(wizard.currentStep()).toBe('Step 3');
    expect(footer(wizard)).toEqual(['Back', 'Complete']);

    await wizard.back();
    expect(wizard.currentStep()).toBe('Step 2');
  });

  it('opens on the startAt step', async () => {
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .addStep('Step 1', (s) => s.body('A'), 'first')
        .addStep('Step 2', (s) => s.body('B'), 'second')
        .startAt('second')
        .build(),
    );

    expect(wizard.currentStep()).toBe('Step 2');
    expect(footer(wizard)).toEqual(['Back', 'Complete']);
  });

  /**
   * The modal shell appends the current step's title to the modal title on small screens; it
   * reads it from this public signal, as the body itself shows no title outside the step.
   */
  it('exposes the current step title for the shell, following navigation', async () => {
    const wizard = await renderWizard(threeSteps());
    const title = () => wizard.fixture.componentInstance.currentStepTitle();
    expect(title()).toBe('Step 1');

    await wizard.next();
    expect(title()).toBe('Step 2');

    await wizard.back();
    expect(title()).toBe('Step 1');
  });

  describe('stays on the step when Next is refused', () => {
    it('by the step exit guard', async () => {
      const wizard = await renderWizard(
        ModalBuilder.wizard()
          .addStep('Guarded', (s) => {
            s.body('Blocked').guard({ canEnter: () => true, canExit: () => false });
          })
          .addStep('Target', (s) => s.body('Never'))
          .build(),
      );

      await wizard.next();

      expect(wizard.currentStep()).toBe('Guarded');
    });

    it('by the next step enter guard', async () => {
      const wizard = await renderWizard(
        ModalBuilder.wizard()
          .addStep('Start', (s) => s.body('Go'))
          .addStep('Blocked', (s) => {
            s.body('No entry').guard({ canEnter: () => false, canExit: () => true });
          })
          .build(),
      );

      await wizard.next();

      expect(wizard.currentStep()).toBe('Start');
    });

    it('by a step validator, and moves on once it passes', async () => {
      let status = ValidationStatus.INVALID;
      const wizard = await renderWizard(
        ModalBuilder.wizard()
          .addStep('Validated', (s) => {
            s.body('Check').validators([{ validate: () => ({ status }) }]);
          })
          .addStep('Next', (s) => s.body('After'))
          .build(),
      );

      await wizard.next();
      expect(wizard.currentStep()).toBe('Validated');

      status = ValidationStatus.VALID;
      await wizard.next();
      expect(wizard.currentStep()).toBe('Next');
    });
  });
});
