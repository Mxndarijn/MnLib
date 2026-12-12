import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MN_IN_BOTTOM_SHEET, MN_IN_MODAL } from 'mn-angular-lib/core';
import { MnSelect } from './mn-select';
import { MnMultiSelect } from '../mn-multi-select/mn-multi-select';

/**
 * A select on a phone opens its options as a bottom sheet of its own. Inside a sheet (an
 * mn-bottom-sheet, or a modal, which is one on a phone) that stacked a second sheet over the
 * first and hid the form around it, so there it opens as an anchored dropdown instead — and
 * stands out from the sheet it shares a background with: a dimming shield and a firmer edge,
 * both layered above the sheet's own z-index.
 */
describe('mn-select and mn-multi-select inside a sheet', () => {
  const options = [
    { label: 'Admin', value: 'admin' },
    { label: 'Editor', value: 'editor' },
  ];

  beforeEach(() => {
    // A phone-width viewport: every width query matches, everything else (reduced motion) does not.
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query.includes('max-width'),
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
  });

  afterEach(() => {
    document.getElementById('probe-listbox')?.remove();
    document.getElementById('probe-shield')?.remove();
    document.querySelectorAll('body > mn-bottom-sheet').forEach((sheet) => sheet.remove());
  });

  /**
   * Opens one select on a narrow screen with a click on its trigger.
   * @param component The select component.
   * @param providers What the select's surroundings provide.
   */
  async function openNarrow<C>(component: Type<C>, providers: unknown[] = []): Promise<void> {
    TestBed.configureTestingModule({
      imports: [component],
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        ...(providers as never[]),
      ],
    });
    const fixture = TestBed.createComponent(component);
    fixture.componentRef.setInput('props', { id: 'probe', options });
    await fixture.whenStable();
    (fixture.nativeElement.querySelector('[role="combobox"]') as HTMLElement).click();
    await fixture.whenStable();
  }

  /** The bottom sheet the options opened in, if any. */
  const sheet = (): Element | null => document.querySelector('mn-bottom-sheet');

  /** The click shield behind an anchored panel, if any. */
  const shield = (): HTMLElement | null => document.getElementById('probe-shield');

  it('opens a sheet of its own on a phone outside any sheet', async () => {
    await openNarrow(MnSelect);

    expect(sheet()).not.toBeNull();
    expect(shield()).toBeNull();
  });

  it('opens a dropdown inside a bottom sheet, dimmed and above the sheet', async () => {
    await openNarrow(MnSelect, [{ provide: MN_IN_BOTTOM_SHEET, useValue: true }]);

    expect(sheet()).toBeNull();
    expect(shield()!.classList).toContain('bg-black/30');
    expect(shield()!.classList).toContain('z-[10000]');
    expect(document.getElementById('probe-listbox')!.classList).toContain('z-[10001]');
  });

  it('opens a dropdown inside a modal', async () => {
    await openNarrow(MnSelect, [{ provide: MN_IN_MODAL, useValue: true }]);

    expect(sheet()).toBeNull();
    expect(shield()).not.toBeNull();
  });

  it('does the same for a multi-select', async () => {
    await openNarrow(MnMultiSelect, [{ provide: MN_IN_BOTTOM_SHEET, useValue: true }]);

    expect(sheet()).toBeNull();
    expect(shield()!.classList).toContain('bg-black/30');
  });
});
