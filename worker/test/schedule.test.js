import assert from "node:assert/strict";
import { test } from "node:test";

import { runSlot } from "../src/index.js";
import { dueJobs, istSlot } from "../src/schedule.js";

// IST wall time -> UTC epoch ms.
const ist = (y, m, d, hh, mm, ss = 0) => Date.UTC(y, m - 1, d, hh, mm, ss) - 330 * 60 * 1000;
const names = (ms) => dueJobs(ms).map((j) => `${j.app}:${j.inputs?.release ?? ""}`);
const flows = (ms) => dueJobs(ms).map((j) => `${j.workflow}${j.inputs?.backup ? ":backup" : ""}`);

test("slot reads India time and floors to 5 minutes", () => {
  assert.deepEqual(istSlot(ist(2026, 12, 17, 6, 52, 30)), { time: "06:50", day: 4, date: 17, month: 12 });
});

test("RBI mirror starts daily at 06:20, RBIRegHelper here after it at 08:50, backup 14:15", () => {
  assert.deepEqual(names(ist(2026, 12, 20, 6, 20)), ["india-open-data:"]); // Sunday
  assert.deepEqual(flows(ist(2026, 12, 20, 8, 50)), ["rbireghelper.yml"]);
  assert.deepEqual(names(ist(2026, 12, 20, 8, 50)), ["app-job-trigger:"]);
  assert.deepEqual(flows(ist(2026, 12, 20, 14, 15)), ["rbireghelper.yml:backup"]);
  assert.deepEqual(names(ist(2026, 12, 20, 6, 50)), []);
});

test("FXForecaster daily at 06:00, run in this repo", () => {
  const [job] = dueJobs(ist(2026, 12, 21, 6, 0));
  assert.deepEqual(names(ist(2026, 12, 21, 6, 0)), ["app-job-trigger:"]);
  assert.equal(job.workflow, "fxforecaster.yml");
  assert.deepEqual(job.inputs, { mode: "refresh" });
  assert.deepEqual(names(ist(2026, 12, 22, 6, 0)), ["app-job-trigger:"]); // Tuesday too
});

test("Liquidity mirror and LiquidityLens skip Sunday, VakraX daily on weekdays and digest on Sunday", () => {
  assert.deepEqual(names(ist(2026, 12, 19, 10, 35)), ["india-open-data:"]); // Saturday
  assert.deepEqual(flows(ist(2026, 12, 19, 11, 15)), ["liquiditylens.yml"]);
  assert.deepEqual(flows(ist(2026, 12, 19, 13, 20)), ["liquiditylens.yml:backup"]);
  assert.deepEqual(names(ist(2026, 12, 20, 10, 35)), []);
  assert.deepEqual(names(ist(2026, 12, 20, 11, 15)), []);
  assert.deepEqual(names(ist(2026, 12, 20, 13, 20)), []);
  const [daily] = dueJobs(ist(2026, 12, 18, 19, 0)); // Friday
  assert.equal(daily.workflow, "vakrax.yml");
  assert.deepEqual(daily.inputs, { mode: "daily" });
  const [late] = dueJobs(ist(2026, 12, 18, 23, 45)); // the same night, for files NSE posts late
  assert.equal(late.workflow, "vakrax.yml");
  assert.deepEqual(late.inputs, { mode: "daily" });
  assert.deepEqual(names(ist(2026, 12, 19, 19, 0)), []); // Saturday
  assert.deepEqual(names(ist(2026, 12, 19, 23, 45)), []);
  const [weekly] = dueJobs(ist(2026, 12, 20, 9, 0)); // Sunday
  assert.deepEqual(weekly.inputs, { mode: "weekly" });
  assert.deepEqual(names(ist(2026, 12, 21, 9, 0)), []);
});

test("PricePulseIndia only in its release windows, twice 30 minutes apart", () => {
  assert.deepEqual(names(ist(2027, 1, 12, 16, 5)), ["PricePulseIndia:cpi"]);
  assert.deepEqual(names(ist(2027, 1, 12, 16, 35)), ["PricePulseIndia:cpi"]);
  assert.deepEqual(names(ist(2027, 1, 14, 12, 5)), ["PricePulseIndia:wpi"]);
  assert.deepEqual(names(ist(2027, 2, 24, 12, 35)), ["PricePulseIndia:sppi"]);
  assert.deepEqual(names(ist(2027, 1, 20, 12, 5)), []);
  assert.deepEqual(names(ist(2027, 1, 24, 12, 5)), []); // not a Service PPI month
});

test("runSlot posts one dispatch per due job and reports GitHub errors", async () => {
  const calls = [];
  const ok = async (url, init) => (calls.push([url, JSON.parse(init.body)]), { status: 204 });
  assert.equal(await runSlot(ist(2027, 1, 14, 12, 5), { GH_TOKEN: "t", GH_ORG_TOKEN: "o" }, ok), 1);
  assert.match(calls[0][0], /repos\/njtek\/PricePulseIndia\/actions\/workflows\/refresh-data\.yml\/dispatches$/);
  assert.deepEqual(calls[0][1], { ref: "main", inputs: { release: "wpi" } });

  const bad = async () => ({ status: 422, text: async () => "Unexpected inputs" });
  await assert.rejects(runSlot(ist(2027, 1, 14, 12, 5), { GH_TOKEN: "t" }, bad), /422/);
});

test("every repo is in the njtek org and starts with the org token", async () => {
  const calls = [];
  const ok = async (url, init) => (calls.push([url, init.headers.Authorization]), { status: 204 });
  const env = { GH_ORG_TOKEN: "org" };
  await runSlot(ist(2026, 12, 20, 6, 20), env, ok); // RBI mirror
  await runSlot(ist(2026, 12, 20, 8, 50), env, ok); // RBIRegHelper, run in app-job-trigger
  await runSlot(ist(2026, 12, 21, 6, 0), env, ok); // FXForecaster, run in app-job-trigger
  assert.match(calls[0][0], /repos\/njtek\/india-open-data\//);
  assert.equal(calls[0][1], "Bearer org");
  assert.match(calls[1][0], /repos\/njtek\/app-job-trigger\/actions\/workflows\/rbireghelper\.yml\//);
  assert.equal(calls[1][1], "Bearer org");
  assert.match(calls[2][0], /repos\/njtek\/app-job-trigger\//);
  assert.equal(calls[2][1], "Bearer org");
});
