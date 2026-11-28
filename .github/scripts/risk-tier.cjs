// Risk tier for .github/workflows/risk.yml: classify a PR's changed files as
// risk:low / risk:high from the globs in .pipeline.yml, label the PR, and fail if
// the label is below the computed tier. Tiers only escalate; a human can raise a
// label, never quietly lower one. /ship merges green risk:low PRs after the soak.
// Tests: node --test .github/scripts/risk-tier.test.cjs
// CLI:   node .github/scripts/risk-tier.cjs [base-ref]  (tier of HEAD vs origin/<default_branch>)

const { load } = require('./pipeline-config.cjs');

const TIERS = ['low', 'high'];

// Always high, whatever the config says: the pipeline's own rules and CI.
const BUILT_IN_HIGH = ['.github/**', '.claude/**', '.claude-plugin/**', '.pipeline.yml', 'AGENTS.md', 'PIPELINE_VERSION'];

// `**` crosses directories, `*` stays within one segment.
function globToRegExp(glob) {
  const src = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '\0')
    .replace(/\*\*/g, '\1')
    .replace(/\*/g, '[^/]*')
    .replace(/\0/g, '(?:.*/)?')
    .replace(/\1/g, '.*');
  return new RegExp(`^${src}$`);
}
const matcher = (globs) => {
  const res = (globs || []).map(globToRegExp);
  return (path) => res.some((re) => re.test(path));
};

// Pure: files [{ filename, previous_filename?, additions?, deletions? }] + rules → 'low' | 'high'.
// A rename is checked at both ends, so moving a file out of a guarded path still counts.
//   high   — touching it is high
//   server — high too, unless the path also matches `low` (a carve-out; never beats high)
function classify(files, rules = {}) {
  const { high = [], server = [], low = [], max_lines = 200, max_files = 15 } = rules;
  const isHigh = matcher([...BUILT_IN_HIGH, ...high]);
  const isServer = matcher(server);
  const isLow = matcher(low);
  const paths = files.flatMap((f) => (f.previous_filename ? [f.filename, f.previous_filename] : [f.filename]));
  const lines = files.reduce((n, f) => n + (f.additions || 0) + (f.deletions || 0), 0);
  const big = lines > max_lines || files.length > max_files;
  return big || paths.some((p) => isHigh(p) || (isServer(p) && !isLow(p))) ? 'high' : 'low';
}

const rank = (tier) => TIERS.indexOf(tier); // -1 for none

// Pure: what to do with the label, and whether the guard passes.
//   action  — the pull_request event action
//   current — highest risk tier already on the PR, or null
//   computed — classify() result
// Label events only guard, so a manual downgrade can't be silently overridden or
// quietly pass. Other events set the label to max(current, computed). A PR with no
// risk label always gets one: a label event can cancel the `opened` run mid-flight.
function decide({ action, current, computed }) {
  const labelEvent = (action === 'labeled' || action === 'unlabeled') && current !== null;
  const target = labelEvent ? current : TIERS[Math.max(rank(current), rank(computed))];
  const fail = rank(target) < rank(computed)
    ? `risk:${target ?? 'none'} is below the computed tier risk:${computed}. Relabel risk:${computed} (or higher), or split the PR.`
    : null;
  return { target, fail };
}

async function ensureLabel(github, owner, repo, name, spec) {
  try {
    await github.rest.issues.createLabel({ owner, repo, name, ...spec });
  } catch (e) {
    if (e.status !== 422) throw e; // already exists
  }
}

const LABELS = {
  low: { color: '0e8a16', description: 'Merged by /ship after the soak' },
  high: { color: 'b60205', description: 'Needs a human to merge' },
};

// `config` is read from the base branch checkout, never the PR, so a PR can't
// loosen its own rules.
async function run({ github, context, core, config = load() }) {
  const { owner, repo } = context.repo;
  const pr = context.payload.pull_request;
  const issue_number = pr.number;

  const [files, labels] = await Promise.all([
    github.paginate(github.rest.pulls.listFiles, { owner, repo, pull_number: issue_number, per_page: 100 }),
    github.paginate(github.rest.issues.listLabelsOnIssue, { owner, repo, issue_number, per_page: 100 }),
  ]);
  const computed = classify(files, config.risk);
  const present = labels.map((l) => l.name).filter((n) => n.startsWith('risk:'));
  const current = TIERS.filter((t) => present.includes(`risk:${t}`)).pop() ?? null;

  const { target, fail } = decide({ action: context.payload.action, current, computed });
  core.info(`computed risk:${computed}, current ${current ? `risk:${current}` : 'none'}, target ${target ? `risk:${target}` : 'none'}`);

  const name = `risk:${target}`;
  for (const stale of present) {
    if (stale !== name) await github.rest.issues.removeLabel({ owner, repo, issue_number, name: stale });
  }
  if (!present.includes(name)) {
    await ensureLabel(github, owner, repo, name, LABELS[target]);
    await github.rest.issues.addLabels({ owner, repo, issue_number, labels: [name] });
  }

  if (fail) core.setFailed(fail);
}

// CLI for agents before opening a PR: classify HEAD against the base locally.
function cli() {
  const { execFileSync } = require('node:child_process');
  const config = load();
  const baseRef = process.argv[2] || `origin/${config.default_branch}`;
  const base = execFileSync('git', ['merge-base', baseRef, 'HEAD'], { encoding: 'utf8' }).trim();
  // --no-renames lists both ends of a rename, which classify() would check anyway.
  const out = execFileSync('git', ['diff', '--numstat', '--no-renames', base, 'HEAD'], { encoding: 'utf8' });
  const files = out.split('\n').filter(Boolean).map((line) => {
    const [a, d, filename] = line.split('\t');
    return { filename, additions: Number(a) || 0, deletions: Number(d) || 0 };
  });
  return classify(files, config.risk);
}

if (require.main === module) {
  try {
    console.log(cli());
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}

module.exports = { classify, decide, run, globToRegExp };
