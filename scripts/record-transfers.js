// Records the receipts of plain tGBP transfers and the balances after them. Read-only.
// Usage: node scripts/record-transfers.js config/sepolia.json <output.json> <txHash>...
const { ethers } = require("ethers");
const L = require("../agent/tools/lib");
(async () => {
  const [configPath, out, ...hashes] = process.argv.slice(2);
  const c = L.readJson(configPath);
  const p = new ethers.JsonRpcProvider(c.rpcUrl, c.chainId, { batchMaxCount: 1 });
  const token = new ethers.Contract(c.token, L.ABI.token, p);
  const role = (a) => Object.keys(c.wallets).find((k) => c.wallets[k].toLowerCase() === String(a).toLowerCase()) || a;
  const transferTopic = ethers.id("Transfer(address,address,uint256)");
  const transfers = [];
  for (const hash of hashes) {
    const r = await p.getTransactionReceipt(hash);
    if (!r || r.status !== 1) throw new Error(`${hash} did not succeed`);
    if (r.to.toLowerCase() !== c.token.toLowerCase() || r.logs.length !== 1 || r.logs[0].topics[0] !== transferTopic) throw new Error(`${hash} is not a plain tGBP transfer`);
    const [from, to] = r.logs[0].topics.slice(1).map((t) => ethers.getAddress(ethers.dataSlice(t, 12)));
    const time = new Date((await p.getBlock(r.blockNumber)).timestamp * 1000).toISOString();
    transfers.push({ block: r.blockNumber, time, tx: hash, status: r.status, sender: role(r.from), from: role(from), to: role(to), tGBP: ethers.formatEther(r.logs[0].data) });
  }
  const block = await p.getBlockNumber();
  const balance = async (a) => ethers.formatEther(await token.balanceOf(a, { blockTag: block }));
  const balances = {};
  for (const [name, a] of [...Object.entries(c.wallets), ["escrow", c.licence], ...transfers.map((t) => [t.to, t.to])]) balances[name] = await balance(a);
  L.writeJson(out, { chainId: c.chainId, token: c.token, transfers, balancesAtBlock: block, balances });
  console.log(transfers, balances);
  process.exit();
})().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
