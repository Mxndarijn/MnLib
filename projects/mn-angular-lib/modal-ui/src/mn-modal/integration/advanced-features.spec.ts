import { Validators } from '@angular/forms';
import { FieldKind, ModalBuilder, SelectOption } from 'mn-angular-lib';
import { FormHarness, renderForm } from './testing/modal-body-harness';

/** The option texts of a select, read by opening it; closes it again afterwards. */
async function optionsOf(form: FormHarness, label: string): Promise<string[]> {
  const trigger = form.control<HTMLElement>(label);
  trigger.scrollIntoView({ block: 'center' });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  trigger.click();
  await form.settle();
  const options = Array.from(
    document.getElementById(`${trigger.id}-listbox`)?.querySelectorAll('[role="option"]') ?? [],
  ).map((o) => o.textContent!.trim());
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await form.settle();
  return options;
}

/** The text a select's trigger shows (its value, or its placeholder). */
function triggerText(form: FormHarness, label: string): string {
  return form.control<HTMLElement>(label).textContent!.trim();
}

describe('Feature: Conditional/Dynamic Fields', () => {
  type Model = {
    role: string;
    extra: string;
  };

  /** A role select and an Extra field shown only to admins. */
  function roleForm(required = false) {
    return ModalBuilder.form<Model>()
      .field({
        kind: FieldKind.SELECT,
        key: 'role',
        label: 'Role',
        options: [
          { label: 'User', value: 'user' },
          { label: 'Admin', value: 'admin' },
        ],
      })
      .field({
        kind: FieldKind.TEXT,
        key: 'extra',
        label: 'Extra',
        validators: required ? [Validators.required] : [],
        visible: (form) => form.role === 'admin',
      })
      .build();
  }

  it('shows a field only while its visible condition holds', async () => {
    const form = await renderForm(roleForm());
    expect(form.isShown('Extra')).toBe(false);

    await form.choose('Role', 'Admin');
    expect(form.isShown('Extra')).toBe(true);

    await form.choose('Role', 'User');
    expect(form.isShown('Extra')).toBe(false);
  });

  it('lets a hidden required field not block submit, and blocks it once shown', async () => {
    const form = await renderForm(roleForm(true));
    expect(form.submitButton().disabled).toBe(false);

    await form.choose('Role', 'Admin');
    expect(form.submitButton().disabled).toBe(true);

    await form.type('Extra', 'granted');
    expect(form.submitButton().disabled).toBe(false);
  });
});

describe('Feature: Cross-Field Validation', () => {
  it('shows a cross-field error and refuses to submit until the values agree', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const form = await renderForm(
      ModalBuilder.form<{ password: string; confirmPassword: string }>()
        .field({ kind: FieldKind.TEXT, key: 'password', label: 'Password' })
        .field({ kind: FieldKind.TEXT, key: 'confirmPassword', label: 'Confirm' })
        .formValidators([
          (f) =>
            f.password && f.confirmPassword && f.password !== f.confirmPassword
              ? { confirmPassword: 'Passwords do not match' }
              : null,
        ])
        .onComplete({ handle })
        .build(),
    );

    await form.type('Password', 'abc123');
    await form.type('Confirm', 'xyz789');
    expect(form.errors()).toEqual(['Passwords do not match']);

    await form.submit();
    expect(handle).not.toHaveBeenCalled();
    expect(form.modalRef.close).not.toHaveBeenCalled();

    await form.type('Confirm', 'abc123');
    expect(form.errors()).toEqual([]);

    await form.submit();
    expect(handle).toHaveBeenCalledWith({ password: 'abc123', confirmPassword: 'abc123' });
    expect(form.modalRef.close).toHaveBeenCalled();
  });

  it('shows the error of every form validator under its own field', async () => {
    const form = await renderForm(
      ModalBuilder.form<{ a: string; b: string }>()
        .field({ kind: FieldKind.TEXT, key: 'a', label: 'A' })
        .field({ kind: FieldKind.TEXT, key: 'b', label: 'B' })
        .formValidators([
          (f) => (f.a === 'bad' ? { a: 'A is bad' } : null),
          (f) => (f.b === 'bad' ? { b: 'B is bad' } : null),
        ])
        .build(),
    );

    await form.type('A', 'bad');
    await form.type('B', 'bad');

    const cells = form.root.querySelectorAll('.mn-form-cell');
    expect(cells[0].textContent).toContain('A is bad');
    expect(cells[1].textContent).toContain('B is bad');
  });

  it('shows a _form error once for the whole form', async () => {
    const form = await renderForm(
      ModalBuilder.form<{ a: string }>()
        .field({ kind: FieldKind.TEXT, key: 'a', label: 'A' })
        .formValidators([() => ({ _form: 'Something is wrong with the form' })])
        .build(),
    );

    await form.type('A', 'x');

    expect(form.errors()).toEqual(['Something is wrong with the form']);
  });
});

describe('Feature: Async Data Sources', () => {
  it('loads a select options from its data source', async () => {
    const options: SelectOption<string>[] = [
      { label: 'NL', value: 'nl' },
      { label: 'DE', value: 'de' },
    ];
    const form = await renderForm(
      ModalBuilder.form<{ country: string }>()
        .field({
          kind: FieldKind.SELECT,
          key: 'country',
          label: 'Country',
          options: [],
          dataSource: { load: async () => options },
        })
        .build(),
    );

    expect(await optionsOf(form, 'Country')).toEqual(['NL', 'DE']);
  });

  it('shows a loading placeholder until the data source answers', async () => {
    let resolveLoad!: (options: SelectOption<string>[]) => void;
    const form = await renderForm(
      ModalBuilder.form<{ country: string }>()
        .field({
          kind: FieldKind.SELECT,
          key: 'country',
          label: 'Country',
          options: [],
          dataSource: {
            load: () =>
              new Promise<SelectOption<string>[]>((resolve) => {
                resolveLoad = resolve;
              }),
          },
        })
        .build(),
    );
    expect(triggerText(form, 'Country')).toBe('Loading...');

    resolveLoad([{ label: 'NL', value: 'nl' }]);
    await form.settle();

    expect(triggerText(form, 'Country')).toBe('Select...');
  });

  it('falls back to no options when the data source fails', async () => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    const form = await renderForm(
      ModalBuilder.form<{ country: string }>()
        .field({
          kind: FieldKind.SELECT,
          key: 'country',
          label: 'Country',
          options: [],
          dataSource: { load: () => Promise.reject(new Error('Network error')) },
        })
        .build(),
    );

    expect(triggerText(form, 'Country')).toBe('Select...');
    expect(await optionsOf(form, 'Country')).toEqual([]);
  });

  describe('with dependsOn', () => {
    type Model = {
      name: string;
      country: string;
      city: string;
    };

    /** A city select whose options depend on the chosen country. */
    function cityForm(load: (value: Partial<Model>) => Promise<SelectOption<string>[]>) {
      return ModalBuilder.form<Model>()
        .field({ kind: FieldKind.TEXT, key: 'name', label: 'Name' })
        .field({
          kind: FieldKind.SELECT,
          key: 'country',
          label: 'Country',
          options: [
            { label: 'NL', value: 'nl' },
            { label: 'DE', value: 'de' },
          ],
        })
        .field({
          kind: FieldKind.SELECT,
          key: 'city',
          label: 'City',
          options: [],
          dataSource: { load, dependsOn: ['country'] },
        })
        .build();
    }

    it('reloads the dependent options when the dependency changes', async () => {
      const load = vi.fn(async (value: Partial<Model>) =>
        value.country === 'nl' ? [{ label: 'Amsterdam', value: 'ams' }] : [],
      );
      const form = await renderForm(cityForm(load));
      expect(await optionsOf(form, 'City')).toEqual([]);

      await form.choose('Country', 'NL');

      expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ country: 'nl' }));
      expect(await optionsOf(form, 'City')).toEqual(['Amsterdam']);
    });

    it('does not reload when another field changes', async () => {
      const load = vi.fn().mockResolvedValue([]);
      const form = await renderForm(cityForm(load));
      const callsAfterInit = load.mock.calls.length;

      await form.type('Name', 'John');

      expect(load).toHaveBeenCalledTimes(callsAfterInit);
    });
  });
});
