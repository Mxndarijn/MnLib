import { ApplicationRef, Component, Input, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import {
  ActionStyle,
  CustomModalConfig,
  FormModalConfig,
  MnModalRef,
  mnField,
  ModalBuilder,
  ModalCloseReason,
  SelectFieldConfig,
} from 'mn-angular-lib/modal-core';
import { MnLanguageService } from 'mn-angular-lib/core';
import { firstValueFrom } from 'rxjs';
import { MnModalService } from './mn-modal.service';

describe('MnModalService', () => {
  let service: MnModalService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    service = TestBed.inject(MnModalService);
  });

  it('returns a ref straight away and mounts the shell once the modal components load', async () => {
    const ref = service.open(ModalBuilder.custom().title('Lazy').build());
    const closed = firstValueFrom(ref.afterClosed$);

    await service.preload();
    await Promise.resolve();

    expect(ref.component).toBeDefined();
    expect(document.querySelector('mn-modal-shell')).not.toBeNull();
    ref.dismiss(ModalCloseReason.CANCELLED);
    expect((await closed).reason).toBe(ModalCloseReason.CANCELLED);
  });

  it('lets update() add footer actions to a frozen built config without throwing', async () => {
    await service.preload();
    // ModalBuilder.build() returns a frozen config; MnModalRef.update() mutates the
    // config in place. open() must operate on a mutable copy, otherwise adding a
    // runtime key like footerActions throws "Object is not extensible".
    const config = ModalBuilder.custom().title('Frozen').build();
    expect(Object.isFrozen(config)).toBe(true);

    const ref = service.open(config);
    expect(() =>
      ref.update({ footerActions: [{ label: 'OK', style: ActionStyle.PRIMARY }] }),
    ).not.toThrow();

    const shell = ref.component as {
      config: {
        footerActions?: unknown[];
      };
    };
    expect(shell.config.footerActions?.length).toBe(1);
    // The caller's built config stays untouched (immutability guarantee).
    expect(
      (
        config as {
          footerActions?: unknown[];
        }
      ).footerActions,
    ).toBeUndefined();

    ref.close();
  });
});

/** A modal body declaring signal inputs, which v2's property assignment could not fill. */
@Component({
  selector: 'mn-test-signal-body',
  standalone: true,
  template: `<p class="signal-body">
    {{ greeting() }} {{ name() }} {{ modalRef() ? 'ref' : 'no-ref' }}
  </p>`,
})
class SignalBodyComponent {
  readonly greeting = input('Hello');
  readonly name = input.required<string>();
  readonly modalRef = input<MnModalRef<unknown>>();
}

/** A modal body with classic decorator inputs and a plain modalRef property. */
@Component({
  selector: 'mn-test-decorator-body',
  standalone: true,
  template: `<p class="decorator-body">{{ name }}</p>`,
})
class DecoratorBodyComponent {
  @Input()
  name = '';
  extra = '';
  modalRef?: MnModalRef<unknown>;
}

describe('MnModalService v3 text keys and inputs', () => {
  let service: MnModalService;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    service = TestBed.inject(MnModalService);
    TestBed.inject(MnLanguageService).registerTranslations('en', {
      t: {
        title: 'Translated title',
        name: 'Name',
        save: 'Save it',
        option: 'Option A',
        done: 'Done',
      },
    });
    await service.preload();
  });

  afterEach(() => document.querySelectorAll('mn-modal-shell').forEach((el) => el.remove()));

  /** Waits for the body host's deferred attach and a render. */
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.inject(ApplicationRef).tick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.inject(ApplicationRef).tick();
  }

  it('translates title, field, option and i18n keys when the modal opens', () => {
    const ref = service.open(
      ModalBuilder.form<{
        choice: string;
      }>()
        .titleKey('t.title')
        .i18n({ submitKey: 't.save' })
        .field(mnField.select('choice', 't.name', [{ value: 'a', labelKey: 't.option' }]))
        .build(),
    );
    const config = (
      ref.component as {
        config: FormModalConfig<{
          choice: string;
        }>;
      }
    ).config;
    expect(config.title).toBe('Translated title');
    expect(config.i18n?.submit).toBe('Save it');
    expect(config.fields[0].label).toBe('Name');
    expect((config.fields[0] as SelectFieldConfig).options[0].label).toBe('Option A');
    ref.close();
  });

  it('translates keys that arrive through update()', () => {
    const ref = service.open(ModalBuilder.custom().title('Plain').build());
    ref.update({ footerActions: [{ labelKey: 't.done' }] });
    const config = (
      ref.component as {
        config: CustomModalConfig;
      }
    ).config;
    expect(config.footerActions?.[0].label).toBe('Done');
    ref.close();
  });

  it('fills a body component signal inputs and modalRef through setInput', async () => {
    const ref = service.open(
      ModalBuilder.custom().component(SignalBodyComponent).inputs({ name: 'Ada' }).build(),
    );
    await settle();
    expect(document.querySelector('.signal-body')?.textContent?.trim()).toBe('Hello Ada ref');
    ref.close();
  });

  it('still fills @Input()s and plain properties', async () => {
    const ref = service.open(
      ModalBuilder.custom()
        .component(DecoratorBodyComponent)
        .inputs({ name: 'Grace', extra: 'x' })
        .build(),
    );
    await settle();
    expect(document.querySelector('.decorator-body')?.textContent?.trim()).toBe('Grace');
    ref.close();
  });
});
