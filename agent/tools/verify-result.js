// Tool 4: after the human acts, compare the chain with the proposal; or record how the contract
// itself answers a rejected request, using a read-only simulation from the operator's address.
const path = require("path");
const { ethers } = require("ethers");
const L = require("./lib");
const { snapshot } = require("./read-state");

L.main(async () => {
  const a = L.args();
  const config = L.readJson(a.config);
  const request = L.readJson(path.join(a.run, "request.json"));
  const proposal = L.readJson(path.join(a.run, "proposal.json"));
  const { provider, licence } = await L.connect(config);
  let result;

  if (a.simulate) {
    const documents = L.readJson(path.join(a.run, "documents.json"));
    const intent = proposal.intent ?? {
      requestId: ethers.id(request.requestId), recipient: request.recipient, fee: ethers.parseEther(request.feeTGBP),
      authorisationHash: documents.letterHash, evidenceHash: proposal.evidenceHash,
    };
    const block = await provider.getBlockNumber();
    let response = "would succeed";
    try {
      await licence.issue.staticCall(intent, { from: config.wallets.OPERATOR, blockTag: block });
    } catch (e) {
      if (!e.revert) throw e;
      response = `reverts with ${e.revert.name}(${e.revert.args.join(", ")})`;
    }
    result = { mode: "simulation, no transaction sent", blockNumber: block, gateDecision: proposal.decision, contractResponse: response };
  } else {
    if (proposal.decision !== "PROPOSE") throw new Error("This request was not proposed, so no issue transaction should exist");
    const receipt = await provider.getTransactionReceipt(a.tx);
    if (!receipt) throw new Error("Receipt not found");
    const events = receipt.logs.filter((l) => l.address === config.licence).map((l) => licence.interface.parseLog(l)).filter(Boolean);
    const issued = events.find((e) => e.name === "LicenceIssued");
    const before = JSON.parse(L.stringify(await snapshot(config, request, receipt.blockNumber - 1)));
    const after = JSON.parse(L.stringify(await snapshot(config, request, receipt.blockNumber)));
    const diff = (k) => BigInt(after[k]) - BigInt(before[k]);
    const fee = BigInt(before.fee);
    const expected = proposal.intent;
    const checks = {
      "transaction succeeded": receipt.status === 1,
      "sent to the configured contract": receipt.to === config.licence,
      "event matches the approved request": issued?.args.requestId === expected.requestId && issued?.args.recipient === expected.recipient,
      "event matches the approved content": issued?.args.intentHash === await licence.hashIntent(expected),
      "recipient holds the new token": issued ? (await licence.ownerOf(issued.args.tokenId, { blockTag: receipt.blockNumber })) === expected.recipient : false,
      "outstanding rose by 1": diff("outstanding") === 1n,
      "escrow rose by 60 tGBP": diff("escrowBalance") === fee,
      "recipient paid 60 tGBP": diff("recipientBalance") === -fee,
      "escrow covers all unactivated licences": BigInt(after.escrowBalance) >= BigInt(after.escrowRequired),
      "request ID is now used": after.requestUsed === true,
    };
    result = {
      mode: "transaction", tx: a.tx, blockNumber: receipt.blockNumber, tokenId: issued?.args.tokenId.toString(),
      reconciled: Object.values(checks).every(Boolean), checks, before, after,
    };
  }
  L.writeJson(path.join(a.run, "result.json"), result);
  L.log(a.run, "verify-result", { tx: a.tx, simulate: a.simulate }, result);
  if (result.reconciled === false) process.exitCode = 1;
});
