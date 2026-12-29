# A release starts from a merged pull request and waits for an approval

`npm run release` opens a pull request with the new version and its notes in `CHANGELOG.md`. A person edits the notes there. When the pull request enters `main`, the release workflow sees a version without a tag. It builds and tests the four packages, checks that CI passed on the same commit, and waits. A person approves in the `release` environment of GitHub. Then the workflow creates the tag, the GitHub release and the npm version, and installs the public version on Linux and macOS.

npm trusts the workflow only from that environment (trusted publishing). So the repository keeps no npm token, and a workflow of another branch cannot publish.

## Alternatives

- **A person pushes a tag**: the tag exists before the tests. A failure leaves a tag without a release.
- **Publish on every merge**: a published npm version cannot be replaced. The approval is the last check.
- **release-please or semantic-release**: a new dependency or action with write access. The script has about 100 lines and no dependency.

## Consequences

- The `release` environment needs a required reviewer and accepts only `main`. The workflow checks the reviewer, and stops without one. It does not check the branch rule.
- A release that stopped in the middle: run the failed jobs again, and approve again. What is public already is skipped.
- A version that was refused, or that needs a fix: merge the fix and run `npm run release` again. It takes a new number, and its notes replace the ones that never became a release.
- Approve or refuse a release that waits before you run `npm run release` again. The new notes replace the ones of a version without a tag.
- Do not merge a change of `.github/workflows` while a release waits. GitHub then refuses the tag, and the version needs a new number.
- npm accepts a trusted publisher only for a package that exists. A person publishes the first version by hand.
- A pull request builds and tests the packages only on Linux, because macOS runners are scarce and it waited for hours. A release tests the four systems before the approval, so a macOS error appears there, and needs a new version. For a change that can break macOS, run the Release workflow by hand on the branch first: `gh workflow run release.yml --ref <branch>`. It publishes nothing.
- `retry.yml` runs a job again only when GitHub had no computer for it. A job that ran and failed stays failed.
