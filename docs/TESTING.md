# Testing MnLib

How the library's specs are written, and why. A spec that breaks one of these rules is fixed or
removed, not kept for coverage.

## 1. Zoneless, like the apps

The apps that use MnLib run without zone.js, so the specs do too: `src/test-providers.ts` (the
test target's `providersFile`) gives every TestBed `provideZonelessChangeDetection()`. zone.js is
still installed as an optional peer of `@angular/core`, and the unit-test builder loads it for a
library target, so the providers file is what keeps the tests zoneless: don't remove it. A component
that only repainted because zone.js happened to tick fails here instead of in an app.

- Don't add `zone.js` back to the test polyfills, and don't use `fakeAsync`, `tick`, `flush` or
  `waitForAsync` (they need zone.js).
- For time, prefer an awaited real short delay (a 300 ms debounce: wait 350 ms). Fake timers
  (`vi.useFakeTimers()`) also mock the `setTimeout` Angular's zoneless scheduler renders with, so
  under them `whenStable()` never settles; use them only for pure timers (a store, a toast
  countdown), render with `fixture.detectChanges()` while they are on, and `vi.useRealTimers()` in
  `afterEach`. Turn them on before the timer starts.
- `vi.spyOn` calls through to the real function, unlike Jasmine's `spyOn`. To stub, add
  `.mockImplementation(...)` or `.mockReturnValue(...)`; `src/test-setup.ts` runs `vi.restoreAllMocks()` after every test.
- `provideZonelessChangeDetection()` in a spec is redundant (the providers file has it); leave it
  out of new specs.

## 2. Drive it like a consumer, through a host

A component is tested the way an app uses it: from a host component's template, with its public
inputs, outputs and DOM.

- **Host state is signals.** A host field that the template binds is a `signal`, and the test
  changes it with `.set()`. A plain field changed from the test is invisible to zoneless change
  detection, so the template keeps the old value (or throws NG0100).
- **Inputs without a host:** `fixture.componentRef.setInput('name', value)`, never
  `componentInstance.name = value` (a signal input cannot be assigned, and a plain assignment does
  not mark the view).
- **Wait for rendering with `await fixture.whenStable()`.** `fixture.detectChanges()` is fine to
  force a first render or after a synchronous event, but a test must not depend on calling it
  twice.
- **Put the trigger on screen before opening an overlay.** Select, multi-select, dropdown and the
  row ⋯ menu close themselves when their trigger leaves the viewport or the page scrolls, as they
  should for a user. In a test the host can sit below the fold (nodes left by earlier specs), so
  scroll the trigger into view and wait two frames *before* the opening click, never while it is
  open: that scroll would close it.
- **Act through the DOM**: click the button, type into the input, dispatch the key on the element
  that has focus. Call a public method directly only when there is no user gesture for it
  (`modalRef.update()`, `store.load()`).

## 3. Assert the contract, not the code

Every test pins something a consumer relies on and that an innocent-looking change could break.

- **Assert what a user or consumer sees**: rendered text, ARIA state (`aria-expanded`,
  `aria-selected`, `role`), focus, emitted outputs, the value a form control receives, what a
  public method returns.
- **Don't mirror the implementation**: no assertions on private fields, on the exact order of
  internal calls, or on a long list of utility classes copied from the variants file. A styling test
  checks the one or two classes that carry the behaviour (the colour of a variant, `hidden` vs
  shown), not the whole class string.
- **Don't test the framework**: that a signal holds what was set, that `@Input` exists, that a
  component "should create".
- **No "it's gone" tests**: when a feature is removed, its tests go with it, including tests that
  only check the old option or file no longer exists. Keep tests that guard real behaviour, such as
  an old config shape still loading safely.
- **One behaviour per test, no duplicates**: a scenario covered by another spec is deleted, not
  copied. Prefer one integration spec through the public API over three unit specs of private
  helpers.

## 4. Coverage

`angular.json` (`coverageThresholds`) holds a coverage gate. Rewrite low-value tests in place so the branches they
exercise keep running; delete a test only when another one covers the same branch, or when the code
it covered is gone.

## 5. Runner

Vitest in browser mode (`@angular/build:unit-test`, Playwright's headless Chromium), so layout,
focus, `ResizeObserver` and `matchMedia` are real. The viewport is pinned to 800x600 in
`angular.json`; a spec that needs a phone width stubs `matchMedia` or sizes its own container.
Coverage thresholds live in `angular.json` (`coverageThresholds`); ratchet them up by hand when
coverage rises, never lower them to make a PR pass.

```
npx ng test mn-angular-lib --watch=false                       # everything
npx ng test mn-angular-lib --watch=false --include="forms/**/*.spec.ts"  # one entry point
npx ng test mn-angular-lib --watch=false --coverage            # with the CI gate
```

A first run on a new machine needs the browser: `npx playwright install chromium-headless-shell`.
