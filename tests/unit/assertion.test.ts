import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';

import { safeEqual, verifyAssertion, verifyInternalSecret } from '../../src/adapters/auth/assertion.js';
import { signAssertion } from '../helpers.js';

const secret = 'test-internal-secret-0123456789abcdef';
const options = {
  secret,
  audience: 'sculta',
  issuer: 'cham-rag',
  maxAgeSeconds: 60,
  clockSkewSeconds: 5,
};

describe('assertion', () => {
  it('accepts a valid HS256 assertion', async () => {
    const token = await signAssertion({ secret, sub: 'user-1', aud: 'sculta' });
    const claims = await verifyAssertion(token, options);
    expect(claims.userId).toBe('user-1');
    expect(claims.audience).toBe('sculta');
  });

  it('rejects wrong audience, issuer and secret', async () => {
    const wrongAudience = await signAssertion({ secret, aud: 'oa' });
    await expect(verifyAssertion(wrongAudience, options)).rejects.toMatchObject({ code: 'AUTH_INVALID' });

    const wrongIssuer = await signAssertion({ secret, iss: 'other' });
    await expect(verifyAssertion(wrongIssuer, options)).rejects.toMatchObject({ code: 'AUTH_INVALID' });

    const wrongSecret = await signAssertion({ secret: `${secret}-other` });
    await expect(verifyAssertion(wrongSecret, options)).rejects.toMatchObject({ code: 'AUTH_INVALID' });
  });

  it('rejects expired assertions, missing jti and overly long ttl', async () => {
    const expired = await signAssertion({ secret, expiresInSeconds: -120 });
    await expect(verifyAssertion(expired, options)).rejects.toMatchObject({ code: 'AUTH_INVALID' });

    const tooLong = await signAssertion({ secret, expiresInSeconds: 600 });
    await expect(verifyAssertion(tooLong, options)).rejects.toMatchObject({ code: 'AUTH_INVALID' });

    const now = Math.floor(Date.now() / 1_000);
    const noJti = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setAudience('sculta')
      .setIssuer('cham-rag')
      .setIssuedAt(now)
      .setExpirationTime(now + 60)
      .sign(new TextEncoder().encode(secret));
    await expect(verifyAssertion(noJti, options)).rejects.toMatchObject({ code: 'AUTH_INVALID' });
  });

  it('compares internal secrets in constant time', () => {
    expect(safeEqual(secret, secret)).toBe(true);
    expect(safeEqual(secret, `${secret}-x`)).toBe(false);
    expect(() => verifyInternalSecret(undefined, secret)).toThrow();
    expect(() => verifyInternalSecret('wrong', secret)).toThrow();
    expect(() => verifyInternalSecret(secret, secret)).not.toThrow();
  });
});
