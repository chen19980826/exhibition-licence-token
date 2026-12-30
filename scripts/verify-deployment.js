// Compare deployed code with the tested build and record the deployment transaction. Read-only.
// Usage: node scripts/verify-deployment.js config/<network>.json <TestGBP|ExhibitionLicence> <address>
const path = require("path");
const { ethers } = require("ethers");
const { ROOT, ABI, ReadOnlyProvider, readJson } = require("../agent/tools/lib");

// The trailing metadata hash depends on source file names, so compare the executable part only.
const strip = (h) => h.replace(/^0x/, "").replace(/a2646970667358221220[0-9a-f]{64}64736f6c6343[0-9a-f]{6}0033$/, "");

async function verify(config, name, address) {
  address = ethers.getAddress(address);
  const p = new ReadOnlyProvider(process.env.RPC_URL || config.rpcUrl, config.chainId, { batchMaxCount: 1 });
  const chainId = Number(await p.send("eth_chainId", []));
  const code = await p.getCode(address);
  if (code === "0x") throw new Error("No contract at this address on this network");
  const art = readJson(path.join(ROOT, `artifacts/contracts/${name}.sol/${name}.json`));
  // Constructor-set immutables are zero in the build output; blank the same positions on chain.
  const build = strip(art.deployedBytecode);
  let chain = strip(code);
  let filled = 0;
  if (build.length === chain.length) {
    chain = chain.replace(/[\s\S]/g, (c) => c);
    const out = chain.split("");
    for (const m of build.matchAll(/7f0{64}/g)) {
      for (let i = m.index + 2; i < m.index + 66; i++) out[i] = "0";
      filled++;
    }
    chain = out.join("");
  }
  const abi = name === "TestGBP" ? ABI.token : ABI.licence;
  const c = new ethers.Contract(address, abi, p);
  const head = await p.getBlockNumber();
  const topic = c.interface.getEvent(name === "TestGBP" ? "OwnershipTransferred" : "RoleGranted").topicHash;
  let logs = [];
  for (let to = head; to > head - 20000 && !logs.length; to -= 2000) logs = await p.getLogs({ address, topics: [topic], fromBlock: to - 1999, toBlock: to });
  const receipt = logs.length ? await p.getTransactionReceipt(logs[0].transactionHash) : null;
  const w = config.wallets;
  const settings = {};
  if (name === "TestGBP") {
    settings["owner is ADMIN"] = (await c.owner()) === w.ADMIN;
    settings["symbol is tGBP, 18 decimals"] = (await c.symbol()) === "tGBP" && (await c.decimals()) === 18n;
  } else {
    const id = ethers.id;
    settings["settlement token is configured TestGBP"] = (await c.settlementToken()) === config.token;
    for (const [role, who] of [["LICENSOR_ROLE", "LICENSOR"], ["REGISTRAR_ROLE", "ADMIN"], ["APPROVER_ROLE", "APPROVER"], ["OPERATOR_ROLE", "OPERATOR"]]) settings[`${role} is ${who}`] = await c.hasRole(id(role), w[who]);
    settings["DEFAULT_ADMIN_ROLE is ADMIN"] = await c.hasRole(ethers.ZeroHash, w.ADMIN);
    settings["payout addresses"] = (await c.licensorPayout()) === w.LICENSOR && (await c.issuerPayout()) === w.OPERATOR;
    settings["name and symbol"] = (await c.name()) === "Malenia Exhibition Licence (Simulated)" && (await c.symbol()) === "MEL-SIM";
  }
  return {
    contract: name, address, chainId, codeMatchesTestedBuild: chain === build, immutablePositionsIgnored: filled, settings,
    deployment: receipt && { tx: receipt.hash, block: receipt.blockNumber, from: receipt.from, created: receipt.contractAddress, status: receipt.status, gasUsed: receipt.gasUsed.toString() },
  };
}
if (require.main === module) {
  const [cfg, name, address] = process.argv.slice(2);
  verify(readJson(cfg), name, address).then((r) => { console.log(JSON.stringify(r, null, 2)); process.exit(); }, (e) => { console.error(e.shortMessage || e.message); process.exit(1); });
}
