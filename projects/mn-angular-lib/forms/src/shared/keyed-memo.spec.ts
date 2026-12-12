import { MnKeyedMemo } from './keyed-memo';

describe('MnKeyedMemo', () => {
  it('returns the cached value while every key is unchanged', () => {
    const memo = new MnKeyedMemo<string[]>();
    const errors = { required: true };
    const compute = vi
      .fn()
      .mockName('compute')
      .mockImplementation(() => ['a']);

    const first = memo.get([errors, 'x'], compute);
    const second = memo.get([errors, 'x'], compute);

    expect(second).toBe(first);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('recomputes when any key changes identity', () => {
    const memo = new MnKeyedMemo<string[]>();
    const first = memo.get([{ required: true }], () => ['a']);
    // An equal-looking but new object is a change: the forms API replaces `errors` on every run.
    const second = memo.get([{ required: true }], () => ['a']);

    expect(second).not.toBe(first);
  });

  it('caches a null key like any other value', () => {
    const memo = new MnKeyedMemo<string[]>();
    const first = memo.get([null], () => []);
    expect(memo.get([null], () => [])).toBe(first);
  });

  it('recomputes after clear()', () => {
    const memo = new MnKeyedMemo<number>();
    const keys = ['k'];
    let calls = 0;
    memo.get(keys, () => ++calls);
    memo.clear();
    memo.get(keys, () => ++calls);

    expect(calls).toBe(2);
  });
});
