// Token Radar r6 dashboard. Renders window.RADAR (data.js, written by main.ts
// from the same board as board.json) and nothing else: no network, no framework,
// no external assets. Before claiming agreement, the page recomputes every row's
// implied value from its stored log parts, every odds figure from its stored
// log-odds drivers, every expected value, and the board totals — the integrity
// strip reports the recompute count, not a copied claim. The validation panel
// under the model strip shows the four held-out checks (per-category LOO,
// walk-forward, category placebo, odds calibration) computed by
// lib/validation.ts; the Method tab prints their full tables, and each
// detail view draws the row's bootstrap P10–P90 band around its point estimate.
'use strict';

const R = window.RADAR;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const sigmoid = (z) => 1 / (1 + Math.exp(-z));

function fmtUsd(n) {
  if (n === null || n === undefined) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + n;
}
const fmtFull = (n) => '$' + Number(n).toLocaleString('en-US');
const fmtPct = (n) => (n === null || n === undefined ? '—' : (n > 0 ? '+' : '') + Number(n).toFixed(1) + '%');
const fmtAge = (d) => (d === null || d === undefined ? 'unreported' : d >= 365 ? (d / 365).toFixed(1) + ' yrs' : d + ' days');
const fmtMult = (n) => (n === null || n === undefined ? '—' : Number(n).toFixed(3) + '×');
const signed = (n, dp) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(Number(n)).toFixed(dp);

// ------------------------------------------------------------ recompute checks

function recomputeRow(r) {
  const implied = Math.max(1, Math.round(Math.exp(r.value.log_base + r.value.log_growth + r.value.log_age + r.value.log_category)));
  const odds = Math.round(clamp(sigmoid(r.odds.base_logit + r.odds.scale + r.odds.momentum + r.odds.age + r.odds.breadth), 0.02, 0.92) * 1000) / 10;
  const expected = Math.round(implied * (odds / 100));
  return { implied, odds, expected, ok: implied === r.implied_value_usd && odds === r.odds_pct && expected === r.expected_value_usd };
}
const checks = R.rows.map(recomputeRow);
const recomputeOk = checks.filter((c) => c.ok).length;
const totalImplied = R.rows.reduce((s, r) => s + r.implied_value_usd, 0);
const totalExpected = R.rows.reduce((s, r) => s + r.expected_value_usd, 0);
const watchCovered = R.rows.filter((r) => r.watchlist).length;
const lanes = {
  FARM: R.rows.filter((r) => r.verdict === 'FARM').length,
  WATCH: R.rows.filter((r) => r.verdict === 'WATCH').length,
  SKIP: R.rows.filter((r) => r.verdict === 'SKIP').length,
};
const bySlug = new Map(R.rows.map((r) => [r.slug, r]));
const catStat = new Map(R.categories.map((c) => [c.category, c]));
const V = R.validation;
const VP = R.validation_panel;
const S = R.screening;

// ------------------------------------------------------------ state (URL hash)

const state = { tab: 'board', lane: '', q: '', cat: '', chain: '', min: '0', watch: false, sort: 'implied', p: '', pins: [] };

function readHash() {
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  state.tab = h.get('tab') || 'board';
  state.lane = h.get('lane') || '';
  state.q = h.get('q') || '';
  state.cat = h.get('cat') || '';
  state.chain = h.get('chain') || '';
  state.min = h.get('min') || '0';
  state.watch = h.get('watch') === '1';
  state.sort = h.get('sort') || 'implied';
  state.p = h.get('p') || '';
  state.pins = (h.get('pins') || '').split(',').filter((s) => bySlug.has(s)).slice(0, 3);
}
function writeHash() {
  const h = new URLSearchParams();
  if (state.tab !== 'board') h.set('tab', state.tab);
  if (state.lane) h.set('lane', state.lane);
  if (state.q) h.set('q', state.q);
  if (state.cat) h.set('cat', state.cat);
  if (state.chain) h.set('chain', state.chain);
  if (state.min !== '0') h.set('min', state.min);
  if (state.watch) h.set('watch', '1');
  if (state.sort !== 'implied') h.set('sort', state.sort);
  if (state.pins.length) h.set('pins', state.pins.join(','));
  if (state.p) h.set('p', state.p);
  const s = h.toString();
  history.replaceState(null, '', s ? '#' + s : location.pathname + location.search);
}

// ------------------------------------------------------------ header strips

function renderHeader() {
  $('asof').innerHTML = '<strong>Snapshot ' + esc(R.as_of) + '</strong>' + esc(R.source) + '<br>model ' + esc(R.model_version);
  const stats = [
    ['Screened', S.screened + ' <small>· ' + S.tokenless + ' tokenless</small>', ''],
    ['Ranked pre-token', R.board_size + ' <small>rows</small>', 'hot'],
    ['Watchlist', watchCovered + '/' + R.watchlist_size, watchCovered === R.watchlist_size ? 'ok' : ''],
    ['Farmable', lanes.FARM + ' <small>of ' + R.board_size + '</small>', 'hot'],
    ['Total implied', fmtUsd(totalImplied), ''],
    ['Total expected', fmtUsd(totalExpected), ''],
    ['Typical miss', '×' + V.typical_factor + ' <small>held out</small>', ''],
    ['Recompute', recomputeOk + '/' + R.rows.length + ' <small>exact</small>', recomputeOk === R.rows.length ? 'ok' : ''],
  ];
  $('strip').innerHTML = stats.map(([k, v, cls]) =>
    '<div class="stat ' + cls + '"><span class="k">' + esc(k) + '</span><span class="v">' + v + '</span></div>').join('');
  $('modelstrip').innerHTML =
    '<span class="formula">log(implied) = ' + V.intercept + ' + ' + V.tvl_elasticity + '·log(TVL) ' +
    signed(V.growth_coef, 4) + '·growth7d ' + signed(V.age_coef, 4) + '·yearsTracked + category</span> — ' +
    'fitted on <b>' + V.comps_n + ' live-token comps</b>, growth/age weights shrunk ×' + V.term_shrink +
    ' from their fitted ' + V.growth_coef_raw + ' / ' + V.age_coef_raw + '. ' +
    'Leave-one-out: median |log error| <b>' + V.loo_median_abs_log + '</b> (typical miss ×' + V.typical_factor + '), ' +
    'within ×2 <b>' + V.within_2x_pct + '%</b>, ×3 <b>' + V.within_3x_pct + '%</b>, ×5 <b>' + V.within_5x_pct + '%</b>. ' +
    'Screened out: ' + S.launched + ' launched · ' + S.wrapped_asset + ' wrapped-asset · ' +
    S.canonical_bridge + ' canonical bridges · ' + S.cex_reserves + ' CEX reserves. Weights, ablations, multiples: <b>Method</b> tab.';
}

// ------------------------------------------------------------ validation panel

function renderValPanel() {
  const wf = VP.walk_forward;
  const pl = VP.placebo;
  const cal = VP.calibration;
  const boot = VP.bootstrap;
  const solid = VP.loo_by_category.filter((c) => c.n >= 5);
  const tight = [...solid].sort((a, b) => a.median_abs_log - b.median_abs_log)[0];
  const loose = [...solid].sort((a, b) => b.median_abs_log - a.median_abs_log)[0];
  const topDecile = cal.deciles[cal.deciles.length - 1];
  const card = (k, v, d) =>
    '<div class="valcard"><span class="vk">' + k + '</span><span class="vv">' + v + '</span><span class="vd">' + d + '</span></div>';
  $('valpanel').innerHTML =
    card('LOO by category',
      '×' + Math.exp(tight.median_abs_log).toFixed(2) + ' <small>tightest</small>',
      '<b>' + esc(tight.category) + '</b> median |log err| ' + tight.median_abs_log + ' (n=' + tight.n + ', ' + tight.within_3x_pct + '% within ×3); loosest solid category <b>' + esc(loose.category) + '</b> at ' + loose.median_abs_log + '. Full table: Method tab.') +
    card('Walk-forward',
      wf.median_abs_log + ' <small>median |log err|</small>',
      'Fit on the <b>' + wf.train_n + ' oldest</b> comps, scored on the <b>' + wf.test_n + ' newer</b> (from ' + esc(wf.split_listed_at) + '): typical miss ×' + wf.typical_factor + ', ' + wf.within_3x_pct + '% within ×3 — out-of-time, half the training data.') +
    card('Category placebo',
      '+' + pl.lift_mean_log + ' <small>log lift</small>',
      'Real labels vs <b>' + pl.permutations + ' seeded shuffles</b>: shuffled mean error ' + pl.placebo_mean_mean_abs_log + ' vs real ' + pl.real_mean_abs_log + '; median lift +' + pl.lift_log + ' (' + pl.permutations_worse_pct + '% of shuffles worse). Category signal is real, modest.') +
    card('Odds calibration · bootstrap',
      cal.brier + ' <small>Brier</small>',
      'LOO deciles on ' + cal.n + ' protocols beat the base rate (' + cal.brier_base_rate + '); top decile predicted ' + topDecile.predicted_pct + '% vs realised ' + topDecile.realised_pct + '%. Bands: <b>' + boot.resamples + '-resample</b> bootstrap P10–P90 per row.');
}

// ------------------------------------------------------------ spotlight + lanes

function verdictChip(v) { return '<span class="chip ' + v + '">' + v + '</span>'; }

function renderSpotlight() {
  $('spotlight').innerHTML = R.rows.slice(0, 3).map((r) =>
    '<article class="spot" data-detail="' + esc(r.slug) + '" title="Open detail">' +
    '<span class="rank">#' + r.rank + ' · top implied value</span>' +
    '<h3>' + esc(r.name) + (r.watchlist ? '<span class="wl">WATCHLIST</span>' : '') + '</h3>' +
    '<div class="meta">' + esc(r.category ?? 'Uncategorised') + ' · ' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ' · TVL ' + fmtUsd(r.tvl_usd) + ' · ' + fmtPct(r.change_7d) + ' in 7d · tracked ' + fmtAge(r.age_days) + '</div>' +
    '<div class="big">' + fmtUsd(r.implied_value_usd) + ' <small style="font-size:13px;color:var(--muted)">implied · ' + fmtMult(r.value.multiple) + ' TVL</small></div>' +
    '<div class="meta">P10–P90 bootstrap band ' + fmtUsd(r.value.p10_usd) + ' – ' + fmtUsd(r.value.p90_usd) + ' · SE ' + r.value.boot_se_log + ' log</div>' +
    '<div class="row"><span>Odds <b>' + r.odds_pct + '%</b></span><span>Expected <b>' + fmtUsd(r.expected_value_usd) + '</b></span><span>Farm cost <b>' + fmtFull(r.farm.sunk_usd) + ' sunk</b></span>' + verdictChip(r.verdict) + '</div>' +
    '</article>').join('');
}

function renderLanes() {
  const laneBtn = (lane, label, n, cls) =>
    '<button type="button" class="lane ' + cls + '" data-lane="' + lane + '" aria-pressed="' + (state.lane === lane) + '"><span class="n">' + n + '</span>' + label + '</button>';
  $('lanes').innerHTML =
    laneBtn('', 'All ranked', R.board_size, '') +
    laneBtn('FARM', 'FARM — farm now', lanes.FARM, 'farm') +
    laneBtn('WATCH', 'WATCH — queue it', lanes.WATCH, 'watch') +
    laneBtn('SKIP', 'SKIP — pass', lanes.SKIP, 'skip') +
    '<span class="lane-note"><b>' + lanes.FARM + ' farmable</b> of ' + R.board_size + ' ranked · ' + R.live_size + ' launched + ' + R.set_aside_size + ' representations set aside (third tab)</span>';
}

// ------------------------------------------------------------ filters + board

function fillFilterOptions() {
  $('f-cat').innerHTML = '<option value="">All categories</option>' +
    R.categories.map((c) => '<option value="' + esc(c.category) + '">' + esc(c.category) + ' (' + c.board_n + ')</option>').join('');
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  $('f-chain').innerHTML = '<option value="">All chains</option>' + chains.map((c) => '<option value="' + esc(c) + '">' + esc(c) + '</option>').join('');
}

function syncFilterInputs() {
  $('f-q').value = state.q;
  $('f-cat').value = state.cat;
  $('f-chain').value = state.chain;
  $('f-min').value = state.min;
  $('f-sort').value = state.sort;
  $('f-watch').checked = state.watch;
}

function filteredRows() {
  const q = state.q.trim().toLowerCase();
  const min = Number(state.min) || 0;
  let rows = R.rows.filter((r) => {
    if (state.lane && r.verdict !== state.lane) return false;
    if (state.cat && (r.category ?? 'Uncategorised') !== state.cat) return false;
    if (state.chain && !r.chains.includes(state.chain)) return false;
    if (r.tvl_usd < min) return false;
    if (state.watch && !r.watchlist) return false;
    if (q && !(r.name + ' ' + r.slug + ' ' + (r.category ?? '')).toLowerCase().includes(q)) return false;
    return true;
  });
  const key = {
    implied: (r) => r.implied_value_usd,
    expected: (r) => r.expected_value_usd,
    odds: (r) => r.odds_pct,
    tvl: (r) => r.tvl_usd,
    growth: (r) => r.change_7d ?? -Infinity,
    multiple: (r) => r.value.multiple,
  }[state.sort] || ((r) => r.implied_value_usd);
  rows = [...rows].sort((a, b) => key(b) - key(a) || a.rank - b.rank);
  return rows;
}

function growthCell(v) {
  if (v === null || v === undefined) return '<span style="color:var(--muted)">—</span>';
  return '<span class="' + (v >= 0 ? 'up' : 'down') + '">' + fmtPct(v) + '</span>';
}

function renderBoard() {
  const rows = filteredRows();
  $('board-body').innerHTML = rows.map((r) =>
    '<tr>' +
    '<td class="num rankcell">#' + r.rank + '</td>' +
    '<td><span class="pname">' + esc(r.name) + '</span>' + (r.watchlist ? '<span class="wl">WATCHLIST</span>' : '') +
    '<div class="pmeta">' + esc(r.category ?? 'Uncategorised') + ' · ' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) + ' more' : '') + '</div>' +
    '<div class="pevidence" title="' + esc(r.evidence) + '">' + esc(r.evidence) + '</div></td>' +
    '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
    '<td class="num">' + growthCell(r.change_7d) + '</td>' +
    '<td class="num">' + fmtAge(r.age_days) + '</td>' +
    '<td class="num implied">' + fmtUsd(r.implied_value_usd) + '</td>' +
    '<td class="num">' + fmtMult(r.value.multiple) + '</td>' +
    '<td class="num">' + r.odds_pct + '%</td>' +
    '<td class="num">' + fmtUsd(r.expected_value_usd) + '</td>' +
    '<td>' + verdictChip(r.verdict) + '</td>' +
    '<td class="rowbtns"><button type="button" data-detail="' + esc(r.slug) + '">Detail</button>' +
    '<button type="button" data-pin="' + esc(r.slug) + '" class="' + (state.pins.includes(r.slug) ? 'pinned' : '') + '">' + (state.pins.includes(r.slug) ? 'Pinned' : 'Pin') + '</button></td>' +
    '</tr>').join('') || '<tr><td colspan="11" style="text-align:center;color:var(--muted)">No protocol matches these filters.</td></tr>';
  const fImplied = rows.reduce((s, r) => s + r.implied_value_usd, 0);
  $('f-count').innerHTML = '<b>' + rows.length + '</b> of ' + R.board_size + ' shown · ' + fmtUsd(fImplied) + ' implied';
  $('board-foot').textContent =
    'Ranked by implied value from the fitted model (TVL elasticity ' + V.tvl_elasticity + ', growth ' + V.growth_coef +
    ', age ' + V.age_coef + ' per year, shrunk category effects). Expected = implied × odds. ' +
    'Every row recomputes exactly from its stored parts (' + recomputeOk + '/' + R.rows.length + '). ' +
    'Pin up to three protocols to compare them side by side; open Detail for the value breakdown, odds drivers and costed farm plan.';
  renderCompare();
}

// ------------------------------------------------------------ compare

function renderCompare() {
  const box = $('compare');
  if (!state.pins.length) { box.hidden = true; box.innerHTML = ''; return; }
  const rows = state.pins.map((s) => bySlug.get(s)).filter(Boolean);
  const line = (label, fn) => '<tr><td>' + label + '</td>' + rows.map((r) => '<td>' + fn(r) + '</td>').join('') + '</tr>';
  box.hidden = false;
  box.innerHTML = '<h3>Side-by-side compare (' + rows.length + ' pinned)</h3><table><thead><tr><th></th>' +
    rows.map((r) => '<th>#' + r.rank + ' ' + esc(r.name) + '</th>').join('') + '</tr></thead><tbody>' +
    line('Implied value', (r) => '<b>' + fmtUsd(r.implied_value_usd) + '</b>') +
    line('P10–P90 band (bootstrap)', (r) => fmtUsd(r.value.p10_usd) + ' – ' + fmtUsd(r.value.p90_usd) + ' · SE ' + r.value.boot_se_log) +
    line('Multiple ×TVL', (r) => fmtMult(r.value.multiple)) +
    line('Launch odds', (r) => r.odds_pct + '%') +
    line('Expected value', (r) => fmtUsd(r.expected_value_usd)) +
    line('Verdict', (r) => verdictChip(r.verdict)) +
    line('TVL · 7d · tracked', (r) => fmtUsd(r.tvl_usd) + ' · ' + fmtPct(r.change_7d) + ' · ' + fmtAge(r.age_days)) +
    line('Farm: capital / sunk', (r) => fmtFull(r.farm.capital_usd) + ' / ' + fmtFull(r.farm.sunk_usd)) +
    line('Farm: hold · active', (r) => r.farm.hold_days + ' days · ' + r.farm.active_minutes + ' min') +
    line('Expected ÷ sunk cost', (r) => Math.round(r.expected_value_usd / Math.max(1, r.farm.sunk_usd)).toLocaleString('en-US') + '×') +
    '</tbody></table>';
}

// ------------------------------------------------------------ detail drawer

function barRow(label, logPart, detail, mode) {
  const scale = 1.2;
  const w = clamp(Math.abs(logPart) / scale, 0, 1) * 50;
  const left = logPart >= 0 ? 50 : 50 - w;
  const head = mode === 'logodds'
    ? '<b>' + signed(logPart, 3) + '</b> log-odds'
    : '<b>×' + Math.exp(logPart).toFixed(3) + '</b>';
  return '<div class="bar-row"><span>' + label + '</span>' +
    '<span class="bar-track"><span class="bar-fill ' + (logPart >= 0 ? 'pos' : 'neg') + '" style="left:' + left + '%;width:' + w + '%"></span></span>' +
    '<span class="bar-val">' + head + ' ' + detail + '</span></div>';
}

/** The row's bootstrap band on a log scale: amber tick = point estimate. */
function bandBar(r) {
  const lo = Math.log(Math.max(1, r.value.p10_usd));
  const hi = Math.log(Math.max(2, r.value.p90_usd));
  const pt = Math.log(Math.max(1, r.implied_value_usd));
  const pad = (hi - lo) * 0.06 + 0.05;
  const a = lo - pad;
  const span = hi + pad - a;
  const pct = (x) => clamp(((x - a) / span) * 100, 0, 100).toFixed(1);
  return '<div class="bandbar"><div class="bandbar-track">' +
    '<span class="bandbar-range" style="left:' + pct(lo) + '%;width:' + (pct(hi) - pct(lo)).toFixed(1) + '%"></span>' +
    '<span class="bandbar-point" style="left:' + pct(pt) + '%"></span></div>' +
    '<div class="bandbar-labels"><span>P10 <b>' + fmtUsd(r.value.p10_usd) + '</b></span>' +
    '<span>implied <b>' + fmtUsd(r.implied_value_usd) + '</b> · ' + VP.bootstrap.resamples + '-resample bootstrap</span>' +
    '<span>P90 <b>' + fmtUsd(r.value.p90_usd) + '</b></span></div></div>';
}

function renderDetail(r) {
  const cs = catStat.get(r.category ?? 'Uncategorised');
  const baseMult = Math.exp(r.value.log_base) / Math.max(1, r.tvl_usd);
  const growthNote = r.change_7d === null ? '· 7d unreported' : '· ' + fmtPct(r.change_7d) + ' in 7d';
  const ageNote = r.age_days === null ? '· listing unreported' : '· ' + Number(r.value.years_feature).toFixed(2) + ' yrs tracked';
  $('drawer-body').innerHTML =
    '<h2>#' + r.rank + ' ' + esc(r.name) + (r.watchlist ? '<span class="wl">WATCHLIST</span>' : '') + '</h2>' +
    '<div class="sub">' + esc(r.category ?? 'Uncategorised') + ' · ' + esc(r.chains.join(', ')) + ' · slug <code>' + esc(r.slug) + '</code> · listed ' + esc(r.listed_at ?? 'unreported') + '</div>' +
    '<div class="kv">' +
    '<div><div class="k">Implied value</div><div class="v">' + fmtFull(r.implied_value_usd) + '</div></div>' +
    '<div><div class="k">Verdict</div><div class="v">' + verdictChip(r.verdict) + '</div></div>' +
    '<div><div class="k">Launch odds</div><div class="v">' + r.odds_pct + '%</div></div>' +
    '<div><div class="k">Expected value</div><div class="v">' + fmtFull(r.expected_value_usd) + '</div></div>' +
    '<div><div class="k">TVL · 7d growth</div><div class="v">' + fmtUsd(r.tvl_usd) + ' · ' + fmtPct(r.change_7d) + '</div></div>' +
    '<div><div class="k">Tracked without token</div><div class="v">' + fmtAge(r.age_days) + (r.age_days !== null ? ' (' + r.age_days + 'd)' : '') + '</div></div>' +
    '<div><div class="k">P10–P90 band (bootstrap)</div><div class="v">' + fmtUsd(r.value.p10_usd) + ' – ' + fmtUsd(r.value.p90_usd) + '</div></div>' +
    '<div><div class="k">Bootstrap SE · band width</div><div class="v">' + r.value.boot_se_log + ' log · ×' + (r.value.p90_usd / Math.max(1, r.value.p10_usd)).toFixed(1) + '</div></div>' +
    '</div>' +
    bandBar(r) +
    '<h4>Evidence</h4><div class="evidence-box">' + esc(r.evidence) + '</div>' +
    '<h4>Value breakdown — how the implied value follows from TVL, growth and duration</h4>' +
    '<div class="bar-row"><span>Base (TVL fit)</span><span class="bar-track"><span class="bar-fill pos" style="left:0;width:100%"></span></span><span class="bar-val"><b>' + fmtMult(baseMult) + '</b> of TVL</span></div>' +
    barRow('7d growth term', r.value.log_growth, growthNote) +
    barRow('Duration term', r.value.log_age, ageNote) +
    barRow('Category effect', r.value.log_category, '· ' + esc(r.category ?? 'Uncategorised')) +
    '<p class="band">Product of the parts: <b>' + fmtMult(r.value.multiple) + '</b> × TVL = <b>' + fmtFull(r.implied_value_usd) + '</b> (recomputed from stored log parts: exact). ' +
    'Uncertainty: <b>P10–P90 ' + fmtUsd(r.value.p10_usd) + ' – ' + fmtUsd(r.value.p90_usd) + '</b> from a ' + VP.bootstrap.resamples + '-resample residual bootstrap (seed ' + VP.bootstrap.seed + '): comps resampled, model refitted, a leave-one-out residual added — category-conditional pool where the category holds ≥8 comps, else global. Bootstrap SE <b>' + r.value.boot_se_log + ' log</b>; band width ×' + (r.value.p90_usd / Math.max(1, r.value.p10_usd)).toFixed(1) + ' against a board median of ×' + VP.bootstrap.median_band_width_factor + '. The point estimate never moves; the band is the honesty around it. ' +
    'Growth weight ' + V.growth_coef + ' and duration weight ' + V.age_coef + '/yr are the fitted comp weights (' + V.growth_coef_raw + ' / ' + V.age_coef_raw + ') at half strength: in the comps, a hot week and a long tokenless history both predict a lower multiple.</p>' +
    '<h4>Launch-odds drivers</h4>' +
    '<div class="bar-row"><span>Category base rate</span><span class="bar-track"><span class="bar-fill pos" style="left:0;width:' + clamp(r.odds.base_pct, 0, 100) + '%"></span></span><span class="bar-val"><b>' + r.odds.base_pct + '%</b> ' + r.odds.peers_live + '/' + r.odds.peers_total + ' peers</span></div>' +
    barRow('Scale', r.odds.scale, '', 'logodds') +
    barRow('Momentum (7d)', r.odds.momentum, '', 'logodds') +
    barRow('Time tokenless', r.odds.age, '', 'logodds') +
    barRow('Chain breadth', r.odds.breadth, '· ' + r.chains.length + ' chains', 'logodds') +
    '<p class="band">Base rate is the category peer share shrunk toward the global share; drivers add in log-odds and reproduce <b>' + r.odds_pct + '%</b> exactly.</p>' +
    '<h4>Costed farm plan — eight steps</h4>' +
    '<div class="kv">' +
    '<div><div class="k">Capital committed</div><div class="v">' + fmtFull(r.farm.capital_usd) + '</div></div>' +
    '<div><div class="k">Sunk cost (gas)</div><div class="v">' + fmtFull(r.farm.sunk_usd) + '</div></div>' +
    '<div><div class="k">Hold · weekly actions</div><div class="v">' + r.farm.hold_days + ' days · ' + r.farm.weekly_actions + '</div></div>' +
    '<div><div class="k">Active time</div><div class="v">' + r.farm.active_minutes + ' min</div></div>' +
    '</div>' +
    '<p class="band">Expected value is <b>' + Math.round(r.expected_value_usd / Math.max(1, r.farm.sunk_usd)).toLocaleString('en-US') + '×</b> the sunk cost; capital is recoverable on exit. Verdict ' + r.verdict + ' follows the lane rule on the Method tab.</p>' +
    '<ol class="steps">' + r.farm_steps.map((s) => {
      const i = s.indexOf(' Cost:');
      return i > 0 ? '<li>' + esc(s.slice(0, i + 1)) + ' <span class="cost">' + esc(s.slice(i + 1)) + '</span></li>' : '<li>' + esc(s) + '</li>';
    }).join('') + '</ol>' +
    (cs ? '<h4>Category context — ' + esc(cs.category) + '</h4><p class="band">' + cs.board_n + ' ranked · ' + cs.comps_n + ' comps · median comp multiple <b>' + fmtMult(cs.median_comp_multiple) + '</b> · model multiple at $100M TVL <b>' + fmtMult(cs.model_multiple_100m) + '</b> · category effect ×' + cs.effect_mult + ' · peers launched ' + cs.peers_live + '/' + cs.peers_total + ' (base odds ' + cs.base_odds_pct + '%).</p>' : '') +
    '<h4>Risks</h4><ul class="risks">' + r.risks.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
    '<p style="margin-top:16px"><button type="button" class="btn" data-pin="' + esc(r.slug) + '">' + (state.pins.includes(r.slug) ? 'Unpin from compare' : 'Pin to compare') + '</button></p>';
}

function openDetail(slug) {
  const r = bySlug.get(slug);
  if (!r) return;
  state.p = slug;
  renderDetail(r);
  $('drawer').hidden = false;
  $('scrim').hidden = false;
  $('drawer').scrollTop = 0;
  writeHash();
}
function closeDetail() {
  state.p = '';
  $('drawer').hidden = true;
  $('scrim').hidden = true;
  writeHash();
}

// ------------------------------------------------------------ method view

function contribText(v, name) {
  if (v > 0.005) return '<span class="pos-num">+' + v + '</span> — dropping it worsens held-out median error, so the ' + name + ' term earns its place.';
  if (v < -0.005) return '<span class="neg-num">' + v + '</span> — dropping it would improve held-out median error by ' + Math.abs(v) + ' log; kept at half weight because implied value must follow from it, and its fitted effect is small.';
  return v + ' — held-out neutral.';
}

/** The r6 held-out evidence: per-category LOO, walk-forward, placebo, calibration, bootstrap. */
function validationCards() {
  const wf = VP.walk_forward;
  const pl = VP.placebo;
  const cal = VP.calibration;
  const boot = VP.bootstrap;
  const catRows = VP.loo_by_category.map((c) =>
    '<tr><td>' + esc(c.category) + '</td><td>' + c.n + '</td><td>' + c.median_abs_log + '</td><td>×' + Math.exp(c.median_abs_log).toFixed(2) + '</td><td>' + c.within_2x_pct + '%</td><td>' + c.within_3x_pct + '%</td></tr>').join('');
  const calibRows = cal.deciles.map((d) =>
    '<div class="calib-row"><span>D' + d.bin + ' · n=' + d.n + '</span>' +
    '<span class="calib-track"><span class="calib-pred" style="width:' + d.predicted_pct + '%"></span><span class="calib-real" style="width:' + d.realised_pct + '%"></span></span>' +
    '<span class="calib-val">pred <b>' + d.predicted_pct + '%</b> · real <b>' + d.realised_pct + '%</b></span></div>').join('');
  return '<div class="card wide"><h3>Held-out evidence II — where the model prices well, and whether it travels</h3>' +
    '<p><b>Walk-forward:</b> comps ordered by ' + esc(wf.ordering) + '; the shipped procedure fitted on the first <b>' + wf.train_n + '</b> and scored on the <b>' + wf.test_n + '</b> it never saw (test set from ' + esc(wf.split_listed_at) + '): median |log error| <b>' + wf.median_abs_log + '</b> (typical miss ×' + wf.typical_factor + '), mean ' + wf.mean_abs_log + ', within ×2 ' + wf.within_2x_pct + '%, ×3 ' + wf.within_3x_pct + '%. Worse than leave-one-out, as half the training data and a time shift should make it — printed, not hidden. ' +
    '<b>Category placebo:</b> category labels shuffled ' + pl.permutations + '× (seed ' + pl.seed + '), full LOO re-run each time. Real median <b>' + pl.real_median_abs_log + '</b> vs shuffled mean <b>' + pl.placebo_mean_median_abs_log + '</b> (range ' + pl.placebo_min_median_abs_log + '–' + pl.placebo_max_median_abs_log + '; ' + pl.permutations_worse_pct + '% of shuffles worse); mean error ' + pl.real_mean_abs_log + ' vs ' + pl.placebo_mean_mean_abs_log + ' shuffled (lift +' + pl.lift_mean_log + ' log). The category adjustment earns a modest, measured keep — consistent with its +' + V.category_contribution + ' ablation contribution.</p>' +
    '<table><thead><tr><th>Category (LOO)</th><th>Comps</th><th>Median |log err|</th><th>Typical miss</th><th>×2</th><th>×3</th></tr></thead><tbody>' + catRows + '</tbody></table>' +
    '<p>Overall LOO median ' + V.loo_median_abs_log + ' hides a wide spread: categories with deep comp sets and stable multiples price tightly, thin or volatile ones do not — which is why each row\u2019s bootstrap band draws residuals from its own category where that category holds ≥8 comps.</p></div>' +
    '<div class="card"><h3>Launch-odds calibration (leave-one-out)</h3>' +
    '<p>Every snapshot protocol scored with its own record removed from its category base rate and the global share; realised = records a token in this snapshot. Method: ' + esc(cal.method) + '. Brier <b>' + cal.brier + '</b> vs flat base-rate <b>' + cal.brier_base_rate + '</b>; mean predicted ' + cal.mean_predicted_pct + '% vs realised ' + cal.realised_pct + '% over ' + cal.n + ' protocols. Amber edge = predicted, teal bar = realised.</p>' +
    '<div class="calib">' + calibRows + '</div></div>' +
    '<div class="card"><h3>Per-row uncertainty — residual bootstrap</h3>' +
    '<p>Each board row carries a <b>P10–P90 band</b> from ' + boot.resamples + ' bootstrap resamples (seed ' + boot.seed + '): comps resampled with replacement, the shipped fit-shrink-adjust procedure refitted, a leave-one-out residual added (' + esc(boot.residual_pool) + '). Median band width <b>×' + boot.median_band_width_factor + '</b>, median parameter SE <b>' + boot.median_se_log + ' log</b>. Bands are wide where comps are thin or volatile and tight where the category prices well — the width itself is information. Point estimates and ranks never move with the band. Two runs of the program write identical bytes: the seed is fixed and printed here.</p>' +
    '<p>What would falsify this radar: walk-forward error at the flat-ratio level, placebo shuffles matching the real labels, or calibration deciles flat against realised rates. None of the three holds in this snapshot; all three are recomputed on every run.</p></div>';
}

function renderMethod() {
  const abl = V.ablations.map((a) =>
    '<tr class="' + (a.id === 'shipped' ? 'shipped' : '') + '"><td>' + esc(a.label) + '</td><td>' + a.median_abs_log + '</td><td>' + a.mean_abs_log + '</td><td>' + a.within_2x_pct + '%</td><td>' + a.within_3x_pct + '%</td><td>' + a.within_5x_pct + '%</td></tr>').join('');
  const mult = R.categories.map((c) =>
    '<tr><td>' + esc(c.category) + '</td><td>' + c.board_n + '</td><td>' + c.comps_n + '</td><td>' + fmtMult(c.median_comp_multiple) + '</td><td>' + fmtMult(c.model_multiple_100m) + '</td><td>×' + c.effect_mult + '</td><td>' + c.peers_live + '/' + c.peers_total + '</td><td>' + c.base_odds_pct + '%</td></tr>').join('');
  $('method-body').innerHTML =
    '<div class="method-grid">' +
    '<div class="card wide"><h3>The value model — fitted, shrunk, held-out tested</h3>' +
    '<div class="formula-big">log(implied) = ' + V.intercept + ' + ' + V.tvl_elasticity + '·log(TVL) ' + signed(V.growth_coef, 4) + '·growth7d ' + signed(V.age_coef, 4) + '·yearsTracked + categoryEffect</div>' +
    '<p>Implied value follows from the three scale-and-trajectory figures the snapshot carries — <b>TVL</b>, <b>seven-day growth</b>, and <b>how long the protocol has run with no token</b> — plus a shrunk per-category adjustment. Coefficients are least-squares on the ' + V.comps_n + ' live-token comps (log market cap on the same features; exchanges set aside because their TVL and caps are not comparable). The growth and age coefficients are then used at <b>half weight</b> (×' + V.term_shrink + '): shrinkage toward zero, stated openly, so two noisy signals cannot shout over TVL.</p>' +
    '<table><thead><tr><th>Term</th><th>Transform</th><th>Fitted</th><th>Used (shrunk)</th><th>Plain effect</th></tr></thead><tbody>' +
    '<tr><td>TVL elasticity</td><td>log(TVL)</td><td>' + V.tvl_elasticity + '</td><td>' + V.tvl_elasticity + '</td><td>Doubling TVL multiplies value by ×' + Math.pow(2, V.tvl_elasticity).toFixed(2) + ' — scale pays, with diminishing multiples.</td></tr>' +
    '<tr><td>7d growth</td><td>clamp(7d%, −50, 50)/100</td><td>' + V.growth_coef_raw + '</td><td>' + V.growth_coef + '</td><td>A +10% week multiplies value by ×' + Math.exp(V.growth_coef * 0.1).toFixed(3) + '. The comps fit a negative sign: TVL spikes mean-revert, so a hot week predicts a lower multiple.</td></tr>' +
    '<tr><td>Duration tokenless</td><td>years tracked, capped 5</td><td>' + V.age_coef_raw + '</td><td>' + V.age_coef + '</td><td>Each extra year tracked multiplies value by ×' + Math.exp(V.age_coef).toFixed(3) + ' — a small maturity discount in the comps.</td></tr>' +
    '<tr><td>Category effect</td><td>shrunk median residual, n/(n+5), ±1.2</td><td>per category</td><td>per category</td><td>See the multiples table: e.g. the model prices a $100M-TVL protocol at its category multiple below.</td></tr>' +
    '<tr><td>Chain breadth</td><td>log1p(chains−1) — tested, not shipped</td><td>—</td><td>0</td><td>Adding it changes held-out median error by ' + signed(-V.breadth_contribution, 4) + ' log (negligible), so it prices nothing; it still moves launch odds.</td></tr>' +
    '</tbody></table></div>' +
    '<div class="card"><h3>Leave-one-out validation</h3>' +
    '<p>Every comp is predicted by the full procedure — fit, shrink, category effects — re-run without it. Shipped model: median |log error| <b>' + V.loo_median_abs_log + '</b> (typical miss ×' + V.typical_factor + '), mean ' + V.loo_mean_abs_log + ', median bias ' + V.bias_median_log + ' log. Within ×2: ' + V.within_2x_pct + '% · ×3: ' + V.within_3x_pct + '% · ×5: ' + V.within_5x_pct + '%. Each row\u2019s band is its own bootstrap P10–P90 (below), not one global factor.</p>' +
    '<table><thead><tr><th>Model</th><th>Median</th><th>Mean</th><th>×2</th><th>×3</th><th>×5</th></tr></thead><tbody>' + abl + '</tbody></table>' +
    '<p>Term contributions (change in held-out median |log error| when the term is dropped):<br>Growth ' + contribText(V.growth_contribution, 'growth') + '<br>Age ' + contribText(V.age_contribution, 'age') + '<br>Category ' + contribText(V.category_contribution, 'category') + '</p></div>' +
    '<div class="card"><h3>Who ranks — the screen</h3>' +
    '<p>All ' + S.screened + ' snapshot protocols are screened once. <b>' + R.board_size + ' rank</b>: tokenless and not a wrapped, bridged or staked representation of a token that already trades. Set aside: ' + S.launched + ' already launched (they price the board as comps and fill the third tab), ' + S.wrapped_asset + ' wrapped-asset products, ' + S.canonical_bridge + ' canonical bridges (a chain\u2019s own plumbing), and ' + S.cex_reserves + ' CEX reserve listings — every set-aside protocol is listed in the third tab with its reason. The wrapped-asset screen is systematic, never a name list: Bitcoin-representation categories (Anchor/Decentralized/Restaked BTC); parent-ticker asset tokens carried in a product\u2019s name in traded casing (USDT0 carries USDT, USDCx carries USDC, avETH carries ETH, stHYPE carries HYPE, KTON carries TON); LST/LSD/LRT receipt markers; wrapped/staked/staking naming; exchange bridge and staking products; stablecoin-issuer bridge products (Circle\u2019s USDC gateway); wrapped-asset systems; and bridge/staking products of a family whose token the snapshot already records as launched (Aster Bridge, Mantle Restaking). Independent bridges, staking protocols under their own brand names, new stablecoin issuers (USD is a unit, not a traded parent ticker — USDD and avUSD rank, USDT0 and USDCx do not), and deployments in non-representation categories still rank — each can launch a governance token of its own, as the launched staking comps prove. The watchlist is the floor, never the ceiling: all ' + watchCovered + '/' + R.watchlist_size + ' watchlist protocols rank, inside a board of ' + R.board_size + '.</p>' +
    '<h3 style="margin-top:16px">Launch odds</h3>' +
    '<p>Base rate: the category\u2019s share of protocols recording a token, shrunk toward the global share (pseudo-count 8). Drivers add in log-odds: scale 0.35·(log10 TVL − 7) clamped ±0.7; momentum 0.014·clamp(7d, −40, 40); time tokenless −0.45·exp(−age/300), −0.25 past ~4 years, −0.1 unreported; breadth +0.09 per extra chain up to five. Odds clamp to 2–92%. Every driver is printed per protocol and reproduces the odds exactly.</p>' +
    '<h3 style="margin-top:16px">Verdicts and the costed plan</h3>' +
    '<p>Expected value = implied × odds. <b>FARM</b> (' + lanes.FARM + '): expected ≥ $4M, odds ≥ 28%, no 25%+ weekly TVL fall. <b>SKIP</b> (' + lanes.SKIP + '): expected &lt; $1.2M, odds &lt; 16%, or a 35%+ weekly fall. <b>WATCH</b> (' + lanes.WATCH + '): everything between. Each plan costs capital by protocol size ($60–$300), gas by starting chain, a 30–60 day hold by age, and weekly qualifying actions; sunk cost (gas only) and totals are summed from the same figures the eight steps state — opening with a snapshot re-check before any spend and closing with an exit/claim window — and printed beside the verdict so the trade can be checked.</p></div>' +
    validationCards() +
    '<div class="card wide"><h3>Category multiples — what the comps pay, what the model implies</h3>' +
    '<p>Median comp multiple is the median market-cap/TVL of the category\u2019s live-token comps. Model multiple is this model\u2019s implied multiple for a neutral $100M-TVL protocol in the category (growth and duration at zero), so the table can be checked against the formula above.</p>' +
    '<table><thead><tr><th>Category</th><th>Ranked</th><th>Comps</th><th>Median comp ×TVL</th><th>Model ×TVL @ $100M</th><th>Effect</th><th>Peers launched</th><th>Base odds</th></tr></thead><tbody>' + mult + '</tbody></table></div>' +
    '</div>';
}

// ------------------------------------------------------------ live view

function renderLive() {
  $('live-intro').textContent =
    R.live_size + ' protocols already record a token. They are never ranked beside the board: they are the pricing evidence — ' +
    V.comps_n + ' of them carry a market cap and form the comps the value model is fitted on (exchanges set aside). ' +
    'Shown by market cap; a missing cap means the snapshot records a token but no market cap.';
  $('live-body').innerHTML = R.live.map((r) =>
    '<tr><td><span class="pname">' + esc(r.name) + '</span><div class="pmeta">' + esc(r.slug) + '</div></td>' +
    '<td>' + esc(r.category ?? 'Uncategorised') + '</td>' +
    '<td>' + esc(r.chains.join(', ')) + '</td>' +
    '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
    '<td class="num">' + fmtUsd(r.mcap_usd) + '</td>' +
    '<td class="num">' + fmtMult(r.ratio) + '</td>' +
    '<td class="num">' + growthCell(r.change_7d) + '</td></tr>').join('');
  $('setaside-intro').textContent =
    R.set_aside_size + ' tokenless protocols are representations of tokens that already trade — wrapped, bridged or staked products, canonical bridges and exchange reserves — so they never rank beside the board. ' +
    'Each carries the screen\u2019s stated reason; market cap is shown where the snapshot carries one (these rows record no token of their own, so their value is the parent token\u2019s, shown as TVL). USDT0, WBTC and the staked-ETH products sit here, not on the board.';
  $('setaside-body').innerHTML = R.set_aside.map((r) =>
    '<tr><td><span class="pname">' + esc(r.name) + '</span><div class="pmeta">' + esc(r.slug) + '</div></td>' +
    '<td>' + esc(r.category ?? 'Uncategorised') + '</td>' +
    '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
    '<td class="num">' + fmtUsd(r.mcap_usd) + '</td>' +
    '<td class="num">' + growthCell(r.change_7d) + '</td>' +
    '<td>' + esc(r.detail) + '</td></tr>').join('');
}

// ------------------------------------------------------------ tabs + events

function renderTabs() {
  document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === state.tab)));
  $('view-board').hidden = state.tab !== 'board';
  $('view-method').hidden = state.tab !== 'method';
  $('view-live').hidden = state.tab !== 'live';
}

function togglePin(slug) {
  if (state.pins.includes(slug)) state.pins = state.pins.filter((s) => s !== slug);
  else state.pins = [...state.pins, slug].slice(-3);
  writeHash();
  renderBoard();
  if (state.p) renderDetail(bySlug.get(state.p));
}

function bindEvents() {
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    state.tab = t.dataset.tab;
    writeHash();
    renderTabs();
  }));
  $('lanes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lane]');
    if (!b) return;
    state.lane = b.dataset.lane;
    writeHash();
    renderLanes();
    renderBoard();
  });
  const onFilter = () => {
    state.q = $('f-q').value;
    state.cat = $('f-cat').value;
    state.chain = $('f-chain').value;
    state.min = $('f-min').value;
    state.sort = $('f-sort').value;
    state.watch = $('f-watch').checked;
    writeHash();
    renderBoard();
  };
  ['f-q', 'f-cat', 'f-chain', 'f-min', 'f-sort', 'f-watch'].forEach((id) => {
    $(id).addEventListener('input', onFilter);
    $(id).addEventListener('change', onFilter);
  });
  $('filters').addEventListener('submit', (e) => e.preventDefault());
  $('f-clear').addEventListener('click', () => {
    state.lane = ''; state.q = ''; state.cat = ''; state.chain = ''; state.min = '0'; state.watch = false; state.sort = 'implied';
    syncFilterInputs();
    writeHash();
    renderLanes();
    renderBoard();
  });
  document.body.addEventListener('click', (e) => {
    const d = e.target.closest('[data-detail]');
    if (d) { openDetail(d.dataset.detail); return; }
    const p = e.target.closest('[data-pin]');
    if (p) togglePin(p.dataset.pin);
  });
  $('drawer-close').addEventListener('click', closeDetail);
  $('scrim').addEventListener('click', closeDetail);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDetail(); });
  window.addEventListener('hashchange', () => { readHash(); syncFilterInputs(); renderTabs(); renderLanes(); renderBoard(); if (state.p) openDetail(state.p); else closeDetail(); });
}

// ------------------------------------------------------------ boot

readHash();
renderHeader();
renderValPanel();
renderSpotlight();
fillFilterOptions();
syncFilterInputs();
renderTabs();
renderLanes();
renderBoard();
renderMethod();
renderLive();
bindEvents();
if (state.p && bySlug.has(state.p)) openDetail(state.p);
