import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MnBottomSheet } from 'mn-angular-lib/bottom-sheet';
import { MnKeyboard } from './mn-keyboard.component';
import { MnKeyboardLayout, MnKeyboardPresentation } from './mn-keyboard.types';

/**
 * Host that binds the keyboard the way a kiosk page does: it owns the text and records every
 * output, but does not feed a reported value back unless the test does, because the keyboard is
 * controlled and must never assume it owns the field.
 */
@Component({
  standalone: true,
  imports: [MnKeyboard],
  template: `<mn-keyboard
    [value]="value()"
    [layout]="layout()"
    [presentation]="presentation()"
    [uppercase]="uppercase()"
    [allowSpace]="allowSpace()"
    [submitDisabled]="submitDisabled()"
    [maxLength]="maxLength()"
    (valueChange)="values.push($event)"
    (uppercaseChange)="shifts.push($event)"
    (submitted)="submits.push($event)"
    (dismissed)="dismissals = dismissals + 1"
  />`,
})
class HostComponent {
  /** The text the keyboard edits. */
  readonly value = signal('');
  /** Which key set is shown. */
  readonly layout = signal<MnKeyboardLayout>('alphanumeric');
  /** Inline block or bottom sheet. */
  readonly presentation = signal<MnKeyboardPresentation>('inline');
  /** Whether the letters are upper-cased. */
  readonly uppercase = signal(false);
  /** Whether the space key may show. */
  readonly allowSpace = signal(true);
  /** Whether the submit key is disabled. */
  readonly submitDisabled = signal(false);
  /** Length cap, or null for none. */
  readonly maxLength = signal<number | null>(null);
  /** Every reported value, in order. */
  readonly values: string[] = [];
  /** Every reported shift state, in order. */
  readonly shifts: boolean[] = [];
  /** Every submitted value, in order. */
  readonly submits: string[] = [];
  /** How often a dismissal was reported. */
  dismissals = 0;
}

describe('MnKeyboard', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  /** Every rendered key button. */
  const keys = (): HTMLButtonElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll('button.mn-keyboard-key'));

  /** The text of each character key row, top to bottom (shift excluded). */
  const rows = (): string[] =>
    Array.from(
      fixture.nativeElement.querySelectorAll('.mn-keyboard-keys > div:not(.mn-keyboard-accents)'),
    )
      .slice(0, -1)
      .map((row) =>
        Array.from((row as HTMLElement).querySelectorAll('button:not(.mn-keyboard-key-shift)'))
          .map((b) => b.textContent!.trim())
          .join(''),
      );

  /** The key whose visible text is `text`. */
  const key = (text: string): HTMLButtonElement => {
    const found = keys().find((b) => b.textContent!.trim() === text);
    if (!found) throw new Error(`no key "${text}"`);
    return found;
  };

  /** The first key carrying the given modifier class. */
  const byClass = (cls: string): HTMLButtonElement | null =>
    fixture.nativeElement.querySelector(`.mn-keyboard-key-${cls}`);

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('appends a pressed key to the current value', async () => {
    host.value.set('ab');
    await fixture.whenStable();

    key('c').click();

    expect(host.values).toEqual(['abc']);
  });

  it('removes the last character on backspace and empties the value on clear', async () => {
    host.value.set('abc');
    await fixture.whenStable();

    key('⌫').click();
    host.value.set('ab');
    await fixture.whenStable();
    key('⨯').click();

    expect(host.values).toEqual(['ab', '']);
  });

  it('types a space from the space key', async () => {
    host.value.set('a');
    await fixture.whenStable();

    key('␣').click();

    expect(host.values).toEqual(['a ']);
  });

  it('does not emit when nothing would change', () => {
    key('⌫').click();
    key('⨯').click();

    expect(host.values).toEqual([]);
  });

  it('clamps to maxLength so a scanner burst cannot overrun the field', async () => {
    host.maxLength.set(3);
    host.value.set('abc');
    await fixture.whenStable();

    key('d').click();

    expect(host.values).toEqual([]);
  });

  it('renders a digit row above the letters for the alphanumeric layout', () => {
    expect(rows()).toEqual(['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm']);
  });

  it('drops the digit row for the alpha layout', async () => {
    host.layout.set('alpha');
    await fixture.whenStable();

    expect(rows()).toEqual(['qwertyuiop', 'asdfghjkl', 'zxcvbnm']);
  });

  it('renders a phone pad for the numeric layout, with no space or text-only keys', async () => {
    host.layout.set('numeric');
    await fixture.whenStable();

    expect(rows()).toEqual(['123', '456', '789', '0']);
    expect(byClass('space')).toBeNull();
    expect(byClass('shift')).toBeNull();
    expect(byClass('symbol')).toBeNull();
    expect(byClass('accents')).toBeNull();
  });

  it('upper-cases the letters when asked, and types the case that is displayed', async () => {
    host.layout.set('alpha');
    host.uppercase.set(true);
    await fixture.whenStable();

    expect(rows()[0]).toBe('QWERTYUIOP');
    key('Q').click();
    expect(host.values).toEqual(['Q']);
  });

  it('hides the space key when the host forbids spaces', async () => {
    host.allowSpace.set(false);
    await fixture.whenStable();

    expect(byClass('space')).toBeNull();
  });

  it('reports a submit press with the current value', async () => {
    host.value.set('ada');
    await fixture.whenStable();

    byClass('submit')!.click();

    expect(host.submits).toEqual(['ada']);
  });

  it('disables the submit key and ignores it while submitting is disabled', async () => {
    host.submitDisabled.set(true);
    await fixture.whenStable();

    const submit = byClass('submit')!;
    expect(submit.disabled).toBe(true);
    submit.click();

    expect(host.submits).toEqual([]);
  });

  it('reports a dismissal of the sheet so its host can close it', async () => {
    host.presentation.set('sheet');
    await fixture.whenStable();

    fixture.debugElement.query(By.directive(MnBottomSheet)).triggerEventHandler('dismiss');

    expect(host.dismissals).toBe(1);
  });

  it('flips the letters from the shift key and reports each flip', async () => {
    const shift = byClass('shift')!;

    shift.click();
    await fixture.whenStable();
    expect(shift.getAttribute('aria-pressed')).toBe('true');
    expect(rows()[1]).toBe('QWERTYUIOP');

    shift.click();
    await fixture.whenStable();
    expect(rows()[1]).toBe('qwertyuiop');
    expect(host.shifts).toEqual([true, false]);
  });

  it('types an apostrophe and a hyphen', async () => {
    host.value.set('O');
    await fixture.whenStable();

    key("'").click();
    host.value.set('a');
    await fixture.whenStable();
    key('-').click();

    expect(host.values).toEqual(["O'", 'a-']);
  });

  it('keeps the accent page closed until asked, then offers all 21 accents', async () => {
    const accents = (): string =>
      Array.from(fixture.nativeElement.querySelectorAll('.mn-keyboard-key-accent'))
        .map((b) => (b as HTMLElement).textContent!.trim())
        .join('');
    expect(accents()).toBe('');

    byClass('accents')!.click();
    await fixture.whenStable();

    expect(byClass('accents')!.getAttribute('aria-pressed')).toBe('true');
    expect(accents()).toBe('éèëêáàäâóòöôúùüûíìïîç');

    host.uppercase.set(true);
    await fixture.whenStable();
    expect(accents()).toBe('ÉÈËÊÁÀÄÂÓÒÖÔÚÙÜÛÍÌÏÎÇ');
  });
});
