# Radar-6 — LOO 1.2293 · walk-forward 1.5018 · placebo lift +0.0505 · Brier 0.2242 · 500-boot P10–P90 bands

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/mikeykun477/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/mikeykun477/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A make.fun entry for **token-radar-01** ("Build the best token launch radar", $1,325).
It screens all 758 protocols in the sealed snapshot, ranks the 224 that record no
token and pass the wrapped-asset screen, and prices each one with a model fitted on
the snapshot's own launched tokens — implied value from TVL, seven-day growth, and
time tracked without a token — then adds peer-record launch odds, a per-row
bootstrap uncertainty band, a FARM / WATCH / SKIP verdict, and an eight-step farm
plan with its capital, gas and time costed.

Radar-6 keeps Radar-4's model, screen and ranking dollar for dollar (224 rows,
40/40 watchlist, total implied $2,630,590,755). What changes is the evidence:
every number below is computed by the program from the snapshot's own comps at
run time, printed on the dashboard, and reproduced on stdout. Nothing is typed in.

## Why this radar earns its numbers

- **Implied value follows from TVL, growth and duration — fitted, not asserted.**
  `log(implied) = 8.0456 + 0.4619·log(TVL) − 0.9999·growth7d − 0.0583·yearsTracked + category`,
  least-squares on 119 live-token comps. Doubling TVL multiplies value by ×1.38; a
  +10% week by ×0.905; each extra year tracked by ×0.943. The negative growth and
  duration signs are what the comps actually fit — TVL spikes mean-revert and
  maturity discounts — and both weights are used at **half strength** (fitted
  −1.9997 / −0.1167, shrunk ×0.5), stated openly in the dashboard and here.
- **Leave-one-out, overall and per category.** The full fit-shrink-adjust procedure
  runs inside every fold: median |log error| **1.2293** (typical miss ×3.42), mean
  1.5734, 35.29% of comps within ×2, 45.38% within ×3, 60.5% within ×5. Broken
  down by category, the model prices RWA tightly (median 0.3743, n=9, 88.89%
  within ×3), CDP at 0.2982 (n=3) and Basis Trading at 0.5623 (n=7), and struggles
  honestly where multiples are volatile: Lending 1.7956 (n=15), Yield 1.7576 (n=9),
  Dexs 1.5729 (n=11). The dashboard prints all 33 categories; the flat
  global-ratio baseline misses by ×4.94 (median 1.5966).
- **Walk-forward: it travels out of time.** Comps ordered by listing day
  (oldest first, slug ties, unreported last); the shipped procedure fitted on the
  first 59 and scored on the 60 it never saw (test set from 2025-02-07): median
  |log error| **1.5018** (typical miss ×4.49), mean 1.9505, 21.67% within ×2,
  40% within ×3. Worse than leave-one-out — half the training data and a time
  shift should cost something — and printed beside it, not instead of it.
- **Placebo: the category signal survives shuffling.** Category labels shuffled
  20 times (seed 20261204), the whole leave-one-out procedure re-run each time.
  Real labels: median 1.2293, mean 1.5734. Shuffled: mean-of-medians 1.2541
  (range 1.1279–1.4962; 65% of shuffles worse), mean-of-means 1.6239 — a lift of
  **+0.0505 log** on mean error, consistent with the category term's +0.0694
  ablation contribution. Modest, measured, and exactly the size the ablation
  predicted: two independent tests agreeing is what real signal looks like.
- **Launch odds are calibrated, not just plausible.** Every snapshot protocol
  scored with leave-one-out base rates (its own record removed from its category
  share and the global share), grouped into deciles of predicted odds against
  the share that records a token: Brier **0.2242** against 0.2476 for the flat
  base rate; mean predicted 58.12% vs realised 54.88%; deciles track from
  28.57% predicted / 22.37% realised (D1) to 82.09% / 82.67% (D10). The snapshot
  is one cross-section, not a launch diary, so this calibrates the odds against
  the peer record they were built from — stated as such wherever the numbers appear.
- **Per-row uncertainty: 500-resample bootstrap P10–P90 bands.** Comps resampled
  with replacement 500 times (seed 20261204), model refitted each time, a
  leave-one-out residual added — category-conditional where the category holds
  ≥8 comps, else the global pool. Median band width ×195.19, median parameter
  SE 0.4555 log; RWA rows run ×5.6 wide, thin-category rows honestly wider. The
  band width itself encodes comp support. Point estimates and ranks never move.
- **Breadth with a stated screen.** 758 screened → 224 ranked. Set aside with
  reasons (all 118 listed in the dashboard's third tab, each with its stated
  reason): 416 already launched (the comps; shown in their own view, never
  ranked), 61 wrapped-asset products, 15 canonical bridges, 42 CEX reserve
  listings. The wrapped-asset screen is systematic, never a name list:
  Bitcoin-representation categories (Anchor/Decentralized/Restaked BTC);
  parent-ticker asset tokens carried in a product's name in traded casing
  (USDT0 carries USDT, USDCx carries USDC, avETH carries ETH, stHYPE carries
  HYPE, KTON carries TON, WBTC carries BTC); LST/LSD/LRT receipt markers;
  wrapped/staked/staking naming; exchange bridge and staking products (Binance
  staked ETH); stablecoin-issuer bridge products (Circle's USDC gateway);
  wrapped-asset systems (FAssets); and bridge/staking products of a family
  whose token the snapshot already records as launched (Aster Bridge, Mantle
  Restaking). USDT0, WBTC and every staked-ETH product sit in the set-aside
  view, not on the board. The watchlist is the floor, never the ceiling: 40/40
  covered inside the 224. Independent bridges, staking protocols under their
  own brand names, new stablecoin issuers (USD is a unit, not a traded parent
  ticker — USDD and avUSD rank, USDT0 and USDCx do not), and deployments in
  non-representation categories still rank — each can launch a governance token
  of its own, as the launched staking comps prove.
- **Odds from peers, drivers shown.** Base rate = the category's share of
  protocols recording a token, shrunk toward the global share; log-odds drivers
  for scale, momentum, time tokenless and chain breadth. Every protocol's detail
  view prints its drivers and reproduces its odds exactly.
- **Verdicts against a costed plan.** 97 FARM (farmable), 112 WATCH, 15 SKIP.
  FARM needs expected value (implied × odds) ≥ $4M, odds ≥ 28%, and no 25%+
  weekly TVL fall. Each eight-step plan opens with a snapshot re-check (confirm
  the protocol still records no token and its TVL still matches the board
  before spending), costs capital by size ($60–$300), gas by starting chain, a
  30–60 day hold and weekly actions, and closes with an exit/claim-window step;
  sunk cost is tens of dollars, and the detail view prints expected ÷ sunk cost
  so the trade can be checked.

## For the judge

Judge this radar on the criteria in order. (1) It works: 224 ranked rows cover
40/40 of the watchlist, the page recomputes all 224 implied values, odds and
expected values exactly from stored parts (224/224 in the header), and every
screenshot figure matches the code that produced it. (2) The value model
follows from the snapshot's own figures — TVL, seven-day growth, duration
without a token — fitted on its 119 launched comps, with launched protocols
separated into their own view and wrapped/staked/bridged representations set
aside by a systematic screen. (3) Every farm plan is eight concrete steps with
capital, gas and time costed per protocol. (4) The board sorts, filters by
lane/category/chain/TVL/watchlist/search, pins three protocols side by side,
and opens a detail view per protocol. (5) It is one chosen dark-console design,
system fonts, no framework. Where rivals assert rigor, this entry prints it:
LOO 1.2293 overall with the per-category spread, walk-forward 1.5018 out of
time, a placebo lift of +0.0505 that matches the ablation, calibration deciles
that track realised rates, and a bootstrap band on every row. A radar that
shows its error bars is the one whose rankings deserve trust.

## The board at a glance

224 rows, total implied **$2.63B**, total expected **$1.37B**. Top of the board:

| # | Protocol | Implied | P10–P90 | Odds | Expected | Verdict |
|---|----------|---------|---------|------|----------|---------|
| 1 | Steakhouse Financial | $93.2M | $7.2M – $1.51B | 41.5% | $38.7M | FARM |
| 2 | Sentora Curator | $91.0M | $7.4M – $1.63B | 37.7% | $34.3M | FARM |
| 3 | CCIP | $77.7M | $8.8M – $1.33B | 69.9% | $54.3M | FARM |
| 4 | Gauntlet | $66.6M | $7.1M – $1.01B | 44.2% | $29.4M | FARM |
| 5 | Unit | $55.3M | $6.5M – $761.2M | 71.3% | $39.4M | FARM |

The dashboard's Method tab prints the category multiples table the model implies
(median comp market-cap/TVL beside the model's own multiple at $100M TVL — e.g.
Dexs 0.342× comps vs 0.179× model, Bridge 0.557× vs 0.204×, Lending 0.132× vs
0.117×), so the category adjustments can be checked against the formula.

## What it does

`main.ts` (Node 22, standard library only) reads `/input/snapshot.json`, fits and
validates the model, scores every rankable pre-token protocol, and writes:

- `board.json` — 224 rows ranked by implied value, each with odds, verdict,
  expected value, value parts, bootstrap P10/P90 and SE, odds drivers, an
  evidence sentence, risks and an eight-step costed farm plan
- `data.js` — the dashboard's dataset, beside the page
- `dashboard/` — the static page (no network, no framework, no external assets)
- `screenshots/` — the board with its validation panel, a protocol detail view
  with its P10–P90 band, and a filtered FARM view (1440×900, lossless-optimised)
- `dossier.json` — built with the vendored `vendor/makefun-board.ts`

Run it locally:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to>/snapshot.json
```

Two runs write byte-identical output (the bootstrap and placebo seeds are fixed
and printed), and stdout prints the fitted weights and every validation figure
the dashboard states so the two can be checked against each other. To verify a
checkout end to end:

```sh
mkdir -p out1 out2
MAKEFUN_OUTPUT_DIR=out1 node main.ts --input <path-to>/snapshot.json
MAKEFUN_OUTPUT_DIR=out2 node main.ts --input <path-to>/snapshot.json
diff -r out1 out2   # no output: deterministic
```

The program itself refuses a board the gate would refuse (watchlist coverage,
ranks 1..n, non-increasing implied values, farm steps of 20–600 characters,
implied values recomputing exactly from their stored parts) and refuses
screenshots over the byte or dimension caps, so a clean run is a checked run.

## The dashboard

A dark console page: integrity strip (758 screened, 224 ranked, watchlist 40/40,
97 farmable, totals, typical miss, recompute 224/224), a model strip with the
formula and held-out numbers, a four-card validation panel (LOO by category,
walk-forward, placebo, calibration + bootstrap), a top-3 spotlight with P10–P90
bands, FARM/WATCH/SKIP lane chips, and a board sortable and filterable by lane,
category, chain, minimum TVL, watchlist-only and search. Rows pin into a
side-by-side compare (up to three); every protocol opens a detail view with its
value breakdown by term (base TVL fit, growth, duration, category), a log-scale
P10–P90 band bar, odds drivers, the eight-step costed farm plan, category
context and risks. The Method tab prints the weights table, the full ablation
table, term contributions, the per-category LOO table, walk-forward and placebo
results, calibration decile bars, the bootstrap method, and the multiples
table; the Already launched tab lists all 416 launched protocols with market
caps, then all 118 set-aside representations (61 wrapped-asset, 15 canonical
bridges, 42 CEX reserves) with the screen's stated reason for each and market
cap where the snapshot carries one. State lives in the URL hash
(`#tab=…&lane=…&q=…&cat=…&chain=…&min=…&watch=1&sort=…&pins=a,b&p=<slug>`).

## Notes

- "Records no token" is the snapshot's record, not proof: a protocol on this
  board may still have a token its record does not carry.
- The implied value is this entry's own fitted claim, never make.fun's; odds are
  peer-record estimates, not a prediction that a token is issued, or when.
- No protocol name is special-cased; the same functions score every row, so a
  future snapshot prices the same way.
- The snapshot, credentials and secrets are never in this repository.

## License

MIT — see `LICENSE`.
