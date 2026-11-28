// node --test .github/scripts/pipeline-config.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parse, load } = require('./pipeline-config.cjs');

test('scalars, nested maps and lists', () => {
  const c = parse(`
a: 1
b: "x # y"   # comment
c: true
v: 0.1.0
m:
  k: [a, "b c"]
  l:
    - one
    - "**/*.css"
  e: []
`);
  assert.deepEqual(c, { a: 1, b: 'x # y', c: true, v: '0.1.0', m: { k: ['a', 'b c'], l: ['one', '**/*.css'], e: [] } });
});

test('empty value is an empty string', () => {
  assert.deepEqual(parse('a: ""\nb:\n'), { a: '', b: '' });
});

test('bad indentation throws', () => {
  assert.throws(() => parse('a: 1\n   b: 2'));
});

test('the shipped .pipeline.yml parses with the fields the tools need', () => {
  const c = load(path.join(__dirname, '..', '..', '.pipeline.yml'));
  assert.equal(c.default_branch, 'dev');
  assert.ok(Array.isArray(c.risk.high) && c.risk.high.length > 0);
  assert.equal(c.risk.max_lines, 200);
  assert.equal(c.modules.discord_preview, false);
  assert.ok(fs.existsSync(path.join(__dirname, '..', '..', 'PIPELINE_VERSION')));
});
