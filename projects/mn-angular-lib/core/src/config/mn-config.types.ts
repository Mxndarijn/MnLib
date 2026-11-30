/**
 * Types for mn-lib configuration.
 */

export type MnConfigSettings = {
  /** Application or library version. */
  version?: string;
  /** Application or library name. */
  name?: string;
  /** Origins of an editor (MnWebManager) that may live-preview the site in an iframe. */
  previewOrigins?: string[];
  /** Plain names for translation keys in the editor, key → name. */
  editorLabels?: Record<string, string>;
  /** How the editor shows the config: names, lists and developer-only fields. */
  editor?: MnEditorDescription;
  /** Where the site's contact form sends to (MnWebManager): see `sendMnContactForm`. */
  contactForm?: { endpoint: string };
}

/**
 * How MnWebManager's editor shows a site's config (`settings.editor`). Paths are dotted config
 * paths (`defaults.my-projects.items`); in `collections`, `*` stands for any item of a list above.
 * See docs/USER_GUIDE.md, "Content for MnWebManager".
 */
export type MnEditorDescription = {
  /** Names of parts of the config, and of single fields, by dotted path. */
  sections?: Record<string, string>;
  /** The lists an owner adds to, by dotted path. */
  collections?: Record<string, MnEditorCollection>;
  /** Field names only a developer changes, wherever they are. */
  hidden?: string[];
  /** The editor's page switcher, path → name, for a site whose menu is not in the config. */
  pages?: Record<string, string>;
}

export type MnEditorCollection = {
  /** The list's name, plural ("Projecten"). */
  label?: string;
  /** One item's name ("Project"), for "Project toevoegen". */
  item?: string;
  /** The page of the site the list is on ("/projecten"). */
  page?: string;
  /** The field (dotted path in an item) that names the item. */
  title?: string;
  /** The field that holds the item's photo: an image address or `{ src, alt }`. */
  photo?: string;
  /** Names of the item's fields, by dotted path in the item. */
  fields?: Record<string, string>;
  /** The item's fields only a developer changes. */
  hidden?: string[];
  /** Fields that must differ between items (default `slug` and `id`). */
  unique?: string[];
}

export type MnConfigFile = {
  /**
   * General settings such as version and name.
   */
  settings?: MnConfigSettings;
  /**
   * Base defaults by component name. Each value is a plain object with inputs/options for that component.
   */
  defaults: Record<string, unknown>;
  /**
   * Nested object tree keyed by section names. Leaf nodes may contain
   * component-name keys (component override objects) and keys starting with '#'
   * representing instance-id overrides.
   */
  overrides: Record<string, unknown>;
}
