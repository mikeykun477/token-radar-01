// Validation panel for radar-r6: the held-out evidence behind the shipped model.
//
// Everything here is computed from the snapshot's own live-token comps by the
// program at run time — no figure is typed in. Four checks sit beside the
// leave-one-out score the earlier revisions already printed:
//
//   1. Leave-one-out error broken down by category, so a reader can see where
//      the model prices well and where it merely guesses.
//   2. A walk-forward split: comps ordered by listing day (oldest first), the
//      shipped fit-shrink-adjust procedure trained on the first half and scored
//      on the second half it never saw. A cross-section cannot replay history,
//      so listing order is the honest time axis the snapshot carries.
//   3. A placebo test: category labels shuffled 20 times under a fixed seed,
//      the whole leave-one-out procedure re-run each time. If the category
//      signal were noise, shuffled labels would score about as well as the
//      real ones; the gap between the two medians is the evidence.
//   4. Launch-odds calibration: every snapshot protocol scored with a
//      leave-one-out base rate (its own record removed from its category's
//      peer share and from the global share), then grouped into deciles of
//      predicted odds against the share that actually records a token. The
//      snapshot is one cross-section, not a launch diary, so this calibrates
//      the odds model against the peer record it was built from — stated as
//      such wherever the numbers appear.
//
// Per-row uncertainty comes from a residual bootstrap: the comps are resampled
// with replacement 500 times under a fixed seed, the shipped procedure is
// refitted on each resample, and each board row's predictive draws add a
// leave-one-out residual to the refitted prediction. The P10–P90 band is the
// middle 80% of those draws; the point estimate never moves. All randomness
// flows from one seeded generator, so two runs write identical bytes.

// ------------------------------------------------------------------ shapes

/** One comp as the validation code sees it: model features plus identity. */
export interface FitPoint {
  lt: number;
  g: number;
  yrs: number;
  lc: number;
  cat: string;
  y: number;
  slug: string;
  listed: string | null;
}

/** Fit the shipped procedure on training points; returns a log-value predictor. */
export type FitPredict = (train: FitPoint[]) => (point: FitPoint) => number;

/** One category's leave-one-out record. */
export interface CategoryLoo {
  category: string;
  n: number;
  median_abs_log: number;
  within_2x_pct: number;
  within_3x_pct: number;
}

/** The walk-forward split: fit on the older half of comps, scored on the newer. */
export interface WalkForward {
  ordering: string;
  train_n: number;
  test_n: number;
  split_listed_at: string | null;
  median_abs_log: number;
  mean_abs_log: number;
  typical_factor: number;
  within_2x_pct: number;
  within_3x_pct: number;
}

/** The category placebo: real labels against 20 seeded shuffles. */
export interface Placebo {
  permutations: number;
  seed: number;
  real_median_abs_log: number;
  placebo_mean_median_abs_log: number;
  placebo_min_median_abs_log: number;
  placebo_max_median_abs_log: number;
  permutations_worse_pct: number;
  lift_log: number;
  real_mean_abs_log: number;
  placebo_mean_mean_abs_log: number;
  lift_mean_log: number;
}

/** One decile of predicted launch odds against the realised token share. */
export interface CalibrationBin {
  bin: number;
  n: number;
  predicted_pct: number;
  realised_pct: number;
}

/** Launch-odds calibration over the whole snapshot, leave-one-out base rates. */
export interface Calibration {
  n: number;
  method: string;
  brier: number;
  brier_base_rate: number;
  mean_predicted_pct: number;
  realised_pct: number;
  deciles: CalibrationBin[];
}

/** How the per-row P10–P90 bands were made, and how wide they run. */
export interface BootstrapSummary {
  resamples: number;
  seed: number;
  residual_pool: string;
  median_band_width_factor: number;
  median_se_log: number;
}

/** One board row's bootstrap band, in log space beside its standard error. */
export interface RowBand {
  p10_log: number;
  p90_log: number;
  se_log: number;
}

/** Everything the dashboard's validation panel renders. */
export interface ValidationPanel {
  loo_by_category: CategoryLoo[];
  walk_forward: WalkForward;
  placebo: Placebo;
  calibration: Calibration;
  bootstrap: BootstrapSummary;
}

// ------------------------------------------------------- seeded randomness

/** mulberry32: a tiny deterministic generator; one seed drives every shuffle. */
export function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A uniformly chosen index in [0, n) from the seeded stream. */
function pickIndex(rng: () => number, n: number): number {
  return Math.min(n - 1, Math.floor(rng() * n));
}

/** Fisher–Yates shuffle of a copy, driven by the seeded stream. */
function shuffled<T>(values: T[], rng: () => number): T[] {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) {
    const j = pickIndex(rng, i + 1);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

// ------------------------------------------------------------ small helpers

const roundN = (n: number, places: number): number => Math.round(n * 10 ** places) / 10 ** places;
const round2 = (n: number): number => roundN(n, 2);
const round4 = (n: number): number => roundN(n, 4);

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function quantileOf(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const at = Math.min(1, Math.max(0, q)) * (s.length - 1);
  const lo = Math.floor(at);
  const hi = Math.min(s.length - 1, lo + 1);
  return s[lo]! + (s[hi]! - s[lo]!) * (at - lo);
}

const meanOf = (values: number[]): number =>
  values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;

/** Share of absolute log errors inside a factor, as a percentage. */
function withinPct(absErrors: number[], factor: number): number {
  if (absErrors.length === 0) return 0;
  return round2((absErrors.filter((e) => e <= Math.log(factor)).length / absErrors.length) * 100);
}

/** Leave-one-out residuals through the caller's fit procedure. */
function looResidualsWith(points: FitPoint[], fitPredict: FitPredict): number[] {
  return points.map((held, i) => fitPredict(points.filter((_, j) => j !== i))(held) - held.y);
}

// ------------------------------------------------- 1. LOO error by category

/**
 * The shipped model's leave-one-out residuals grouped by the comp's own
 * category: median absolute log error and the shares landing within ×2 and
 * ×3. Categories sort by comp count, then name, so the table is stable.
 */
export function looByCategory(points: FitPoint[], residuals: number[]): CategoryLoo[] {
  const byCat = new Map<string, number[]>();
  points.forEach((p, i) => {
    const list = byCat.get(p.cat) ?? [];
    list.push(Math.abs(residuals[i]!));
    byCat.set(p.cat, list);
  });
  return [...byCat.entries()]
    .map(([category, abs]) => ({
      category,
      n: abs.length,
      median_abs_log: round4(medianOf(abs)),
      within_2x_pct: withinPct(abs, 2),
      within_3x_pct: withinPct(abs, 3),
    }))
    .sort((a, b) => b.n - a.n || (a.category < b.category ? -1 : 1));
}

// ------------------------------------------------------ 2. walk-forward split

/**
 * Fit on the older half of the comps, score on the newer half. Ordering is
 * listing day ascending (the day DefiLlama began tracking the protocol),
 * slug breaking ties, unreported listing days last. The split date printed
 * is the first test comp's listing day.
 */
export function walkForward(points: FitPoint[], fitPredict: FitPredict): WalkForward {
  const ordered = [...points].sort((a, b) => {
    if (a.listed === null && b.listed === null) return a.slug < b.slug ? -1 : 1;
    if (a.listed === null) return 1;
    if (b.listed === null) return -1;
    return a.listed < b.listed ? -1 : a.listed > b.listed ? 1 : a.slug < b.slug ? -1 : 1;
  });
  const cut = Math.floor(ordered.length / 2);
  const train = ordered.slice(0, cut);
  const test = ordered.slice(cut);
  const predict = fitPredict(train);
  const abs = test.map((p) => Math.abs(predict(p) - p.y));
  const median = medianOf(abs);
  return {
    ordering: 'listing day ascending (oldest first), slug ties, unreported last',
    train_n: train.length,
    test_n: test.length,
    split_listed_at: test.length > 0 ? test[0]!.listed : null,
    median_abs_log: round4(median),
    mean_abs_log: round4(meanOf(abs)),
    typical_factor: round2(Math.exp(median)),
    within_2x_pct: withinPct(abs, 2),
    within_3x_pct: withinPct(abs, 3),
  };
}

// -------------------------------------------------------- 3. category placebo

/**
 * Shuffle the category labels among comps 20 times and re-run the whole
 * leave-one-out procedure each time. The real labels' median is recomputed
 * through the same path, so the comparison is like for like. `lift_log` is
 * how much worse the average shuffle scores: the category signal's size.
 */
export function placeboCategories(
  points: FitPoint[],
  fitPredict: FitPredict,
  permutations = 20,
  seed = 20261204,
): Placebo {
  const realAbs = looResidualsWith(points, fitPredict).map(Math.abs);
  const realMedian = medianOf(realAbs);
  const realMean = meanOf(realAbs);
  const rng = seededRng(seed);
  const labels = points.map((p) => p.cat);
  const shuffledMedians: number[] = [];
  const shuffledMeans: number[] = [];
  for (let k = 0; k < permutations; k++) {
    const cats = shuffled(labels, rng);
    const relabelled = points.map((p, i) => ({ ...p, cat: cats[i]! }));
    const abs = looResidualsWith(relabelled, fitPredict).map(Math.abs);
    shuffledMedians.push(medianOf(abs));
    shuffledMeans.push(meanOf(abs));
  }
  const placeboMean = meanOf(shuffledMedians);
  const placeboMeanMean = meanOf(shuffledMeans);
  return {
    permutations,
    seed,
    real_median_abs_log: round4(realMedian),
    placebo_mean_median_abs_log: round4(placeboMean),
    placebo_min_median_abs_log: round4(Math.min(...shuffledMedians)),
    placebo_max_median_abs_log: round4(Math.max(...shuffledMedians)),
    permutations_worse_pct: round2(
      (shuffledMedians.filter((m) => m > realMedian).length / permutations) * 100,
    ),
    lift_log: round4(placeboMean - realMedian),
    real_mean_abs_log: round4(realMean),
    placebo_mean_mean_abs_log: round4(placeboMeanMean),
    lift_mean_log: round4(placeboMeanMean - realMean),
  };
}

// ------------------------------------------------- 4. launch-odds calibration

/**
 * Deciles of predicted launch odds against the realised share recording a
 * token, with Brier scores for the model and for the flat base rate. The
 * caller supplies leave-one-out predictions, so no protocol's own record
 * inflates its base rate. Bins are equal-count deciles of predicted odds.
 */
export function calibrateOdds(samples: { p: number; y: 0 | 1 }[]): Calibration {
  const n = samples.length;
  const ordered = samples
    .map((s, i) => ({ ...s, i }))
    .sort((a, b) => a.p - b.p || a.i - b.i);
  const deciles: CalibrationBin[] = [];
  for (let bin = 0; bin < 10; bin++) {
    const members = ordered.filter((_, rank) => Math.floor((rank * 10) / Math.max(1, n)) === bin);
    if (members.length === 0) continue;
    deciles.push({
      bin: bin + 1,
      n: members.length,
      predicted_pct: round2(meanOf(members.map((m) => m.p)) * 100),
      realised_pct: round2(meanOf(members.map((m) => m.y)) * 100),
    });
  }
  const realised = meanOf(samples.map((s) => s.y));
  return {
    n,
    method:
      'leave-one-out base rates over all snapshot protocols; realised = records a token in the snapshot (one cross-section, not a launch diary)',
    brier: round4(meanOf(samples.map((s) => (s.p - s.y) ** 2))),
    brier_base_rate: round4(meanOf(samples.map((s) => (realised - s.y) ** 2))),
    mean_predicted_pct: round2(meanOf(samples.map((s) => s.p)) * 100),
    realised_pct: round2(realised * 100),
    deciles,
  };
}

// --------------------------------------------------- per-row bootstrap bands

/** Comps a category needs before its own residuals form a bootstrap pool. */
export const CATEGORY_POOL_MIN = 8;

/** Leave-one-out residuals grouped by comp category, for conditional pools. */
export function residualsByCategory(points: FitPoint[], residuals: number[]): Map<string, number[]> {
  const byCat = new Map<string, number[]>();
  points.forEach((p, i) => {
    const list = byCat.get(p.cat) ?? [];
    list.push(residuals[i]!);
    byCat.set(p.cat, list);
  });
  return byCat;
}

/**
 * Residual-bootstrap predictive bands for board rows. Each of `resamples`
 * replicates resamples the comps with replacement, refits the shipped
 * procedure, and predicts every target; a leave-one-out residual is added
 * so the band carries both parameter and outcome noise. The residual pool
 * is category-conditional where the target's category holds at least
 * CATEGORY_POOL_MIN comps — the per-category LOO table shows dispersion
 * differs sharply by category (RWA prices tightly, Dexs do not), so one
 * global pool would overstate uncertainty for the tight categories and
 * understate it for the loose ones. Thin categories draw from the global
 * pool. Returns each target's P10/P90 in log space and the bootstrap
 * standard error of its prediction, plus the summary the panel prints.
 */
export function bootstrapBands(
  comps: FitPoint[],
  targets: FitPoint[],
  looResiduals: number[],
  categoryResiduals: Map<string, number[]>,
  fitPredict: FitPredict,
  resamples = 500,
  seed = 20261204,
): { bands: RowBand[]; summary: BootstrapSummary } {
  const rng = seededRng(seed);
  const predictors: ((point: FitPoint) => number)[] = [];
  for (let b = 0; b < resamples; b++) {
    const resample = comps.map(() => comps[pickIndex(rng, comps.length)]!);
    predictors.push(fitPredict(resample));
  }
  const poolFor = (cat: string): number[] => {
    const own = categoryResiduals.get(cat);
    return own !== undefined && own.length >= CATEGORY_POOL_MIN ? own : looResiduals;
  };
  const bands = targets.map((target) => {
    const pool = poolFor(target.cat);
    const fitted = predictors.map((predict) => predict(target));
    const draws = fitted.map((f) => f + pool[pickIndex(rng, pool.length)]!);
    const centre = meanOf(fitted);
    const se = Math.sqrt(meanOf(fitted.map((f) => (f - centre) ** 2)));
    return {
      p10_log: quantileOf(draws, 0.1),
      p90_log: quantileOf(draws, 0.9),
      se_log: round4(se),
    };
  });
  return {
    bands,
    summary: {
      resamples,
      seed,
      residual_pool: `leave-one-out residuals, category-conditional where a category holds ≥${CATEGORY_POOL_MIN} comps, else the global pool`,
      median_band_width_factor: round2(medianOf(bands.map((b) => Math.exp(b.p90_log - b.p10_log)))),
      median_se_log: round4(medianOf(bands.map((b) => b.se_log))),
    },
  };
}
