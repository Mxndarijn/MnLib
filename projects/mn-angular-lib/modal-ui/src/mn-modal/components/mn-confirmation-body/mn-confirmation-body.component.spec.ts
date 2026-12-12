import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { Validators } from '@angular/forms';
import { LucideDynamicIcon, LucideHeart, LucideIconData, LucideTrash2 } from '@lucide/angular';
import {
  ActionStyle,
  ConfirmationModalConfig,
  ConfirmationTone,
  FieldKind,
  MN_MODAL_ACTION_ICONS,
  MnConfirmationBodyComponent,
  MnModalRef,
  ModalCloseReason,
  ModalKind,
} from 'mn-angular-lib';

/** Renders one icon on its own, to compare an action button's icon against. */
@Component({
  standalone: true,
  imports: [LucideDynamicIcon],
  template: '<svg [lucideIcon]="icon()"></svg>',
})
class IconReferenceComponent {
  /** The icon to draw. */
  readonly icon = signal<LucideIconData>(MN_MODAL_ACTION_ICONS.confirm);
}

function createMockModalRef(): MnModalRef<boolean> {
  return {
    close: vi.fn().mockName('close'),
    dismiss: vi.fn().mockName('dismiss'),
    afterClosed$: { subscribe: () => {} },
  } as unknown as MnModalRef<boolean>;
}

describe('MnConfirmationBodyComponent', () => {
  let fixture: ComponentFixture<MnConfirmationBodyComponent<boolean>>;
  let mockModalRef: MnModalRef<boolean>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MnConfirmationBodyComponent, HttpClientTestingModule, IconReferenceComponent],
    }).compileComponents();
  });

  /** Renders the body for a confirmation config, as the modal shell feeds it. */
  async function setup(config: Partial<ConfirmationModalConfig> = {}): Promise<void> {
    fixture = TestBed.createComponent(MnConfirmationBodyComponent) as unknown as ComponentFixture<
      MnConfirmationBodyComponent<boolean>
    >;
    mockModalRef = createMockModalRef();
    fixture.componentRef.setInput('config', {
      kind: ModalKind.CONFIRMATION,
      message: 'Are you sure?',
      ...config,
    } as ConfirmationModalConfig);
    fixture.componentRef.setInput('modalRef', mockModalRef);
    await fixture.whenStable();
  }

  /** The rendered text, whitespace collapsed. */
  function text(): string {
    return (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ').trim();
  }

  /** The action buttons: cancel first, confirm last. */
  function cancelButton(): HTMLButtonElement {
    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
      'button[mnButton]',
    );
    return buttons[buttons.length - 2];
  }

  /** The confirm button. */
  function confirmButton(): HTMLButtonElement {
    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
      'button[mnButton]',
    );
    return buttons[buttons.length - 1];
  }

  /** Lets a click's async handler and the following render settle. */
  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  /** The markup a given icon renders as on its own. */
  function iconMarkup(icon: LucideIconData): string {
    const ref = TestBed.createComponent(IconReferenceComponent);
    ref.componentInstance.icon.set(icon);
    ref.detectChanges();
    const markup = (ref.nativeElement as HTMLElement).querySelector('svg')!.innerHTML;
    ref.destroy();
    return markup;
  }

  /** The markup of a button's leading icon, or null without one. */
  function buttonIcon(button: HTMLButtonElement): string | null {
    return button.querySelector('svg')?.innerHTML ?? null;
  }

  it('displays the message', async () => {
    await setup({ message: 'Delete this item?' });
    expect(text()).toContain('Delete this item?');
  });

  it('closes with true on confirm', async () => {
    await setup();
    confirmButton().click();
    await settle();
    expect(mockModalRef.close).toHaveBeenCalledWith(true);
  });

  it('dismisses as CANCELLED on cancel', async () => {
    await setup();
    cancelButton().click();
    expect(mockModalRef.dismiss).toHaveBeenCalledWith(ModalCloseReason.CANCELLED);
  });

  it('dismisses with the configured cancel reason', async () => {
    await setup({ cancel: { label: 'Nope', reason: ModalCloseReason.DISMISSED } });
    cancelButton().click();
    expect(mockModalRef.dismiss).toHaveBeenCalledWith(ModalCloseReason.DISMISSED);
  });

  it('runs the confirm handler with the result before closing', async () => {
    const handler = { handle: vi.fn().mockName('handle').mockResolvedValue(undefined) };
    await setup({ confirm: { label: 'Yes', handler } });

    confirmButton().click();
    await settle();

    expect(handler.handle).toHaveBeenCalledWith(true);
    expect(mockModalRef.close).toHaveBeenCalledWith(true);
  });

  it('keeps the dialog open and re-enables confirm when the handler returns false', async () => {
    const handler = { handle: vi.fn().mockName('handle').mockResolvedValue(false) };
    await setup({ confirm: { label: 'Yes', handler } });

    confirmButton().click();
    await settle();

    expect(handler.handle).toHaveBeenCalledWith(true);
    expect(mockModalRef.close).not.toHaveBeenCalled();
    expect(confirmButton().disabled).toBe(false);

    handler.handle.mockResolvedValue(undefined);
    confirmButton().click();
    await settle();
    expect(handler.handle).toHaveBeenCalledTimes(2);
    expect(mockModalRef.close).toHaveBeenCalledWith(true);
  });

  it('unlocks and rethrows when the handler throws', async () => {
    const handler = {
      handle: vi
        .fn()
        .mockName('handle')
        .mockImplementation(() => Promise.reject(new Error('rejected'))),
    };
    await setup({ confirm: { label: 'Yes', handler } });

    // The rejection is the caller's to see, so it comes back from confirm() itself.
    await expect(fixture.componentInstance.confirm()).rejects.toThrowError('rejected');
    await settle();
    expect(mockModalRef.close).not.toHaveBeenCalled();
    expect(confirmButton().disabled).toBe(false);
  });

  it('ignores a second confirm while the handler is in flight (oYcJjCHT / lTsL0JFj)', async () => {
    let release!: () => void;
    const handler = {
      handle: vi
        .fn()
        .mockName('handle')
        .mockReturnValue(
          new Promise<void>((resolve) => {
            release = resolve;
          }),
        ),
    };
    await setup({ confirm: { label: 'Remove', handler } });

    confirmButton().click();
    await settle();
    expect(confirmButton().disabled).toBe(true);
    // A double click that slips through before the disabled state paints.
    void fixture.componentInstance.confirm();
    expect(handler.handle).toHaveBeenCalledTimes(1);

    release();
    await settle();
    expect(mockModalRef.close).toHaveBeenCalledTimes(1);
  });

  it('labels the actions from the config, falling back to Confirm and Cancel', async () => {
    await setup({ confirm: { label: 'Delete' }, cancel: { label: 'Keep' } });
    expect(confirmButton().textContent!.trim()).toBe('Delete');
    expect(cancelButton().textContent!.trim()).toBe('Keep');

    await setup();
    expect(confirmButton().textContent!.trim()).toBe('Confirm');
    expect(cancelButton().textContent!.trim()).toBe('Cancel');
  });

  it('marks the tone on the body and shows a warning icon only for warning and danger', async () => {
    const root = (): HTMLElement =>
      (fixture.nativeElement as HTMLElement).firstElementChild as HTMLElement;

    await setup({ tone: ConfirmationTone.DANGER });
    expect(root().classList).toContain('tone-danger');
    expect(root().querySelector('.bg-red-100')).not.toBeNull();

    await setup({ tone: ConfirmationTone.WARNING });
    expect(root().classList).toContain('tone-warning');
    expect(root().querySelector('.bg-amber-100')).not.toBeNull();

    await setup({ tone: ConfirmationTone.DEFAULT });
    expect(root().classList).toContain('tone-default');
    expect(root().querySelector('.rounded-full')).toBeNull();
  });

  it('colours the actions by their style', async () => {
    await setup();
    expect(confirmButton().classList).toContain('bg-primary'); // PRIMARY: filled primary
    expect(cancelButton().classList).toContain('border-secondary'); // SECONDARY: outlined

    await setup({
      confirm: { label: 'Delete', style: ActionStyle.DANGER },
      cancel: { label: 'Back', style: ActionStyle.GHOST },
    });
    expect(confirmButton().classList).toContain('bg-error'); // DANGER: filled error
    expect(cancelButton().classList).toContain('text-secondary'); // GHOST: text only
    expect(cancelButton().classList).not.toContain('border-secondary');
  });

  it('disables confirm until the hybrid form is valid', async () => {
    await setup({
      fields: [
        {
          kind: FieldKind.TEXT,
          key: 'reason',
          label: 'Reason',
          validators: [Validators.required],
        },
      ],
    });
    await settle();
    expect(confirmButton().disabled).toBe(true);

    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      'mn-form-body input',
    )!;
    input.value = 'Some reason';
    input.dispatchEvent(new Event('input'));
    await settle();

    expect(confirmButton().disabled).toBe(false);

    confirmButton().click();
    await settle();
    expect(mockModalRef.close).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'Some reason' }) as never,
    );
  });

  it('enables confirm immediately when there are no fields', async () => {
    await setup({ message: 'Just a message' });
    expect(confirmButton().disabled).toBe(false);
  });

  describe('action icons', () => {
    it('defaults the confirm icon to check and the cancel icon to cross', async () => {
      await setup();
      expect(buttonIcon(confirmButton())).toBe(iconMarkup(MN_MODAL_ACTION_ICONS.confirm));
      expect(buttonIcon(cancelButton())).toBe(iconMarkup(MN_MODAL_ACTION_ICONS.cancel));
    });

    it('uses the trash icon for a DANGER-styled confirm button', async () => {
      await setup({ confirm: { label: 'Delete', style: ActionStyle.DANGER } });
      expect(buttonIcon(confirmButton())).toBe(iconMarkup(MN_MODAL_ACTION_ICONS.danger));
    });

    it('lets a per-action icon override the default', async () => {
      await setup({
        confirm: { label: 'Yes', icon: LucideHeart.icon },
        cancel: { label: 'No', icon: LucideTrash2.icon },
      });
      expect(buttonIcon(confirmButton())).toBe(iconMarkup(LucideHeart.icon));
      expect(buttonIcon(cancelButton())).toBe(iconMarkup(LucideTrash2.icon));
    });

    it('renders no icons when showActionIcons is false', async () => {
      await setup({ showActionIcons: false });
      expect(buttonIcon(confirmButton())).toBeNull();
      expect(buttonIcon(cancelButton())).toBeNull();
    });
  });
});
