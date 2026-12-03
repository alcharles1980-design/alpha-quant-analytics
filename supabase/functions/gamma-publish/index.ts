import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createRemoteJWKSet, jwtVerify } from "https://esm.sh/jose@5.9.6";

// gamma-publish (AQA, 2 Dec 2026, v760): the door through which the gamma workflow writes, for every name Stock Selection shows, the
// options gamma levels and implied moves of the two nearest expiries into public.gamma_levels (one row per name) and the run's meta
// into public.gamma_meta / public.gamma_runs, for Stock Selection's "GEX & gamma" and "Options implied volatility" groups.
// The same pattern as wholeday-publish (v736) and adv-lists-publish (v725, CLAUDE.md 8):
//
// Who may write: only a run of .github/workflows/gamma.yml on main in alcharles1980-design/alpha-quant-analytics. The job sends its
// GitHub Actions OIDC token (audience "aqa-gamma") in the x-github-oidc header; this function checks the token's signature against
// GitHub's published keys and its claims (issuer, audience, repository, workflow, branch, expiry). No secret is stored anywhere.
// The anon key alone gets 401.
//
// What it writes: nothing itself. It calls public.gamma_publish(p_meta, p_rows, p_dry_run) with the service-role key; that function
// (SECURITY INVOKER: the tables are RLS read-only, so only the service role can write through it) checks the run and every row and
// upserts them (additive: no row is deleted).
//
// Body: {meta: {...}, rows: [...], dry_run?}. Returns the function's JSON ({ok, rows, ...}).

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "aqa-gamma";
const REPO = "alcharles1980-design/alpha-quant-analytics";
const WORKFLOW = `${REPO}/.github/workflows/gamma.yml@refs/heads/main`;
const JWKS = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks`));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  // the body is read before any answer: answering 401 while a ~0.6 MB upload was still arriving left the client waiting (seen 2 Dec 2026)
  let raw = "";
  try { raw = await req.text(); } catch { return json(400, { error: "body could not be read" }); }
  const tok = req.headers.get("x-github-oidc") || "";
  if (!tok) return json(401, { error: "x-github-oidc token missing" });
  let claims: Record<string, unknown>;
  try {
    const v = await jwtVerify(tok, JWKS, { issuer: ISSUER, audience: AUDIENCE });
    claims = v.payload as Record<string, unknown>;
  } catch (e) {
    return json(401, { error: `OIDC token rejected: ${(e as Error).message}` });
  }
  if (claims.repository !== REPO || claims.workflow_ref !== WORKFLOW || claims.ref !== "refs/heads/main") {
    return json(403, { error: "token is not from the gamma workflow on main", repository: claims.repository, workflow_ref: claims.workflow_ref });
  }
  let body: { meta?: unknown; rows?: unknown[]; dry_run?: boolean };
  try { body = JSON.parse(raw); } catch { return json(400, { error: "body is not JSON" }); }
  if (!body?.meta || typeof body.meta !== "object") return json(400, { error: "meta is required" });
  if (!Array.isArray(body?.rows) || !body.rows.length) return json(400, { error: "rows are required" });
  const r = await fetch(`${SB_URL}/rest/v1/rpc/gamma_publish`, {
    method: "POST",
    headers: { apikey: SRK, Authorization: `Bearer ${SRK}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_meta: body.meta, p_rows: body.rows, p_dry_run: !!body.dry_run }),
  });
  const t = await r.text();
  let out: unknown; try { out = JSON.parse(t); } catch { out = { raw: t.slice(0, 500) }; }
  if (!r.ok) return json(r.status === 400 ? 422 : 502, { error: "gamma_publish refused", status: r.status, detail: out });
  return json(200, out);
});
