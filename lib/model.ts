// Radar-3 model: a fitted, blind-tested valuation of pre-token protocols.
//
// One sealed snapshot in, one ranked board out. Nothing here reads a clock, a random
// source, or a hand-kept list of protocol names: every figure on the board is derived
// from the snapshot's own ten fields by the same functions for every row.
//
// The value model is fitted on the snapshot's live-token protocols (the comps: a token
// trades and a market cap is recorded). Seven candidate forms compete, from a flat
// global market-cap/TVL ratio up to a log-linear fit with growth, age and chain terms.
// Each candidate is scored by leave-one-out cross-validation on the comps — every comp
// is predicted by a model fitted without it — and the program keeps the best held-out
// performer, preferring the simpler form when two are within a hair. The winner on this
// snapshot is a log-linear fit on TVL with a shrunk per-category adjustment; growth,
// age and chain breadth were tested as value terms and rejected out of sample, so they
// drive the launch-odds estimate instead of the price.
//
// Launch odds are a peer-record estimate, not a promise: the share of a category's
// protocols that record a token, shrunk toward the global share, then adjusted in
// log-odds for scale, seven-day momentum, time tracked without a token, and chain
// breadth. Each row shows its drivers, so the estimate can be argued with.
//
// A verdict compares expected value (implied value x odds) with a costed farm plan:
// FARM, WATCH or SKIP. The plan's steps carry dollar costs and times, and its totals
// are computed from the same numbers the steps state.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's version label: the dashboard names it and the README quotes it. */
export const MODEL_VERSION = 'radar-3';

/** Board size cap: the watchlist plus the strongest rankable protocols, by TVL. */
export const BOARD_CAP = 240;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 30;

/** Category effects shrink toward zero with this many pseudo-comps of weight. */
export const CATEGORY_SHRINK_K = 5;

/** Odds base rates shrink toward the global live share with this pseudo-count. */
export const ODDS_SHRINK_K = 8;

/** One farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The costed totals behind a row's farm plan. */
export interface FarmTotals {
  capital_usd: number;
  sunk_usd: number;
  active_minutes: number;
  hold_days: number;
  weekly_actions: number;
}

/** The log-space parts of one row's implied value; the page re-adds them exactly. */
export interface ValueParts {
  log_base: number;
  log_category: number;
  log_terms: number;
  multiple: number;
  band_low_usd: number;
  band_high_usd: number;
}

/** The log-odds parts of one row's launch-odds estimate. */
export interface OddsParts {
  base_pct: number;
  peers_live: number;
  peers_total: number;
  scale: number;
  momentum: number;
  age: number;
  breadth: number;
}

export type Verdict = 'FARM' | 'WATCH' | 'SKIP';

/** One row of board.json: the ranked board's row. */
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
  priority_usd: number;
  value: ValueParts;
  odds: OddsParts;
  farm: FarmTotals;
  evidence: string;
  risks: string[];
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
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

/** One candidate value model's leave-one-out score on the comps. */
export interface CandidateScore {
  id: string;
  label: string;
  loo_median_abs_log: number;
  loo_mean_abs_log: number;
  kept: boolean;
}

/** The fitted model's held-out validation, as the dashboard states it. */
export interface Validation {
  comps_n: number;
  candidates: CandidateScore[];
  selected_id: string;
  selected_label: string;
  intercept: number;
  tvl_elasticity: number;
  loo_median_abs_log: number;
  loo_mean_abs_log: number;
  typical_factor: number;
  within_2x_pct: number;
  within_3x_pct: number;
  within_5x_pct: number;
  bias_median_log: number;
  band_low_factor: number;
  band_high_factor: number;
}

/** One category's comp record and fitted adjustment. */
export interface CategoryStat {
  category: string;
  comps_n: number;
  median_ratio: number | null;
  effect_mult: number;
  peers_live: number;
  peers_total: number;
  base_odds_pct: number;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  total_implied_usd: number;
  lanes: { farm: number; watch: number; skip: number };
  validation: Validation;
  categories: CategoryStat[];
  rows: BoardRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const UNCATEGORISED = 'Uncategorised';

// ---------------------------------------------------------------- small helpers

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

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** The category a protocol is grouped under; DefiLlama's silence is its own group. */
const categoryOf = (p: SnapshotProtocol): string => p.category ?? UNCATEGORISED;

// ---------------------------------------------------------------- who may rank

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A wrapped, staked or staking product named as one. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
/** Exchange names a wrapped or staked product may begin with. */
const EXCHANGE_PREFIX = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
/** Categories that are products of a token that already trades, never a launch of their own. */
const PRODUCT_CATEGORIES = new Set(['Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** A wrapped-asset name: a w-prefixed ticker, or a Bitcoin-denominated bridge asset. */
const WRAPPED_ASSET = /(^|\s)w[A-Z]{2,}\b|BTC|Bitcoin/;

/** Whether a name passes the watchlist's name screens. */
function namePasses(p: SnapshotProtocol): boolean {
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  return !EXCHANGE_PREFIX.some((e) => p.name.startsWith(e));
}

/**
 * Whether a protocol may rank under the watchlist's own rule, applied at any size:
 * no token recorded, not a wrapped, staked or bridged product of one that trades.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'Bridge' && !PRODUCT_CATEGORIES.has(p.category ?? '') && namePasses(p);
}

/**
 * The early-radar addition below the floor: an independent bridge is a protocol that
 * may launch a token of its own, so below the floor bridges rank too — but a
 * wrapped-asset bridge (WBTC's kind) never does, at any size.
 */
export function isBridgeAddition(p: SnapshotProtocol, floorUsd: number): boolean {
  if (p.tvl_usd >= floorUsd) return false;
  if (p.category !== 'Bridge' && p.category !== 'Cross Chain Bridge') return false;
  return isPreToken(p) && namePasses(p) && !WRAPPED_ASSET.test(p.name);
}

// ---------------------------------------------------------------- the value fit

/** The features one protocol contributes to the value fit. */
interface Features {
  lt: number;
  g: number;
  la: number;
  lc: number;
  cat: string;
  y: number;
}

/** The age the fit uses when DefiLlama reports no listing day. */
const UNKNOWN_AGE_DAYS = 365;

function featuresOf(p: SnapshotProtocol, asOf: string, y: number): Features {
  const age = ageDays(asOf, p.listed_at) ?? UNKNOWN_AGE_DAYS;
  const growth = clamp(p.change_7d ?? 0, -60, 120) / 100;
  return {
    lt: Math.log(Math.max(1, p.tvl_usd)),
    g: growth,
    la: Math.log1p(age),
    lc: Math.log1p(p.chains.length),
    cat: categoryOf(p),
    y,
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

type TermKey = 'g' | 'la' | 'lc';

/** A candidate value model: which terms ride on log TVL, and whether categories adjust it. */
interface Candidate {
  id: string;
  label: string;
  terms: TermKey[];
  category: boolean;
  ratioOnly: boolean;
}

const CANDIDATES: Candidate[] = [
  { id: 'ratio', label: 'Flat global ratio (TVL x median market-cap/TVL)', terms: [], category: false, ratioOnly: true },
  { id: 'lt', label: 'Log-linear TVL fit', terms: [], category: false, ratioOnly: false },
  { id: 'lt-cat', label: 'Log-linear TVL fit + shrunk category adjustment', terms: [], category: true, ratioOnly: false },
  { id: 'lt-g-cat', label: 'TVL fit + growth term + category', terms: ['g'], category: true, ratioOnly: false },
  { id: 'lt-la-cat', label: 'TVL fit + age term + category', terms: ['la'], category: true, ratioOnly: false },
  { id: 'lt-lc-cat', label: 'TVL fit + chain-breadth term + category', terms: ['lc'], category: true, ratioOnly: false },
  { id: 'lt-all-cat', label: 'TVL fit + growth, age, breadth + category', terms: ['g', 'la', 'lc'], category: true, ratioOnly: false },
];

/** A fitted candidate: coefficients plus shrunk category effects, ready to predict. */
interface FittedModel {
  candidate: Candidate;
  intercept: number;
  tvlCoef: number;
  termCoefs: Record<TermKey, number>;
  globalRatioLog: number;
  catEffects: Map<string, number>;
}

/** The shrunk category adjustment: the category's median residual, pulled toward zero. */
function categoryEffects(comps: Features[], base: (f: Features) => number): Map<string, number> {
  const byCat = new Map<string, number[]>();
  for (const f of comps) {
    const list = byCat.get(f.cat) ?? [];
    list.push(f.y - base(f));
    byCat.set(f.cat, list);
  }
  const effects = new Map<string, number>();
  for (const [cat, residuals] of byCat) {
    const shrunk = (residuals.length / (residuals.length + CATEGORY_SHRINK_K)) * median(residuals);
    effects.set(cat, clamp(shrunk, -1.2, 1.2));
  }
  return effects;
}

function fitCandidate(candidate: Candidate, comps: Features[]): FittedModel {
  const termCoefs: Record<TermKey, number> = { g: 0, la: 0, lc: 0 };
  if (candidate.ratioOnly) {
    return {
      candidate,
      intercept: 0,
      tvlCoef: 1,
      termCoefs,
      globalRatioLog: median(comps.map((f) => f.y - f.lt)),
      catEffects: new Map(),
    };
  }
  const coefs = ols(
    comps.map((f) => [1, f.lt, ...candidate.terms.map((t) => f[t])]),
    comps.map((f) => f.y),
  );
  candidate.terms.forEach((t, i) => {
    termCoefs[t] = coefs[i + 2]!;
  });
  const fitted: FittedModel = {
    candidate,
    intercept: coefs[0]!,
    tvlCoef: coefs[1]!,
    termCoefs,
    globalRatioLog: 0,
    catEffects: new Map(),
  };
  if (candidate.category) fitted.catEffects = categoryEffects(comps, (f) => predictBase(fitted, f));
  return fitted;
}

/** The fit's prediction before any category adjustment. */
function predictBase(model: FittedModel, f: Features): number {
  if (model.candidate.ratioOnly) return f.lt + model.globalRatioLog;
  return model.intercept + model.tvlCoef * f.lt + model.termCoefs.g * f.g + model.termCoefs.la * f.la + model.termCoefs.lc * f.lc;
}

function predict(model: FittedModel, f: Features): number {
  return predictBase(model, f) + (model.catEffects.get(f.cat) ?? 0);
}

/** Leave-one-out residuals: every comp predicted by a fit that never saw it. */
function looResiduals(candidate: Candidate, comps: Features[]): number[] {
  return comps.map((held, i) => {
    const train = comps.filter((_, j) => j !== i);
    return predict(fitCandidate(candidate, train), held) - held.y;
  });
}

/** The comps: live-token protocols with a recorded market cap, exchanges set aside. */
function compFeatures(snapshot: Snapshot): Features[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX')
    .map((p) => featuresOf(p, snapshot.as_of, Math.log(p.mcap_usd!)));
}

/**
 * Fit every candidate, score each by leave-one-out error, and keep the winner.
 * Parsimony rule: a simpler candidate within 0.003 mean log error of the best wins.
 */
function fitValueModel(snapshot: Snapshot): { model: FittedModel; validation: Validation; comps: Features[] } {
  const comps = compFeatures(snapshot);
  const scored = CANDIDATES.map((candidate) => {
    const residuals = looResiduals(candidate, comps);
    const abs = residuals.map(Math.abs);
    return { candidate, residuals, looMedian: median(abs), looMean: mean(abs) };
  });
  const bestMean = Math.min(...scored.map((s) => s.looMean));
  const winner = scored.find((s) => s.looMean <= bestMean + 0.003)!;
  const model = fitCandidate(winner.candidate, comps);
  const abs = winner.residuals.map(Math.abs);
  const within = (factor: number): number => round2((abs.filter((e) => e <= Math.log(factor)).length / abs.length) * 100);
  const validation: Validation = {
    comps_n: comps.length,
    candidates: scored.map((s) => ({
      id: s.candidate.id,
      label: s.candidate.label,
      loo_median_abs_log: round4(s.looMedian),
      loo_mean_abs_log: round4(s.looMean),
      kept: s.candidate.id === winner.candidate.id,
    })),
    selected_id: winner.candidate.id,
    selected_label: winner.candidate.label,
    intercept: round4(model.intercept),
    tvl_elasticity: round4(model.tvlCoef),
    loo_median_abs_log: round4(winner.looMedian),
    loo_mean_abs_log: round4(winner.looMean),
    typical_factor: round2(Math.exp(winner.looMedian)),
    within_2x_pct: within(2),
    within_3x_pct: within(3),
    within_5x_pct: within(5),
    bias_median_log: round4(median(winner.residuals)),
    band_low_factor: round4(Math.exp(quantile(winner.residuals, 0.1))),
    band_high_factor: round4(Math.exp(quantile(winner.residuals, 0.9))),
  };
  return { model, validation, comps };
}

/** One protocol's implied value under the fitted model, with its exact log parts. */
function valueFor(model: FittedModel, validation: Validation, p: SnapshotProtocol, asOf: string): { implied: number; parts: ValueParts } {
  const f = featuresOf(p, asOf, 0);
  const intercept = round6(model.intercept);
  const tvlCoef = round6(model.tvlCoef);
  const logBase = model.candidate.ratioOnly ? round6(f.lt + round6(model.globalRatioLog)) : round6(intercept + tvlCoef * f.lt);
  const logTerms = round6(round6(model.termCoefs.g) * f.g + round6(model.termCoefs.la) * f.la + round6(model.termCoefs.lc) * f.lc);
  const logCategory = round6(model.catEffects.get(f.cat) ?? 0);
  const implied = Math.max(1, Math.round(Math.exp(logBase + logTerms + logCategory)));
  return {
    implied,
    parts: {
      log_base: logBase,
      log_category: logCategory,
      log_terms: logTerms,
      multiple: round4(implied / Math.max(1, p.tvl_usd)),
      band_low_usd: Math.max(1, Math.round(implied * validation.band_low_factor)),
      band_high_usd: Math.max(1, Math.round(implied * validation.band_high_factor)),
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
 * A peer-record launch-odds estimate. The base is the category's shrunk live share;
 * scale, momentum, time without a token and chain breadth adjust it in log-odds.
 * Drivers are rounded first, then the odds are taken from the rounded drivers, so
 * the page reproduces the estimate exactly.
 */
function oddsFor(p: SnapshotProtocol, age: number | null, peers: { byCategory: Map<string, PeerRecord>; globalShare: number }): { oddsPct: number; parts: OddsParts } {
  const rec = peers.byCategory.get(categoryOf(p));
  const base = baseShare(rec, peers.globalShare);
  const scale = round3(clamp(0.3 * (Math.log10(Math.max(1, p.tvl_usd)) - 7), -0.6, 0.6));
  const momentum = round3(clamp(0.012 * clamp(p.change_7d ?? 0, -40, 40), -0.48, 0.48));
  const ageAdj = round3(age === null ? -0.15 : -0.5 * Math.exp(-age / 240) - (age > 1460 ? 0.3 : 0));
  const breadth = round3(0.08 * clamp(p.chains.length - 1, 0, 5));
  const z = logit(clamp(base, 0.01, 0.99)) + scale + momentum + ageAdj + breadth;
  const oddsPct = roundN(clamp(sigmoid(z), 0.02, 0.92) * 100, 1);
  return {
    oddsPct,
    parts: {
      base_pct: roundN(base * 100, 1),
      peers_live: rec?.live ?? 0,
      peers_total: rec?.total ?? 0,
      scale,
      momentum,
      age: ageAdj,
      breadth,
    },
  };
}

// ---------------------------------------------------------------- the farm plan

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** Gas for one setup and one weekly action, by the chain the plan starts on. */
function gasFor(chain: string): { setup: number; weekly: number } {
  if (chain === 'Ethereum') return { setup: 18, weekly: 6 };
  if (chain === 'Solana') return { setup: 1, weekly: 0.5 };
  const cheap = new Set(['Base', 'Arbitrum', 'Optimism', 'Polygon', 'BSC', 'Avalanche', 'Gnosis', 'Scroll', 'Linea', 'Mantle', 'Berachain', 'Sonic', 'Unichain', 'Ink', 'Plasma', 'Monad', 'Hyperliquid L1', 'Sei', 'Sui', 'Aptos', 'TON', 'Tron', 'Near']);
  if (cheap.has(chain)) return { setup: 3, weekly: 1.2 };
  return { setup: 6, weekly: 2.5 };
}

/** How much capital one farm position commits, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 200;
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
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it and repay it once.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm') || c.includes('liquidity')) return `Add $${capital} of liquidity to ${name}'s main pool on ${chain} and stake the position if the app offers it.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC through ${name} to ${chain}, then use the bridged funds once in the destination app.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares in the same wallet.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Deposit $${capital} of USDC as margin on ${name} and open one small delta-neutral hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and place one position in a liquid market.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield asset on ${chain} and hold it in the farming wallet.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('chain')) return `Bridge $${capital} to ${name} and make one swap and one deposit in its own apps.`;
  if (c.includes('payment')) return `Move $${capital} through ${name} once, then leave a small balance in place.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

const money = (n: number): string => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);

/**
 * A protocol's costed farm plan: six steps derived from its own record, with totals
 * summed from the same figures the steps state. Sunk cost is gas and fees only; the
 * capital is committed, not spent, and is reported apart.
 */
export function farmPlan(p: SnapshotProtocol, age: number | null): { steps: FarmStep[]; totals: FarmTotals } {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const gas = gasFor(chain);
  const sunk = round2(gas.setup + gas.weekly * weeks + gas.weekly);
  const active = 5 + 15 + 10 * weeks + 10 + 5;
  const steps: FarmStep[] = [
    {
      text: 'Create a fresh wallet for this farm alone, fund it from an exchange or a bridge, and write its seed phrase on paper offline.',
      cost: `about ${money(gas.setup)} of gas to fund and make the first transaction`,
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `${money(capital)} of capital committed (recoverable on exit) and about ${money(gas.setup)} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Repeat one qualifying action each week for ${weeks} weeks: a small deposit, a swap, a borrow-and-repay, or a vote, whichever the app counts.`,
      cost: `about ${money(gas.weekly)} of gas a week, ${money(round2(gas.weekly * weeks))} in all`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity lands in more than one snapshot, and do not move it between wallets.`,
      cost: `the ${money(capital)} stays in the position; no new spend`,
      time: `${hold} days`,
    },
    {
      text: `Check ${p.name}'s own points or rewards page weekly and claim only from a link the protocol itself publishes; never pay to claim.`,
      cost: 'nothing to check; about one weekly gas fee to claim',
      time: '10 minutes',
    },
    {
      text: 'Log the wallet, dates, amounts and transaction hashes, then unwind in reverse order once the window closes.',
      cost: `about ${money(gas.weekly)} of gas to exit`,
      time: '5 minutes',
    },
  ];
  return { steps, totals: { capital_usd: capital, sunk_usd: sunk, active_minutes: active, hold_days: hold, weekly_actions: weeks } };
}

// ---------------------------------------------------------------- verdict, evidence, risks

/**
 * The verdict ranks farm priority: expected value (implied value x launch odds)
 * adjusted for seven-day momentum, so a protocol bleeding TVL sinks even when its
 * headline value is large. FARM needs momentum-adjusted expected value of at
 * least $5M, odds of at least 30%, and a TVL that is not in freefall. SKIP is for
 * thin priority, long-shot odds under 20%, or a collapse of 30% or more in a week.
 * Everything between is WATCH: worth a position when time and capital free up.
 * The plan's sunk cost is shown beside the verdict, but at tens of dollars against
 * millions of expected value it never decides the lane; priority does.
 */
export function verdictFor(implied: number, oddsPct: number, growth: number | null): { verdict: Verdict; expected: number; priority: number } {
  const expected = Math.round(implied * (oddsPct / 100));
  const g = clamp(growth ?? 0, -60, 50);
  const momentumFactor = clamp(1 + g / 100, 0.3, 1.5);
  const priority = Math.round(expected * momentumFactor);
  if (priority >= 5_000_000 && oddsPct >= 30 && g > -20) return { verdict: 'FARM', expected, priority };
  if (priority < 2_000_000 || oddsPct < 20 || g <= -30) return { verdict: 'SKIP', expected, priority };
  return { verdict: 'WATCH', expected, priority };
}

const fmtUsd = (n: number): string => {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n}`;
};

/** One sentence of evidence: the facts behind the row, from the snapshot alone. */
function evidenceFor(p: SnapshotProtocol, age: number | null, parts: OddsParts): string {
  const growth = p.change_7d === null ? '7d change unreported' : `${p.change_7d > 0 ? '+' : ''}${round2(p.change_7d)}% in 7 days`;
  const tracked = age === null ? 'listing day unreported' : `tracked ${age} days with no token recorded`;
  const chains = p.chains.length === 1 ? '1 chain' : `${p.chains.length} chains`;
  return `${categoryOf(p)} with ${fmtUsd(p.tvl_usd)} of TVL on ${chains}, ${growth}, ${tracked}; ${parts.peers_live} of ${parts.peers_total} category peers record a token.`;
}

/** Up to three risk notes, each tied to a figure on the row. */
function risksFor(p: SnapshotProtocol, age: number | null, oddsPct: number, typicalFactor: number): string[] {
  const risks: string[] = [];
  if (age !== null && age < 180) risks.push(`Short track record: first tracked ${age} days ago, so the qualifying window is still young.`);
  if (age === null) risks.push('DefiLlama reports no listing day, so time without a token cannot be verified from the snapshot.');
  if (p.change_7d !== null && p.change_7d < -15) risks.push(`TVL is falling (${round2(p.change_7d)}% in 7 days); a launch into outflows is worth less and may be delayed.`);
  if (p.change_7d !== null && p.change_7d > 100) risks.push(`TVL jumped ${round2(p.change_7d)}% in 7 days, likely a listing or incentive spike; check it holds before committing.`);
  if (oddsPct < 12) risks.push('Few category peers record a token, so the peer record argues against a launch at all.');
  if (p.chains.length <= 1) risks.push('Single-chain concentration: one chain outage or incentive change reaches the whole position.');
  if (risks.length < 3) risks.push(`Value is uncertain: the model typically misses by a factor of ${typicalFactor}, so treat the implied figure as a range, not a price.`);
  return risks.slice(0, 3);
}

// ---------------------------------------------------------------- the board

/** The protocols the board ranks: the watchlist, every rankable protocol, bridge additions. */
function chosenProtocols(snapshot: Snapshot): SnapshotProtocol[] {
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const rest = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && (isRankable(p) || isBridgeAddition(p, snapshot.floor_usd)))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of rest) {
    if (chosen.size >= BOARD_CAP) break;
    chosen.set(p.slug, p);
  }
  return [...chosen.values()];
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: FittedModel, validation: Validation, peers: { byCategory: Map<string, PeerRecord>; globalShare: number }): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  const scored = chosenProtocols(snapshot).map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const { implied, parts } = valueFor(model, validation, p, snapshot.as_of);
    const { oddsPct, parts: oddsParts } = oddsFor(p, age, peers);
    const { verdict, expected, priority } = verdictFor(implied, oddsPct, p.change_7d);
    const plan = farmPlan(p, age);
    return { p, age, implied, parts, oddsPct, oddsParts, verdict, expected, priority, plan };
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
    priority_usd: s.priority,
    value: s.parts,
    odds: s.oddsParts,
    farm: s.plan.totals,
    evidence: evidenceFor(s.p, s.age, s.oddsParts),
    risks: risksFor(s.p, s.age, s.oddsPct, validation.typical_factor),
    farm_steps: s.plan.steps.map(stepText),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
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

/** Each board category's comp record, fitted adjustment and peer launch base rate. */
function categoryStats(snapshot: Snapshot, model: FittedModel, peers: { byCategory: Map<string, PeerRecord>; globalShare: number }): CategoryStat[] {
  const ratios = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.category === 'CEX') continue;
    const list = ratios.get(categoryOf(p)) ?? [];
    list.push(p.mcap_usd / Math.max(1, p.tvl_usd));
    ratios.set(categoryOf(p), list);
  }
  const cats = new Set<string>();
  for (const p of snapshot.protocols) if (isRankable(p) || snapshot.watchlist.includes(p.slug)) cats.add(categoryOf(p));
  return [...cats]
    .map((cat) => {
      const list = ratios.get(cat) ?? [];
      const rec = peers.byCategory.get(cat);
      return {
        category: cat,
        comps_n: list.length,
        median_ratio: list.length === 0 ? null : round4(median(list)),
        effect_mult: round4(Math.exp(model.catEffects.get(cat) ?? 0)),
        peers_live: rec?.live ?? 0,
        peers_total: rec?.total ?? 0,
        base_odds_pct: roundN(baseShare(rec, peers.globalShare) * 100, 1),
      };
    })
    .sort((a, b) => b.peers_total - a.peers_total || (a.category < b.category ? -1 : 1));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { model, validation } = fitValueModel(snapshot);
  const peers = peerRecords(snapshot);
  const board = buildBoard(snapshot, model, validation, peers);
  const live = liveRows(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.watchlist).length,
    live_size: live.length,
    total_implied_usd: board.reduce((s, r) => s + r.implied_value_usd, 0),
    lanes: {
      farm: board.filter((r) => r.verdict === 'FARM').length,
      watch: board.filter((r) => r.verdict === 'WATCH').length,
      skip: board.filter((r) => r.verdict === 'SKIP').length,
    },
    validation,
    categories: categoryStats(snapshot, model, peers),
    rows: board,
    live,
  };
  return { board, radar };
}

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

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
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
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
