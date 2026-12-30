const { expect } = require("chai");
const fs = require("fs");
const path = require("path");
const { runGate } = require("../agent/tools/gate");
const { readJson } = require("../agent/tools/lib");

const run = path.join(__dirname, "../runs/local/REQ-001");
const f = (n) => readJson(path.join(run, n));
const base = () => ({
  config: { ...readJson(path.join(__dirname, "../config/local.json")), licence: f("state.json").licence },
  request: f("request.json"), documents: f("documents.json"), state: f("state.json"), review: f("review.json"),
  letterText: fs.readFileSync(path.join(run, "letter.md"), "utf8"),
});

describe("Deterministic gate", () => {
  it("proposes the recorded valid request", () => {
    expect(runGate(base()).decision).to.equal("PROPOSE");
  });
  const cases = [
    ["wrong chain", "chain and contract", (x) => { x.state.chainId = 1; }],
    ["paused contract", "contract not paused", (x) => { x.state.paused = true; }],
    ["altered letter", "letter hash is the current on-chain hash", (x) => { x.documents.letterHash = "0x00"; }],
    ["terms differ from chain", "letter terms match the chain", (x) => { x.documents.terms.quota = "5"; }],
    ["withdrawn authorisation", "authorisation not withdrawn", (x) => { x.state.authorisation.withdrawn = true; }],
    ["stale attestation", "attestation at most 7 days old", (x) => { x.state.blockTimestamp += 8 * 86400; }],
    ["short authorisation", "at least 455 days of authorisation left", (x) => { x.state.blockTimestamp += 400 * 86400; }],
    ["full quota", "quota available", (x) => { x.state.outstanding = "3"; }],
    ["used request ID", "request ID unused", (x) => { x.state.requestUsed = true; }],
    ["future request date", "request at most 7 days old", (x) => { x.request.requestedAt = "2027-02-01"; }],
    ["ineligible recipient", "recipient eligible", (x) => { x.state.recipientEligible = false; }],
    ["wrong fee", "fee matches the contract", (x) => { x.request.feeTGBP = "59"; }],
    ["insufficient balance", "recipient has the fee", (x) => { x.state.recipientBalance = "1"; }],
    ["allowance above one fee", "allowance equals the fee", (x) => { x.state.recipientAllowance = "120000000000000000000"; }],
    ["invented quote", "agent quotes exist in the files", (x) => { x.review.quotes[0].text = "This text is not in the request."; }],
    ["missing letter quote", "agent review is complete", (x) => { x.review.quotes = x.review.quotes.filter((q) => q.source === "request"); }],
    ["unexpected field", "request format", (x) => { x.request.approved = "yes"; }],
  ];
  for (const [name, check, change] of cases) {
    it(`rejects ${name} although the agent recommends APPROVE`, () => {
      const x = base();
      change(x);
      const r = runGate(x);
      expect(r.decision).to.equal("REJECT");
      expect(r.failed).to.include(check);
    });
  }
  it("lets the agent be stricter than the programs", () => {
    for (const [rec, out] of [["REJECT", "REJECT"], ["ESCALATE", "ESCALATE"]]) {
      const x = base();
      x.review.recommendation = rec;
      expect(runGate(x)).to.include({ decision: out });
    }
  });
});
