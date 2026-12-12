import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MnFileInput, MnFileInputProps } from 'mn-angular-lib';

/** Builds a mock File of the given name/size/type. */
function mockFile(name: string, size: number, type = 'text/plain'): File {
  return new File([new Array(size).fill('a').join('')], name, { type });
}

/**
 * A DataTransfer carrying the given files, or a text payload when `files` is null.
 * @param files - The files to carry, or null for a non-file drag.
 */
function transfer(files: File[] | null): DataTransfer {
  const dt = new DataTransfer();
  if (files === null) dt.setData('text/plain', 'not a file');
  else files.forEach((file) => dt.items.add(file));
  return dt;
}

/** Host binding the file input to a reactive control, as a form does. */
@Component({
  standalone: true,
  imports: [MnFileInput, ReactiveFormsModule],
  template: `<mn-lib-file-input
    [formControl]="control"
    [props]="props()"
    (cleared)="clearedCount = clearedCount + 1"
  ></mn-lib-file-input>`,
})
class HostComponent {
  /** The control the input writes to. */
  readonly control = new FormControl<File | File[] | null | undefined>(undefined);
  /** The input's props. */
  readonly props = signal<MnFileInputProps>({ id: 'f' });
  /** How often an existing file was cleared. */
  clearedCount = 0;
}

describe('MnFileInput', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
  });

  /**
   * Renders the input with the given props.
   * @param props - The props to render with.
   */
  async function init(props: MnFileInputProps): Promise<void> {
    host.props.set(props);
    await fixture.whenStable();
  }

  /** The value the form control holds. */
  const value = (): unknown => host.control.value;

  /** Names of the files the form control holds, single or multiple. */
  const names = (): string[] => {
    const v = value();
    if (Array.isArray(v)) return v.map((file) => file.name);
    return v instanceof File ? [v.name] : [];
  };

  /** The wrapper that takes drags. */
  const zone = (): HTMLElement => fixture.nativeElement.querySelector('mn-lib-file-input > div');

  /** The selection-limit error, when one is shown. */
  const selectionError = (): HTMLElement | null =>
    fixture.nativeElement.querySelector('#f-selection-error');

  /** Whether the "release to drop" state is shown. */
  const armed = (): boolean => fixture.nativeElement.querySelector('.animate-bounce') !== null;

  /** The per-file remove buttons, one per listed file. */
  const removeButtons = (): HTMLButtonElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll('button[aria-label]'));

  /**
   * Picks files through the native file dialog.
   * @param files - The files the user chose.
   */
  async function pick(files: File[]): Promise<void> {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[type="file"]');
    input.files = transfer(files).files;
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }

  /**
   * Fires a drag event on the drop zone.
   * @param type - The drag event type.
   * @param dt - What the drag carries.
   * @returns The dispatched event.
   */
  async function drag(type: string, dt = transfer([mockFile('x.png', 1, 'image/png')])): Promise<DragEvent> {
    const event = new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true });
    zone().dispatchEvent(event);
    await fixture.whenStable();
    return event;
  }

  it('hands the form a single File and marks it touched in single mode', async () => {
    await init({ id: 'f' });
    await pick([mockFile('a.pdf', 10)]);

    expect(value() instanceof File).toBeTrue();
    expect(names()).toEqual(['a.pdf']);
    expect(host.control.touched).toBeTrue();
  });

  it('keeps only the last file when several are picked in single mode', async () => {
    await init({ id: 'f' });
    await pick([mockFile('a.pdf', 10), mockFile('b.pdf', 10)]);

    expect(value() instanceof File).toBeTrue();
    expect(names()).toEqual(['b.pdf']);
  });

  it('hands the form an array and appends across picks in multiple mode', async () => {
    await init({ id: 'f', multiple: true });
    await pick([mockFile('a.pdf', 10)]);
    await pick([mockFile('b.pdf', 10)]);

    expect(Array.isArray(value())).toBeTrue();
    expect(names()).toEqual(['a.pdf', 'b.pdf']);
  });

  it('rejects files that do not match accept and shows an error', async () => {
    await init({ id: 'f', accept: 'image/*' });
    await pick([mockFile('a.pdf', 10, 'application/pdf')]);

    expect(value()).toBeNull();
    expect(selectionError()).not.toBeNull();
  });

  it('accepts files matching an extension token', async () => {
    await init({ id: 'f', accept: '.pdf,.doc' });
    await pick([mockFile('a.pdf', 10, 'application/pdf')]);

    expect(names()).toEqual(['a.pdf']);
    expect(selectionError()).toBeNull();
  });

  it('rejects files larger than maxSize', async () => {
    await init({ id: 'f', maxSize: 50 });
    await pick([mockFile('big.pdf', 100), mockFile('small.pdf', 30)]);

    expect(names()).toEqual(['small.pdf']);
    expect(selectionError()).not.toBeNull();
  });

  it('enforces maxFiles in multiple mode', async () => {
    await init({ id: 'f', multiple: true, maxFiles: 2 });
    await pick([mockFile('a.pdf', 10), mockFile('b.pdf', 10), mockFile('c.pdf', 10)]);

    expect(names().length).toBe(2);
    expect(selectionError()).not.toBeNull();
  });

  it('removes a selected file with its remove button (multiple)', async () => {
    await init({ id: 'f', multiple: true });
    await pick([mockFile('a.pdf', 10), mockFile('b.pdf', 10)]);

    removeButtons()[0].click();
    await fixture.whenStable();

    expect(names()).toEqual(['b.pdf']);
    expect(removeButtons().length).toBe(1);
  });

  it('hands the form null when the only file is removed (single)', async () => {
    await init({ id: 'f' });
    await pick([mockFile('a.pdf', 10)]);

    removeButtons()[0].click();
    await fixture.whenStable();

    expect(value()).toBeNull();
  });

  it('shows an existing image via currentUrl and emits cleared on removal', async () => {
    await init({ id: 'f', currentUrl: 'https://example.com/cover.png' });

    const img: HTMLImageElement = fixture.nativeElement.querySelector('img');
    expect(img.getAttribute('src')).toBe('https://example.com/cover.png');
    expect(removeButtons().length).toBe(1);

    removeButtons()[0].click();
    await fixture.whenStable();

    expect(host.clearedCount).toBe(1);
    expect(removeButtons().length).toBe(0);
  });

  it('lists a non-image selection by name, without a preview image', async () => {
    await init({ id: 'f' });
    await pick([mockFile('a.pdf', 10, 'application/pdf')]);

    expect(fixture.nativeElement.querySelector('img')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('a.pdf');
  });

  it('arms the release-to-drop state on drag enter and disarms it on leave', async () => {
    await init({ id: 'f' });
    await drag('dragenter');
    expect(armed()).toBeTrue();

    await drag('dragleave');
    expect(armed()).toBeFalse();
  });

  it('stays armed while the drag crosses child elements of the dropzone', async () => {
    await init({ id: 'f' });
    await drag('dragenter');
    await drag('dragenter');
    await drag('dragleave');

    expect(armed()).toBeTrue();
  });

  it('claims dragover as a copy so the browser fires a drop', async () => {
    await init({ id: 'f' });
    const event = await drag('dragover');

    // A prevented dragover is what makes the browser fire a drop. (The `copy` drop effect the
    // component also sets cannot be read back here: a synthetic DataTransfer keeps `none`.)
    expect(event.defaultPrevented).toBeTrue();
    expect(armed()).toBeTrue();
  });

  it('accepts dropped files and disarms the release-to-drop state', async () => {
    await init({ id: 'f', multiple: true });
    await drag('dragenter');
    await drag('drop', transfer([mockFile('a.pdf', 10), mockFile('b.pdf', 10)]));

    expect(names()).toEqual(['a.pdf', 'b.pdf']);
    expect(armed()).toBeFalse();
  });

  it('validates dropped files against accept, like the picker does', async () => {
    await init({ id: 'f', accept: 'image/*' });
    await drag('drop', transfer([mockFile('a.pdf', 10, 'application/pdf')]));

    expect(value()).toBeNull();
    expect(selectionError()).not.toBeNull();
  });

  it('ignores drags that carry something other than files', async () => {
    await init({ id: 'f' });
    await drag('dragenter', transfer(null));
    expect(armed()).toBeFalse();

    await drag('drop', transfer(null));
    expect(host.control.pristine).withContext('nothing reached the form').toBeTrue();
  });

  for (const displayMode of ['thumbnail', 'list'] as const) {
    it(`accepts drops in ${displayMode} mode too`, async () => {
      await init({ id: 'f', displayMode, multiple: true });
      await drag('dragenter');
      expect(armed()).withContext('arms the release-to-drop state').toBeTrue();

      await drag('drop', transfer([mockFile('a.pdf', 10)]));
      expect(names()).toEqual(['a.pdf']);
    });
  }

  it('ignores drags in compact mode, which has no drop target', async () => {
    await init({ id: 'f', displayMode: 'compact' });
    await drag('dragenter');
    expect(armed()).toBeFalse();

    await drag('drop', transfer([mockFile('a.pdf', 10)]));
    expect(host.control.pristine).withContext('nothing reached the form').toBeTrue();
  });

  it('ignores drops on a disabled control', async () => {
    await init({ id: 'f', disabled: true });
    await drag('dragenter');
    expect(armed()).toBeFalse();

    await drag('drop', transfer([mockFile('a.pdf', 10)]));
    expect(host.control.pristine).withContext('nothing reached the form').toBeTrue();
  });

  it('lists a File (single) or an array (multiple) the form writes in, and clears on null', async () => {
    await init({ id: 'f' });
    host.control.setValue(mockFile('a.pdf', 10));
    await fixture.whenStable();
    expect(removeButtons().length).toBe(1);

    host.control.setValue([mockFile('a.pdf', 10), mockFile('b.pdf', 10)]);
    await fixture.whenStable();
    expect(removeButtons().length).toBe(2);

    host.control.setValue(null);
    await fixture.whenStable();
    expect(removeButtons().length).toBe(0);
  });
});
