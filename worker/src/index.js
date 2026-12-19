import { dueJobs } from "./schedule.js";

// The private apps moved to the njtek org; the public repos stay in the personal account.
// A fine-grained token reaches one owner only, so each owner has its own token.
const PERSONAL_OWNER = "NishantJh";
const ORG_OWNER = "njtek";
const PERSONAL_REPOS = new Set(["india-open-data", "app-job-trigger"]);

export function ownerFor(app) {
  return PERSONAL_REPOS.has(app) ? PERSONAL_OWNER : ORG_OWNER;
}

export function tokenFor(app, env) {
  return PERSONAL_REPOS.has(app) ? env.GH_TOKEN : env.GH_ORG_TOKEN;
}

export async function startJob(job, token, fetchImpl = fetch) {
  const url = `https://api.github.com/repos/${ownerFor(job.app)}/${job.app}/actions/workflows/${job.workflow}/dispatches`;
  const res = await fetchImpl(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "app-job-trigger-worker",
    },
    body: JSON.stringify({ ref: "main", ...(job.inputs ? { inputs: job.inputs } : {}) }),
  });
  if (res.status !== 204) {
    throw new Error(`${job.app} ${job.workflow}: GitHub answered ${res.status} ${await res.text()}`);
  }
  console.log(`Started ${job.app} ${job.workflow}`, job.inputs ?? "");
}

export async function runSlot(scheduledTime, env, fetchImpl = fetch) {
  const jobs = dueJobs(scheduledTime);
  const results = await Promise.allSettled(jobs.map((job) => startJob(job, tokenFor(job.app, env), fetchImpl)));
  const failed = results.filter((r) => r.status === "rejected").map((r) => r.reason.message);
  // A thrown error marks this run as failed under the Worker's Past Cron Events.
  if (failed.length) throw new Error(failed.join("; "));
  return jobs.length;
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runSlot(event.scheduledTime, env));
  },
};
