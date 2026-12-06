# Merging: fewer manual conflicts

Many PRs touch the same hot files (`src/app/App.jsx`, `MachinePage.jsx`,
`handlers.js`, and formerly the `npm test` file list in `package.json`).
Two things cut down the conflicts that need a human.

## 1. No test list in package.json

`npm test` runs `node scripts/run-tests.mjs`, which finds every
`tests/*.test.mjs` (top level of `tests/` only; `tests/e2e`, `tests/db`,
`tests/load`, `tests/helpers` are not unit tests). Adding a test file needs
**no** `package.json` edit.

* Files that call `mock.module()` run in a second pass with
  `--experimental-test-module-mocks`; that pass runs only when the first one is
  green (same as the old `a && b` script).
* `node scripts/run-tests.mjs --list` prints both groups without running them.
* To keep a file out of `npm test`, add its name to `EXCLUDE` in the runner.
* ERP LIVE: `tests/mtLock.test.mjs` is picked up by the same glob, no change needed.

## 2. Optional: mergiraf for *.js / *.jsx

[mergiraf](https://mergiraf.org/) merges by syntax tree, so two PRs that add
different handlers or props next to each other usually merge cleanly instead of
leaving `<<<<<<<` markers.

`.gitattributes` already marks `*.js` and `*.jsx` with `merge=mergiraf`. It does
nothing until you set up the driver on your own machine; without it Git uses its
normal merge. **CI does not use or need mergiraf.**

Set up (once per machine):

1. Install mergiraf (`cargo install --locked mergiraf`, or a release binary / your
   package manager).
2. Add the driver to your global git config (`git config --global --edit`):

   ```ini
   [merge "mergiraf"]
       name = mergiraf
       driver = mergiraf merge --git %O %A %B -s %S -x %X -y %Y -p %P -l %L
   ```

   If your mergiraf version uses a different command line, follow
   `mergiraf --help` / the mergiraf.org usage page.
3. Optional, helps mergiraf on conflicts Git already wrote:
   `git config --global merge.conflictStyle diff3`.

Using it:

* It runs automatically during `git merge`, `git rebase`, `git cherry-pick`.
* If it cannot resolve something, it leaves normal conflict markers; fix those
  by hand as usual.
* Check every auto-merge: `git diff` before commit, then `npm test` and
  `npm run build` (CLAUDE.md rules 5 and 6). `tests/regression.test.mjs` still
  catches lost handlers or strings.
* To turn it off, remove the `[merge "mergiraf"]` block from your git config;
  Git then falls back to its normal text merge.
