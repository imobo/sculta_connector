import { describe, expect, it } from 'vitest';

import { signArtifactDownload, verifyArtifactDownload } from '../../src/core/artifact-url.js';

const secret = 'test-internal-secret-0123456789abcdef';
const id = '0123456789abcdef0123456789abcdef';
const exp = 1_800_000_000;

describe('artifact download signature', () => {
  it('accepts a matching signature', () => {
    const sig = signArtifactDownload(secret, id, exp);
    expect(verifyArtifactDownload(secret, id, exp, sig)).toBe(true);
  });

  it('rejects tampered id, exp, signature or secret', () => {
    const sig = signArtifactDownload(secret, id, exp);
    expect(verifyArtifactDownload(secret, `${id}0`, exp, sig)).toBe(false);
    expect(verifyArtifactDownload(secret, id, exp + 1, sig)).toBe(false);
    expect(verifyArtifactDownload(secret, id, exp, `${sig}x`)).toBe(false);
    expect(verifyArtifactDownload(`${secret}-other`, id, exp, sig)).toBe(false);
  });

  it('rejects non-positive or non-integer expiry and empty signature', () => {
    expect(verifyArtifactDownload(secret, id, 0, 'sig')).toBe(false);
    expect(verifyArtifactDownload(secret, id, -1, 'sig')).toBe(false);
    expect(verifyArtifactDownload(secret, id, exp + 0.5, 'sig')).toBe(false);
    expect(verifyArtifactDownload(secret, id, exp, '')).toBe(false);
  });
});
