import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createRemoteJWKSet, jwtVerify } from "https://esm.sh/jose@5.9.6";

// adv-lists-publish (AQA, 25 Nov 2026, v725): the door through which the cycles workflow writes the four ADV lists into
// public.adv_tier_lists, so that public.segmented_lists (and Stock Selection, the lab's reports and sector-refresh) follow the
// weekly lists instead of a frozen snapshot.
//
// Who may write: only a run of .github/workflows/cycles.yml on main in alcharles1980-design/alpha-quant-analytics. The job sends its
// GitHub Actions OIDC token (audience "aqa-adv-lists") in the x-github-oidc header; this function checks the token's signature against
// GitHub's published keys and its claims (issuer, audience, repository, workflow, branch, expiry). No secret is stored anywhere: the
// token is minted by GitHub for that run and expires within minutes. The anon key alone gets 401.
//
// What it writes: nothing itself. It calls public.adv_lists_publish(p_payload, p_dry_run) with the service-role key; that function
// (SECURITY INVOKER: adv_tier_lists is RLS read-only, so only the service role can write through it) checks the lists (nested, ranks
// 1..n in ADV order, thresholds, sizes, no inverse ETFs from adv_list_exclusions, snapshot not older than the stored one) and adds the
// snapshot in one transaction. Additive only: a date already stored is accepted again only with identical names, and left as it is.
//
// Body: {snapshot_date, rows: [...adv_tier_lists columns], dry_run?}. Returns the function's JSON ({ok, snapshot_date, counts, ...}).

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "aqa-adv-lists";
const REPO = "alcharles1980-design/alpha-quant-analytics";
const WORKFLOW = `${REPO}/.github/workflows/cycles.yml@refs/heads/main`;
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
    return json(403, { error: "token is not from the cycles workflow on main", repository: claims.repository, workflow_ref: claims.workflow_ref });
  }
  let body: { snapshot_date?: string; rows?: unknown[]; dry_run?: boolean };
  try { body = await req.json(); } catch { return json(400, { error: "body is not JSON" }); }
  if (!body?.snapshot_date || !Array.isArray(body.rows)) return json(400, { error: "snapshot_date and rows are required" });
  const r = await fetch(`${SB_URL}/rest/v1/rpc/adv_lists_publish`, {
    method: "POST",
    headers: { apikey: SRK, Authorization: `Bearer ${SRK}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_payload: { snapshot_date: body.snapshot_date, rows: body.rows }, p_dry_run: !!body.dry_run }),
  });
  const t = await r.text();
  let out: unknown; try { out = JSON.parse(t); } catch { out = { raw: t.slice(0, 500) }; }
  if (!r.ok) return json(r.status === 400 ? 422 : 502, { error: "adv_lists_publish refused", status: r.status, detail: out });
  return json(200, out);
});
