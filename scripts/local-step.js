// Execute one plan step, or one approved proposal, on a LOCAL chain with unlocked test accounts.
// Usage: node scripts/local-step.js <step id> | approve <run> | issue <run>
const { ethers } = require("ethers");
const path = require("path");
const { readJson, writeJson, ABI, ROOT } = require("../agent/tools/lib");
const { plan } = require("./plan");

(async () => {
  const file = path.join(ROOT, "config/local.json");
  const config = readJson(file);
  const provider = new ethers.JsonRpcProvider(config.rpcUrl);
  if (Number((await provider.getNetwork()).chainId) !== 31337) throw new Error("Local chain only");
  const abi = { ExhibitionLicence: ABI.licence, TestGBP: ABI.token };
  const at = { ExhibitionLicence: config.licence, TestGBP: config.token };
  const [cmd, run] = process.argv.slice(2);
  let s;
  if (run) {
    const p = readJson(path.join(ROOT, "runs/local", run, "proposal.json"));
    s = { id: `${cmd} ${run}`, account: cmd === "approve" ? "APPROVER" : "OPERATOR", contract: "ExhibitionLicence", fn: cmd === "approve" ? "approveIssue" : "issue", args: [JSON.parse(p.remixInput)] };
  } else s = plan(config).find((x) => x.id === cmd);
  if (!s) throw new Error("Unknown step");
  const signer = await provider.getSigner(config.wallets[s.account]);
  let tx;
  if (s.fn === "deploy") {
    const art = readJson(path.join(ROOT, `artifacts/contracts/${s.contract}.sol/${s.contract}.json`));
    const c = await new ethers.ContractFactory(art.abi, art.bytecode, signer).deploy(...s.args);
    tx = c.deploymentTransaction();
    config[s.contract === "TestGBP" ? "token" : "licence"] = await c.getAddress();
    writeJson(file, config);
  } else tx = await new ethers.Contract(at[s.contract], abi[s.contract], signer)[s.fn](...s.args);
  const r = await tx.wait();
  console.log(`${s.id}: ${s.contract}.${s.fn} by ${s.account}, status ${r.status}, gas ${r.gasUsed}, tx ${r.hash}`);
})().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
