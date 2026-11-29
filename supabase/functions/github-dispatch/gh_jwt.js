// GitHub App sign-in helpers (AQA, 29 Nov 2026). Plain JavaScript on WebCrypto only, so the same file runs in the Edge
// Function (Deno) and in the Node test (scripts/test-github-dispatch.mjs).

const enc = new TextEncoder();

export function b64url(bytes) {
  let s = "";
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function derLen(n) {
  if (n < 0x80) return [n];
  const out = [];
  while (n > 0) { out.unshift(n & 0xff); n >>= 8; }
  return [0x80 | out.length, ...out];
}

// GitHub hands out the key as PKCS#1 ("BEGIN RSA PRIVATE KEY"); WebCrypto imports only PKCS#8. Wrap it:
// SEQUENCE { INTEGER 0, SEQUENCE { OID rsaEncryption, NULL }, OCTET STRING { pkcs1 } }.
// Accepts the key as downloaded, pasted on one line (newlines turned into spaces), or already PKCS#8.
export function pemToPkcs8(pem) {
  const text = String(pem || "").replace(/\\n/g, "\n");
  const m = text.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/);
  if (!m) throw new Error("GH_APP_PRIVATE_KEY is not a PEM private key (no BEGIN/END lines)");
  const kind = m[1].trim();
  const bin = atob(m[2].replace(/[^A-Za-z0-9+/=]/g, ""));
  const der = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) der[i] = bin.charCodeAt(i);
  if (kind === "PRIVATE KEY") return der;
  if (kind !== "RSA PRIVATE KEY") throw new Error("GH_APP_PRIVATE_KEY has an unexpected type: " + kind);
  const alg = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const ver = [0x02, 0x01, 0x00];
  const oct = [0x04, ...derLen(der.length)];
  const inner = ver.length + alg.length + oct.length + der.length;
  const out = new Uint8Array([0x30, ...derLen(inner), ...ver, ...alg, ...oct, ...der]);
  return out;
}

// The app's own sign-in (a JWT valid for 9 minutes, backdated 60 s for clock drift), signed with its private key.
export async function appJwt(appId, pem, nowSec) {
  const now = nowSec ?? Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey("pkcs8", pemToPkcs8(pem), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const head = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const body = b64url(enc.encode(JSON.stringify({ iat: now - 60, exp: now + 540, iss: String(appId) })));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(head + "." + body));
  return head + "." + body + "." + b64url(sig);
}

// Constant-time comparison for the caller's shared secret.
export function sameSecret(a, b) {
  const x = enc.encode(String(a || "")), y = enc.encode(String(b || ""));
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0 && x.length > 0;
}
