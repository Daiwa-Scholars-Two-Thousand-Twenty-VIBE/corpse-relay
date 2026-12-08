import crypto from 'node:crypto';
import zlib from 'node:zlib';

function deriveKey(secret) {
  if (!secret || String(secret).trim().length < 8) {
    throw new Error(
      'CHAIN_SEAL_KEY must be set (at least 8 characters). Generate one with: node arena/cli.mjs keygen'
    );
  }
  return crypto.createHash('sha256').update(String(secret)).digest();
}

export function generateSealKey() {
  return crypto.randomBytes(32).toString('base64');
}

/**
 * Encrypt any JSON-serializable object with AES-256-GCM (compressed first to keep git small).
 */
export function sealObject(obj, secret) {
  const key = deriveKey(secret);
  const iv = crypto.randomBytes(12);
  const plaintext = zlib.gzipSync(Buffer.from(JSON.stringify(obj), 'utf8'));
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    alg: 'aes-256-gcm+gzip',
    sealed_at: new Date().toISOString(),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ciphertext.toString('base64'),
  };
}

/**
 * Decrypt a sealed JSON envelope back into the original object.
 */
export function unsealObject(envelope, secret) {
  if (!envelope || envelope.v !== 1 || !envelope.iv || !envelope.tag || !envelope.ct) {
    throw new Error('Invalid sealed envelope format');
  }
  const key = deriveKey(secret);
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const ciphertext = Buffer.from(envelope.ct, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  const jsonText = zlib.gunzipSync(compressed).toString('utf8');
  return JSON.parse(jsonText);
}

/**
 * Gzip + base64 encode UTF-8 text for zero-trace repository_dispatch payloads.
 */
export function compressText(text) {
  return zlib.gzipSync(Buffer.from(String(text), 'utf8')).toString('base64');
}

export function decompressText(b64) {
  return zlib.gunzipSync(Buffer.from(String(b64), 'base64')).toString('utf8');
}
