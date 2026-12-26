// Data health check: did each timed job of worker/src/schedule.js succeed since its last start time,
// and are the public mirrors' newest records recent? Run by .github/workflows/data-health.yml on GitHub's
// own timer, so it still runs if the Cloudflare Worker stops starting jobs.
//
//   node health/check.mjs            # needs GH_TOKEN (the njtek token: Actions read and write)
//   HEALTH_DRY_RUN=1 node health/check.mjs   # report only, start nothing again
//
// Writes health/out/report.md (a table for the step summary and the alert issue) and
// health/out/problems.txt (one line per problem; empty when all is well). Logs are public:
// only job names, times and record dates are printed, never app data.
import { mkdirSync, writeFileSync } from "node:fs";

import { JOBS } from "../worker/src/schedule.js";

const OWNER = "njtek";
const IST_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const GRACE_MIN = 90; // a job counts as late this long after its start time
const LOOKBACK_DAYS = 8;
// Jobs in these repos run on free public minutes, so a missed or failed run is started once more.
const RESTARTABLE = new Set(["india-open-data", "app-job-trigger"]);
const MIRROR = `https://raw.githubusercontent.com/${OWNER}/india-open-data/data`;

// Newest record date each mirror should have, in days behind today (long RBI holidays fit in 6).
export const MIRRORS = [
  { name: "RBI liquidity (Money Market Operations)", status: "liquidity/status.json", newest: newestMmo, maxDays: 6 },
  { name: "RBI regulation pages", status: "rbi-regs/status.json", maxHours: 30 },
  { name: "Exchange rates", status: "fx/status.json", newest: (s) => s.latest_date, maxDays: 5 },
  { name: "Mandi prices", status: "mandi/status.json", newest: newestMandi, maxDays: 4 },
];

const pad = (n) => String(n).padStart(2, "0");

export function istParts(ms) {
  const d = new Date(ms + IST_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), day: d.getUTCDay() };
}

export function istText(ms) {
  const d = new Date(ms + IST_MS);
  const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} IST`;
}

function matches(job, parts) {
  return (
    (!job.days || job.days.includes(parts.day)) &&
    (!job.dates || job.dates.includes(parts.d)) &&
    (!job.months || job.months.includes(parts.m))
  );
}

// The latest start time of `job` that is at least `graceMin` old, or null if none in the last 8 days.
export function lastSlot(job, nowMs, graceMin = GRACE_MIN) {
  const [hh, mm] = job.time.split(":").map(Number);
  for (let back = 0; back <= LOOKBACK_DAYS; back++) {
    const parts = istParts(nowMs - back * DAY_MS);
    const slot = Date.UTC(parts.y, parts.m - 1, parts.d, hh, mm) - IST_MS;
    if (slot <= nowMs - graceMin * 60 * 1000 && matches(job, parts)) return slot;
  }
  return null;
}

// Jobs to check: backup starts are left out, since a backup run after the main start counts for it.
export function checkedJobs(jobs = JOBS) {
  return jobs.filter((job) => !job.inputs?.backup);
}

export function label(job) {
  const mode = job.inputs?.mode ?? job.inputs?.release;
  return `${job.app} ${job.workflow}${mode ? ` (${mode})` : ""} at ${job.time}`;
}

// What the runs since a start time say: ok, running, failed or missing.
export function verdict(runs) {
  if (runs.some((r) => r.conclusion === "success")) return "ok";
  if (runs.some((r) => r.status !== "completed")) return "running";
  return runs.length ? "failed" : "missing";
}

function newestMmo(_status, body) {
  let newest = "";
  for (const line of body.split("\n")) {
    const m = line.match(/"as_on": "(\d{4}-\d{2}-\d{2})"/);
    if (m && m[1] > newest) newest = m[1];
  }
  return newest || null;
}

function newestMandi(status) {
  const dates = Object.keys(status.rows_added_by_date ?? {}).sort();
  return dates.at(-1) ?? null;
}

export function daysBehind(isoDate, nowMs) {
  const p = istParts(nowMs);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d) - Date.parse(`${isoDate}T00:00:00Z`)) / DAY_MS);
}

// One mirror's problem, or null. `body` is the parsed file the newest date is read from, when needed.
export function mirrorProblem(mirror, status, nowMs, body = "") {
  if (!status) return `${mirror.name}: no status file on the data branch`;
  if (!status.ok) return `${mirror.name}: last run did not finish cleanly (${istText(Date.parse(status.finished_at))})`;
  if (mirror.maxHours) {
    const hours = (nowMs - Date.parse(status.finished_at)) / 3.6e6;
    if (hours > mirror.maxHours) return `${mirror.name}: no run since ${istText(Date.parse(status.finished_at))}`;
  }
  if (mirror.newest) {
    const newest = mirror.newest(status, body);
    if (!newest) return `${mirror.name}: no dated records found`;
    const behind = daysBehind(newest, nowMs);
    if (behind > mirror.maxDays) return `${mirror.name}: newest record is ${newest}, ${behind} days old`;
  }
  return null;
}

async function gh(path, token, init = {}) {
  const res = await fetch(`https://api.github.com/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "app-job-trigger-health",
    },
  });
  if (!res.ok && res.status !== 204) throw new Error(`GitHub answered ${res.status} for ${path}`);
  return res.status === 204 ? null : res.json();
}

async function runsSince(job, slot, token) {
  const since = new Date(slot - 15 * 60 * 1000).toISOString();
  const path = `repos/${OWNER}/${job.app}/actions/workflows/${job.workflow}/runs?created=%3E%3D${since}&per_page=30`;
  return (await gh(path, token)).workflow_runs ?? [];
}

async function restart(job, token) {
  await gh(`repos/${OWNER}/${job.app}/actions/workflows/${job.workflow}/dispatches`, token, {
    method: "POST",
    body: JSON.stringify({ ref: "main", ...(job.inputs ? { inputs: job.inputs } : {}) }),
  });
}

async function text(url) {
  const res = await fetch(url, { headers: { "User-Agent": "app-job-trigger-health" } });
  return res.ok ? res.text() : null;
}

export async function main(nowMs = Date.now(), token = process.env.GH_TOKEN) {
  if (!token) throw new Error("Set GH_TOKEN first.");
  const rows = [];
  const problems = [];
  for (const job of checkedJobs()) {
    const slot = lastSlot(job, nowMs);
    if (slot === null) continue; // not due in the last 8 days (release-day jobs)
    let state;
    try {
      const runs = await runsSince(job, slot, token);
      state = verdict(runs);
      const due = state === "failed" || state === "missing";
      if (due && RESTARTABLE.has(job.app) && runs.length < 2 && process.env.HEALTH_DRY_RUN !== "1") {
        await restart(job, token);
        state += ", started again";
      }
    } catch (error) {
      state = `not checked: ${error.message}`;
    }
    rows.push(`| ${label(job)} | ${istText(slot)} | ${state} |`);
    if (state !== "ok" && state !== "running") problems.push(`${label(job)}: ${state} since ${istText(slot)}`);
  }
  const mirrorRows = [];
  for (const mirror of MIRRORS) {
    const raw = await text(`${MIRROR}/${mirror.status}`);
    const status = raw ? JSON.parse(raw) : null;
    const body = mirror.status.startsWith("liquidity/") ? ((await text(`${MIRROR}/liquidity/parsed/mmo.jsonl`)) ?? "") : "";
    const problem = mirrorProblem(mirror, status, nowMs, body);
    const newest = status && mirror.newest ? mirror.newest(status, body) : "";
    mirrorRows.push(`| ${mirror.name} | ${status ? istText(Date.parse(status.finished_at)) : "-"} | ${newest || "-"} | ${problem ? "late" : "ok"} |`);
    if (problem) problems.push(problem);
  }
  const report = [
    `Checked ${istText(nowMs)}. ${problems.length ? `${problems.length} need a look.` : "All jobs and mirrors are up to date."}`,
    "",
    "| Job | Last start | Since then |",
    "|-|-|-|",
    ...rows,
    "",
    "| Mirror | Last run | Newest record | State |",
    "|-|-|-|-|",
    ...mirrorRows,
    "",
  ].join("\n");
  mkdirSync("health/out", { recursive: true });
  writeFileSync("health/out/report.md", report);
  writeFileSync("health/out/problems.txt", problems.map((p) => `${p}\n`).join(""));
  console.log(report);
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
