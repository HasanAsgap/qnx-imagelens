/**
 * advisor.test.ts — tests for the opt-in heuristic advisor
 * (Rank 6b, A16, src/diff/advisor.ts).
 *
 * Every recommendation must cite the evidence it rests on, and the
 * ladder order is pinned: boot-log FATAL > transient load > live
 * needer > cold needer > dlopen string > no evidence (REMOVE).
 * Nothing is ever recommended on a guessed needer or loader.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { buildAdvice, buildStaticAdvice } from "../src/diff/advisor";
import type { AdvisorInput } from "../src/diff/advisor";
import { loadGate0 } from "./helpers";

function gate0Input(overrides: Partial<AdvisorInput> = {}): AdvisorInput {
  const { diff } = loadGate0();
  return {
    rows: diff.rows
      .filter((r) => r.verdict === "dead" || (r.verdict === "loaded" && /\.so(\.|$)/.test(r.name)))
      .map((r) => ({
        path: r.path,
        name: r.name,
        size: r.size,
        verdict: r.verdict as "dead" | "loaded",
        removable: r.removable,
        loadedByPids: r.loadedByPids,
      })),
    neededBy: diff.neededBy,
    verdictByPath: new Map(diff.rows.map((r) => [r.path, r.verdict])),
    ...overrides,
  };
}

test("advisor: transient load keeps libjail, high risk, loader cited", () => {
  const advice = buildAdvice(
    gate0Input({
      transientLoads: [
        {
          library: "libjail.so.1",
          loader: "ifconfig",
          kind: "needed",
          loaded: true,
          line: 11,
          text: "libs: load_object: attempt load of libjail.so.1",
          source: "libjail-loader-test3.txt",
        },
      ],
    }),
  );
  const jail = advice.find((a) => a.library === "libjail.so.1")!;
  assert.equal(jail.recommendation, "keep");
  assert.equal(jail.risk, "high");
  assert.match(jail.reasons[0], /ifconfig/);
  assert.match(jail.reasons[0], /short-lived boot binary/);
  assert.ok(jail.evidence.some((e) => e.includes("libjail-loader-test3.txt:11")));
});

test("advisor: no-evidence dead library is REMOVE, low risk", () => {
  const advice = buildAdvice(gate0Input());
  const json = advice.find((a) => a.library === "libjson.so.1")!;
  assert.equal(json.recommendation, "remove");
  assert.equal(json.risk, "low");
  assert.match(json.reasons[0], /No DT_NEEDED needer/);
  const removed = advice.filter((a) => a.recommendation === "remove");
  assert.equal(removed.length, 12, "all 12 Gate 0 dead libs remove with no extra evidence");
});

test("advisor: boot-log FATAL outranks a transient load for the same library", () => {
  const advice = buildAdvice(
    gate0Input({
      bootLogFatals: [
        {
          library: "libjail.so.1",
          line: 18,
          text: "ldd:FATAL: Could not load library libjail.so.1",
        },
      ],
      transientLoads: [
        {
          library: "libjail.so.1",
          loader: "ifconfig",
          kind: "needed",
          loaded: true,
          line: 11,
          text: "libs: load_object: attempt load of libjail.so.1",
          source: "libjail-loader-test3.txt",
        },
      ],
    }),
  );
  const jail = advice.find((a) => a.library === "libjail.so.1")!;
  assert.equal(jail.recommendation, "keep");
  assert.equal(jail.risk, "high");
  assert.match(jail.reasons[0], /ldd:FATAL/);
  assert.ok(jail.evidence.some((e) => e.includes("ldd:FATAL")));
});

test("advisor: cold needer keeps at medium risk, needer named", () => {
  const advice = buildAdvice({
    rows: [
      {
        path: "lib/libslog2parse.so.1",
        name: "libslog2parse.so.1",
        size: 40928,
        verdict: "dead",
        removable: true,
        loadedByPids: [],
      },
    ],
    neededBy: { "libslog2parse.so.1": ["bin/slog2info"] },
    verdictByPath: new Map([["bin/slog2info", "cold"]]),
  });
  assert.equal(advice.length, 1);
  assert.equal(advice[0].recommendation, "keep");
  assert.equal(advice[0].risk, "medium");
  assert.match(advice[0].reasons[0], /slog2info/);
  assert.match(advice[0].reasons[0], /may run later/);
});

test("advisor: live needer keeps at high risk", () => {
  const advice = buildAdvice({
    rows: [
      {
        path: "lib/libx.so.1",
        name: "libx.so.1",
        size: 100,
        verdict: "dead",
        removable: false,
        loadedByPids: [],
      },
    ],
    neededBy: { "libx.so.1": ["/proc/boot/app"] },
    verdictByPath: new Map([["/proc/boot/app", "loaded"]]),
  });
  assert.equal(advice[0].recommendation, "keep");
  assert.equal(advice[0].risk, "high");
  assert.match(advice[0].reasons[0], /Live file/);
});

test("advisor: dlopen string reference keeps at medium risk", () => {
  const advice = buildAdvice(
    gate0Input({
      dlopenRefs: [
        {
          library: "libjail.so.1",
          evidence: "disk-loaded io-sock references libjail.so.1 (dlopen string in binary)",
        },
      ],
    }),
  );
  const jail = advice.find((a) => a.library === "libjail.so.1")!;
  assert.equal(jail.recommendation, "keep");
  assert.equal(jail.risk, "medium");
  assert.match(jail.reasons[0], /dlopen string/);
  assert.ok(jail.evidence.some((e) => e.includes("io-sock")));
});

test("advisor: loaded library is KEEP, low risk, with its pids", () => {
  const advice = buildAdvice(gate0Input());
  const libc = advice.find((a) => a.library === "libc.so.6")!;
  assert.equal(libc.recommendation, "keep");
  assert.equal(libc.risk, "low");
  assert.match(libc.reasons[0], /Mapped by \d+ live process/);
});

test("advisor: static advice never says REMOVE without a runtime snapshot", () => {
  const { analysis } = loadGate0();
  const advice = buildStaticAdvice(analysis);
  assert.ok(advice.length > 0);
  assert.ok(advice.every((a) => a.recommendation !== "remove"));
  const jail = advice.find((a) => a.library === "libjail.so.1")!;
  assert.equal(jail.recommendation, "investigate");
  assert.equal(jail.verdict, "unknown");
  assert.match(jail.reasons[0], /no runtime snapshot/);
  const libc = advice.find((a) => a.library === "libc.so.6")!;
  assert.equal(libc.recommendation, "keep");
  assert.match(libc.reasons[0], /DT_NEEDED/);
});
