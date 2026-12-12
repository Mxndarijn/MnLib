import { AbstractControl, AsyncValidatorFn, ValidationErrors, Validators } from '@angular/forms';
import { map, Observable, of, timer } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import {
  FieldKind,
  MnConfirmationBodyComponent,
  ModalBuilder,
  WizardBeforeCompleteValidator,
  WizardFlowMode,
} from 'mn-angular-lib';
import { BodyHarness, createModalRef, renderForm, renderWizard } from './testing/modal-body-harness';

/** Waits `ms` milliseconds of real time. */
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Feature 1: Field-Level Async Validators', () => {
  /** Answers after 10 ms that the name "taken" is not available. */
  function usernameAvailable(calls: string[] = []): AsyncValidatorFn {
    return (control: AbstractControl): Observable<ValidationErrors | null> => {
      calls.push(control.value as string);
      if (!control.value) return of(null);
      const taken = control.value === 'taken';
      return timer(10).pipe(map(() => (taken ? { usernameTaken: true } : null)));
    };
  }

  /** A form with one username field checked by {@link usernameAvailable}. */
  function usernameForm(asyncValidator: AsyncValidatorFn, handle = vi.fn()) {
    return ModalBuilder.form<{ username: string }>()
      .field({
        kind: FieldKind.TEXT,
        key: 'username',
        label: 'Username',
        validators: [Validators.required, Validators.minLength(3)],
        asyncValidators: [asyncValidator],
      })
      .onComplete({ handle })
      .build();
  }

  it('keeps submit disabled while the check runs and once it reports the name taken', async () => {
    const handle = vi.fn();
    const form = await renderForm(usernameForm(usernameAvailable(), handle));

    await form.type('Username', 'taken');
    expect(form.submitButton().disabled).toBe(true);

    await wait(30);
    await form.settle();
    await form.submit();

    expect(form.submitButton().disabled).toBe(true);
    expect(handle).not.toHaveBeenCalled();
  });

  it('only runs the async check once the sync validators pass, then submits', async () => {
    const calls: string[] = [];
    const handle = vi.fn().mockResolvedValue(undefined);
    const form = await renderForm(usernameForm(usernameAvailable(calls), handle));

    await form.type('Username', 'ab');
    expect(calls).not.toContain('ab');

    await form.type('Username', 'available');
    await wait(30);
    await form.settle();
    expect(calls).toContain('available');
    expect(form.submitButton().disabled).toBe(false);

    form.submitButton().click();
    await form.settle();
    expect(handle).toHaveBeenCalledWith(expect.objectContaining({ username: 'available' }));
  });

  it('enables a hybrid confirmation once the async check passes', async () => {
    TestBed.configureTestingModule({
      imports: [MnConfirmationBodyComponent, HttpClientTestingModule],
    });
    const fixture = TestBed.createComponent(MnConfirmationBodyComponent);
    fixture.componentRef.setInput(
      'config',
      ModalBuilder.confirmation()
        .message('Rename?')
        .field({
          kind: FieldKind.TEXT,
          key: 'username',
          label: 'Username',
          asyncValidators: [usernameAvailable()],
        })
        .build(),
    );
    fixture.componentRef.setInput('modalRef', createModalRef());
    const body = new BodyHarness(fixture, createModalRef());
    await body.settle();
    const confirm = (): HTMLButtonElement => {
      const buttons = body.root.querySelectorAll<HTMLButtonElement>('button[mnButton]');
      return buttons[buttons.length - 1];
    };

    await body.type('Username', 'available');
    await wait(30);
    await body.settle();

    expect(confirm().disabled).toBe(false);
  });
});

describe('Feature 2: Cross-Step Validation (onBeforeComplete)', () => {
  it('shows every onBeforeComplete error and keeps the wizard open', async () => {
    const v1: WizardBeforeCompleteValidator = async () => ({ err1: 'Error 1' });
    const v2: WizardBeforeCompleteValidator = async () => ({ err2: 'End must be after start' });
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .addStep('Step 1', (s) => s.body('X'))
        .onBeforeComplete([v1, v2])
        .build(),
    );

    await wizard.complete();

    expect(wizard.errors()).toEqual(['Error 1', 'End must be after start']);
    expect(wizard.modalRef.close).not.toHaveBeenCalled();
    expect(wizard.primary().disabled).toBe(false);
  });

  it('hands the validators the step data and completes when they pass', async () => {
    const validator = vi.fn().mockResolvedValue(null);
    const handle = vi.fn().mockResolvedValue(undefined);
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .addStep(
          'Step 1',
          (s) => {
            s.field({ kind: FieldKind.TEXT, key: 'name', label: 'Name' });
          },
          'step1',
        )
        .onBeforeComplete([validator])
        .onComplete({ handle })
        .build(),
    );

    await wizard.type('Name', 'Ann');
    await wizard.complete();

    expect(validator).toHaveBeenCalledWith({ step1: { name: 'Ann' } });
    expect(wizard.errors()).toEqual([]);
    expect(handle).toHaveBeenCalled();
    expect(wizard.modalRef.close).toHaveBeenCalled();
  });
});

describe('Feature 3: Dynamic Step Visibility in Wizard', () => {
  it('leaves a hidden step out of the progress bar and skips it on Next', async () => {
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .addStep('Step 1', (s) => s.body('A'))
        .addStep('Hidden', (s) => {
          s.body('B').visible(() => false);
        })
        .addStep('Step 3', (s) => s.body('C'))
        .build(),
    );

    expect(wizard.stepLabels()).toEqual(['Step 1', 'Step 3']);

    await wizard.next();

    expect(wizard.currentStep()).toBe('Step 3');
  });

  it('offers Complete on a step when every later step is hidden', async () => {
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .addStep('Step 1', (s) => s.body('A'))
        .addStep('Hidden', (s) => {
          s.body('B').visible(() => false);
        })
        .build(),
    );

    expect(wizard.primary().textContent!.trim()).toBe('Complete');
  });

  it('shows a conditional step once the data it depends on matches', async () => {
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .addStep('Plan', (s) => {
          s.field({ kind: FieldKind.TEXT, key: 'plan', label: 'Plan name' });
        })
        .addStep('Premium', (s) => {
          s.body('Extras').visible((data) => data['step-0']?.['plan'] === 'premium');
        })
        .addStep('Done', (s) => s.body('Bye'))
        .build(),
    );
    expect(wizard.stepLabels()).toEqual(['Plan', 'Done']);

    await wizard.type('Plan name', 'premium');
    expect(wizard.stepLabels()).toEqual(['Plan', 'Premium', 'Done']);

    await wizard.next();
    expect(wizard.currentStep()).toBe('Premium');
  });
});

describe('Feature 4: WizardFlowMode.FREE', () => {
  /** A three-step wizard in `flow`, reporting step changes to `handle`. */
  function threeSteps(flow: WizardFlowMode, handle = vi.fn().mockResolvedValue(undefined)) {
    return ModalBuilder.wizard()
      .flow(flow)
      .addStep('Step 1', (s) => s.body('A'))
      .addStep('Step 2', (s) => s.body('B'))
      .addStep('Step 3', (s) => s.body('C'))
      .onStepChange({ handle })
      .build();
  }

  it('jumps to a step clicked in the progress bar and reports a direct step change', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const wizard = await renderWizard(threeSteps(WizardFlowMode.FREE, handle));

    await wizard.jumpTo('Step 3');
    expect(wizard.currentStep()).toBe('Step 3');
    expect(handle).toHaveBeenCalledWith(
      expect.objectContaining({
        previousStepId: 'step-0',
        currentStepId: 'step-2',
        direction: 'direct',
      }),
    );

    await wizard.jumpTo('Step 1');
    expect(wizard.currentStep()).toBe('Step 1');
  });

  it('marks a jumped-to step as visited once the user moves on from it', async () => {
    const wizard = await renderWizard(threeSteps(WizardFlowMode.FREE));

    await wizard.jumpTo('Step 3');
    await wizard.jumpTo('Step 1');

    const circles = wizard.indicators().map((i) => i.firstElementChild!);
    expect(circles[2].classList).toContain('bg-success');
    expect(circles[1].classList).not.toContain('bg-success');
  });

  it('makes the steps keyboard-operable: focusable, and Enter jumps', async () => {
    const wizard = await renderWizard(threeSteps(WizardFlowMode.FREE));
    const step2 = wizard.indicators()[1];
    expect(step2.getAttribute('tabindex')).toBe('0');

    step2.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }));
    await wizard.settle();

    expect(wizard.currentStep()).toBe('Step 2');
  });

  it('does nothing when the current step is clicked', async () => {
    const handle = vi.fn();
    const wizard = await renderWizard(threeSteps(WizardFlowMode.FREE, handle));

    await wizard.jumpTo('Step 1');

    expect(handle).not.toHaveBeenCalled();
  });

  it('does not jump away from a step whose form is invalid', async () => {
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .flow(WizardFlowMode.FREE)
        .addStep('Details', (s) => {
          s.field({
            kind: FieldKind.TEXT,
            key: 'name',
            label: 'Name',
            validators: [Validators.required],
          });
        })
        .addStep('Review', (s) => s.body('B'))
        .build(),
    );

    await wizard.jumpTo('Review');

    expect(wizard.currentStep()).toBe('Details');
    // The jump touches the form, so its errors are announced.
    expect(wizard.control('Name').getAttribute('aria-invalid')).toBe('true');
  });

  it('keeps the progress bar inert in LINEAR flow', async () => {
    const handle = vi.fn();
    const wizard = await renderWizard(threeSteps(WizardFlowMode.LINEAR, handle));
    expect(wizard.indicators()[1].hasAttribute('tabindex')).toBe(false);

    await wizard.jumpTo('Step 2');

    expect(wizard.currentStep()).toBe('Step 1');
    expect(handle).not.toHaveBeenCalled();
  });
});

describe('Feature 5: File Upload Fields', () => {
  /** A `size`-byte file. */
  function file(name: string, size: number, type = 'application/pdf'): File {
    return new File(['a'.repeat(size)], name, { type });
  }

  /** Picks files through the native file input, as the browser's file dialog does. */
  function pick(input: HTMLInputElement, files: File[]): void {
    const transfer = new DataTransfer();
    files.forEach((f) => transfer.items.add(f));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change'));
  }

  it('submits the picked File itself, not a list, in single mode', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const form = await renderForm(
      ModalBuilder.form<{ doc: File | null }>()
        .field({ kind: FieldKind.FILE, key: 'doc', label: 'Document' })
        .onComplete({ handle })
        .build(),
    );

    pick(form.control('Document'), [file('test.pdf', 100)]);
    await form.settle();
    form.submitButton().click();
    await form.settle();

    const doc = handle.mock.lastCall![0].doc;
    expect(doc).toBeInstanceOf(File);
    expect((doc as File).name).toBe('test.pdf');
  });

  it('hands accept, multiple, maxSize and maxFiles to the picker', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const form = await renderForm(
      ModalBuilder.form<{ docs: File[] }>()
        .field({
          kind: FieldKind.FILE,
          key: 'docs',
          label: 'Documents',
          accept: '.pdf',
          multiple: true,
          maxSize: 50,
          maxFiles: 2,
        })
        .onComplete({ handle })
        .build(),
    );
    const input = form.control('Documents');
    expect(input.getAttribute('accept')).toBe('.pdf');
    expect(input.multiple).toBe(true);

    pick(input, [file('big.pdf', 100), file('a.pdf', 10), file('b.pdf', 10), file('c.pdf', 10)]);
    await form.settle();
    form.submitButton().click();
    await form.settle();

    expect((handle.mock.lastCall![0].docs as File[]).map((f) => f.name)).toEqual([
      'a.pdf',
      'b.pdf',
    ]);
  });

  it('calls the field onClear when its existing image is removed', async () => {
    const onClear = vi.fn();
    const form = await renderForm(
      ModalBuilder.form<{ doc: File | null }>()
        .field({
          kind: FieldKind.FILE,
          key: 'doc',
          label: 'Document',
          currentUrl: 'https://example.com/cover.png',
          onClear,
        })
        .build(),
    );

    form.root.querySelector<HTMLButtonElement>('button[aria-label="Remove"]')!.click();
    await form.settle();

    expect(onClear).toHaveBeenCalled();
  });

  it('blocks submit while a required file field is empty', async () => {
    const handle = vi.fn();
    const form = await renderForm(
      ModalBuilder.form<{ doc: File | null }>()
        .field({
          kind: FieldKind.FILE,
          key: 'doc',
          label: 'Document',
          validators: [Validators.required],
        })
        .onComplete({ handle })
        .build(),
    );
    expect(form.submitButton().disabled).toBe(true);

    await form.submit();

    expect(handle).not.toHaveBeenCalled();
    expect(form.modalRef.close).not.toHaveBeenCalled();
  });
});
