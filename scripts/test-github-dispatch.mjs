// Tests for supabase/functions/github-dispatch/gh_jwt.js (29 Nov 2026). Makes a throwaway RSA key in GitHub's format (PKCS#1),
// signs an app JWT with the function's own code, and checks the signature with Node's crypto against the public key.
// Positive control: a JWT signed by a different key must fail. No network, no real key.
import { generateKeyPairSync, createVerify, createPublicKey } from "node:crypto";
import { appJwt, pemToPkcs8, sameSecret } from "../supabase/functions/github-dispatch/gh_jwt.js";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const mk = () => generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs1", format: "pem" } });
const { privateKey, publicKey } = mk();
const other = mk();
const verify = (jwt, pub) => { const [h, b, s] = jwt.split("."); const v = createVerify("RSA-SHA256"); v.update(h + "." + b); return v.verify(createPublicKey(pub), Buffer.from(s, "base64url")); };
const now = 1764400000;

ok(privateKey.startsWith("-----BEGIN RSA PRIVATE KEY-----"), "test key is PKCS#1, the format GitHub downloads");
const variants = {
  "as downloaded": privateKey,
  "pasted on one line (newlines as spaces)": privateKey.replace(/\n/g, " "),
  "with literal \\n escapes": privateKey.replace(/\n/g, "\\n"),
  "with Windows line ends and spaces around": "  " + privateKey.replace(/\n/g, "\r\n") + "  ",
};
for (const [name, pem] of Object.entries(variants)) {
  const jwt = await appJwt("123456", pem, now);
  const [h, b] = jwt.split(".").map((x, i) => i < 2 ? JSON.parse(Buffer.from(x, "base64url").toString()) : x);
  ok(verify(jwt, publicKey), `signature verifies: ${name}`);
  ok(h.alg === "RS256" && h.typ === "JWT" && b.iss === "123456" && b.iat === now - 60 && b.exp === now + 540, `header and claims right: ${name}`);
}
// PKCS#8 input passes through
const { privateKey: p8, publicKey: pub8 } = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
ok(verify(await appJwt("1", p8, now), pub8), "signature verifies: key already PKCS#8");
// positive control: other key's public key must not verify
ok(!verify(await appJwt("123456", privateKey, now), other.publicKey), "control: a different public key rejects the signature");
// the wrapper is exactly what Node itself makes for PKCS#8
const node8 = Buffer.from(createPublicKey(privateKey) && (await import("node:crypto")).createPrivateKey(privateKey).export({ type: "pkcs8", format: "der" }));
ok(Buffer.compare(Buffer.from(pemToPkcs8(privateKey)), node8) === 0, "PKCS#1 -> PKCS#8 wrapper is byte-identical to Node's own conversion");
let threw = ""; try { pemToPkcs8("not a key"); } catch (e) { threw = e.message; }
ok(/BEGIN\/END/.test(threw), "a value without PEM lines is refused with a clear message");
ok(sameSecret("abc123", "abc123") && !sameSecret("abc123", "abc124") && !sameSecret("", "") && !sameSecret("abc", "abc123") && !sameSecret(null, "x"), "shared-secret comparison");
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
