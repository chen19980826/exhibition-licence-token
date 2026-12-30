const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { DAY, gbp, id, DOC, deploy, makeIntent, issue } = require("./helpers");

/** Approve an intent, then expect its execution to fail with the named error and change nothing. */
async function rejects(x, intent, error, sender = x.operator) {
  await x.c.connect(x.approver).approveIssue(intent);
  await rejectsNow(x, intent, error, sender);
}
async function rejectsNow(x, intent, error, sender = x.operator) {
  const before = [await x.c.lastTokenId(), await x.token.balanceOf(x.c.target)];
  await expect(x.c.connect(sender).issue(intent)).to.be.revertedWithCustomError(x.c, error);
  expect([await x.c.lastTokenId(), await x.token.balanceOf(x.c.target)]).to.deep.equal(before);
}

describe("Feature A: issuance bound to the authorisation", () => {
  it("rejects an authorisation too short for window plus term", async () => {
    const x = await loadFixture(deploy);
    const now = await time.latest();
    await x.c.connect(x.licensor).attestAuthorisation(id("short"), 3, now + 454 * DAY, now);
    await rejects(x, makeIntent("r", x.a, { authorisationHash: id("short") }), "AuthorisationTooShort");
  });
  it("rejects a document that is not the current one, or was withdrawn", async () => {
    const x = await loadFixture(deploy);
    await rejects(x, makeIntent("r1", x.a, { authorisationHash: id("altered file") }), "AuthorisationNotCurrent");
    await x.c.connect(x.licensor).withdrawAuthorisation(DOC);
    await rejects(x, makeIntent("r2", x.a), "AuthorisationIsWithdrawn");
  });
  it("does not let terms change under the same document, or a withdrawn one return", async () => {
    const { c, licensor, validUntil } = await loadFixture(deploy);
    const now = await time.latest();
    const L = c.connect(licensor);
    await expect(L.attestAuthorisation(DOC, 9, validUntil, now)).to.be.revertedWithCustomError(c, "AuthorisationTermsChanged");
    await expect(L.attestAuthorisation(id("n"), 1, validUntil, now + DAY)).to.be.revertedWithCustomError(c, "InvalidAuthorisation");
    await L.withdrawAuthorisation(DOC);
    await expect(L.attestAuthorisation(DOC, 3, validUntil, now)).to.be.revertedWithCustomError(c, "AuthorisationIsWithdrawn");
  });
});

describe("Feature B: escrow and exit", () => {
  it("does not mint if the fee cannot be collected", async () => {
    const x = await loadFixture(deploy);
    await x.token.connect(x.a).approve(x.c.target, gbp(59));
    await rejectsToken(x);
    async function rejectsToken(y) {
      const intent = makeIntent("r", y.a);
      await y.c.connect(y.approver).approveIssue(intent);
      await expect(y.c.connect(y.operator).issue(intent)).to.be.revertedWithCustomError(y.token, "ERC20InsufficientAllowance");
      expect(await y.c.lastTokenId()).to.equal(0n);
      expect(await y.c.requestUsed(intent.requestId)).to.equal(false);
    }
  });
  it("keeps redemption open while paused and after losing eligibility", async () => {
    const x = await loadFixture(deploy);
    await issue(x, "r1", x.a);
    await x.c.pause();
    await x.c.setEligible(x.a.address, false);
    await expect(x.c.connect(x.a).redeem(1)).to.changeTokenBalance(x.token, x.a, gbp(48));
  });
  it("allows only redemption after the 90-day window", async () => {
    const x = await loadFixture(deploy);
    await issue(x, "r1", x.a);
    await time.increase(90 * DAY + 1);
    const A = x.c.connect(x.a);
    await expect(A.activate(1, id("e"))).to.be.revertedWithCustomError(x.c, "ActivationWindowClosed");
    await expect(A.transferFrom(x.a.address, x.b.address, 1)).to.be.revertedWithCustomError(x.c, "ActivationWindowClosed");
    await expect(A.redeem(1)).to.changeTokenBalance(x.token, x.a, gbp(48));
  });
  it("blocks redeeming an active, foreign or already redeemed licence, and early close", async () => {
    const x = await loadFixture(deploy);
    await issue(x, "r1", x.a);
    await issue(x, "r2", x.a);
    await expect(x.c.connect(x.b).redeem(1)).to.be.revertedWithCustomError(x.c, "NotHolder");
    await x.c.connect(x.a).activate(1, id("e"));
    await expect(x.c.connect(x.a).redeem(1)).to.be.revertedWithCustomError(x.c, "WrongState");
    await expect(x.c.connect(x.a).activate(1, id("e2"))).to.be.revertedWithCustomError(x.c, "WrongState");
    await expect(x.c.close(1)).to.be.revertedWithCustomError(x.c, "NotExpired");
    await x.c.connect(x.a).redeem(2);
    await expect(x.c.connect(x.a).redeem(2)).to.be.revertedWithCustomError(x.c, "WrongState");
  });
});

describe("Feature C: controlled issuance", () => {
  it("rejects a duplicate request, both at approval and at execution", async () => {
    const x = await loadFixture(deploy);
    const intent = makeIntent("r1", x.a);
    const twin = makeIntent("r1", x.b); // same request ID, different recipient
    await x.c.connect(x.approver).approveIssue(twin);
    await x.c.connect(x.approver).approveIssue(intent);
    await x.c.connect(x.operator).issue(intent);
    await rejectsNow(x, intent, "RequestAlreadyUsed");
    await rejectsNow(x, twin, "RequestAlreadyUsed");
    await expect(x.c.connect(x.approver).approveIssue(intent)).to.be.revertedWithCustomError(x.c, "RequestAlreadyUsed");
  });
  it("rejects a stale attestation until the licensor confirms again", async () => {
    const x = await loadFixture(deploy);
    await time.increase(10 * DAY);
    const intent = makeIntent("r1", x.a);
    await rejects(x, intent, "AttestationStale");
    await x.c.connect(x.licensor).attestAuthorisation(DOC, 3, x.validUntil, await time.latest());
    await x.c.connect(x.operator).issue(intent);
  });
  it("rejects a stale document date supplied directly (the Sepolia demonstration)", async () => {
    const x = await loadFixture(deploy);
    const old = (await time.latest()) - 10 * DAY;
    await x.c.connect(x.licensor).attestAuthorisation(id("old"), 3, x.validUntil, old);
    await rejects(x, makeIntent("r1", x.a, { authorisationHash: id("old") }), "AttestationStale");
  });
  it("rejects an approval older than 24 hours", async () => {
    const x = await loadFixture(deploy);
    const intent = makeIntent("r1", x.a);
    await x.c.connect(x.approver).approveIssue(intent);
    await time.increase(DAY + 1);
    await rejectsNow(x, intent, "ApprovalExpired");
  });
  it("rejects missing, altered and revoked approvals", async () => {
    const x = await loadFixture(deploy);
    const intent = makeIntent("r1", x.a);
    await rejectsNow(x, intent, "NotApproved");
    await x.c.connect(x.approver).approveIssue(intent);
    await rejectsNow(x, { ...intent, recipient: x.b.address }, "NotApproved");
    await rejectsNow(x, { ...intent, evidenceHash: id("other evidence") }, "NotApproved");
    await rejectsNow(x, { ...intent, fee: gbp(1) }, "WrongFee");
    await x.c.connect(x.approver).revokeApproval(await x.c.hashIntent(intent));
    await rejectsNow(x, intent, "NotApproved");
  });
  it("stops one wallet from approving and executing, even with both roles", async () => {
    const x = await loadFixture(deploy);
    await x.c.grantRole(await x.c.OPERATOR_ROLE(), x.approver.address);
    await rejects(x, makeIntent("r1", x.a), "ApproverCannotExecute", x.approver);
  });
  it("ignores approvals from an approver whose role was removed", async () => {
    const x = await loadFixture(deploy);
    const intent = makeIntent("r1", x.a);
    await x.c.connect(x.approver).approveIssue(intent);
    await x.c.revokeRole(await x.c.APPROVER_ROLE(), x.approver.address);
    await rejectsNow(x, intent, "NotApproved");
  });
  it("refuses to deploy without separated roles", async () => {
    const { c, token, admin, licensor, approver } = await loadFixture(deploy);
    const F = await ethers.getContractFactory("ExhibitionLicence");
    await expect(F.deploy("n", "s", token.target, admin, licensor, approver, approver))
      .to.be.revertedWithCustomError(c, "RolesNotSeparated");
  });
});

describe("Eligibility, transfer limits, pause and access", () => {
  it("rejects ineligible recipients on issue and transfer", async () => {
    const x = await loadFixture(deploy);
    await rejects(x, makeIntent("r0", x.outsider), "NotEligible");
    await issue(x, "r1", x.a);
    await expect(x.c.connect(x.a).transferFrom(x.a.address, x.outsider.address, 1)).to.be.revertedWithCustomError(x.c, "NotEligible");
  });
  it("applies the same limits when an ERC-721 approved address moves the token", async () => {
    const x = await loadFixture(deploy);
    await issue(x, "r1", x.a);
    await x.c.connect(x.a).approve(x.outsider.address, 1);
    await expect(x.c.connect(x.outsider).transferFrom(x.a.address, x.outsider.address, 1)).to.be.revertedWithCustomError(x.c, "NotEligible");
    await x.c.connect(x.outsider)["safeTransferFrom(address,address,uint256)"](x.a.address, x.b.address, 1);
    expect(await x.c.ownerOf(1)).to.equal(x.b.address);
  });
  it("blocks transfer once active, and transfer or activation once withdrawn", async () => {
    const x = await loadFixture(deploy);
    await issue(x, "r1", x.a);
    await issue(x, "r2", x.a);
    const A = x.c.connect(x.a);
    await A.activate(1, id("e"));
    await expect(A.transferFrom(x.a.address, x.b.address, 1)).to.be.revertedWithCustomError(x.c, "WrongState");
    await x.c.connect(x.licensor).withdrawAuthorisation(DOC);
    await expect(A.transferFrom(x.a.address, x.b.address, 2)).to.be.revertedWithCustomError(x.c, "AuthorisationIsWithdrawn");
    await expect(A.activate(2, id("e"))).to.be.revertedWithCustomError(x.c, "AuthorisationIsWithdrawn");
  });
  it("pauses issue, transfer and activation", async () => {
    const x = await loadFixture(deploy);
    await issue(x, "r1", x.a);
    await x.c.pause();
    await rejects(x, makeIntent("r2", x.a), "EnforcedPause");
    await expect(x.c.connect(x.a).transferFrom(x.a.address, x.b.address, 1)).to.be.revertedWithCustomError(x.c, "EnforcedPause");
    await expect(x.c.connect(x.a).activate(1, id("e"))).to.be.revertedWithCustomError(x.c, "EnforcedPause");
    await x.c.unpause();
    await x.c.connect(x.a).activate(1, id("e"));
  });
  it("restricts every privileged function to its role", async () => {
    const x = await loadFixture(deploy);
    const o = x.c.connect(x.outsider);
    const intent = makeIntent("r", x.a);
    for (const call of [
      () => o.attestAuthorisation(DOC, 3, x.validUntil, 1), () => o.withdrawAuthorisation(DOC), () => o.setEligible(x.outsider.address, true),
      () => o.approveIssue(intent), () => o.revokeApproval(id("h")), () => o.issue(intent), () => o.pause(), () => o.unpause(),
      () => x.c.connect(x.operator).approveIssue(intent), () => x.c.connect(x.approver).issue(intent),
    ]) await expect(call()).to.be.revertedWithCustomError(x.c, "AccessControlUnauthorizedAccount");
    await expect(x.token.connect(x.outsider).mint(x.outsider.address, 1)).to.be.revertedWithCustomError(x.token, "OwnableUnauthorizedAccount");
  });
});
