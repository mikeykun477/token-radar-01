# Token Radar — pre-token protocols ranked by implied value

Entry for make.fun bounty **token-radar-01** ($1,325): build the best token launch radar.
It reads a sealed DefiLlama snapshot of every protocol the house tracks, works out which ones
still record no token and are not a wrapped or staked product of one that trades, and ranks them
by what their launch would be worth — then hands in a web dashboard that shows the board, a
detail view for each protocol, and the steps to farm it.

## The model (radar-2)

Implied value follows only from the snapshot's own figures. Its one idea beyond a flat
multiple is that each category is priced by its own live-token comps, read from the same
snapshot: for every category, take the live-token protocols, divide each one's market cap by
its TVL, and take the median. A category with fewer than 3 live comps uses the global median
instead; every multiple is clamped to [0.08, 0.80].

```
catMult    = median(mcap_usd / tvl_usd) over the category's live comps (n >= 3),
             else the global median; clamped to [0.08, 0.80]
growthMult = 1 + clamp(change_7d, -60, 120) / 100 x 0.5
maturity   = 0.6 + min(age_days, 1095) / 1095 x 0.4   (age unknown: 365)
chainMult  = 1 + 0.02 x min(max(chains - 1, 0), 5)
implied    = round(tvl_usd x catMult x growthMult x maturityMult x chainMult)
```

- **Age** is the time since DefiLlama began tracking the protocol: the best record of how long
  it has run with no token on record.
- **Rankable** means pre-token (no market cap, no CoinGecko id, no symbol) and not a wrapped,
  staked or bridged product of a token that already trades — the watchlist's rule, applied to
  the whole board. That keeps wrapped tokens and staking receipts out of the top of a launch
  ranking: WBTC, Binance staked ETH and USDT0 are not launch candidates.
- No protocol name is ever special-cased. The same function scores every row.

"Records no token" is what the snapshot says — it is not proof a token does not exist, and this
board predicts neither whether nor when one launches. Implied value is the entry's own claim,
never a price and never a promise.

## Results on the sealed snapshot (2026-11-14)

- 758 protocols in the snapshot, 40 on the watchlist — all 40 covered.
- **198 rows** ranked: the 40 watchlist protocols plus 158 early pre-token protocols below
  the floor. Total implied value $4.22B.
- Top 10 by implied value:

| Rank | Protocol | Category | TVL | Implied |
| ---: | -------- | -------- | ---: | ---: |
| 1 | Steakhouse Financial | Risk Curators | $2.75B | $588.4M |
| 2 | Sentora Curator | Risk Curators | $2.76B | $544.7M |
| 3 | Gauntlet | Risk Curators | $1.58B | $350.5M |
| 4 | Veda | Onchain Capital Allocator | $1.56B | $337.0M |
| 5 | USDD | CDP | $1.06B | $150.6M |
| 6 | BitFi Basis | Basis Trading | $215.4M | $122.2M |
| 7 | Upshift | Onchain Capital Allocator | $499.1M | $120.9M |
| 8 | Polymarket International | Prediction Market | $320.1M | $78.3M |
| 9 | Bittensor dTAO | Dexs | $376.0M | $77.2M |
| 10 | Nonce Capital | Risk Curators | $513.8M | $75.6M |

Every row carries a one-sentence evidence note (`why` in `board.json`) and a six-step farm
plan with cost and time per step, derived from the protocol's own category, chains, TVL and
age. The 24 largest live-token protocols are set aside in their own view with their market
caps — and they are the comps that price the board.

## The dashboard

`dashboard/` is a static page with no network and no framework: the board (sortable,
searchable, filterable by category, chain, minimum TVL and watchlist-only), a top-3
spotlight, a detail view for every protocol (model breakdown, evidence, farm plan), the
live-token view, and the table of category multiples the model used. State lives in the URL
hash (`#q=…&category=…&chain=…&wl=1&tvl=…&p=<slug>`), so the board, detail and filtered
views are all linkable.

## Run it

Node.js 22.18+; standard library only, nothing to install.

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
# writes out/board.json, out/data.js, out/dashboard/, out/screenshots/, out/dossier.json
```

The program is deterministic: two runs on the same snapshot write byte-identical output.
Local gate check (mirrors the seven sealed rows): `node /tmp/gate-check.mjs out
/path/to/snapshot.json` — 7/7 pass on the sealed snapshot.

## Layout

- `main.ts` — reads `/input/snapshot.json`, writes `/output` (board, data, dashboard,
  screenshots, dossier).
- `lib/model.ts` — the radar-2 model: comps, scoring, farm plans, board validation.
- `vendor/makefun-board.ts` — make.fun's dossier library, byte for byte as shipped in the kit.
- `dashboard/` — `index.html`, `app.css`, `app.js` (dark radar-console theme).
- `screenshots/` — the board, a protocol detail view, and a filtered view (1440×900).

## License

MIT. See `LICENSE`.
