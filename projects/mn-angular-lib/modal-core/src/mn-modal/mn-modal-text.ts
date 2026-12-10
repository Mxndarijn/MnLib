import {BaseModalConfig, FormFieldConfig, FormFieldGroup, FormRow, WizardStepConfig} from './mn-modal.types';

/** Translates one key. */
export type MnModalTranslate = (key: string) => string;

/** The form parts a modal config or a wizard step can carry. */
type FormContainer = {
  fields?: FormFieldConfig<unknown>[];
  rows?: FormRow<unknown>[];
  fieldGroups?: FormFieldGroup<unknown>[];
};

/**
 * Fills every text beside a `…Key` on one object: `labelKey` → `label`, `titleKey` → `title`,
 * `placeholderKey` → `placeholder`, and so on. The key always wins over a literal, so a config
 * opened again after a locale change is translated afresh.
 * @param target The object to fill in place.
 * @param t Translates a key.
 */
function fillKeys(target: object | undefined | null, t: MnModalTranslate): void {
  if (!target) return;
  const record = target as Record<string, unknown>;
  for (const name of Object.keys(record)) {
    if (name.length <= 3 || !name.endsWith('Key')) continue;
    const key = record[name];
    if (typeof key === 'string' && key) record[name.slice(0, -3)] = t(key);
  }
}

/**
 * Translates a field: its own texts and its options' labels.
 * @param field The field.
 * @param t Translates a key.
 */
function fillField(field: FormFieldConfig<unknown>, t: MnModalTranslate): void {
  fillKeys(field, t);
  const options = (field as { options?: object[] }).options;
  options?.forEach((option) => fillKeys(option, t));
}

/**
 * Translates the fields of a form, its row layout and its groups.
 * @param container A modal config or a wizard step.
 * @param t Translates a key.
 */
function fillForm(container: FormContainer, t: MnModalTranslate): void {
  container.fields?.forEach((field) => fillField(field, t));
  container.rows?.forEach((row) => row.fields.forEach((cell) => fillField(cell.field, t)));
  container.fieldGroups?.forEach((group) => {
    fillKeys(group, t);
    group.fields.forEach((field) => fillField(field, t));
    group.rows?.forEach((row) => row.fields.forEach((cell) => fillField(cell.field, t)));
  });
}

/**
 * Resolves every translation key in a modal config into its text, in place: the title, subtitle,
 * description and message, the i18n button labels, the confirm/cancel and footer actions, each
 * wizard step (title, next/back labels), and every field, option and field group.
 *
 * `MnModalService` runs it when a modal opens and `MnModalRef.update()` after each update, so a
 * builder can take keys (`labelKey: 'members.name'`) instead of pre-translated strings.
 * @param config The working config of a modal.
 * @param t Translates a key.
 * @returns The same config, filled in.
 */
export function resolveModalText<TConfig extends object>(config: TConfig, t: MnModalTranslate): TConfig {
  const c = config as unknown as BaseModalConfig<unknown> & FormContainer & {
    confirm?: object;
    cancel?: object;
    steps?: WizardStepConfig<unknown>[];
  };
  fillKeys(c, t);
  fillKeys(c.i18n, t);
  fillKeys(c.confirm, t);
  fillKeys(c.cancel, t);
  c.footerActions?.forEach((action) => fillKeys(action, t));
  fillForm(c, t);
  c.steps?.forEach((step) => {
    fillKeys(step, t);
    fillForm(step as FormContainer, t);
  });
  return config;
}
