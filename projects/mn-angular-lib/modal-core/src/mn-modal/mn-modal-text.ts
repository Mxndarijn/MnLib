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
 * Every text a modal config, step, field, option, group or action can carry a translation key
 * for. Only these are filled: a property that merely ends in `Key` (a `valueKey`, a `storageKey`)
 * is data, not a text, and must never be overwritten with a translation.
 */
const TEXT_PROPS: readonly string[] = [
  // Modal, step, group, field and action texts.
  'title', 'subtitle', 'description', 'message', 'label', 'placeholder',
  'nextLabel', 'backLabel', 'searchPlaceholder', 'collapsePlaceholder', 'allSelectedPlaceholder',
  'unit', 'dropzoneHint', 'dropActiveHint', 'replaceLabel', 'removeLabel',
  // `i18n` button and UI labels (ModalI18nLabels).
  'submit', 'cancel', 'next', 'back', 'close', 'complete', 'submitting', 'completing', 'loading',
  'selectPlaceholder', 'fileUploadPrompt', 'confirm',
];

/**
 * Fills each known text beside its `…Key` on one object: `labelKey` → `label`, `titleKey` →
 * `title`, and so on (see {@link TEXT_PROPS}). The key always wins over a literal, so a config
 * opened again after a locale change is translated afresh.
 * @param target The object to fill in place.
 * @param t Translates a key.
 */
function fillKeys(target: object | undefined | null, t: MnModalTranslate): void {
  if (!target) return;
  const record = target as Record<string, unknown>;
  for (const prop of TEXT_PROPS) {
    const key = record[`${prop}Key`];
    if (typeof key === 'string' && key) record[prop] = t(key);
  }
}

/**
 * Copies a field and its options, the parts {@link fillField} writes into.
 * @param field The caller's field.
 * @returns A copy that is safe to fill.
 */
function copyField<F extends FormFieldConfig<unknown>>(field: F): F {
  const options = (field as { options?: unknown }).options;
  return {
    ...field,
    ...(Array.isArray(options) ? {options: options.map((option: object) => ({...option}))} : {}),
  };
}

/**
 * Copies the form parts of a config or step (fields, rows, groups) one object deep each.
 * @param container The caller's config or step.
 * @returns The copied parts, to spread over the container's own copy.
 */
function copyForm(container: FormContainer): FormContainer {
  const copyRows = (rows: FormRow<unknown>[] | undefined): FormRow<unknown>[] | undefined =>
    rows?.map((row) => ({...row, fields: row.fields.map((cell) => ({...cell, field: copyField(cell.field)}))}));
  const parts: FormContainer = {};
  if (container.fields) parts.fields = container.fields.map(copyField);
  if (container.rows) parts.rows = copyRows(container.rows);
  if (container.fieldGroups) {
    parts.fieldGroups = container.fieldGroups.map((group) => ({
      ...group,
      fields: group.fields.map(copyField),
      ...(group.rows ? {rows: copyRows(group.rows)} : {}),
    }));
  }
  return parts;
}

/**
 * Copies every object of a modal config that {@link resolveModalText} writes into: the config
 * itself, its i18n, confirm/cancel and footer actions, steps, fields, rows, groups and options.
 * Everything else (callbacks, data sources, validators) is shared, not cloned.
 *
 * `MnModalService` runs it on the config a modal opens with and on each `update()`, so filling
 * in the translations never writes into the caller's objects: a field or option constant that
 * several modals share stays as the caller wrote it.
 * @param config The caller's config, or a partial one passed to `update()`.
 * @returns The copy.
 */
export function copyModalTextTargets<TConfig extends object>(config: TConfig): TConfig {
  const c = config as unknown as BaseModalConfig<unknown> & FormContainer & {
    confirm?: object;
    cancel?: object;
    steps?: WizardStepConfig<unknown>[];
  };
  const copy: Record<string, unknown> = {...c, ...copyForm(c)};
  if (c.i18n) copy['i18n'] = {...c.i18n};
  if (c.confirm) copy['confirm'] = {...c.confirm};
  if (c.cancel) copy['cancel'] = {...c.cancel};
  if (c.footerActions) copy['footerActions'] = c.footerActions.map((action) => ({...action}));
  if (c.steps) copy['steps'] = c.steps.map((step) => ({...step, ...copyForm(step as FormContainer)}));
  return copy as TConfig;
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
