/**
 * serve.test.ts — tests for the live bridge (`imagelens serve`,
 * src/serve.ts). The bridge polls /dev/imagelens over SSH and serves
 * the latest snapshot as local JSON. Tests use an injected fake
 * executor and a real HTTP server on an ephemeral port — no SSH and
 * no live QNX target needed.
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as http from "node:http";
import {
  buildSshArgs,
  parseSnapshotOutput,
  pollOnce,
  createBridgeServer,
  parseServeArgs,
} from "../src/serve";
import type { BridgeState } from "../src/serve";

const VALID_SNAPSHOT = JSON.stringify({
  schemaVersion: 1,
  generator: "imagelens-collector 0.1.0",
  target: "qnx8.0-x86_64-qemu",
  generatedUnix: 1796889192,
  generatedIso: "2026-12-10T07:53:53Z",
  synthetic: false,
  errors: 0,
  processes: [
    {
      pid: 1,
      parent: 1,
      exe: "/proc/boot/procnto-smp-instr",
      threads: 16,
      privateMemBytes: 0,
      startTimeNs: 0,
      maps: [{ vaddr: 0x1000, size: 4096, flags: 0x20, object: "/proc/boot/procnto-smp-instr" }],
    },
  ],
});

test("serve: buildSshArgs builds a non-interactive ssh command", () => {
  const args = buildSshArgs({ ssh: "root@127.0.0.1", sshPort: 2222, key: "/home/user/.ssh/id_ed25519" });
  assert.equal(args[0], "-p");
  assert.equal(args[1], "2222");
  assert.ok(args.includes("-i"));
  assert.ok(args.includes("BatchMode=yes"), "must never prompt for a password");
  assert.equal(args[args.length - 2], "root@127.0.0.1");
  assert.equal(args[args.length - 1], "cat /dev/imagelens");
});

test("serve: parseSnapshotOutput accepts a valid runtime snapshot", () => {
  const poll = parseSnapshotOutput(VALID_SNAPSHOT);
  assert.equal(poll.ok, true);
  assert.equal((poll.snapshot as { target: string }).target, "qnx8.0-x86_64-qemu");
  assert.equal(poll.raw, VALID_SNAPSHOT.trim());
});

test("serve: parseSnapshotOutput rejects empty / bad / wrong-shape output", () => {
  assert.equal(parseSnapshotOutput("").ok, false);
  assert.equal(parseSnapshotOutput("   \n").ok, false);
  assert.equal(parseSnapshotOutput("{not json").ok, false);
  assert.equal(parseSnapshotOutput(JSON.stringify({ schemaVersion: 2, processes: [] })).ok, false);
  assert.equal(parseSnapshotOutput(JSON.stringify({ schemaVersion: 1 })).ok, false);
});

test("serve: pollOnce uses the injected executor, never throws", () => {
  const ok = pollOnce({ ssh: "root@fake" }, () => ({ stdout: VALID_SNAPSHOT, stderr: "" }));
  assert.equal(ok.ok, true);
  const bad = pollOnce({ ssh: "root@fake" }, () => {
    throw new Error("ssh: connect to host fake port 22: Connection refused");
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.error!.includes("Connection refused"), bad.error);
  const empty = pollOnce({ ssh: "root@fake" }, () => ({ stdout: "", stderr: "" }));
  assert.equal(empty.ok, false);
});

test("serve: parseServeArgs requires --ssh and validates numbers", () => {
  assert.throws(() => parseServeArgs([]), /--ssh/);
  assert.throws(() => parseServeArgs(["--ssh", "root@x", "--port", "abc"]), /--port/);
  assert.throws(() => parseServeArgs(["--ssh", "root@x", "--interval", "0"]), /--interval/);
  const opts = parseServeArgs(["--ssh", "root@x", "--ssh-port", "2222", "--once"]);
  assert.equal(opts.ssh, "root@x");
  assert.equal(opts.sshPort, 2222);
  assert.equal(opts.once, true);
});

function get(port: number, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port, path }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      })
      .on("error", reject);
  });
}

test("serve: bridge server serves snapshot + health, 503 before first poll", async () => {
  const state: BridgeState = {
    target: "root@fake",
    lastPollIso: null,
    lastError: null,
    polls: 0,
    failures: 0,
    lastRaw: null,
  };
  const server = createBridgeServer(state);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const before = await get(port, "/snapshot");
    assert.equal(before.status, 503, "no snapshot yet must be 503, never fake rows");
    assert.ok(JSON.parse(before.body).error.includes("no snapshot yet"));

    const health0 = await get(port, "/health");
    assert.equal(health0.status, 200);
    assert.equal(JSON.parse(health0.body).status, "error");

    state.lastRaw = VALID_SNAPSHOT;
    state.lastPollIso = "2026-12-10T07:53:53Z";
    state.polls = 1;
    const after = await get(port, "/snapshot");
    assert.equal(after.status, 200);
    assert.equal(after.body, VALID_SNAPSHOT, "snapshot served verbatim");
    const health1 = await get(port, "/health");
    assert.equal(JSON.parse(health1.body).status, "ok");

    const unknown = await get(port, "/nope");
    assert.equal(unknown.status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
