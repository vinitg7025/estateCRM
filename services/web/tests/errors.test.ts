// isWebError recognises a WebError thrown from another bundled copy of the errors module (expired session → redirect).
import { describe, expect, it } from 'vitest';
import { WebError, isWebError } from '../src/domain/errors';

describe('isWebError', () => {
  it('accepts a WebError', () => {
    expect(isWebError(new WebError('session-expired'))).toBe(true);
  });
  it('accepts a WebError from another copy of the class', () => {
    class OtherCopy extends Error {
      override readonly name = 'WebError';
      constructor(readonly code: string) {
        super(code);
      }
    }
    const err = new OtherCopy('session-expired');
    expect(err instanceof WebError).toBe(false);
    expect(isWebError(err)).toBe(true);
  });
  it('rejects other errors', () => {
    expect(isWebError(new Error('boom'))).toBe(false);
    expect(isWebError('session-expired')).toBe(false);
  });
});
