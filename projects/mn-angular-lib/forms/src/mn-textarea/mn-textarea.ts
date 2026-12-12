import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  InjectionToken,
  Input,
  OnInit,
} from '@angular/core';
import { NgClass } from '@angular/common';
import {
  MnTextareaErrorMessageData,
  MnTextareaProps,
  MnTextareaUIConfig,
} from './mn-textareaTypes';
import { NgControl, ValidationErrors, Validators } from '@angular/forms';
import { mnTextareaVariants } from './mn-textareaVariants';
import { MnErrorMessage } from '../mn-error-message/mn-error-message';
import { MnConfigService } from 'mn-angular-lib/core';
import { MN_INSTANCE_ID, MN_SECTION_PATH } from 'mn-angular-lib/core';
import { MnLanguageService } from 'mn-angular-lib/core';
import { skip } from 'rxjs';
import { MnKeyedMemo } from '../shared/keyed-memo';

export const MN_TEXTAREA_CONFIG = new InjectionToken<MnTextareaUIConfig>('MN_TEXTAREA_CONFIG');

/**
 * MnTextarea Component
 *
 * A flexible, accessible textarea component that implements Angular's ControlValueAccessor
 * and Validator interfaces. Works similarly to MnInputField but uses a textarea element,
 * allowing users to set the height (rows), width (cols), and resize behavior.
 *
 * Features:
 * - Works with Angular Reactive Forms (FormControl, FormGroup)
 * - Configurable rows, cols, and resize behavior
 * - Built-in error messages with internationalization support
 * - Custom error messages per field
 * - Priority-based error display or show all errors
 * - Full accessibility (ARIA attributes)
 *
 * @example
 * ```typescript
 * <mn-textarea
 *   formControlName="description"
 *   [props]="{
 *     id: 'description',
 *     rows: 5,
 *     label: 'Description',
 *     size: 'md',
 *     borderRadius: 'md',
 *     resize: 'vertical',
 *     errorMessages: { required: 'Description is required' }
 *   }"
 * ></mn-textarea>
 * ```
 */
@Component({
  selector: 'mn-lib-textarea',
  standalone: true,
  imports: [NgClass, MnErrorMessage],
  templateUrl: './mn-textarea.html',
})
export class MnTextarea implements OnInit {
  ngControl = inject(NgControl, { optional: true, self: true });

  /** Resolved UI configuration for the textarea */
  protected uiConfig: MnTextareaUIConfig = {};

  private readonly el = inject(ElementRef);

  /** Configuration properties for the textarea */
  @Input({ required: true }) props!: MnTextareaProps;

  private readonly configService = inject(MnConfigService);
  private readonly sectionPath = inject(MN_SECTION_PATH, { optional: true }) ?? [];
  private readonly explicitInstanceId = inject(MN_INSTANCE_ID, { optional: true });
  /** Marks the view when a locale change re-resolves the config (OnPush). */
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly lang = inject(MnLanguageService);
  private readonly destroyRef = inject(DestroyRef);

  /** Current raw string value of the textarea element */
  value: string | null = null;

  /** Whether the textarea is disabled */
  isDisabled = false;

  /** Callback function to notify Angular forms of value changes */
  private onChange: (val: unknown) => void = () => {};

  /** Callback function to notify Angular forms when textarea is touched/blurred */
  private onTouched: () => void = () => {};

  /**
   * Built-in default error messages in English.
   * These are used when useBuiltInErrorMessages is true (default).
   * Can be overridden per-field using props.errorMessages.
   */
  /** Remembers `errorMessages` while the errors and the message sources are unchanged. */
  private readonly errorMessagesMemo = new MnKeyedMemo<string[]>();

  private readonly builtInErrorMessages: Record<string, MnTextareaErrorMessageData> = {
    required: 'This field is required',
    minlength: (args) => `Minimum ${args.requiredLength} characters required`,
    maxlength: (args) => `Maximum ${args.requiredLength} characters allowed`,
  };

  /**
   * Constructor - Registers this component as the ControlValueAccessor
   * for the injected NgControl (FormControl).
   *
   */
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

    if (this.props.autoFocus) {
      setTimeout(() => this.focus(), 0);
    }
  }

  /**
   * Focuses the textarea element.
   */
  focus(): void {
    const textarea = this.el.nativeElement.querySelector('textarea');
    if (textarea) textarea.focus();
  }

  private resolveConfig() {
    const instanceId = this.explicitInstanceId || `mn-textarea-${this.props.id}`;
    this.uiConfig = this.configService.resolve<MnTextareaUIConfig>(
      'mn-textarea',
      this.sectionPath,
      instanceId,
    );

    // Allow props to override uiConfig for label and placeholder
    if (this.props.label) {
      this.uiConfig = { ...this.uiConfig, label: this.props.label };
    }
    if (this.props.placeholder) {
      this.uiConfig = { ...this.uiConfig, placeholder: this.props.placeholder };
    }
  }

  // ========== ControlValueAccessor Implementation ==========

  /**
   * Writes a new value to the textarea element (called by Angular Forms).
   *
   * @param val - The value to write
   */
  writeValue(val: unknown): void {
    this.value = val != null ? String(val) : null;
    // The forms API writes in from outside (setValue, reset, patch); nothing marks
    // this view for it.
    this.cdr.markForCheck();
  }

  /**
   * Registers a callback function to be called when the textarea value changes.
   *
   * @param fn - Callback function to notify Angular Forms of changes
   */
  registerOnChange(fn: (val: unknown) => void): void {
    this.onChange = fn;
  }

  /**
   * Registers a callback function to be called when the textarea is touched/blurred.
   *
   * @param fn - Callback function to notify Angular Forms of touch events
   */
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  /**
   * Sets the disabled state of the textarea element.
   *
   * @param isDisabled - Whether the textarea should be disabled
   */
  setDisabledState(isDisabled: boolean): void {
    this.isDisabled = isDisabled;
    // `control.disable()` / `.enable()` reaches us the same way `writeValue` does —
    // from the forms API, with no event behind it.
    this.cdr.markForCheck();
  }

  // ========== Event Handlers ==========

  /**
   * Handles input events from the textarea element.
   * Notifies Angular Forms of the new value.
   *
   * @param raw - Raw string value from the textarea element
   */
  handleInput(raw: string): void {
    this.value = raw;
    this.onChange(raw);
  }

  /**
   * Handles blur events from the textarea element.
   * Notifies Angular Forms that the textarea has been touched.
   */
  handleBlur(): void {
    this.onTouched();
  }

  // ========== Error Handling ==========

  /**
   * Gets the FormControl instance from Angular Forms.
   * Returns null if no control is attached.
   */
  get control() {
    return this.ngControl?.control ?? null;
  }

  /**
   * Determines whether to show error messages.
   * Errors are shown when the control is invalid and has been touched or modified.
   */
  /**
   * Ids of the rendered error messages, space-separated, for `aria-describedby`. Mirrors the
   * `{id}-error` / `{id}-{index}-error` ids `mn-error-message` renders in single and show-all mode.
   */
  get errorDescribedBy(): string {
    return this.props.showAllErrors
      ? this.errorMessages.map((_, index) => `${this.resolvedId}-${index}-error`).join(' ')
      : `${this.resolvedId}-error`;
  }

  get showError(): boolean {
    const c = this.control;
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  /**
   * Picks the error key to display based on errorPriority.
   * Used when showAllErrors is false (default).
   *
   * @param errors - ValidationErrors object from the control
   * @returns The error key to display
   */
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

  /**
   * Resolves a single error message for a specific error key.
   *
   * @param errorKey - The error key (e.g., 'required', 'minlength')
   * @param errors - All validation errors on the control
   * @returns The resolved error message string
   */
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
    // Interpolate {{placeholder}} tokens with validation error args
    if (errorArgs && typeof errorArgs === 'object') {
      return msgDef.replace(/\{\{(\w+)}}/g, (_, key) => errorArgs[key] ?? _);
    }
    return msgDef;
  }

  /**
   * Gets all error messages for the current control state.
   *
   * @returns Array of error message strings
   */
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

  /**
   * Gets a single error message for the current control state.
   *
   * @returns Single error message string, or null if no errors
   */
  get errorMessage(): string | null {
    const errors = this.control?.errors;
    if (!errors) return null;

    const errorKey = this.pickErrorKey(errors);
    return this.resolveErrorMessageForKey(errorKey, errors);
  }

  // ========== Resolved Properties ==========

  /** Resolved ID for the textarea element */
  get resolvedId(): string {
    return this.props.id;
  }

  /** Resolved name attribute for the textarea element */
  get resolvedName(): string | null {
    return this.props?.name ?? null;
  }

  /**
   * Computes the CSS classes from tailwind-variants based on the props.
   * Returns the variant classes for styling the textarea element.
   */
  get textareaClasses(): string {
    return mnTextareaVariants({
      size: this.props.size,
      borderRadius: this.props.borderRadius,
      shadow: this.props.shadow,
      fullWidth: this.props.fullWidth,
      resize: this.props.resize,
    });
  }
}
