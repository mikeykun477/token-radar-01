# Token Radar r3 — every tokenless protocol priced by a fitted, held-out-tested model

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/mikeykun477/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/mikeykun477/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A make.fun entry for **token-radar-01** ("Build the best token launch radar", $1,325).
It screens all 758 protocols in the sealed snapshot, ranks the 224 that record no
token and pass the wrapped-asset screen, and prices each one with a model fitted on
the snapshot's own launched tokens — implied value from TVL, seven-day growth, and
time tracked without a token — then adds peer-record launch odds, a FARM / WATCH /
SKIP verdict, and a six-step farm plan with its capital, gas and time costed.

## Why this radar earns its numbers

- **Implied value follows from TVL, growth and duration — fitted, not asserted.**
  `log(implied) = 8.0456 + 0.4619·log(TVL) − 0.9999·growth7d − 0.0583·yearsTracked + category`,
  least-squares on 119 live-token comps. Doubling TVL multiplies value by ×1.38; a
  +10% week by ×0.905; each extra year tracked by ×0.943. The negative growth and
  duration signs are what the comps actually fit — TVL spikes mean-revert and
  maturity discounts — and both weights are used at **half strength** (fitted
  −1.9997 / −0.1167, shrunk ×0.5), stated openly in the dashboard and here.
- **Held-out tested, ablations printed.** The full fit-shrink-adjust procedure runs
  inside every leave-one-out fold: median |log error| **1.2293** (typical miss
  ×3.42), mean 1.5734, 35.29% of comps within ×2, 45.38% within ×3, 60.5% within
  ×5. Dropping growth worsens held-out median error by 0.0414 log; dropping the
  category adjustment by 0.0694; dropping age would *improve* it by 0.0752 — kept
  anyway at half weight, because duration without a token is part of what implied
  value must follow from, and the dashboard prints that cost rather than hiding
  it. Chain breadth was tested as a fourth value term and moved held-out error by
  only 0.0025 log, so it prices nothing (it still moves launch odds). The flat
  global-ratio baseline misses by ×4.94 (median 1.5966).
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
  weekly TVL fall. Each plan costs capital by size ($60–$300), gas by starting
  chain, a 30–60 day hold and weekly actions; sunk cost is tens of dollars, and
  the detail view prints expected ÷ sunk cost so the trade can be checked.
- **Ranges, not false precision.** Every implied value carries an 80% band
  (×0.0719 to ×8.2156) from the model's own leave-one-out residuals, and the page
  recomputes all 224 implied values, odds and expected values exactly from
  stored parts before claiming agreement (224/224 in the header).

## The board at a glance

224 rows, total implied **$2.63B**, total expected **$1.37B**. Top of the board:

| # | Protocol | Implied | Odds | Expected | Verdict |
|---|----------|---------|------|----------|---------|
| 1 | Steakhouse Financial | $93.2M | 41.5% | $38.7M | FARM |
| 2 | Sentora Curator | $91.0M | 37.7% | $34.3M | FARM |
| 3 | CCIP | $77.7M | 69.9% | $54.3M | FARM |
| 4 | Gauntlet | $66.6M | 44.2% | $29.4M | FARM |
| 5 | Unit | $55.3M | 71.3% | $39.4M | FARM |

The dashboard's Method tab prints the category multiples table the model implies
(median comp market-cap/TVL beside the model's own multiple at $100M TVL — e.g.
Dexs 0.342× comps vs 0.179× model, Bridge 0.557× vs 0.204×, Lending 0.132× vs
0.117×), so the category adjustments can be checked against the formula.

## What it does

`main.ts` (Node 22, standard library only) reads `/input/snapshot.json`, fits and
validates the model, scores every rankable pre-token protocol, and writes:

- `board.json` — 224 rows ranked by implied value, each with odds, verdict,
  expected value, value parts, odds drivers, an evidence sentence, risks and a
  six-step costed farm plan
- `data.js` — the dashboard's dataset, beside the page
- `dashboard/` — the static page (no network, no framework, no external assets)
- `screenshots/` — the board, a protocol detail view, and a filtered view
- `dossier.json` — built with the vendored `vendor/makefun-board.ts`

Run it locally:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to>/snapshot.json
```

Two runs write byte-identical output, and stdout prints the fitted weights and
validation figures the dashboard states so the two can be checked against each
other. To verify a checkout end to end:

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
formula and held-out numbers, a top-3 spotlight, FARM/WATCH/SKIP lane chips, and a
board sortable and filterable by lane, category, chain, minimum TVL,
watchlist-only and search. Rows pin into a side-by-side compare (up to three);
every protocol opens a detail view with its value breakdown by term (base TVL
fit, growth, duration, category), 80% band, odds drivers, costed farm plan,
category context and risks. The Method tab prints the weights table, the full
ablation table, term contributions and the multiples table; the Already launched
tab lists all 416 launched protocols with market caps, then all 118 set-aside
representations (61 wrapped-asset, 15 canonical bridges, 42 CEX reserves) with
the screen's stated reason for each and market cap where the snapshot carries
one. State lives in the URL
hash (`#tab=…&lane=…&q=…&cat=…&chain=…&min=…&watch=1&sort=…&pins=a,b&p=<slug>`).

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
