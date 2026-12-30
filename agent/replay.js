// Re-run the deterministic gate on every saved run and compare it with the recorded proposal.
// Needs no AI account and no network. The agent's own judgement is read from its saved review.json.
const fs = require("fs");
const path = require("path");
const L = require("./tools/lib");
const { propose } = require("./tools/build-proposal");

let bad = 0, count = 0;
const runs = path.join(L.ROOT, "runs");
for (const network of fs.readdirSync(runs)) {
  const dir = path.join(runs, network);
  if (!fs.statSync(dir).isDirectory()) continue;
  const config = L.readJson(path.join(L.ROOT, "config", `${network}.json`));
  for (const name of fs.readdirSync(dir).sort()) {
    const run = path.join(dir, name);
    if (!fs.existsSync(path.join(run, "proposal.json"))) continue;
    count++;
    let same = false, p;
    try {
      p = propose(run, config);
      same = L.stringify(p) === fs.readFileSync(path.join(run, "proposal.json"), "utf8");
    } catch (e) { p = { decision: e.message, failed: [] }; }
    if (!same) bad++;
    console.log(`${same ? "MATCH   " : "MISMATCH"} ${network}/${name}: ${p.decision}${p.failed.length ? ` (${p.failed.join("; ")})` : ""}`);
  }
}
console.log(`${count - bad} of ${count} runs reproduced`);
if (bad || !count) process.exit(1);
