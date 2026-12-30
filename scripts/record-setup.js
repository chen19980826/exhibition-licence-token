// Records the receipts of the setup transactions sent from the six wallets. Read-only.
// Usage: node scripts/record-setup.js config/sepolia.json <fromBlock> <output.json>
const { ethers } = require("ethers");
const L = require("../agent/tools/lib");
(async () => {
  const [configPath, fromBlock, out] = process.argv.slice(2);
  const c = L.readJson(configPath);
  const p = new ethers.JsonRpcProvider(c.rpcUrl, c.chainId, { batchMaxCount: 1 });
  const role = (a) => Object.keys(c.wallets).find((k) => c.wallets[k].toLowerCase() === String(a).toLowerCase()) || a;
  const plain = (v) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));
  const rows = [];
  for (const [name, address, abi] of [["TestGBP", c.token, L.ABI.token], ["ExhibitionLicence", c.licence, L.ABI.licence]]) {
    for (const e of await new ethers.Contract(address, abi, p).queryFilter("*", Number(fromBlock))) {
      const r = await p.getTransactionReceipt(e.transactionHash);
      rows.push({ block: e.blockNumber, tx: e.transactionHash, status: r.status, sender: role(r.from), contract: name, event: e.fragment?.name, args: plain(e.args?.toArray() ?? []) });
    }
  }
  rows.sort((a, b) => a.block - b.block);
  L.writeJson(out, { chainId: c.chainId, fromBlock: Number(fromBlock), events: rows });
  for (const r of rows) console.log(r.block, r.sender, r.contract, r.event, "status", r.status);
  process.exit();
})().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
