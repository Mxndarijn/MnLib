import type { Mock } from 'vitest';
import { signal } from '@angular/core';
import { Validators } from '@angular/forms';
import { FieldKind, ModalBuilder } from 'mn-angular-lib';
import { ColumnSortType, TableDataSource } from 'mn-angular-lib/collection';
import { FormHarness, renderForm } from './testing/modal-body-harness';

type TestRow = {
  id: string;
  name: string;
  email: string;
};

const ROWS: TestRow[] = [
  { id: '1', name: 'Alice', email: 'alice@test.com' },
  { id: '2', name: 'Bob', email: 'bob@test.com' },
  { id: '3', name: 'Charlie', email: 'charlie@test.com' },
];

/** A table data source over `rows`. */
function createTestDataSource(rows = signal<TestRow[]>(ROWS)): TableDataSource<TestRow> {
  return {
    rows,
    columns: [
      {
        key: 'name',
        header: 'Name',
        cell: (r: TestRow) => r.name,
        sortType: ColumnSortType.ALPHABETICAL,
      },
      { key: 'email', header: 'Email', cell: (r: TestRow) => r.email },
    ],
    getID: (r: TestRow) => r.id,
    emptyMessage: 'No rows',
    canSearch: false,
  };
}

type ItemsModel = {
  mode: string;
  items: string[];
};

/** Options for {@link itemsForm}. */
type ItemsFormOptions = {
  dataSource?: TableDataSource<TestRow>;
  initial?: string[];
  getRowValue?: (row: TestRow) => string;
  required?: boolean;
};

/** Renders a form with one Items table field; `handle` receives the submitted value. */
async function itemsForm(options: ItemsFormOptions, handle = vi.fn()): Promise<FormHarness> {
  const builder = ModalBuilder.form<ItemsModel>()
    .field({
      kind: FieldKind.MULTI_SELECT_TABLE,
      key: 'items',
      label: 'Items',
      tableDataSource: (options.dataSource ?? createTestDataSource()) as TableDataSource<unknown>,
      getRowValue: options.getRowValue as ((row: unknown) => string) | undefined,
      validators: options.required ? [Validators.required] : [],
    })
    .onComplete({ handle });
  return renderForm(
    (options.initial ? builder.initialValue({ items: options.initial }) : builder).build(),
  );
}

/** The names in the table, in screen order. */
function names(form: FormHarness): string[] {
  return Array.from(form.root.querySelectorAll('tbody tr td:nth-child(2)')).map(
    (cell) => cell.textContent?.trim() ?? '',
  );
}

/** The names of the ticked rows. */
function ticked(form: FormHarness): string[] {
  return Array.from(form.root.querySelectorAll<HTMLElement>('tbody tr'))
    .filter((row) => row.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked)
    .map((row) => row.querySelector('td:nth-child(2)')?.textContent?.trim() ?? '');
}

/** Clicks the checkbox of the row named `name`. */
async function tick(form: FormHarness, name: string): Promise<void> {
  const row = Array.from(form.root.querySelectorAll<HTMLElement>('tbody tr')).find(
    (r) => r.querySelector('td:nth-child(2)')?.textContent?.trim() === name,
  );
  row!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
  await form.settle();
}

/** Submits through the footer button and returns the value onComplete received. */
async function submitted(form: FormHarness, handle: Mock): Promise<unknown> {
  form.submitButton().click();
  await form.settle();
  return handle.mock.lastCall?.[0];
}

describe('Feature: Multi-Select Table Field', () => {
  it('submits an empty list when nothing is ticked', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const form = await itemsForm({}, handle);

    expect(await submitted(form, handle)).toEqual({ items: [] });
  });

  it('lets several rows be ticked, even when the data source said otherwise, and submits their ids', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const dataSource = createTestDataSource();
    dataSource.selectionMode = 'none';
    const form = await itemsForm({ dataSource }, handle);

    await tick(form, 'Alice');
    await tick(form, 'Charlie');

    expect(ticked(form)).toEqual(['Alice', 'Charlie']);
    expect(await submitted(form, handle)).toEqual({ items: ['1', '3'] });
  });

  it('submits what getRowValue returns for each ticked row', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const form = await itemsForm({ getRowValue: (r) => r.email }, handle);

    await tick(form, 'Alice');

    expect(await submitted(form, handle)).toEqual({ items: ['alice@test.com'] });
  });

  /**
   * Editing an existing record must open with the rows it already references ticked, and
   * submitting without touching the table keeps that selection rather than clearing it.
   */
  it('pre-selects the rows named by the field initial value', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const form = await itemsForm({ initial: ['1', '3'] }, handle);

    expect(ticked(form)).toEqual(['Alice', 'Charlie']);
    expect(await submitted(form, handle)).toEqual({ items: ['1', '3'] });
  });

  /**
   * The rows often arrive after the table initialises (any server fetch). Seeding the selection
   * while the rows are still empty must not report "nothing selected" back into the form.
   */
  it('keeps the initial value when the rows load after init', async () => {
    const handle = vi.fn().mockResolvedValue(undefined);
    const rows = signal<TestRow[]>([]);
    const form = await itemsForm(
      { dataSource: createTestDataSource(rows), initial: ['1', '3'] },
      handle,
    );

    rows.set(ROWS);
    await form.settle();

    expect(ticked(form)).toEqual(['Alice', 'Charlie']);
    expect(await submitted(form, handle)).toEqual({ items: ['1', '3'] });
  });

  /**
   * Row order is the data source's to decide, and selection is not a sort key: a row that arrives
   * selected stays where the source put it, and ticking a row does not move it (a row leaping
   * mid-click drags the next row under the pointer).
   */
  it('renders the rows in source order regardless of the selection', async () => {
    const form = await itemsForm({ initial: ['3'] });
    expect(names(form)).toEqual(['Alice', 'Bob', 'Charlie']);

    await tick(form, 'Bob');

    expect(names(form)).toEqual(['Alice', 'Bob', 'Charlie']);
  });

  /**
   * A table used as a form field is always inside a modal, where it is short, paged and searched,
   * so its selection is the thing most likely to scroll out of view: the summary is on unless a
   * field opts out.
   */
  it('summarises the selection by default', async () => {
    const form = await itemsForm({});

    await tick(form, 'Alice');

    expect(form.text()).toContain('Selected (1)');
  });

  it('lets a field opt out of the selection summary', async () => {
    const form = await itemsForm({
      dataSource: { ...createTestDataSource(), selectionSummary: false },
    });

    await tick(form, 'Alice');

    expect(form.text()).not.toContain('Selected (1)');
  });

  it('flags a required table once the user clears the selection', async () => {
    const form = await itemsForm({ required: true });
    expect(form.submitButton().disabled).toBe(true);

    await tick(form, 'Alice');
    expect(form.submitButton().disabled).toBe(false);

    await tick(form, 'Alice');
    expect(form.submitButton().disabled).toBe(true);
    expect(form.errors()).toEqual(['This field is required']);
  });

  it('shows the table only while its visible condition holds', async () => {
    const form = await renderForm(
      ModalBuilder.form<ItemsModel>()
        .field({
          kind: FieldKind.SELECT,
          key: 'mode',
          label: 'Mode',
          options: [
            { label: 'A', value: 'a' },
            { label: 'B', value: 'b' },
          ],
        })
        .field({
          kind: FieldKind.MULTI_SELECT_TABLE,
          key: 'items',
          label: 'Items',
          tableDataSource: createTestDataSource() as TableDataSource<unknown>,
          visible: (f) => f.mode === 'b',
        })
        .build(),
    );
    const table = (): HTMLElement => form.root.querySelector<HTMLElement>('mn-table[aria-label="Items"]')!;
    expect(table().checkVisibility()).toBe(false);

    await form.choose('Mode', 'B');

    expect(table().checkVisibility()).toBe(true);
  });
});
