# Token Launch Radar — pre-token protocols ranked by fitted implied value

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/mikeykun477/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/mikeykun477/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A make.fun entry for **token-radar-01** ("Build the best token launch radar", $1,325).
It reads a sealed snapshot of the protocol universe and hands in a dashboard that ranks
the protocols that record no token by what their launch would be worth — priced by a
model fitted on the snapshot's own live tokens and blind-tested out of sample — each
with launch odds, a verdict, and a costed plan to farm it.

## Why this radar beats a flat-multiple board

Most radars multiply TVL by a hand-picked number and call it value. This one earns its
numbers:

- **Fitted, not asserted.** Seven candidate value models compete on the snapshot's 119
  live-token comps. Each is scored by leave-one-out cross-validation — every comp
  predicted by a model that never saw it — and the program keeps the winner. On this
  snapshot the winner is a log-linear TVL fit (elasticity 0.4721) with a shrunk
  per-category adjustment: typical held-out miss **×3.37**, 33.61% of comps predicted
  within ×2, median bias −0.11 log. The flat global-ratio baseline misses by ×4.94.
- **Terms kept only if they pay.** Growth, age and chain breadth were tested as value
  terms and rejected out of sample — each made held-out error worse. They drive the
  launch-odds estimate instead, where the peer record says they belong. The dashboard's
  Method view prints the full candidate table, so the rejection is auditable, not hidden.
- **Odds from peers, with drivers.** Launch odds start from each category's own record
  (share of peers that record a token, shrunk toward the global share), adjusted in
  log-odds for scale, momentum, time without a token and chain breadth. Every row shows
  its drivers; the estimate can be argued with, line by line.
- **Verdicts a farmer can act on.** FARM / WATCH / SKIP lanes (68 / 95 / 43) rank
  momentum-adjusted expected value against a six-step plan whose capital, gas, weekly
  actions and hold time are costed per protocol and summed in the open. Sunk cost is
  tens of dollars; priority decides the lane, and the page says so.
- **Ranges, not false precision.** Every implied value carries an 80% band from the
  model's own leave-one-out residuals, and the page recomputes all 206 implied values
  exactly from stored log parts before claiming agreement.

## What it does

`main.ts` (Node 22, standard library only) reads `/input/snapshot.json`, fits and
validates the model, scores every rankable pre-token protocol, and writes:

- `board.json` — 206 rows: all 40 watchlist protocols plus 166 early pre-token
  protocols, ranked by implied value (total $2.35B), each with odds, verdict, expected
  value, an evidence sentence, risks and a six-step costed farm plan
- `data.js` — the dashboard's dataset, beside the page
- `dashboard/` — the static page (no network, no framework)
- `screenshots/` — the board, a protocol detail view, and a filtered compare view
- `dossier.json` — built with the vendored `vendor/makefun-board.ts`

Run it locally:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to>/snapshot.json
```

The program runs twice with byte-identical output, and prints the validation figures
the dashboard states so the two can be checked against each other.

## The model (radar-3)

```
log(implied) = 7.7881 + 0.4721 × log(TVL) + category adjustment
implied      = round(exp(log parts))   // parts stored per row; page re-adds exactly
```

- **Comps** — live-token protocols with a recorded market cap, exchanges set aside
  (their TVL and caps are not comparable). n = 119 on this snapshot.
- **Category adjustment** — the category's median log residual, shrunk by n/(n+5) and
  clamped to ±1.2, so a two-comp category cannot shout over the fit.
- **Selection** — candidates: flat ratio, log-linear TVL, TVL + category, and TVL +
  category with growth / age / breadth terms singly and together. Lowest leave-one-out
  mean |log error| wins; a simpler form within 0.003 takes precedence.
- **Launch odds** — base = shrunk category live share (pseudo-count 8 toward the global
  54.9%); log-odds adjustments: scale `0.30×(log10 TVL − 7)` clamped ±0.6, momentum
  `0.012×clamp(7d, −40, 40)`, age `−0.5·exp(−age/240)` (plus −0.3 past four years,
  −0.15 when unreported), breadth `0.08` per extra chain up to five. Odds clamped
  2–92%.
- **Verdict** — priority = implied × odds × momentum factor (`clamp(1 + 7d/100, 0.3,
  1.5)` on clamped growth). FARM: priority ≥ $5M, odds ≥ 30%, 7d above −20%. SKIP:
  priority < $2M, odds < 20%, or a 30%+ weekly fall. Else WATCH.

No protocol name is ever special-cased; the same functions score every row.

## Who ranks

The watchlist's rule applies at any size: no token recorded, and not a wrapped, staked
or bridged product of a token that already trades (no Canonical Bridge, Liquid Staking,
Liquid Restaking, Restaked BTC or CEX category, no version marker, no
wrapped/staked/staking name, no exchange prefix). Below the $50M floor, independent
bridges rank too — a bridge can launch its own token — but wrapped-asset bridges
(WBTC's kind) never do. Live-token protocols are set aside with their market caps: they
are the comps the board is priced from, never ranked beside it.

## The dashboard

A ledger-style page with an integrity strip (watchlist 40/40, board size, total implied,
typical model miss), FARM/WATCH/SKIP lane chips, a top-3 spotlight, and a board that is
sortable and filterable by lane, category, chain, minimum TVL, watchlist-only and
search. Rows pin into a side-by-side compare (up to three); every protocol opens a
detail view with its value breakdown and 80% band, odds drivers, costed farm plan,
category comps and risks. A Method view prints the formula, the candidate validation
table, coverage statistics and the category table; a Live view lists the set-aside
tokens. State lives in the URL hash
(`#tab=…&lane=…&q=…&cat=…&chain=…&min=…&watch=1&sort=…&pins=a,b&p=<slug>`), and the
page recomputes each row from its stored parts and reports the agreement in the header.

## Notes

- "Records no token" is DefiLlama's record, not proof: a protocol on this board may
  still have a token its record does not carry.
- The implied value is this entry's own claim, never make.fun's; odds are peer-record
  estimates, not a prediction that a token is issued, or when.
- The snapshot, credentials and secrets are never in this repository.

## License

MIT — see `LICENSE`.
