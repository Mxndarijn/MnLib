import { Validators } from '@angular/forms';
import { FormControl } from '@angular/forms';
import { enumOptions, FieldKind, mnField, ModalBuilder } from 'mn-angular-lib/modal-core';

enum Audience {
  EVERYONE = 'EVERYONE',
  MEMBERS = 'MEMBERS',
}

enum Level {
  LOW,
  HIGH,
}

describe('mnField helpers', () => {
  it('builds a text field with label key and length validators', () => {
    const field = mnField.text<{
      title: string;
    }>('title', 'a.title', { required: true, max: 3, placeholderKey: 'a.ph' });
    expect(field.kind).toBe(FieldKind.TEXT);
    expect(field.labelKey).toBe('a.title');
    expect(field.placeholderKey).toBe('a.ph');
    expect(field.validators?.[0]).toBe(Validators.required);
    const control = new FormControl('abcd', field.validators);
    expect(control.errors?.['maxlength']).toBeTruthy();
    expect(new FormControl('', field.validators).errors?.['required']).toBe(true);
  });

  it('keeps a number field bounds and validates them', () => {
    const field = mnField.number('age', 'a.age', { min: 1, max: 9 });
    expect(field.min).toBe(1);
    expect(new FormControl(10, field.validators).errors?.['max']).toBeTruthy();
  });

  it('requires a ticked checkbox when required', () => {
    const field = mnField.checkbox('terms', 'a.terms', { required: true });
    expect(new FormControl(false, field.validators).errors?.['required']).toBe(true);
  });

  it('builds enum options from string and numeric enums', () => {
    expect(enumOptions(Audience, 'a.audience_', (v) => v.toLowerCase())).toEqual([
      { value: Audience.EVERYONE, labelKey: 'a.audience_everyone' },
      { value: Audience.MEMBERS, labelKey: 'a.audience_members' },
    ]);
    expect(
      enumOptions(Level as unknown as Record<string, number>, 'a.level.').map((o) => o.value),
    ).toEqual([0, 1]);
    const select = mnField.enumSelect('audience', 'a.audience', Audience, 'a.audience.', {
      required: true,
    });
    expect(select.kind).toBe(FieldKind.SELECT);
    expect(select.options.length).toBe(2);
    expect(mnField.enumMultiSelect('audience', 'a.audience', Audience, 'a.').kind).toBe(
      FieldKind.MULTI_SELECT,
    );
  });

  it('is accepted by a typed form builder', () => {
    const config = ModalBuilder.form<{
      title: string;
      notes: string;
    }>()
      .titleKey('a.create')
      .field(mnField.text('title', 'a.title', { required: true }))
      .field(mnField.textarea('notes', 'a.notes', { rows: 4 }))
      .build();
    expect(config.titleKey).toBe('a.create');
    expect(config.fields.map((f) => f.key)).toEqual(['title', 'notes']);
  });

  it('takes keys on wizard steps and confirmations', () => {
    const wizard = ModalBuilder.wizard()
      .titleKey('w.title')
      .addStepKey('w.step1', (s) => s.nextLabelKey('w.next'), 'one')
      .build();
    expect(wizard.steps[0]).toEqual(
      expect.objectContaining({ id: 'one', titleKey: 'w.step1', nextLabelKey: 'w.next' }),
    );
    const confirm = ModalBuilder.confirmation().messageKey('c.msg').build();
    expect(confirm.messageKey).toBe('c.msg');
  });
});
