# The cycles bot's cycle count against the swing counts (Nov 28 2026)

**Question (Albert, 28 Nov 2026):** "In the other chat sessions, we used a simulation method to count cycles, find that and review
it and compare it" with the v740 Back-and-forth and 0.5 / 1 / 1.5 / 2% swing columns on Stock Selection.

## Which simulation

The cycles bot simulator, `cycles/botsim.py` (Albert's kit, unchanged), which builds the Stocks By Cycles Returns % List reports
(`cached_cycles_reports`, §9d). Base settings: levels a step apart, step = 0.1% of the first price rounded to the cent (at least 1¢),
profit taker = 5 steps, levels follow the price both ways, $1 a level, fills on touch, fresh at 8 pm ET, 1-minute SIP bars 4 am–8 pm plus
Blue Ocean overnight bars, in-bar path open → low → high → close (up bar) or open → high → low → close (down bar).

Other cycle counters in past chats, not used here: AQA's penny engine (§7: ticks, $0.01 levels pre-seeded from the open to +1%), a
VWAP-crossing count and a one-level walk-forward (Jun 2026 design notes), and the bucket / hindsight simulations of Oct 2026.

## Checks of the simulator

- `mini.py`: the counting rule written again in 15 lines (a level is bought when the path falls to it and it is free, sold when the path
  rises to its target). Equal to botsim on **50 of 50** name-days (10 names × 5 bot days, 16,439 cycles) and to the published
  "cycles at 0.5%" on **49 of 49**.
- So the count is exactly that rule on that path; what it leaves out comes from the inputs (below).

## How the count relates to the swing count

- `mini2.py`: every cycle starts and ends inside **one up-move of the zigzag at the profit taker** (a move of at least 0.5% from a turning
  point). None of the 16,439 crossed a 0.5% pull-back. This follows from the rule: a lot is sold 0.5% above where it was bought, and the
  zigzag cannot turn down before price has fallen 0.5%.
- So cycles = sum over the day's 0.5% up-moves of the levels each one pays out, roughly (size of the move − PT) ÷ step + 1, plus levels
  refilled on smaller pull-backs inside the move. A formula with only the first part (`mech.py`, "identity") is exact on 18 of 50 and
  1.4% low at the median (p90 16%, at most 37%); the rest are those refills.
- The swing count counts the up-moves (and down-moves); the bot weights each up-move by its size in steps. On the same 1-minute 8 pm–8 pm
  path the 0.5% swing count is a median **4.1×** the 5-minute 4 am–8 pm one shown on the page (NVDA 20 Nov: 146 vs 28).

## Cross-section, all list names, 15 bot days 6–27 Nov (`xsec.py`, 5,234 name-days)

Spearman across names each day, median of the 15 days:

| measure (same day) | cycles at 0.5% | return at 0.5% |
|---|---|---|
| distance walked, 5-minute path ÷ price | **0.955** | 0.721 |
| 0.5% swings | 0.921 | **0.729** |
| 1% / 1.5% / 2% swings | 0.892 / 0.857 / 0.815 | 0.672 / 0.645 / 0.613 |
| whole-day true range | 0.904 | 0.708 |
| back and forth (path ÷ range) | 0.065 | 0.100 |

Back and forth is the shape of the day, not its size: alone it says almost nothing, but beside the range it adds (rank R² for cycles 0.83
→ 0.91; for return 0.48 → 0.53; the 0.5% swings add more to return, 0.48 → 0.57).

**Return depends on direction, cycles do not** (median return at 0.5% by thirds of each day, same names):

| size of day | down | flat | up |
|---|---|---|---|
| small | 1.4% | 1.3% | 1.9% |
| middle | 1.9% | 2.9% | 4.6% |
| big | 4.1% | 5.7% | 9.5% |

Cycles in the big third: 244 / 187 / 272. On a falling day the bot buys levels that are not sold, so the same cycles earn on more capital.

## Tomorrow's result from the last 10 sessions (`fwd.py`, `fwd2.py`)

Median Spearman over the 10 bot days with 5 earlier bot days (13–27 Nov):

| predictor | cycles | return |
|---|---|---|
| bot's own cycles, last 5 days | 0.933 | 0.684 |
| bot's own return, last 5 days | 0.803 | 0.648 |
| 0.5% swings, last 10 sessions | 0.920 | 0.688 |
| whole-day ATR, last 10 sessions | 0.921 | 0.682 |
| distance walked, last 10 sessions | 0.924 | 0.667 |
| back and forth, last 10 sessions | 0.313 | 0.143 |

The 0.5% swing column predicts the bot's next day as well as the bot's own recent results do. Beside the ATR it adds a little (rank R²
for tomorrow's return 0.480 → 0.502; back and forth 0.480 → 0.484). Three weeks of data, one period: a description, not a test.

## Flaws found in the simulation's inputs

1. **"At 0.5%" is not always 0.5%.** The step is 0.1% rounded to the cent, so on 45 of the 350 names the profit taker runs at
   0.34–0.67% (most under about $45: RKT, AAL, SOFI, F at 0.37–0.42%; SCHD, CMG, KDP at 0.56%), and SNXX at 1.1–3.0%.
2. **Fills on touch, 1-minute bars** (the kit's own calibration, 19–27 Oct): cycles +14% against the live bot, pre-market +28%,
   regular hours −16% (swings inside a minute are missed).
3. **The in-bar path is assumed**: one low and one high per minute, in an order set by the bar's colour.

## Options 1 and 3 of the overlap-ratio research against the bot (`options13.py`, `options13_roll5.py`)

Asked (28 Nov, 17:17 ET) what the two options not built would add. Option 1 = range overlap (share of the day's range inside the day
before), 4 am–8 pm (the 3-trades-or-$100k range) and regular hours; option 3 = trend efficiency (|move| ÷ Σ|daily change|) and the
Choppiness Index on whole-day true ranges. Predictors from the 10 sessions before; windows with a >35% close-to-close day (a split in
these raw prices) left out.

| from the 10 sessions before | next day's return (14 days) | next 5-session return (11 windows, lots carried) | beyond ATR + 0.5% swings, 5-session |
|---|---|---|---|
| ATR (whole day) | 0.69 | 0.73 | — |
| 0.5% swings | 0.70 | 0.74 | — |
| overlap, 4 am–8 pm | 0.16 | 0.15 | −0.06 (2 of 11 positive) |
| overlap, regular hours | 0.05 | 0.04 | −0.01 (5 of 11) |
| trend efficiency | 0.00 | 0.09 | +0.05 (8 of 11) |
| Choppiness Index | 0.09 | −0.15 | −0.06 (3 of 11) |

Neither option helps pick names for the bot in advance: what overlap shows alone is size it shares with ATR. In the same window they
describe the result well (5-session return at 0.5%, median, 15 windows pooled, by thirds of each window):

| size of the window's ATR | trended down | sideways | trended up | low chop | mid | high chop |
|---|---|---|---|---|---|---|
| small | 2.0% | 3.2% | 5.2% | 2.2% | 3.5% | 4.5% |
| middle | 4.0% | 5.5% | 9.0% | 3.8% | 5.3% | 6.9% |
| big | 8.4% | 11.7% | 17.2% | 8.1% | 11.6% | 13.0% |

Signed trend efficiency vs the window's return: 0.33. A lead, not tested further: beyond ATR and the 0.5% swing count, the
back-and-forth ratio went with a *lower* next-day return (partial −0.13, 3 of 14 days positive; windows overlap day to day, so the
spread is overstated). Three weeks of one falling market; 22-session runs could not be tested (25 stored sessions).

## Run

`python3 -I fetch_inputs.py` (reports and whole-day rows with the app's public key), then `xsec.py`, `fwd.py`, `fwd2.py`, `options13.py`, `options13_roll5.py`; `mech.py` (writes
`mech.csv`), then `mini.py` and `mini2.py`, pull 1-minute bars from Alpaca (key from `get_app_client_keys`, in memory only).
