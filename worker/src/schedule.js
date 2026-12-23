// When each app's data job starts. Times are India time (IST, UTC+5:30), on the 5-minute grid
// the Worker wakes on. days: 0 = Sunday ... 6 = Saturday. dates: days of the month. months: 1-12.
// PricePulseIndia sends `release` so its own check skips slots that are not the release day.

export const JOBS = [
  // The public india-open-data mirrors read RBI first (free minutes); the private apps read the mirror after.
  { app: "india-open-data", workflow: "rbi-regs.yml", time: "06:20" },
  { app: "india-open-data", workflow: "liquidity.yml", time: "10:35", days: [1, 2, 3, 4, 5, 6] },
  // RBIRegHelper and LiquidityLens run in this public repo too (free minutes, no home runner), each with a backup
  // run that does nothing if the morning run worked.
  { app: "app-job-trigger", workflow: "rbireghelper.yml", time: "08:50" },
  { app: "app-job-trigger", workflow: "rbireghelper.yml", time: "14:15", inputs: { backup: "true" } },
  // FXForecaster runs in this public repo (free minutes); the workflow checks the private repo out.
  { app: "app-job-trigger", workflow: "fxforecaster.yml", time: "06:00", days: [1], inputs: { mode: "refresh" } },
  { app: "app-job-trigger", workflow: "liquiditylens.yml", time: "11:15", days: [1, 2, 3, 4, 5, 6] },
  { app: "app-job-trigger", workflow: "liquiditylens.yml", time: "13:20", days: [1, 2, 3, 4, 5, 6], inputs: { backup: "true" } },
  // VakraX runs in this public repo too (free minutes, no home runner): the daily run, then Sunday's digest.
  { app: "app-job-trigger", workflow: "vakrax.yml", time: "19:00", days: [1, 2, 3, 4, 5], inputs: { mode: "daily" } },
  // NSE posts its F&O and participant files anywhere from 18:20 to 19:50, and stamps the index closes 23:20, so a second
  // run the same night picks up what the 19:00 run could not get. A session's Telegram alert still goes out only once.
  { app: "app-job-trigger", workflow: "vakrax.yml", time: "23:45", days: [1, 2, 3, 4, 5], inputs: { mode: "daily" } },
  { app: "app-job-trigger", workflow: "vakrax.yml", time: "09:00", days: [0], inputs: { mode: "weekly" } },
  // CPI: 12th at 4 PM, or the next working day.
  ...["16:05", "16:35"].map((time) => ({
    app: "PricePulseIndia",
    workflow: "refresh-data.yml",
    time,
    dates: [12, 13, 14, 15],
    inputs: { release: "cpi" },
  })),
  // WPI + Output PPI: 14th at 12 noon, or the next working day.
  ...["12:05", "12:35"].map((time) => ({
    app: "PricePulseIndia",
    workflow: "refresh-data.yml",
    time,
    dates: [14, 15, 16, 17],
    inputs: { release: "wpi" },
  })),
  // Service PPI: about the 24th to 26th of Feb, May, Aug and Nov, 12 noon.
  ...["12:05", "12:35"].map((time) => ({
    app: "PricePulseIndia",
    workflow: "refresh-data.yml",
    time,
    dates: [24, 25, 26, 27],
    months: [2, 5, 8, 11],
    inputs: { release: "sppi" },
  })),
];

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

// India-time clock reading for a UTC instant, floored to the 5-minute slot.
export function istSlot(epochMs) {
  const ist = new Date(epochMs + IST_OFFSET_MS);
  const minutes = Math.floor(ist.getUTCMinutes() / 5) * 5;
  const pad = (n) => String(n).padStart(2, "0");
  return {
    time: `${pad(ist.getUTCHours())}:${pad(minutes)}`,
    day: ist.getUTCDay(),
    date: ist.getUTCDate(),
    month: ist.getUTCMonth() + 1,
  };
}

export function dueJobs(epochMs, jobs = JOBS) {
  const now = istSlot(epochMs);
  return jobs.filter(
    (job) =>
      job.time === now.time &&
      (!job.days || job.days.includes(now.day)) &&
      (!job.dates || job.dates.includes(now.date)) &&
      (!job.months || job.months.includes(now.month)),
  );
}
