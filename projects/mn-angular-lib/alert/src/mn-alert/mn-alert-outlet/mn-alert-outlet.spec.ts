import { Component, TemplateRef, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MnAlertOutletComponent } from './mn-alert-outlet';
import { MnAlertStore } from '../mn-alert.store';

@Component({
  standalone: true,
  imports: [MnAlertOutletComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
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
class HostComponent {
  @ViewChild('tpl', { static: true }) tpl!: TemplateRef<unknown>;
}

@Component({
  standalone: true,
  imports: [MnAlertOutletComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: ` <mn-alert-outlet></mn-alert-outlet>`,
})
class DefaultCardHostComponent {}

describe('MnAlertOutletComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let _host: HostComponent;
  let store: MnAlertStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [MnAlertStore],
    }).compileComponents();

    store = TestBed.inject(MnAlertStore);
    fixture = TestBed.createComponent(HostComponent);
    _host = fixture.componentInstance;
  });

  function queryAllAlerts() {
    return fixture.debugElement.queryAll(By.css('.alert-item'));
  }

  it('renders alerts from the store using the provided template context', () => {
    store.show({ title: 'A', kind: 'info' });
    store.show({ title: 'B', kind: 'success' });

    fixture.detectChanges();

    const items = queryAllAlerts();
    expect(items.length).toBe(2);
    const titles = items.map((el) => el.nativeElement.querySelector('.title')!.textContent.trim());
    expect(titles).toEqual(['A', 'B']);
  });

  it('dismiss in context removes the alert once its leave animation finishes', fakeAsync(() => {
    const _id1 = store.show({ title: 'A', kind: 'info' });
    store.show({ title: 'B', kind: 'success' });

    fixture.detectChanges();

    // Dismiss first one via button
    const firstDismissBtn = fixture.debugElement.queryAll(By.css('.dismiss'))[0];
    firstDismissBtn.triggerEventHandler('click', {});

    fixture.detectChanges();

    // The card animates out before its node is dropped; advance past the exit duration.
    tick(400);
    fixture.detectChanges();

    const items = queryAllAlerts();
    const titles = items.map((el) => el.nativeElement.querySelector('.title')!.textContent.trim());
    expect(titles).toEqual(['B']);
  }));
});

describe('MnAlertOutletComponent countdown bar', () => {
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

  function progressBars(): HTMLElement[] {
    return fixture.debugElement
      .queryAll(By.css('.mn-alert-progress-bar'))
      .map((el) => el.nativeElement as HTMLElement);
  }

  it('runs the bar over the alert lifetime', () => {
    store.show({ title: 'Timed', kind: 'info', duration: 5000 });
    fixture.detectChanges();

    const bars = progressBars();
    expect(bars.length).toBe(1);
    expect(bars[0].style.animationDuration).toBe('5000ms');
  });

  it('omits the bar for an alert that never auto-dismisses', () => {
    store.show({ title: 'Sticky', kind: 'info', duration: 0 });
    fixture.detectChanges();

    expect(progressBars().length).toBe(0);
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
    return fixture.debugElement.query(By.css('.mn-alert-item')).nativeElement as HTMLElement;
  }

  /** The number of alerts the store holds right now. */
  function storeCount(): number {
    let count = 0;
    store.alerts$.subscribe((list) => (count = list.length)).unsubscribe();
    return count;
  }

  it("applies the caller's cssClass to the toast alongside the variant classes", () => {
    store.show({ title: 'Styled', kind: 'info', cssClass: 'my-toast another-class' });
    fixture.detectChanges();

    const card = item().querySelector('.mn-alert-inner > div') as HTMLElement;
    expect(card.classList).toContain('my-toast');
    expect(card.classList).toContain('another-class');
    expect(card.classList).toContain('relative');
    expect(card.classList).not.toContain('extra');
  });

  it('does not listen for pointer moves on a toast until a drag starts', () => {
    store.show({ title: 'Hover me', kind: 'info', duration: 0 });
    fixture.detectChanges();
    const outlet = fixture.debugElement.query(By.directive(MnAlertOutletComponent))
      .componentInstance as MnAlertOutletComponent;
    const move = spyOn(outlet, 'onPointerMove').and.callThrough();
    // A synthetic pointer id cannot really be captured; the capture itself is not under test.
    item().setPointerCapture = () => undefined;

    item().dispatchEvent(new PointerEvent('pointermove', { clientX: 10, bubbles: true }));
    expect(move).not.toHaveBeenCalled();

    item().dispatchEvent(new PointerEvent('pointerdown', { clientX: 0, button: 0, bubbles: true }));
    item().dispatchEvent(new PointerEvent('pointermove', { clientX: 40, clientY: -40, bubbles: true }));
    expect(move).toHaveBeenCalledTimes(1);
    expect(item().style.transform).not.toBe('');

    item().dispatchEvent(new PointerEvent('pointerup', { clientX: 40, clientY: -40, bubbles: true }));
    item().dispatchEvent(new PointerEvent('pointermove', { clientX: 80, bubbles: true }));
    expect(move).toHaveBeenCalledTimes(1);
  });

  it('pauses the auto-dismiss on hover and resumes with the time left', fakeAsync(() => {
    store.show({ title: 'Timed', kind: 'info', duration: 1000 });
    fixture.detectChanges();

    tick(400);
    item().dispatchEvent(new PointerEvent('pointerenter'));
    fixture.detectChanges();
    expect(item().classList).toContain('paused');

    tick(5000);
    expect(storeCount()).toBe(1);

    item().dispatchEvent(new PointerEvent('pointerleave'));
    fixture.detectChanges();
    expect(item().classList).not.toContain('paused');
    tick(599);
    expect(storeCount()).toBe(1);
    tick(1);
    expect(storeCount()).toBe(0);
    tick(400); // drain the leave animation
  }));

  it('pauses the auto-dismiss while focus is inside the toast', fakeAsync(() => {
    store.show({ title: 'Timed', kind: 'info', duration: 1000 });
    fixture.detectChanges();

    const close = item().querySelector('button') as HTMLButtonElement;
    close.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    tick(5000);
    expect(storeCount()).toBe(1);

    close.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    tick(1000);
    expect(storeCount()).toBe(0);
    tick(400);
  }));
});
