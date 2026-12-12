import { ModalBuilder } from './modal.builder';
import { FieldKind, FormLayoutMode, ModalKind, SubmitMode } from '../mn-modal.types';

type TestModel = Record<string, unknown>

/**
 * The row layout (field, row, addToRow, addRow, fieldGroup) is shared by every builder that
 * holds fields; it is pinned here once, through the form builder.
 */
describe('FormModalBuilder', () => {
  it('builds a form that submits once by default', () => {
    const config = ModalBuilder.form().build();
    expect(config.kind).toBe(ModalKind.FORM);
    expect(config.submitMode).toBe(SubmitMode.ONCE);
  });

  it('carries layout, submit mode, initial value and the completion handler into the config', () => {
    const handler = { handle: async () => {} };
    const config = ModalBuilder.form<{ name: string }>()
      .layout(FormLayoutMode.TWO_COLUMN)
      .submitMode(SubmitMode.RETRYABLE)
      .initialValue({ name: 'John' })
      .onComplete(handler)
      .build();
    expect(config.layout).toBe(FormLayoutMode.TWO_COLUMN);
    expect(config.submitMode).toBe(SubmitMode.RETRYABLE);
    expect(config.initialValue).toEqual({ name: 'John' });
    expect(config.onComplete).toBe(handler);
  });

  it('gives each field() call its own one-column row, in order', () => {
    const config = ModalBuilder.form<TestModel>()
      .field({ kind: FieldKind.TEXT, key: 'a', label: 'A' })
      .field({ kind: FieldKind.NUMBER, key: 'b', label: 'B' })
      .build();
    expect(config.fields.map((f) => f.kind)).toEqual([FieldKind.TEXT, FieldKind.NUMBER]);
    expect(config.rows!.map((r) => r.columns)).toEqual([1, 1]);
  });

  it('closes an open row() on build, keeping its fields in the flat list too', () => {
    const config = ModalBuilder.form<TestModel>()
      .row(2)
      .addToRow({ kind: FieldKind.TEXT, key: 'a', label: 'A' })
      .addToRow({ kind: FieldKind.TEXT, key: 'b', label: 'B' })
      .build();
    expect(config.rows!.length).toBe(1);
    expect(config.rows![0].columns).toBe(2);
    expect(config.rows![0].fields.length).toBe(2);
    expect(config.fields.length).toBe(2);
  });

  it('closes an open row when field() or a new row() follows', () => {
    const config = ModalBuilder.form<TestModel>()
      .row(2)
      .addToRow({ kind: FieldKind.TEXT, key: 'a', label: 'A' })
      .addToRow({ kind: FieldKind.TEXT, key: 'b', label: 'B' })
      .field({ kind: FieldKind.TEXT, key: 'c', label: 'C' })
      .row(3)
      .addToRow({ kind: FieldKind.TEXT, key: 'd', label: 'D' })
      .addToRow({ kind: FieldKind.TEXT, key: 'e', label: 'E' })
      .row(2)
      .addToRow({ kind: FieldKind.TEXT, key: 'f', label: 'F' })
      .build();
    expect(config.rows!.map((r) => r.columns)).toEqual([2, 1, 3, 2]);
  });

  it('keeps the span given to addToRow, defaulting to one', () => {
    const config = ModalBuilder.form<TestModel>()
      .row(3)
      .addToRow({ kind: FieldKind.TEXT, key: 'city', label: 'City' }, 2)
      .addToRow({ kind: FieldKind.TEXT, key: 'zip', label: 'ZIP' })
      .build();
    expect(config.rows![0].fields.map((f) => f.span)).toEqual([2, 1]);
  });

  it('drops a row() that never received a field', () => {
    const config = ModalBuilder.form<TestModel>()
      .row(2)
      .field({ kind: FieldKind.TEXT, key: 'a', label: 'A' })
      .build();
    expect(config.rows!.map((r) => r.columns)).toEqual([1]);
  });

  it('builds a row declaratively with addRow', () => {
    const config = ModalBuilder.form<TestModel>()
      .addRow(2, (row) => {
        row.add({ kind: FieldKind.TEXT, key: 'first', label: 'First' });
        row.add({ kind: FieldKind.TEXT, key: 'last', label: 'Last' }, 2);
      })
      .build();

    expect(config.rows!.length).toBe(1);
    expect(config.rows![0].columns).toBe(2);
    expect(config.rows![0].fields.map((f) => [f.field.key, f.span])).toEqual([['first', 1], ['last', 2]]);
    expect(config.fields.length).toBe(2);
  });

  it('builds a titled field group with its own rows, its fields also in the flat list', () => {
    const config = ModalBuilder.form<TestModel>()
      .fieldGroup('Identity', 'Who you are', (g) => {
        g.row(2)
          .addToRow({ kind: FieldKind.TEXT, key: 'first', label: 'First' })
          .addToRow({ kind: FieldKind.TEXT, key: 'last', label: 'Last' });
      })
      .build();

    const group = config.fieldGroups![0];
    expect(config.fieldGroups!.length).toBe(1);
    expect(group.title).toBe('Identity');
    expect(group.description).toBe('Who you are');
    expect(group.fields.length).toBe(2);
    expect(group.rows!.map((r) => r.columns)).toEqual([2]);
    expect(config.fields.length).toBe(2);
  });

  it('sets a body for the form', () => {
    const config = ModalBuilder.form()
      .body('Hello World')
      .build();
    expect(config.body).toBe('Hello World');
  });
});
