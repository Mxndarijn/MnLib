import { Component, computed, ElementRef, inject, input, OnChanges, OnInit } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { MnIconTypes } from './mn-iconTypes';
import { mnIconVariants } from './mn-iconVariants';
import { MN_ICON_MAP } from './mn-icon-map';

@Component({
  selector: 'mn-icon',
  standalone: true,
  templateUrl: './mn-icon.html',
  host: { '[class]': 'hostClasses()' },
})
export class MnIcon implements OnChanges, OnInit {
  /** Name, size and colour of the icon; `null`/`undefined` count as `{}`. */
  readonly data = input<Partial<MnIconTypes>, Partial<MnIconTypes> | null | undefined>({}, {
    transform: (value) => value ?? {},
  });

  /** Marks the SVG markup as trusted for `innerHTML`. */
  private sanitizer = inject(DomSanitizer);

  /** The host element, read for an `mnIcon<Name>` attribute. */
  private el = inject(ElementRef);

  /** The sized, sanitised SVG markup rendered into the template. */
  svgContent: SafeHtml = '';

  /** Edge length of the icon in pixels; 24 unless {@link data} sets a size. */
  get iconSize(): number {
    return this.data().size ?? 24;
  }

  /** The host's colour classes, recomputed only when {@link data} changes. */
  protected readonly hostClasses = computed(() => mnIconVariants({ color: this.data().color }));

  /** Icon name resolved from an `mnIcon<Name>` host attribute, if any. */
  private resolvedName: string | null = null;

  /** Resolves the icon named by an `mnIcon<Name>` attribute, then renders it. */
  ngOnInit(): void {
    const attrs = this.el.nativeElement.attributes;
    for (const item of Array.from<Attr>(attrs)) {
      const attr = item.name.toLowerCase();
      if (attr.startsWith('mnicon')) {
        const iconKey = attr.slice('mnicon'.length);
        for (const key of Object.keys(MN_ICON_MAP)) {
          if (key.toLowerCase() === iconKey) {
            this.resolvedName = key;
            break;
          }
        }
        if (this.resolvedName) break;
      }
    }
    this.updateContent();
  }

  /** Re-renders the SVG whenever {@link data} changes. */
  ngOnChanges(): void {
    this.updateContent();
  }

  /** Builds {@link svgContent} for the current name and size. */
  private updateContent(): void {
    const name = this.data().name ?? this.resolvedName;
    if (name) {
      const raw = MN_ICON_MAP[name];
      if (raw) {
        const size = this.iconSize;
        const isFullSvg = raw.trim().startsWith('<svg');
        if (isFullSvg) {
          const sized = raw.replace(/<svg([^>]*)>/, (_match: string, attrs: string) => {
            let updated = attrs.replace(/width="[^"]*"/, `width="${size}"`);
            updated = updated.replace(/height="[^"]*"/, `height="${size}"`);
            if (!attrs.includes('width=')) updated += ` width="${size}"`;
            if (!attrs.includes('height=')) updated += ` height="${size}"`;
            return `<svg${updated}>`;
          });
          this.svgContent = this.sanitizer.bypassSecurityTrustHtml(sized);
        } else {
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${raw}</svg>`;
          this.svgContent = this.sanitizer.bypassSecurityTrustHtml(svg);
        }
      } else {
        this.svgContent = '';
      }
    } else {
      this.svgContent = '';
    }
  }
}
