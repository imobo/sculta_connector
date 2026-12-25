import { createHmac, timingSafeEqual } from 'node:crypto';

/** 产物下载签名与内部密钥的域分离上下文，避免同一密钥跨用途复用。 */
const SIGNING_CONTEXT = 'sculta-connector-artifact-download-v1';

function deriveKey(secret: string): Buffer {
  return createHmac('sha256', secret).update(SIGNING_CONTEXT).digest();
}

function signature(secret: string, id: string, exp: number): string {
  return createHmac('sha256', deriveKey(secret)).update(`${id}\n${exp}`).digest('base64url');
}

export function signArtifactDownload(secret: string, id: string, exp: number): string {
  return signature(secret, id, exp);
}

/** 校验下载令牌：绑定产物 ID 与过期时间，使用恒定时间比较避免时序泄漏。 */
export function verifyArtifactDownload(secret: string, id: string, exp: number, sig: string): boolean {
  if (!Number.isInteger(exp) || exp <= 0 || !sig) {
    return false;
  }
  const expected = Buffer.from(signature(secret, id, exp), 'utf8');
  const provided = Buffer.from(sig, 'utf8');
  if (expected.length !== provided.length) {
    return false;
  }
  return timingSafeEqual(expected, provided);
}
