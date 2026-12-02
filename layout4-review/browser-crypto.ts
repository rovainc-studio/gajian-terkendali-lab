import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

const utf8 = new TextEncoder();

export function createHash(algorithm: string) {
  if (algorithm !== 'sha256') throw new Error('Hanya SHA-256 yang didukung.');
  const hash = sha256.create();
  return {
    update(raw: string) {
      hash.update(utf8.encode(raw));
      return {
        digest(encoding: string) {
          if (encoding !== 'hex') throw new Error('Hanya keluaran heksadesimal yang didukung.');
          return bytesToHex(hash.digest());
        },
      };
    },
  };
}
