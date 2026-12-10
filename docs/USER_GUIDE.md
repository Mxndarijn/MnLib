# MnLib User Guide

MnLib is a lightweight Angular library providing powerful configuration management and internationalization (i18n) capabilities.

## Installation

Ensure you have `@angular/common` and `@angular/core` installed. MnLib also uses `json5` for configuration parsing (loaded only when a config file needs JSON5 syntax), and `lucide` plus `@lucide/angular` for its icons.

```bash
npm install mn-angular-lib json5 lucide @lucide/angular
```

## Getting Started

### 1. Provide Configuration and Language Services

In your `app.config.ts` (or `AppModule`), provide the services. It is recommended to use `provideMnConfig` which uses `APP_INITIALIZER` to load your configuration before the app starts.

```typescript
import { provideHttpClient } from '@angular/common/http';
import { provideMnConfig, provideMnLanguage } from 'mn-angular-lib';

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(),
    // Load config from assets. The debug flag only logs in a dev build.
    ...provideMnConfig('assets/config/mn-config.json5', true),
    // Optional: provide language settings if not using the config file for it
    ...provideMnLanguage({
      urlPattern: 'assets/i18n/{locale}.json',
      defaultLocale: 'en',
    })
  ]
};
```

### 2. Create a Configuration File

Create `assets/config/mn-config.json5`. JSON5 allows comments and unquoted keys.

```json5
{
  settings: {
    version: "1.0.0",
    name: "my-app"
  },
  language: {
    urlPattern: "assets/i18n/{locale}.json",
    defaultLocale: "en",
    preload: ["en", "nl"],
    domainLocaleMap: {
      "example.nl": "nl",
      "example.com": "en"
    }
  },
  defaults: {
    "mn-input-field": {
      label: { $translate: "form.email.label" },
      placeholder: "Enter value...",
      type: "text"
    }
  },
  overrides: {
    "admin-section": {
      "mn-input-field": {
        type: "password"
      }
    }
  }
}
```

## Collections (table, list, grid)

A data source holds signals: `rows`, and optionally `state` and `totalItems`. The collection
repaints whenever one changes. `MnCollectionStore` owns all three and loads them
(stale-while-revalidate, overtaken responses dropped); `MnPagedCollection` adds server-side
page, page size, search and filters.

```typescript
import { MnPagedCollection, TableDataSource, actionsColumn } from 'mn-angular-lib';

readonly users = new MnPagedCollection<User>({
  load: ({ page, pageSize, search }) => this.api.users({ page, pageSize, search }), // { data, totalItems }
});

dataSource: TableDataSource<User> = {
  ...this.users.source,
  columns: [
    { key: 'name', headerKey: 'users.name', cell: (u) => u.name, sortType: ColumnSortType.STRING },
    actionsColumn<User>([{ icon: ICONS.Pencil, labelKey: 'common.edit', run: (u) => this.edit(u) }]),
  ],
  empty: { titleKey: 'users.emptyTitle', bodyKey: 'users.emptyBody', icon: ICONS.UserPlus },
};

ngOnInit() { void this.users.reload(); }
```

Row ids default to `row.id`; headers, sorting and the empty message are optional. The `empty`
state switches to a "nothing matched" variant while a search or filter narrows the rows.
Upgrading from v2: see [MIGRATION-v3.md](../MIGRATION-v3.md).

## Configuration System

The `MnConfigService` allows you to manage component settings centrally.

### Resolving Config

In your component, use `MnConfigService.resolve()` to get the effective configuration.

```typescript
import { MnConfigService } from 'mn-angular-lib';

@Component({ ... })
export class MyInputFieldComponent implements OnInit {
  private configService = inject(MnConfigService);
  
  // Scoped to 'admin-section' if applicable
  config = this.configService.resolve('mn-input-field', ['admin-section']);
}
```

### Resolution Logic
1. **Defaults**: Takes the base values from `defaults['component-name']`.
2. **Overrides**: Merges values from `overrides['section']['path']['component-name']`.
3. **Instance Overrides**: If an `instanceId` is provided, it looks for `overrides['section']['path']['#instanceId']`.
4. **Translations**: Automatically replaces any `{ $translate: 'key' }` objects with translated strings.

---

## Content for MnWebManager

Sites whose owner edits them in MnWebManager keep all their content in `mn-config.json5` and the
translation files, and follow one shape, so the editor shows it well without help:

- **Lists live under `items`**: `defaults.my-projects.items: [ … ]`, one object per item. Name an
  item with a `title` (or `name`, `label`, `question`) field.
- **Photos are `{ src, alt, width, height }`**: `src` a path in `public/` or an address the
  editor's upload gives (`…-1600.webp`, also at 480, 800 and 1200), `width` and `height` the photo's
  own size. The editor shows such an object as one photo field and fills in the size on upload.
  Avoid separate `imageUrl` and `imageAlt` fields.
- **Texts in one place per kind**: a text that appears once (a heading, a button) goes in the
  translation file, used with `mnTranslate` or `{ $translate: 'key' }`; texts inside list items may
  be plain strings in the config, so a copied item carries its own.
- **Ids are for the code**: `slug`, `id` and fields that point to another item (`example: 'serre'`)
  are developer fields. Make a page work for a slug added later (a `:slug` route with `canMatch`
  over the config) rather than one route per item in code.
- **Describe the lists for the editor** in `settings.editor` (`MnEditorDescription`): their names,
  the field with an item's title and photo, field names, and what only a developer changes.

```json5
settings: {
  previewOrigins: ['https://mnwebmanager.mn-platform.nl'],
  editor: {
    sections: { 'defaults.my-site': 'Bedrijfsgegevens' },
    collections: {
      'defaults.my-projects.items': {
        label: 'Projecten', item: 'Project', page: '/projecten', title: 'title', photo: 'photo',
        fields: { title: 'Titel', photo: 'Foto' },
      },
    },
    hidden: ['featuredCase'],
  },
},
```

MnWebManager's `docs/editor-descriptions.md` describes every option.

---

## Internationalization (i18n)

### Translation Files

Create JSON files for your locales, e.g., `assets/i18n/en.json`:

```json
{
  "form.email.label": "Email Address",
  "greeting": "Hello, {{name}}!"
}
```

### Usage in Templates

Use the `mnTranslate` pipe:

```html
<label>{{ 'form.email.label' | mnTranslate }}</label>
<p>{{ 'greeting' | mnTranslate:{ name: 'User' } }}</p>
```

### Usage in Code

Inject `MnLanguageService`:

```typescript
import { MnLanguageService } from 'mn-angular-lib';

@Component({ ... })
export class MyComponent {
  private lang = inject(MnLanguageService);

  title = this.lang.t('greeting', { name: 'Admin' });

  async changeLanguage(code: string) {
    await this.lang.setLocale(code);
  }
}
```

### Domain-Based Locales

You can automatically set the default locale based on the current hostname by configuring `domainLocaleMap` in your config file. MnLib will check `window.location.hostname` and match it against your map.
