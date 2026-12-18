import type { Mock } from 'vitest';
import { Component, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import {
  MnModalRef,
  MnWizardBodyComponent,
  ModalKind,
  WizardFlowMode,
  WizardModalConfig,
  WizardResult,
} from 'mn-angular-lib';

/** Minimal step-body component used to assert input + modalRef wiring. */
@Component({
  selector: 'mn-lib-test-step-body',
  standalone: true,
  template: '<div class="test-step-body">{{ associationId }}</div>',
})
class TestStepBodyComponent {
  /** Arbitrary input, asserted to be populated from `bodyInputs`. */
  @Input()
  associationId?: string;

  /** Populated automatically by the custom-body host. */
  modalRef?: MnModalRef<unknown>;
}

function createMockModalRef(): MnModalRef<WizardResult> {
  return {
    close: vi.fn().mockName('close'),
    dismiss: vi.fn().mockName('dismiss'),
    afterClosed$: {
      subscribe: () => {},
    },
  } as unknown as MnModalRef<WizardResult>;
}

describe('MnWizardBodyComponent', () => {
  let fixture: ComponentFixture<MnWizardBodyComponent>;
  let modalRef: MnModalRef<WizardResult>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MnWizardBodyComponent, HttpClientTestingModule],
    }).compileComponents();
    // A destroyed wizard unwinds its entries with history.go; a real traversal
    // would land its popstate on the next spec's wizard.
    vi.spyOn(history, 'go').mockReturnValue(undefined);
  });

  /** Renders the wizard for a config, as the modal shell feeds it. */
  async function setup(config: WizardModalConfig): Promise<void> {
    fixture = TestBed.createComponent(MnWizardBodyComponent);
    modalRef = createMockModalRef();
    fixture.componentRef.setInput('config', config);
    fixture.componentRef.setInput('modalRef', modalRef);
    await settle();
  }

  /** Lets the view render and the wizard's async work (navigation, custom bodies) land. */
  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  /** The root element. */
  function root(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  /** The title of the step on screen. */
  function currentStep(): string {
    const wrappers = Array.from(
      root().querySelectorAll<HTMLElement>('.flex-auto.overflow-y-auto h3'),
    );
    const shown = wrappers.filter((h) => (h.parentElement as HTMLElement).style.display !== 'none');
    return shown.map((h) => h.textContent!.trim()).join(',');
  }

  /** The footer's buttons: Back first, Next / Complete last. */
  function footerButtons(): HTMLButtonElement[] {
    return Array.from(root().querySelectorAll<HTMLButtonElement>('.border-t button'));
  }

  /** Clicks the footer's Back (or Close) button. */
  async function back(): Promise<void> {
    footerButtons()[0].click();
    await settle();
  }

  /** The footer's Next or Complete button. */
  function primary(): HTMLButtonElement {
    const buttons = footerButtons();
    return buttons[buttons.length - 1];
  }

  /** Clicks Next or Complete. */
  async function next(): Promise<void> {
    primary().click();
    await settle();
  }

  /**
   * Clicks Complete and waits for the completion to finish. The wizard first unwinds its
   * history entries and waits for the browser's popstate; `history.go` is stubbed here, so it
   * falls back after 300 ms.
   */
  async function complete(): Promise<void> {
    primary().click();
    await new Promise((resolve) => setTimeout(resolve, 350));
    await settle();
  }

  /** Clicks a step in the progress bar (free flow). */
  async function jumpTo(index: number): Promise<void> {
    const steps = root().querySelectorAll<HTMLElement>('.relative.flex.flex-col.items-center');
    steps[index].click();
    await settle();
  }

  /** The shared step scroller. */
  function scroller(): HTMLElement {
    return root().querySelector<HTMLElement>('.flex-auto.overflow-y-auto')!;
  }

  it('renders a component-body step with its inputs and the modalRef', async () => {
    await setup({
      kind: ModalKind.WIZARD,
      steps: [
        {
          id: 'preview',
          title: 'Preview',
          body: TestStepBodyComponent,
          bodyInputs: { associationId: 'assoc-42' },
        },
      ],
    } as WizardModalConfig);

    const rendered = fixture.debugElement.query(By.directive(TestStepBodyComponent));
    expect(rendered).toBeTruthy();
    expect(root().querySelector('.test-step-body')!.textContent).toBe('assoc-42');
    expect((rendered.componentInstance as TestStepBodyComponent).modalRef).toBe(
      modalRef as unknown as MnModalRef<unknown>,
    );
  });

  it('renders a plain-string body as text, without a custom-body host', async () => {
    await setup({
      kind: ModalKind.WIZARD,
      steps: [{ id: 'intro', title: 'Intro', body: 'Just some text' }],
    } as WizardModalConfig);

    expect(root().textContent).toContain('Just some text');
    expect(root().querySelector('mn-custom-body-host')).toBeNull();
  });

  it('renders a form-field step as a form, without a custom-body host', async () => {
    await setup({
      kind: ModalKind.WIZARD,
      steps: [
        {
          id: 'form',
          title: 'Form',
          fields: [{ kind: 'text', key: 'name', label: 'Name' } as never],
        },
      ],
    } as WizardModalConfig);

    expect(root().querySelector('mn-form-body input')).not.toBeNull();
    expect(root().querySelector('mn-custom-body-host')).toBeNull();
  });

  /**
   * Every step renders into one shared scroll container (inactive steps are hidden,
   * not destroyed), so navigating used to drop the user halfway down the new step —
   * wherever the previous one happened to be scrolled to.
   */
  describe('step body scroll position', () => {
    /** A three-step FREE-flow wizard whose scroller is forced to overflow. */
    async function setupScrollable(): Promise<HTMLElement> {
      await setup({
        kind: ModalKind.WIZARD,
        flow: WizardFlowMode.FREE,
        steps: [
          { id: 'one', title: 'One', body: 'First step' },
          { id: 'two', title: 'Two', body: 'Second step' },
          { id: 'three', title: 'Three', body: 'Third step' },
        ],
      } as WizardModalConfig);

      const el = scroller();
      // The harness has no layout constraints, so give the scroller a real overflow.
      el.style.height = '50px';
      el.style.overflowY = 'auto';
      const filler = document.createElement('div');
      filler.style.height = '500px';
      el.appendChild(filler);
      return el;
    }

    it('scrolls back to the top when advancing to the next step', async () => {
      const el = await setupScrollable();
      el.scrollTop = 200;
      expect(el.scrollTop, 'harness must actually be scrollable').toBeGreaterThan(0);

      await next();

      expect(currentStep()).toBe('Two');
      expect(el.scrollTop).toBe(0);
    });

    it('scrolls back to the top when going back a step', async () => {
      const el = await setupScrollable();
      await next();
      el.scrollTop = 200;
      expect(el.scrollTop).toBeGreaterThan(0);

      await back();

      expect(currentStep()).toBe('One');
      expect(el.scrollTop).toBe(0);
    });

    it('scrolls back to the top when jumping straight to a step', async () => {
      const el = await setupScrollable();
      el.scrollTop = 200;

      await jumpTo(2);

      expect(currentStep()).toBe('Three');
      expect(el.scrollTop).toBe(0);
    });
  });

  describe('browser Back (em8TA5ZU)', () => {
    /** Gates leaving the first step, to exercise a refused Forward. */
    let allowExit = true;

    // Real history traversals still running (a spec that leaves history.go
    // unstubbed) land their late popstates before this block's wizard listens.
    beforeEach(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    /** The id the wizard under test tags its history entries with. */
    let ownId: unknown;

    /** A history entry of the wizard under test. */
    function entry(step: string, pos: number): Record<string, unknown> {
      return { mnWizard: step, mnWizardPos: pos, mnWizardId: ownId };
    }

    async function setupSteps(
      flow: WizardFlowMode,
      ids: string[],
      startStepId?: string,
    ): Promise<void> {
      allowExit = true;
      await setup({
        kind: ModalKind.WIZARD,
        flow,
        startStepId,
        steps: ids.map((id, i) => ({
          id,
          title: id,
          body: `Body ${id}`,
          guard: i === 0 ? { canExit: () => allowExit } : undefined,
        })),
      } as WizardModalConfig);
      ownId = history.state?.mnWizardId;
    }

    /** Lands the browser on `state` the way a real Back / Forward does, then settles. */
    async function popTo(state: Record<string, unknown>): Promise<void> {
      history.replaceState(state, '');
      window.dispatchEvent(new PopStateEvent('popstate'));
      await settle();
    }

    it('steps back on popstate instead of leaving the wizard on step 2', async () => {
      await setupSteps(WizardFlowMode.LINEAR, ['one', 'two']);
      await next();
      expect(currentStep()).toBe('two');

      await popTo(entry('one', 0));

      expect(currentStep()).toBe('one');
      expect(modalRef.dismiss).not.toHaveBeenCalled();
    });

    it('steps forward on popstate when the entry is further along', async () => {
      await setupSteps(WizardFlowMode.LINEAR, ['one', 'two']);
      await next();

      await popTo(entry('one', 0));
      expect(currentStep()).toBe('one');

      await popTo(entry('two', 1));

      expect(currentStep()).toBe('two');
      expect(modalRef.dismiss).not.toHaveBeenCalled();
    });

    it('refuses Forward, sending the browser back, when the step may not be left', async () => {
      await setupSteps(WizardFlowMode.LINEAR, ['one', 'two']);
      await next();
      await popTo(entry('one', 0));
      allowExit = false;
      const historyBack = vi.spyOn(history, 'back').mockReturnValue(undefined);

      await popTo(entry('two', 1));

      expect(currentStep()).toBe('one');
      expect(historyBack).toHaveBeenCalledTimes(1);
    });

    it('returns to the step jumped from, not the previous visible step (free flow)', async () => {
      await setupSteps(WizardFlowMode.FREE, ['one', 'two', 'three', 'four']);
      await jumpTo(3);
      expect(currentStep()).toBe('four');
      expect(history.state).toEqual(entry('four', 1));

      await popTo(entry('one', 0));

      expect(currentStep()).toBe('one');
      expect(modalRef.dismiss).not.toHaveBeenCalled();
    });

    it('re-points its only entry, not pops it, on UI Back from a later start step', async () => {
      await setupSteps(WizardFlowMode.FREE, ['one', 'two', 'three'], 'three');
      const historyBack = vi.spyOn(history, 'back').mockReturnValue(undefined);

      await back();

      expect(currentStep()).toBe('two');
      expect(historyBack).not.toHaveBeenCalled();
      expect(history.state).toEqual(entry('two', 0));
    });

    /** A one-step wizard whose completion handler is `handle`. */
    async function setupCompleting(handle: () => Promise<void | boolean>): Promise<void> {
      await setup({
        kind: ModalKind.WIZARD,
        steps: [{ id: 'only', title: 'Only', body: 'Only' }],
        onComplete: { handle },
      } as WizardModalConfig);
      ownId = history.state?.mnWizardId;
    }

    it('unwinds its history before the completion handler runs (no dead Back after a navigate)', async () => {
      const go = history.go as Mock;
      let goCallsWhenHandled = -1;
      await setupCompleting(async () => {
        goCallsWhenHandled = vi.mocked(go).mock.calls.length;
      });

      await complete();

      expect(go).toHaveBeenCalledTimes(1);

      expect(go).toHaveBeenCalledWith(-1);
      expect(goCallsWhenHandled).toBe(1);
      expect(modalRef.close).toHaveBeenCalled();
      // Already unwound: closing must not walk history a second time.
      fixture.destroy();
      expect(go).toHaveBeenCalledTimes(1);
    });

    it('pushes an entry again when the completion handler fails (wizard stays open)', async () => {
      await setupCompleting(async () => {
        throw new Error('save failed');
      });
      vi.spyOn(console, 'error').mockReturnValue(undefined);

      await complete();

      expect(modalRef.close).not.toHaveBeenCalled();
      expect(history.state).toEqual(entry('only', 0));
    });

    it('pushes an entry again when onComplete returns false (wizard stays open)', async () => {
      await setupCompleting(async () => false);

      await complete();

      expect(modalRef.close).not.toHaveBeenCalled();
      expect(history.state).toEqual(entry('only', 0));
    });

    it('dismisses the wizard on popstate at the first step (host page stays)', async () => {
      await setupSteps(WizardFlowMode.LINEAR, ['one', 'two']);
      expect(currentStep()).toBe('one');

      // Leaving the first wizard entry drops mnWizard from history.state.
      await popTo({ host: true });

      expect(modalRef.dismiss).toHaveBeenCalled();
    });

    it("does not walk history on destroy when the top entry is not the wizard's", async () => {
      await setupSteps(WizardFlowMode.LINEAR, ['one', 'two']);
      await next();
      history.pushState({ host: 'elsewhere' }, '');
      const go = history.go as Mock;

      fixture.destroy();

      expect(go).not.toHaveBeenCalled();
    });
  });

  describe('complete keep-open', () => {
    /** A one-step wizard completing through `handler`. */
    async function setupOneStep(handler: { handle: Mock }): Promise<void> {
      await setup({
        kind: ModalKind.WIZARD,
        steps: [{ id: 'one', title: 'One', body: 'First step' }],
        onComplete: handler,
      } as WizardModalConfig);
    }

    it('closes when onComplete returns void', async () => {
      const handler = { handle: vi.fn().mockName('handle').mockResolvedValue(undefined) };
      await setupOneStep(handler);

      await complete();

      expect(handler.handle).toHaveBeenCalled();
      expect(modalRef.close).toHaveBeenCalled();
    });

    it('keeps the wizard open and Complete usable when onComplete returns false', async () => {
      const handler = { handle: vi.fn().mockName('handle').mockResolvedValue(false) };
      await setupOneStep(handler);

      await complete();

      expect(handler.handle).toHaveBeenCalled();
      expect(modalRef.close).not.toHaveBeenCalled();
      expect(primary().disabled).toBe(false);
    });

    it('keeps the wizard open and Complete usable when onComplete throws', async () => {
      const handler = {
        handle: vi
          .fn()
          .mockName('handle')
          .mockImplementation(() => Promise.reject(new Error('rejected'))),
      };
      await setupOneStep(handler);
      vi.spyOn(console, 'error').mockReturnValue(undefined);

      await complete();

      expect(handler.handle).toHaveBeenCalled();
      expect(modalRef.close).not.toHaveBeenCalled();
      expect(primary().disabled).toBe(false);
    });
  });

  describe('formValidators errors', () => {
    async function setupWithFormValidator(): Promise<void> {
      await setup({
        kind: ModalKind.WIZARD,
        steps: [
          {
            id: 'one',
            title: 'One',
            fields: [{ kind: 'text', key: 'name', label: 'Name' } as never],
            formValidators: [
              (value: Record<string, unknown>) =>
                value['name'] === 'bad' ? { name: 'Name is not allowed' } : null,
            ],
          },
          { id: 'two', title: 'Two', body: 'Second step' },
        ],
      } as unknown as WizardModalConfig);
    }

    /** Types into the step's name field. */
    async function typeName(value: string): Promise<void> {
      const input = root().querySelector<HTMLInputElement>('mn-form-body input')!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await settle();
    }

    it('blocks Next and shows the error while formValidators report errors', async () => {
      await setupWithFormValidator();
      await typeName('bad');

      expect(root().textContent).toContain('Name is not allowed');
      expect(primary().disabled).toBe(true);

      await next();

      expect(currentStep()).toBe('One');
    });

    it('advances once the formValidators error is cleared', async () => {
      await setupWithFormValidator();
      await typeName('bad');
      await typeName('good');

      expect(root().textContent).not.toContain('Name is not allowed');

      await next();

      expect(currentStep()).toBe('Two');
    });
  });
});
