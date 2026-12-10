import { FieldKind, ModalKind, resolveModalText, WizardModalConfig } from 'mn-angular-lib/modal-core';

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

  it('lets a key win over a literal and leaves literals without a key alone', () => {
    const config = { kind: ModalKind.CUSTOM, title: 'Literal', subtitle: 'Old', subtitleKey: 'sub' };
    resolveModalText(config, t);
    expect(config.title).toBe('Literal');
    expect(config.subtitle).toBe('<sub>');
  });
});
