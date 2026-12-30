// Shared, read-only helpers for the review tools. Nothing here can sign or send a transaction.
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const ROOT = path.join(__dirname, "../..");
const ABI = {
  licence: require("../abi/ExhibitionLicence.json"),
  token: require("../abi/TestGBP.json"),
};
const READ_METHODS = new Set([
  "eth_chainId", "eth_blockNumber", "eth_getBlockByNumber", "eth_getCode", "eth_call",
  "eth_getTransactionByHash", "eth_getTransactionReceipt", "eth_getLogs", "net_version",
]);

class ReadOnlyProvider extends ethers.JsonRpcProvider {
  async _send(payload) {
    for (const p of Array.isArray(payload) ? payload : [payload]) {
      if (!READ_METHODS.has(p.method)) throw new Error(`Blocked RPC method: ${p.method}`);
    }
    return super._send(payload);
  }
}

function args() {
  const out = {};
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith("--")) throw new Error(`Unexpected argument: ${a[i]}`);
    const next = a[i + 1];
    if (next === undefined || next.startsWith("--")) out[a[i].slice(2)] = true;
    else { out[a[i].slice(2)] = next; i++; }
  }
  return out;
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const stringify = (v) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x), 2) + "\n";
const writeJson = (f, v) => fs.writeFileSync(f, stringify(v));
const hashFile = (f) => ethers.keccak256(fs.readFileSync(f));
const dayToUnix = (d) => Date.parse(`${d}T00:00:00Z`) / 1000;

/** Connect, and stop unless chain, code and settlement token match the configuration. */
async function connect(config) {
  const provider = new ReadOnlyProvider(process.env.RPC_URL || config.rpcUrl, undefined, { batchMaxCount: 1 });
  const chainId = Number((await provider.getNetwork()).chainId);
  if (chainId !== config.chainId) throw new Error(`Wrong chain: ${chainId}, expected ${config.chainId}`);
  if ((await provider.getCode(config.licence)) === "0x") throw new Error("No contract at the configured address");
  const licence = new ethers.Contract(config.licence, ABI.licence, provider);
  const token = new ethers.Contract(config.token, ABI.token, provider);
  if ((await licence.settlementToken()) !== ethers.getAddress(config.token)) throw new Error("Settlement token mismatch");
  return { provider, licence, token };
}

/** Append one line per tool call, so the run folder shows what was actually executed. */
function log(run, tool, input, output) {
  const entry = { at: new Date().toISOString(), tool, input, output };
  fs.appendFileSync(path.join(run, "tool-log.jsonl"), JSON.stringify(entry, (_, x) => (typeof x === "bigint" ? x.toString() : x)) + "\n");
  process.stdout.write(stringify({ tool, ...output }));
}

function main(fn) {
  fn().catch((e) => { console.error(`STOP: ${e.shortMessage || e.message}`); process.exit(1); });
}

module.exports = { ROOT, ABI, ReadOnlyProvider, args, readJson, writeJson, stringify, hashFile, dayToUnix, connect, log, main };
