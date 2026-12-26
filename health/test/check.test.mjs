import assert from "node:assert/strict";
import { test } from "node:test";

import { checkedJobs, daysBehind, label, lastSlot, MIRRORS, mirrorProblem, verdict } from "../check.mjs";

// IST wall time -> UTC epoch ms.
const ist = (y, m, d, hh, mm) => Date.UTC(y, m - 1, d, hh, mm) - 330 * 60 * 1000;
const job = (workflow, extra = {}) => checkedJobs().find((j) => j.workflow === workflow && Object.entries(extra).every(([k, v]) => j.inputs?.[k] === v));

test("last start time is today's once the grace has passed, else the day before", () => {
  const ll = job("liquiditylens.yml");
  assert.equal(lastSlot(ll, ist(2026, 12, 26, 15, 30)), ist(2026, 12, 26, 11, 15)); // Saturday
  assert.equal(lastSlot(ll, ist(2026, 12, 26, 12, 0)), ist(2026, 12, 25, 11, 15)); // inside the 90 minutes
});

test("days the job does not run are skipped: Sunday for LiquidityLens, weekends for VakraX daily", () => {
  assert.equal(lastSlot(job("liquiditylens.yml"), ist(2026, 12, 27, 15, 30)), ist(2026, 12, 26, 11, 15));
  const vakrax = checkedJobs().find((j) => j.workflow === "vakrax.yml" && j.time === "23:45");
  assert.equal(lastSlot(vakrax, ist(2026, 12, 28, 15, 30)), ist(2026, 12, 25, 23, 45)); // Monday -> Friday
});

test("release-day jobs with no start in the last 8 days are not checked", () => {
  const cpi = checkedJobs().find((j) => j.inputs?.release === "cpi");
  assert.equal(lastSlot(cpi, ist(2026, 12, 26, 15, 30)), null);
  assert.equal(lastSlot(cpi, ist(2026, 12, 13, 19, 0)), ist(2026, 12, 13, 16, 35) - 30 * 60 * 1000); // 16:05 slot
});

test("backup starts are not checked on their own", () => {
  assert.ok(checkedJobs().every((j) => !j.inputs?.backup));
  assert.equal(label(job("fxforecaster.yml")), "app-job-trigger fxforecaster.yml (refresh) at 06:00");
});

test("verdict: any success is ok, an open run is running, else failed or missing", () => {
  assert.equal(verdict([{ status: "completed", conclusion: "failure" }, { status: "completed", conclusion: "success" }]), "ok");
  assert.equal(verdict([{ status: "in_progress", conclusion: null }]), "running");
  assert.equal(verdict([{ status: "completed", conclusion: "failure" }]), "failed");
  assert.equal(verdict([]), "missing");
});

test("mirror checks: clean run, run age and newest record age", () => {
  const now = ist(2026, 12, 26, 15, 30);
  const [liquidity, regs, fx, mandi] = MIRRORS;
  const mmo = '{"as_on": "2026-12-22"}\n{"as_on": "2026-12-23"}\n';
  assert.equal(mirrorProblem(liquidity, { ok: true, finished_at: "2026-12-26T05:30:00Z" }, now, mmo), null);
  assert.match(mirrorProblem(liquidity, { ok: true, finished_at: "2026-12-26T05:30:00Z" }, now, '{"as_on": "2026-12-15"}'), /11 days old/);
  assert.match(mirrorProblem(regs, { ok: false, finished_at: "2026-12-26T01:00:00Z" }, now), /did not finish cleanly/);
  assert.match(mirrorProblem(regs, { ok: true, finished_at: "2026-12-24T01:00:00Z" }, now), /no run since Dec 24/);
  assert.equal(mirrorProblem(fx, { ok: true, finished_at: "2026-12-26T07:10:00Z", latest_date: "2026-12-24" }, now), null);
  assert.equal(mirrorProblem(mandi, { ok: true, finished_at: "2026-12-25T20:39:00Z", rows_added_by_date: { "2026-12-25": 1 } }, now), null);
  assert.match(mirrorProblem(mandi, null, now), /no status file/);
  assert.equal(daysBehind("2026-12-23", now), 3);
});
