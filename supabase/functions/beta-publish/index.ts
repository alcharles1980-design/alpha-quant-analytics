import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createRemoteJWKSet, jwtVerify } from "https://esm.sh/jose@5.9.6";

// beta-publish (AQA, 9 Dec 2026, v767): the door through which the cycles workflow writes Beta return (the cycles bot simulator with
// increment 0.5%, profit taker 1.5%, $500 a level, over the 8 pm -> 8 pm ET bot day; cycles/beta_rank.py) for every name Stock Selection
// shows into public.beta_returns (one row per name and bot day) and the run's meta into public.beta_meta, for Stock Selection's
// "Beta return" group. The same pattern as chop-publish (v762), gamma-publish (v760), wholeday-publish (v736), adv-lists-publish (v725):
//
// Who may write: only a run of .github/workflows/cycles.yml on main in alcharles1980-design/alpha-quant-analytics. The job sends its
// GitHub Actions OIDC token (audience "aqa-beta") in the x-github-oidc header; this function checks the token's signature against
// GitHub's published keys and its claims (issuer, audience, repository, workflow, branch, expiry). No secret is stored anywhere.
// The anon key alone gets 401.
//
// What it writes: nothing itself. It calls public.beta_publish(p_meta, p_rows, p_dry_run) with the service-role key; that function
// (SECURITY INVOKER: the tables are RLS read-only, so only the service role can write through it) checks the run and every row and
// upserts them (additive: no row is deleted).
//
// Body: {meta: {...}, rows: [...], dry_run?, live?}. Returns the function's JSON ({ok, rows, ...}).
//
// v771 (10 Dec 2026): live=true carries the bot day in progress so far (cycles/beta_live.py) and goes to public.beta_live_publish
// (table beta_live, meta beta_live_meta), for Stock Selection's "Current day beta return". It may come from cycles.yml or from
// .github/workflows/beta-live.yml (the hourly run, pg_cron beta-live-dispatch); finished bot days (live absent) only from cycles.yml.

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "aqa-beta";
const REPO = "alcharles1980-design/alpha-quant-analytics";
const WORKFLOW = `${REPO}/.github/workflows/cycles.yml@refs/heads/main`;
const WORKFLOW_LIVE = `${REPO}/.github/workflows/beta-live.yml@refs/heads/main`;
const JWKS = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks`));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  // the body is read before any answer: answering 401 while a ~0.3 MB upload was still arriving left the client waiting (gamma-publish, 2 Dec 2026; CLAUDE.md 5.4)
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
  let body: { meta?: unknown; rows?: unknown[]; dry_run?: boolean; live?: boolean };
  try { body = JSON.parse(raw); } catch { return json(400, { error: "body is not JSON" }); }
  const live = body?.live === true;
  const okWf = claims.workflow_ref === WORKFLOW || (live && claims.workflow_ref === WORKFLOW_LIVE);
  if (claims.repository !== REPO || !okWf || claims.ref !== "refs/heads/main") {
    return json(403, { error: live ? "token is not from the cycles or beta-live workflow on main" : "token is not from the cycles workflow on main",
                       repository: claims.repository, workflow_ref: claims.workflow_ref });
  }
  if (!body?.meta || typeof body.meta !== "object") return json(400, { error: "meta is required" });
  if (!Array.isArray(body?.rows) || !body.rows.length) return json(400, { error: "rows are required" });
  const fn = live ? "beta_live_publish" : "beta_publish";
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: SRK, Authorization: `Bearer ${SRK}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_meta: body.meta, p_rows: body.rows, p_dry_run: !!body.dry_run }),
  });
  const t = await r.text();
  let out: unknown; try { out = JSON.parse(t); } catch { out = { raw: t.slice(0, 500) }; }
  if (!r.ok) return json(r.status === 400 ? 422 : 502, { error: `${fn} refused`, status: r.status, detail: out });
  return json(200, out);
});
