import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MnAlertOutletComponent } from './mn-alert-outlet';
import { MnAlertStore } from '../mn-alert.store';

/** Hosts the outlet with a custom card template, to exercise the template context. */
@Component({
  standalone: true,
  imports: [MnAlertOutletComponent],
  template: `
    <ng-template #tpl let-alert let-dismiss="dismiss">
      <div class="alert-item">
        <span class="title">{{ alert.title }}</span>
        <button class="dismiss" (click)="dismiss()">x</button>
      </div>
    </ng-template>

    <mn-alert-outlet [template]="tpl"></mn-alert-outlet>
  `,
})
class HostComponent {}

/** Hosts the outlet with its built-in card, swiping horizontally whatever the platform. */
@Component({
  standalone: true,
  imports: [MnAlertOutletComponent],
  template: ` <mn-alert-outlet swipeAxis="horizontal"></mn-alert-outlet>`,
})
class DefaultCardHostComponent {}

/** The exit animation the outlet waits for before it drops a card. */
const EXIT_MS = 320;

describe('MnAlertOutletComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let store: MnAlertStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [MnAlertStore],
    }).compileComponents();

    store = TestBed.inject(MnAlertStore);
    fixture = TestBed.createComponent(HostComponent);
  });

  afterEach(() => store.clear());

  /** The titles of the rendered cards, in order. */
  function titles(): string[] {
    return fixture.debugElement
      .queryAll(By.css('.alert-item .title'))
      .map((el) => (el.nativeElement as HTMLElement).textContent!.trim());
  }

  it('renders alerts from the store using the provided template context', async () => {
    store.show({ title: 'A', kind: 'info' });
    store.show({ title: 'B', kind: 'success' });

    await fixture.whenStable();

    expect(titles()).toEqual(['A', 'B']);
  });

  it('dismiss in context removes the alert once its leave animation finishes', async () => {
    store.show({ title: 'A', kind: 'info' });
    store.show({ title: 'B', kind: 'success' });
    await fixture.whenStable();

    jasmine.clock().install();
    try {
      (fixture.nativeElement.querySelector('.dismiss') as HTMLButtonElement).click();
      fixture.detectChanges();
      // The card animates out before its node is dropped.
      expect(titles()).toEqual(['A', 'B']);

      jasmine.clock().tick(EXIT_MS);
      fixture.detectChanges();
      expect(titles()).toEqual(['B']);
    } finally {
      jasmine.clock().uninstall();
    }
  });
});

describe('MnAlertOutletComponent default card', () => {
  let fixture: ComponentFixture<DefaultCardHostComponent>;
  let store: MnAlertStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DefaultCardHostComponent],
      providers: [MnAlertStore],
    }).compileComponents();

    store = TestBed.inject(MnAlertStore);
    fixture = TestBed.createComponent(DefaultCardHostComponent);
  });

  afterEach(() => store.clear());

  /** The first toast's wrapper (the element carrying the pointer and focus listeners). */
  function item(): HTMLElement {
    const el = fixture.debugElement.query(By.css('.mn-alert-item')).nativeElement as HTMLElement;
    // A synthetic pointer id cannot really be captured; the capture itself is not under test.
    el.setPointerCapture = () => undefined;
    return el;
  }

  /** The number of alerts the store holds right now. */
  function storeCount(): number {
    let count = 0;
    store.alerts$.subscribe((list) => (count = list.length)).unsubscribe();
    return count;
  }

  /** Dispatches a pointer event with a pinned timestamp, so the flick velocity is deterministic. */
  function pointer(type: string, clientX: number, timeStamp: number): void {
    const event = new PointerEvent(type, { clientX, button: 0, bubbles: true });
    Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    item().dispatchEvent(event);
  }

  /** The countdown bars currently rendered. */
  function progressBars(): HTMLElement[] {
    return fixture.debugElement
      .queryAll(By.css('.mn-alert-progress-bar'))
      .map((el) => el.nativeElement as HTMLElement);
  }

  it('runs the countdown bar over the alert lifetime', async () => {
    store.show({ title: 'Timed', kind: 'info', duration: 5000 });
    await fixture.whenStable();

    const bars = progressBars();
    expect(bars.length).toBe(1);
    expect(bars[0].style.animationDuration).toBe('5000ms');
  });

  it('omits the countdown bar for an alert that never auto-dismisses', async () => {
    store.show({ title: 'Sticky', kind: 'info', duration: 0 });
    await fixture.whenStable();

    expect(progressBars().length).toBe(0);
  });

  it("applies the caller's cssClass to the toast", async () => {
    store.show({ title: 'Styled', kind: 'info', cssClass: 'my-toast another-class' });
    await fixture.whenStable();

    const card = item().querySelector('.mn-alert-inner > div') as HTMLElement;
    expect(card.classList).toContain('my-toast');
    expect(card.classList).toContain('another-class');
  });

  it('marks an error toast as an alert for assistive tech', async () => {
    store.show({ title: 'Broken', kind: 'error', duration: 0 });
    store.show({ title: 'Fine', kind: 'info', duration: 0 });
    await fixture.whenStable();

    const roles = fixture.debugElement
      .queryAll(By.css('.mn-alert-item'))
      .map((el) => (el.nativeElement as HTMLElement).getAttribute('role'));
    expect(roles).toEqual(['alert', null]);
  });

  it('follows the pointer only during a drag and springs back on a short, slow one', async () => {
    store.show({ title: 'Hover me', kind: 'info', duration: 0 });
    await fixture.whenStable();

    pointer('pointermove', 10, 0); // hover, no drag
    expect(item().style.transform).toBe('');

    pointer('pointerdown', 0, 0);
    pointer('pointermove', 40, 100);
    expect(item().style.transform).toBe('translateX(40px)');
    pointer('pointermove', 40, 200); // held still: no release velocity

    pointer('pointerup', 40, 200);
    expect(item().style.transform).toBe('');
    pointer('pointermove', 80, 300); // after release
    expect(item().style.transform).toBe('');
    expect(storeCount()).toBe(1);
  });

  it('dismisses a toast swiped past the threshold', async () => {
    store.show({ title: 'Swipe me', kind: 'info', duration: 0 });
    await fixture.whenStable();

    pointer('pointerdown', 0, 0);
    pointer('pointermove', 150, 1000); // past the 96px threshold, slowly
    pointer('pointerup', 150, 1000);

    expect(storeCount()).toBe(0);
    await fixture.whenStable();
    expect(item().classList).toContain('leaving');
  });

  describe('auto-dismiss pause', () => {
    beforeEach(() => {
      jasmine.clock().install();
      jasmine.clock().mockDate(new Date(2026, 0, 1));
    });

    afterEach(() => jasmine.clock().uninstall());

    it('pauses on hover and resumes with the time left', () => {
      store.show({ title: 'Timed', kind: 'info', duration: 1000 });
      fixture.detectChanges();

      jasmine.clock().tick(400);
      item().dispatchEvent(new PointerEvent('pointerenter'));
      fixture.detectChanges();
      expect(item().classList).toContain('paused');

      jasmine.clock().tick(5000);
      expect(storeCount()).toBe(1);

      item().dispatchEvent(new PointerEvent('pointerleave'));
      fixture.detectChanges();
      expect(item().classList).not.toContain('paused');
      jasmine.clock().tick(599);
      expect(storeCount()).toBe(1);
      jasmine.clock().tick(1);
      expect(storeCount()).toBe(0);
    });

    it('pauses while focus is inside the toast', () => {
      store.show({ title: 'Timed', kind: 'info', duration: 1000 });
      fixture.detectChanges();

      const close = item().querySelector('button') as HTMLButtonElement;
      close.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      jasmine.clock().tick(5000);
      expect(storeCount()).toBe(1);

      close.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
      jasmine.clock().tick(1000);
      expect(storeCount()).toBe(0);
    });
  });
});
