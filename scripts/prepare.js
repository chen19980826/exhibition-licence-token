// Write the request files and the Remix step sheet for one network. Uses public addresses only.
// Usage: node scripts/prepare.js config/<network>.json
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");
const { readJson, writeJson, ROOT } = require("../agent/tools/lib");
const { plan } = require("./plan");

const config = readJson(process.argv[2]);
const seen = new Set();
for (const r of ["ADMIN", "LICENSOR", "APPROVER", "OPERATOR", "HOLDER_A", "HOLDER_B"]) {
  const a = config.wallets[r];
  if (!ethers.isAddress(a)) throw new Error(`${r} is not a valid public address`);
  if (seen.has(a.toLowerCase())) throw new Error(`${r} repeats another role's address`);
  seen.add(a.toLowerCase());
  config.wallets[r] = ethers.getAddress(a);
}
const dir = path.join(ROOT, "requests", config.network);
fs.mkdirSync(dir, { recursive: true });
const tpl = path.join(ROOT, "requests/templates");
for (const f of fs.readdirSync(tpl)) {
  const r = readJson(path.join(tpl, f));
  writeJson(path.join(dir, f), { ...r, recipient: config.wallets[r.recipient] });
}
const show = (v) => (Array.isArray(v) ? v.map((x) => `\`${x}\``).join("<br>") : v);
const rows = plan({ wallets: config.wallets, licence: config.licence || undefined, token: config.token || undefined });
let md = `# Remix steps: ${config.network}\n\nChain ID ${config.chainId}. Enter the arguments in the order shown. Check the account and network in MetaMask before each signature.\n\n| Step | Account | Contract and function | Arguments | Purpose |\n| --- | --- | --- | --- | --- |\n`;
for (const s of rows) {
  md += s.agent
    ? `| Agent | none | review \`${s.agent}\` with \`${s.letter}\` | | ${s.outcome} |\n`
    : `| ${s.id} | ${s.account} | ${s.contract}.${s.fn} | ${show(s.args)} | ${s.note} |\n`;
}
md += "\nFor each PROPOSE decision, paste `remixInput` from that run's `proposal.json` into `approveIssue` (APPROVER), then into `issue` (OPERATOR).\n";
fs.writeFileSync(path.join(ROOT, "remix", `steps-${config.network}.md`), md);
console.log(`Wrote requests/${config.network}/ and remix/steps-${config.network}.md`);
