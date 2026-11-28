## Summary
- <1-3 bullets: what changed and why>

Closes #<N>

## Testing
<details><summary>verify (lint / build / test)</summary>

```
<tail of the verify output>
```

</details>

- `/code-review`: <what was fixed, what was skipped and why>
- Manual: <steps run, or "not run: docs only">
- Screenshots: <only if the diff touches `ui_globs` and a preview exists: "see comment" after posting `[label](url)` links in a PR comment. Otherwise "n/a">

## Risk
<The `risk:*` label is applied automatically from the changed files.>
<What could break. Does it touch migrations, auth, deletion, or CI/agent config?>
<`risk:low` PRs are merged by `/ship` after the soak unless held as a draft or closed.>

## How to revert
Revert the merge commit. <If it includes a migration: roll forward only, name the follow-up migration.>
