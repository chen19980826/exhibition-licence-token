// Replays, read-only, an issue call made from the wrong wallet and records the contract's answer.
// Usage: node scripts/record-role-refusal.js <config> <run folder> <account> <block> <output.json>
const { ethers } = require("ethers");
const L = require("../agent/tools/lib");
(async () => {
  const [configPath, run, account, block, out] = process.argv.slice(2);
  const c = L.readJson(configPath);
  const p = new ethers.JsonRpcProvider(c.rpcUrl, c.chainId, { batchMaxCount: 1 });
  const k = new ethers.Contract(c.licence, L.ABI.licence, p);
  const intent = JSON.parse(L.readJson(`${run}/proposal.json`).remixInput);
  let answer = "call succeeded";
  try {
    await k.issue.staticCall(intent, { from: c.wallets[account], blockTag: Number(block) });
  } catch (e) {
    const d = e.data ? k.interface.parseError(e.data) : null;
    if (!d) throw e;
    answer = { error: d.name, args: d.args.toArray().map(String), operatorRole: ethers.id("OPERATOR_ROLE") };
  }
  const result = { mode: "read-only call, no transaction sent", chainId: c.chainId, block: Number(block), from: account, function: "issue", request: L.readJson(`${run}/request.json`).requestId, answer };
  L.writeJson(out, result);
  console.log(JSON.stringify(result, null, 1));
  process.exit();
})().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
