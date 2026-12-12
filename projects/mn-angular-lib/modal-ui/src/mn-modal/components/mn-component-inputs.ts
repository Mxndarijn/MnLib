import {ComponentRef, reflectComponentType} from '@angular/core';

/**
 * Hands values to a dynamically created component. A name the component declares as an input,
 * a signal `input()` as much as an `@Input()`, goes through `ComponentRef.setInput`, which marks
 * an OnPush component for check and runs `ngOnChanges`. Any other name is assigned as a plain
 * property, as v2 did for everything.
 * @param ref The created component.
 * @param values Values by input (or property) name.
 */
export function setComponentInputs(ref: ComponentRef<unknown>, values: Record<string, unknown>): void {
  const declared = new Set(reflectComponentType(ref.componentType)?.inputs.map((i) => i.templateName) ?? []);
  for (const [name, value] of Object.entries(values)) {
    if (declared.has(name)) {
      ref.setInput(name, value);
    } else {
      (ref.instance as Record<string, unknown>)[name] = value;
    }
  }
}

/**
 * Gives a modal body its `MnModalRef`: through `setInput` when it declares a `modalRef` input,
 * otherwise as a plain `modalRef` property when it has one.
 * @param ref The created body component.
 * @param modalRef The modal's ref.
 */
export function setModalRef(ref: ComponentRef<unknown>, modalRef: unknown): void {
  const declares = reflectComponentType(ref.componentType)?.inputs.some((i) => i.templateName === 'modalRef');
  if (declares) {
    ref.setInput('modalRef', modalRef);
    return;
  }
  const instance = ref.instance as Record<string, unknown>;
  if (instance && 'modalRef' in instance) instance['modalRef'] = modalRef;
}
