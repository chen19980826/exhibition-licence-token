// Tool 2: read every on-chain fact the gate needs, all at one block.
const path = require("path");
const { ethers } = require("ethers");
const L = require("./lib");

async function snapshot(config, request, blockTag) {
  const { provider, licence, token } = await L.connect(config);
  const block = await provider.getBlock(blockTag ?? "latest");
  const at = { blockTag: block.number };
  const current = await licence.currentAuthorisation(at);
  const [auth, outstanding, issuedCount, lastTokenId, paused, fee, used, eligible, balance, allowance, escrow, escrowRequired] = await Promise.all([
    licence.authorisations(current, at), licence.outstanding(at), licence.issuedCount(at), licence.lastTokenId(at),
    licence.paused(at), licence.FEE(at), licence.requestUsed(ethers.id(request.requestId), at), licence.eligible(request.recipient, at),
    token.balanceOf(request.recipient, at), token.allowance(request.recipient, config.licence, at),
    token.balanceOf(config.licence, at), licence.escrowRequired(at),
  ]);
  return {
    chainId: config.chainId, licence: config.licence, blockNumber: block.number, blockTimestamp: block.timestamp,
    blockTime: new Date(block.timestamp * 1000).toISOString(), currentAuthorisation: current,
    authorisation: { documentDate: auth.documentDate, validUntil: auth.validUntil, quota: auth.quota, withdrawn: auth.withdrawn },
    outstanding, issuedCount, lastTokenId, paused, fee, requestUsed: used, recipientEligible: eligible,
    recipientBalance: balance, recipientAllowance: allowance, escrowBalance: escrow, escrowRequired,
  };
}

if (require.main === module) L.main(async () => {
  const a = L.args();
  const request = L.readJson(path.join(a.run, "request.json"));
  const state = JSON.parse(L.stringify(await snapshot(L.readJson(a.config), request)));
  L.writeJson(path.join(a.run, "state.json"), state);
  L.log(a.run, "read-state", {}, state);
});
module.exports = { snapshot };
