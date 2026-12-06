#!/usr/bin/env node
// CDP smoke test for the QNX ImageLens web workbench (A4, 6 Dec 2026).
// Drives the real built app in headless Chromium: default Gate 1 view,
// Gate 1 Diff sub-view, Live Monitor (snapshot replay + cross-link),
// QEMU Launcher (recorded boot log). Prints PASS/FAIL per check.
import { execFile, spawn } from "node:child_process";
import * as fs from "node:fs";

const CHROME =
  "/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const URL = "http://127.0.0.1:4173/";
const SHOT = "/tmp/qnx-ui";

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const chrome = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu",
    "--remote-debugging-port=9222", "--window-size=1440,900", "about:blank",
  ], { stdio: "ignore" });
  try {
    let target = null;
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      try {
        const res = await fetch("http://127.0.0.1:9222/json");
        const list = await res.json();
        target = list.find((t) => t.type === "page");
        if (target) break;
      } catch { /* retry */ }
    }
    if (!target) throw new Error("no CDP page target");
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params = {}) => new Promise((res) => {
      const mid = ++id;
      pending.set(mid, res);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
    const evalJs = async (expr) => {
      const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error("JS eval failed: " + JSON.stringify(r.result.exceptionDetails).slice(0, 400));
      return r.result?.result?.value;
    };
    const shot = async (name) => {
      const r = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(`${SHOT}-${name}.png`, Buffer.from(r.result.data, "base64"));
    };
    const text = () => evalJs("document.body.textContent");
    const clickByText = (sel, txt) => evalJs(`(() => {
      const els = [...document.querySelectorAll(${JSON.stringify(sel)})];
      const el = els.find(e => e.textContent.includes(${JSON.stringify(txt)}));
      if (!el) return false; el.click(); return true;
    })()`);

    await send("Page.enable");
    await send("Page.navigate", { url: URL });
    await sleep(2500);

    // --- 1. Default view = Gate 1 real dataset
    let t = await text();
    check("default dataset pill is Gate 1 real image", t.includes("Gate 1 — real image"));
    check("provenance badge says REAL QNX 8.0", t.includes("GATE 1 — REAL QNX 8.0 IMAGE"));
    check("KPI shows 83 files", /83/.test(t) && t.includes("Files & Links"));
    check("KPI footprint shows real ELF total (11.34 MiB)", t.includes("11.34 MiB"));
    check("nav badges say Gate 1 (not Day 3–4)", t.includes("Gate 1 ✓") && !t.includes("Day 3–4"));
    await shot("01-inspector-default");

    // --- 2. Gate 1 Diff sub-view
    check("click Gate 1 Diff tab", await clickByText("button", "Gate 1 Diff — 11 dead"));
    await sleep(600);
    t = await text();
    check("diff panel shows 11 dead rows", await evalJs(`(() => {
      const tbls = [...document.querySelectorAll("table.data-table")];
      const tbl = tbls.find(t => t.textContent.includes("Dead library"));
      return tbl ? tbl.querySelectorAll("tbody tr").length : -1;
    })()`) === 11);
    check("diff shows 518,160 bytes + 4.77%", t.includes("518,160") && t.includes("4.77%"));
    check("diff shows optimized IFS 10,392,388", t.includes("10,392,388") || t.includes("9.91 MiB"));
    check("diff disclosure mentions slog2info + 10-lib", t.includes("slog2info") && t.includes("477,232"));
    check("diff boot-log finding mentions libjail FATAL", t.includes("libjail.so.1"));
    check("diff shows attack surface 467 symbols", t.includes("467") && t.includes("12,734"));
    await shot("02-diff");

    // --- 3. Live Monitor: snapshot replay + cross-link
    check("click Live Monitor tab", await clickByText("button", "3. Live Monitor"));
    await sleep(600);
    t = await text();
    check("monitor shows Snapshot/Replay bar", t.includes("Snapshot / Replay"));
    check("monitor shows recorded snapshot label", t.includes("RECORDED SNAPSHOT"));
    check("monitor shows 19 processes", t.includes("19") && t.includes("Active Processes"));
    check("monitor shows 1,055 maps", t.includes("1,055"));
    check("monitor compare strip 11 → 0 dead", t.includes("11 → 0"));
    // select the sshd process row (its objects include real image libs) and check objects detail
    const clickedRow = await evalJs(`(() => {
      const rows = [...document.querySelectorAll("table.data-table tbody tr")];
      const r = rows.find(x => x.textContent.includes("sshd"));
      if (!r) return false; r.click(); return true;
    })()`);
    check("click process row sshd", clickedRow === true);
    await sleep(400);
    t = await text();
    check("objects detail appears for sshd", t.includes("Objects mapped by PID"));
    check("objects detail lists /proc/boot objects", t.includes("/proc/boot/"));
    await shot("03-monitor");
    // cross-link: click a "View in image" button
    const linked = await evalJs(`(() => {
      const b = [...document.querySelectorAll("button.link-btn")].find(x => x.textContent.includes("View in image"));
      if (!b) return "nobtn"; b.click(); return "ok";
    })()`);
    check("click View-in-image cross-link", linked === "ok", String(linked));
    await sleep(600);
    t = await text();
    check("cross-link lands on Inspector files view", t.includes("File Inventory"));
    await shot("04-crosslink");
    // switch snapshot to re-boot
    check("click Live Monitor tab again", await clickByText("button", "3. Live Monitor"));
    await sleep(400);
    check("click re-boot snapshot", await clickByText("button", "Gate 1 re-boot"));
    await sleep(500);
    t = await text();
    check("re-boot snapshot shows 1,065 maps", t.includes("1,065"));
    await shot("05-monitor-reboot");

    // --- 4. QEMU Launcher: recorded boot log
    check("click QEMU Launcher tab", await clickByText("button", "2. QEMU Launcher"));
    await sleep(600);
    t = await text();
    check("launcher shows recorded boot banner", t.includes("RECORDED BOOT — GATE 1"));
    check("launcher shows Startup complete + banner", t.includes("Startup complete") && t.includes("QNX noname 8.0.0"));
    check("launcher shows ldd:FATAL callout", t.includes("ldd:FATAL: Could not load library libjail.so.1"));
    check("launcher checklist all done", (t.match(/✓/g) || []).length >= 4);
    check("launcher shows reproduce commands", t.includes("mkqnximage") && t.includes("qemu-system-x86_64"));
    await shot("06-launcher");

    ws.close();
  } finally {
    chrome.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length) { console.log("FAILED:", failed.map((f) => f.name).join(" | ")); process.exit(1); }
}

main().catch((e) => { console.error("SMOKE ERROR:", e.message); process.exit(2); });
