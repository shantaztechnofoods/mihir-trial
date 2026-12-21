# Module knowledge files
One file per module, `docs/modules/<module>.md`. Each file covers:
- responsibilities;
- files;
- database tables and RPCs;
- workflows and business rules;
- permissions and locks;
- tests to run;
- known edge cases;
- past bugs.

Agents read the file for their module before scanning the code. Update it in the same PR as any approved change.

Status 2026-12-21: being written. Until a module has its file, use that module folder's own `README.md`,
plus `FEATURE-MAP.md`.
