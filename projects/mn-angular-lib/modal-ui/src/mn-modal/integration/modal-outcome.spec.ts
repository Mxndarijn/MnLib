import { Validators } from '@angular/forms';
import {
  FieldKind,
  ModalBuilder,
  ModalCloseReason,
  ValidationStatus,
  WizardStepChangeEvent,
} from 'mn-angular-lib';
import { renderForm, renderWizard } from './testing/modal-body-harness';

describe('Outcome: Form Modal', () => {
  type ContactForm = {
    name: string;
    email: string;
  };

  it('closes with the typed values as the result', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const form = await renderForm(
      ModalBuilder.form<ContactForm>()
        .field({
          kind: FieldKind.TEXT,
          key: 'name',
          label: 'Name',
          validators: [Validators.required],
        })
        .field({
          kind: FieldKind.TEXT,
          key: 'email',
          label: 'Email',
          validators: [Validators.required, Validators.email],
        })
        .onComplete({ handle })
        .build(),
    );

    await form.type('Name', 'Alice');
    await form.type('Email', 'alice@test.com');
    form.submitButton().click();
    await form.settle();

    expect(handle).toHaveBeenCalledWith({ name: 'Alice', email: 'alice@test.com' });
    expect(form.modalRef.close).toHaveBeenCalledWith({ name: 'Alice', email: 'alice@test.com' });
    expect(form.modalRef.dismiss).not.toHaveBeenCalled();
  });

  it('closes with the initial values when they are submitted untouched', async () => {
    const form = await renderForm(
      ModalBuilder.form<ContactForm>()
        .field({ kind: FieldKind.TEXT, key: 'name', label: 'Name' })
        .field({ kind: FieldKind.TEXT, key: 'email', label: 'Email' })
        .initialValue({ name: 'Preset', email: 'preset@test.com' })
        .build(),
    );

    form.submitButton().click();
    await form.settle();

    expect(form.modalRef.close).toHaveBeenCalledWith({ name: 'Preset', email: 'preset@test.com' });
  });

  it('dismisses as CANCELLED from the Cancel button, without completing', async () => {
    const handle = vi.fn();
    const form = await renderForm(
      ModalBuilder.form<ContactForm>()
        .field({ kind: FieldKind.TEXT, key: 'name', label: 'Name' })
        .onComplete({ handle })
        .build(),
    );

    await form.cancel();

    expect(form.modalRef.dismiss).toHaveBeenCalledWith(ModalCloseReason.CANCELLED);
    expect(form.modalRef.close).not.toHaveBeenCalled();
    expect(handle).not.toHaveBeenCalled();
  });

  it('closes on a retry after the completion handler failed', async () => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    const handle = vi
      .fn()
      .mockRejectedValueOnce(new Error('Server error'))
      .mockResolvedValueOnce(undefined);
    const form = await renderForm(
      ModalBuilder.form<ContactForm>()
        .field({ kind: FieldKind.TEXT, key: 'name', label: 'Name' })
        .initialValue({ name: 'Bob' })
        .onComplete({ handle })
        .build(),
    );

    form.submitButton().click();
    await form.settle();
    expect(form.modalRef.close).not.toHaveBeenCalled();
    expect(form.submitButton().disabled).toBe(false);

    form.submitButton().click();
    await form.settle();
    expect(handle).toHaveBeenCalledTimes(2);
    expect(form.modalRef.close).toHaveBeenCalledWith(expect.objectContaining({ name: 'Bob' }));
  });
});

describe('Outcome: Wizard Modal', () => {
  it('closes COMPLETED with the visited steps', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .addStep('Step 1', (s) => s.body('First'))
        .addStep('Step 2', (s) => s.body('Second'))
        .onComplete({ handle })
        .build(),
    );

    await wizard.next();
    await wizard.complete();

    expect(wizard.closedWith()).toEqual(
      expect.objectContaining({
        status: ModalCloseReason.COMPLETED,
        visitedStepIds: ['step-0', 'step-1'],
      }),
    );
    expect(handle).toHaveBeenCalledWith(wizard.closedWith());
  });

  it('closes with every form step data, namespaced by step id', async () => {
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .addStep(
          'Account',
          (s) => {
            s.field({ kind: FieldKind.TEXT, key: 'email', label: 'Email' });
          },
          'account',
        )
        .addStep(
          'Profile',
          (s) => {
            s.field({ kind: FieldKind.TEXT, key: 'name', label: 'Name' });
          },
          'profile',
        )
        .build(),
    );

    await wizard.type('Email', 'test@test.com');
    await wizard.next();
    await wizard.type('Name', 'Alice');
    await wizard.complete();

    expect(wizard.closedWith().payload).toEqual({
      account: { email: 'test@test.com' },
      profile: { name: 'Alice' },
    });
  });

  it('does not complete while a step validator fails', async () => {
    const handle = vi.fn();
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .addStep('Blocked', (s) => {
          s.body('Check').validators([{ validate: () => ({ status: ValidationStatus.INVALID }) }]);
        })
        .onComplete({ handle })
        .build(),
    );

    await wizard.complete();

    expect(handle).not.toHaveBeenCalled();
    expect(wizard.modalRef.close).not.toHaveBeenCalled();
  });

  it('reports each step change with its direction', async () => {
    const events: WizardStepChangeEvent[] = [];
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .addStep('A', (s) => s.body('First'), 'a')
        .addStep('B', (s) => s.body('Second'), 'b')
        .addStep('C', (s) => s.body('Third'), 'c')
        .onStepChange({ handle: async (event) => void events.push(event) })
        .build(),
    );

    await wizard.next();
    await wizard.next();
    await wizard.back();

    expect(events).toEqual([
      expect.objectContaining({ previousStepId: 'a', currentStepId: 'b', direction: 'forward' }),
      expect.objectContaining({ previousStepId: 'b', currentStepId: 'c', direction: 'forward' }),
      expect.objectContaining({ previousStepId: 'c', currentStepId: 'b', direction: 'backward' }),
    ]);
  });

  it('closes on a retry after the completion handler failed', async () => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    const handle = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(undefined);
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .addStep('Done', (s) => s.body('Finish'))
        .onComplete({ handle })
        .build(),
    );

    await wizard.complete();
    expect(wizard.modalRef.close).not.toHaveBeenCalled();
    expect(wizard.primary().disabled).toBe(false);

    await wizard.complete();
    expect(handle).toHaveBeenCalledTimes(2);
    expect(wizard.modalRef.close).toHaveBeenCalled();
  });
});
