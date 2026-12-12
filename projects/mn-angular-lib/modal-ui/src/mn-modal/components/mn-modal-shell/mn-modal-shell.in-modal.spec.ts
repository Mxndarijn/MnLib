import { Component, inject, TemplateRef, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { By } from '@angular/platform-browser';
import { MnModalShellComponent } from './mn-modal-shell.component';
import { MN_IN_MODAL, ModalBuilder, ModalConfig, MnModalRef } from 'mn-angular-lib';

/** A custom modal body that records whether it can tell it is in a modal. */
@Component({
  standalone: true,
  template: '<p>probe</p>',
})
class ProbeComponent {
  readonly inModal = inject(MN_IN_MODAL);
}

/** Probe used from an ng-template declared outside the modal shell. */
@Component({
  selector: 'mn-lib-template-probe',
  standalone: true,
  template: '<p>probe</p>',
})
class TemplateProbeComponent {
  readonly inModal = inject(MN_IN_MODAL);
}

/**
 * Declares an ng-template on a page-like host (outside the modal). The probe inside
 * that template must still see MN_IN_MODAL once the shell embeds it — otherwise
 * mn-table in a template modal body opens a second bottom sheet (F157).
 */
@Component({
  standalone: true,
  imports: [TemplateProbeComponent],
  template: `
    <ng-template #body>
      <mn-lib-template-probe />
    </ng-template>
  `,
})
class TemplateBodyHostComponent {
  @ViewChild('body', { static: true })
  body!: TemplateRef<unknown>;
}

/**
 * Everything a modal renders can tell it is in one, without the consumer passing anything.
 * mn-table relies on it to skip its own bottom sheet in a modal body; a body component is
 * created inside the shell's view, so it must inherit the shell's provider.
 */
describe('MnModalShellComponent MN_IN_MODAL', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        MnModalShellComponent,
        HttpClientTestingModule,
        TemplateBodyHostComponent,
        TemplateProbeComponent,
      ],
    }).compileComponents();
  });

  /** Renders a shell for `config` and waits for the custom body host, which attaches on a timeout. */
  async function renderShell(
    config: ModalConfig,
  ): Promise<ComponentFixture<MnModalShellComponent>> {
    const fixture = TestBed.createComponent(MnModalShellComponent);
    fixture.componentRef.setInput('config', config);
    fixture.componentRef.setInput('modalRef', {
      dismiss: () => undefined,
    } as unknown as MnModalRef);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    return fixture;
  }

  it('is false outside a modal', () => {
    expect(TestBed.inject(MN_IN_MODAL)).toBe(false);
  });

  it('is true for a custom body rendered by the shell', async () => {
    const config = ModalBuilder.custom()
      .title('T')
      .component(ProbeComponent)
      .build() as unknown as ModalConfig;
    const fixture = await renderShell(config);

    const probe = fixture.debugElement.query(By.directive(ProbeComponent));
    expect(probe).not.toBeNull();
    expect((probe.componentInstance as ProbeComponent).inModal).toBe(true);
  });

  it('is true for an ng-template body declared outside the shell', async () => {
    const host = TestBed.createComponent(TemplateBodyHostComponent);
    host.detectChanges();

    const config = ModalBuilder.custom()
      .title('T')
      .template(host.componentInstance.body)
      .build() as unknown as ModalConfig;
    const fixture = await renderShell(config);

    const probe = fixture.debugElement.query(By.directive(TemplateProbeComponent));
    expect(probe).not.toBeNull();
    expect((probe.componentInstance as TemplateProbeComponent).inModal).toBe(true);
  });
});
