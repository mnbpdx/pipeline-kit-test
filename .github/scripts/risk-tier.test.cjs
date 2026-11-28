// node --test .github/scripts/risk-tier.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { classify, decide, run, globToRegExp } = require('./risk-tier.cjs');

const rules = {
  high: ['package.json', '**/migrations/**'],
  server: ['api/**', 'lib/**'],
  low: ['lib/format/**'],
  max_lines: 200,
  max_files: 15,
};
const f = (filename, changes = 1, extra = {}) => ({ filename, additions: changes, deletions: 0, ...extra });
const tier = (files) => classify(files, rules);

test('empty file list is low', () => assert.equal(tier([]), 'low'));

test('plain app and docs paths are low', () => {
  for (const p of ['src/ui/button.tsx', 'README.md', 'docs/guide.md', 'public/icon.png']) assert.equal(tier([f(p)]), 'low', p);
});

test('server globs are high', () => {
  for (const p of ['api/users.ts', 'lib/db.ts', 'lib/deep/x.ts']) assert.equal(tier([f(p)]), 'high', p);
});

test('a low carve-out lifts server paths but never high ones', () => {
  assert.equal(tier([f('lib/format/date.ts')]), 'low');
  assert.equal(tier([f('lib/db.ts'), f('lib/format/date.ts')]), 'high');
  assert.equal(classify([f('lib/format/migrations/x.sql')], rules), 'high');
});

test('config high globs and built-ins are high', () => {
  for (const p of ['package.json', 'db/migrations/0001.sql', 'migrations/0001.sql', '.github/workflows/ci.yml', '.claude/settings.json',
    '.pipeline.yml', 'AGENTS.md', '.claude-plugin/marketplace.json', 'PIPELINE_VERSION']) {
    assert.equal(tier([f(p)]), 'high', p);
  }
});

test('near-misses stay low', () => {
  assert.equal(tier([f('docs/package.json.md')]), 'low');
  assert.equal(tier([f('src/api-client.ts')]), 'low');
  assert.equal(tier([f('AGENTS.md.bak')]), 'low');
});

test('renames are checked at both ends', () => {
  assert.equal(tier([f('src/x.ts', 1, { previous_filename: 'lib/x.ts' })]), 'high');
});

test('size thresholds', () => {
  assert.equal(tier([f('src/a.ts', 200)]), 'low');
  assert.equal(tier([f('src/a.ts', 201)]), 'high');
  assert.equal(tier(Array.from({ length: 15 }, (_, i) => f(`src/${i}.ts`))), 'low');
  assert.equal(tier(Array.from({ length: 16 }, (_, i) => f(`src/${i}.ts`))), 'high');
});

test('thresholds come from the config', () => {
  assert.equal(classify([f('src/a.ts', 50)], { max_lines: 10 }), 'high');
});

test('glob semantics', () => {
  assert.ok(globToRegExp('**/migrations/**').test('migrations/a.sql'));
  assert.ok(globToRegExp('**/*.css').test('a.css'));
  assert.ok(globToRegExp('**/*.css').test('x/y/a.css'));
  assert.ok(!globToRegExp('lib/*').test('lib/a/b.ts'));
  assert.ok(globToRegExp('lib/**').test('lib/a/b.ts'));
});

test('decide: new PR gets the computed tier', () => {
  assert.deepEqual(decide({ action: 'opened', current: null, computed: 'low' }), { target: 'low', fail: null });
  assert.deepEqual(decide({ action: 'opened', current: null, computed: 'high' }), { target: 'high', fail: null });
});

test('decide: tiers only escalate on push', () => {
  assert.equal(decide({ action: 'synchronize', current: 'high', computed: 'low' }).target, 'high');
  assert.equal(decide({ action: 'synchronize', current: 'low', computed: 'high' }).target, 'high');
});

test('decide: label events guard instead of overriding', () => {
  const d = decide({ action: 'labeled', current: 'low', computed: 'high' });
  assert.equal(d.target, 'low');
  assert.match(d.fail, /below the computed tier/);
  assert.equal(decide({ action: 'labeled', current: 'high', computed: 'low' }).fail, null);
});

test('decide: a labeled event with no risk label still sets one', () => {
  assert.equal(decide({ action: 'labeled', current: null, computed: 'high' }).target, 'high');
});

test('run labels the PR and fails on a manual downgrade', async () => {
  const calls = [];
  const github = {
    paginate: async (fn) => (fn === 'files' ? [f('lib/db.ts')] : [{ name: 'risk:low' }]),
    rest: {
      pulls: { listFiles: 'files' },
      issues: {
        listLabelsOnIssue: 'labels',
        removeLabel: async (a) => calls.push(['remove', a.name]),
        createLabel: async (a) => calls.push(['create', a.name]),
        addLabels: async (a) => calls.push(['add', a.labels[0]]),
      },
    },
  };
  const context = { repo: { owner: 'o', repo: 'r' }, payload: { action: 'labeled', pull_request: { number: 1 } } };
  let failed = null;
  await run({ github, context, core: { info() {}, setFailed: (m) => (failed = m) }, config: { risk: rules } });
  assert.match(failed, /below the computed tier/);
  assert.deepEqual(calls, []);
});
