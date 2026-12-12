import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { Subject } from 'rxjs';

import { MnSelect } from './mn-select';
import { MnSelectProps } from './mn-selectTypes';
import { MnConfigService } from 'mn-angular-lib/core';
import { MnLanguageService } from 'mn-angular-lib/core';

/**
 * Label resolution for the strings mn-select renders on its own behalf.
 *
 * The trigger's empty text, the search box's placeholder and the "nothing matched"
 * line are not caller data, and no call site is obliged to pass them — search
 * auto-enables once the option list reaches `searchThreshold`, so the box appears
 * without anyone opting in. Each therefore has to resolve through the config layer
 * and a conventional translation key before falling back to English; without the key
 * step an app could only translate them by repeating the same literal at every
 * instance, which is how they stay English in practice.
 */

/** The props every test starts from. */
const BASE_PROPS: MnSelectProps = {
  id: 'test-select',
  options: [
    { label: 'Alpha', value: 'a' },
    { label: 'Beta', value: 'b' },
  ],
  searchable: true,
  mobileSheet: false,
};

/** Host rendering the select with whatever props a test assigns. */
@Component({
  standalone: true,
  imports: [MnSelect, FormsModule],
  template: ` <mn-lib-select [props]="props()" [ngModel]="value()"></mn-lib-select>`,
})
class HostComponent {
  /** The select's props. */
  readonly props = signal<MnSelectProps>(BASE_PROPS);
  /** The value the form writes in. */
  readonly value = signal<unknown>(null);
}

describe('MnSelect (own labels)', () => {
  let fixture: ComponentFixture<HostComponent>;

  /** Translations the language stub reports as defined for the current test. */
  let bundle: Record<string, string>;

  /** Config the config stub resolves for the select in the current test. */
  let config: Record<string, string>;

  /**
   * Builds the component with the current `bundle`/`config`.
   * @param props Props merged over the defaults.
   */
  async function build(props?: Partial<MnSelectProps>): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: MnConfigService, useValue: { resolve: () => config as never } },
        {
          provide: MnLanguageService,
          useValue: {
            locale$: new Subject<string>().asObservable(),
            translate: (key: string) => bundle[key] ?? key,
            t: (key: string) => bundle[key] ?? key,
            translateIfPresent: (key: string) => bundle[key],
          } as Partial<MnLanguageService>,
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    if (props) fixture.componentInstance.props.set({ ...BASE_PROPS, ...props });
    await fixture.whenStable();
  }

  /** The text the closed trigger shows. */
  const triggerText = (): string =>
    (fixture.nativeElement.querySelector('[role="combobox"]') as HTMLElement).textContent!.trim();

  /** The search box inside the open panel. */
  const search = (): HTMLInputElement =>
    document.getElementById('test-select-search') as HTMLInputElement;

  /** Opens the panel with a click on the trigger. */
  async function open(): Promise<void> {
    (fixture.nativeElement.querySelector('[role="combobox"]') as HTMLElement).click();
    await fixture.whenStable();
  }

  /** Types a query nobody matches and returns the line the empty list shows. */
  async function emptyListText(): Promise<string> {
    search().value = 'zzz';
    search().dispatchEvent(new Event('input'));
    await fixture.whenStable();
    return document.getElementById('test-select-listbox')!.textContent!.trim();
  }

  beforeEach(() => {
    bundle = {};
    config = {};
  });

  afterEach(() => {
    document.getElementById('test-select-listbox')?.remove();
    document.getElementById('test-select-shield')?.remove();
  });

  it('falls back to English when nothing is configured and no key is defined', async () => {
    await build();
    expect(triggerText()).toBe('Select...');

    await open();
    expect(search().placeholder).toBe('Search...');
    expect(await emptyListText()).toBe('No options found');
  });

  it('uses the conventional keys once the app defines them', async () => {
    bundle = {
      'mnSelect.placeholder': 'Selecteer...',
      'mnSelect.search': 'Zoeken...',
      'mnSelect.noOptions': 'Geen opties gevonden',
    };
    await build();
    expect(triggerText()).toBe('Selecteer...');

    await open();
    expect(search().placeholder).toBe('Zoeken...');
    expect(await emptyListText()).toBe('Geen opties gevonden');
  });

  it('prefers resolved config over the conventional key', async () => {
    bundle = { 'mnSelect.search': 'from key' };
    config = { searchPlaceholder: 'from config' };
    await build();
    await open();

    expect(search().placeholder).toBe('from config');
  });

  it('prefers an explicit prop over both config and the key', async () => {
    bundle = { 'mnSelect.search': 'from key' };
    config = { searchPlaceholder: 'from config' };
    await build({ searchPlaceholder: 'from props' });
    await open();

    expect(search().placeholder).toBe('from props');
  });

  it('shows the resolved placeholder in the trigger until an option is selected', async () => {
    bundle = { 'mnSelect.placeholder': 'Selecteer...' };
    await build();
    expect(triggerText()).toBe('Selecteer...');

    fixture.componentInstance.value.set('a');
    await fixture.whenStable();

    expect(triggerText()).toBe('Alpha');
  });
});
