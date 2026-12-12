import {ValidatorFn, Validators} from '@angular/forms';
import {
  CheckboxFieldConfig,
  DateFieldConfig,
  DatetimeFieldConfig,
  FieldKind,
  FileFieldConfig,
  MnFieldKey,
  MultiSelectFieldConfig,
  NumberFieldConfig,
  PasswordFieldConfig,
  SelectFieldConfig,
  SelectOption,
  TextareaFieldConfig,
  TextFieldConfig,
} from '../mn-modal.types';

/** The settings a helper passes through, plus `required`. */
type FieldOptions<C> = Partial<Omit<C, 'kind' | 'key' | 'labelKey'>> & {
  /** Adds `Validators.required`. */
  required?: boolean;
};

/** Text-like settings: `min`/`max` are lengths, turned into validators. */
type TextOptions<C> = FieldOptions<C> & {
  /** Minimum length (`Validators.minLength`). */
  min?: number;
  /** Maximum length (`Validators.maxLength`). */
  max?: number;
};

/** How an enum value maps onto its translation key. */
type EnumOptions<C> = FieldOptions<C> & {
  /**
   * The key suffix for a value, appended to the key prefix. Defaults to the value itself;
   * `(v) => v.toLowerCase()` for keys such as `audience_everyone`.
   */
  keyOf?: (value: string) => string;
};

/**
 * Collects the validators a helper derives, then the caller's own.
 * @param required Whether to add `Validators.required`.
 * @param derived Validators from the helper's shorthand (`max`, `min`).
 * @param own The caller's `validators`.
 * @returns The validators, or undefined when there are none.
 */
function validators(required: boolean | undefined, derived: ValidatorFn[], own: ValidatorFn[] | undefined): ValidatorFn[] | undefined {
  const all = [...(required ? [Validators.required] : []), ...derived, ...(own ?? [])];
  return all.length ? all : undefined;
}

/**
 * Splits the shorthand off a text field's options.
 * @param options The helper options.
 * @returns The config settings and the validators.
 */
function textParts<C extends { validators?: ValidatorFn[] }>(options: TextOptions<C>): { rest: Partial<C>; validators?: ValidatorFn[] } {
  const {required, min, max, validators: own, ...rest} = options;
  const derived: ValidatorFn[] = [];
  if (min != null) derived.push(Validators.minLength(min));
  if (max != null) derived.push(Validators.maxLength(max));
  return {rest: rest as Partial<C>, validators: validators(required, derived, own)};
}

/**
 * The values of an enum, for both string and numeric enums (a numeric enum's reverse-mapped
 * names are left out).
 * @param enumObject The enum.
 * @returns Its values.
 */
function enumValues(enumObject: Record<string, string | number>): (string | number)[] {
  return Object.values(enumObject).filter((v) => typeof v === 'number' || typeof enumObject[v] !== 'number');
}

/**
 * Select options for every value of an enum, labelled by translation key.
 * @param enumObject The enum.
 * @param keyPrefix Prefix of every option's key, e.g. `'competitions.scoreFormats.'`.
 * @param keyOf Maps a value to the key suffix; defaults to the value.
 * @returns The options.
 */
export function enumOptions<TValue extends string | number>(
  enumObject: Record<string, TValue>,
  keyPrefix: string,
  keyOf: (value: string) => string = (v) => v,
): SelectOption<TValue>[] {
  return enumValues(enumObject as Record<string, string | number>).map((value) => ({
    value: value as TValue,
    labelKey: keyPrefix + keyOf(String(value)),
  }));
}

/**
 * Shorthands for the common modal form fields. Each takes the field key and the label's
 * translation key, plus the field's own settings, and turns `required` / `min` / `max` into
 * validators:
 *
 * ```ts
 * ModalBuilder.form<Model>()
 *   .titleKey('announcements.createTitle')
 *   .field(mnField.text('title', 'announcements.title', { required: true, max: 255 }))
 *   .field(mnField.enumSelect('audience', 'announcements.audience', Audience, 'announcements.audience_',
 *     { keyOf: (v) => v.toLowerCase() }))
 * ```
 *
 * Anything a helper does not cover stays a plain config object (`{ kind: FieldKind.…, labelKey }`).
 */
export const mnField = {
  /** A single-line text field. `min`/`max` are lengths. */
  text<TModel = unknown>(key: MnFieldKey<TModel>, labelKey: string, options: TextOptions<TextFieldConfig<TModel>> = {}): TextFieldConfig<TModel> {
    const {rest, validators} = textParts(options);
    return {...rest, kind: FieldKind.TEXT, key, labelKey, validators};
  },

  /** A multi-line text field. `min`/`max` are lengths. */
  textarea<TModel = unknown>(key: MnFieldKey<TModel>, labelKey: string, options: TextOptions<TextareaFieldConfig<TModel>> = {}): TextareaFieldConfig<TModel> {
    const {rest, validators} = textParts(options);
    return {...rest, kind: FieldKind.TEXTAREA, key, labelKey, validators};
  },

  /** A password field. `min`/`max` are lengths. */
  password<TModel = unknown>(key: MnFieldKey<TModel>, labelKey: string, options: TextOptions<PasswordFieldConfig<TModel>> = {}): PasswordFieldConfig<TModel> {
    const {rest, validators} = textParts(options);
    return {...rest, kind: FieldKind.PASSWORD, key, labelKey, validators};
  },

  /** A number field. `min`/`max` bound the input and are validated. */
  number<TModel = unknown>(key: MnFieldKey<TModel>, labelKey: string, options: FieldOptions<NumberFieldConfig<TModel>> = {}): NumberFieldConfig<TModel> {
    const {required, validators: own, ...rest} = options;
    const derived: ValidatorFn[] = [];
    if (rest.min != null) derived.push(Validators.min(rest.min));
    if (rest.max != null) derived.push(Validators.max(rest.max));
    return {...rest, kind: FieldKind.NUMBER, key, labelKey, validators: validators(required, derived, own)};
  },

  /** A checkbox. `required` means it must be ticked (`Validators.requiredTrue`). */
  checkbox<TModel = unknown>(key: MnFieldKey<TModel>, labelKey: string, options: FieldOptions<CheckboxFieldConfig<TModel>> = {}): CheckboxFieldConfig<TModel> {
    const {required, validators: own, ...rest} = options;
    return {...rest, kind: FieldKind.CHECKBOX, key, labelKey, validators: validators(false, required ? [Validators.requiredTrue] : [], own)};
  },

  /** A date field. */
  date<TModel = unknown>(key: MnFieldKey<TModel>, labelKey: string, options: FieldOptions<DateFieldConfig<TModel>> = {}): DateFieldConfig<TModel> {
    const {required, validators: own, ...rest} = options;
    return {...rest, kind: FieldKind.DATE, key, labelKey, validators: validators(required, [], own)};
  },

  /** A date, time or date-time field. */
  datetime<TModel = unknown>(key: MnFieldKey<TModel>, labelKey: string, options: FieldOptions<DatetimeFieldConfig<TModel>> = {}): DatetimeFieldConfig<TModel> {
    const {required, validators: own, ...rest} = options;
    return {...rest, kind: FieldKind.DATETIME, key, labelKey, validators: validators(required, [], own)};
  },

  /** A file field. */
  file<TModel = unknown>(key: MnFieldKey<TModel>, labelKey: string, options: FieldOptions<FileFieldConfig<TModel>> = {}): FileFieldConfig<TModel> {
    const {required, validators: own, ...rest} = options;
    return {...rest, kind: FieldKind.FILE, key, labelKey, validators: validators(required, [], own)};
  },

  /** A single select over the given options (their `labelKey`s are translated too). */
  select<TModel = unknown, TValue = unknown>(
    key: MnFieldKey<TModel>,
    labelKey: string,
    options: SelectOption<TValue>[],
    settings: FieldOptions<SelectFieldConfig<TModel, TValue>> = {},
  ): SelectFieldConfig<TModel, TValue> {
    const {required, validators: own, ...rest} = settings;
    return {...rest, kind: FieldKind.SELECT, key, labelKey, options, validators: validators(required, [], own)};
  },

  /** A multi-select over the given options. */
  multiSelect<TModel = unknown, TValue = unknown>(
    key: MnFieldKey<TModel>,
    labelKey: string,
    options: SelectOption<TValue>[],
    settings: FieldOptions<MultiSelectFieldConfig<TModel, TValue>> = {},
  ): MultiSelectFieldConfig<TModel, TValue> {
    const {required, validators: own, ...rest} = settings;
    return {...rest, kind: FieldKind.MULTI_SELECT, key, labelKey, options, validators: validators(required, [], own)};
  },

  /**
   * A single select over every value of an enum, each labelled `keyPrefix + value`.
   * @param key Field key.
   * @param labelKey Translation key of the label.
   * @param enumObject The enum.
   * @param keyPrefix Prefix of every option's translation key.
   * @param settings Field settings; `keyOf` maps a value to its key suffix.
   */
  enumSelect<TModel = unknown, TValue extends string | number = string>(
    key: MnFieldKey<TModel>,
    labelKey: string,
    enumObject: Record<string, TValue>,
    keyPrefix: string,
    settings: EnumOptions<SelectFieldConfig<TModel, TValue>> = {},
  ): SelectFieldConfig<TModel, TValue> {
    const {keyOf, ...rest} = settings;
    return mnField.select<TModel, TValue>(key, labelKey, enumOptions(enumObject, keyPrefix, keyOf), rest);
  },

  /** A multi-select over every value of an enum, as {@link enumSelect}. */
  enumMultiSelect<TModel = unknown, TValue extends string | number = string>(
    key: MnFieldKey<TModel>,
    labelKey: string,
    enumObject: Record<string, TValue>,
    keyPrefix: string,
    settings: EnumOptions<MultiSelectFieldConfig<TModel, TValue>> = {},
  ): MultiSelectFieldConfig<TModel, TValue> {
    const {keyOf, ...rest} = settings;
    return mnField.multiSelect<TModel, TValue>(key, labelKey, enumOptions(enumObject, keyPrefix, keyOf), rest);
  },
};
