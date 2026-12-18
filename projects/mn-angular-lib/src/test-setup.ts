import { TestBed } from '@angular/core/testing';
import { afterEach, vi } from 'vitest';
// Loaded here, before any test or hook has a timeout running. The test build serves npm packages
// unlinked, so the first import of `@lucide/angular` JIT-compiles all ~2200 of its icon components:
// 9 to 25 s, once per run. Whatever imports it first pays that. A static import pays it while the
// spec file loads, which has no timeout, but `MnModalService.preload()` reaches it through the lazy
// `modal-ui` import inside a hook or test, and there it ran into the 30 s hook timeout.
import '@lucide/angular';

/**
 * Runs before every spec file (angular.json `test.options.setupFiles`).
 *
 * `vi.spyOn` spies on shared objects (`document`, `window`, prototypes) would otherwise survive into
 * the next test, where a fresh spy wraps the stale one. Restoring them after each test keeps every
 * test starting from the real browser APIs. See docs/TESTING.md.
 *
 * The testing module is torn down first. Vitest runs `afterEach` hooks in reverse order, so the
 * builder's own TestBed teardown (registered before this file) would otherwise run after the
 * restore, and every `ngOnDestroy` would meet the real APIs instead of the test's stubs. A wizard
 * then unwinds its history entries with the real `history.go`, and the late popstate lands on the
 * next test's wizard, which reads it as browser Back and dismisses. Resetting twice is harmless.
 */
afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
});
