# A release starts from a merged pull request and waits for an approval

`npm run release` opens a pull request with the new version and its notes in `CHANGELOG.md`. A person edits the notes there. When the pull request enters `main`, the release workflow sees a version without a tag. It builds and tests the four packages, checks that CI passed on the same commit, and waits. A person approves in the `release` environment of GitHub. Then the workflow creates the tag, the GitHub release and the npm version, and installs the public version on Linux and macOS.

npm trusts the workflow (trusted publishing), so the repository keeps no npm token.

## Alternatives

- **A person pushes a tag**: the tag exists before the tests. A failure leaves a tag without a release.
- **Publish on every merge**: a published npm version cannot be replaced. The approval is the last check.
- **release-please or semantic-release**: a new dependency or action with write access. The script has about 100 lines and no dependency.

## Consequences

- The workflow stops if the `release` environment has no required reviewer.
- npm accepts a trusted publisher only for a package that exists. A person publishes the first version by hand.
- `retry.yml` runs a job again only when GitHub had no computer for it. A job that ran and failed stays failed.
