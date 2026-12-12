import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MnButton } from './mn-button';
import { MnButtonTypes } from './mn-buttonTypes';

/** Minimal host that renders an `mnButton` so the attribute-selector component can be tested. */
@Component({
  standalone: true,
  imports: [MnButton],
  template: `<button mnButton [data]="data()">Label</button>`,
})
class HostComponent {
  /** Props handed to the component under test. */
  readonly data = signal<Partial<MnButtonTypes>>({});
}

describe('MnButton', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  /** Returns the rendered `<button>` element. */
  const button = (): HTMLButtonElement => fixture.nativeElement.querySelector('button');

  /** Returns the injected spinner element, if present. */
  const spinner = (): HTMLElement | null =>
    fixture.nativeElement.querySelector('button > span[aria-hidden="true"]');

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('renders no spinner and stays interactive by default', () => {
    expect(spinner()).toBeNull();
    expect(button().getAttribute('disabled')).toBeNull();
    expect(button().getAttribute('aria-busy')).toBeNull();
  });

  it('shows a spinner and blocks interaction while loading', async () => {
    host.data.set({ loading: true });
    await fixture.whenStable();

    expect(spinner()).not.toBeNull();
    expect(button().hasAttribute('disabled')).toBe(true);
    expect(button().getAttribute('tabindex')).toBe('-1');
    expect(button().getAttribute('aria-busy')).toBe('true');
  });

  it('blocks interaction when disabled without marking it busy', async () => {
    host.data.set({ disabled: true });
    await fixture.whenStable();

    expect(spinner()).toBeNull();
    expect(button().hasAttribute('disabled')).toBe(true);
    expect(button().getAttribute('aria-busy')).toBeNull();
    expect(button().getAttribute('aria-disabled')).toBe('true');
  });

  it('removes the spinner and unblocks when loading clears', async () => {
    host.data.set({ loading: true });
    await fixture.whenStable();
    host.data.set({ loading: false });
    await fixture.whenStable();

    expect(spinner()).toBeNull();
    expect(button().getAttribute('disabled')).toBeNull();
    expect(button().getAttribute('aria-busy')).toBeNull();
  });

  it('renders a circular icon button: square, padding-free, fully rounded', async () => {
    host.data.set({ shape: 'circle', size: 'md' });
    await fixture.whenStable();

    const cls = button().className;
    expect(cls).toContain('rounded-full');
    expect(cls).toContain('p-0');
    expect(cls).toContain('h-10');
    expect(cls).toContain('w-10');
  });

  it('sizes a square icon button off `size`', async () => {
    host.data.set({ shape: 'square', size: 'sm' });
    await fixture.whenStable();

    const cls = button().className;
    expect(cls).toContain('rounded-md');
    expect(cls).toContain('h-8');
    expect(cls).toContain('w-8');
  });

  it('renders a ghost button transparent with a hover surface', async () => {
    host.data.set({ variant: 'ghost', color: 'gray' });
    await fixture.whenStable();

    const cls = button().className;
    expect(cls).toContain('bg-transparent');
    expect(cls).toContain('hover:bg-base-content/10');
  });

  it('animates only its look, never the focus ring', () => {
    // `transition-all` also animated outline colour, width and offset, so an app's keyboard
    // focus ring slid in from the text colour over 300 ms instead of appearing at once.
    // Class-level: the spec runner loads no Tailwind CSS, so computed styles would prove nothing.
    const cls = button().className;
    expect(cls).not.toContain('transition-all');
    const transition = cls.split(' ').find((c) => c.startsWith('transition-['));
    expect(transition).withContext('an explicit property list').toBeDefined();
    expect(transition).not.toContain('outline');
  });
});
