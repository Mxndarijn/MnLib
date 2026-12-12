import { ModalBuilder } from './modal.builder';
import {
  BackdropMode,
  CloseMode,
  KeyboardMode,
  ModalIntent,
  ModalSize,
  TemplateRef,
  Type,
} from '../mn-modal.types';

describe('BaseModalBuilder (via FormModalBuilder)', () => {
  it('leaves options that were never set undefined, so the shell defaults apply', () => {
    const config = ModalBuilder.form().build();
    expect(config.title).toBeUndefined();
    expect(config.sizeWidth).toBeUndefined();
    expect(config.closeMode).toBeUndefined();
  });

  it('carries every chained option into the built config', () => {
    const component = {} as Type<unknown>;
    const template = {} as TemplateRef<unknown>;
    const config = ModalBuilder.form()
      .title('Chained')
      .sizeWidth(ModalSize.XL)
      .closeMode(CloseMode.GUARDED)
      .backdrop(BackdropMode.STATIC)
      .keyboard(KeyboardMode.DISABLED)
      .intent(ModalIntent.DANGER)
      .component(component)
      .template(template)
      .inputs({ key: 'value' })
      .build();
    expect(config).toEqual(
      expect.objectContaining({
        title: 'Chained',
        sizeWidth: ModalSize.XL,
        closeMode: CloseMode.GUARDED,
        backdrop: BackdropMode.STATIC,
        keyboard: KeyboardMode.DISABLED,
        intent: ModalIntent.DANGER,
        inputs: { key: 'value' },
      }),
    );
    expect(config.component).toBe(component);
    expect(config.template).toBe(template);
  });

  it('build() returns a frozen snapshot, a new object each time', () => {
    const builder = ModalBuilder.form().title('Test');
    const first = builder.build();
    const second = builder.build();
    expect(Object.isFrozen(first)).toBe(true);
    expect(() => ((first as Record<string, unknown>)['title'] = 'x')).toThrow();
    expect(first).not.toBe(second);
    expect(first).toEqual(second);
  });
});
