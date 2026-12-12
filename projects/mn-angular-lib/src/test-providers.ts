import { EnvironmentProviders, Provider, provideZonelessChangeDetection } from '@angular/core';

/**
 * Providers every spec's TestBed starts with (angular.json `test.options.providersFile`).
 *
 * The apps that use MnLib are zoneless, so the specs are too. zone.js is still installed (it is an
 * optional peer of `@angular/core`), and with a library build target the unit-test builder loads it
 * whenever it resolves; this keeps change detection zoneless regardless. See docs/TESTING.md.
 */
const providers: (Provider | EnvironmentProviders)[] = [provideZonelessChangeDetection()];

export default providers;
