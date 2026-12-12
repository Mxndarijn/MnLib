import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { MnLanguageService } from 'mn-angular-lib/core';
import { MnProportionBar } from './mn-proportion-bar';
import { MnProportionSegment } from './mn-proportion-barTypes';

/** Host that feeds the bar its segments, total and label. */
@Component({
  standalone: true,
  imports: [MnProportionBar],
  template: `<mn-proportion-bar
    [segments]="segments()"
    [total]="total()"
    ariaLabel="Turnout"
  ></mn-proportion-bar>`,
})
class HostComponent {
  readonly segments = signal<MnProportionSegment[]>([
    { value: 6, color: 'success' },
    { value: 2, color: 'warning' },
  ]);
  readonly total = signal<number | null>(null);
}

describe('MnProportionBar', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  /** The rendered runs, in draw order. */
  const runs = (): HTMLElement[] =>
    Array.from(fixture.nativeElement.querySelectorAll('[role="img"] > span'));

  /** The width style of a run as a number of percent. */
  const width = (run: HTMLElement): number => parseFloat(run.style.width);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('sizes the runs against the segment sum when no total is given', () => {
    expect(runs().length).toBe(2);
    expect(width(runs()[0])).toBeCloseTo(75, 5);
    expect(width(runs()[1])).toBeCloseTo(25, 5);
    expect(runs()[0].classList).toContain('bg-success');
    expect(runs()[1].classList).toContain('bg-warning');
  });

  it('leaves the remainder of the track empty when a larger total is given', async () => {
    host.total.set(16);
    await fixture.whenStable();

    expect(width(runs()[0])).toBeCloseTo(37.5, 5);
    expect(width(runs()[1])).toBeCloseTo(12.5, 5);
  });

  it('skips zero-valued segments instead of drawing a hairline', async () => {
    host.segments.set([
      { value: 0, color: 'success' },
      { value: 3, color: 'gray' },
    ]);
    await fixture.whenStable();

    expect(runs().length).toBe(1);
    expect(runs()[0].classList).toContain('bg-base-content/25');
    expect(width(runs()[0])).toBeCloseTo(100, 5);
  });

  it('draws a soft segment as a tint of its colour, next to a solid run of the same colour', async () => {
    host.segments.set([
      { value: 3, color: 'warning' },
      { value: 1, color: 'warning', soft: true },
    ]);
    await fixture.whenStable();

    expect(runs()[0].classList).toContain('bg-warning');
    expect(runs()[1].classList).toContain('bg-warning/30');
    expect(runs()[1].classList).not.toContain('bg-warning');
  });

  it('maps danger onto the error colour', async () => {
    host.segments.set([{ value: 1, color: 'danger' }]);
    await fixture.whenStable();

    expect(runs()[0].classList).toContain('bg-error');
  });

  it('draws nothing when everything is zero', async () => {
    host.segments.set([{ value: 0, color: 'success' }]);
    await fixture.whenStable();

    expect(runs().length).toBe(0);
  });

  it('is one labelled image for assistive technology at the medium height by default', () => {
    const track: HTMLElement = fixture.nativeElement.querySelector('[role="img"]');
    expect(track.getAttribute('aria-label')).toBe('Turnout');
    expect(track.classList).toContain('h-2.5');
  });
});

/** Host naming the bar with a key whose sentence quotes the figures. */
@Component({
  standalone: true,
  imports: [MnProportionBar],
  template: `<mn-proportion-bar
    [segments]="[{ value: filled(), color: 'primary' }]"
    [total]="capacity()"
    ariaLabel="volunteers.filledOf"
    [ariaLabelParams]="{ filled: filled(), total: capacity() }"
  ></mn-proportion-bar>`,
})
class ParamsHostComponent {
  readonly filled = signal(3);
  readonly capacity = signal(8);
}

describe('MnProportionBar ariaLabelParams', () => {
  let fixture: ComponentFixture<ParamsHostComponent>;
  let lang: MnLanguageService;

  /** The accessible name the bar currently carries. */
  const label = (): string | null =>
    fixture.nativeElement.querySelector('[role="img"]').getAttribute('aria-label');

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ParamsHostComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    }).compileComponents();

    lang = TestBed.inject(MnLanguageService);
    lang.registerTranslations('en', {
      volunteers: { filledOf: '{{filled}} of {{total}} places filled' },
    });
    lang.registerTranslations('nl', {
      volunteers: { filledOf: '{{filled}} van {{total}} plekken bezet' },
    });
    fixture = TestBed.createComponent(ParamsHostComponent);
    fixture.detectChanges();
  });

  it('translates the key with the figures filled in, without a missing-translation warning', async () => {
    lang.setDebug(true);
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    fixture.componentInstance.filled.set(5);
    await fixture.whenStable();

    expect(label()).toBe('5 of 8 places filled');
    expect(warn).not.toHaveBeenCalled();
  });

  it('follows a locale switch, which a sentence translated by the caller never did', async () => {
    await lang.setLocale('nl');
    fixture.componentInstance.filled.set(4);
    await fixture.whenStable();

    expect(label()).toBe('4 van 8 plekken bezet');
  });
});
