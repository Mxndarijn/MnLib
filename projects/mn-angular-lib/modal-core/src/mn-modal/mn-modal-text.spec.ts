import { copyModalTextTargets, FieldKind, ModalKind, resolveModalText, WizardModalConfig } from 'mn-angular-lib/modal-core';

describe('resolveModalText', () => {
  const t = (key: string): string => `<${key}>`;

  it('fills every …Key in a wizard: steps, fields, groups, options, actions and i18n', () => {
    const config: WizardModalConfig = {
      kind: ModalKind.WIZARD,
      titleKey: 'title',
      i18n: { nextKey: 'next' },
      footerActions: [{ labelKey: 'act' }],
      steps: [
        {
          id: 's',
          titleKey: 'step',
          backLabelKey: 'back',
          fields: [{ kind: FieldKind.SELECT, key: 'k', labelKey: 'lbl', options: [{ value: 1, labelKey: 'opt' }] }],
          fieldGroups: [{ titleKey: 'grp', fields: [{ kind: FieldKind.TEXT, key: 'g', labelKey: 'gl', placeholderKey: 'ph' }] }],
        },
      ],
    };
    resolveModalText(config, t);
    expect(config.title).toBe('<title>');
    expect(config.i18n?.next).toBe('<next>');
    expect(config.footerActions?.[0].label).toBe('<act>');
    const step = config.steps[0];
    expect(step.title).toBe('<step>');
    expect(step.backLabel).toBe('<back>');
    expect(step.fields?.[0].label).toBe('<lbl>');
    expect((step.fields?.[0] as { options: { label?: string }[] }).options[0].label).toBe('<opt>');
    expect(step.fieldGroups?.[0].title).toBe('<grp>');
    expect((step.fieldGroups?.[0].fields[0] as { placeholder?: string }).placeholder).toBe('<ph>');
    // The field key itself is never touched.
    expect(step.fields?.[0].key).toBe('k');
  });

  it('fills only known texts: a property that merely ends in Key is data and stays put', () => {
    const field: Record<string, unknown> = { kind: FieldKind.TEXT, key: 'k', labelKey: 'lbl', valueKey: 'id', value: 'keep', storageKey: 's' };
    resolveModalText({ kind: ModalKind.FORM, fields: [field as never] }, t);
    expect(field['label']).toBe('<lbl>');
    expect(field['value']).toBe('keep');
    expect(field['storage']).toBeUndefined();
  });

  it('copyModalTextTargets lets the texts be filled without touching the caller objects', () => {
    const option = Object.freeze({ value: 1, labelKey: 'opt' });
    const field = Object.freeze({ kind: FieldKind.SELECT, key: 'k', labelKey: 'lbl', options: Object.freeze([option]) });
    const step = Object.freeze({ id: 's', titleKey: 'step', fields: Object.freeze([field]) });
    const action = Object.freeze({ labelKey: 'act' });
    const config = Object.freeze({
      kind: ModalKind.WIZARD,
      titleKey: 'title',
      footerActions: Object.freeze([action]),
      steps: Object.freeze([step]),
    }) as unknown as WizardModalConfig;

    const copy = resolveModalText(copyModalTextTargets(config), t);

    expect(copy.title).toBe('<title>');
    expect(copy.footerActions?.[0].label).toBe('<act>');
    expect(copy.steps[0].title).toBe('<step>');
    expect((copy.steps[0].fields?.[0] as { options: { label?: string }[] }).options[0].label).toBe('<opt>');
    expect((field as { label?: string }).label).toBeUndefined();
    expect((option as { label?: string }).label).toBeUndefined();
    // Callbacks and other shared parts are not cloned.
    expect(copy.steps[0].fields?.[0].key).toBe('k');
  });

  it('lets a key win over a literal and leaves literals without a key alone', () => {
    const config = { kind: ModalKind.CUSTOM, title: 'Literal', subtitle: 'Old', subtitleKey: 'sub' };
    resolveModalText(config, t);
    expect(config.title).toBe('Literal');
    expect(config.subtitle).toBe('<sub>');
  });
});
