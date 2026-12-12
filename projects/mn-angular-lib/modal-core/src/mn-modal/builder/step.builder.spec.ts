import { Validators } from '@angular/forms';
import { StepBuilder } from './step.builder';
import { ModalBuilder } from './modal.builder';
import {
  FieldKind,
  FieldVisibilityCondition,
  FormValidator,
  StepState,
  ValidationStatus,
} from '../mn-modal.types';

/** Row layout itself is pinned once in form-modal.builder.spec.ts; this covers what is step-specific. */
describe('StepBuilder', () => {
  it('builds a pending step with its id, title and body', () => {
    const step = new StepBuilder('s1', 'Step One').body('Hello').build();
    expect(step.id).toBe('s1');
    expect(step.title).toBe('Step One');
    expect(step.body).toBe('Hello');
    expect(step.state).toBe(StepState.PENDING);
    expect(step.bodyInputs).toBeUndefined();
  });

  it('carries every step option into the built step', () => {
    const formValidator: FormValidator<{
      a: unknown;
      b: unknown;
    }> = (form) => (form.a !== form.b ? { b: 'Mismatch' } : null);
    const guard = { canEnter: () => true, canExit: () => false };
    const validator = { validate: () => ({ status: ValidationStatus.VALID }) };
    const visible = () => true;
    const step = new StepBuilder<{
      a: unknown;
      b: unknown;
    }>('s1', 'S')
      .state(StepState.ACTIVE)
      .field({ kind: FieldKind.TEXT, key: 'a', label: 'A' })
      .formValidators([formValidator])
      .groupValidators([Validators.required])
      .initialValue({ a: 'John' })
      .guard(guard)
      .validators([validator])
      .visible(visible)
      .nextLabel('Forward')
      .backLabel('Go Back')
      .hideBack()
      .build();
    expect(step.state).toBe(StepState.ACTIVE);
    expect(step.formValidators).toEqual([formValidator]);
    expect(step.groupValidators).toEqual([Validators.required]);
    expect(step.initialValue).toEqual({ a: 'John' });
    expect(step.guard).toBe(guard);
    expect(step.validators).toEqual([validator]);
    expect(step.visible).toBe(visible);
    expect(step.nextLabel).toBe('Forward');
    expect(step.backLabel).toBe('Go Back');
    expect(step.hideBack).toBe(true);
  });

  it('gives a group passed as an object one row per field, and adds its fields to the flat list', () => {
    const step = new StepBuilder('s1', 'S')
      .fieldGroup({
        title: 'Personal',
        fields: [
          { kind: FieldKind.TEXT, key: 'name', label: 'Name' },
          { kind: FieldKind.TEXT, key: 'email', label: 'Email' },
        ],
      })
      .build();
    expect(step.fieldGroups!.length).toBe(1);
    expect(step.fieldGroups![0].title).toBe('Personal');
    expect(step.fieldGroups![0].rows!.length).toBe(2);
    expect(step.fields!.map((f) => f.key)).toEqual(['name', 'email']);
  });

  it('keeps the explicit rows and visibility of a group passed as an object', () => {
    const visibleFn: FieldVisibilityCondition<{
      showGroup: boolean;
    }> = (form) => form.showGroup === true;
    const step = new StepBuilder('s1', 'S')
      .fieldGroup({
        title: 'Info',
        fields: [
          { kind: FieldKind.TEXT, key: 'a', label: 'A' },
          { kind: FieldKind.TEXT, key: 'b', label: 'B' },
        ],
        rows: [
          {
            columns: 2,
            fields: [
              { field: { kind: FieldKind.TEXT, key: 'a', label: 'A' }, span: 1 },
              { field: { kind: FieldKind.TEXT, key: 'b', label: 'B' }, span: 1 },
            ],
          },
        ],
        visible: visibleFn,
      })
      .build();
    expect(step.fieldGroups![0].rows!.map((r) => r.columns)).toEqual([2]);
    expect(step.fieldGroups![0].visible).toBe(visibleFn);
  });

  it('hands its rows to the wizard through addStep, closing an open row', () => {
    const config = ModalBuilder.wizard()
      .addStep('Info', (s) => {
        s.row(2)
          .addToRow({ kind: FieldKind.TEXT, key: 'first', label: 'First' })
          .addToRow({ kind: FieldKind.TEXT, key: 'last', label: 'Last' });
      })
      .build();
    expect(config.steps[0].rows!.map((r) => r.columns)).toEqual([2]);
    expect(config.steps[0].fields!.length).toBe(2);
  });
});
