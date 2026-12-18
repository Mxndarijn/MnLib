import type { Mock } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import {
  FormModalConfig,
  MnFormBodyComponent,
  MnModalRef,
  MnWizardBodyComponent,
  WizardModalConfig,
  WizardResult,
} from 'mn-angular-lib';

/**
 * Test helpers for the modal integration specs: render a form or wizard body from a built config,
 * the way the modal shell feeds it, and drive it through its DOM like a user. Spec-only; nothing in
 * the library imports this file.
 */

/** A modal ref whose `close` and `dismiss` record what the body closed with. */
export type MockModalRef<T = unknown> = MnModalRef<T> & {
  /** Records the result the body completed with. */
  close: Mock;
  /** Records the reason the body dismissed with. */
  dismiss: Mock;
};

/** Creates a {@link MockModalRef}. */
export function createModalRef<T = unknown>(): MockModalRef<T> {
  return {
    close: vi.fn().mockName('close'),
    dismiss: vi.fn().mockName('dismiss'),
    update: vi.fn().mockName('update'),
    afterClosed$: { subscribe: () => {} },
  } as unknown as MockModalRef<T>;
}

/** Waits for the next animation frame. */
function frame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/** Collapses whitespace, so rendered text compares as a user reads it. */
function clean(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/** A rendered modal body, driven through its DOM. */
export class BodyHarness<T> {
  /**
   * @param fixture The rendered body.
   * @param modalRef The ref the body closes or dismisses.
   */
  constructor(
    readonly fixture: ComponentFixture<T>,
    readonly modalRef: MockModalRef,
  ) {}

  /** The body's root element. */
  get root(): HTMLElement {
    return this.fixture.nativeElement as HTMLElement;
  }

  /** Lets the view render and the body's deferred work (status emits, async handlers) land. */
  async settle(): Promise<void> {
    await this.fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await this.fixture.whenStable();
  }

  /** The body's rendered text, whitespace collapsed. */
  text(): string {
    return clean(this.root.textContent);
  }

  /**
   * The control a `<label for>` with this text names (the `*` of a required field ignored).
   * @param label The field label.
   */
  control<E extends HTMLElement = HTMLInputElement>(label: string): E {
    const match = Array.from(this.root.querySelectorAll<HTMLLabelElement>('label[for]')).find(
      (l) => clean(l.textContent).replace(/\s*\*$/, '') === label,
    );
    const control = match && this.root.querySelector<E>(`#${CSS.escape(match.htmlFor)}`);
    if (!control) {
      throw new Error(`No control labelled "${label}"`);
    }
    return control;
  }

  /**
   * Whether the field with this label is on screen (not hidden by its own or its group's
   * visibility condition).
   * @param label The field label.
   */
  isShown(label: string): boolean {
    return this.control<HTMLElement>(label).checkVisibility();
  }

  /**
   * Types into a field the way a user does.
   * @param label The field label.
   * @param value The text to type.
   */
  async type(label: string, value: string): Promise<void> {
    const input = this.control(label);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await this.settle();
  }

  /**
   * Opens a select by clicking its trigger and clicks the option with this text.
   * @param label The select's label.
   * @param option The option's text.
   */
  async choose(label: string, option: string): Promise<void> {
    const trigger = this.control<HTMLElement>(label);
    // The panel closes when its trigger leaves the viewport, so bring it on screen first.
    trigger.scrollIntoView({ block: 'center' });
    await frame();
    await frame();
    trigger.click();
    await this.settle();
    const listbox = document.getElementById(`${trigger.id}-listbox`);
    const match = Array.from(listbox?.querySelectorAll<HTMLElement>('[role="option"]') ?? []).find(
      (o) => clean(o.textContent) === option,
    );
    if (!match) {
      throw new Error(`No option "${option}" in "${label}"`);
    }
    match.click();
    await this.settle();
  }

  /** The text of every red error line the body shows. */
  errors(): string[] {
    return Array.from(this.root.querySelectorAll<HTMLElement>('.text-red-500'))
      .filter((e) => e.checkVisibility())
      .map((e) => clean(e.textContent))
      .filter((t) => t !== '' && t !== '*');
  }

  /**
   * The button whose text is `name`.
   * @param name The button's visible text.
   */
  button(name: string): HTMLButtonElement {
    const match = Array.from(this.root.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => clean(b.textContent) === name,
    );
    if (!match) {
      throw new Error(`No button "${name}"`);
    }
    return match;
  }

  /**
   * Clicks the button whose text is `name`, then settles.
   * @param name The button's visible text.
   */
  async click(name: string): Promise<void> {
    this.button(name).click();
    await this.settle();
  }
}

/** A rendered form body. */
export class FormHarness extends BodyHarness<MnFormBodyComponent> {
  /** The footer's submit button. */
  submitButton(): HTMLButtonElement {
    return this.root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  }

  /** Submits the form, as Enter in a field does (also when the submit button is disabled). */
  async submit(): Promise<void> {
    this.root.querySelector('form')!.dispatchEvent(new Event('submit'));
    await this.settle();
  }

  /** Presses the footer's Cancel button (it reacts on mousedown, ahead of a field's blur). */
  async cancel(): Promise<void> {
    this.button('Cancel').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await this.settle();
  }
}

/** A rendered wizard body. */
export class WizardHarness extends BodyHarness<MnWizardBodyComponent> {
  /** The step names in the progress bar, in order. */
  stepLabels(): string[] {
    return this.indicators().map((i) => clean(i.lastElementChild?.textContent));
  }

  /** The progress bar's step indicators. */
  indicators(): HTMLElement[] {
    return Array.from(
      this.root.querySelectorAll<HTMLElement>('.relative.flex.flex-col.items-center'),
    );
  }

  /** The title of the step on screen. */
  currentStep(): string {
    return Array.from(this.root.querySelectorAll<HTMLElement>('.flex-auto.overflow-y-auto h3'))
      .filter((h) => h.checkVisibility())
      .map((h) => clean(h.textContent))
      .join(',');
  }

  /** The footer's buttons: Back (or Close) first, Next or Complete last. */
  footerButtons(): HTMLButtonElement[] {
    return Array.from(this.root.querySelectorAll<HTMLButtonElement>('.border-t button'));
  }

  /** The footer's Next or Complete button. */
  primary(): HTMLButtonElement {
    const buttons = this.footerButtons();
    return buttons[buttons.length - 1];
  }

  /** Clicks Back (Close on the first step). */
  async back(): Promise<void> {
    this.footerButtons()[0].click();
    await this.settle();
  }

  /** Clicks Next. */
  async next(): Promise<void> {
    this.primary().click();
    await this.settle();
  }

  /**
   * Clicks Complete and waits for the completion to finish. The wizard first unwinds its history
   * entries and waits for the browser's popstate; `history.go` is stubbed by
   * {@link renderWizard}, so it falls back after 300 ms.
   */
  async complete(): Promise<void> {
    this.primary().click();
    await new Promise((resolve) => setTimeout(resolve, 350));
    await this.settle();
  }

  /**
   * Clicks a step in the progress bar.
   * @param title The step's title.
   */
  async jumpTo(title: string): Promise<void> {
    const indicator = this.indicators().find((i) => clean(i.lastElementChild?.textContent) === title);
    if (!indicator) {
      throw new Error(`No step "${title}" in the progress bar`);
    }
    indicator.click();
    await this.settle();
  }

  /** The result the wizard completed with (the argument of its `modalRef.close`). */
  closedWith(): WizardResult {
    return this.modalRef.close.mock.lastCall![0] as WizardResult;
  }
}

/**
 * Renders a form body for a config, as the modal shell feeds it.
 * @param config The built form config.
 */
export async function renderForm<TModel, TResult>(
  config: Readonly<FormModalConfig<TModel, TResult>>,
): Promise<FormHarness> {
  TestBed.configureTestingModule({ imports: [MnFormBodyComponent, HttpClientTestingModule] });
  const fixture = TestBed.createComponent(MnFormBodyComponent);
  const modalRef = createModalRef();
  fixture.componentRef.setInput('config', config as unknown as FormModalConfig<unknown>);
  fixture.componentRef.setInput('modalRef', modalRef);
  const harness = new FormHarness(fixture, modalRef);
  await harness.settle();
  return harness;
}

/**
 * Renders a wizard body for a config, as the modal shell feeds it. `history.go` and
 * `history.back` are stubbed: a destroyed wizard unwinds its entries with `go`, the Back button
 * pops one with `back`, and a real traversal's popstate can arrive after its spec ended and land
 * on the next spec's wizard, which reads it as browser Back past its first entry and dismisses.
 * Popstate itself is swallowed too: spec files run in iframes that share one session history,
 * so another file's real `history.back()` can fire one here mid-spec (seen in CI as a stray
 * dismiss on "Back only steps back"). No spec using this harness expects a popstate.
 * @param config The built wizard config.
 */
export async function renderWizard(config: Readonly<WizardModalConfig>): Promise<WizardHarness> {
  vi.spyOn(history, 'go').mockReturnValue(undefined);
  vi.spyOn(history, 'back').mockReturnValue(undefined);
  const swallow = (event: Event): void => event.stopImmediatePropagation();
  window.addEventListener('popstate', swallow, true);
  onTestFinished(() => window.removeEventListener('popstate', swallow, true));
  TestBed.configureTestingModule({ imports: [MnWizardBodyComponent, HttpClientTestingModule] });
  const fixture = TestBed.createComponent(MnWizardBodyComponent);
  const modalRef = createModalRef<WizardResult>();
  fixture.componentRef.setInput('config', config as WizardModalConfig);
  fixture.componentRef.setInput('modalRef', modalRef);
  const harness = new WizardHarness(fixture, modalRef as MockModalRef);
  await harness.settle();
  return harness;
}
