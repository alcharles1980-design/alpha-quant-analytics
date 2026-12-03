# gammalab: the research lab's gamma code, run by AQA (v760, 2 Dec 2026)

Stock Selection's **GEX & gamma** and **Options implied volatility** groups come from here. Albert, 2 Dec 2026: "a new column called
gex and gamma ... the relevant respective gex levels for the nearest two expiries" and "a separate section called options implied
volatility with the relevant levels for the nearest 2 expiries"; every name on the page; before the open, every 30 minutes and once
after the close; an AQA job with a copy of the lab's code.

## What is copied, verbatim

From `alcharles1980-design/quant-research-lab` at commit **`9033a494`** (D-275, D-276, D-278, D-279; the lab's `docs/GAMMA.md`). v760 copied
`f4e84db5`; v761 (3 Dec 2026) took `9033a494`: call levels C1-C3 and put levels P1-P3, ranked on call and on put gamma separately, both
expiries (`gamma/engine.py`, `gamma/levels.py`, `gamma/schema.json`; `engine/implied_range.py` unchanged).

| file | what |
|---|---|
| `gamma/engine.py` | the gamma engine: Black-76 implied vols on the parity forward, GEX = gamma x open interest x 100 x S^2 x 1%, net = calls - puts (dealers assumed long calls, short puts), the flip, levels G1-G3, call levels C1-C3 and put levels P1-P3 (D-279; C1 = the call wall, P1 = the put wall), walls, the implied move |
| `gamma/levels.py` | `snapshot(sym)`, the standard record per name, and `summary_row`, the flat row the page shows |
| `gamma/schema.json` | every field's label, format and explanation (schema v3); the page takes its wording from the copy stored with each run |
| `engine/implied_range.py` + `engine/artifacts/implied_range.json` | the day's forecast range W (EXP-0235) that sets the band and spacing of the levels |

**Do not edit these files here.** When the lab changes them, copy them again from the lab at the new commit, change `COPY_OF` in
`run.py`, and check `python3 gammalab/run.py --names NVDA,SNXX --dry` against the lab's own `python -m gamma.levels` at the same moment
(after the close both read the close's quotes, so the outputs must be identical).

## What is AQA's

| file | what |
|---|---|
| `momentum/data.py` | the lab reads its key from `~/.config/alpaca/paper.env`; here `headers()` reads `APCA_DATA_KEY_ID` / `APCA_DATA_SECRET_KEY` from the environment, set by `run.py` from the app's own key (rpc `get_app_client_keys`, AQA's Algo Trader Plus key). Never printed. |
| `lab/data/alpaca.py` | the lab's `get()` (same retries, same return shape), with the key above |
| `daily/data.py` | `calendar_sessions()` from Alpaca's calendar (the lab reads a file that ends Dec 2026); `option_chain_close` and `implied_move_rule` verbatim |
| `run.py` | every name on the page (view `stock_selection_names`) -> `snapshot` -> `summary_row`, 6 at a time, then the Edge Function `gamma-publish` (GitHub OIDC), then reads every row back |

## Run

```bash
python3 gammalab/run.py --names NVDA,SNXX --dry     # those names, printed and saved to gammalab/out/latest.json, nothing published
```

Publishing works only from `.github/workflows/gamma.yml` on main (the Edge Function checks the job's OIDC token). pg_cron dispatches it
(`ops.gamma_dispatch`, CLAUDE.md 8y). Research only: Alpaca market data GET, no orders.

## Caveats (the lab's, shown on the page)

- Dealer positioning is assumed (long calls, short puts), never observed. If they were positioned the other way, every state reverses.
- Open interest is a day old, and options traded today (0DTE especially) are not in it.
- Description, not a tested signal: the lab's forward test (EXP-0238, from 1 Dec 2026) is judged at 40 sessions.
