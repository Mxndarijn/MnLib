import { ModalBuilder } from './modal.builder';
import { FieldKind, ModalKind, WizardFlowMode } from '../mn-modal.types';

describe('WizardModalBuilder', () => {
  it('builds a wizard whose steps get index-based ids unless one is given', () => {
    const config = ModalBuilder.wizard()
      .addStep('First', (s) => s.body('A'))
      .addStep('Account', (s) => s.body('Info'), 'account')
      .addStep('Third', (s) => s.body('C'))
      .build();
    expect(config.kind).toBe(ModalKind.WIZARD);
    expect(config.steps.map((s) => [s.id, s.title])).toEqual([
      ['step-0', 'First'],
      ['account', 'Account'],
      ['step-2', 'Third'],
    ]);
  });

  it('builds step fields through the StepBuilder', () => {
    const config = ModalBuilder.wizard()
      .addStep('Form Step', (s) => {
        s.field({ kind: FieldKind.TEXT, key: 'email', label: 'Email' })
          .field({ kind: FieldKind.NUMBER, key: 'age', label: 'Age', min: 0, max: 120 })
          .field({
            kind: FieldKind.SELECT,
            key: 'role',
            label: 'Role',
            options: [{ label: 'Admin', value: 'admin' }],
          });
      })
      .build();
    expect(config.steps[0].fields!.map((f) => f.kind)).toEqual([
      FieldKind.TEXT,
      FieldKind.NUMBER,
      FieldKind.SELECT,
    ]);
  });

  it('sets a component body, with inputs only when given', () => {
    class DummyStepBody {}

    const inputs = { associationId: 'assoc-1' };
    const config = ModalBuilder.wizard()
      .addStep('Plain', (s) => s.body(DummyStepBody))
      .addStep('With inputs', (s) => s.body(DummyStepBody, inputs))
      .build();
    expect(config.steps[0].body).toBe(DummyStepBody);
    expect(config.steps[0].bodyInputs).toBeUndefined();
    expect(config.steps[1].body).toBe(DummyStepBody);
    expect(config.steps[1].bodyInputs).toEqual(inputs);
  });

  it('carries flow, start step, handlers, validators and the initial value into the config', () => {
    const onStepChange = { handle: async () => {} };
    const onComplete = { handle: async () => {} };
    const beforeComplete = () => null;
    const config = ModalBuilder.wizard<{
      name: string;
      age: number;
    }>()
      .flow(WizardFlowMode.FREE)
      .onStepChange(onStepChange)
      .onComplete(onComplete)
      .onBeforeComplete([beforeComplete])
      .initialValue({ name: 'Global' })
      .addStep('A', (s) => s.body(''), 'a')
      .addStep('B', (s) => s.body(''), 'b')
      .startAt('b')
      .build();
    expect(config.flow).toBe(WizardFlowMode.FREE);
    expect(config.startStepId).toBe('b');
    expect(config.onStepChange).toBe(onStepChange);
    expect(config.onComplete).toBe(onComplete);
    expect(config.onBeforeComplete).toEqual([beforeComplete]);
    expect(config.initialValue).toEqual({ name: 'Global' });
  });

  it('ignores a description, which a wizard does not show', () => {
    const config = ModalBuilder.wizard().description('x').descriptionKey('y').build();
    expect(config.description).toBeUndefined();
    expect(config.descriptionKey).toBeUndefined();
  });

  it('accepts a raw step config or a builder callback through step()', () => {
    const config = ModalBuilder.wizard()
      .step({ id: 'raw', title: 'Raw Step', body: 'Raw body' })
      .step((s) => s.titleKey('w.built').body('Built body'))
      .build();
    expect(config.steps[0]).toEqual(expect.objectContaining({ id: 'raw', title: 'Raw Step' }));
    expect(config.steps[1]).toEqual(
      expect.objectContaining({ titleKey: 'w.built', body: 'Built body' }),
    );
  });
});
