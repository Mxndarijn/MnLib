import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MnErrorMessage } from './mn-error-message';

/**
 * The error line every form field renders under itself. Its id is the contract: a field points
 * `aria-describedby` at `<id>-error`, and `role="alert"` makes a screen reader announce it.
 */
describe('MnErrorMessage', () => {
  let fixture: ComponentFixture<MnErrorMessage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [MnErrorMessage] }).compileComponents();
    fixture = TestBed.createComponent(MnErrorMessage);
    fixture.componentRef.setInput('id', 'email');
    fixture.componentRef.setInput('errorMessage', 'Required');
    await fixture.whenStable();
  });

  it('announces the message under the id a field describes itself with', () => {
    const alert: HTMLElement = fixture.nativeElement.querySelector('[role="alert"]');

    expect(alert.id).toBe('email-error');
    expect(alert.textContent?.trim()).toBe('Required');
  });

  it('follows a changed message', async () => {
    fixture.componentRef.setInput('errorMessage', 'Too short');
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent.trim()).toBe('Too short');
  });
});
