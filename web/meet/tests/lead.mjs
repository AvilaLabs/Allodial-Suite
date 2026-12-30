// A key for who leads, made in the test. Slow and not careful with secrets, so for tests only.
import { createECDH } from 'node:crypto';
export const secp = {
  secret: () => { const e = createECDH('secp256k1'); e.generateKeys(); const s = e.getPrivateKey(); return Uint8Array.from(Buffer.concat([Buffer.alloc(32 - s.length), s])); },
  point: (secret) => { const e = createECDH('secp256k1'); e.setPrivateKey(Buffer.from(secret)); return Uint8Array.from(e.getPublicKey(null, 'compressed').subarray(1)); },
};
