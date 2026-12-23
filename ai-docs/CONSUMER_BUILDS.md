# Consumer build release checks

## Scope

The checks can build a small Contact Center consumer with Webpack, Vite, Parcel, Rollup, and esbuild.
The consumer imports `@webex/cc-widgets` and `@webex/cc-ai-assistant`. A Chromium check loads each
build from a nested URL, checks the React exports, and imports `@webex/cc-widgets/wc` to check
custom element registration. The consumer does not start an SDK session.

The fixture has normal CSS, Sass, font, and image support. It does not have a wellness media loader
or a workaround for Webpack loader syntax. Tool versions and UI peers are fixed in
[`tooling/consumer-builds/fixture/package-lock.json`](../tooling/consumer-builds/fixture/package-lock.json).
The fixture pins `@momentum-ui/react-collaboration` to `26.197.0`, as used by both Contact Center
sample apps. A regression test checks that the fixture and its lockfile match those sample pins.
This version is below the `>=26.201.9` peer range declared by `@webex/cc-station-login`.
The fixture follows the existing Contact Center integration. It does not
confirm compatibility with every declared peer version. See Known regression below.
These checks cover this fixture and these tool versions. They do not confirm all consumer settings,
development servers, media playback, or CSP policies.

## Enable or disable a bundler

Edit [`tooling/consumer-builds/config.json`](../tooling/consumer-builds/config.json). Webpack, Vite,
Parcel, Rollup, and esbuild are enabled by default. Set a bundler's `enabled` flag to `false` to omit
it from PRs and releases:

```json
"rollup": {"enabled": false}
```

Use a boolean value. Keep all five entries. Unknown entries, missing flags, and an empty enabled list
fail configuration validation. At least one bundler must be enabled. The workflow has no separate
list of required bundlers. Disabled tools remain in the fixture lockfile.
Both workflow paths stop on configuration errors before writing a matrix output. A valid opt out
does not require changes to the tooling tests.

## Release sequence

1. `Deploy CD` finds the changed packages, synchronizes and increments versions, and builds production packages.
2. `prepare-release` packs all nine Contact Center packages. A manifest records each package name,
   version, and archive SHA-256. The candidate artifact also contains a Git patch of the package
   manifests changed by `package-tools`. The existing distributable cache holds the production build.
3. The consumer workflow installs those archives into a separate fixture for each enabled bundler.
   It checks archive hashes and package versions, builds the consumer, and checks browser startup.
   Each bundler runs in a separate job. A failure does not cancel the other bundler jobs.
4. `publish-npm` runs only after all enabled checks pass. It installs the checkout's dependencies,
   restores the production distributable cache, applies the prepared manifest patch, and verifies
   the candidate archives again. It repacks the restored workspaces into a separate temporary
   directory and compares package names, versions, file paths, executable flags, and SHA-256 file
   hashes with the tested archives. Archive order, timestamps, owners, and compression metadata
   do not affect this comparison. A content mismatch, missing build cache, or patch conflict stops publishing.
5. The existing `yarn workspaces foreach ... run deploy:npm` command publishes the changed workspaces
   with the branch dist tag. Each workspace keeps its own `deploy:npm` script, including the exclusion
   for `@webex/test-fixtures`. The publish job does not repeat version selection or rebuild packages.
   Each published workspace runs `yarn npm publish` with the pinned Yarn `4.10.3`. Yarn packs the
   restored workspace and uses native OIDC authentication with release provenance. The existing
   version outputs, documentation, tags, and release comments remain available.

The release preparation and consumer jobs have read access and no publishing secrets.
Only `publish-npm` has `id-token: write` for npm trusted publishing. It does not receive a long-lived
npm publish token. The reusable consumer workflow does not inherit secrets. See
[`RELEASING.md`](RELEASING.md) for owner setup and first-release validation.
PR checks use the PR merge commit and read access. They do not use `pull_request_target`.
The `@webex/test-fixtures` package is never published.

## Local checks

From the repository root:

```sh
yarn install --immutable
yarn workspace webex-widgets build:prod
yarn workspace webex-widgets consumer-builds:pack
yarn workspace webex-widgets consumer-builds:verify
yarn workspace webex-widgets consumer-builds:matrix
yarn workspace webex-widgets test:consumer-builds webpack
yarn workspace webex-widgets test:consumer-builds vite
yarn workspace webex-widgets test:consumer-builds parcel
yarn workspace webex-widgets test:consumer-builds rollup
yarn workspace webex-widgets test:consumer-builds esbuild
yarn workspace webex-widgets test:tooling --runInBand tooling/tests/consumer-build
```

To check other candidate archives, pass their directory as the second argument to `test:consumer-builds`.
It must contain `manifest.json` and all nine Contact Center archives. The runner creates its installs,
builds, logs, and results under `.generated/consumer-builds/`. GitHub Actions saves build logs and
package hashes as `consumer-report-<bundler>` artifacts, including when a check fails.

Rebuild with `yarn build:dev` before the full unit suite or a commit. The repo unit tests use development
distributables. The release tests use a temporary Git repository to check the manifest patch and a
stub Yarn executable to check `deploy:npm` arguments and failures. They do not publish packages.
Archive comparison tests cover modified build output, added and removed files, changed manifests,
executable flags, package sets and versions, timestamp differences, and temporary directory cleanup.
Archive links and paths outside `package/` are rejected before extraction.

## Known regression

Parcel `2.16.4` uses `@mischnic/json-sourcemap@0.1.1`, which requests an undefined `json` dialect.
Lezer `1.4.14` rejects that request with `Undefined dialect json specified` before Parcel builds
the consumer. The fixture overrides `@lezer/lr` to `1.4.13` so both `npm ci` and the candidate
archive install keep the compatible parser. Keep this override until the Parcel dependency is
fixed and all five consumer builds and browser checks pass without it.
See [Parcel issue #10422](https://github.com/parcel-bundler/parcel/issues/10422).

Momentum UI `26.201.9` emits a `::part(icon) path` selector from `MeetingRowContent.style.scss`
that Vite and Parcel reject. The fork run at `fbfb39d1` passed Webpack, Rollup, and esbuild but failed
those two builds. Sampled later versions contain the same Sass block. Version `26.214.0` also
failed both local checks. The earlier fork run at `915df2a` passed all five bundlers with `26.197.0`.

The fixture keeps the Contact Center samples' `26.197.0` pin, and all five bundlers remain required.
Both install commands use `--legacy-peer-deps`, so they do not enforce the station-login peer range.
The higher station-login minimum and the newer Momentum CSS failure remain dependency issues.
This workflow change does not change a published package's peer requirements or patch vendor CSS.
When Contact Center changes its sample pins, update the fixture and lockfile and pass all five
builds and browser checks before release. The fixture regression test detects a pin mismatch.

The original `next` baseline at `c298215c` contained the wellness inline Webpack loader and development
logging output. The consumer checks rejected that candidate. [PR #751](https://github.com/webex/widgets/pull/751)
fixed those package outputs. Its fix is now included through the PR branch's merges from `next`.

## Local validation on 2026-10-13

- Production packages from `next` at `c298215c`: Vite failed on the inline wellness loader request.
  Webpack passed. This confirms that the gate catches the reported consumer regression.
- Production archives from PR #751 at `645707ff`: all five builds and Chromium startup checks passed.
  Each result records the same nine archive hashes. No package fix was added to this branch.
- Setting `parcel.enabled` to `false` removed Parcel from the matrix. A direct Parcel test command
  failed before installation. The default configuration was then restored.
- 51 tooling regression tests passed, with 88.96% line coverage and 84.09% branch coverage across the
  configuration, archive, runner, and browser check helpers.
- `actionlint`, formatting checks, and an immutable Yarn install passed. The existing repo styles
  check passed with six warnings in the unchanged Web Component sample.
- Publishing all nine Contact Center archives with `--dry-run` passed. No package was published.

Rollback: revert the workflow change. To omit one bundler check, change its config flag instead.

## Release tooling correction on 2026-10-22

The workflow keeps `package-tools sync`, `package-tools increment`, `build:prod`, and workspace
`deploy:npm`. The custom archive publisher and its root package script were removed. Candidate
archives are used for consumer checks. Publishing uses the existing workspace scripts after
restoring the prepared package versions and production distributables.

The 51 targeted tests pass with 88.32% helper line coverage and 84.72% branch coverage. The release
tests cover an empty manifest patch, version restoration, patch conflicts, deploy arguments, and
failed deployment handling. A separate local check with real Yarn 4.5.1 also confirmed restored
versions, package selection, argument forwarding, and the `test-fixtures` exclusion with harmless
workspace deploy scripts. The development build, production build, and styles check passed.
