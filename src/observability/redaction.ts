/** 日志与审计共用的脱敏规则：只在单一位置维护，避免各模块各写一套。 */
export const REDACT_PATHS = [
  'password',
  '*.password',
  'cookie',
  '*.cookie',
  'headers.cookie',
  'headers.authorization',
  'headers["x-internal-secret"]',
  'headers["x-user-assertion"]',
  'body.password',
  'query.sig',
  '*.sig',
];

const SENSITIVE_KEY_PATTERN = /password|cookie|token|secret|assertion|authorization|signature|sig$/i;

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key);
}
