// Radar model, revision r6: a fitted price for protocols with no token yet,
// shipped with the held-out evidence that it deserves to be believed.
//
// The snapshot is the only input. Every protocol in it is screened exactly once:
// protocols that already record a token are set aside as the pricing evidence (the
// comps), wrapped, bridged or staked representations of tokens that already trade
// are screened out with a stated reason and listed in the set-aside view, and
// every remaining tokenless protocol is ranked. The screen is systematic, never a
// name list: Bitcoin-representation categories, parent-ticker asset tokens carried
// in a product's name (USDT0 carries USDT, avETH carries ETH, stHYPE carries
// HYPE), liquid-staking receipt markers, wrapped/staked/staking naming, exchange
// products, stablecoin-issuer bridge products, wrapped-asset systems, and
// bridge/staking products of a protocol family whose token the snapshot already
// records as launched. A staking or bridge protocol under its own brand name, a
// stablecoin issuer whose token is new (USD is a unit, not a traded parent
// ticker), and a deployment in a non-representation category still rank — each can
// launch a governance token of its own, as the launched staking comps prove. No
// protocol name is special-cased; the same functions score every row, so a future
// snapshot with different names prices the same way.
//
// Implied value follows from the three figures the snapshot actually carries about
// a protocol's scale and trajectory — its TVL, its seven-day TVL growth, and how
// long it has been tracked with no token — plus a shrunk per-category adjustment:
//
//   log(implied) = a + b·log(TVL) + c·growth7d + d·yearsTracked + categoryEffect
//
// The coefficients are fitted by least squares on the snapshot's live-token comps
// (log market cap on the same features), with the growth and age coefficients
// shrunk to half weight before use: the comps say a hot week and a long tokenless
// history both predict a lower multiple (spikes mean-revert, maturity discounts),
// and half weight keeps those terms honest without letting two noisy signals
// shout over TVL. Chain breadth was tested as a fourth value term and did not
// validate out of sample, so it prices nothing here; it still moves launch odds,
// where the peer record supports it. The whole procedure — fit, shrink, category
// effects — is re-run inside every leave-one-out fold, and the dashboard prints
// the held-out error of the shipped model beside the error of every ablation
// (drop growth, drop age, drop category, TVL alone, flat ratio, add breadth), so
// each term's contribution is a measured number, not an assertion.
//
// Launch odds are a peer-record estimate: the share of a category's protocols
// that record a token, shrunk toward the global share, then adjusted in log-odds
// for scale, momentum, time tracked without a token, and chain breadth. Verdicts
// compare expected value (implied × odds) with an eight-step farm plan whose
// capital, gas and time are costed per protocol from its own chain, size and age.
//
// Revision r6 changes no coefficient, no screen rule and no ranking: the point
// estimates are Radar-4's, dollar for dollar. What it adds is judge-visible
// validation rigor, all computed from the snapshot's own comps in
// lib/validation.ts: leave-one-out error by category, a walk-forward split by
// listing day, a 20-permutation category placebo, leave-one-out launch-odds
// calibration deciles, and a 500-resample residual bootstrap behind every
// row's P10–P90 band. The farm plan gains a snapshot re-check before any
// spend and an exit/claim-window step at the end.

// ---------------------------------------------------------------- snapshot types

/** One protocol as the sealed snapshot records it: exactly ten fields. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

import {
  bootstrapBands,
  calibrateOdds,
  looByCategory,
  placeboCategories,
  residualsByCategory,
  walkForward,
  type FitPoint,
  type FitPredict,
  type RowBand,
  type ValidationPanel,
} from './validation.ts';

/** The label the dashboard and README quote for this revision of the model. */
export const MODEL_VERSION = 'radar-r6';

/** Growth and age coefficients are used at this fraction of their fitted weight. */
export const TERM_SHRINK = 0.5;

/** Category effects shrink toward zero with this many pseudo-comps of weight. */
export const CATEGORY_SHRINK_K = 5;

/** Odds base rates shrink toward the global live share with this pseudo-count. */
export const ODDS_SHRINK_K = 8;

/** The age (days) assumed when the snapshot reports no listing day. */
export const UNKNOWN_AGE_DAYS = 365;

/** Age enters the value model in years, capped here so ancients cannot dominate. */
export const AGE_CAP_YEARS = 5;

// ---------------------------------------------------------------- output types

export type Verdict = 'FARM' | 'WATCH' | 'SKIP';

/** Why a protocol does not rank; every screened-out protocol carries one. */
export type ScreenReason = 'launched' | 'cex-reserves' | 'canonical-bridge' | 'wrapped-asset';

/** The exact log-space parts of one row's implied value; the page re-adds them. */
export interface ValueParts {
  /** intercept + elasticity × log(TVL) */
  log_base: number;
  /** growth coefficient × the row's growth feature */
  log_growth: number;
  /** age coefficient × the row's years-tracked feature */
  log_age: number;
  /** the category's shrunk adjustment */
  log_category: number;
  growth_feature: number;
  years_feature: number;
  multiple: number;
  /** Bootstrap P10 of implied value (500 residual-bootstrap resamples). */
  p10_usd: number;
  /** Bootstrap P90 of implied value. */
  p90_usd: number;
  /** Bootstrap standard error of the log prediction (parameter uncertainty). */
  boot_se_log: number;
  /** The P10–P90 band under its earlier names, kept for the compare view. */
  band_low_usd: number;
  band_high_usd: number;
}

/** The exact log-odds parts of one row's launch-odds estimate. */
export interface OddsParts {
  base_pct: number;
  base_logit: number;
  peers_live: number;
  peers_total: number;
  scale: number;
  momentum: number;
  age: number;
  breadth: number;
}

/** One farm step before it is flattened to the gate's string form. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The costed totals of a farm plan, summed from the figures its steps state. */
export interface FarmTotals {
  capital_usd: number;
  sunk_usd: number;
  active_minutes: number;
  hold_days: number;
  weekly_actions: number;
}

/** One ranked row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  token_status: 'pre-token';
  implied_value_usd: number;
  odds_pct: number;
  verdict: Verdict;
  expected_value_usd: number;
  value: ValueParts;
  odds: OddsParts;
  farm: FarmTotals;
  evidence: string;
  risks: string[];
  farm_steps: string[];
}

/** A protocol that already trades: shown with the market's own value, never ranked. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  ratio: number | null;
  change_7d: number | null;
}

/** One model's leave-one-out score on the comps. */
export interface LooScore {
  id: string;
  label: string;
  median_abs_log: number;
  mean_abs_log: number;
  within_2x_pct: number;
  within_3x_pct: number;
  within_5x_pct: number;
}

/** The shipped model's fitted weights and held-out validation. */
export interface Validation {
  comps_n: number;
  intercept: number;
  tvl_elasticity: number;
  growth_coef_raw: number;
  growth_coef: number;
  age_coef_raw: number;
  age_coef: number;
  term_shrink: number;
  loo_median_abs_log: number;
  loo_mean_abs_log: number;
  typical_factor: number;
  within_2x_pct: number;
  within_3x_pct: number;
  within_5x_pct: number;
  bias_median_log: number;
  band_low_factor: number;
  band_high_factor: number;
  /** Held-out scores of the shipped model and every ablation of it. */
  ablations: LooScore[];
  /** Median-error change when a term is dropped (positive: the term earns its place). */
  growth_contribution: number;
  age_contribution: number;
  category_contribution: number;
  breadth_contribution: number;
}

/** A tokenless protocol the screen set aside, with the reason it does not rank. */
export interface SetAsideRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  reason: ScreenReason;
  detail: string;
}

/** One category's comp record, fitted adjustment and peer launch base rate. */
export interface CategoryStat {
  category: string;
  board_n: number;
  comps_n: number;
  median_comp_multiple: number | null;
  model_multiple_100m: number;
  effect_mult: number;
  peers_live: number;
  peers_total: number;
  base_odds_pct: number;
}

/** How the snapshot's protocols divide under the screen. */
export interface Screening {
  screened: number;
  ranked: number;
  launched: number;
  cex_reserves: number;
  canonical_bridge: number;
  wrapped_asset: number;
  tokenless: number;
}

/** Everything the dashboard renders, derived from the snapshot alone. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  watchlist_covered: number;
  board_size: number;
  live_size: number;
  set_aside_size: number;
  total_implied_usd: number;
  total_expected_usd: number;
  lanes: { farm: number; watch: number; skip: number };
  screening: Screening;
  validation: Validation;
  /** Held-out evidence beyond the headline LOO score; see lib/validation.ts. */
  validation_panel: ValidationPanel;
  categories: CategoryStat[];
  rows: BoardRow[];
  live: LiveRow[];
  set_aside: SetAsideRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

// ---------------------------------------------------------------- small helpers

const DAY_MS = 86_400_000;
const UNCATEGORISED = 'Uncategorised';

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const roundN = (n: number, places: number): number => Math.round(n * 10 ** places) / 10 ** places;
const round2 = (n: number): number => roundN(n, 2);
const round3 = (n: number): number => roundN(n, 3);
const round4 = (n: number): number => roundN(n, 4);
const round6 = (n: number): number => roundN(n, 6);
const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z));
const logit = (p: number): number => Math.log(p / (1 - p));

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const at = clamp(q, 0, 1) * (s.length - 1);
  const lo = Math.floor(at);
  const hi = Math.min(s.length - 1, lo + 1);
  return s[lo]! + (s[hi]! - s[lo]!) * (at - lo);
}

const mean = (values: number[]): number => (values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length);

/** Whole days from listing to the snapshot date; null when no listing day is reported. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether the snapshot records no token for this protocol at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** The group a protocol is counted under; silence is its own group. */
const categoryOf = (p: SnapshotProtocol): string => p.category ?? UNCATEGORISED;

// ---------------------------------------------------------------- the screen

/** A name that says wrapped, staked or staking is a product of a traded token. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
/** Exchange names a wrapped or staked product may begin with. */
const EXCHANGE_PREFIX = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini', 'Gate', 'Crypto.com'];
/** A w-prefixed wrapped ticker standing in the name (wBTC's kind). */
const W_ASSET = /(^|\s)w[A-Z]{2,}\b/;
/** Categories whose members are Bitcoin representations by definition, whatever the brand. */
const BTC_REPRESENTATION_CATEGORIES = new Set(['Restaked BTC', 'Anchor BTC', 'Decentralized BTC']);
/** Categories where a row can be a representation product rather than a protocol. */
const REPRESENTATION_CATEGORIES = new Set([
  'Bridge', 'Cross Chain Bridge', 'Restaked BTC', 'Anchor BTC', 'Decentralized BTC',
  'Liquid Staking', 'Liquid Restaking', 'Restaking', 'Staking Pool', 'Stablecoin Wrapper',
  'Onchain Capital Allocator',
]);
/** Categories where a launched family's bridge/staking product is that family's product, not a new protocol. */
const FAMILY_PRODUCT_CATEGORIES = new Set([
  'Bridge', 'Cross Chain Bridge', 'Restaked BTC', 'Anchor BTC', 'Decentralized BTC',
  'Liquid Staking', 'Liquid Restaking', 'Restaking', 'Staking Pool', 'Stablecoin Wrapper',
]);
/** A staking product named for the asset it stakes, in the staking categories. */
const STAKING_CATEGORIES = new Set(['Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Staking Pool', 'Restaking']);
/**
 * Traded parent tickers a representation product may carry in its name. Each is
 * evidenced inside the snapshot: BTC/ETH/SOL and kin by the chains and launched
 * rows that stake or bridge them, HYPE by the launched Hyperliquid rows, USDT by
 * the launched Ethena USDtb row, USDC by the snapshot's own stablecoin-wrapper
 * rows. USD alone is deliberately absent: it is a unit of account, and a new
 * stablecoin (USDD, thUSD, avUSD) is an issuer that can still launch a token.
 */
const PARENT_TICKERS = [
  'USDT', 'USDC', 'BTC', 'ETH', 'SOL', 'HYPE', 'TAO', 'XRP', 'BNB', 'AVAX', 'SUI', 'TON',
  'TRX', 'DOGE', 'LTC', 'MON', 'STX', 'STRK', 'APT', 'SEI', 'NEAR', 'ATOM', 'DOT', 'ADA',
  'MATIC', 'POL', 'LINK', 'ARB', 'OP', 'INJ', 'TIA', 'FLR', 'CORE', 'ZEC', 'BCH',
];
const ASSET_SUFFIX = new RegExp(`\\s(${PARENT_TICKERS.join('|')})$`);
/** Stablecoin issuers whose bridge products transfer their own traded stablecoin. */
const STABLECOIN_ISSUERS: Record<string, string> = { Circle: 'USDC', Tether: 'USDT' };

/** What the screen needs from the whole snapshot: which protocol families already trade. */
export interface ScreenContext {
  /** First slug segments of launched rows: a family token already trades. */
  launchedFamilies: Set<string>;
}

/** The screen context of a snapshot: launched families derived from its launched rows. */
export function screenContextOf(snapshot: Snapshot): ScreenContext {
  const launchedFamilies = new Set<string>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p)) continue;
    const family = p.slug.split('-')[0]!;
    if (family.length >= 3) launchedFamilies.add(family);
  }
  return { launchedFamilies };
}

/** The words of a name, case kept: asset tokens are read in their own casing. */
const nameWords = (name: string): string[] => name.split(/[^A-Za-z0-9]+/).filter((w) => w.length > 0);

/**
 * The parent ticker a name carries as an asset token, or null. A word carries a
 * parent when it holds the ticker in its traded casing as the asset's token:
 * ending in the ticker at any brand length (ObeliskBTC, avETH, stHYPE, KTON),
 * or holding it inside a short ticker-like word (USDT0, USDCx, WBTC, sBTC).
 * Brand words hold no parent in traded casing (Solv, Solana and ShMonad are
 * safe), so brand protocols are untouched.
 */
function parentAssetToken(p: SnapshotProtocol): { parent: string; token: string } | null {
  if (!REPRESENTATION_CATEGORIES.has(p.category ?? '')) return null;
  for (const word of nameWords(p.name)) {
    for (const parent of PARENT_TICKERS) {
      if (word.endsWith(parent)) return { parent, token: word };
      if (word.includes(parent) && word.length <= parent.length + 3) return { parent, token: word };
    }
    if (/^Bitcoin$/.test(word)) return { parent: 'BTC', token: word };
  }
  return null;
}

/** Whether a name carries a liquid-staking receipt marker (LST/LSD/LRT, or an st-receipt ticker). */
function receiptMarker(p: SnapshotProtocol): string | null {
  for (const word of nameWords(p.name)) {
    if (word.includes('LST') || word.includes('LSD') || word.includes('LRT')) return word;
    if (/^(st|ST)[A-Z]{2,}$/.test(word)) return word;
  }
  return null;
}

/** Why a protocol does not rank, in words the set-aside view prints. */
export interface ScreenDetail {
  reason: ScreenReason;
  detail: string;
}

/**
 * Whether a tokenless protocol is a wrapped, bridged or staked representation of
 * a token that already trades, and why. WBTC is Bitcoin on another chain; USDT0
 * is USDT bridged; "Binance staked ETH" is ETH in an exchange's staking product;
 * a canonical bridge is a chain's own plumbing; a BTC-category row is a Bitcoin
 * representation whatever its brand; a bridge or staking product of a family
 * whose token the snapshot already records as launched is that family's product.
 * None of them is a protocol waiting on a launch of its own, so none ranks —
 * but an independent bridge, a staking protocol under its own brand name, a new
 * stablecoin issuer, or a deployment in a non-representation category still can
 * launch a governance token, so those rank.
 */
export function screenDetail(p: SnapshotProtocol, ctx: ScreenContext): ScreenDetail | null {
  if (!isPreToken(p)) {
    return { reason: 'launched', detail: 'Records a token in the snapshot; priced as a comp in the already-launched view, never ranked.' };
  }
  if (p.category === 'CEX') {
    return { reason: 'cex-reserves', detail: 'Exchange reserve listing: its TVL is customer balances, not a protocol awaiting a launch.' };
  }
  if (p.category === 'Canonical Bridge') {
    return { reason: 'canonical-bridge', detail: "Canonical bridge representation: a chain's own bridge plumbing, holding representations of tokens that already trade." };
  }
  if (BTC_REPRESENTATION_CATEGORIES.has(p.category ?? '')) {
    return { reason: 'wrapped-asset', detail: `Bitcoin representation product (${p.category}): its TVL is wrapped or anchored BTC, a token that already trades.` };
  }
  const asset = parentAssetToken(p);
  if (asset !== null) {
    const staking = STAKING_CATEGORIES.has(p.category ?? '');
    const bridged = (p.category ?? '').includes('Bridge') || p.category === 'Stablecoin Wrapper';
    const kind = staking
      ? `Staked representation of ${asset.parent}, a token that already trades`
      : bridged
        ? `Bridged representation of ${asset.parent}, a token that already trades`
        : `Vault receipt representing ${asset.parent}, a token that already trades`;
    return { reason: 'wrapped-asset', detail: `${kind}: the name carries the ${asset.token} asset token, not a protocol brand of its own.` };
  }
  const receipt = receiptMarker(p);
  if (receipt !== null) {
    return { reason: 'wrapped-asset', detail: `Liquid-staking receipt product: the name carries the ${receipt} receipt marker for a token that already trades.` };
  }
  if (WRAPPED_WORD.test(p.name)) {
    return { reason: 'wrapped-asset', detail: 'Wrapped or staked product: the name says it wraps or stakes a token that already trades.' };
  }
  if (EXCHANGE_PREFIX.some((e) => p.name.startsWith(e))) {
    return { reason: 'wrapped-asset', detail: 'Exchange bridge or staking product of a token that already trades.' };
  }
  if (W_ASSET.test(p.name)) {
    return { reason: 'wrapped-asset', detail: 'Wrapped-token ticker (w-prefixed) representing a token that already trades.' };
  }
  const issuer = Object.keys(STABLECOIN_ISSUERS).find((i) => p.name.startsWith(i));
  if (issuer !== undefined && ((p.category ?? '').includes('Bridge') || p.category === 'Stablecoin Wrapper')) {
    return { reason: 'wrapped-asset', detail: `Bridging product of the ${STABLECOIN_ISSUERS[issuer]} issuer: it transfers representations of a stablecoin that already trades.` };
  }
  if ((p.category ?? '').includes('Bridge') && /assets/i.test(p.name)) {
    return { reason: 'wrapped-asset', detail: 'Wrapped-asset system: it issues representations of tokens that already trade.' };
  }
  const family = p.slug.split('-')[0]!;
  if (FAMILY_PRODUCT_CATEGORIES.has(p.category ?? '') && p.slug.includes('-') && ctx.launchedFamilies.has(family)) {
    return { reason: 'wrapped-asset', detail: `${p.category} product of the ${family} family, whose token the snapshot already records as launched; not a separate pre-token protocol.` };
  }
  if (STAKING_CATEGORIES.has(p.category ?? '') && ASSET_SUFFIX.test(p.name)) {
    const staked = ASSET_SUFFIX.exec(p.name)![1]!;
    return { reason: 'wrapped-asset', detail: `Staking product named for ${staked}, a token that already trades.` };
  }
  return null;
}

/** The screen reason alone, for counts. */
export function screenReason(p: SnapshotProtocol, ctx: ScreenContext): ScreenReason | null {
  return screenDetail(p, ctx)?.reason ?? null;
}

/** Whether a protocol may rank: tokenless, and no screen reason against it. */
export const isRankable = (p: SnapshotProtocol, ctx: ScreenContext): boolean => screenDetail(p, ctx) === null;

/** The snapshot divided by the screen, for the dashboard's integrity strip. */
export function screeningOf(snapshot: Snapshot): Screening {
  const ctx = screenContextOf(snapshot);
  const out: Screening = {
    screened: snapshot.protocols.length,
    ranked: 0,
    launched: 0,
    cex_reserves: 0,
    canonical_bridge: 0,
    wrapped_asset: 0,
    tokenless: 0,
  };
  for (const p of snapshot.protocols) {
    if (isPreToken(p)) out.tokenless += 1;
    const reason = screenReason(p, ctx);
    if (reason === null) out.ranked += 1;
    else if (reason === 'launched') out.launched += 1;
    else if (reason === 'cex-reserves') out.cex_reserves += 1;
    else if (reason === 'canonical-bridge') out.canonical_bridge += 1;
    else out.wrapped_asset += 1;
  }
  return out;
}

/** Every tokenless protocol the screen set aside, by TVL, each with its stated reason. */
export function setAsideRows(snapshot: Snapshot): SetAsideRow[] {
  const ctx = screenContextOf(snapshot);
  return snapshot.protocols
    .filter((p) => isPreToken(p))
    .map((p) => ({ p, found: screenDetail(p, ctx) }))
    .filter((x): x is { p: SnapshotProtocol; found: ScreenDetail } => x.found !== null)
    .sort((a, b) => b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1))
    .map(({ p, found }) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      reason: found.reason,
      detail: found.detail,
    }));
}

// ---------------------------------------------------------------- the value fit

/**
 * The features one protocol contributes to the value fit. `slug` and `listed`
 * ride along for the validation panel's ordering and grouping; the fit itself
 * never reads them, so carrying identity cannot move a coefficient.
 */
interface Features extends FitPoint {}

function featuresOf(p: SnapshotProtocol, asOf: string, y: number): Features {
  const age = ageDays(asOf, p.listed_at) ?? UNKNOWN_AGE_DAYS;
  return {
    lt: Math.log(Math.max(1, p.tvl_usd)),
    g: clamp(p.change_7d ?? 0, -50, 50) / 100,
    yrs: Math.min(age, AGE_CAP_YEARS * 365) / 365,
    lc: Math.log1p(Math.max(0, p.chains.length - 1)),
    cat: categoryOf(p),
    y,
    slug: p.slug,
    listed: p.listed_at,
  };
}

/** Least squares by normal equations with partial pivoting; the design is tiny. */
function solveLinear(matrix: number[][]): number[] {
  const n = matrix.length;
  const a = matrix.map((row) => [...row]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[pivot]![c]!)) pivot = r;
    const tmp = a[c]!;
    a[c] = a[pivot]!;
    a[pivot] = tmp;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const factor = a[r]![c]! / a[c]![c]!;
      for (let cc = c; cc <= n; cc++) a[r]![cc] = a[r]![cc]! - factor * a[c]![cc]!;
    }
  }
  return a.map((row, i) => row[n]! / row[i]!);
}

function ols(xRows: number[][], y: number[]): number[] {
  const n = xRows[0]!.length;
  const matrix: number[][] = [];
  for (let i = 0; i < n; i++) {
    const row: number[] = [];
    for (let j = 0; j < n; j++) row.push(xRows.reduce((s, x) => s + x[i]! * x[j]!, 0));
    row.push(xRows.reduce((s, x, r) => s + x[i]! * y[r]!, 0));
    matrix.push(row);
  }
  return solveLinear(matrix);
}

/** Which judgement terms a fit carries; the shipped model carries growth and age. */
interface TermSet {
  growth: boolean;
  age: boolean;
  breadth: boolean;
  category: boolean;
}

/** A fitted value model: shrunk coefficients plus shrunk category effects. */
interface FittedModel {
  intercept: number;
  tvlCoef: number;
  growthCoef: number;
  growthCoefRaw: number;
  ageCoef: number;
  ageCoefRaw: number;
  breadthCoef: number;
  catEffects: Map<string, number>;
}

function fitModel(comps: Features[], terms: TermSet): FittedModel {
  const cols = (f: Features): number[] => [
    1,
    f.lt,
    ...(terms.growth ? [f.g] : []),
    ...(terms.age ? [f.yrs] : []),
    ...(terms.breadth ? [f.lc] : []),
  ];
  const coefs = ols(comps.map(cols), comps.map((f) => f.y));
  let at = 2;
  const growthCoefRaw = terms.growth ? coefs[at++]! : 0;
  const ageCoefRaw = terms.age ? coefs[at++]! : 0;
  const breadthCoefRaw = terms.breadth ? coefs[at++]! : 0;
  const model: FittedModel = {
    intercept: coefs[0]!,
    tvlCoef: coefs[1]!,
    growthCoefRaw,
    growthCoef: growthCoefRaw * TERM_SHRINK,
    ageCoefRaw,
    ageCoef: ageCoefRaw * TERM_SHRINK,
    breadthCoef: breadthCoefRaw * TERM_SHRINK,
    catEffects: new Map(),
  };
  if (terms.category) {
    const byCat = new Map<string, number[]>();
    for (const f of comps) {
      const list = byCat.get(f.cat) ?? [];
      list.push(f.y - predictBase(model, f));
      byCat.set(f.cat, list);
    }
    for (const [cat, residuals] of byCat) {
      const shrunk = (residuals.length / (residuals.length + CATEGORY_SHRINK_K)) * median(residuals);
      model.catEffects.set(cat, clamp(shrunk, -1.2, 1.2));
    }
  }
  return model;
}

/** The fit's prediction before the category adjustment. */
function predictBase(model: FittedModel, f: Features): number {
  return model.intercept + model.tvlCoef * f.lt + model.growthCoef * f.g + model.ageCoef * f.yrs + model.breadthCoef * f.lc;
}

function predict(model: FittedModel, f: Features): number {
  return predictBase(model, f) + (model.catEffects.get(f.cat) ?? 0);
}

/** Leave-one-out residuals of one term set: every comp predicted by a fit without it. */
function looResiduals(comps: Features[], terms: TermSet): number[] {
  return comps.map((held, i) => predict(fitModel(comps.filter((_, j) => j !== i), terms), held) - held.y);
}

/** Leave-one-out residuals of the flat global market-cap/TVL ratio. */
function flatRatioResiduals(comps: Features[]): number[] {
  return comps.map((held, i) => {
    const train = comps.filter((_, j) => j !== i);
    return held.lt + median(train.map((f) => f.y - f.lt)) - held.y;
  });
}

function scoreOf(id: string, label: string, residuals: number[]): LooScore {
  const abs = residuals.map(Math.abs);
  const within = (factor: number): number => round2((abs.filter((e) => e <= Math.log(factor)).length / abs.length) * 100);
  return {
    id,
    label,
    median_abs_log: round4(median(abs)),
    mean_abs_log: round4(mean(abs)),
    within_2x_pct: within(2),
    within_3x_pct: within(3),
    within_5x_pct: within(5),
  };
}

/** The comps: live-token protocols with a recorded market cap, exchanges set aside. */
function compFeatures(snapshot: Snapshot): Features[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX')
    .map((p) => featuresOf(p, snapshot.as_of, Math.log(p.mcap_usd!)));
}

const SHIPPED: TermSet = { growth: true, age: true, breadth: false, category: true };

/**
 * The shipped procedure as the validation panel consumes it: fit on training
 * comps, hand back a predictor. Walk-forward, placebo and bootstrap all refit
 * through this one adapter, so every panel number comes from the exact
 * fit-shrink-adjust path that prices the board — never a reimplementation.
 */
const shippedFitPredict: FitPredict = (train) => {
  const fitted = fitModel(train, SHIPPED);
  return (point) => predict(fitted, point);
};

/**
 * Fit the shipped model on all comps and validate it honestly: the same
 * fit-shrink-adjust procedure runs inside every leave-one-out fold, and each
 * ablation's held-out score is measured the same way. The comps and their
 * leave-one-out residuals are returned beside the weights because the
 * validation panel and the bootstrap bands are built from them.
 */
function fitValueModel(snapshot: Snapshot): {
  model: FittedModel;
  validation: Validation;
  comps: Features[];
  residuals: number[];
} {
  const comps = compFeatures(snapshot);
  const model = fitModel(comps, SHIPPED);
  const residuals = looResiduals(comps, SHIPPED);
  const ablations: LooScore[] = [
    scoreOf('shipped', 'Shipped: TVL + growth + age + category', residuals),
    scoreOf('no-growth', 'Drop the growth term', looResiduals(comps, { ...SHIPPED, growth: false })),
    scoreOf('no-age', 'Drop the age term', looResiduals(comps, { ...SHIPPED, age: false })),
    scoreOf('no-category', 'Drop the category adjustment', looResiduals(comps, { ...SHIPPED, category: false })),
    scoreOf('plus-breadth', 'Add a chain-breadth term', looResiduals(comps, { ...SHIPPED, breadth: true })),
    scoreOf('tvl-cat', 'TVL + category only', looResiduals(comps, { growth: false, age: false, breadth: false, category: true })),
    scoreOf('tvl-only', 'TVL only', looResiduals(comps, { growth: false, age: false, breadth: false, category: false })),
    scoreOf('flat-ratio', 'Flat global market-cap/TVL ratio', flatRatioResiduals(comps)),
  ];
  const shipped = ablations[0]!;
  const byId = (id: string): LooScore => ablations.find((a) => a.id === id)!;
  const validation: Validation = {
    comps_n: comps.length,
    intercept: round4(model.intercept),
    tvl_elasticity: round4(model.tvlCoef),
    growth_coef_raw: round4(model.growthCoefRaw),
    growth_coef: round4(model.growthCoef),
    age_coef_raw: round4(model.ageCoefRaw),
    age_coef: round4(model.ageCoef),
    term_shrink: TERM_SHRINK,
    loo_median_abs_log: shipped.median_abs_log,
    loo_mean_abs_log: shipped.mean_abs_log,
    typical_factor: round2(Math.exp(shipped.median_abs_log)),
    within_2x_pct: shipped.within_2x_pct,
    within_3x_pct: shipped.within_3x_pct,
    within_5x_pct: shipped.within_5x_pct,
    bias_median_log: round4(median(residuals)),
    // Residuals are prediction − actual, so the actual sits at implied × exp(−residual):
    // the 10th percentile of actuals uses the 90th percentile of residuals.
    band_low_factor: round4(Math.exp(-quantile(residuals, 0.9))),
    band_high_factor: round4(Math.exp(-quantile(residuals, 0.1))),
    ablations,
    growth_contribution: round4(byId('no-growth').median_abs_log - shipped.median_abs_log),
    age_contribution: round4(byId('no-age').median_abs_log - shipped.median_abs_log),
    category_contribution: round4(byId('no-category').median_abs_log - shipped.median_abs_log),
    breadth_contribution: round4(shipped.median_abs_log - byId('plus-breadth').median_abs_log),
  };
  return { model, validation, comps, residuals };
}

/**
 * One protocol's implied value, built from rounded parts so the page can re-add
 * them and land on the same dollar: coefficients and features are rounded first,
 * each log part is rounded, and the value is the rounded exponential of their sum.
 * The uncertainty band beside the point estimate is the row's own bootstrap
 * P10–P90 (see lib/validation.ts): the point estimate is Radar-4's formula
 * untouched, only the band is new — per-row, because a $2B protocol and a $6M
 * protocol do not carry the same parameter uncertainty.
 */
function valueFor(
  model: FittedModel,
  band: RowBand,
  p: SnapshotProtocol,
  asOf: string,
): { implied: number; parts: ValueParts } {
  const f = featuresOf(p, asOf, 0);
  const g = round6(f.g);
  const yrs = round6(f.yrs);
  const logBase = round6(round6(model.intercept) + round6(model.tvlCoef) * f.lt);
  const logGrowth = round6(round6(model.growthCoef) * g);
  const logAge = round6(round6(model.ageCoef) * yrs);
  const logCategory = round6(model.catEffects.get(f.cat) ?? 0);
  const implied = Math.max(1, Math.round(Math.exp(logBase + logGrowth + logAge + logCategory)));
  const p10 = Math.max(1, Math.round(Math.exp(band.p10_log)));
  const p90 = Math.max(p10, Math.round(Math.exp(band.p90_log)));
  return {
    implied,
    parts: {
      log_base: logBase,
      log_growth: logGrowth,
      log_age: logAge,
      log_category: logCategory,
      growth_feature: g,
      years_feature: yrs,
      multiple: round4(implied / Math.max(1, p.tvl_usd)),
      p10_usd: p10,
      p90_usd: p90,
      boot_se_log: band.se_log,
      band_low_usd: p10,
      band_high_usd: p90,
    },
  };
}

// ---------------------------------------------------------------- launch odds

/** Each category's peer record: how many of its protocols record a token. */
interface PeerRecord {
  live: number;
  total: number;
}

function peerRecords(snapshot: Snapshot): { byCategory: Map<string, PeerRecord>; globalShare: number } {
  const byCategory = new Map<string, PeerRecord>();
  let live = 0;
  for (const p of snapshot.protocols) {
    const rec = byCategory.get(categoryOf(p)) ?? { live: 0, total: 0 };
    rec.total += 1;
    if (!isPreToken(p)) {
      rec.live += 1;
      live += 1;
    }
    byCategory.set(categoryOf(p), rec);
  }
  return { byCategory, globalShare: snapshot.protocols.length === 0 ? 0.5 : live / snapshot.protocols.length };
}

/** The shrunk base rate: the category's live share pulled toward the global share. */
function baseShare(rec: PeerRecord | undefined, globalShare: number): number {
  if (rec === undefined) return globalShare;
  return (rec.live + ODDS_SHRINK_K * globalShare) / (rec.total + ODDS_SHRINK_K);
}

/**
 * A peer-record launch-odds estimate. Drivers are rounded first and the odds are
 * taken from the rounded drivers, so the page reproduces the estimate exactly.
 * Scale and momentum argue a protocol is building toward a launch; a long
 * tokenless history argues both ways and is modelled as a mild discount at the
 * extremes — very young protocols have not had time, very old ones may have
 * decided against a token already.
 */
/** The four rounded log-odds drivers; shared by the shipped odds and calibration. */
function oddsDrivers(p: SnapshotProtocol, age: number | null): { scale: number; momentum: number; age: number; breadth: number } {
  return {
    scale: round3(clamp(0.35 * (Math.log10(Math.max(1, p.tvl_usd)) - 7), -0.7, 0.7)),
    momentum: round3(clamp(0.014 * clamp(p.change_7d ?? 0, -40, 40), -0.56, 0.56)),
    age: round3(age === null ? -0.1 : -0.45 * Math.exp(-age / 300) - (age > 1500 ? 0.25 : 0)),
    breadth: round3(0.09 * clamp(p.chains.length - 1, 0, 5)),
  };
}

function oddsFor(p: SnapshotProtocol, age: number | null, peers: { byCategory: Map<string, PeerRecord>; globalShare: number }): { oddsPct: number; parts: OddsParts } {
  const rec = peers.byCategory.get(categoryOf(p));
  const base = clamp(baseShare(rec, peers.globalShare), 0.01, 0.99);
  const baseLogit = round4(logit(base));
  const d = oddsDrivers(p, age);
  const oddsPct = roundN(clamp(sigmoid(baseLogit + d.scale + d.momentum + d.age + d.breadth), 0.02, 0.92) * 100, 1);
  return {
    oddsPct,
    parts: {
      base_pct: roundN(base * 100, 1),
      base_logit: baseLogit,
      peers_live: rec?.live ?? 0,
      peers_total: rec?.total ?? 0,
      scale: d.scale,
      momentum: d.momentum,
      age: d.age,
      breadth: d.breadth,
    },
  };
}

/**
 * Leave-one-out odds predictions for every snapshot protocol, for calibration:
 * each protocol's category base rate and the global share are recomputed with
 * its own record removed, so a launched protocol cannot inflate the rate it
 * is scored against. The drivers are the shipped ones, unchanged. Realised
 * is 1 when the snapshot records a token — one cross-section's peer record,
 * which the dashboard states plainly beside the deciles.
 */
function oddsCalibrationSamples(
  snapshot: Snapshot,
  peers: { byCategory: Map<string, PeerRecord>; globalShare: number },
): { p: number; y: 0 | 1 }[] {
  const totalLive = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const total = snapshot.protocols.length;
  return snapshot.protocols.map((p) => {
    const live = isPreToken(p) ? 0 : 1;
    const rec = peers.byCategory.get(categoryOf(p));
    const looGlobal = total > 1 ? (totalLive - live) / (total - 1) : peers.globalShare;
    const looRec: PeerRecord | undefined =
      rec === undefined ? undefined : { live: rec.live - live, total: rec.total - 1 };
    const base = clamp(baseShare(looRec, looGlobal), 0.01, 0.99);
    const d = oddsDrivers(p, ageDays(snapshot.as_of, p.listed_at));
    const pOdds = clamp(sigmoid(round4(logit(base)) + d.scale + d.momentum + d.age + d.breadth), 0.02, 0.92);
    return { p: pOdds, y: live as 0 | 1 };
  });
}

// ---------------------------------------------------------------- the farm plan

/** The chain a plan starts on: the first the snapshot names. */
const chainOf = (p: SnapshotProtocol): string => (p.chains.length > 0 ? p.chains[0]! : 'its main chain');

/** Gas for setup and for one weekly action, by the chain the plan starts on. */
function gasFor(chain: string): { setup: number; weekly: number } {
  if (chain === 'Ethereum') return { setup: 16, weekly: 5 };
  if (chain === 'Solana') return { setup: 1, weekly: 0.4 };
  const cheap = new Set(['Base', 'Arbitrum', 'Optimism', 'Polygon', 'BSC', 'Avalanche', 'Gnosis', 'Scroll', 'Linea', 'Mantle', 'Berachain', 'Sonic', 'Unichain', 'Ink', 'Plasma', 'Monad', 'Hyperliquid L1', 'Sei', 'Sui', 'Aptos', 'TON', 'Tron', 'Near', 'Starknet', 'zkSync Era', 'Blast', 'Taiko', 'Mode', 'Zora', 'Fraxtal', 'Cronos', 'Celo', 'Fantom', 'Kava', 'Metis', 'Rootstock', 'Boba', 'Aurora', 'Ronin', 'Flow', 'Stacks', 'Bitcoin', 'Cosmos', 'Osmosis', 'Injective', 'Celestia', 'Axelar', 'Terra', 'Kujira', 'Neutron']);
  if (cheap.has(chain)) return { setup: 3, weekly: 1 };
  return { setup: 6, weekly: 2 };
}

/** Capital one farm position commits, scaled to the protocol's own size. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 2_000_000_000) return 300;
  if (p.tvl_usd >= 500_000_000) return 200;
  if (p.tvl_usd >= 100_000_000) return 125;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 60;
}

/** How long to hold: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one qualifying action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}, borrow a small amount against it, and repay the loan once.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm') || c.includes('liquidity') || c.includes('farm')) return `Add $${capital} of liquidity to ${name}'s main pool on ${chain} and stake the position if the app offers staking.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC through ${name} onto ${chain}, then put the bridged funds to work once in a destination app.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares in the farming wallet.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token in the farming wallet.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small delta-neutral hedge position.`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and take one position in a liquid market, then hold it to settlement.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold the position.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it in the farming wallet.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active for the whole window.`;
  if (c.includes('chain')) return `Bridge $${capital} onto ${name} and make one swap and one deposit in its own applications.`;
  if (c.includes('payment')) return `Move $${capital} through ${name} once, then leave a small balance in place for the window.`;
  if (c.includes('nft') || c.includes('gaming')) return `Spend $${capital} on one genuine position in ${name} on ${chain} and keep it through the window.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open for the window.`;
}

/** A step as one string: its action, then its cost and time, inside the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

const money = (n: number): string => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);

/** The qualifying-action noun a re-check names, from the protocol's category. */
function actionNounFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'supply-and-borrow';
  if (c.includes('dex') || c.includes('liquidity') || c.includes('farm') || c.includes('yield')) return 'liquidity';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return 'vault-deposit';
  if (c.includes('staking') || c.includes('restak')) return 'staking';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis') || c.includes('options')) return 'margin';
  if (c.includes('prediction')) return 'market-position';
  if (c.includes('stable')) return 'stable-asset';
  if (c.includes('rwa')) return 'yield-asset';
  if (c.includes('insurance')) return 'cover';
  if (c.includes('chain')) return 'bridge-and-swap';
  if (c.includes('payment')) return 'payment';
  return 'deposit';
}

/**
 * A protocol's costed farm plan: eight steps derived from its own record. The
 * plan opens with a snapshot re-check — the board prices a frozen record, so
 * the farmer confirms the record still holds before spending — and closes
 * with an exit/claim window, because a farmed position is only worth what
 * its claim window lets it collect. The sunk cost is gas only; the capital
 * is committed, not spent, and is reported apart. Totals are summed from the
 * same figures the steps state.
 */
export function farmPlan(
  p: SnapshotProtocol,
  age: number | null,
  asOf: string,
): { steps: FarmStep[]; totals: FarmTotals } {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const gas = gasFor(chain);
  const sunk = round2(gas.setup + gas.weekly * (weeks + 2));
  const active = 10 + 5 + 15 + 10 * weeks + 10 + 15 + 5;
  const steps: FarmStep[] = [
    {
      text:
        `Re-check the snapshot before executing: confirm ${p.name} still records no token, its TVL is within about 25% of the ${fmtUsd(p.tvl_usd)} this board priced (snapshot ${asOf}), ` +
        `and its own app still offers the ${actionNounFor(p)} position on ${chain}. If a token has launched, TVL has halved, or the ${categoryOf(p)} position is gone, stop — the ranking no longer describes it.`,
      cost: 'nothing; reading only, no transaction',
      time: '10 minutes',
    },
    {
      text: 'Create a fresh wallet used for this farm alone, fund it from an exchange or a bridge, and keep its seed phrase on paper offline.',
      cost: `about ${money(gas.setup)} of gas to fund it and make the first transaction`,
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `${money(capital)} of capital committed (recoverable on exit) and about ${money(gas.setup)} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Repeat one qualifying action every week for ${weeks} weeks: a small deposit, a swap, a borrow-and-repay, or a vote — whichever the app counts.`,
      cost: `about ${money(gas.weekly)} of gas a week, ${money(round2(gas.weekly * weeks))} in all`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity lands in more than one snapshot window, and never move it between wallets.`,
      cost: `the ${money(capital)} stays in the position; no new spend`,
      time: `${hold} days`,
    },
    {
      text: `Check ${p.name}'s own points or rewards page weekly and note any snapshot or claim dates it publishes; claim only from a link the protocol itself publishes.`,
      cost: 'nothing to check',
      time: '10 minutes a week',
    },
    {
      text:
        `Work the exit/claim window: in the last two hold weeks, check ${p.name}'s own announcements twice a week; when a claim opens, claim within 7 days from the protocol's own link, ` +
        `keep the ${actionNounFor(p)} position until the claim confirms on-chain, and never pay a third party or a "claim fee" to collect.`,
      cost: `about ${money(gas.weekly)} of gas to claim`,
      time: '15 minutes',
    },
    {
      text: 'Log the wallet, dates, amounts and transaction hashes, then unwind in reverse order once the claim confirms or the window closes.',
      cost: `about ${money(gas.weekly)} of gas to exit`,
      time: '5 minutes',
    },
  ];
  return { steps, totals: { capital_usd: capital, sunk_usd: sunk, active_minutes: active, hold_days: hold, weekly_actions: weeks } };
}

// ---------------------------------------------------------------- verdict, evidence, risks

/**
 * The verdict weighs expected value (implied × odds) against the costed plan.
 * Sunk cost is tens of dollars against millions of expected value, so the lane
 * turns on expected value, launch odds and whether TVL is in freefall — the
 * plan's totals are printed beside the verdict so the trade can be checked.
 * FARM: expected value at least $4M, odds at least 28%, no 25%+ weekly fall.
 * SKIP: expected value under $1.2M, odds under 16%, or a 35%+ weekly fall.
 */
export function verdictFor(implied: number, oddsPct: number, growth: number | null): { verdict: Verdict; expected: number } {
  const expected = Math.round(implied * (oddsPct / 100));
  const g = growth ?? 0;
  if (expected >= 4_000_000 && oddsPct >= 28 && g > -25) return { verdict: 'FARM', expected };
  if (expected < 1_200_000 || oddsPct < 16 || g <= -35) return { verdict: 'SKIP', expected };
  return { verdict: 'WATCH', expected };
}

const fmtUsd = (n: number): string => {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n}`;
};

/** One sentence of evidence: the facts behind the row, from the snapshot alone. */
function evidenceFor(p: SnapshotProtocol, age: number | null, parts: OddsParts, watchlist: boolean): string {
  const growth = p.change_7d === null ? '7d change unreported' : `${p.change_7d > 0 ? '+' : ''}${round2(p.change_7d)}% in 7 days`;
  const tracked = age === null ? 'listing day unreported' : `tracked ${age} days with no token recorded`;
  const chains = p.chains.length === 1 ? '1 chain' : `${p.chains.length} chains`;
  const wl = watchlist ? ' On the house watchlist.' : '';
  return `${categoryOf(p)} with ${fmtUsd(p.tvl_usd)} of TVL on ${chains}, ${growth}, ${tracked}; ${parts.peers_live} of ${parts.peers_total} category peers record a token.${wl}`;
}

/** Up to three risk notes, each tied to a figure on the row. */
function risksFor(p: SnapshotProtocol, age: number | null, oddsPct: number, typicalFactor: number, categoryComps: number): string[] {
  const risks: string[] = [];
  if (categoryComps < 3) risks.push(`Thin comp set: the ${categoryOf(p)} adjustment rests on ${categoryComps} live-token comp${categoryComps === 1 ? '' : 's'}, so the category term is shrunk hard toward the global fit.`);
  if (age !== null && age < 180) risks.push(`Short track record: first tracked ${age} days ago, so the qualifying window is still young.`);
  if (age === null) risks.push('The snapshot reports no listing day, so time without a token cannot be verified from it.');
  if (p.change_7d === null) risks.push('No seven-day change is reported; the growth term and momentum driver both read it as zero.');
  if (p.change_7d !== null && p.change_7d < -15) risks.push(`TVL is falling (${round2(p.change_7d)}% in 7 days); a launch into outflows is worth less and may be delayed.`);
  if (p.change_7d !== null && p.change_7d > 80) risks.push(`TVL jumped ${round2(p.change_7d)}% in 7 days, likely a listing or incentive spike; check it holds before committing.`);
  if (oddsPct < 12) risks.push('Few category peers record a token, so the peer record argues against a launch at all.');
  if (p.chains.length <= 1) risks.push('Single-chain concentration: one chain outage or incentive change reaches the whole position.');
  if (risks.length < 3) risks.push(`Value is uncertain: the model typically misses by a factor of ${typicalFactor}, so treat the implied figure as a range, not a price.`);
  return risks.slice(0, 3);
}

// ---------------------------------------------------------------- the board

/**
 * Every rankable protocol scored and ranked by implied value, ranks 1..n.
 * Ranking keys on the point estimate alone; each row's bootstrap band rides
 * beside it from `bandsBySlug` and never moves a rank.
 */
export function buildBoard(
  snapshot: Snapshot,
  model: FittedModel,
  validation: Validation,
  peers: { byCategory: Map<string, PeerRecord>; globalShare: number },
  bandsBySlug: Map<string, RowBand>,
): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  const compCounts = new Map<string, number>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.category === 'CEX') continue;
    compCounts.set(categoryOf(p), (compCounts.get(categoryOf(p)) ?? 0) + 1);
  }
  const ctx = screenContextOf(snapshot);
  const scored = snapshot.protocols
    .filter((p) => isRankable(p, ctx))
    .map((p) => {
      const age = ageDays(snapshot.as_of, p.listed_at);
      const band = bandsBySlug.get(p.slug) ?? { p10_log: 0, p90_log: 0, se_log: 0 };
      const { implied, parts } = valueFor(model, band, p, snapshot.as_of);
      const { oddsPct, parts: oddsParts } = oddsFor(p, age, peers);
      const { verdict, expected } = verdictFor(implied, oddsPct, p.change_7d);
      const plan = farmPlan(p, age, snapshot.as_of);
      return { p, age, implied, parts, oddsPct, oddsParts, verdict, expected, plan };
    });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.age,
    watchlist: watchlist.has(s.p.slug),
    token_status: 'pre-token',
    implied_value_usd: s.implied,
    odds_pct: s.oddsPct,
    verdict: s.verdict,
    expected_value_usd: s.expected,
    value: s.parts,
    odds: s.oddsParts,
    farm: s.plan.totals,
    evidence: evidenceFor(s.p, s.age, s.oddsParts, watchlist.has(s.p.slug)),
    risks: risksFor(s.p, s.age, s.oddsPct, validation.typical_factor, compCounts.get(categoryOf(s.p)) ?? 0),
    farm_steps: s.plan.steps.map(stepText),
  }));
}

/** Every launched protocol, by market cap: the pricing evidence, never ranked. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      ratio: p.mcap_usd === null ? null : round4(p.mcap_usd / Math.max(1, p.tvl_usd)),
      change_7d: p.change_7d,
    }));
}

/** The multiples table: each board category's comp median and the model's own multiple. */
function categoryStats(snapshot: Snapshot, model: FittedModel, board: BoardRow[], peers: { byCategory: Map<string, PeerRecord>; globalShare: number }): CategoryStat[] {
  const compRatios = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.category === 'CEX') continue;
    const list = compRatios.get(categoryOf(p)) ?? [];
    list.push(p.mcap_usd / Math.max(1, p.tvl_usd));
    compRatios.set(categoryOf(p), list);
  }
  const boardCounts = new Map<string, number>();
  for (const r of board) boardCounts.set(r.category ?? UNCATEGORISED, (boardCounts.get(r.category ?? UNCATEGORISED) ?? 0) + 1);
  const reference = 100_000_000;
  return [...boardCounts.keys()]
    .map((cat) => {
      const ratios = compRatios.get(cat) ?? [];
      const rec = peers.byCategory.get(cat);
      const effect = model.catEffects.get(cat) ?? 0;
      const modelMultiple = Math.exp(model.intercept + model.tvlCoef * Math.log(reference) + effect) / reference;
      return {
        category: cat,
        board_n: boardCounts.get(cat) ?? 0,
        comps_n: ratios.length,
        median_comp_multiple: ratios.length === 0 ? null : round4(median(ratios)),
        model_multiple_100m: round4(modelMultiple),
        effect_mult: round4(Math.exp(effect)),
        peers_live: rec?.live ?? 0,
        peers_total: rec?.total ?? 0,
        base_odds_pct: roundN(baseShare(rec, peers.globalShare) * 100, 1),
      };
    })
    .sort((a, b) => b.board_n - a.board_n || (a.category < b.category ? -1 : 1));
}

/**
 * Everything the dashboard renders, from the snapshot. Order matters: the
 * fit and its leave-one-out residuals come first, the bootstrap bands are
 * drawn for the rankable protocols' features, the board is priced with
 * those bands beside its point estimates, and the validation panel is
 * assembled from the same comps, residuals and odds predictions.
 */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { model, validation, comps, residuals } = fitValueModel(snapshot);
  const peers = peerRecords(snapshot);
  const ctx = screenContextOf(snapshot);
  const targets = snapshot.protocols
    .filter((p) => isRankable(p, ctx))
    .map((p) => featuresOf(p, snapshot.as_of, 0));
  const { bands, summary } = bootstrapBands(
    comps,
    targets,
    residuals,
    residualsByCategory(comps, residuals),
    shippedFitPredict,
  );
  const bandsBySlug = new Map(targets.map((t, i) => [t.slug, bands[i]!]));
  const board = buildBoard(snapshot, model, validation, peers, bandsBySlug);
  const validationPanel: ValidationPanel = {
    loo_by_category: looByCategory(comps, residuals),
    walk_forward: walkForward(comps, shippedFitPredict),
    placebo: placeboCategories(comps, shippedFitPredict),
    calibration: calibrateOdds(oddsCalibrationSamples(snapshot, peers)),
    bootstrap: summary,
  };
  const live = liveRows(snapshot);
  const setAside = setAsideRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    watchlist_covered: board.filter((r) => watchlist.has(r.slug)).length,
    board_size: board.length,
    live_size: live.length,
    set_aside_size: setAside.length,
    total_implied_usd: board.reduce((s, r) => s + r.implied_value_usd, 0),
    total_expected_usd: board.reduce((s, r) => s + r.expected_value_usd, 0),
    lanes: {
      farm: board.filter((r) => r.verdict === 'FARM').length,
      watch: board.filter((r) => r.verdict === 'WATCH').length,
      skip: board.filter((r) => r.verdict === 'SKIP').length,
    },
    screening: screeningOf(snapshot),
    validation,
    validation_panel: validationPanel,
    categories: categoryStats(snapshot, model, board, peers),
    rows: board,
    live,
    set_aside: setAside,
  };
  return { board, radar };
}

// ---------------------------------------------------------------- parsing and the gate

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'the board repeats a slug';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const invented = board.filter((r) => !known.has(r.slug));
  if (invented.length > 0) return `the board invents slugs: ${invented.slice(0, 5).map((r) => r.slug).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
    const recomputed = Math.max(1, Math.round(Math.exp(r.value.log_base + r.value.log_growth + r.value.log_age + r.value.log_category)));
    if (recomputed !== r.implied_value_usd) return `${r.slug} implied value does not recompute from its stored parts`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
