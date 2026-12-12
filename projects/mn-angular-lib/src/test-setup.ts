import { afterEach, vi } from 'vitest';

/**
 * Runs before every spec file (angular.json `test.options.setupFiles`).
 *
 * `vi.spyOn` spies on shared objects (`document`, `window`, prototypes) would otherwise survive into
 * the next test, where a fresh spy wraps the stale one. Restoring them after each test keeps every
 * test starting from the real browser APIs. See docs/TESTING.md.
 */
afterEach(() => {
  vi.restoreAllMocks();
});
