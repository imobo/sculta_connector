import { createHash, timingSafeEqual } from 'node:crypto';

import { jwtVerify } from 'jose';

import { ScultaConnectorError } from '../../contracts/errors.js';
import type { AssertionClaims } from '../../contracts/types.js';

export interface AssertionOptions {
  secret: string;
  audience: string;
  issuer: string;
  maxAgeSeconds: number;
  clockSkewSeconds: number;
}

export function safeEqual(left: string, right: string): boolean {
  const leftHash = createHash('sha256').update(left, 'utf8').digest();
  const rightHash = createHash('sha256').update(right, 'utf8').digest();
  return timingSafeEqual(leftHash, rightHash);
}

export function verifyInternalSecret(provided: string | undefined, expected: string): void {
  if (!provided || !safeEqual(provided, expected)) {
    throw new ScultaConnectorError('AUTH_INVALID', '内部鉴权失败');
  }
}

export async function verifyAssertion(token: string | undefined, options: AssertionOptions): Promise<AssertionClaims> {
  if (!token) {
    throw new ScultaConnectorError('AUTH_INVALID', '缺少内部断言');
  }
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(options.secret), {
      algorithms: ['HS256'],
      audience: options.audience,
      issuer: options.issuer,
      clockTolerance: options.clockSkewSeconds,
    });
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      throw new Error('sub missing');
    }
    if (typeof payload.jti !== 'string' || payload.jti.length === 0) {
      throw new Error('jti missing');
    }
    if (typeof payload.exp !== 'number') {
      throw new Error('exp missing');
    }
    const now = Math.floor(Date.now() / 1_000);
    if (payload.exp > now + options.maxAgeSeconds + options.clockSkewSeconds) {
      throw new Error('assertion ttl too long');
    }
    return {
      userId: payload.sub,
      jti: payload.jti,
      issuer: options.issuer,
      audience: options.audience,
      expiresAt: payload.exp,
    };
  } catch (error) {
    throw new ScultaConnectorError('AUTH_INVALID', '内部断言无效或已过期', { cause: error });
  }
}
