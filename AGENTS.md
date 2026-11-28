> Keep additions to this file concise. Settings live in `.pipeline.yml`.

# Workflow

Pipeline: `unplanned -> planned -> PR open -> merged -> released`. Skills come from the `pipeline` plugin (`/pipeline:backlog`, `implement`, `ship`, `test`, `release`).

## Branches

- `main`: production. `dev`: integration and the GitHub default branch. Never push to either directly.
- Work happens on a feature branch (cloud sessions use their `claude/*` branch in place). PRs always use `--base dev`.
- Bring `dev` into a feature branch with `git merge origin/dev`. Never rebase and force-push.

## Rules

- CI (the `verify` commands in `.pipeline.yml`) must be green before merge. It is a soft gate, so `/ship`, `/test` and `/release` check it themselves.
- Track work in GitHub issues; keep issue text short. Write PR and issue refs in chat as markdown links.
- `Closes #N` in the PR body. Never put `Closes` for the kill-switch issue in a PR.
- Update docs in the same PR when behavior changes.
- Cloud sessions can block GitHub GraphQL: use `gh api` REST or the GitHub MCP tools instead of `gh pr` / `gh issue`.

## Labels

| Label | Meaning |
|---|---|
| `planned` | Ready to build. |
| `in-progress` | Claimed by an agent. `/implement` adds it first; `/ship` frees claims with no PR after 24h. |
| `human` | Waiting on a person. Question in the latest comment, to-dos as a checklist in the body. Only an explicit word from the owner removes it, never an agent's judgment. |
| `blocked` | Put each blocker on its own `Blocked by #N` line at the top of the body. `unblock-issues.yml` removes it when all are closed. |
| `epic`, `icebox` | Parent trackers and opted-out work. |
| `mobile`, `review-before-merge` | Never auto-merged. |

**Skip labels.** Agents skip issues labeled `icebox`, `epic`, `blocked`, `human` or `in-progress` (and `/backlog` also skips `planned`).

**Bugs need a repro or a sure fix.** Fix a bug only after reproducing it, or when the cause is certain from the code (say why in the PR). Otherwise label it `icebox` and comment what was tried.

## High-trust files

`.github/workflows/release.yml` (has write access to tags and releases), other workflows, `.pipeline.yml` and this file change only with the owner's explicit OK.

## Risk tiers and auto-merge

`risk.yml` labels every PR `risk:low` or `risk:high` from `.pipeline.yml` (`risk.*` globs and size limits; `.github/**`, `.claude/**`, `.pipeline.yml` and this file are always high). It only escalates and fails if the label is lowered.

`/ship` merges a PR on its own only when it is `risk:low`, not a draft, not `mobile`, `human` or `review-before-merge`, every check is green, and it has soaked `soak_hours`. A new push or an undraft restarts the clock; converting to a draft holds it, closing cancels. `risk:high` PRs get one `<!-- decision-card -->` comment and wait for a person. Agents never merge `risk:high`.

**Tuning:** "should have checked with me" -> add the narrowest glob to `risk.high`. "Didn't need to ask" -> add a `risk.low` carve-out. Both are changes to `.pipeline.yml`, which is itself `risk:high`.

**Kill switch.** Any open issue or PR labeled `autonomy-paused` pauses every autonomous action. `bin/autonomy-paused` prints `running` or `paused`; treat anything but `running` as paused. The issue number is `kill_switch_issue` in `.pipeline.yml`; keep it open.

## Before opening a PR

1. Run the `verify` commands from `.pipeline.yml`; paste the tail into Testing.
2. Run `/code-review` in fresh context; fix confirmed findings and list what was fixed or skipped.
3. Run `node .github/scripts/risk-tier.cjs` to see the tier. Fill Risk and How to revert. Use `.github/pull_request_template.md` with `--body-file`.
4. If the diff matches `ui_globs` and `preview` is not `none`: screenshot each affected screen from the PR's preview, post the images as `[label](url)` links in a PR comment (not the description), then re-read the raw comment to check no link got wrapped in backticks. If impossible, open a draft, say why, and label it `human`.
