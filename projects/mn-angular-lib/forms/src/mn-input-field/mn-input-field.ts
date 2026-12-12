import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  InjectionToken,
  Input,
  OnChanges,
  OnInit,
  SimpleChanges,
} from '@angular/core';
import { CommonModule, NgClass } from '@angular/common';
import { MnErrorMessageData, MnInputFieldUIConfig, MnInputProps } from './mn-input-fieldTypes';
import {
  AbstractControl,
  FormsModule,
  NgControl,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { pickAdapter } from './mn-input-field-adapters';
import { mnInputFieldVariants } from './mn-input-fieldVariants';
import { MnErrorMessage } from '../mn-error-message/mn-error-message';
import { MnConfigService } from 'mn-angular-lib/core';
import { MN_INSTANCE_ID, MN_SECTION_PATH } from 'mn-angular-lib/core';
import { MnLanguageService } from 'mn-angular-lib/core';
import { skip } from 'rxjs';
import { MnKeyedMemo } from '../shared/keyed-memo';

export const MN_INPUT_FIELD_CONFIG = new InjectionToken<MnInputFieldUIConfig>(
  'MN_INPUT_FIELD_CONFIG',
);

/**
 * MnInputField Component
 *
 * A flexible, accessible input field component that implements Angular's ControlValueAccessor
 * and Validator interfaces. Supports multiple input types, custom validation messages,
 * and configurable error display (single or multiple errors).
 *
 * Features:
 * - Works with Angular Reactive Forms (FormControl, FormGroup)
 * - Supports standard and date/time input types
 * - Built-in error messages with internationalization support
 * - Custom error messages per field
 * - Priority-based error display or show all errors
 * - Full accessibility (ARIA attributes)
 * - Type-safe adapter pattern for different input types
 *
 * @example
 * ```typescript
 * <mn-input-field
 *   formControlName="email"
 *   [props]="{
 *     id: 'email',
 *     type: 'email',
 *     label: 'Email Address',
 *     size: 'md',
 *     borderRadius: 'md',
 *     errorMessages: { required: 'Email is required' }
 *   }"
 * ></mn-input-field>
 * ```
 */
@Component({
  selector: 'mn-lib-input-field',
  standalone: true,
  imports: [CommonModule, NgClass, MnErrorMessage, FormsModule],
  templateUrl: './mn-input-field.html',
  // The native `type="search"` clear affordance (the ✕) is a shadow pseudo-element, so it
  // can't take a Tailwind class — give it a pointer cursor here. Only search inputs render
  // this pseudo, so it needs no type qualifier.
  styles: [
    `
      input::-webkit-search-cancel-button {
        cursor: pointer;
      }
    `,
  ],
  host: {
    // Native inputs (notably `type="date"`) have a platform-specific intrinsic width.
    // Without an explicit host width the inline host collapses to that intrinsic size,
    // so the input's `w-full` (width:100%) resolves against a content-sized box and
    // fails to fill the parent on real mobile devices (desktop devtools hides this
    // because it still renders the control with the desktop engine). Give the host a
    // real width when fullWidth is requested so 100% has something to fill.
    '[style.display]': "props?.fullWidth ? 'block' : null",
    '[style.width]': "props?.fullWidth ? '100%' : null",
  },
})
export class MnInputField implements OnInit, OnChanges {
  ngControl = inject(NgControl, { optional: true, self: true });

  /** Resolved UI configuration for the input field */
  protected uiConfig: MnInputFieldUIConfig = {};

  private readonly el = inject(ElementRef);

  /** Configuration properties for the input field */
  @Input({ required: true }) props!: MnInputProps;

  private readonly configService = inject(MnConfigService);
  private readonly sectionPath = inject(MN_SECTION_PATH, { optional: true }) ?? [];
  private readonly explicitInstanceId = inject(MN_INSTANCE_ID, { optional: true });
  /** Marks the view when a locale change re-resolves the config (OnPush). */
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly lang = inject(MnLanguageService);
  private readonly destroyRef = inject(DestroyRef);

  /** Current raw string value of the input element */
  value: string | null = null;

  /** Whether the input is disabled */
  isDisabled = false;

  /** Callback function to notify Angular forms of value changes */
  private onChange: (val: unknown) => void = () => {};

  /** Callback function to notify Angular forms when input is touched/blurred */
  private onTouched: () => void = () => {};

  /**
   * Built-in default error messages in English.
   * These are used when useBuiltInErrorMessages is true (default).
   * Can be overridden per-field using props.errorMessages.
   */
  /** Remembers `errorMessages` while the errors and the message sources are unchanged. */
  private readonly errorMessagesMemo = new MnKeyedMemo<string[]>();

  private readonly builtInErrorMessages: Record<string, MnErrorMessageData> = {
    required: 'This field is required',
    email: 'Please enter a valid email address',
    minlength: (args) => `Minimum ${args.requiredLength} characters required`,
    maxlength: (args) => `Maximum ${args.requiredLength} characters allowed`,
    mnMin: (args) => `Date/time must be from ${args.min} onwards`,
    mnMax: (args) => `Date/time must be up to ${args.max}`,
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
   * Re-applies label/placeholder/aria from `props` when the parent replaces the
   * input object (language switch, kiosk search label, etc.). Without this the
   * field keeps the values copied into `uiConfig` at init.
   */
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['props'] && !changes['props'].firstChange && this.props) {
      this.resolveConfig();
      this.cdr.markForCheck();
    }
  }

  /**
   * Focuses the input element.
   */
  focus(): void {
    const input = this.el.nativeElement.querySelector('input');
    // `preventScroll` so autofocusing inside a popover (e.g. mn-dropdown's search) never
    // scrolls the input into view — a scroll would trip the host's scroll-to-close logic.
    if (input) input.focus({ preventScroll: true });
  }

  private resolveConfig() {
    const instanceId = this.explicitInstanceId || `mn-input-${this.props.id}`;
    this.uiConfig = this.configService.resolve<MnInputFieldUIConfig>(
      'mn-input-field',
      this.sectionPath,
      instanceId,
    );

    // Allow props to override uiConfig for label and placeholder
    if (this.props) {
      this.uiConfig = { ...this.uiConfig, label: this.props.label };
      this.uiConfig = { ...this.uiConfig, placeholder: this.props.placeholder };
      if (this.props.ariaLabel) {
        this.uiConfig = { ...this.uiConfig, ariaLabel: this.props.ariaLabel };
      }
    }
  }

  /**
   * Gets the appropriate adapter based on the input type.
   * Adapters handle type-specific formatting, parsing, and validation.
   */
  private get adapter() {
    return pickAdapter(this.props.type);
  }

  // ========== ControlValueAccessor Implementation ==========

  /**
   * Writes a new value to the input element (called by Angular Forms).
   * Formats the value using the type-specific adapter.
   *
   * @param val - The value to write (type depends on input type)
   */
  writeValue(val: unknown): void {
    this.value = this.withDecimals(this.adapter.format(val));
    // The forms API writes in from outside (setValue, reset, patch); nothing marks
    // this view for it.
    this.cdr.markForCheck();
  }

  /**
   * Registers a callback function to be called when the input value changes.
   *
   * @param fn - Callback function to notify Angular Forms of changes
   */
  registerOnChange(fn: (val: unknown) => void): void {
    this.onChange = fn;
  }

  /**
   * Registers a callback function to be called when the input is touched/blurred.
   *
   * @param fn - Callback function to notify Angular Forms of touch events
   */
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  /**
   * Sets the disabled state of the input element.
   *
   * @param isDisabled - Whether the input should be disabled
   */
  setDisabledState(isDisabled: boolean): void {
    this.isDisabled = isDisabled;
    // `control.disable()` / `.enable()` reaches us the same way `writeValue` does —
    // from the forms API, with no event behind it.
    this.cdr.markForCheck();
  }

  // ========== Event Handlers ==========

  /**
   * Handles input events from the input element.
   * Parses the raw string value and notifies Angular Forms.
   *
   * @param raw - Raw string value from the input element
   */
  handleInput(raw: string): void {
    let finalValue = raw;

    // Apply mask if available
    if (this.props.mask && typeof this.adapter.applyMask === 'function') {
      finalValue = this.adapter.applyMask(raw, this.props.mask);

      // Force-update the DOM input when the mask stripped characters,
      // because Angular won't re-render if this.value hasn't changed.
      if (finalValue !== raw) {
        const input = this.el.nativeElement.querySelector('input');
        if (input) input.value = finalValue;
      }
    }

    this.value = finalValue;
    this.onChange(this.adapter.parse(finalValue));
  }

  /**
   * Handles blur events from the input element.
   * Notifies Angular Forms that the input has been touched.
   */
  handleBlur(): void {
    const formatted = this.withDecimals(this.value);
    if (formatted !== this.value) {
      // Only the shown text changes: "90.5" and "90.50" are the same number for the control.
      this.value = formatted;
      this.cdr.markForCheck();
    }
    this.onTouched();
  }

  /**
   * Pads a number input's text to its fixed decimals (see the decimals prop). Anything that is
   * not a finite number, an empty field included, is left as it is.
   * @param text - The text the input shows.
   * @returns The text with the fixed decimals, or unchanged.
   */
  private withDecimals(text: unknown): string {
    const decimals = (this.props as { decimals?: number }).decimals;
    const shown = text == null ? '' : String(text);
    if (this.props.type !== 'number' || decimals == null || shown.trim() === '') return shown;
    const n = Number(shown);
    return Number.isFinite(n) ? n.toFixed(decimals) : shown;
  }

  // ========== Validator Implementation ==========

  /**
   * Validates the control using the type-specific adapter.
   * Called by Angular Forms during validation.
   *
   * @param control - The AbstractControl to validate
   * @returns ValidationErrors if invalid, null if valid
   */
  validate(control: AbstractControl): ValidationErrors | null {
    return this.adapter.validate(this.props, control, this.value);
  }

  // ========== Template Attribute Getters ==========

  /**
   * Gets all DOM attributes from the adapter.
   * These are input-type-specific attributes (min, max, step, inputmode).
   */
  get domAttrs() {
    return this.adapter.attrs(this.props);
  }

  /** Min attribute for date/time/number inputs */
  get minAttr() {
    return this.domAttrs.min ?? null;
  }

  /** Max attribute for date/time/number inputs */
  get maxAttr() {
    return this.domAttrs.max ?? null;
  }

  /** Step attribute for number/date/time inputs */
  get stepAttr() {
    return this.domAttrs.step ?? null;
  }

  /** Inputmode attribute for mobile keyboard optimization */
  get inputmodeAttr() {
    return this.domAttrs.inputmode ?? null;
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
    // If priority is specified, use the first matching error from the priority list
    if (this.props.errorPriority) {
      for (const key of this.props.errorPriority) {
        if (errors[key] !== undefined) {
          return key;
        }
      }
    }
    // Otherwise, use the first error key
    return Object.keys(errors)[0];
  }

  protected isRequired(): boolean {
    if (!this.control) return false;
    return this.control.hasValidator(Validators.required);
  }

  /**
   * Resolves a single error message for a specific error key.
   * Checks custom messages, built-in messages, and fallback in order.
   *
   * @param errorKey - The error key (e.g., 'required', 'email')
   * @param errors - All validation errors on the control
   * @returns The resolved error message string
   */
  private resolveErrorMessageForKey(errorKey: string, errors: ValidationErrors): string {
    const errorArgs = errors[errorKey];

    // Priority: custom (props) > config > built-in > fallback > default
    const customMsg = this.props.errorMessages?.[errorKey];
    const configMsg = this.uiConfig.errorMessages?.[errorKey];
    const useBuiltIn = this.props.useBuiltInErrorMessages !== false;
    const builtInMsg = useBuiltIn ? this.builtInErrorMessages[errorKey] : undefined;
    const fallbackMsg = this.props.defaultErrorMessage;

    const msgDef = customMsg ?? configMsg ?? builtInMsg ?? fallbackMsg ?? 'Invalid input';

    // If the message is a function, call it with error arguments
    if (typeof msgDef === 'function') {
      return msgDef(errorArgs, errors);
    }
    // Interpolate {{placeholder}} tokens with error arguments (e.g. {{requiredLength}})
    if (errorArgs && typeof errorArgs === 'object') {
      return msgDef.replace(/\{\{(\w+)}}/g, (_: string, key: string) =>
        errorArgs[key] !== undefined ? String(errorArgs[key]) : `{{${key}}}`,
      );
    }
    return msgDef;
  }

  /**
   * Gets all error messages for the current control state.
   * Returns an array of error messages (used when showAllErrors is true).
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
   * Uses errorPriority to determine which error to show (when showAllErrors is false).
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

  /** Resolved ID for the input element */
  get resolvedId(): string {
    return this.props.id;
  }

  /** Resolved name attribute for the input element */
  get resolvedName(): string | null {
    return this.props?.name ?? null;
  }

  /**
   * Computes the CSS classes from tailwind-variants based on the props.
   * Returns the variant classes for styling the input element.
   */
  get inputClasses(): string {
    return mnInputFieldVariants({
      size: this.props.size,
      borderRadius: this.props.borderRadius,
      shadow: this.props.shadow,
      fullWidth: this.props.fullWidth,
      hover: this.isDisabled ? false : this.props.hover,
      disabled: this.isDisabled,
    });
  }
}
