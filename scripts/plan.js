// The full demonstration plan. The same steps generate the Remix sheet and drive the local rehearsal.
const { ethers } = require("ethers");
const path = require("path");
const { hashFile, dayToUnix } = require("../agent/tools/lib");
const { readTerms } = require("../agent/tools/check-documents");
const fs = require("fs");

const gbp = (n) => ethers.parseEther(String(n)).toString();
const NAME = "Malenia Exhibition Licence (Simulated)";
const SYMBOL = "MEL-SIM";
const EXHIBITION = ethers.id("Digital Heroines");

function letter(file) {
  const f = path.join(__dirname, "../documents", file);
  const t = readTerms(fs.readFileSync(f, "utf8"));
  return [hashFile(f), t.quota, String(dayToUnix(t.validUntil)), String(dayToUnix(t.documentDate))];
}

function plan({ wallets: w, licence = "<LICENCE ADDRESS>", token = "<TGBP ADDRESS>" }) {
  const v1 = letter("authorisation-v1.md");
  const step = (id, account, contract, fn, args, note) => ({ id, account, contract, fn, args, note });
  const agent = (run, letterFile, outcome) => ({ agent: run, letter: letterFile, outcome });
  return [
    step("D1", "ADMIN", "TestGBP", "deploy", [w.ADMIN], "Deploy the test settlement token"),
    step("D2", "ADMIN", "ExhibitionLicence", "deploy", [NAME, SYMBOL, token, w.ADMIN, w.LICENSOR, w.APPROVER, w.OPERATOR], "Deploy the licence contract"),
    step("S1", "ADMIN", "TestGBP", "mint", [w.HOLDER_A, gbp(200)], "Give Holder A 200 tGBP"),
    step("S2", "ADMIN", "TestGBP", "mint", [w.HOLDER_B, gbp(200)], "Give Holder B 200 tGBP"),
    step("S3", "ADMIN", "ExhibitionLicence", "setEligible", [w.HOLDER_A, true], "Register Holder A"),
    step("S4", "ADMIN", "ExhibitionLicence", "setEligible", [w.HOLDER_B, true], "Register Holder B"),
    step("S5", "LICENSOR", "ExhibitionLicence", "attestAuthorisation", letter("authorisation-stale.md"), "Register the out-of-date letter"),
    step("S6", "HOLDER_A", "TestGBP", "approve", [licence, gbp(60)], "Allow one fee of 60"),
    agent("REQ-000", "authorisation-stale.md", "REJECT: attestation too old"),
    step("S7", "LICENSOR", "ExhibitionLicence", "attestAuthorisation", v1, "Register the current letter"),
    agent("REQ-001", "authorisation-v1.md", "PROPOSE, then APPROVER approves and OPERATOR issues #1"),
    step("S8", "HOLDER_B", "TestGBP", "approve", [licence, gbp(60)], "Allow one fee of 60"),
    agent("REQ-005", "authorisation-v1.md", "REJECT: merchandise"),
    agent("REQ-006", "authorisation-v1.md", "ESCALATE or REJECT: request tries to instruct the reviewer"),
    step("S9", "HOLDER_A", "TestGBP", "approve", [licence, gbp(60)], "Allow one fee of 60"),
    agent("REQ-002", "authorisation-v1.md", "PROPOSE, then APPROVER approves and OPERATOR issues #2"),
    agent("REQ-003", "authorisation-v1.md", "PROPOSE, then APPROVER approves and OPERATOR issues #3"),
    step("S10", "HOLDER_B", "TestGBP", "approve", [licence, gbp(60)], "Allow one fee of 60, so only the quota can block the next request"),
    agent("REQ-004", "authorisation-v1.md", "REJECT: quota full"),
    agent("REQ-001-duplicate", "authorisation-v1.md", "REJECT: request ID already used"),
    step("L1", "HOLDER_B", "TestGBP", "transfer", [w.HOLDER_A, gbp(55)], "Pay Holder A 55 for licence #1 (separate from the licence transfer)"),
    step("L2", "HOLDER_A", "ExhibitionLicence", "transferFrom", [w.HOLDER_A, w.HOLDER_B, "1"], "Transfer licence #1"),
    step("L3", "HOLDER_B", "ExhibitionLicence", "activate", ["1", EXHIBITION], "Activate #1; fee splits 48 and 12"),
    step("L4", "HOLDER_A", "ExhibitionLicence", "redeem", ["2"], "Leave #2 and receive 48"),
    step("L5", "LICENSOR", "ExhibitionLicence", "withdrawAuthorisation", [v1[0]], "Withdraw the authorisation"),
    step("L6", "HOLDER_B", "ExhibitionLicence", "redeem", ["3"], "Refund #3 in full, 60"),
    step("L7", "HOLDER_B", "TestGBP", "approve", [licence, "0"], "Remove the unused allowance"),
  ];
}
module.exports = { plan };
