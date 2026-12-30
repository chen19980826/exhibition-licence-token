const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const DAY = 86400;
const gbp = (n) => ethers.parseEther(String(n));
const id = (s) => ethers.id(s);
const State = { None: 0n, Issued: 1n, Active: 2n, Closed: 3n, Redeemed: 4n, Refunded: 5n };
const DOC = id("SIMULATED authorisation v1");

/** Deploy, fund A and B with 200 tGBP each, and register a fresh authorisation for 3 licences. */
async function deploy() {
  const [admin, licensor, approver, operator, a, b, outsider] = await ethers.getSigners();
  const token = await ethers.deployContract("TestGBP", [admin.address]);
  const c = await ethers.deployContract("ExhibitionLicence", [
    "Malenia Exhibition Licence (Simulated)", "MEL-SIM", token.target,
    admin.address, licensor.address, approver.address, operator.address,
  ]);
  for (const h of [a, b]) {
    await token.mint(h.address, gbp(200));
    await token.connect(h).approve(c.target, gbp(200));
    await c.setEligible(h.address, true);
  }
  const now = await time.latest();
  const validUntil = now + 730 * DAY;
  await c.connect(licensor).attestAuthorisation(DOC, 3, validUntil, now);
  return { admin, licensor, approver, operator, a, b, outsider, token, c, validUntil };
}

const makeIntent = (name, recipient, over = {}) => ({
  requestId: id(name), recipient: recipient.address, fee: gbp(60),
  authorisationHash: DOC, evidenceHash: id(`evidence ${name}`), ...over,
});

async function issue(x, name, recipient, over) {
  const intent = makeIntent(name, recipient, over);
  await x.c.connect(x.approver).approveIssue(intent);
  await x.c.connect(x.operator).issue(intent);
  return x.c.lastTokenId();
}

module.exports = { DAY, gbp, id, State, DOC, deploy, makeIntent, issue };
