import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Validators } from '@angular/forms';
import {
  FieldKind,
  FormFieldConfig,
  FormFieldGroup,
  FormModalConfig,
  MnFormBodyComponent,
  MnModalRef,
  ModalKind,
} from 'mn-angular-lib';
import { HttpClientTestingModule } from '@angular/common/http/testing';

type Config = FormModalConfig<Record<string, unknown>, Record<string, unknown>>;

function createMockModalRef(): MnModalRef<unknown> {
  return {
    close: vi.fn().mockName('close'),
    dismiss: vi.fn().mockName('dismiss'),
    afterClosed$: { subscribe: () => {} },
  } as unknown as MnModalRef<unknown>;
}

function createFormConfig(
  fields: FormFieldConfig<Record<string, unknown>>[],
  initialValue?: Partial<Record<string, unknown>>,
): Config {
  return {
    kind: ModalKind.FORM,
    fields,
    initialValue,
  } as Config;
}

/** A required text field `name`. */
const requiredName = (): FormFieldConfig<Record<string, unknown>> => ({
  kind: FieldKind.TEXT,
  key: 'name',
  label: 'Name',
  validators: [Validators.required],
});

describe('MnFormBodyComponent', () => {
  let fixture: ComponentFixture<MnFormBodyComponent>;
  let mockModalRef: MnModalRef<unknown>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MnFormBodyComponent, HttpClientTestingModule],
    }).compileComponents();
  });

  /** Renders the body for a form config, as the modal shell feeds it. */
  async function setup(config: Config): Promise<void> {
    fixture = TestBed.createComponent(MnFormBodyComponent);
    mockModalRef = createMockModalRef();
    fixture.componentRef.setInput('config', config as unknown as FormModalConfig<unknown>);
    fixture.componentRef.setInput('modalRef', mockModalRef);
    await settle();
  }

  /** Lets the view render and the body's deferred work (status emit, async submit) land. */
  async function settle(): Promise<void> {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  /** The text inputs, in render order. */
  function inputs(): HTMLInputElement[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>(
        'mn-lib-input-field input',
      ),
    );
  }

  /** Types into an input the way a user does. */
  async function type(input: HTMLInputElement, value: string): Promise<void> {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  /** The submit button. */
  function submitButton(): HTMLButtonElement {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button[type="submit"]',
    )!;
  }

  /** Submits the form, as Enter in a field does (also when the button is disabled). */
  async function submit(): Promise<void> {
    (fixture.nativeElement as HTMLElement)
      .querySelector('form')!
      .dispatchEvent(new Event('submit'));
    await settle();
  }

  it('renders an input per field and seeds the initial values', async () => {
    await setup(
      createFormConfig(
        [
          { kind: FieldKind.TEXT, key: 'name', label: 'Name' },
          { kind: FieldKind.NUMBER, key: 'age', label: 'Age' },
        ],
        { name: 'Jane' },
      ),
    );

    expect(inputs().map((i) => i.type)).toEqual(['text', 'number']);
    expect(inputs()[0].value).toBe('Jane');
  });

  it('keeps submit disabled until the validators pass', async () => {
    await setup(
      createFormConfig([
        {
          kind: FieldKind.TEXT,
          key: 'email',
          label: 'Email',
          validators: [Validators.required, Validators.email],
        },
      ]),
    );
    expect(submitButton().disabled).toBe(true);

    await type(inputs()[0], 'not-an-email');
    expect(submitButton().disabled).toBe(true);

    await type(inputs()[0], 'test@example.com');
    expect(submitButton().disabled).toBe(false);
  });

  it('does not complete an invalid form, and shows its errors', async () => {
    const handler = { handle: vi.fn().mockName('handle') };
    const config = createFormConfig([requiredName()]);
    config.onComplete = handler;
    await setup(config);

    await submit();

    expect(handler.handle).not.toHaveBeenCalled();
    expect(mockModalRef.close).not.toHaveBeenCalled();
    // Every field is marked touched, so its error is announced.
    expect(inputs()[0].getAttribute('aria-invalid')).toBe('true');
  });

  it('completes with the form value and closes when valid', async () => {
    const handler = { handle: vi.fn().mockName('handle').mockResolvedValue(undefined) };
    const config = createFormConfig([requiredName()]);
    config.onComplete = handler;
    await setup(config);

    await type(inputs()[0], 'John');
    submitButton().click();
    await settle();

    expect(handler.handle).toHaveBeenCalledWith(expect.objectContaining({ name: 'John' }));
    expect(mockModalRef.close).toHaveBeenCalled();
  });

  it('keeps the form open and usable when onComplete returns false', async () => {
    const handler = { handle: vi.fn().mockName('handle').mockResolvedValue(false) };
    const config = createFormConfig([requiredName()]);
    config.onComplete = handler;
    await setup(config);

    await type(inputs()[0], 'John');
    await submit();

    expect(handler.handle).toHaveBeenCalled();
    expect(mockModalRef.close).not.toHaveBeenCalled();
    expect(submitButton().disabled).toBe(false);
  });

  it('keeps the form open and usable when onComplete throws', async () => {
    const handler = {
      handle: vi
        .fn()
        .mockName('handle')
        .mockImplementation(() => Promise.reject(new Error('rejected'))),
    };
    const config = createFormConfig([requiredName()]);
    config.onComplete = handler;
    await setup(config);

    await type(inputs()[0], 'John');
    await submit();

    expect(handler.handle).toHaveBeenCalled();
    expect(mockModalRef.close).not.toHaveBeenCalled();
    expect(submitButton().disabled).toBe(false);
  });

  it('lays fields out in the configured rows', async () => {
    await setup({
      kind: ModalKind.FORM,
      fields: [
        { kind: FieldKind.TEXT, key: 'a', label: 'A' },
        { kind: FieldKind.TEXT, key: 'b', label: 'B' },
      ],
      rows: [
        {
          columns: 2,
          fields: [
            { field: { kind: FieldKind.TEXT, key: 'a', label: 'A' }, span: 1 },
            { field: { kind: FieldKind.TEXT, key: 'b', label: 'B' }, span: 1 },
          ],
        },
      ],
    });

    const rows = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
      '.mn-form-row',
    );
    expect(rows.length).toBe(1);
    expect(rows[0].style.getPropertyValue('--mn-form-cols')).toBe('2');
    expect(rows[0].querySelectorAll('input').length).toBe(2);
  });

  it('falls back to one row per field when no rows are configured', async () => {
    await setup(
      createFormConfig([
        { kind: FieldKind.TEXT, key: 'a', label: 'A' },
        { kind: FieldKind.TEXT, key: 'b', label: 'B' },
      ]),
    );
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('.mn-form-row').length).toBe(2);
  });

  it('renders top-level fields alongside fieldGroups', async () => {
    await setup({
      kind: ModalKind.FORM,
      fields: [
        { kind: FieldKind.TEXT, key: 'topField', label: 'Top' },
        { kind: FieldKind.TEXT, key: 'groupField', label: 'In Group' },
      ],
      fieldGroups: [
        {
          title: 'Group 1',
          rows: [
            {
              columns: 1,
              fields: [
                { field: { kind: FieldKind.TEXT, key: 'groupField', label: 'In Group' }, span: 1 },
              ],
            },
          ],
          fields: [],
        } as FormFieldGroup<Record<string, unknown>>,
      ],
    });

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h3')!.textContent).toContain('Group 1');
    // One in the group, one standalone.
    expect(inputs().length).toBe(2);
  });

  it('only commits an updateOn: blur field once it loses focus', async () => {
    await setup({
      kind: ModalKind.FORM,
      fields: [{ ...requiredName(), updateOn: 'blur' }],
    } as Config);

    await type(inputs()[0], 'John');
    expect(submitButton().disabled).toBe(true);

    inputs()[0].dispatchEvent(new Event('blur'));
    await settle();
    expect(submitButton().disabled).toBe(false);
  });

  it('focuses the autoFocus field once the body has rendered', async () => {
    await setup({
      kind: ModalKind.FORM,
      fields: [
        { kind: FieldKind.TEXT, key: 'field1', label: 'Field 1' },
        { kind: FieldKind.TEXT, key: 'field2', label: 'Field 2', autoFocus: true },
      ],
    } as Config);

    // The body waits for the modal shell to settle its own focus first.
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(document.activeElement).toBe(inputs()[1]);
  });

  it('disables every control when config.disabled is true', async () => {
    await setup({
      kind: ModalKind.FORM,
      disabled: true,
      fields: [requiredName()],
    } as Config);

    expect(inputs()[0].disabled).toBe(true);
  });

  it('makes every field read-only when config.readOnly is true', async () => {
    await setup({
      kind: ModalKind.FORM,
      readOnly: true,
      fields: [{ kind: FieldKind.TEXT, key: 'name', label: 'Name' }],
    } as Config);

    expect(inputs()[0].disabled || inputs()[0].readOnly).toBe(true);
  });

  describe('action icons', () => {
    it('draws an icon on the submit and cancel buttons by default', async () => {
      await setup(createFormConfig([{ kind: FieldKind.TEXT, key: 'name', label: 'Name' }]));
      expect(
        (fixture.nativeElement as HTMLElement).querySelectorAll('.mt-auto button svg').length,
      ).toBe(2);
    });

    it('renders no footer icons when showActionIcons is false', async () => {
      await setup({
        kind: ModalKind.FORM,
        showActionIcons: false,
        fields: [{ kind: FieldKind.TEXT, key: 'name', label: 'Name' }],
      } as Config);
      expect(
        (fixture.nativeElement as HTMLElement).querySelectorAll('.mt-auto button svg').length,
      ).toBe(0);
    });
  });
});
