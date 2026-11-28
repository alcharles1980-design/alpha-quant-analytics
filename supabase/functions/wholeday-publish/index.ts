import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createRemoteJWKSet, jwtVerify } from "https://esm.sh/jose@5.9.6";

// wholeday-publish (AQA, 27 Nov 2026, v736): the door through which the wholeday workflow writes each ADV-list name's whole-day
// (4 am - 8 pm ET) high and low per finished session into public.wholeday_ranges, for Stock Selection's Whole-day ATR group.
// The same pattern as adv-lists-publish (v725, CLAUDE.md 8):
//
// Who may write: only a run of .github/workflows/wholeday.yml on main in alcharles1980-design/alpha-quant-analytics. The job sends its
// GitHub Actions OIDC token (audience "aqa-wholeday") in the x-github-oidc header; this function checks the token's signature against
// GitHub's published keys and its claims (issuer, audience, repository, workflow, branch, expiry). No secret is stored anywhere.
// The anon key alone gets 401.
//
// What it writes: nothing itself. It calls public.wholeday_publish(p_rows, p_dry_run) with the service-role key; that function
// (SECURITY INVOKER: wholeday_ranges is RLS read-only, so only the service role can write through it) checks every row (ticker shape,
// weekday not in the future, raw_h >= wd_h >= reg_h >= reg_l >= wd_l >= raw_l > 0, the source labels) and upserts them.
//
// Body: {rows: [...], dry_run?}. Returns the function's JSON ({ok, rows, dates}).

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "aqa-wholeday";
const REPO = "alcharles1980-design/alpha-quant-analytics";
const WORKFLOW = `${REPO}/.github/workflows/wholeday.yml@refs/heads/main`;
const JWKS = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks`));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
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
    return json(403, { error: "token is not from the wholeday workflow on main", repository: claims.repository, workflow_ref: claims.workflow_ref });
  }
  let body: { rows?: unknown[]; dry_run?: boolean };
  try { body = await req.json(); } catch { return json(400, { error: "body is not JSON" }); }
  if (!Array.isArray(body?.rows) || !body.rows.length) return json(400, { error: "rows are required" });
  const r = await fetch(`${SB_URL}/rest/v1/rpc/wholeday_publish`, {
    method: "POST",
    headers: { apikey: SRK, Authorization: `Bearer ${SRK}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_rows: body.rows, p_dry_run: !!body.dry_run }),
  });
  const t = await r.text();
  let out: unknown; try { out = JSON.parse(t); } catch { out = { raw: t.slice(0, 500) }; }
  if (!r.ok) return json(r.status === 400 ? 422 : 502, { error: "wholeday_publish refused", status: r.status, detail: out });
  return json(200, out);
});
