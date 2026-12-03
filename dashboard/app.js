// Token Launch Radar dashboard. Reads window.RADAR (written beside dashboard/ by
// main.ts from the same board as board.json) and renders the ranked board, lanes,
// filters, pins with side-by-side compare, a per-protocol detail view, the method
// behind the numbers, and the live-token set the board sets aside. No network and
// no framework: every byte shown comes from data.js, and the page recomputes each
// row's implied value, odds, expected value and priority from the stored parts
// before it claims they agree.

'use strict';

const R = window.RADAR;
const app = document.getElementById('app');
const dialog = document.getElementById('detail');

// ---------------------------------------------------------------- formatting

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function fmtUsd(n) {
  if (n === null || n === undefined) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n}`;
}
const fmtFull = (n) => `$${Number(n).toLocaleString('en-US')}`;
const fmtPct = (n) => `${n > 0 ? '+' : ''}${Number(n).toFixed(1)}%`;
const fmtAge = (d) => (d === null || d === undefined ? 'unreported' : d >= 365 ? `${(d / 365).toFixed(1)} yrs (${d}d)` : `${d} days`);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const logit = (p) => Math.log(p / (1 - p));

function growthHtml(g) {
  if (g === null || g === undefined) return '<span class="g flat">7d —</span>';
  const cls = g > 0.05 ? 'up' : g < -0.05 ? 'down' : 'flat';
  return `<span class="g ${cls}">${fmtPct(g)} 7d</span>`;
}

// ---------------------------------------------------------------- recompute checks

/** The page's own recomputation of one row from its stored parts. */
function recompute(row) {
  const implied = Math.max(1, Math.round(Math.exp(row.value.log_base + row.value.log_terms + row.value.log_category)));
  const z = logit(clamp(row.odds.base_pct / 100, 0.01, 0.99)) + row.odds.scale + row.odds.momentum + row.odds.age + row.odds.breadth;
  const oddsPct = clamp(sigmoid(z), 0.02, 0.92) * 100;
  const expected = Math.round((row.implied_value_usd * row.odds_pct) / 100);
  const g = clamp(row.change_7d ?? 0, -60, 50);
  const priority = Math.round(expected * clamp(1 + g / 100, 0.3, 1.5));
  return {
    implied,
    impliedOk: implied === row.implied_value_usd,
    oddsPct,
    oddsDev: Math.abs(oddsPct - row.odds_pct),
    expected,
    expectedOk: expected === row.expected_value_usd,
    priority,
    priorityOk: priority === row.priority_usd,
  };
}

const checks = R.rows.map(recompute);
const checkSummary = {
  impliedOk: checks.filter((c) => c.impliedOk).length,
  oddsMaxDev: Math.max(...checks.map((c) => c.oddsDev)),
  expectedOk: checks.filter((c) => c.expectedOk).length,
  priorityOk: checks.filter((c) => c.priorityOk).length,
};

// ---------------------------------------------------------------- state

const DEFAULTS = { tab: 'board', lane: 'ALL', q: '', cat: 'ALL', chain: 'ALL', min: '0', watch: '0', sort: 'rank', pins: '', p: '', show: '40' };

function readState() {
  const params = new URLSearchParams(location.hash.replace(/^#/, ''));
  const state = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) if (params.has(key)) state[key] = params.get(key);
  state.pins = state.pins ? state.pins.split(',').filter(Boolean).slice(0, 3) : [];
  state.show = Math.max(10, parseInt(state.show, 10) || 40);
  return state;
}

function writeState(state, replace) {
  const params = new URLSearchParams();
  const flat = { ...state, pins: state.pins.join(','), show: String(state.show) };
  for (const key of Object.keys(DEFAULTS)) if (flat[key] !== DEFAULTS[key] && flat[key] !== '') params.set(key, flat[key]);
  const hash = params.toString() ? `#${params.toString()}` : '#';
  if (replace) history.replaceState(null, '', hash);
  else history.pushState(null, '', hash);
}

let state = readState();
const bySlug = new Map(R.rows.map((r) => [r.slug, r]));

// ---------------------------------------------------------------- filtering

function visibleRows() {
  const q = state.q.trim().toLowerCase();
  const min = Number(state.min) || 0;
  let rows = R.rows.filter((r) => {
    if (state.lane !== 'ALL' && r.verdict !== state.lane) return false;
    if (state.cat !== 'ALL' && (r.category ?? 'Uncategorised') !== state.cat) return false;
    if (state.chain !== 'ALL' && !r.chains.includes(state.chain)) return false;
    if (r.tvl_usd < min) return false;
    if (state.watch === '1' && !r.watchlist) return false;
    if (q && !`${r.name} ${r.slug} ${r.category ?? ''}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const sorters = {
    rank: (a, b) => a.rank - b.rank,
    priority: (a, b) => b.priority_usd - a.priority_usd || a.rank - b.rank,
    odds: (a, b) => b.odds_pct - a.odds_pct || a.rank - b.rank,
    ev: (a, b) => b.expected_value_usd - a.expected_value_usd || a.rank - b.rank,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd || a.rank - b.rank,
    growth: (a, b) => (b.change_7d ?? -9999) - (a.change_7d ?? -9999) || a.rank - b.rank,
    name: (a, b) => a.name.localeCompare(b.name),
  };
  rows = rows.sort(sorters[state.sort] ?? sorters.rank);
  return rows;
}

// ---------------------------------------------------------------- header

function headerHtml() {
  const v = R.validation;
  const cover = R.rows.filter((r) => r.watchlist).length;
  return `
  <header class="top">
    <div class="kicker">Token Launch Radar · model ${esc(R.model_version)} · snapshot ${esc(R.as_of)}</div>
    <h1>Which pre-token protocol is worth farming <span class="thin">next?</span></h1>
    <p class="lede">Every protocol that records no token, ranked by what its launch would be worth under a
    <strong>fitted, blind-tested value model</strong> — with peer-record launch odds, a FARM / WATCH / SKIP verdict, and a costed plan for each one.</p>
    <div class="strip" role="group" aria-label="Coverage and model integrity">
      <div class="cell"><div class="big num">${cover}/${R.watchlist_size}</div><div class="lab">Watchlist covered</div><div class="sub">every floor protocol ranked</div></div>
      <div class="cell"><div class="big num">${R.board_size} rows</div><div class="lab">Board size</div><div class="sub">${R.early_size} early finds below &amp; beyond the floor</div></div>
      <div class="cell"><div class="big num">${fmtUsd(R.total_implied_usd)}</div><div class="lab">Total implied value</div><div class="sub">this entry's claim, priced from ${v.comps_n} live comps</div></div>
      <div class="cell"><div class="big num">×${v.typical_factor}</div><div class="lab">Typical model miss</div><div class="sub">leave-one-out on comps · ${v.within_2x_pct}% within ×2</div></div>
    </div>
    <p class="checkline">Page check against board.json: <span class="ok">${checkSummary.impliedOk}/${R.board_size} implied values recompute exactly</span> from stored log parts ·
    odds within ${checkSummary.oddsMaxDev.toFixed(2)}pp · expected value ${checkSummary.expectedOk}/${R.board_size} exact · priority ${checkSummary.priorityOk}/${R.board_size} exact.
    Source: ${esc(R.source)}.</p>
    <div class="lanes" role="group" aria-label="Verdict lanes">
      <button class="lane" data-lane="ALL" aria-pressed="${state.lane === 'ALL'}">All lanes <span class="n num">${R.board_size}</span></button>
      <button class="lane" data-lane="FARM" aria-pressed="${state.lane === 'FARM'}">FARM <span class="n num">${R.lanes.farm}</span></button>
      <button class="lane" data-lane="WATCH" aria-pressed="${state.lane === 'WATCH'}">WATCH <span class="n num">${R.lanes.watch}</span></button>
      <button class="lane" data-lane="SKIP" aria-pressed="${state.lane === 'SKIP'}">SKIP <span class="n num">${R.lanes.skip}</span></button>
      <span style="font-size:12.5px;color:var(--muted)">Verdict = momentum-adjusted expected value vs the costed plan. See Method.</span>
    </div>
    <div class="tabs" role="tablist">
      <button class="tab" role="tab" data-tab="board" aria-selected="${state.tab === 'board'}">Board</button>
      <button class="tab" role="tab" data-tab="live" aria-selected="${state.tab === 'live'}">Live tokens (set aside)</button>
      <button class="tab" role="tab" data-tab="method" aria-selected="${state.tab === 'method'}">Method &amp; model</button>
    </div>
  </header>`;
}

// ---------------------------------------------------------------- board

function controlsHtml(count) {
  const cats = ['ALL', ...R.categories.map((c) => c.category)];
  const chains = ['ALL', ...new Set(R.rows.flatMap((r) => r.chains))].sort((a, b) => (a === 'ALL' ? -1 : b === 'ALL' ? 1 : a.localeCompare(b)));
  const opts = (list, current, label) => list.map((x) => `<option value="${esc(x)}" ${x === current ? 'selected' : ''}>${x === 'ALL' ? label : esc(x)}</option>`).join('');
  return `
  <form class="controls" id="controls">
    <div class="field"><label for="f-q">Search</label><input type="search" id="f-q" placeholder="Name, slug, category…" value="${esc(state.q)}"></div>
    <div class="field"><label for="f-cat">Category</label><select id="f-cat">${opts(cats, state.cat, 'All categories')}</select></div>
    <div class="field"><label for="f-chain">Chain</label><select id="f-chain">${opts(chains, state.chain, 'All chains')}</select></div>
    <div class="field"><label for="f-min">Min TVL</label><select id="f-min">
      ${[['0', 'Any TVL'], ['10000000', '$10M+'], ['50000000', '$50M+ (floor)'], ['100000000', '$100M+'], ['500000000', '$500M+']].map(([v, l]) => `<option value="${v}" ${state.min === v ? 'selected' : ''}>${l}</option>`).join('')}
    </select></div>
    <div class="field"><label for="f-sort">Sort by</label><select id="f-sort">
      ${[['rank', 'Implied value (rank)'], ['priority', 'Farm priority'], ['odds', 'Launch odds'], ['ev', 'Expected value'], ['tvl', 'TVL'], ['growth', '7d growth'], ['name', 'Name A–Z']].map(([v, l]) => `<option value="${v}" ${state.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
    </select></div>
    <label class="toggle"><input type="checkbox" id="f-watch" ${state.watch === '1' ? 'checked' : ''}> Watchlist only</label>
    <span class="count num">${count} of ${R.board_size} shown</span>
  </form>`;
}

function spotlightHtml() {
  const top = R.rows.slice(0, 3);
  return `<div class="spot">${top.map((r) => `
    <button class="spotcard" data-open="${esc(r.slug)}">
      <div class="rk">Rank ${r.rank} · ${r.verdict}</div>
      <div class="nm">${esc(r.name)}</div>
      <div class="ct">${esc(r.category ?? 'Uncategorised')} · TVL ${fmtUsd(r.tvl_usd)} · ${growthHtml(r.change_7d)}</div>
      <div class="val num">${fmtUsd(r.implied_value_usd)}</div>
      <div class="meta">implied value · odds ${r.odds_pct}% · priority ${fmtUsd(r.priority_usd)} · band ${fmtUsd(r.value.band_low_usd)}–${fmtUsd(r.value.band_high_usd)}</div>
    </button>`).join('')}</div>`;
}

function rowHtml(r) {
  const pinned = state.pins.includes(r.slug);
  return `
  <div class="row" data-open="${esc(r.slug)}" role="button" tabindex="0" aria-label="Open ${esc(r.name)} detail">
    <div class="rank num">${r.rank}${r.watchlist ? '<small>WATCHLIST</small>' : ''}</div>
    <div>
      <div class="name">${esc(r.name)}${r.watchlist ? '<span class="wl">★ floor</span>' : ''}</div>
      <div class="ev">${esc(r.evidence)}</div>
    </div>
    <div class="cat">${esc(r.category ?? 'Uncategorised')}<br><span style="color:var(--muted)">${r.chains.length} chain${r.chains.length === 1 ? '' : 's'} · ${r.age_days === null ? 'age —' : `${r.age_days}d`}</span></div>
    <div class="tvlcell"><div class="tvl num">${fmtUsd(r.tvl_usd)}</div>${growthHtml(r.change_7d)}</div>
    <div class="impcell"><div class="imp num">${fmtUsd(r.implied_value_usd)}<small>×${r.value.multiple} TVL · band ${fmtUsd(r.value.band_low_usd)}–${fmtUsd(r.value.band_high_usd)}</small></div></div>
    <div class="oddscell"><div class="oddsnum num">${r.odds_pct}% <small>launch odds</small></div><div class="oddsbar"><i style="width:${r.odds_pct}%"></i></div></div>
    <div class="verdcell"><span class="chip ${r.verdict}">${r.verdict}</span><div class="pri num">priority ${fmtUsd(r.priority_usd)}</div></div>
    <button class="pin" data-pin="${esc(r.slug)}" aria-pressed="${pinned}" title="${pinned ? 'Unpin' : 'Pin to compare'}" aria-label="${pinned ? 'Unpin' : 'Pin'} ${esc(r.name)}">📌</button>
  </div>`;
}

function compareHtml() {
  const pinned = state.pins.map((s) => bySlug.get(s)).filter(Boolean);
  if (pinned.length === 0) return '';
  const best = (key, mode) => {
    const vals = pinned.map((r) => r[key]);
    return mode === 'min' ? Math.min(...vals) : Math.max(...vals);
  };
  const line = (label, render, key, mode) => `<tr><td>${label}</td>${pinned.map((r) => `<td class="num ${key && r[key] === best(key, mode) && pinned.length > 1 ? 'best' : ''}">${render(r)}</td>`).join('')}</tr>`;
  return `
  <section class="compare" aria-label="Pinned comparison">
    <h3>Pinned side by side</h3>
    <p class="hint">${pinned.length} of 3 pins used. Pin any row with its 📌 button; the strongest figure in each line is shaded.</p>
    <div class="cmpgrid"><table>
      <thead><tr><th></th>${pinned.map((r) => `<th>${esc(r.name)}<br><button class="unpin" data-unpin="${esc(r.slug)}">unpin</button></th>`).join('')}</tr></thead>
      <tbody>
        ${line('Rank / verdict', (r) => `#${r.rank} · ${r.verdict}`)}
        ${line('Implied value', (r) => fmtUsd(r.implied_value_usd), 'implied_value_usd', 'max')}
        ${line('80% band', (r) => `${fmtUsd(r.value.band_low_usd)}–${fmtUsd(r.value.band_high_usd)}`)}
        ${line('Multiple of TVL', (r) => `×${r.value.multiple}`)}
        ${line('Launch odds', (r) => `${r.odds_pct}%`, 'odds_pct', 'max')}
        ${line('Expected value', (r) => fmtUsd(r.expected_value_usd), 'expected_value_usd', 'max')}
        ${line('Farm priority', (r) => fmtUsd(r.priority_usd), 'priority_usd', 'max')}
        ${line('TVL', (r) => fmtUsd(r.tvl_usd), 'tvl_usd', 'max')}
        ${line('7d change', (r) => (r.change_7d === null ? '—' : fmtPct(r.change_7d)))}
        ${line('Category', (r) => esc(r.category ?? 'Uncategorised'))}
        ${line('Chains / age', (r) => `${r.chains.length} · ${fmtAge(r.age_days)}`)}
        ${line('Farm capital', (r) => fmtFull(r.farm.capital_usd))}
        ${line('Sunk cost (gas)', (r) => fmtFull(r.farm.sunk_usd), null, 'min')}
        ${line('Hold / active time', (r) => `${r.farm.hold_days}d · ${r.farm.active_minutes} min`)}
      </tbody>
    </table></div>
  </section>`;
}

function boardHtml() {
  const rows = visibleRows();
  const shown = rows.slice(0, state.show);
  const body = shown.length === 0
    ? '<div class="empty">No protocol matches these filters. Loosen the lane, category or TVL floor.</div>'
    : shown.map(rowHtml).join('');
  return `
    ${spotlightHtml()}
    ${compareHtml()}
    ${controlsHtml(rows.length)}
    <div class="boardhead" aria-hidden="true"><span>Rank</span><span>Protocol · evidence</span><span>Category</span><span>TVL · 7d</span><span>Implied value</span><span>Launch odds</span><span>Verdict</span><span></span></div>
    <div id="board">${body}</div>
    ${rows.length > shown.length ? `<button class="more" id="more">Show ${Math.min(40, rows.length - shown.length)} more (${rows.length - shown.length} hidden)</button>` : ''}
  `;
}

// ---------------------------------------------------------------- detail

function splitStep(s) {
  const costAt = s.indexOf(' Cost: ');
  const timeAt = s.lastIndexOf(' Time: ');
  if (costAt < 0 || timeAt < 0) return { text: s, cost: '', time: '' };
  return { text: s.slice(0, costAt), cost: s.slice(costAt + 7, timeAt), time: s.slice(timeAt + 7).replace(/\.$/, '') };
}

function driverBar(label, value, note) {
  const pct = clamp(Math.abs(value) / 0.8, 0.02, 1) * 50;
  const left = value >= 0 ? 50 : 50 - pct;
  return `<div class="barrow"><span>${label}</span><span class="bar"><i class="${value < 0 ? 'neg' : ''}" style="left:${left}%;width:${pct}%"></i></span><span class="v num">${value >= 0 ? '+' : ''}${value.toFixed(3)}${note ? ` <small style="color:var(--muted)">${note}</small>` : ''}</span></div>`;
}

function detailHtml(r) {
  const cat = R.categories.find((c) => c.category === (r.category ?? 'Uncategorised'));
  const rec = recompute(r);
  const anchor = Math.exp(r.value.log_base);
  const catMult = Math.exp(r.value.log_category);
  const termMult = Math.exp(r.value.log_terms);
  const bandLo = Math.log(r.value.band_low_usd);
  const bandHi = Math.log(r.value.band_high_usd);
  const bandAt = clamp(((Math.log(r.implied_value_usd) - bandLo) / Math.max(0.0001, bandHi - bandLo)) * 100, 0, 100);
  const steps = r.farm_steps.map(splitStep);
  const evMultiple = Math.round(r.expected_value_usd / Math.max(1, r.farm.sunk_usd));
  return `
  <div class="dhead">
    <div>
      <div class="kicker">Rank ${r.rank} of ${R.board_size} · ${r.verdict}${r.watchlist ? ' · watchlist floor' : ' · early find'}</div>
      <h2 id="detail-title">${esc(r.name)}</h2>
      <div class="sub">${esc(r.category ?? 'Uncategorised')} · ${esc(r.chains.join(', ') || 'no chain named')} · first tracked ${esc(r.listed_at ?? 'unreported')} (${fmtAge(r.age_days)}) · records no token in the snapshot</div>
    </div>
    <button class="dclose" id="dclose" aria-label="Close detail">✕</button>
  </div>
  <div class="dbody">
    <p style="margin-top:0;color:var(--ink-soft)">${esc(r.evidence)}</p>
    <div class="dgrid">
      <section class="panel">
        <h4>Implied value breakdown</h4>
        <div class="kv"><span>TVL anchor (fitted log-linear)</span><b class="num">${fmtUsd(anchor)}</b></div>
        <div class="kv"><span>Category adjustment (${esc(r.category ?? 'Uncategorised')})</span><b class="num">×${catMult.toFixed(3)}</b></div>
        <div class="kv"><span>Growth / age / breadth terms</span><b class="num">${Math.abs(r.value.log_terms) < 0.000001 ? 'tested, not kept (×1.000)' : `×${termMult.toFixed(3)}`}</b></div>
        <div class="kv"><span>Implied value</span><b class="num">${fmtFull(r.implied_value_usd)}</b></div>
        <div class="kv"><span>Multiple of TVL (${fmtUsd(r.tvl_usd)})</span><b class="num">×${r.value.multiple}</b></div>
        <div class="barrow" style="margin-top:12px"><span>80% band</span><span class="bar"><i style="left:0;width:100%;background:linear-gradient(90deg,#cfe0d2,var(--teal))"></i><i style="left:${bandAt}%;width:3px;background:var(--amber)"></i></span><span class="v num">${fmtUsd(r.value.band_low_usd)}–${fmtUsd(r.value.band_high_usd)}</span></div>
        <div style="font-size:12px;color:var(--muted)">Band from leave-one-out residuals on ${R.validation.comps_n} comps (10th–90th percentile). The amber tick is the point estimate.</div>
      </section>
      <section class="panel">
        <h4>Launch odds — ${r.odds_pct}%</h4>
        <div class="kv"><span>Category base rate (${r.odds.peers_live} of ${r.odds.peers_total} peers record a token)</span><b class="num">${r.odds.base_pct}%</b></div>
        ${driverBar('Scale (TVL)', r.odds.scale)}
        ${driverBar('Momentum (7d)', r.odds.momentum)}
        ${driverBar('Time w/o token', r.odds.age)}
        ${driverBar('Chain breadth', r.odds.breadth)}
        <div class="kv"><span>Expected value (implied × odds)</span><b class="num">${fmtUsd(r.expected_value_usd)}</b></div>
        <div class="kv"><span>Farm priority (momentum-adjusted)</span><b class="num">${fmtUsd(r.priority_usd)}</b></div>
        <div class="kv"><span>Verdict</span><span class="chip ${r.verdict}">${r.verdict}</span></div>
        <div style="font-size:12px;color:var(--muted)">Drivers are log-odds adjustments to the peer base rate. FARM needs priority ≥ $5M, odds ≥ 30% and 7d above −20%; SKIP is priority under $2M, odds under 20%, or a 30%+ weekly fall.</div>
      </section>
      <section class="panel wide">
        <h4>Costed farm plan — ${fmtFull(r.farm.capital_usd)} capital · ${fmtFull(r.farm.sunk_usd)} sunk gas · ${r.farm.active_minutes} active minutes · ${r.farm.hold_days}-day hold</h4>
        <ol class="steps">${steps.map((s) => `<li>${esc(s.text)}<span class="meta"><b>Cost:</b> ${esc(s.cost)} · <b>Time:</b> ${esc(s.time)}</span></li>`).join('')}</ol>
        <div class="kv"><span>Expected value per $1 of sunk cost</span><b class="num">×${evMultiple.toLocaleString('en-US')}</b></div>
        <div style="font-size:12px;color:var(--muted)">Capital is committed, not spent, and returns on exit; sunk cost is gas and fees only. Expected value is the protocol-level figure weighted by odds, not a promised payout.</div>
      </section>
      <section class="panel">
        <h4>Category comps</h4>
        ${cat ? `<div class="kv"><span>Live comps priced</span><b class="num">${cat.comps_n}</b></div>
        <div class="kv"><span>Median market-cap / TVL</span><b class="num">${cat.median_ratio === null ? '—' : `×${cat.median_ratio}`}</b></div>
        <div class="kv"><span>Fitted category adjustment</span><b class="num">×${cat.effect_mult}</b></div>
        <div class="kv"><span>Peer launch base rate</span><b class="num">${cat.base_odds_pct}% (${cat.peers_live}/${cat.peers_total})</b></div>` : '<p>No comp record for this category.</p>'}
      </section>
      <section class="panel">
        <h4>Risks</h4>
        <ul class="risks">${r.risks.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      </section>
    </div>
    <div class="recompute">Page recomputation: implied <span class="ok">${rec.impliedOk ? 'exact' : 'MISMATCH'}</span> (${fmtFull(rec.implied)}) ·
    odds ${rec.oddsPct.toFixed(1)}% vs stored ${r.odds_pct}% (Δ${rec.oddsDev.toFixed(2)}pp from rounded base) ·
    expected value <span class="ok">${rec.expectedOk ? 'exact' : 'MISMATCH'}</span> · priority <span class="ok">${rec.priorityOk ? 'exact' : 'MISMATCH'}</span>.</div>
  </div>`;
}

function openDetail(slug, push) {
  const row = bySlug.get(slug);
  if (!row) return;
  dialog.innerHTML = detailHtml(row);
  if (!dialog.open) dialog.showModal();
  document.getElementById('dclose').addEventListener('click', () => closeDetail());
  if (push) {
    state.p = slug;
    writeState(state, false);
  }
}

function closeDetail() {
  if (dialog.open) dialog.close();
  if (state.p) {
    state.p = '';
    writeState(state, true);
  }
}
dialog.addEventListener('click', (e) => {
  const rect = dialog.getBoundingClientRect();
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) closeDetail();
});
dialog.addEventListener('cancel', () => {
  state.p = '';
  writeState(state, true);
});

// ---------------------------------------------------------------- live + method

function liveHtml() {
  return `
  <section class="liveview">
    <h3>Already launched — set aside, never ranked</h3>
    <p style="color:var(--ink-soft);max-width:820px">These protocols record a token that already trades, so the market has priced them and the radar does not rank them as pre-token. They are the comps the board's values are fitted from. Shown by market cap, exchanges excluded.</p>
    <table class="data"><thead><tr><th>#</th><th>Protocol</th><th>Category</th><th class="r">Market cap</th><th class="r">TVL</th><th class="r">Mcap / TVL</th><th class="r">7d</th></tr></thead>
    <tbody>${R.live.map((l, i) => `<tr><td class="num">${i + 1}</td><td><b>${esc(l.name)}</b><br><span style="color:var(--muted);font-size:12px">${esc(l.chains.slice(0, 3).join(', '))}${l.chains.length > 3 ? ` +${l.chains.length - 3}` : ''}</span></td><td>${esc(l.category ?? 'Uncategorised')}</td><td class="r num">${fmtUsd(l.mcap_usd)}</td><td class="r num">${fmtUsd(l.tvl_usd)}</td><td class="r num">${l.ratio === null ? '—' : `×${l.ratio}`}</td><td class="r">${growthHtml(l.change_7d)}</td></tr>`).join('')}</tbody></table>
  </section>`;
}

function methodHtml() {
  const v = R.validation;
  const cover = R.rows.filter((r) => r.watchlist).length;
  const bridges = R.rows.filter((r) => !r.watchlist && (r.category === 'Bridge' || r.category === 'Cross Chain Bridge')).length;
  return `
  <section class="method">
    <h3>How the value is fitted — and blind-tested</h3>
    <p>The board prices a launch that does not exist yet from launches that do. The comps are the snapshot's
    <b>${v.comps_n} live-token protocols</b> with a recorded market cap (exchanges set aside: their TVL and caps are not comparable).
    Seven candidate models were fitted to log market cap and each was scored by <b>leave-one-out cross-validation</b>:
    every comp predicted by a model fitted without it. The program keeps the best held-out performer, preferring the
    simpler form within 0.003 mean log error. No protocol name is ever special-cased.</p>
    <div class="formula">kept model (${esc(v.selected_id)}): ${esc(v.selected_label)}<br>
    log(implied) = ${v.intercept} + ${v.tvl_elasticity} × log(TVL) + category adjustment<br>
    category adjustment = shrunk median residual per category (weight n/(n+5), clamped ±1.2 log)<br>
    implied = round(exp(log parts)) — the page re-adds the stored parts exactly</div>
    <table class="data"><thead><tr><th>Candidate model</th><th class="r">LOO median |log err|</th><th class="r">LOO mean |log err|</th><th class="r">Typical miss</th><th></th></tr></thead>
    <tbody>${v.candidates.map((c) => `<tr class="${c.kept ? 'kept' : ''}"><td>${esc(c.label)}</td><td class="r num">${c.loo_median_abs_log}</td><td class="r num">${c.loo_mean_abs_log}</td><td class="r num">×${Math.exp(c.loo_median_abs_log).toFixed(2)}</td><td>${c.kept ? '← kept' : ''}</td></tr>`).join('')}</tbody></table>
    <p>Growth, age and chain breadth were tested as value terms and <b>rejected out of sample</b>: each made held-out error worse.
    A flat TVL multiple (the first candidate) misses by ×${Math.exp(v.candidates[0].loo_median_abs_log).toFixed(2)} typically; the kept fit misses by ×${v.typical_factor}.
    The rejected terms are not wasted — they drive the launch-odds estimate below, where the peer record says they belong.</p>
    <div class="statgrid">
      <div class="panel"><div class="big num">×${v.typical_factor}</div><div class="lab">Median LOO miss</div><div>median |log error| ${v.loo_median_abs_log} on ${v.comps_n} comps</div></div>
      <div class="panel"><div class="big num">${v.within_2x_pct}% / ${v.within_3x_pct}% / ${v.within_5x_pct}%</div><div class="lab">Held-out coverage</div><div>share of comps predicted within ×2 / ×3 / ×5</div></div>
      <div class="panel"><div class="big num">${v.bias_median_log}</div><div class="lab">Median signed bias (log)</div><div>near zero: no systematic over- or under-pricing</div></div>
      <div class="panel"><div class="big num">×${v.band_low_factor} – ×${v.band_high_factor}</div><div class="lab">80% band factors</div><div>10th–90th percentile of LOO residuals, applied per row</div></div>
    </div>
    <h3>Launch odds from the peer record</h3>
    <p>Odds start from the category's own record: the share of its protocols in this snapshot that record a token,
    shrunk toward the global share with a pseudo-count of 8 so small categories cannot shout. Scale, seven-day momentum,
    time tracked without a token (young protocols and four-year holdouts both score lower), and chain breadth then adjust
    the base in log-odds, each clamped. The result is an estimate with visible drivers on every row — a peer-record
    argument, not a prediction that a token is issued or when.</p>
    <h3>Verdicts and costed plans</h3>
    <p>Expected value is implied value × odds. Farm priority adjusts it for momentum (×0.3 to ×1.5 on clamped seven-day growth),
    so a protocol bleeding TVL sinks even with a large headline value. <b>FARM</b>: priority at least $5M, odds at least 30%,
    seven-day change above −20%. <b>SKIP</b>: priority under $2M, odds under 20%, or a fall of 30% or more in a week.
    Everything else is <b>WATCH</b>. Each plan commits capital by TVL tier ($60–$250), prices gas by the starting chain
    (Ethereum highest, Solana and L2s lowest), repeats one qualifying action weekly, and holds 30–60 days by protocol age.
    Sunk cost is gas only; capital returns on exit. Lanes on this board: FARM ${R.lanes.farm}, WATCH ${R.lanes.watch}, SKIP ${R.lanes.skip}.</p>
    <h3>Who ranks, and who never does</h3>
    <p>The watchlist's rule is applied at any size: no token recorded, and not a wrapped, staked or bridged product of a
    token that already trades (no Canonical Bridge, Liquid Staking, Liquid Restaking, Restaked BTC or CEX category, no
    version marker, no wrapped/staked/staking name, no exchange prefix). Below the $${(R.floor_usd / 1e6).toFixed(0)}M floor,
    independent bridges rank too — a bridge can launch its own token — but wrapped-asset bridges never do.
    This board holds <b>${R.board_size} rows: ${cover}/${R.watchlist_size} watchlist</b>, ${R.early_size} early finds including ${bridges} below-floor bridges.
    “Records no token” is DefiLlama's record, not proof: a ranked protocol may still have a token its record does not carry.</p>
    <h3>Category comps and adjustments</h3>
    <table class="data"><thead><tr><th>Category</th><th class="r">Comps</th><th class="r">Median mcap/TVL</th><th class="r">Fitted adjustment</th><th class="r">Peers with token</th><th class="r">Base odds</th></tr></thead>
    <tbody>${R.categories.map((c) => `<tr><td>${esc(c.category)}</td><td class="r num">${c.comps_n}</td><td class="r num">${c.median_ratio === null ? '—' : `×${c.median_ratio}`}</td><td class="r num">×${c.effect_mult}</td><td class="r num">${c.peers_live}/${c.peers_total}</td><td class="r num">${c.base_odds_pct}%</td></tr>`).join('')}</tbody></table>
    <div class="caveat"><b>Read the board as ranges, not prices.</b> The model typically misses a comp's market cap by a factor of
    ×${v.typical_factor} out of sample, so every implied value carries its 80% band and the ranking is a claim about relative
    worth under one stated model — this entry's claim, never make.fun's. Odds say what peers did, not what a protocol will do.</div>
  </section>`;
}

// ---------------------------------------------------------------- render + events

let firstRender = true;

function render() {
  const main = state.tab === 'live' ? liveHtml() : state.tab === 'method' ? methodHtml() : boardHtml();
  app.innerHTML = `<div class="wrap">${headerHtml()}${main}
    <footer class="foot">Token Launch Radar · model ${esc(R.model_version)} · snapshot ${esc(R.as_of)} · ${R.board_size} pre-token protocols ranked, ${R.live_size} live tokens set aside.
    Implied values are this entry's claim under the stated model. “Records no token” is DefiLlama's record, not proof a token does not exist.</footer></div>`;
  app.setAttribute('aria-busy', 'false');
  bind();
  if (state.p && bySlug.has(state.p)) openDetail(state.p, false);
  else if (dialog.open) dialog.close();
  firstRender = false;
}

function bind() {
  document.querySelectorAll('.lane').forEach((el) => el.addEventListener('click', () => {
    state.lane = el.dataset.lane;
    state.tab = 'board';
    state.show = 40;
    writeState(state, false);
    render();
  }));
  document.querySelectorAll('.tab').forEach((el) => el.addEventListener('click', () => {
    state.tab = el.dataset.tab;
    writeState(state, false);
    render();
  }));
  const form = document.getElementById('controls');
  if (form) {
    form.addEventListener('submit', (e) => e.preventDefault());
    const onChange = () => {
      state.q = document.getElementById('f-q').value;
      state.cat = document.getElementById('f-cat').value;
      state.chain = document.getElementById('f-chain').value;
      state.min = document.getElementById('f-min').value;
      state.sort = document.getElementById('f-sort').value;
      state.watch = document.getElementById('f-watch').checked ? '1' : '0';
      state.show = 40;
      writeState(state, true);
      render();
      const q = document.getElementById('f-q');
      if (document.activeElement?.id === 'f-q' || state.q) {
        q.focus();
        q.setSelectionRange(q.value.length, q.value.length);
      }
    };
    form.querySelectorAll('input, select').forEach((el) => el.addEventListener('input', onChange));
  }
  document.querySelectorAll('[data-open]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-pin]')) return;
      openDetail(el.dataset.open, true);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openDetail(el.dataset.open, true);
      }
    });
  });
  document.querySelectorAll('[data-pin]').forEach((el) => el.addEventListener('click', (e) => {
    e.stopPropagation();
    const slug = el.dataset.pin;
    if (state.pins.includes(slug)) state.pins = state.pins.filter((s) => s !== slug);
    else state.pins = [...state.pins, slug].slice(-3);
    writeState(state, true);
    render();
  }));
  document.querySelectorAll('[data-unpin]').forEach((el) => el.addEventListener('click', () => {
    state.pins = state.pins.filter((s) => s !== el.dataset.unpin);
    writeState(state, true);
    render();
  }));
  const more = document.getElementById('more');
  if (more) more.addEventListener('click', () => {
    state.show += 40;
    writeState(state, true);
    render();
  });
}

window.addEventListener('hashchange', () => {
  state = readState();
  render();
});

render();
