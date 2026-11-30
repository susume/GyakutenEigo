import { parseArgs } from "node:util";

const { values } = parseArgs({ options: {
  bytes: { type: "string" }, seconds: { type: "string" }, "retention-days": { type: "string", default: "30" },
  "attempts-per-week": { type: "string", default: "1" }, "plays-per-recording": { type: "string", default: "1" },
  "storage-limit-bytes": { type: "string" }, "storage-used-bytes": { type: "string" }
} });

function integer(name, minimum) {
  const value = values[name];
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!/^\d+$/u.test(value) || !Number.isSafeInteger(number) || number < minimum || number > 1e12) {
    throw new Error(`Supply a whole number of at least ${minimum} for --${name}.`);
  }
  return number;
}

const bytes = integer("bytes", 1);
const seconds = integer("seconds", 1);
if (bytes === undefined || seconds === undefined) throw new Error("Supply --bytes and --seconds from a measured sample or explicit planning assumption.");
const retentionDays = integer("retention-days", 1);
const attempts = integer("attempts-per-week", 1);
const plays = integer("plays-per-recording", 0);
const limit = integer("storage-limit-bytes", 1);
const used = integer("storage-used-bytes", 0);
const headroom = limit === undefined || used === undefined ? null : Math.max(0, limit - used);
const scenarios = [40, 120, 500, 1000].map((learners) => {
  const weeklyFiles = learners * attempts;
  const retainedFiles = weeklyFiles * Math.ceil(retentionDays / 7);
  const retainedBytes = retainedFiles * bytes;
  const rows = {
    learners, weeklyFiles, retainedFiles, retainedBytes, retainedSeconds: retainedFiles * seconds,
    weeklyUploadBytes: weeklyFiles * bytes, weeklyPlaybackBytes: weeklyFiles * plays * bytes
  };
  if (Object.values(rows).some((value) => !Number.isSafeInteger(value))) throw new Error("The projected figures exceed safe integer precision.");
  return { ...rows, fitsReportedStorage: headroom === null ? null : retainedBytes <= headroom };
});
console.log(JSON.stringify({
  assumptions: { bytesPerRecording: bytes, secondsPerRecording: seconds, retentionDays, attemptsPerWeek: attempts, playsPerRecording: plays },
  reportedStorageHeadroomBytes: headroom, excludesOverhead: true, scenarios
}, null, 2));
