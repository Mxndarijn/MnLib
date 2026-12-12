import { AbstractControl, ValidationErrors, Validators } from '@angular/forms';
import { FieldKind, ModalBuilder } from 'mn-angular-lib';
import { renderForm } from './testing/modal-body-harness';

type TestModel = {
  type: string;
  name: string;
  city: string;
  companyName: string;
  password: string;
  confirmPassword: string;
};

describe('Feature: Dynamic Field Groups', () => {
  it('shows a group only while its condition holds, its required fields blocking submit only then', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const form = await renderForm(
      ModalBuilder.form<TestModel>()
        .field({
          kind: FieldKind.SELECT,
          key: 'type',
          label: 'Type',
          options: [
            { label: 'Personal', value: 'personal' },
            { label: 'Business', value: 'business' },
          ],
        })
        .fieldGroup({
          title: 'Personal Info',
          fields: [{ kind: FieldKind.TEXT, key: 'name', label: 'Name' }],
        })
        .fieldGroup({
          title: 'Business Info',
          visible: (f) => f.type === 'business',
          fields: [
            {
              kind: FieldKind.TEXT,
              key: 'companyName',
              label: 'Company',
              validators: [Validators.required],
            },
          ],
        })
        .onComplete({ handle })
        .build(),
    );
    expect(form.isShown('Name')).toBe(true);
    expect(form.isShown('Company')).toBe(false);
    expect(form.submitButton().disabled).toBe(false);

    await form.choose('Type', 'Business');
    expect(form.isShown('Company')).toBe(true);
    expect(form.submitButton().disabled).toBe(true);

    await form.type('Company', 'Acme');
    expect(form.submitButton().disabled).toBe(false);

    await form.type('Company', '');
    await form.choose('Type', 'Personal');
    expect(form.isShown('Company')).toBe(false);
    expect(form.submitButton().disabled).toBe(false);

    form.submitButton().click();
    await form.settle();
    expect(handle).toHaveBeenCalledWith(expect.objectContaining({ type: 'personal' }));
  });
});

describe('Feature: FormGroup-Level Validators', () => {
  /** Fails while the two password fields differ. */
  function passwordMatch(control: AbstractControl): ValidationErrors | null {
    return control.get('password')?.value !== control.get('confirmPassword')?.value
      ? { passwordMismatch: true }
      : null;
  }

  it('blocks submit while a group validator fails', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const form = await renderForm(
      ModalBuilder.form<TestModel>()
        .field({ kind: FieldKind.PASSWORD, key: 'password', label: 'Password' })
        .field({ kind: FieldKind.PASSWORD, key: 'confirmPassword', label: 'Confirm' })
        .groupValidators([passwordMatch])
        .onComplete({ handle })
        .build(),
    );

    await form.type('Password', 'abc');
    await form.type('Confirm', 'xyz');
    expect(form.submitButton().disabled).toBe(true);
    await form.submit();
    expect(handle).not.toHaveBeenCalled();

    await form.type('Confirm', 'abc');
    expect(form.submitButton().disabled).toBe(false);
    await form.submit();
    expect(handle).toHaveBeenCalledWith({ password: 'abc', confirmPassword: 'abc' });
    expect(form.modalRef.close).toHaveBeenCalled();
  });

  it('applies every group validator', async () => {
    const form = await renderForm(
      ModalBuilder.form<TestModel>()
        .field({ kind: FieldKind.TEXT, key: 'name', label: 'Name' })
        .field({ kind: FieldKind.TEXT, key: 'city', label: 'City' })
        .groupValidators([
          (c) => (c.get('name')?.value ? null : { nameRequired: true }),
          (c) => (c.get('city')?.value ? null : { cityRequired: true }),
        ])
        .build(),
    );
    expect(form.submitButton().disabled).toBe(true);

    await form.type('Name', 'John');
    expect(form.submitButton().disabled).toBe(true);

    await form.type('City', 'Amsterdam');
    expect(form.submitButton().disabled).toBe(false);
  });
});
