import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { appJwt, sameSecret } from "./gh_jwt.js";

// github-dispatch (AQA, 29 Nov 2026): starts the repo's GitHub workflows for the database scheduler, signed in as the user's own
// GitHub App instead of a personal token. Replaces the app_config.github_pat token, which expired without warning on 28/29 Nov and
// which get_app_client_keys handed to anyone holding the public anon key.
//
// Secrets (Supabase Edge Function secrets, never in the repo or in a table the public key can read):
//   GH_APP_ID           the app's numeric id (not secret)
//   GH_APP_PRIVATE_KEY  the app's private key (.pem as downloaded, or pasted on one line); set by the user in the dashboard
// Callers prove themselves with the x-dispatch-secret header, which must equal app_config.dispatch_secret. That row is made in
// SQL (gen_random_bytes), is never shown anywhere, and the public key cannot read app_config (RLS; get_app_client_keys does not
// return it). This function reads it with the service-role key the platform provides.
// For each call it signs a 9-minute app JWT, swaps it for a 1-hour installation token limited to this repo and to Actions: write
// (cached in the isolate until 5 minutes before it expires), and calls GitHub. Nothing it returns contains a token.
//
// Body: {workflow, inputs?, ref?}  -> GitHub's own status and body (204 = accepted), so ops.workflow_dispatch_check reads it as before.
//       {check: true}              -> signs in and lists the repo's workflows without starting any; returns the token's permissions.
// Only these workflows can be started: the scheduled ones. Deploy workflows are refused.

const REPO = "alcharles1980-design/alpha-quant-analytics";
const ALLOWED = new Set(["pipeline.yml", "cycles.yml", "wholeday.yml", "tipranks-pipeline.yml", "nrs-refresh.yml"]);
const API = Deno.env.get("GH_API_BASE") || "https://api.github.com"; // overridable only for the local test

type Tok = { token: string; exp: number; inst: number; permissions?: unknown; expires_at?: string };
let cached: Tok = { token: "", exp: 0, inst: 0 };
let secret = { value: "", at: 0 };

async function dispatchSecret(): Promise<string> {
  if (secret.value && Date.now() - secret.at < 10 * 60_000) return secret.value;
  const url = Deno.env.get("SUPABASE_URL"), srk = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const r = await fetch(`${url}/rest/v1/app_config?key=eq.dispatch_secret&select=value`, { headers: { apikey: srk!, Authorization: `Bearer ${srk}` } });
  const rows = r.ok ? await r.json() : [];
  secret = { value: rows?.[0]?.value || "", at: Date.now() };
  return secret.value;
}

class Fail extends Error { constructor(public status: number, msg: string) { super(msg); } }

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function gh(path: string, auth: string, init: RequestInit = {}) {
  return fetch(API + path, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "aqa-github-dispatch",
      "Content-Type": "application/json", Authorization: auth,
    },
  });
}

async function installToken(): Promise<Tok> {
  if (cached.token && Date.now() < cached.exp - 5 * 60_000) return cached;
  const appId = Deno.env.get("GH_APP_ID"), pem = Deno.env.get("GH_APP_PRIVATE_KEY");
  if (!appId || !pem) throw new Fail(500, "GH_APP_ID or GH_APP_PRIVATE_KEY is not set");
  let jwt: string;
  try { jwt = await appJwt(appId, pem); } catch (e) { throw new Fail(500, "could not sign in as the app: " + (e as Error).message); }
  if (!cached.inst) {
    const r = await gh(`/repos/${REPO}/installation`, `Bearer ${jwt}`);
    if (!r.ok) throw new Fail(r.status, "the app is not installed on the repo, or the app id / key is wrong: " + (await r.text()).slice(0, 300));
    cached.inst = (await r.json()).id;
  }
  const r = await gh(`/app/installations/${cached.inst}/access_tokens`, `Bearer ${jwt}`, {
    method: "POST", body: JSON.stringify({ repositories: ["alpha-quant-analytics"], permissions: { actions: "write" } }),
  });
  if (!r.ok) throw new Fail(r.status, "GitHub refused an installation token: " + (await r.text()).slice(0, 300));
  const j = await r.json();
  cached = { token: j.token, exp: Date.parse(j.expires_at), inst: cached.inst, permissions: j.permissions, expires_at: j.expires_at };
  return cached;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  let want = "";
  try { want = await dispatchSecret(); } catch { /* treated as not set */ }
  if (!want) return json(500, { error: "app_config.dispatch_secret is not set or could not be read" });
  if (!sameSecret(req.headers.get("x-dispatch-secret"), want)) return json(401, { error: "not authorised" });
  let body: { workflow?: string; inputs?: Record<string, unknown>; ref?: string; check?: boolean };
  try { body = await req.json(); } catch { return json(400, { error: "body is not JSON" }); }
  try {
    const t = await installToken();
    if (body.check) {
      const r = await gh(`/repos/${REPO}/actions/workflows?per_page=50`, `Bearer ${t.token}`);
      const j = r.ok ? await r.json() : null;
      return json(r.ok ? 200 : r.status, {
        ok: r.ok, installation: t.inst, permissions: t.permissions, token_expires_at: t.expires_at,
        workflows: j ? j.workflows.map((w: { path: string; state: string }) => w.path.split("/").pop() + " " + w.state) : null,
      });
    }
    const wf = String(body.workflow || "");
    if (!ALLOWED.has(wf)) return json(400, { error: "workflow not allowed: " + wf, allowed: [...ALLOWED] });
    const inputs = body.inputs && typeof body.inputs === "object" ? body.inputs : {};
    const r = await gh(`/repos/${REPO}/actions/workflows/${wf}/dispatches`, `Bearer ${t.token}`, {
      method: "POST", body: JSON.stringify({ ref: body.ref || "main", inputs }),
    });
    const txt = await r.text();
    if (r.status === 401) cached = { token: "", exp: 0, inst: cached.inst };
    return new Response(r.status === 204 ? null : txt, { status: r.status, headers: { "Content-Type": "application/json" } });
  } catch (e) {
    const st = e instanceof Fail ? e.status : 502;
    return json(st, { error: (e as Error).message });
  }
});
