import { describe, expect, it } from 'vitest';
import { PasserelleError, WebhookSignatureVerificationError } from '../../../src/webhooks/index';
import type { WebhookVerificationFailure } from '../../../src/webhooks/index';

const REASONS: readonly WebhookVerificationFailure[] = [
  'missing_secret',
  'missing_signature',
  'malformed_signature',
  'missing_timestamp',
  'malformed_timestamp',
  'timestamp_out_of_tolerance',
  'invalid_tolerance',
  'parsed_body',
  'signature_mismatch',
  'invalid_json',
];

describe('WebhookSignatureVerificationError', () => {
  for (const reason of REASONS) {
    it(`${reason} : message dédié, hérite de PasserelleError`, () => {
      const err = new WebhookSignatureVerificationError(reason);
      expect(err).toBeInstanceOf(PasserelleError);
      expect(err.name).toBe('WebhookSignatureVerificationError');
      expect(err.reason).toBe(reason);
      expect(err.message.length).toBeGreaterThan(10);
    });
  }

  it('oriente vers express.raw quand le corps est déjà parsé', () => {
    expect(new WebhookSignatureVerificationError('parsed_body').message).toContain('express.raw');
  });

  it('transmet la cause', () => {
    const cause = new SyntaxError('JSON');
    expect(new WebhookSignatureVerificationError('invalid_json', { cause }).cause).toBe(cause);
  });
});
