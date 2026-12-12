import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  EventEmitter,
  inject,
  InjectionToken,
  Input,
  OnChanges,
  OnInit,
  Output,
} from '@angular/core';
import { NgClass } from '@angular/common';
import {
  MnCheckboxErrorMessageData,
  MnCheckboxProps,
  MnCheckboxUIConfig,
} from './mn-checkboxTypes';
import { NgControl, ValidationErrors, Validators } from '@angular/forms';
import { mnCheckboxVariants, mnCheckboxWrapperVariants } from './mn-checkboxVariants';
import { MnErrorMessage } from '../mn-error-message/mn-error-message';
import { MnConfigService } from 'mn-angular-lib/core';
import { MN_INSTANCE_ID, MN_SECTION_PATH } from 'mn-angular-lib/core';
import { MnLanguageService } from 'mn-angular-lib/core';
import { skip } from 'rxjs';
import { MnKeyedMemo } from '../shared/keyed-memo';

export const MN_CHECKBOX_CONFIG = new InjectionToken<MnCheckboxUIConfig>('MN_CHECKBOX_CONFIG');

@Component({
  selector: 'mn-lib-checkbox',
  standalone: true,
  imports: [NgClass, MnErrorMessage],
  templateUrl: './mn-checkbox.html',
  styleUrl: './mn-checkbox.css',
})
export class MnCheckbox implements OnInit, OnChanges {
  ngControl = inject(NgControl, { optional: true, self: true });

  protected uiConfig: MnCheckboxUIConfig = {};

  @Input({ required: true }) props!: MnCheckboxProps;

  /** Direct checked binding for non-form usage */
  @Input() checked?: boolean;

  /** Emits when checked state changes (for non-form usage) */
  @Output() checkedChange = new EventEmitter<boolean>();

  private readonly configService = inject(MnConfigService);
  private readonly sectionPath = inject(MN_SECTION_PATH, { optional: true }) ?? [];
  private readonly explicitInstanceId = inject(MN_INSTANCE_ID, { optional: true });
  /** Marks the view when a locale change re-resolves the config (OnPush). */
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly lang = inject(MnLanguageService);
  private readonly destroyRef = inject(DestroyRef);

  value = false;
  isDisabled = false;

  private onChange: (val: unknown) => void = () => {};
  private onTouched: () => void = () => {};

  /** Remembers `errorMessages` while the errors and the message sources are unchanged. */
  private readonly errorMessagesMemo = new MnKeyedMemo<string[]>();

  private readonly builtInErrorMessages: Record<string, MnCheckboxErrorMessageData> = {
    required: 'This field is required',
  };

  constructor() {
    if (this.ngControl) this.ngControl.valueAccessor = this;
  }

  ngOnInit() {
    // `showError` reads the control's touched/dirty/invalid state straight off the form.
    // Those move from the forms API — `markAllAsTouched()` when the user tries to submit, a
    // programmatic `setErrors` — never through an event on this component, so under OnPush
    // the message would never appear. `events` covers value, status, touched and pristine.
    const formControl = this.ngControl?.control;
    if (formControl) {
      const stateSub = formControl.events.subscribe(() => this.cdr.markForCheck());
      this.destroyRef.onDestroy(() => stateSub.unsubscribe());
    }

    this.resolveConfig();

    const sub = this.lang.locale$.pipe(skip(1)).subscribe(() => {
      this.resolveConfig();
      // `resolveConfig` rewrites plain fields the template reads; under OnPush nothing else
      // marks this view for the locale change.
      this.cdr.markForCheck();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  private resolveConfig() {
    const instanceId = this.explicitInstanceId || `mn-checkbox-${this.props.id}`;
    this.uiConfig = this.configService.resolve<MnCheckboxUIConfig>(
      'mn-checkbox',
      this.sectionPath,
      instanceId,
    );

    if (this.props.label) {
      this.uiConfig = { ...this.uiConfig, label: this.props.label };
    }
    if (this.props.ariaLabel) {
      this.uiConfig = { ...this.uiConfig, ariaLabel: this.props.ariaLabel };
    }
  }

  // ========== ControlValueAccessor Implementation ==========

  writeValue(val: unknown): void {
    this.value = !!val;
    // The forms API writes in from outside (setValue, reset, patch); nothing marks
    // this view for it.
    this.cdr.markForCheck();
  }

  /** Sync value from checked input when not using forms */
  ngOnChanges(): void {
    if (this.checked !== undefined) {
      this.value = this.checked;
    }
    // Row tables rebuild `[props]` per row; re-resolve so ariaLabel/label stick (cVNWtAqj).
    this.resolveConfig();
  }

  registerOnChange(fn: (val: unknown) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.isDisabled = isDisabled;
    // `control.disable()` / `.enable()` reaches us the same way `writeValue` does —
    // from the forms API, with no event behind it.
    this.cdr.markForCheck();
  }

  // ========== Event Handlers ==========

  handleChange(checked: boolean): void {
    this.value = checked;
    this.onChange(checked);
    this.checkedChange.emit(checked);
  }

  handleBlur(): void {
    this.onTouched();
  }

  // ========== Error Handling ==========

  get control() {
    return this.ngControl?.control ?? null;
  }

  get showError(): boolean {
    const c = this.control;
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  private pickErrorKey(errors: ValidationErrors): string {
    if (this.props.errorPriority) {
      for (const key of this.props.errorPriority) {
        if (errors[key] !== undefined) {
          return key;
        }
      }
    }
    return Object.keys(errors)[0];
  }

  protected isRequired(): boolean {
    if (!this.control) return false;
    return this.control.hasValidator(Validators.required);
  }

  private resolveErrorMessageForKey(errorKey: string, errors: ValidationErrors): string {
    const errorArgs = errors[errorKey];
    const customMsg = this.props.errorMessages?.[errorKey];
    const configMsg = this.uiConfig.errorMessages?.[errorKey];
    const useBuiltIn = this.props.useBuiltInErrorMessages !== false;
    const builtInMsg = useBuiltIn ? this.builtInErrorMessages[errorKey] : undefined;
    const fallbackMsg = this.props.defaultErrorMessage;
    const msgDef = customMsg ?? configMsg ?? builtInMsg ?? fallbackMsg ?? 'Invalid input';

    if (typeof msgDef === 'function') {
      return msgDef(errorArgs, errors);
    }
    return msgDef;
  }

  get errorMessages(): string[] {
    // Memoised: the same array comes back while the control's errors and every message source
    // are unchanged, so the template's `@for` has nothing to redo on an unrelated check.
    const errors = this.control?.errors ?? null;
    return this.errorMessagesMemo.get(
      [
        errors,
        this.props.errorMessages,
        this.props.useBuiltInErrorMessages,
        this.props.defaultErrorMessage,
        this.uiConfig,
      ],
      () => (errors ? Object.keys(errors).map((key) => this.resolveErrorMessageForKey(key, errors)) : []),
    );
  }

  get errorMessage(): string | null {
    const errors = this.control?.errors;
    if (!errors) return null;
    const errorKey = this.pickErrorKey(errors);
    return this.resolveErrorMessageForKey(errorKey, errors);
  }

  // ========== Resolved Properties ==========

  get resolvedId(): string {
    return this.props.id;
  }

  get resolvedName(): string | null {
    return this.props?.name ?? null;
  }

  get checkboxClasses(): string {
    return mnCheckboxVariants({
      size: this.props.size,
      color: this.props.color,
      borderRadius: this.props.borderRadius,
    });
  }

  get wrapperClasses(): string {
    return mnCheckboxWrapperVariants({
      size: this.props.size,
      fullWidth: this.props.fullWidth,
      hover: this.props.hover,
    });
  }
}
