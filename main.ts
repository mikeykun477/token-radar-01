// Token Radar r6 — program entry (Node 22, standard library only).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>), fits
// the value model in lib/model.ts on the snapshot's live-token comps, validates
// it in lib/validation.ts (per-category leave-one-out, walk-forward, category
// placebo, odds calibration, bootstrap bands), ranks every tokenless protocol
// that passes the wrapped-asset screen, and writes:
//   board.json    the ranked board (rows, ranks 1..n by implied value)
//   data.js       the dashboard's dataset, from the same board
//   dashboard/    this repository's static page, copied
//   screenshots/  this repository's three renders, copied
//   dossier.json  built with vendor/makefun-board.ts, last, so the scorer's
//                 rebuild from the same /output matches byte for byte
//
// The run is deterministic — no clock, no randomness, no network — so two runs
// over the same snapshot write identical bytes. Stdout prints the fitted weights
// and the leave-one-out validation the dashboard states, so the two can be
// checked against each other.
//
// Local run:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoDir = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's caps: the text cap shapes the dossier bytes, the rest only refuse. */
const CAPS = {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
  dossier_max_bytes: 1_572_864,
};
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function fail(message: string, code = 1): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

/** `--name value` or `--name=value` out of argv, else the fallback. */
function argOf(name: string, fallback: string): string {
  const flag = `--${name}`;
  const at = process.argv.indexOf(flag);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const joined = process.argv.find((a) => a.startsWith(`${flag}=`));
  return joined === undefined ? fallback : joined.slice(flag.length + 1);
}

/** Copy one directory's regular files (dotfiles skipped) into `to`, sorted. */
function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const inputArg = argOf('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
}
const outDir = argOf('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model wrote a board the gate refuses: ${issue}`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

const dashFiles = copyDir(join(repoDir, 'dashboard'), join(outDir, 'dashboard'));
if (!dashFiles.includes('index.html')) fail('dashboard/ holds no index.html');

const shots = copyDir(join(repoDir, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3) {
  fail(`screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3 — the board, a detail view and a filtered view`);
}
/** A PNG's pixel size from its IHDR chunk, or null when the file is not a PNG. */
function pngSize(path: string): { width: number; height: number } | null {
  const head = readFileSync(path).subarray(0, 24);
  const magic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (head.length < 24 || !magic.every((b, i) => head[i] === b)) return null;
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

for (const name of shots) {
  if (!IMAGE_NAME.test(name)) fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
  const size = statSync(join(repoDir, 'screenshots', name)).size;
  if (size > CAPS.screenshots.max_bytes) fail(`screenshots/${name} is ${size} bytes, over the ${CAPS.screenshots.max_bytes} a screenshot may hold`);
  const dims = pngSize(join(repoDir, 'screenshots', name));
  if (dims !== null) {
    const long = Math.max(dims.width, dims.height);
    const short = Math.min(dims.width, dims.height);
    if (long > 1440 || short < 800) fail(`screenshots/${name} is ${dims.width}x${dims.height}: the gate allows a long side of at most 1440 and a short side of at least 800`);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
const dossier = buildDossier(outDir, CAPS);
if (dossier.length > CAPS.dossier_max_bytes) {
  fail(`the dossier is ${dossier.length} bytes, over the 1.5 MiB the gate allows: shrink a screenshot`);
}
writeFileSync(join(outDir, 'dossier.json'), dossier);

const v = radar.validation;
const s = radar.screening;
const panel = radar.validation_panel;
const wf = panel.walk_forward;
const pl = panel.placebo;
const cal = panel.calibration;
const boot = panel.bootstrap;
const tightest = [...panel.loo_by_category].filter((c) => c.n >= 3).sort((a, b) => a.median_abs_log - b.median_abs_log)[0]!;
process.stdout.write(
  `token radar: screened ${s.screened} protocols: ${radar.board_size} ranked pre-token, ${s.launched} already launched, ` +
    `${s.wrapped_asset} wrapped-asset, ${s.canonical_bridge} canonical-bridge, ${s.cex_reserves} CEX reserves set aside; watchlist ${radar.watchlist_covered}/${radar.watchlist_size}\n` +
    `token radar: model ${radar.model_version}: log(implied) = ${v.intercept} + ${v.tvl_elasticity}·log(TVL) ` +
    `${v.growth_coef >= 0 ? '+' : '−'} ${Math.abs(v.growth_coef)}·growth7d ${v.age_coef >= 0 ? '+' : '−'} ${Math.abs(v.age_coef)}·yearsTracked + category ` +
    `(growth/age fitted ${v.growth_coef_raw}/${v.age_coef_raw}, shrunk ×${v.term_shrink})\n` +
    `token radar: leave-one-out on ${v.comps_n} comps: median |log error| ${v.loo_median_abs_log} (typical miss ×${v.typical_factor}), ` +
    `mean ${v.loo_mean_abs_log}, within ×2 ${v.within_2x_pct}%, ×3 ${v.within_3x_pct}%, ×5 ${v.within_5x_pct}%; ` +
    `term contributions (median log): growth ${v.growth_contribution}, age ${v.age_contribution}, category ${v.category_contribution}, breadth ${v.breadth_contribution}\n` +
    `token radar: validation panel: tightest category ${tightest.category} median ${tightest.median_abs_log} (n=${tightest.n}); ` +
    `walk-forward (fit ${wf.train_n} older comps, test ${wf.test_n} from ${wf.split_listed_at}): median ${wf.median_abs_log} (×${wf.typical_factor}), within ×3 ${wf.within_3x_pct}%; ` +
    `placebo ${pl.permutations} shuffles: real median ${pl.real_median_abs_log} vs shuffled mean ${pl.placebo_mean_median_abs_log} (lift ${pl.lift_log} log, ${pl.permutations_worse_pct}% worse; mean lift ${pl.lift_mean_log}); ` +
    `odds calibration LOO deciles on ${cal.n}: Brier ${cal.brier} vs base-rate ${cal.brier_base_rate}, mean predicted ${cal.mean_predicted_pct}% vs realised ${cal.realised_pct}%; ` +
    `bootstrap ${boot.resamples} resamples (seed ${boot.seed}): median P10–P90 width ×${boot.median_band_width_factor}, median SE ${boot.median_se_log} log\n` +
    `token radar: lanes FARM ${radar.lanes.farm} (farmable), WATCH ${radar.lanes.watch}, SKIP ${radar.lanes.skip}; total implied $${radar.total_implied_usd}, total expected $${radar.total_expected_usd}\n` +
    board.slice(0, 5).map((r) => `token radar: #${r.rank} ${r.name} implied $${r.implied_value_usd} (P10–P90 $${r.value.p10_usd}–$${r.value.p90_usd}) odds ${r.odds_pct}% ${r.verdict}\n`).join('') +
    `token radar: wrote ${join(outDir, 'board.json')}, ${join(outDir, 'data.js')}, ${join(outDir, 'dashboard')} (${dashFiles.length} files), ${join(outDir, 'screenshots')} (${shots.length} images) and ${join(outDir, 'dossier.json')}\n`,
);
