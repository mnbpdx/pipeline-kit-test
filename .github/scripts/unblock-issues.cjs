// Sweep for .github/workflows/unblock-issues.yml: drop `blocked` from open
// issues once every `Blocked by #N` line in the body points at a closed issue
// or PR. Idempotent — safe to run on every trigger.
// Tests: node --test .github/scripts/unblock-issues.test.cjs

const STRICT = /^Blocked by #(\d+)\s*$/;
// Any line that reads as a blocker line (bullets/bold/case tolerated). If it
// isn't STRICT, a human wrote a condition we can't evaluate — leave the issue.
const LOOSE = /^[^a-z0-9]*blocked\s+by\b/i;

// Pure: body → { blockers: number[], skip: string | null }.
function parseBlockers(body) {
  const blockers = [];
  for (const line of (body || '').split('\n')) {
    const strict = STRICT.exec(line);
    if (strict) {
      const n = Number(strict[1]);
      if (!blockers.includes(n)) blockers.push(n);
    } else if (LOOSE.test(line)) {
      return { blockers: [], skip: `human-managed line: ${line.trim()}` };
    }
  }
  return { blockers, skip: blockers.length ? null : 'no `Blocked by #N` lines' };
}

async function sweep({ github, context, core }) {
  const { owner, repo } = context.repo;
  const issues = await github.paginate(github.rest.issues.listForRepo, {
    owner, repo, state: 'open', labels: 'blocked', per_page: 100,
  });

  const closed = new Map();
  async function isClosed(n) {
    if (!closed.has(n)) {
      try {
        // The issues endpoint also returns PRs; a merged PR is `closed`.
        const { data } = await github.rest.issues.get({ owner, repo, issue_number: n });
        closed.set(n, data.state === 'closed');
      } catch (e) {
        if (e.status !== 404 && e.status !== 410) throw e;
        core.warning(`#${n} not found (${e.status}); treating it as open`);
        closed.set(n, false);
      }
    }
    return closed.get(n);
  }

  let failed = 0;
  for (const issue of issues) {
    if (issue.pull_request) continue;
    const { blockers, skip } = parseBlockers(issue.body);
    if (skip) {
      core.info(`#${issue.number}: skipped (${skip})`);
      continue;
    }
    try {
      const open = [];
      for (const n of blockers) if (!(await isClosed(n))) open.push(n);
      const refs = (ns) => ns.map((n) => `#${n}`).join(', ');
      if (open.length) {
        core.info(`#${issue.number}: still blocked by ${refs(open)}`);
        continue;
      }
      // Remove first: a 404 means another run (or a human) got here first, so
      // only one run ever posts the comment.
      try {
        await github.rest.issues.removeLabel({ owner, repo, issue_number: issue.number, name: 'blocked' });
      } catch (e) {
        if (e.status !== 404) throw e;
        core.info(`#${issue.number}: label already gone`);
        continue;
      }
      await github.rest.issues.createComment({
        owner, repo, issue_number: issue.number, body: `Unblocked — ${refs(blockers)} closed.`,
      });
      core.info(`#${issue.number}: unblocked (${refs(blockers)} closed)`);
    } catch (e) {
      failed++;
      core.error(`#${issue.number}: ${e.message}`);
    }
  }
  if (failed) core.setFailed(`${failed} issue(s) failed; see log`);
}

module.exports = { parseBlockers, sweep };
