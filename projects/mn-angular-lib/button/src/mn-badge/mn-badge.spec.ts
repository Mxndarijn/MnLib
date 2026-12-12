import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MnBadge } from './mn-badge';
import { MnBadgeTypes } from './mn-badgeTypes';

/** Minimal host that renders an `mnBadge` so the attribute-selector component can be tested. */
@Component({
  standalone: true,
  imports: [MnBadge],
  template: `<span mnBadge [data]="data()">Label</span>`,
})
class HostComponent {
  /** Props handed to the component under test. */
  readonly data = signal<Partial<MnBadgeTypes>>({});
}

describe('MnBadge', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  /** Returns the rendered badge element. */
  const badge = (): HTMLSpanElement => fixture.nativeElement.querySelector('span[mnBadge]');

  /** Returns the badge's class list as a plain array. */
  const classes = (): string[] => Array.from(badge().classList);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('defaults to the tinted primary badge at medium size', () => {
    expect(classes()).toContain('bg-primary/10');
    expect(classes()).toContain('text-sm');
    expect(classes()).toContain('whitespace-nowrap');
  });

  it('tints a semantic colour at 10% and reads its text from the consumer text token with a fallback', async () => {
    host.data.set({ color: 'warning' });
    await fixture.whenStable();

    expect(classes()).toContain('bg-warning/10');
    expect(classes()).toContain('border-warning/40');
    expect(classes()).toContain('text-(--color-warning-text,var(--color-warning))');
    expect(classes()).not.toContain('text-warning');
  });

  it('maps danger onto the error colour', async () => {
    host.data.set({ color: 'danger' });
    await fixture.whenStable();

    expect(classes()).toContain('bg-error/10');
    expect(classes()).toContain('text-(--color-error-text,var(--color-error))');
  });

  it('keeps the solid fill variant on the base colour with its content colour', async () => {
    host.data.set({ color: 'success', variant: 'fill' });
    await fixture.whenStable();

    expect(classes()).toContain('bg-success');
    expect(classes()).toContain('text-success-content');
    expect(classes()).not.toContain('bg-success/10');
  });

  it('leaves the neutral lightgray badge on the base-content tint', async () => {
    host.data.set({ color: 'lightgray' });
    await fixture.whenStable();

    expect(classes()).toContain('bg-base-content/10');
    expect(classes()).toContain('text-base-content/70');
  });

  it('applies size and wrap options', async () => {
    host.data.set({ size: 'lg', wrap: true });
    await fixture.whenStable();

    expect(classes()).toContain('text-base');
    expect(classes()).toContain('whitespace-normal');
  });
});
