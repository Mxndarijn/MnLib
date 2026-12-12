import {
  Component,
  Input,
  OnInit,
  Type,
  ViewChild,
  ViewContainerRef,
  ComponentRef,
  TemplateRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { MnModalRef } from 'mn-angular-lib/modal-core';
import { CustomModalConfig } from 'mn-angular-lib/modal-core';
import { setComponentInputs, setModalRef } from '../mn-component-inputs';

@Component({
  selector: 'mn-custom-body-host',
  standalone: true,
  imports: [CommonModule],
  template: '<ng-container #container></ng-container>',
})
export class MnCustomBodyHostComponent implements OnInit {
  @Input() config!: CustomModalConfig;
  @Input() modalRef!: MnModalRef<unknown>;

  @ViewChild('container', { read: ViewContainerRef }) container!: ViewContainerRef;

  private componentRef?: ComponentRef<unknown>;

  ngOnInit(): void {
    setTimeout(() => this.loadContent(), 0);
  }

  private loadContent(): void {
    if (!this.container) return;

    this.container.clear();

    if (this.config.component) {
      this.attachComponent(this.config.component);
    } else if (this.config.template) {
      this.attachTemplate(this.config.template);
    }
  }

  attachComponent(component: Type<unknown>): void {
    this.componentRef = this.container.createComponent(component);

    // Inputs go through setInput, so a body may declare signal `input()`s (or `@Input()`s).
    if (this.config.inputs) {
      setComponentInputs(this.componentRef, this.config.inputs);
    }
    setModalRef(this.componentRef, this.modalRef);
  }

  attachTemplate(template: TemplateRef<unknown>): void {
    // Embedded views inherit the TemplateRef's declaration injector by default —
    // the page that declared the ng-template, not this host. That left MN_IN_MODAL
    // false inside template modal bodies, so mn-table opened a second bottom sheet
    // over the modal (F157). Pass this container's injector so the shell's
    // MN_IN_MODAL=true reaches every directive in the template.
    this.container.createEmbeddedView(
      template,
      {
        $implicit: this.modalRef,
        modalRef: this.modalRef,
      },
      { injector: this.container.injector },
    );
  }
}
