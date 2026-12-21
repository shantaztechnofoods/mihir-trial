// tests/e2e/mt-my-work-today-2.mjs — part 2 of the "My work today" guard (LOCAL TEST DATA ONLY): sections 3-6 of
// tests/e2e/mt-my-work-today.mjs (Production Head, zero state, store login, phone height of every role's block).
// Split 2026-12-21 so neither half runs near the 420 s per-suite CI limit; the checks live in mt-my-work-today.mjs.
process.env.MWT_PART = "2";
await import("./mt-my-work-today.mjs");
