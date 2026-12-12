import type { Mock } from 'vitest';
import { signal } from '@angular/core';
import { FieldKind, ModalBuilder, ModalCloseReason, ModalI18nLabels } from 'mn-angular-lib';
import { ColumnSortType, TableDataSource } from 'mn-angular-lib/collection';
import { FormHarness, renderForm, renderWizard, WizardHarness } from './testing/modal-body-harness';

type TestRow = {
  id: string;
  name: string;
  email: string;
};

/** A two-row table data source. */
function createTestDataSource(): TableDataSource<TestRow> {
  return {
    rows: signal<TestRow[]>([
      { id: '1', name: 'Alice', email: 'alice@test.com' },
      { id: '2', name: 'Bob', email: 'bob@test.com' },
    ]),
    columns: [
      {
        key: 'name',
        header: 'Name',
        cell: (r: TestRow) => r.name,
        sortType: ColumnSortType.ALPHABETICAL,
      },
      { key: 'email', header: 'Email', cell: (r: TestRow) => r.email },
    ],
    getID: (r: TestRow) => r.id,
    emptyMessage: 'No rows',
    canSearch: false,
  };
}

/** The footer buttons' texts. */
function footer(body: FormHarness | WizardHarness): string[] {
  return Array.from(body.root.querySelectorAll<HTMLButtonElement>('.border-t button')).map((b) =>
    b.textContent!.trim(),
  );
}

/** Submits through the footer button and returns the value onComplete received. */
async function submitted(form: FormHarness, handle: Mock): Promise<unknown> {
  form.submitButton().click();
  await form.settle();
  return handle.mock.lastCall?.[0];
}

describe('Feature 9: onCancel', () => {
  // The ref runs onCancel on every dismiss (mn-modal-ref.spec); the wizard only has to dismiss.
  it('dismisses as CANCELLED, once, when Close is pressed on the first step', async () => {
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .addStep('Step 1', (s) => s.body('Only'))
        .build(),
    );

    await wizard.click('Close');

    expect(wizard.modalRef.dismiss).toHaveBeenCalledTimes(1);
    expect(wizard.modalRef.dismiss).toHaveBeenCalledWith(ModalCloseReason.CANCELLED);
  });

  it('does not run onCancel when Back only steps back', async () => {
    const onCancel = vi.fn();
    const wizard = await renderWizard(
      ModalBuilder.wizard()
        .addStep('Step 1', (s) => s.body('A'))
        .addStep('Step 2', (s) => s.body('B'))
        .onCancel(onCancel)
        .build(),
    );

    await wizard.next();
    await wizard.click('Back');

    expect(wizard.currentStep()).toBe('Step 1');
    expect(onCancel).not.toHaveBeenCalled();
    expect(wizard.modalRef.dismiss).not.toHaveBeenCalled();
  });
});

describe('Feature 10: i18n / Localization Support', () => {
  describe('form', () => {
    /** A one-field form with `labels`, whose submit stays in flight. */
    function form(labels?: ModalI18nLabels) {
      const builder = ModalBuilder.form()
        .field({ kind: FieldKind.TEXT, key: 'name', label: 'Name' })
        .onComplete({ handle: () => new Promise<void>(() => {}) });
      return (labels ? builder.i18n(labels) : builder).build();
    }

    it('labels its footer Cancel / Submit, and Submitting... while in flight', async () => {
      const body = await renderForm(form());
      expect(footer(body)).toEqual(['Cancel', 'Submit']);

      body.submitButton().click();
      await body.settle();

      expect(body.submitButton().textContent!.trim()).toBe('Submitting...');
    });

    it('takes its footer labels from i18n', async () => {
      const body = await renderForm(
        form({ submit: 'Enviar', cancel: 'Cancelar', submitting: 'Enviando...' }),
      );
      expect(footer(body)).toEqual(['Cancelar', 'Enviar']);

      body.submitButton().click();
      await body.settle();

      expect(body.submitButton().textContent!.trim()).toBe('Enviando...');
    });

    it('shows the i18n select placeholder and loading text in a select', async () => {
      let resolveLoad!: (options: { label: string; value: string }[]) => void;
      const body = await renderForm(
        ModalBuilder.form<{ role: string }>()
          .field({
            kind: FieldKind.SELECT,
            key: 'role',
            label: 'Role',
            options: [],
            dataSource: {
              load: () =>
                new Promise((resolve) => {
                  resolveLoad = resolve;
                }),
            },
          })
          .i18n({ selectPlaceholder: 'Kies...', loading: 'Laden...' })
          .build(),
      );
      const trigger = (): string => body.control<HTMLElement>('Role').textContent!.trim();
      expect(trigger()).toBe('Laden...');

      resolveLoad([{ label: 'Admin', value: 'admin' }]);
      await body.settle();

      expect(trigger()).toBe('Kies...');
    });
  });

  describe('wizard', () => {
    /** A two-step wizard with `labels`, whose completion stays in flight. */
    function wizard(labels?: ModalI18nLabels) {
      const builder = ModalBuilder.wizard()
        .addStep('S1', (s) => s.body('A'))
        .addStep('S2', (s) => s.body('B'))
        .onComplete({ handle: () => new Promise<void>(() => {}) });
      return (labels ? builder.i18n(labels) : builder).build();
    }

    it('labels its footer Close / Next, Back / Complete, and Completing... while in flight', async () => {
      const body = await renderWizard(wizard());
      expect(footer(body)).toEqual(['Close', 'Next']);

      await body.next();
      expect(footer(body)).toEqual(['Back', 'Complete']);

      body.primary().click();
      await body.settle();
      expect(body.primary().textContent!.trim()).toBe('Completing...');
    });

    it('takes its footer labels from i18n', async () => {
      const body = await renderWizard(
        wizard({
          next: 'Volgende',
          back: 'Terug',
          close: 'Sluiten',
          complete: 'Voltooien',
          completing: 'Bezig...',
        }),
      );
      expect(footer(body)).toEqual(['Sluiten', 'Volgende']);

      await body.next();
      expect(footer(body)).toEqual(['Terug', 'Voltooien']);

      body.primary().click();
      await body.settle();
      expect(body.primary().textContent!.trim()).toBe('Bezig...');
    });
  });
});

describe('Feature 12: Single-Select Table', () => {
  /** Renders a single-select table field; `handle` receives the submitted value. */
  function render(handle: Mock, getRowValue?: (row: TestRow) => string) {
    const dataSource = createTestDataSource();
    dataSource.selectionMode = 'multi';
    // Opted in, so the summary's "Clear all" can empty the selection.
    dataSource.selectionSummary = true;
    return renderForm(
      ModalBuilder.form<{ user: string }>()
        .field({
          kind: FieldKind.SINGLE_SELECT_TABLE,
          key: 'user',
          label: 'Select User',
          tableDataSource: dataSource as TableDataSource<unknown>,
          getRowValue: getRowValue as ((row: unknown) => string) | undefined,
        })
        .onComplete({ handle })
        .build(),
    );
  }

  /** Clicks the selection control of the row named `name`. */
  async function pickRow(form: FormHarness, name: string): Promise<void> {
    const row = Array.from(form.root.querySelectorAll<HTMLElement>('tbody tr')).find(
      (r) => r.textContent!.includes(name),
    );
    row!.querySelector<HTMLInputElement>('input')!.click();
    await form.settle();
  }

  it('keeps one row selected, even when the data source said multi, and submits its id', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const form = await render(handle);

    await pickRow(form, 'Alice');
    await pickRow(form, 'Bob');

    const checked = Array.from(form.root.querySelectorAll<HTMLInputElement>('tbody input')).map(
      (i) => i.checked,
    );
    expect(checked).toEqual([false, true]);
    expect(await submitted(form, handle)).toEqual({ user: '2' });
  });

  it('submits what getRowValue returns for the selected row', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const form = await render(handle, (r) => r.email);

    await pickRow(form, 'Alice');

    expect(await submitted(form, handle)).toEqual({ user: 'alice@test.com' });
  });

  it('submits null once the selection is cleared', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const form = await render(handle);
    await pickRow(form, 'Alice');

    await form.click('Clear all');

    expect(await submitted(form, handle)).toEqual({ user: null });
  });
});

describe('Feature 13: Color Picker / Rating / Slider Fields', () => {
  describe('Color Picker', () => {
    /** Renders a colour field; `handle` receives the submitted value. */
    function render(handle = vi.fn().mockResolvedValue(undefined)) {
      return renderForm(
        ModalBuilder.form<{ color: string }>()
          .field({
            kind: FieldKind.COLOR,
            key: 'color',
            label: 'Color',
            swatches: ['#ff0000', '#00ff00'],
          })
          .onComplete({ handle })
          .build(),
      );
    }

    it('shows black until a colour is picked', async () => {
      const form = await render();

      expect(form.control('Color').value).toBe('#000000');
      expect(form.text()).toContain('#000000');
    });

    it('submits a colour picked in the colour input', async () => {
      const handle = vi.fn().mockResolvedValue(undefined);
      const form = await render(handle);

      await form.type('Color', '#ff5500');

      expect(form.text()).toContain('#ff5500');
      expect(await submitted(form, handle)).toEqual({ color: '#ff5500' });
    });

    it('submits a swatch clicked, and rings it', async () => {
      const handle = vi.fn().mockResolvedValue(undefined);
      const form = await render(handle);
      const swatch = form.root.querySelector<HTMLButtonElement>(
        '[aria-label="Select color #00ff00"]',
      )!;

      swatch.click();
      await form.settle();

      expect(swatch.classList).toContain('ring-2');
      expect(await submitted(form, handle)).toEqual({ color: '#00ff00' });
    });
  });

  describe('Rating', () => {
    /** The rating's star buttons. */
    function stars(form: FormHarness): HTMLButtonElement[] {
      return Array.from(form.root.querySelectorAll<HTMLButtonElement>('[role="group"] button'));
    }

    it('draws five stars by default and starts at 0 / 5', async () => {
      const form = await renderForm(
        ModalBuilder.form<{ rating: number }>()
          .field({ kind: FieldKind.RATING, key: 'rating', label: 'Rating' })
          .build(),
      );

      expect(stars(form).length).toBe(5);
      expect(form.text()).toContain('0 / 5');
    });

    it('draws max stars, and submits the star clicked', async () => {
      const handle = vi.fn().mockResolvedValue(undefined);
      const form = await renderForm(
        ModalBuilder.form<{ rating: number }>()
          .field({ kind: FieldKind.RATING, key: 'rating', label: 'Rating', max: 10 })
          .onComplete({ handle })
          .build(),
      );
      expect(stars(form).length).toBe(10);

      stars(form)[3].click();
      await form.settle();

      expect(form.text()).toContain('4 / 10');
      expect(stars(form)[3].classList).toContain('text-yellow-400');
      expect(stars(form)[4].classList).not.toContain('text-yellow-400');
      expect(await submitted(form, handle)).toEqual({ rating: 4 });
    });
  });

  describe('Slider', () => {
    it('starts at 0 on a 0 to 100 range by default', async () => {
      const form = await renderForm(
        ModalBuilder.form<{ volume: number }>()
          .field({ kind: FieldKind.SLIDER, key: 'volume', label: 'Volume' })
          .build(),
      );
      const slider = form.control('Volume');

      expect([slider.min, slider.max, slider.step, slider.value]).toEqual(['0', '100', '1', '0']);
    });

    it('starts at min, takes its range from the config and shows the value with its unit', async () => {
      const form = await renderForm(
        ModalBuilder.form<{ volume: number }>()
          .field({
            kind: FieldKind.SLIDER,
            key: 'volume',
            label: 'Volume',
            min: 10,
            max: 50,
            step: 5,
            unit: '%',
          })
          .build(),
      );
      const slider = form.control('Volume');

      expect([slider.min, slider.max, slider.step, slider.value]).toEqual(['10', '50', '5', '10']);
      expect(form.text()).toContain('10%');
    });

    it('starts at the initial value and submits the value slid to, as a number', async () => {
      const handle = vi.fn().mockResolvedValue(undefined);
      const form = await renderForm(
        ModalBuilder.form<{ volume: number }>()
          .field({ kind: FieldKind.SLIDER, key: 'volume', label: 'Volume' })
          .initialValue({ volume: 50 })
          .onComplete({ handle })
          .build(),
      );
      expect(form.control('Volume').value).toBe('50');

      await form.type('Volume', '75');

      expect(await submitted(form, handle)).toEqual({ volume: 75 });
    });
  });
});
