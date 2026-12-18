// 2026-11-04 — trailing debounce with a max wait, used to coalesce bursts of
// realtime events into one refetch. Pure (timers injectable) for unit tests.
//
//   const run = makeCoalescer(fn, { wait: 300, maxWait: 1500 });
//   run(payload)  — schedules fn(lastPayload); bursts collapse into one call
//   run.cancel()  — drop anything pending (channel teardown / unmount)
//
// 2026-12-17 (scale to 200 users) — optional `jitter`: one random 0..jitter ms
// delay per burst (drawn at the burst's first event), so 200 tablets that got the
// same event do not refetch in the same millisecond. Default 0 = old behaviour.
export function makeCoalescer(fn, { wait = 300, maxWait = 1500, jitter = 0, random = Math.random, setT = setTimeout, clearT = clearTimeout, now = () => Date.now() } = {}) {
  let timer = null;
  let firstAt = 0;
  let burstJitter = 0;
  let last;
  const fire = () => {
    timer = null;
    firstAt = 0;
    const p = last;
    last = undefined;
    fn(p);
  };
  const run = (payload) => {
    last = payload;
    const t = now();
    if (!firstAt) { firstAt = t; burstJitter = jitter > 0 ? Math.floor(Math.min(1, Math.max(0, Number(random()) || 0)) * jitter) : 0; }
    if (timer) clearT(timer);
    // Absolute deadline: never later than firstAt + maxWait + this burst's jitter.
    const remaining = Math.max(0, Math.min(t + wait, firstAt + maxWait) + burstJitter - t);
    timer = setT(fire, remaining);
  };
  run.cancel = () => { if (timer) clearT(timer); timer = null; firstAt = 0; last = undefined; };
  run.pending = () => !!timer;
  return run;
}
