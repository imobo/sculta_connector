import type { FastifyRequest } from 'fastify';

import { verifyAssertion, verifyInternalSecret } from '../adapters/auth/assertion.js';
import type { AppConfig } from '../config/index.js';
import type { AssertionClaims } from '../contracts/types.js';

type HeaderValue = string | string[] | undefined;

function header(req: FastifyRequest, name: string): string | undefined {
  const value: HeaderValue = req.headers[name];
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

export async function authenticateUser(req: FastifyRequest, config: AppConfig): Promise<AssertionClaims> {
  verifyInternalSecret(header(req, 'x-internal-secret'), config.auth.internalSecret);
  return verifyAssertion(header(req, 'x-user-assertion'), {
    secret: config.auth.internalSecret,
    audience: config.auth.assertionAudience,
    issuer: config.auth.assertionIssuer,
    maxAgeSeconds: config.auth.assertionMaxAgeSeconds,
    clockSkewSeconds: config.auth.assertionClockSkewSeconds,
  });
}
