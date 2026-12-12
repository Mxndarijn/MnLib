# Migrating to mn-angular-lib 3.0

v3 makes collections signal-native, adds defaults and a built-in empty state, lets modal builders
take translation keys, and moves the hot components onto signal inputs. Every breaking change
below has a mechanical before → after. Items marked **(optional)** are new conveniences: v2 code
keeps working there.

Bump the dependency first:

```jsonc
// package.json
"mn-angular-lib": "^3.0.0"
```

---

## 1. Collections (table, list, grid)

### 1.1 `dataRows: BehaviorSubject<T[]>` → `rows: Signal<T[]>` (breaking)

The data source holds a signal; the collection repaints whenever it changes. Nothing has to be
pushed through a subject, and nothing has to emit after a state change any more.

```ts
// before
dataRows = new BehaviorSubject<User[]>([]);
dataSource = { dataRows: this.dataRows, columns, … };
this.dataRows.next(users);
const current = this.dataRows.value;

// after
rows = signal<User[]>([]);
dataSource = { rows: this.rows, columns, … };
this.rows.set(users);
const current = this.rows();
```

Remove `BehaviorSubject` imports that only served this, and any `effect()` that copied a signal
into `dataRows` — pass the signal (or a `computed`) as `rows` directly:

```ts
// before
effect(() => this.dataRows.next(this.store.members()));
// after
dataSource = { rows: this.store.members, … };   // or rows: computed(() => …)
```

### 1.2 `state` and `totalItems` are signals (breaking)

```ts
// before
dataSource = { …, state: MnCollectionState.LOADING, totalItems: 0 };
this.dataSource.state = MnCollectionState.RETRIEVED;
this.dataSource.totalItems = meta.totalItems;
this.dataRows.next(data);              // needed so the zoneless view repainted

// after
state = signal(MnCollectionState.LOADING);
totalItems = signal<number | undefined>(undefined);
dataSource = { …, state: this.state, totalItems: this.totalItems };
this.state.set(MnCollectionState.RETRIEVED);
this.totalItems.set(meta.totalItems);
```

Both are optional: no `state` means RETRIEVED, no `totalItems` means "count the rows". Templates
that read `dataSource.state` now call it: `dataSource.state?.()`. Easiest is to let
`MnCollectionStore` (1.3) own all three signals.

### 1.3 App `loadCollection` / `markCollectionLoading` → `MnCollectionStore` (replaces app helper)

`mn-angular-lib/collection` now ships what `frontend/src/app/utils/collection-loader.ts` did,
signal-based, with the same stale-while-revalidate behaviour (skeletons only while there are no
rows yet) and three differences:

- A response overtaken by a newer load is dropped, and the `AbortSignal` `load` hands its
  `fetch` is aborted, so the request can be cancelled (`fetch(url, { signal })`, or
  `takeUntil(fromEvent(signal, 'abort'))` on an `HttpClient` call).
- A failed **refresh** (rows on screen, not marked loading) keeps those rows and only calls
  `onError`; the toast says what went wrong and the list stays usable.
- A failed first load, or a failed load after `markLoading()` (a page change), empties the rows
  and turns the state ERROR, as before.

```ts
// before
dataRows = new BehaviorSubject<Guest[]>([]);
dataSource = { dataRows: this.dataRows, state: MnCollectionState.LOADING, totalItems: 0, columns, … };
await loadCollection(this.dataSource, async () => {
  const r = await this.api.list({ page, limit });
  return { data: r.data, totalItems: r.meta.totalItems };
}, (e) => this.errorHandler.handleError('Failed to load guests', e));
markCollectionLoading(this.dataSource);

// after
import { MnCollectionStore } from 'mn-angular-lib';
readonly guests = new MnCollectionStore<Guest>();          // starts LOADING
dataSource = { ...this.guests.source, columns, … };         // rows + state + totalItems
await this.guests.load(async () => {
  const r = await this.api.list({ page, limit });
  return { data: r.data, totalItems: r.meta.totalItems };   // or just return r.data (an array)
}, (e) => this.errorHandler.handleError('Failed to load guests', e));
this.guests.markLoading();
```

Other store members: `set(rows, total?)`, `update(rows => …)` (optimistic edits), and
`load()` resolves to `true` when its result was applied. `new MnCollectionStore(initialRows)`
starts RETRIEVED. Delete `utils/collection-loader.ts` once nothing imports it.

### 1.4 Server-paged tables → `MnPagedCollection` (optional, recommended)

The page / page size / search / column-filter bookkeeping most paged pages repeat:

```ts
// before
private pageSize = DEFAULT_PAGE_SIZE;
protected searchTerm = '';
dataSource = {
  dataRows: this.dataRows, state: MnCollectionState.LOADING, totalItems: 0,
  paginationMode: 'paginated', pageSize: DEFAULT_PAGE_SIZE, pageSizeOptions: PAGE_SIZE_OPTIONS,
  onPageChange: (p) => this.loadPage(p),
  onServerSearch: (s) => { this.searchTerm = s; this.loadPage(1); },
  onPageSizeChange: (n) => { this.pageSize = n; this.loadPage(1); },
  columns, …
};
ngOnInit() { this.loadPage(1); }

// after
import { MnPagedCollection } from 'mn-angular-lib';
readonly guests = new MnPagedCollection<Guest>({
  pageSize: DEFAULT_PAGE_SIZE,
  pageSizeOptions: PAGE_SIZE_OPTIONS,
  load: async ({ page, pageSize, search, filters }) => {
    const r = await this.api.list({ page, limit: pageSize, search: search || undefined });
    return { data: r.data, totalItems: r.meta.totalItems };
  },
  onError: (e) => this.errorHandler.handleError('Failed to load guests', e),
});
dataSource = { ...this.guests.source, columns, … };
ngOnInit() { void this.guests.reload(); }
```

Page, size, search and filter changes show the skeleton at once and reload; everything but a page
change returns to page 1. `load` gets an `AbortSignal` as its second argument, aborted when a
newer query overtakes it. The collection hands `onServerSearch` the term once typing pauses
(300 ms, as the client search always did), not on every keystroke. Current values: `guests.page()`, `pageSize()`, `search()`,
`filters()`, or `guests.query`. Use `guests.search()` wherever the page used `searchTerm`.

### 1.5 `selectedRows` is a `WritableSignal<T[]>` (breaking)

```ts
// before
selectedRows = new BehaviorSubject<User[]>([]);
this.selectedRows.subscribe(rows => …);
// after
selectedRows = signal<User[]>([]);
// read with this.selectedRows(), react with computed()/effect()
```

### 1.6 Drop boilerplate the library now defaults (optional cleanup)

| Remove | Because |
|---|---|
| `getID: (row) => row.id` | default is `String(row.id)` — keep `getID` only for another key |
| `header: ''` on a column | `header` is optional |
| `sortType: ColumnSortType.NONE` | omitted means not sortable |
| `emptyMessage: ''` | optional (use `empty`, 1.8) |
| `totalItems: 0` | optional; the store / paged collection sets it |
| `state: MnCollectionState.LOADING` | `MnCollectionStore` starts LOADING |

### 1.7 `actionsColumn(...)` (optional)

```ts
// before
{ key: 'actions', header: '', headerKey: 'common.actions', align: 'left', actions: [edit, remove] }
// after
import { actionsColumn } from 'mn-angular-lib';
actionsColumn<User>([edit, remove])                 // headerKey 'common.actions', left-aligned
actionsColumn<User>([edit], { width: '6rem' })      // any column option overrides
```

Make sure `common.actions` exists in the app's translations.

### 1.8 Built-in empty state `empty: {…}` (optional, replaces the app's `#emptyState` template)

The collection renders icon, title, one sentence and an optional action itself, and switches to a
"nothing matched" variant while a search (or, on tables, a column filter) narrows the rows — no
`searchTerm` tracking needed.

```ts
// before (ts)
@ViewChild('emptyState', { static: true }) emptyState!: TemplateRef<unknown>;
protected searchTerm = '';
dataSource = { …, emptyMessage: '', emptyTemplate: this.emptyState, emptyIcon: ICONS.UserPlus };
```
```html
<!-- before (html) -->
<ng-template #emptyState>
  <app-empty-state messageKey="emptyState.myGuests.title" descriptionKey="emptyState.myGuests.body" [noMatch]="!!searchTerm">
    <svg [lucideIcon]="icons.UserPlus" [size]="26" class="opacity-30"></svg>
  </app-empty-state>
</ng-template>
```
```ts
// after (ts only; delete the ng-template and the @ViewChild)
dataSource = {
  …,
  empty: {
    titleKey: 'emptyState.myGuests.title',
    bodyKey: 'emptyState.myGuests.body',
    icon: ICONS.UserPlus,
    noMatch: { titleKey: 'emptyState.noMatch.title', bodyKey: 'emptyState.noMatch.body' },
    // action: { labelKey: 'guests.createRequest', icon: ICONS.Plus, run: () => this.create() },
  },
};
```

`noMatch` defaults to the keys `mnCollection.noMatchTitle` / `mnCollection.noMatchBody` (English
fallback when missing); pass the app's own keys as above, or `noMatch: false` to always show the
plain empty state. The legacy `emptyMessage` fallback key is `mnCollection.empty`. An
`emptyTemplate` still wins over `empty`, so pages can move one at a time. Because `empty` lives
in the data source (built in `ngOnInit`), pages that built the data source in `ngAfterViewInit`
only for the template can move it back to `ngOnInit`.

---

### 1.9 Smaller behaviour changes

- **Load-more rows land in your signal.** With `loadAdditionalRows`, the rows it returns are
  merged by id into `rows` when `rows` is writable (a `signal` or a store's `rows`), as v2
  pushed them into `dataRows`; a later `store.update(...)` sees them and keeps them. A read-only
  `rows` (a `computed`) keeps them inside the collection, across changes of its source.
- **The data source is no longer written into.** `errorMessage`, `searchPlaceholder` and
  `labels.*` are no longer filled from their `…Key` on your object; the collection translates
  them at render time. Code that read `dataSource.errorMessage` back to get the translated text
  should call `lang.t(dataSource.errorMessageKey)` itself.
- **A data source may be swapped.** Binding a new object to `[dataSource]` re-reads its settings
  and rows and starts again at page 1.
- **Rows need an id.** Without `getID`, a row's id is `String(row.id)`; a dev build logs one
  console error when a row has none, since rows that share the id `"undefined"` break tracking
  and select together.

## 2. Modals

### 2.1 Translation keys instead of `lang.t(...)` (optional, recommended)

Every text in a modal config now has a `…Key` twin. The service translates keys when the modal
opens (and again on `ref.update(...)`), so configs no longer need `MnLanguageService`.

| before | after |
|---|---|
| `.title(this.lang.t('k'))` | `.titleKey('k')` |
| `.subtitle(this.lang.t('k'))` / `.description(…)` | `.subtitleKey('k')` / `.descriptionKey('k')` |
| `.message(this.lang.t('k'))` (confirmation) | `.messageKey('k')` |
| `{ …, label: this.lang.t('k') }` (any field) | `{ …, labelKey: 'k' }` |
| `placeholder: this.lang.t('k')` | `placeholderKey: 'k'` (likewise `searchPlaceholderKey`, `collapsePlaceholderKey`, `allSelectedPlaceholderKey`, `dropzoneHintKey`, `dropActiveHintKey`, `replaceLabelKey`, `removeLabelKey`, `unitKey`) |
| options `{ label: this.lang.t('k'), value }` | `{ labelKey: 'k', value }` |
| `confirmAction({ label: this.lang.t('k'), … })` | `confirmAction({ labelKey: 'k', … })` (same for `cancelAction`, footer actions) |
| `.addStep(this.lang.t('k'), s => …)` (wizard) | `.addStepKey('k', s => …)`; in a step `s.titleKey('k')`, `s.nextLabelKey('k')`, `s.backLabelKey('k')` |
| `.i18n({ submit: this.lang.t('k'), cancel: … })` | `.i18n({ submitKey: 'k', cancelKey: … })` |
| field group `{ title: this.lang.t('k'), … }` | `{ titleKey: 'k', descriptionKey: 'k2', … }` (object form; the `fieldGroup(title, fn)` string overload has no key variant) |

Keep `lang.t(...)` where the text needs parameters (`lang.t('k', { name })`) — keys carry no
params. When both are set, the key wins (its translation overwrites the literal).
`ConfirmationModalConfig.message` stays a required `string` in the type (the builder defaults it to
`''`), so hand-written confirmation configs that use `messageKey` pass `message: ''`.

Only the known texts are filled from their key (`title`, `subtitle`, `description`,
`message`, `label`, `placeholder`, the step and file-field labels, and the `i18n` labels); any
other property that ends in `Key` is left alone. The modal fills them into its own copy of the
config: your field, option and action objects are never written into, so a constant shared by
several modals stays as you wrote it. Change a field after opening through `modalRef.update()`,
not by mutating the object you passed in.

### 2.2 Field helpers `mnField` (optional)

```ts
import { mnField } from 'mn-angular-lib';

// before
.field({ kind: FieldKind.TEXT, key: 'name', label: this.lang.t('members.name'),
         validators: [Validators.required, Validators.maxLength(100)] })
.field({ kind: FieldKind.SELECT, key: 'role', label: this.lang.t('members.role'),
         options: Object.values(MemberRole).map(v => ({ value: v, label: this.lang.t('roles.' + v) })) })

// after
.field(mnField.text('name', 'members.name', { required: true, max: 100 }))
.field(mnField.enumSelect('role', 'members.role', MemberRole, 'roles.'))
```

Helpers: `text`, `textarea`, `password` (`min`/`max` = lengths), `number` (`min`/`max` = bounds
plus validators), `checkbox` (`required` → `requiredTrue`), `date`, `datetime`, `file`,
`select(key, labelKey, options)`, `multiSelect(…)`, `enumSelect` / `enumMultiSelect(key,
labelKey, Enum, keyPrefix, { keyOf: v => v.toLowerCase() })`. The last argument takes any other
field setting (`readOnly`, `visibleWhen`, extra `validators`, …). `enumOptions(Enum, prefix)`
gives just the options.

### 2.3 Modal bodies may use signal `input()` (behaviour change)

Custom component bodies (`.component(X).inputs({...})`) and custom field components now receive
their values through `ComponentRef.setInput()` for every declared input, so `input()` /
`input.required()` work. `@Input()` keeps working. Two edges:

- `inputs({...})` keys must be the input's **public (alias) name** when an input is aliased.
- `ngOnChanges` now fires for those inputs (it did not when the service assigned properties).

Keys that are not declared inputs are still assigned as plain properties, as before.


### 2.4 `onCancel` runs for every modal kind (behaviour change)

v2 only called `onCancel` from a wizard (Back on the first step, or browser Back). It now runs from
`MnModalRef.dismiss()`, so form, confirmation and custom modals call it too: once, with the reason
(cancel button, backdrop, Escape, programmatic), before `afterClosed$` emits. It is still not called
when the modal completes. A handler written for a wizard only needs no change.

### 2.5 Form modals wait for async validators (fix)

Submit (and Enter) stay disabled while an async validator is pending, so `onSubmit` never sees a
value whose check has not finished. When the check settles the footer re-renders, and a confirmation
that embeds a form re-enables its Confirm button.

---

## 3. Button, badge, skeleton, card, icon, icon chip, breadcrumbs (breaking only for code that sets `data` from TypeScript)

`mnButton`, `mnBadge`, `mnSkeleton`, `mn-card` / `[mnCard]`, `mn-icon`, `mn-icon-chip` and
`mn-breadcrumbs` take `data` as a signal input, and compute their classes once per change of it.
Their former `styles` / `hostClasses` getters are gone. Template bindings
(`[data]="{…}"`) are unchanged. Code or specs that assigned it directly must bind it instead:

```ts
// before
fixture.componentInstance.data = { variant: 'outline' };
// after
fixture.componentRef.setInput('data', { variant: 'outline' });
```

`null`/`undefined` are accepted and mean `{}`.

## 3.1 Toasts and the bottom sheet (behaviour changes)

- A toast's `cssClass` (per call, or `cssClasses` in the alert config) is now actually applied;
  v2 bound it to a literal `extra` class. The default kind's class is `mn-alert-default`
  (was `alert`, which was never applied).
- Toasts pause their auto-dismiss while hovered or focused and resume with the time that was
  left (WCAG 2.2.1). `MnAlertStore` gains `pause(id)` / `resume(id)`.
- `mn-bottom-sheet` closes on Escape (through its dismiss guard), keeps Tab inside itself, moves
  focus into itself on open and returns it on close. `[autoFocus]="false"` opts out of the
  focus move, for a sheet that must leave focus where it is (as `mn-keyboard` does).

---

## 4. Translations

- **Bundles are flattened once at load.** Nested and dotted JSON both keep working; lookups are a
  single property read. Nothing to change.
- **`registerTranslations` merges key by key.** Registering `{ form: { a: 'A' } }` no longer drops
  the rest of `form`. Code that relied on replacing a whole subtree must register each key.
- **`mnTranslate` is memoised** per key, params, locale and registration revision. Spec stubs of
  `MnLanguageService` used with the pipe need `locale` and `revision` members:
  ```ts
  { provide: MnLanguageService, useValue: { t: (k: string) => k, translate: (k: string) => k, locale: 'en', revision: 0 } }
  ```

## 5. Debug logging is dev-mode only

`provideMnConfig(url, true)`, `debug: true` in the config file and `lang.setDebug(true)` now log
only in a dev build; production never logs. Nothing breaks — drop the `true` / `debug: true` in
`app.config.ts` unless you want the logs while developing.

---

## Checklist for an app

1. `package.json`: `"mn-angular-lib": "^3.0.0"`, and `"tailwind-variants": "^4.0.1"`: v3
   declares it (with `rxjs`, `@angular/forms` and `@angular/platform-browser`) as a peer, and
   the library is built against v4.
2. Replace every `dataRows` (`BehaviorSubject`) with `rows` (signal), every `state` / `totalItems`
   assignment with a signal (1.1–1.2); prefer `MnCollectionStore` / `MnPagedCollection` (1.3–1.4)
   and delete `utils/collection-loader.ts`.
3. `selectedRows` → `signal<T[]>([])` (1.5).
4. Remove defaults (1.6); use `actionsColumn` (1.7).
5. Replace `#emptyState` templates + `@ViewChild` + `searchTerm`-for-noMatch with `empty: {…}` (1.8).
6. Templates reading `dataSource.state` → `dataSource.state?.()`.
7. Modal builders: `lang.t('k')` → `…Key('k')` (2.1); field configs → `mnField` (2.2).
8. Specs: `componentInstance.data =` on button/badge/skeleton → `setInput` (3); language stubs get
   `locale` / `revision` (4).
9. `app.config.ts`: drop `provideMnConfig(…, true)` debug flag if unwanted (5).
10. `npx tsc --noEmit` — the remaining type errors point at whatever this list missed.
