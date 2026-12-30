const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { DAY, gbp, id, State, DOC, deploy, issue, makeIntent } = require("./helpers");

describe("Lifecycle and reconciliation", () => {
  it("matches the worked example: 180 in, 180 out", async () => {
    const x = await loadFixture(deploy);
    const { c, token, licensor, operator, approver, a, b } = x;
    const bal = (h) => token.balanceOf(h.address ?? h.target);
    const check = async (escrow, outstanding) => {
      expect(await bal(c)).to.equal(gbp(escrow));
      expect(await c.escrowRequired()).to.equal(gbp(escrow));
      expect(await c.outstanding()).to.equal(outstanding);
    };

    // 1. Issue #1 and #2 to A, and #3 to B.
    await issue(x, "r1", a);
    await issue(x, "r2", a);
    await issue(x, "r3", b);
    await check(180, 3);

    // 2. A fourth request is rejected and nothing changes.
    const fourth = makeIntent("r4", b);
    await c.connect(approver).approveIssue(fourth);
    await expect(c.connect(operator).issue(fourth)).to.be.revertedWithCustomError(c, "QuotaExceeded");
    await check(180, 3);

    // 3. A sells #1 to B for 55. The payment is a separate, non-atomic transfer.
    await token.connect(b).transfer(a.address, gbp(55));
    await c.connect(a).transferFrom(a.address, b.address, 1);
    expect(await c.ownerOf(1)).to.equal(b.address);
    await check(180, 3);

    // 4. B activates #1.
    await c.connect(b).activate(1, id("exhibition-1"));
    expect(await bal(licensor)).to.equal(gbp(48));
    expect(await bal(operator)).to.equal(gbp(12));
    expect(await c.isInForce(1)).to.equal(true);
    await check(120, 3);

    // 5. A leaves #2 before activation.
    await c.connect(a).redeem(2);
    expect(await bal(operator)).to.equal(gbp(24));
    await check(60, 2);

    // 6. The authorisation is withdrawn; B gets a full refund on #3.
    await c.connect(licensor).withdrawAuthorisation(DOC);
    await c.connect(b).redeem(3);
    await check(0, 1);
    expect(await c.isInForce(1)).to.equal(true); // the active licence runs on

    // 7. #1 expires and anyone may close it.
    await time.increaseTo((await c.licences(1)).expiresAt);
    expect(await c.isInForce(1)).to.equal(false);
    await c.connect(x.outsider).close(1);
    await check(0, 0);

    // Reconciliation: net cost to A is 17 and to B is 55.
    expect(await bal(a)).to.equal(gbp(200 - 17));
    expect(await bal(b)).to.equal(gbp(200 - 55));
    expect(await bal(licensor)).to.equal(gbp(48));
    expect(await bal(operator)).to.equal(gbp(24));
    expect(await token.totalSupply()).to.equal(gbp(400));
    expect((await c.licences(1)).state).to.equal(State.Closed);
    expect((await c.licences(2)).state).to.equal(State.Redeemed);
    expect((await c.licences(3)).state).to.equal(State.Refunded);
  });

  it("frees a quota place after redemption and after close", async () => {
    const x = await loadFixture(deploy);
    for (const r of ["r1", "r2", "r3"]) await issue(x, r, x.a);
    await x.c.connect(x.a).redeem(1);
    await x.c.connect(x.a).activate(2, id("e"));
    expect(await issue(x, "r4", x.b)).to.equal(4n);
    await time.increase(365 * DAY);
    await x.c.close(2);
    expect(await x.c.outstanding()).to.equal(2n);
  });

  it("emits the events needed for reconciliation", async () => {
    const x = await loadFixture(deploy);
    const { c, a } = x;
    const intent = makeIntent("r1", a);
    const h = await c.hashIntent(intent);
    await expect(c.connect(x.approver).approveIssue(intent))
      .to.emit(c, "IssueApproved").withArgs(h, intent.requestId, x.approver.address);
    await expect(c.connect(x.operator).issue(intent))
      .to.emit(c, "LicenceIssued").withArgs(1, intent.requestId, a.address, h, gbp(60));
    await expect(c.connect(a).redeem(1))
      .to.emit(c, "LicenceRedeemed").withArgs(1, a.address, gbp(48), false);
  });

  it("keeps escrow equal to 60 x unactivated licences over random action sequences", async () => {
    const x = await loadFixture(deploy);
    const { c, token, a, b } = x;
    let seed = 7;
    const rnd = (n) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 2 ** 32) * n);
    };
    for (const h of [a, b]) {
      await token.mint(h.address, gbp(100000));
      await token.connect(h).approve(c.target, ethers.MaxUint256);
    }
    const done = { issue: 0, quota: 0, activate: 0, redeem: 0, transfer: 0, close: 0 };
    for (let i = 0; i < 250; i++) {
      const last = Number(await c.lastTokenId());
      const t = Math.max(1, last - rnd(4));
      const s = last ? (await c.licences(t)).state : State.None;
      const op = rnd(5);
      if (op === 0) {
        const it = makeIntent(`f${i}`, rnd(2) ? a : b);
        // Refresh the simulated confirmation so only the quota can block this issue.
        const v = await c.authorisations(DOC);
        await c.connect(x.licensor).attestAuthorisation(DOC, v.quota, v.validUntil, await time.latest());
        await c.connect(x.approver).approveIssue(it);
        if ((await c.outstanding()) >= 3n) {
          await expect(c.connect(x.operator).issue(it)).to.be.revertedWithCustomError(c, "QuotaExceeded");
          done.quota++;
        } else { await c.connect(x.operator).issue(it); done.issue++; }
      } else if (s === State.Issued) {
        const owner = (await c.ownerOf(t)) === a.address ? a : b;
        const other = owner === a ? b : a;
        if (op === 1) { await c.connect(owner).activate(t, id(`e${i}`)); done.activate++; }
        else if (op === 2) { await c.connect(owner).redeem(t); done.redeem++; }
        else { await c.connect(owner).transferFrom(owner.address, other.address, t); done.transfer++; }
      } else if (s === State.Active && op === 4 && done.close === 0) {
        // One time jump only, so the two-year authorisation still covers later issues.
        await ethers.provider.send("evm_snapshot", []).then(async (snap) => {
          await time.increaseTo((await c.licences(t)).expiresAt);
          await c.close(t); done.close++;
          expect(await token.balanceOf(c.target)).to.equal(await c.escrowRequired());
          await ethers.provider.send("evm_revert", [snap]);
        });
      }
      expect(await token.balanceOf(c.target)).to.equal(await c.escrowRequired());
      expect(await c.outstanding()).to.be.lte(3n);
    }
    for (const [k, n] of Object.entries(done)) expect(n, k).to.be.greaterThan(0);
  });

  it("returns valid on-chain metadata that labels the simulation", async () => {
    const x = await loadFixture(deploy);
    await issue(x, "r1", x.a);
    const read = async () => {
      const m = JSON.parse(Buffer.from((await x.c.tokenURI(1)).split(",")[1], "base64"));
      return { m, svg: Buffer.from(m.image.split(",")[1], "base64").toString() };
    };
    let { m, svg } = await read();
    expect(m.description).to.contain("Simulated authorisation");
    expect(svg).to.contain("Status: Issued");
    await x.c.connect(x.a).activate(1, id("e"));
    ({ m, svg } = await read());
    const day = new Date(Number((await x.c.licences(1)).expiresAt) * 1000).toISOString().slice(0, 10);
    expect(m.attributes[1].value).to.equal(day);
    expect(svg).to.contain(`Expires: ${day}`);
  });
});
