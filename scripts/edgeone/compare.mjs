// Offline only. Run from the repository root under Node 24.
import { fork } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";

async function simulate(groups, prior, hours = 1) {
  const children = groups.map(([users, ...flags]) =>
    fork(
      "scripts/capacity.mjs",
      [
        String(users),
        String(users),
        "--verify-mail",
        "--sync-clocks",
        ...flags,
      ],
      {
        env: {
          PATH: process.env.PATH,
          MAILORA_SIMULATED_USAGE: JSON.stringify(prior),
          ACTIVE_MINUTES: String(60 * hours),
          NEW_MAIL: String(hours),
          TASKS: String(hours),
        },
        stdio: ["ignore", "pipe", "inherit", "ipc"],
      },
    ),
  );
  const waiting = new Map();
  const paced = process.argv.includes("--real-hour");
  let start;
  let timer;
  try {
    return await Promise.all(
      children.map(async (child, index) => {
        let output = "";
        child.stdout.on("data", (chunk) => (output += chunk));
        child.on("message", (tick) => {
          const ready = (waiting.get(tick) || 0) + 1;
          if (ready === children.length) {
            waiting.delete(tick);
            const release = () => {
              for (const other of children) other.send(tick);
              if (paced && tick >= 0 && (tick + 1) % 20 === 0)
                console.error(
                  "Elapsed minutes:",
                  (performance.now() - start) / 60000,
                );
            };
            if (tick === -1) start = performance.now();
            if (paced && tick >= 0)
              timer = setTimeout(
                release,
                Math.max(0, start + (tick + 1) * 30000 - performance.now()),
              );
            else release();
          } else waiting.set(tick, ready);
        });
        const [code] = await once(child, "exit");
        assert.equal(code, 0, output);
        const rows = output
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        const front = rows.find((row) => row.label === "foreground");
        const meta = rows.find((row) => row.routes);
        const delivery = rows.find((row) => row.expected);
        const background = rows.find((row) => row.label === "scheduled total");
        assert.equal(delivery.expected, groups[index][0] * hours);
        if (!groups[index].includes("--late-mail"))
          assert.equal(delivery.missing, 0);
        assert.equal(front.errors + background.errors, 0);
        assert.equal(
          front.calls,
          front.meter.requests - (prior?.requests ?? 0),
        );
        assert.equal(
          front.calls,
          Object.values(meta.routes).reduce((sum, value) => sum + value, 0),
        );
        return {
          hourly: rows.filter((row) => row.hour),
          elapsedSeconds: front.seconds,
          measuredWrites: front.meter.measuredWrites,
          writeBudget: front.meter.writeBudget,
          cpuMicros: front.cpuMicros,
          averageMs: front.averageMs,
          p95ms: front.p95ms,
          rowsReturned: front.returned,
          storageBytes: front.bytes,
          sqlStatements: front.sql,
          checks: meta.checks,
          maxSignalSeconds: meta.maxSignalSeconds,
          foregroundChangeSignals: meta.foregroundChangeSignals,
          slowestRoundMs: meta.slowestRoundMs,
          sqliteWrites: front.writes,
          scheduledCalls: meta.scheduledCalls,
          users: rows[0].count,
          calls: front.calls,
          edge: meta.edgeInvocations,
          routes: meta.routes,
          meter: background.meter,
          adjustedWrites: front.meter.adjusted,
          scheduledRuns: background.meter.runs,
          stored: delivery.expected - delivery.missing,
          errors: front.errors,
          deferred: front.deferred + background.deferred,
        };
      }),
    );
  } finally {
    clearTimeout(timer);
    for (const child of children) if (child.exitCode === null) child.kill();
  }
}
assert(
  !(
    process.argv.includes("--real-hour") &&
    process.argv.includes("--five-hours")
  ),
);
const size = process.argv.find((x) =>
  /^--(100|300|500|1000|1500|2000)$/.test(x),
);
if (size) {
  const users = Number(size.slice(2)) / 2;
  const libsql = process.argv.includes("--libsql-local");
  const [primary, secondary] = await simulate([
    [users, "--late-mail", "--scheduler"],
    [
      users,
      "--late-mail",
      "--scheduler",
      "--isolated-edge",
      ...(libsql ? ["--libsql-local"] : []),
    ],
  ]);
  console.log(
    JSON.stringify({
      mode: process.argv.includes("--real-hour")
        ? "Paced local hour"
        : "Compressed local hour",
      secondaryDatabase: libsql ? "local libSQL" : "local SQLite",
      primary,
      secondary,
    }),
  );
  if (process.argv.includes("--real-hour"))
    assert(Math.min(primary.elapsedSeconds, secondary.elapsedSeconds) >= 3599);
  assert.equal(primary.stored + secondary.stored, users * 2);
} else if (process.argv.includes("--measured-local")) {
  assert(!process.argv.includes("--real-hour"));
  const [trial] = await simulate(
    [
      [
        150,
        "--late-mail",
        "--scheduler",
        "--isolated-edge",
        "--combine-local",
        "--measured-local",
      ],
    ],
    undefined,
    5,
  );
  console.log(
    JSON.stringify({
      mode: "measured local counter writes over five hours",
      trial,
    }),
  );
  assert.equal(trial.stored, 750);
  assert.equal(trial.deferred, 0);
} else if (process.argv.includes("--five-hours")) {
  const [primary, secondary] = await simulate(
    [
      [150, "--late-mail", "--scheduler"],
      [150, "--late-mail", "--scheduler", "--isolated-edge", "--combine-local"],
    ],
    undefined,
    5,
  );
  console.log(
    JSON.stringify({
      mode: "five continuous compressed hours",
      primary,
      secondary,
    }),
  );
  assert.equal(primary.hourly.length, 5);
  assert.deepEqual(primary.hourly, secondary.hourly);
  assert.equal(primary.hourly[0].received, 150);
} else if (process.argv.includes("--real-hour")) {
  const [primary, secondary] = await simulate([
    [150, "--late-mail", "--scheduler"],
    [150, "--late-mail", "--scheduler", "--isolated-edge", "--combine-local"],
  ]);
  console.log(
    JSON.stringify({
      mode: "real hour, minute 50 arrival",
      primary,
      secondary,
    }),
  );
  assert.equal(primary.stored + secondary.stored, 300);
  assert.deepEqual(primary.routes, secondary.routes);
  assert(Math.min(primary.elapsedSeconds, secondary.elapsedSeconds) >= 3599);
} else {
  const [relay] = await simulate([[300, "--relay-half"]]);
  console.log(JSON.stringify({ mode: "forwarding", ...relay }));
  const [primary, secondary] = await simulate([
    [150],
    [150, "--isolated-edge"],
  ]);
  console.log(
    JSON.stringify({ mode: "independent local databases", primary, secondary }),
  );
  assert.equal(primary.calls + secondary.calls, relay.calls);
  assert.equal(primary.stored + secondary.stored, relay.stored);
  assert.equal(secondary.edge, secondary.calls);
  assert.equal(primary.edge, 0);
  assert.deepEqual(primary.routes, secondary.routes);
  assert.equal(relay.edge, secondary.edge);

  // Conditional forecast only: repeat the usage of four identical split hours.
  // Seed counters, not actual old messages, then exercise a fresh fifth hour.
  const { requests, runs, reads, writes, bytes } = secondary.meter;
  const prior = {
    requests: requests * 4,
    runs: runs * 4,
    reads: reads * 4,
    writes: writes * 4,
    bytes,
  };
  const [late] = await simulate([[150, "--isolated-edge"]], prior);
  console.log(JSON.stringify({ mode: "fifth hour on one half", prior, late }));

  // Same load with a local-only counter writer. Keep the production budget
  // calculation conservative, even where SQLite needed fewer updates.
  const [combined] = await simulate([
    [150, "--isolated-edge", "--combine-local"],
  ]);
  assert.deepEqual(combined.routes, secondary.routes);
  for (const key of ["requests", "reads", "writes", "runs", "adjusted"])
    assert.equal(combined.meter[key], secondary.meter[key]);
  assert(combined.sqliteWrites < secondary.sqliteWrites);
  console.log(JSON.stringify({ mode: "combined local counters", combined }));

  // Exercise the actual scheduler path throughout the hour. A message arrives
  // at minute 50, so the end-of-hour audit also detects silent deferrals.
  for (const preload of [undefined, prior]) {
    const [a, b] = await simulate(
      [
        [150, "--late-mail", "--scheduler"],
        [
          150,
          "--late-mail",
          "--scheduler",
          "--isolated-edge",
          "--combine-local",
        ],
      ],
      preload,
    );
    assert.deepEqual(a.routes, b.routes);
    assert.equal(a.stored, b.stored);
    if (!preload) assert.equal(a.stored + b.stored, 300);
    console.log(
      JSON.stringify({
        mode: "minute 50 mail with scheduler",
        hour: preload ? 5 : 1,
        a,
        b,
      }),
    );
  }
}
