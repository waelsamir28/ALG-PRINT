import type { LicenseState } from '../types/print';

// Pre-computed SHA-256 digests (plaintext activation keys are never stored or shown in the UI)
const TRIAL_KEY_SHA256 =
  '7369aabf078d85dec98abc5e527a8053d9ab952549ef68245cb1f09059dd12db';
const LIFETIME_KEY_SHA256 =
  'decea0ce0016fa5740326e30773857878b55027d367cab73a61e4f89736d7274';

// Admin settings PIN digest (SHA-256)
const ADMIN_PIN_SHA256 =
  '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4';

const LICENSE_STORAGE_KEY = 'alg_print_license_v2';
const TRIAL_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * Normalize Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩) to Western ASCII digits (0123456789)
 */
export function normalizeDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Pure-JS SHA-256 fallback for offline HTTP / file:// Android/iOS WebViews
 * where crypto.subtle is restricted by browser secure-context rules.
 */
function sha256Fallback(message: string): string {
  const utf8 = new TextEncoder().encode(message);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const bitLen = utf8.length * 8;
  const paddedLen = Math.ceil((utf8.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(utf8);
  padded[utf8.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

export async function sha256Hex(value: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(value);
      const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  return sha256Fallback(value);
}

export async function verifyActivationPassword(
  rawInput: string
): Promise<{ valid: boolean; license?: LicenseState }> {
  const cleaned = normalizeDigits(rawInput).trim();
  if (!cleaned) return { valid: false };

  const hash = await sha256Hex(cleaned);
  const now = Date.now();

  if (hash === LIFETIME_KEY_SHA256) {
    const license: LicenseState = {
      type: 'lifetime',
      activatedAt: now,
    };
    saveLicense(license);
    return { valid: true, license };
  }

  if (hash === TRIAL_KEY_SHA256) {
    const license: LicenseState = {
      type: 'trial',
      activatedAt: now,
      expiresAt: now + TRIAL_DURATION_MS,
    };
    saveLicense(license);
    return { valid: true, license };
  }

  return { valid: false };
}

export async function verifyAdminPin(rawPin: string): Promise<boolean> {
  const cleaned = normalizeDigits(rawPin).trim();
  if (!cleaned) return false;
  const hash = await sha256Hex(cleaned);
  return hash === ADMIN_PIN_SHA256;
}

export function saveLicense(license: LicenseState): void {
  try {
    localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify(license));
  } catch {
    // ignore storage quota failures
  }
}

export function clearLicense(): void {
  try {
    localStorage.removeItem(LICENSE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function loadActiveLicense(): {
  license: LicenseState | null;
  expired: boolean;
} {
  try {
    const raw = localStorage.getItem(LICENSE_STORAGE_KEY);
    if (!raw) return { license: null, expired: false };
    const parsed = JSON.parse(raw) as LicenseState;
    if (parsed.type === 'lifetime') {
      return { license: parsed, expired: false };
    }
    if (parsed.type === 'trial' && typeof parsed.expiresAt === 'number') {
      if (Date.now() < parsed.expiresAt) {
        return { license: parsed, expired: false };
      }
      return { license: null, expired: true };
    }
  } catch {
    // ignore invalid cache
  }
  return { license: null, expired: false };
}

export function getTrialRemainingDays(license: LicenseState): number {
  if (license.type !== 'trial' || !license.expiresAt) return 0;
  const diff = license.expiresAt - Date.now();
  return Math.max(1, Math.ceil(diff / (24 * 60 * 60 * 1000)));
}
