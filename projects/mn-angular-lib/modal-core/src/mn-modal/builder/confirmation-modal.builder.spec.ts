import { ModalBuilder } from './modal.builder';
import {
  ActionStyle,
  ConfirmationTone,
  FieldKind,
  ModalCloseReason,
  ModalKind,
} from '../mn-modal.types';

describe('ConfirmationModalBuilder', () => {
  it('builds a confirmation with an empty message by default', () => {
    const config = ModalBuilder.confirmation().build();
    expect(config.kind).toBe(ModalKind.CONFIRMATION);
    expect(config.message).toBe('');
  });

  it('carries the message, tone and both actions into the config', () => {
    const handler = { handle: async () => {} };
    const config = ModalBuilder.confirmation()
      .message('Delete?')
      .tone(ConfirmationTone.DANGER)
      .confirmAction({ label: 'Yes', style: ActionStyle.PRIMARY, handler })
      .cancelAction({
        label: 'No',
        style: ActionStyle.SECONDARY,
        reason: ModalCloseReason.CANCELLED,
      })
      .build();
    expect(config.message).toBe('Delete?');
    expect(config.tone).toBe(ConfirmationTone.DANGER);
    expect(config.confirm).toEqual(
      expect.objectContaining({ label: 'Yes', style: ActionStyle.PRIMARY }),
    );
    expect(config.confirm!.handler).toBe(handler);
    expect(config.cancel).toEqual({
      label: 'No',
      style: ActionStyle.SECONDARY,
      reason: ModalCloseReason.CANCELLED,
    });
  });

  it('accepts form fields and rows next to the message (hybrid confirmation)', () => {
    const config = ModalBuilder.confirmation()
      .message('Hybrid')
      .field({ kind: FieldKind.TEXT, key: 'reason', label: 'Reason' })
      .addRow(2, (row) => {
        row.add({ kind: FieldKind.CHECKBOX, key: 'ok', label: 'OK' });
      })
      .build();

    expect(config.fields!.map((f) => f.key)).toEqual(['reason', 'ok']);
    expect(config.rows!.length).toBe(2);
  });
});
