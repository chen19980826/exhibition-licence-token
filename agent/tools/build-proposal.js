// Tool 3: run the gate. Only a PROPOSE decision produces content for the human approver.
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");
const L = require("./lib");
const { runGate } = require("./gate");

/** Recompute the whole proposal from the files saved in a run folder. */
function propose(run, config) {
  const f = (n) => path.join(run, n);
  const documents = L.readJson(f("documents.json"));
  if (L.hashFile(f("letter.md")) !== documents.letterHash || L.hashFile(f("request.json")) !== documents.requestHash) {
    throw new Error("A file changed after it was checked");
  }
  const request = L.readJson(f("request.json"));
  const result = runGate({
    config, request, documents, letterText: fs.readFileSync(f("letter.md"), "utf8"),
    state: L.readJson(f("state.json")), review: L.readJson(f("review.json")),
  });
  // One hash covers all evidence, so the on-chain approval points to exactly these files.
  const evidence = Object.fromEntries(["request.json", "letter.md", "documents.json", "state.json", "review.json"].map((n) => [n, L.hashFile(f(n))]));
  const evidenceHash = ethers.id(JSON.stringify(evidence));
  const proposal = { requestId: request.requestId, ...result, evidence, evidenceHash };
  if (result.decision === "PROPOSE") {
    const intent = {
      requestId: ethers.id(request.requestId), recipient: ethers.getAddress(request.recipient),
      fee: ethers.parseEther(request.feeTGBP).toString(), authorisationHash: documents.letterHash, evidenceHash,
    };
    proposal.target = { chainId: config.chainId, contract: config.licence, functions: ["approveIssue", "issue"] };
    proposal.intent = intent;
    proposal.remixInput = JSON.stringify(Object.values(intent));
  }
  return proposal;
}

if (require.main === module) L.main(async () => {
  const a = L.args();
  const proposal = propose(a.run, L.readJson(a.config));
  L.writeJson(path.join(a.run, "proposal.json"), proposal);
  L.log(a.run, "build-proposal", {}, proposal);
});
module.exports = { propose };
