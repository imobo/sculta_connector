import { AsyncLocalStorage } from 'node:async_hooks';

import { ScultaConnectorError } from '../contracts/errors.js';

export interface RequestContext {
  userId: string;
  jti: string;
  publicBaseUrl: string;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export function currentUserId(): string {
  const store = requestContext.getStore();
  if (!store) {
    throw new ScultaConnectorError('AUTH_INVALID', '缺少用户上下文');
  }
  return store.userId;
}

export function currentPublicBaseUrl(): string {
  const store = requestContext.getStore();
  if (!store) {
    throw new ScultaConnectorError('CONNECTOR_UNAVAILABLE', '缺少请求基址上下文');
  }
  return store.publicBaseUrl;
}
