// Checks the seven lifecycle transactions against the plan. Read-only.
// For each one it saves the receipt and the state at the block before and the block of the transaction.
// Usage: node scripts/reconcile-lifecycle.js <config> <fromBlock> <output.json>
const { ethers } = require("ethers");
const L = require("../agent/tools/lib");

const E18 = 10n ** 18n;
const STATES = ["None", "Issued", "Active", "Closed", "Redeemed", "Refunded"];

L.main(async () => {
  const [configPath, fromBlock, out] = process.argv.slice(2);
  const c = L.readJson(configPath);
  const { provider: p, licence, token } = await L.connect(c);
  const W = c.wallets;
  const role = (a) => Object.keys(W).find((k) => W[k].toLowerCase() === a.toLowerCase()) || a;

  async function state(block) {
    const o = { blockTag: block };
    const s = { block, tGBP: {}, licences: {} };
    for (const n of ["LICENSOR", "OPERATOR", "HOLDER_A", "HOLDER_B"]) s.tGBP[n] = ethers.formatUnits(await token.balanceOf(W[n], o), 18);
    s.tGBP.escrow = ethers.formatUnits(await token.balanceOf(c.licence, o), 18);
    s.escrowRequired = ethers.formatUnits(await licence.escrowRequired(o), 18);
    s.outstanding = Number(await licence.outstanding(o));
    s.allowanceB = ethers.formatUnits(await token.allowance(W.HOLDER_B, c.licence, o), 18);
    s.withdrawn = (await licence.authorisations(await licence.currentAuthorisation(o), o)).withdrawn;
    for (const id of [1, 2, 3]) {
      const l = await licence.licences(id, o);
      let owner = null;
      try { owner = role(await licence.ownerOf(id, o)); } catch (e) { if (e.revert?.name !== "ERC721NonexistentToken") throw e; }
      s.licences[id] = { state: STATES[Number(l.state)], owner, activatedAt: Number(l.activatedAt), expiresAt: Number(l.expiresAt), exhibitionId: l.exhibitionId };
    }
    return s;
  }

  // Every transaction since fromBlock that touched either contract, in order.
  const latest = await p.getBlockNumber();
  const txs = new Map();
  for (const k of [token, licence]) for (const e of await k.queryFilter("*", Number(fromBlock), latest)) txs.set(e.transactionHash, e.blockNumber);
  const ordered = [...txs].sort((a, b) => a[1] - b[1]);

  const d = (s0, s1, n) => ethers.parseUnits(s1.tGBP[n], 18) - ethers.parseUnits(s0.tGBP[n], 18);
  const plan = [
    ["Holder B pays Holder A 55 tGBP", "HOLDER_B", "transfer", (a, b) => ({ "A received 55": d(a, b, "HOLDER_A") === 55n * E18, "B paid 55": d(a, b, "HOLDER_B") === -55n * E18 })],
    ["Holder B clears the allowance", "HOLDER_B", "approve", (a, b) => ({ "allowance went from 60 to 0": a.allowanceB === "60.0" && b.allowanceB === "0.0" })],
    ["Holder A transfers licence #1 to Holder B", "HOLDER_A", "transferFrom", (a, b) => ({ "owner changed from A to B": a.licences[1].owner === "HOLDER_A" && b.licences[1].owner === "HOLDER_B", "escrow unchanged": d(a, b, "escrow") === 0n })],
    ["Holder A leaves licence #2", "HOLDER_A", "redeem", (a, b) => ({ "A received 48": d(a, b, "HOLDER_A") === 48n * E18, "operator received 12": d(a, b, "OPERATOR") === 12n * E18, "token #2 burned and marked Redeemed": b.licences[2].owner === null && b.licences[2].state === "Redeemed", "outstanding fell by 1": b.outstanding === a.outstanding - 1 })],
    ["Holder B activates licence #1", "HOLDER_B", "activate", (a, b) => ({ "licensor received 48": d(a, b, "LICENSOR") === 48n * E18, "operator received 12": d(a, b, "OPERATOR") === 12n * E18, "term is 365 days": b.licences[1].expiresAt - b.licences[1].activatedAt === 365 * 86400, "exhibition recorded": b.licences[1].exhibitionId === ethers.id("Digital Heroines") })],
    ["Licensor withdraws the authorisation", "LICENSOR", "withdrawAuthorisation", (a, b) => ({ "authorisation withdrawn": !a.withdrawn && b.withdrawn, "active licence #1 unchanged": JSON.stringify(a.licences[1]) === JSON.stringify(b.licences[1]) })],
    ["Holder B leaves licence #3 after withdrawal", "HOLDER_B", "redeem", (a, b) => ({ "B received the full 60": d(a, b, "HOLDER_B") === 60n * E18, "operator received 0": d(a, b, "OPERATOR") === 0n, "token #3 burned and marked Refunded": b.licences[3].owner === null && b.licences[3].state === "Refunded" })],
  ];
  if (ordered.length !== plan.length) throw new Error(`Expected ${plan.length} transactions, found ${ordered.length}`);

  const steps = [];
  for (const [i, [tx, block]] of ordered.entries()) {
    const [title, sender, fn, check] = plan[i];
    const receipt = await p.getTransactionReceipt(tx);
    const sent = await p.getTransaction(tx);
    const k = receipt.to === ethers.getAddress(c.token) ? token : licence;
    const call = k.interface.parseTransaction({ data: sent.data });
    const before = await state(block - 1);
    const after = await state(block);
    const checks = {
      "transaction succeeded": receipt.status === 1,
      "expected sender and function": role(receipt.from) === sender && call.name === fn,
      ...check(before, after),
      "escrow equals fees of unactivated licences": after.tGBP.escrow === after.escrowRequired,
    };
    steps.push({ step: i + 1, title, tx, block, sender, function: call.signature, args: call.args.toArray().map(String), gasUsed: receipt.gasUsed, checks, before, after });
    console.log(`${Object.values(checks).every(Boolean) ? "OK  " : "FAIL"} ${i + 1} ${title}`, JSON.stringify(checks));
  }

  // Read-only calls at the final block. They show what the contract refuses now.
  const end = await p.getBlockNumber();
  const intent = JSON.parse(L.readJson("runs/sepolia/REQ-001/proposal.json").remixInput);
  const refused = [];
  for (const [title, from, fn, a] of [
    ["Transfer the active licence #1", "HOLDER_B", "transferFrom", [W.HOLDER_B, W.HOLDER_A, 1]],
    ["Ask for a refund on the active licence #1", "HOLDER_B", "redeem", [1]],
    ["Ask for a second refund on licence #3", "HOLDER_B", "redeem", [3]],
    ["Issue a new licence under the withdrawn authorisation", "OPERATOR", "issue", [[ethers.id("REQ-007"), ...intent.slice(1)]]],
  ]) {
    let answer = "call succeeded";
    try { await licence[fn].staticCall(...a, { from: W[from], blockTag: end }); } catch (e) {
      if (!e.revert) throw e;
      answer = `reverts with ${e.revert.name}(${e.revert.args.toArray().join(", ")})`;
    }
    refused.push({ title, from, function: fn, answer });
    console.log("SIM ", title, "->", answer);
  }

  const final = await state(end);
  const total = Object.values(final.tGBP).reduce((s, v) => s + ethers.parseUnits(v, 18), 0n);
  const supply = await token.totalSupply({ blockTag: end });
  const finalChecks = {
    "HOLDER_A 183": final.tGBP.HOLDER_A === "183.0",
    "HOLDER_B 145": final.tGBP.HOLDER_B === "145.0",
    "LICENSOR 48": final.tGBP.LICENSOR === "48.0",
    "OPERATOR 24": final.tGBP.OPERATOR === "24.0",
    "escrow 0": final.tGBP.escrow === "0.0",
    "balances add up to the total supply of 400": total === supply && supply === 400n * E18,
    "licence #1 active and held by B": final.licences[1].owner === "HOLDER_B" && (await licence.isInForce(1, { blockTag: end })),
    "one licence outstanding": final.outstanding === 1,
  };
  console.log("FINAL", JSON.stringify(finalChecks));
  const reconciled = [...steps.map((s) => s.checks), finalChecks].every((x) => Object.values(x).every(Boolean));
  L.writeJson(out, { chainId: c.chainId, licence: c.licence, token: c.token, reconciled, steps, refusedAtEnd: { mode: "read-only calls, no transaction sent", block: end, calls: refused }, final, finalChecks });
  console.log("reconciled", reconciled);
  process.exit(reconciled ? 0 : 1);
});
