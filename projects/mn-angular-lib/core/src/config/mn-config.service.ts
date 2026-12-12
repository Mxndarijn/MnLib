import {inject, Injectable, isDevMode, signal} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {firstValueFrom} from 'rxjs';
import {MnConfigFile, MnConfigSettings} from './mn-config.types';
import {isTranslatable, MnLanguageConfig, MnLanguageService} from '../language';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.prototype.toString.call(value) === '[object Object]'
  );
}

/**
 * Parses a config file. Strict JSON goes through `JSON.parse`; only a file that needs JSON5
 * syntax (comments, unquoted keys, trailing commas) loads the `json5` parser, as its own chunk.
 * A static import put the CommonJS `json5` package (~32 kB) into every consumer's startup bundle.
 *
 * @param text The raw file content.
 * @returns The parsed value.
 */
export async function parseConfigText(text: string): Promise<unknown> {
  try {
    return JSON.parse(text);
  } catch {
    const { default: JSON5 } = await import('json5');
    return JSON5.parse(text);
  }
}

@Injectable({ providedIn: 'root' })
export class MnConfigService {
  private readonly http = inject(HttpClient);

  private _config: MnConfigFile | null = null;
  private _settings: MnConfigSettings = {};
  private _debugMode = false;

  /** Reactive version counter — incremented on every config load. */
  private _configVersion = signal(0);
  readonly configVersion = this._configVersion.asReadonly();

  private readonly lang = inject(MnLanguageService);

  /** General settings from the config file (version, name, etc.). */
  get settings(): Readonly<MnConfigSettings> {
    return this._settings;
  }

  /**
   * Load the configuration JSON from the provided URL and cache it in memory.
   * Consumers should typically call this via the APP_INITIALIZER helper.
   */
  async load(url: string, debugMode = false): Promise<void> {
    this._debugMode = debugMode && isDevMode();
    this.lang.setDebug(debugMode);
    let text: string;

    try {
      text = await firstValueFrom(
        this.http.get(url, { responseType: 'text' })
      );
    } catch (err) {
      console.warn(`[MnConfig] Failed to load config from ${url}`, err);
      this._config = { defaults: {}, overrides: {} };
      return;
    }

    let json: unknown;

    try {
      json = await parseConfigText(text);
    } catch (err) {
      console.warn(`[MnConfig] Failed to parse JSON5 from ${url}`, err, text);
      json = {};
    }

    const cfg = (isPlainObject(json) ? json : {}) as Record<string, unknown>;
    const defaults = isPlainObject(cfg['defaults']) ? cfg['defaults'] : {};
    const overrides: Record<string, unknown> = isPlainObject(cfg['overrides']) ? cfg['overrides'] : {};

    const settings: MnConfigSettings = isPlainObject(cfg['settings']) ? cfg['settings'] as MnConfigSettings : {};

    this._config = { settings, defaults, overrides };
    this._settings = settings;

    // Bootstrap language service from config if a "language" section is present.
    // This avoids circular dependency: config reads raw language settings and
    // pushes them into the language service (language service never imports config).
    const langCfg = cfg['language'];
    if (isPlainObject(langCfg) && typeof langCfg['urlPattern'] === 'string') {
      const lc = langCfg as MnLanguageConfig;
      if (this._debugMode) {
        console.log(`[MnConfig] Applying language config from file`, lc);
      }
      this.lang.configure(lc.urlPattern);
      const effectiveLocale = this.lang.resolveLocaleForDomain(lc.domainLocaleMap, lc.defaultLocale);
      const localesToLoad = Array.from(new Set([...(lc.preload ?? []), effectiveLocale]));
      await Promise.all(localesToLoad.map(l => this.lang.loadLocale(l)));
      await this.lang.setLocale(effectiveLocale);
    }

    this._configVersion.update(v => v + 1);
  }

  /**
   * Load configuration from a pre-parsed object (no HTTP fetch).
   * Used for live preview scenarios where config is pushed via postMessage.
   * Optionally re-bootstraps the language service if a `language` section is present.
   */
  async loadFromObject(config: Record<string, unknown>, bootstrapLanguage = false): Promise<void> {
    const defaults = isPlainObject(config['defaults']) ? config['defaults'] : {};
    const overrides = isPlainObject(config['overrides']) ? config['overrides'] : {};
    const settings: MnConfigSettings = isPlainObject(config['settings']) ? config['settings'] as MnConfigSettings : {};

    this._config = { settings, defaults, overrides };
    this._settings = settings;

    if (bootstrapLanguage) {
      const langCfg = config['language'];
      if (isPlainObject(langCfg) && typeof langCfg['urlPattern'] === 'string') {
        const lc = langCfg as MnLanguageConfig;
        if (this._debugMode) {
          console.log(`[MnConfig] Applying language config from object`, lc);
        }
        this.lang.configure(lc.urlPattern);
        const effectiveLocale = this.lang.resolveLocaleForDomain(lc.domainLocaleMap, lc.defaultLocale);
        const localesToLoad = Array.from(new Set([...(lc.preload ?? []), effectiveLocale]));
        await Promise.all(localesToLoad.map(l => this.lang.loadLocale(l)));
        await this.lang.setLocale(effectiveLocale);
      }
    }

    this._configVersion.update(v => v + 1);
  }


  /**
   * Resolve a configuration object for a component, optionally scoped to a section path
   * and optionally overridden by an instance id.
   */
  resolve<T extends object = Record<string, unknown>>(
    componentName: string,
    sectionPath: string[] = [],
    instanceId?: string,
  ): T {
    const baseConfig: Record<string, unknown> = isPlainObject(this._config?.defaults)
      ? (isPlainObject((this._config as MnConfigFile).defaults[componentName])
          ? { ...(this._config as MnConfigFile).defaults[componentName] as Record<string, unknown> }
          : {})
      : {};

    const leaf = this.walkOverrides(this._config?.overrides ?? {}, sectionPath);

    let resolved: Record<string, unknown> = baseConfig;

    if (leaf && isPlainObject((leaf as Record<string, unknown>)[componentName])) {
      resolved = this.deepMerge(resolved, (leaf as Record<string, unknown>)[componentName] as Record<string, unknown>);
    }

    if (instanceId) {
      const instKey = `#${instanceId}`;
      if (leaf && isPlainObject((leaf as Record<string, unknown>)[instKey])) {
        resolved = this.deepMerge(resolved, (leaf as Record<string, unknown>)[instKey] as Record<string, unknown>);
      }
    }

    if (this._debugMode) {
      console.debug(`[MnConfig] Resolving for ${componentName}`, {
        sectionPath,
        instanceId,
        resolved,
      });
    }

    return this.resolveTranslatables(resolved) as T;
  }

  /**
   * Walk the overrides nested object using the provided section path and return the leaf node.
   * If any segment is missing or the current node is not a plain object, returns undefined.
   */
  walkOverrides(overridesRoot: unknown, sectionPath: string[]): unknown | undefined {
    let node: unknown = overridesRoot;
    for (const segment of sectionPath) {
      if (!isPlainObject(node)) return undefined;
      node = (node as Record<string, unknown>)[segment];
      if (node === undefined) return undefined;
    }
    return node;
  }

  /**
   * Recursively walk a resolved config object and replace any `{ $translate: "key" }` markers
   * with their translated values from MnLanguageService.
   */
  private resolveTranslatables(obj: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (isTranslatable(value)) {
        out[key] = this.lang.translate(value.$translate, value.params);
      } else if (Array.isArray(value)) {
        out[key] = value.map(item => {
          if (isTranslatable(item)) {
            return this.lang.translate(item.$translate, item.params);
          } else if (isPlainObject(item)) {
            return this.resolveTranslatables(item as Record<string, unknown>);
          }
          return item;
        });
      } else if (isPlainObject(value)) {
        out[key] = this.resolveTranslatables(value as Record<string, unknown>);
      } else {
        out[key] = value;
      }
    }
    return out;
  }

  /**
   * Deep merge two plain-object trees. Arrays and non-plain values are replaced by the patch.
   * Does not mutate inputs; returns a new object.
   */
  deepMerge<A extends Record<string, unknown>, B extends Record<string, unknown>>(base: A, patch: B): A & B {
    const out: Record<string, unknown> = {...base};
    for (const key of Object.keys(patch)) {
      const bVal = base[key];
      const pVal = patch[key];

      if (isPlainObject(bVal) && isPlainObject(pVal)) {
        out[key] = this.deepMerge(bVal, pVal);
      } else {
        // replace for arrays, primitives, null, undefined, and non-plain objects
        out[key] = pVal;
      }
    }
    return out as A & B;
  }
}
