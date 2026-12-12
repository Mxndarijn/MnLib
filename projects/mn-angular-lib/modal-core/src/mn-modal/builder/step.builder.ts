import {
  FormFieldConfig,
  FormFieldGroup,
  FormValidator,
  ModalInputMap,
  ModalStepId,
  StepBodyConfig,
  StepGuard,
  StepState,
  StepValidator,
  WizardStepConfig,
} from '../mn-modal.types';
import {ChainableGroupBuilder, FormLayoutBuilder} from './form-layout.builder';
import {ValidatorFn} from '@angular/forms';

export class StepBuilder<TModel = unknown> {
  private config: WizardStepConfig<TModel>;
  private layoutBuilder: FormLayoutBuilder<TModel, this>;

  constructor(id: string, title: string) {
    this.config = {
      id,
      title,
      fields: [],
      state: StepState.PENDING,
    };
    this.layoutBuilder = new FormLayoutBuilder(this.config, this);
  }

  /**
   * Set the step body. Accepts plain text, a component, or a template.
   * @param body The step body content (string, component `Type`, or `TemplateRef`).
   * @param inputs Optional inputs for a component/template body (ignored for text).
   */
  body(body: StepBodyConfig, inputs?: ModalInputMap): this {
    this.config.body = body;
    if (inputs !== undefined) {
      this.config.bodyInputs = inputs;
    }
    return this;
  }

  /** Sets the step title by translation key; translated when the modal opens. */
  titleKey(key: string): this {
    this.config.titleKey = key;
    return this;
  }

  /** Sets the 'Next' label by translation key. */
  nextLabelKey(key: string): this {
    this.config.nextLabelKey = key;
    return this;
  }

  /** Sets the 'Back' label by translation key. */
  backLabelKey(key: string): this {
    this.config.backLabelKey = key;
    return this;
  }

  state(state: StepState): this {
    this.config.state = state;
    return this;
  }

  guard(guard: StepGuard): this {
    this.config.guard = guard;
    return this;
  }

  validators(validators: StepValidator[]): this {
    this.config.validators = validators;
    return this;
  }

  field(field: FormFieldConfig<TModel>): this {
    return this.layoutBuilder.field(field);
  }

  row(columns = 2): this {
    return this.layoutBuilder.row(columns);
  }

  addToRow(field: FormFieldConfig<TModel>, span = 1): this {
    return this.layoutBuilder.addToRow(field, span);
  }

  addRow(
    columns: number,
    buildFn: (row: { add: (field: FormFieldConfig<TModel>, span?: number) => void }) => void
  ): this {
    return this.layoutBuilder.addRow(columns, buildFn);
  }

  fieldGroup(group: FormFieldGroup<TModel>): this;
  fieldGroup(title: string, buildFn: (group: ChainableGroupBuilder<TModel>) => void): this;
  fieldGroup(title: string, description: string, buildFn: (group: ChainableGroupBuilder<TModel>) => void): this;
  fieldGroup(
    arg1: string | FormFieldGroup<TModel>,
    arg2?: string | ((group: ChainableGroupBuilder<TModel>) => void),
    arg3?: (group: ChainableGroupBuilder<TModel>) => void
  ): this {
    if (typeof arg1 !== 'string') {
      return this.layoutBuilder.fieldGroup(arg1);
    }
    if (typeof arg2 === 'string') {
      return this.layoutBuilder.fieldGroup(arg1, arg2, arg3!);
    }
    return this.layoutBuilder.fieldGroup(arg1, arg2!);
  }

  formValidators(validators: FormValidator<TModel>[]): this {
    return this.layoutBuilder.formValidators(validators);
  }

  groupValidators(validators: ValidatorFn[]): this {
    return this.layoutBuilder.groupValidators(validators);
  }

  initialValue(value: Partial<TModel>): this {
    return this.layoutBuilder.initialValue(value);
  }

  visible(
    condition: (aggregatedData: Record<ModalStepId, Record<string, unknown>>) => boolean
  ): this {
    this.config.visible = condition;
    return this;
  }

  nextLabel(label: string): this {
    this.config.nextLabel = label;
    return this;
  }

  backLabel(label: string): this {
    this.config.backLabel = label;
    return this;
  }

  hideBack(hide = true): this {
    this.config.hideBack = hide;
    return this;
  }

  build(): WizardStepConfig<TModel> {
    this.layoutBuilder.flushCurrentRow();
    return this.config;
  }
}
