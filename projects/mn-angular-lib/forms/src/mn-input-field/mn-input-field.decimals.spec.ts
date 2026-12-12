import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Subject } from 'rxjs';

import { MnInputField } from 'mn-angular-lib';
import { MnConfigService, MnLanguageService } from 'mn-angular-lib/core';
import { MnInputProps } from './mn-input-fieldTypes';

/** Config stub: the field only calls `resolve()`, which returns an empty config here. */
const configStub: Partial<MnConfigService> = {
  resolve: () => ({}) as never,
};

/** Language stub with identity translation and no locale changes. */
const languageStub: Partial<MnLanguageService> = {
  locale$: new Subject<string>().asObservable(),
  translate: (key: string) => key,
  t: (key: string) => key,
  translateIfPresent: () => undefined,
};

/** Host binding a number field to a reactive control. */
@Component({
  standalone: true,
  imports: [MnInputField, ReactiveFormsModule],
  template: `<mn-lib-input-field [formControl]="control" [props]="props()"></mn-lib-input-field>`,
})
class HostComponent {
  /** The control the field is bound to. */
  readonly control = new FormControl<number | null>(null);
  /** The field's props. */
  readonly props = signal<MnInputProps>({ id: 'amount', type: 'number' });
}

/**
 * A number field can show a fixed number of decimals, so an amount of 90.5 reads "90,50" like
 * every other amount on the page. Without the option it shows the number as it is.
 */
describe('MnInputField decimals', () => {
  let fixture: ComponentFixture<HostComponent>;

  /** The native input. */
  const input = (): HTMLInputElement => fixture.nativeElement.querySelector('input');

  /**
   * Creates a number field with the given decimals.
   * @param decimals - Fixed decimals, or none.
   */
  async function create(decimals?: number): Promise<void> {
    fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.props.set({ id: 'amount', type: 'number', decimals });
    await fixture.whenStable();
  }

  /**
   * Writes a value in through the form, as an app loading a record does.
   * @param value - The value to write.
   */
  async function write(value: number | null): Promise<void> {
    fixture.componentInstance.control.setValue(value);
    await fixture.whenStable();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: MnConfigService, useValue: configStub },
        { provide: MnLanguageService, useValue: languageStub },
      ],
    }).compileComponents();
  });

  it('pads a written value to the fixed decimals', async () => {
    await create(2);
    await write(90.5);
    expect(input().value).toBe('90.50');
    await write(25);
    expect(input().value).toBe('25.00');
  });

  it('pads what was typed once the field loses focus', async () => {
    await create(2);
    input().value = '12.3';
    input().dispatchEvent(new Event('input'));
    input().dispatchEvent(new Event('blur'));
    await fixture.whenStable();

    expect(input().value).toBe('12.30');
    expect(fixture.componentInstance.control.touched).toBeTrue();
  });

  it('leaves an empty field empty', async () => {
    await create(2);
    await write(null);
    expect(input().value).toBe('');
  });

  it('shows the number as it is without the option', async () => {
    await create();
    await write(90.5);
    expect(input().value).toBe('90.5');
  });
});
