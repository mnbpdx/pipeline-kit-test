// node --test .github/scripts/unblock-issues.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseBlockers, sweep } = require('./unblock-issues.cjs');

test('one strict line', () => {
  assert.deepEqual(parseBlockers('Blocked by #784\nPart of #777\n\nBody.'), { blockers: [784], skip: null });
});

test('multiple lines, deduped, trailing whitespace', () => {
  const body = 'Blocked by #787\nBlocked by #786  \nBlocked by #788\t\nBlocked by #787\nPart of #777';
  assert.deepEqual(parseBlockers(body).blockers, [787, 786, 788]);
});

test('CRLF line endings', () => {
  assert.deepEqual(parseBlockers('Blocked by #780\r\nBlocked by #779\r\nPart of #777\r\n'), { blockers: [780, 779], skip: null });
});

test('prose after the number (#651) skips the whole issue', () => {
  const body = 'Blocked by #12\nBlocked by #655 — merged to `dev` but not yet released to `main`. Drop the label once it ships to production.';
  const r = parseBlockers(body);
  assert.deepEqual(r.blockers, []);
  assert.match(r.skip, /human-managed/);
});

test('non-standard blocker lines are human-managed too', () => {
  for (const line of ['- Blocked by #5', '**Blocked by #5**', 'blocked by #5', 'Blocked by #5, #6', 'Blocked by: #5', '  Blocked by #5']) {
    assert.match(parseBlockers(`Blocked by #1\n${line}`).skip, /human-managed/, line);
  }
});

test('no blocker lines skips', () => {
  for (const body of ['Just a description.\nNot blocked by anything.', '', null]) {
    assert.deepEqual(parseBlockers(body), { blockers: [], skip: 'no `Blocked by #N` lines' });
  }
});

test('#12 vs #123', () => {
  assert.deepEqual(parseBlockers('Blocked by #12').blockers, [12]);
  assert.deepEqual(parseBlockers('Blocked by #123').blockers, [123]);
});

test('sweep: unblocks only when every blocker is closed', async () => {
  const state = { 1: 'closed', 2: 'closed', 3: 'open', 9: 'closed' };
  const open = [
    { number: 10, body: 'Blocked by #1\nBlocked by #2' }, // → unblock
    { number: 11, body: 'Blocked by #1\nBlocked by #3' }, // #3 open
    { number: 12, body: 'Blocked by #9 — after release' }, // human-managed
    { number: 13, body: 'Blocked by #1', pull_request: {} }, // a PR, ignored
    { number: 14, body: 'Blocked by #9' }, // label already removed by someone else
    { number: 15, body: 'Blocked by #404' }, // missing blocker
  ];
  const calls = [];
  const err = (status) => Object.assign(new Error(String(status)), { status });
  const github = {
    paginate: async (fn, args) => {
      assert.equal(args.labels, 'blocked');
      assert.equal(args.state, 'open');
      return open;
    },
    rest: {
      issues: {
        listForRepo: () => {},
        get: async ({ issue_number }) => {
          if (!state[issue_number]) throw err(404);
          return { data: { state: state[issue_number] } };
        },
        removeLabel: async ({ issue_number, name }) => {
          calls.push(['removeLabel', issue_number, name]);
          if (issue_number === 14) throw err(404);
        },
        createComment: async ({ issue_number, body }) => calls.push(['comment', issue_number, body]),
      },
    },
  };
  const log = [];
  const core = { info: (m) => log.push(m), warning: (m) => log.push(m), error: (m) => log.push(m), setFailed: (m) => log.push(`FAILED ${m}`) };
  await sweep({ github, context: { repo: { owner: 'o', repo: 'r' } }, core });
  assert.deepEqual(calls, [
    ['removeLabel', 10, 'blocked'],
    ['comment', 10, 'Unblocked — #1, #2 closed.'],
    ['removeLabel', 14, 'blocked'],
  ]);
  assert.ok(!log.some((m) => m.startsWith('FAILED')));
});
