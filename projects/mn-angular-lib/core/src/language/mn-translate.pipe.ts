import {Pipe, PipeTransform, inject} from '@angular/core';
import { MnLanguageService } from './mn-language.service';

/** Interpolation values of a translation. */
type Params = Record<string, string | number>;

/**
 * Whether two param objects carry the same values.
 * @param a One set of params.
 * @param b The other.
 * @returns True when both are absent or hold equal entries.
 */
function sameParams(a: Params | undefined, b: Params | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => a[k] === b[k]);
}

/**
 * Pipe that translates a key via MnLanguageService.
 *
 * Usage in templates:
 *   {{ 'form.email.label' | mnTranslate }}
 *   {{ 'greeting' | mnTranslate:{ name: 'World' } }}
 *
 * The pipe is impure, so a locale switch reaches it, but memoised: it only translates again when
 * the key, the params, the locale or the registered texts change. Every other change-detection
 * pass is a few comparisons. It reads the locale and revision signals on every pass, so an OnPush
 * view that uses it is marked when either changes.
 */
@Pipe({
  name: 'mnTranslate',
  standalone: true,
  pure: false,
})
export class MnTranslatePipe implements PipeTransform {
  private readonly lang = inject(MnLanguageService);

  private lastKey?: string;
  private lastParams?: Params;
  private lastLocale?: string;
  private lastRevision = -1;
  private lastValue = '';

  transform(key: string, params?: Params): string {
    const locale = this.lang.locale;
    const revision = this.lang.revision;
    if (
      key === this.lastKey &&
      locale === this.lastLocale &&
      revision === this.lastRevision &&
      sameParams(params, this.lastParams)
    ) {
      return this.lastValue;
    }
    this.lastKey = key;
    this.lastParams = params ? {...params} : undefined;
    this.lastLocale = locale;
    this.lastRevision = revision;
    this.lastValue = this.lang.translate(key, params);
    return this.lastValue;
  }
}
