# Instructions for coding agents

Read [CLAUDE.md](CLAUDE.md) first: it is the project guide for every agent, not
only Claude. Next.js work also needs `apps/web/AGENTS.md`, if it is present.

**Before adding, changing or deleting a test, read
[docs/testing.md](docs/testing.md).** In short:

- Name the scenario, bug or module contract the test stands behind. If there is
  none, ask, or write no test.
- Never skip, delete or weaken a test, or edit the test rules, to get your change
  through. Never add the `test-policy` label.

**Document custom features in this fork.** Update [docs/custom-features.md](docs/custom-features.md)
alongside user-facing changes. Register new screens in `scripts/screenshots/shots.ts`
and cite the local guide under "Documentation impact" on any PR.
Keep the “What changed in this fork” summary in README.md current.

**Keep contributions in this fork by default.** Target `bross84/printbench` for
PRs. Only contact upstream, open an upstream PR or work in a separate upstream
repository when the owner explicitly requests it. This also applies to releases.

**Branch names for new work are `<type>/<slug>`** (`fix/...`, `feat/...`, `chore/...`, `docs/...`,
`refactor/...`, `test/...`, `ci/...`, `perf/...`, `build/...`), lowercase and
hyphenated. Branch from the customized `main` and target `origin/main` in this fork.
Keep `main` named as is. See [upstream updates](docs/custom-features.md#updating-from-upstream).

**Don't run tests after every small edit.** Implement a whole unit of work (a
screen, a feature slice) first, then test it in a loop: run the tests for what
changed, fix every failure, re-run only the failing files. Run whole suites
(`npm test`, `npm run check`) once, at the end. See "Test cadence" in CLAUDE.md.
