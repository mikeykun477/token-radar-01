# Token Radar — pre-token protocols ranked by implied value

A make.fun entry for **token-radar-01** ("Build the best token launch radar", $1,325).
It reads a sealed snapshot of the protocol universe and hands in a dashboard that ranks the
protocols that record no token by what their launch would be worth, each with the steps to
farm it.

## What it does

`main.ts` (Node 22, standard library only) reads `/input/snapshot.json`, scores every
rankable pre-token protocol, and writes:

- `board.json` — 198 rows: all 40 watchlist protocols plus 158 early pre-token protocols,
  ranked by implied value, each with a one-sentence evidence note and a six-step farm plan
- `data.js` — the dashboard's dataset, beside the page
- `dashboard/` — the static page (no network, no framework)
- `screenshots/` — the board, a protocol detail view, and a filtered view
- `dossier.json` — built with the vendored `vendor/makefun-board.ts`

Run it locally:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to>/snapshot.json
```

The program runs twice with byte-identical output.

## The model (radar-2)

Implied value follows only from the snapshot's own figures — no protocol name is
special-cased:

```
implied = round(tvl_usd × multiple × growth × maturity × chain)
```

- **multiple** — the category's own live-token comps: the upper median of market-cap / TVL
  over the live-token protocols in the same category (n ≥ 3). When a category has fewer
  than three comps, or its median falls outside 0.08–0.80, the global median 0.246 is used.
- **growth** — `1 + clamp(change_7d, -60, 120) / 100 × 0.5`
- **maturity** — `0.6 + min(age_days, 1095) / 1095 × 0.4`, where age is the time since the
  protocol was first tracked (unknown age: 365 days)
- **chain** — `1 + 0.02 × min(chains − 1, 5)`, up to +10% for breadth across chains

Every multiplier is rounded to four decimals before it is multiplied, so the dashboard
page recomputes `board.json` exactly.

## Who ranks

The watchlist's own rule is applied to the whole board: a protocol ranks when it records
no token and is not a wrapped, staked or bridged product of a token that already trades
(no Bridge / Canonical Bridge / Liquid Staking / Liquid Restaking / Restaked BTC / CEX
category, no version marker at the end of its name, no whole word wrapped, staked or
staking, and no exchange name at the start). That keeps WBTC, Binance staked ETH, USDT0
and their kind off the board entirely. Live-token protocols are set aside with their
market caps — they are the comps the board is priced from, never ranked beside it.

## The dashboard

A dark radar-console page: a top-3 spotlight, a sortable and searchable board with
filters (category, chain, minimum TVL, watchlist-only), a detail view for every protocol
(model breakdown, the page's own recomputation of the row, evidence, farm plan), a
live-token view, and the table of category multiples the model used. State lives in the
URL hash (`#q=…&category=…&chain=…&min=…&watch=1&tab=…&sort=…&p=<slug>`).

## Notes

- "Records no token" is DefiLlama's record, not proof: a protocol on this board may still
  have a token its record does not carry.
- The implied value is this entry's own claim, never make.fun's, and it is not a
  prediction that a token is issued, or when.
- The snapshot, credentials and secrets are never in this repository.

## License

MIT — see `LICENSE`.
