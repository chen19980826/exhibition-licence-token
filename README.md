# Exhibition Licence Token

Academic prototype for IFTE0007 Assessment 2. One ERC-721 token records one non-exclusive right to show a 3D model in one named virtual exhibition for 365 days after activation.

**Simulation notice.** The licensor, the authorisation document and the model delivery are simulated. The project is not licensed, endorsed by or affiliated with any rights holder, and uses no official artwork. tGBP is a test token with no value. Do not use this code with real assets.

## Deployment on Sepolia

| | |
| --- | --- |
| Network | Ethereum Sepolia, chain ID 11155111 |
| ExhibitionLicence | [`0x7237a855e4a77001715Db5954EBA5d5A7A392982`](https://sepolia.etherscan.io/address/0x7237a855e4a77001715Db5954EBA5d5A7A392982) |
| Deployment transaction | [`0x19b0e7b662f1383450f491bcb56bce71a8c25c83f3501c2c41d65f1d184e7aaa`](https://sepolia.etherscan.io/tx/0x19b0e7b662f1383450f491bcb56bce71a8c25c83f3501c2c41d65f1d184e7aaa) |
| TestGBP | [`0xf74AFd7A9D1592Df9fb02EffF2445f2eA2E23304`](https://sepolia.etherscan.io/address/0xf74AFd7A9D1592Df9fb02EffF2445f2eA2E23304) |
| Deployment transaction | [`0x4b469ff3257ef1f8ef8cef098125165ef7f1564b997bb05dffa71f9fe5c0d677`](https://sepolia.etherscan.io/tx/0x4b469ff3257ef1f8ef8cef098125165ef7f1564b997bb05dffa71f9fe5c0d677) |
| Source verification | Exact match on Sourcify for both contracts |

The full lifecycle ran on Sepolia on 30 December 2026: three licences issued, one transferred and activated, one voluntary exit, and one full refund after the authorisation was withdrawn. [`evidence/sepolia/`](evidence/sepolia/README.md) lists every transaction, the final balances and the refused attempts. [`runs/sepolia/`](runs/sepolia/README.md) holds the eight agent reviews.

After the lifecycle, Holder A sent 1 tGBP to each of four external test wallets. [`evidence/settlement-transfers/`](evidence/settlement-transfers/README.md) records these four transfers separately.

`runs/local/` is an earlier rehearsal on a local chain (chain ID 31337), not testnet evidence.

**Walkthrough video:** [`video/walkthrough.mp4`](https://github.com/chen19980826/exhibition-licence-token/blob/main/video/walkthrough.mp4) (4 min 28 s, English captions, no sound). If the page does not play it, use [this download link](https://github.com/chen19980826/exhibition-licence-token/raw/main/video/walkthrough.mp4). The agent reviews shown are the saved runs, not a live run. The recording and captions were produced with AI assistance.

## Run the tests

Requires Node.js 22 (tested with 22.24.0).

```
npm ci
npm test
```

To re-run the gate on every saved agent run, without an AI account or network access:

```
npm run replay
```

The Solidity compiler is installed from `package-lock.json`, so no separate compiler download is needed.

| Component | Version |
| --- | --- |
| Solidity | 0.8.28, optimizer 200 runs, EVM target Cancun |
| OpenZeppelin Contracts | 5.6.1 |
| Hardhat | 2.30.0 |

## Contracts

- `contracts/ExhibitionLicence.sol`: licence register, escrow and issuance controls
- `contracts/TestGBP.sol`: test settlement token

## Review agent

A supervised Claude Code session follows `agent/licence-issue-review/SKILL.md`. It has four read-only tools and no key.

| Part | Role |
| --- | --- |
| `agent/tools/check-documents.js` | Copies and hashes the evidence, reads the letter's terms |
| `agent/tools/read-state.js` | Reads the contract at one block |
| Agent, `review.json` | Compares the stated purpose with the letter and quotes both |
| `agent/tools/build-proposal.js`, `gate.js` | Deterministic checks. A failed check always gives `REJECT` |
| `agent/tools/verify-result.js` | Compares the receipt and before/after state, or simulates a rejected call |
| `agent/replay.js` | Recomputes every saved decision |

Each folder in `runs/` holds the request, letter, state, agent review, proposal, result and tool log. The hash of the evidence files goes into the on-chain approval. The replay reproduces the gate, not the model's wording.

The contract checks quota, dates, eligibility, request ID and approval again on execution. It cannot judge whether a purpose is acceptable; only the agent and the approver do that.

## Deploy your own copy

Copy `config/sepolia.example.json` to `config/sepolia.json`, enter six public addresses, and run `node scripts/prepare.js config/sepolia.json`. Follow `remix/steps-sepolia.md` with the single-file sources in `remix/`. Enter the two deployed addresses in the configuration and run the script again to complete the remaining arguments. Keys stay in MetaMask. On Sepolia, L7 was signed directly after L1 to save an account switch.

These read-only scripts check a deployment. They need network access, and the last one needs an RPC endpoint that still holds state for the blocks concerned:

```
node scripts/verify-deployment.js config/sepolia.json ExhibitionLicence 0x7237a855e4a77001715Db5954EBA5d5A7A392982
node scripts/reconcile-lifecycle.js config/sepolia.json 12445031 lifecycle.json
```

## Features beyond a standard mint and transfer

| Feature | Enforced rule | Tests |
| --- | --- | --- |
| A. Issuance bound to the authorisation | Unended licences cannot exceed the quota. At least 455 days of authorisation must remain. | `controls.test.js`, Feature A; quota in `lifecycle.test.js` |
| B. Fee escrow and exit | The fee and token move in one transaction. Before activation the holder can recover 48 of 60 tGBP, or all 60 if the authorisation is withdrawn. | `controls.test.js`, Feature B; `lifecycle.test.js` |
| C. Controlled issuance | Separate approver and operator, single-use request ID, attestation no older than 7 days, approval no older than 24 hours. | `controls.test.js`, Feature C |

Unactivated licences transfer only to eligible holders. Active licences do not transfer, because they are bound to one exhibition.

## Known limitations

- `approveIssue` does not check the authorisation, so an approval can be recorded after a withdrawal. `issue` checks it and refuses.
- One student operated all six wallets. The contract separates the roles, but no independent people held them.
- A document hash shows whether a file changed. It cannot prove that the authorisation is genuine.
- The admin can assign roles. A real deployment would need a multisignature wallet or timelock.
- An approver and operator acting together could charge an eligible holder who has left a tGBP allowance open. Holders should allow exactly 60 tGBP for each request.
- The purpose review does not follow a licence on resale. The contract checks that the buyer is eligible, but nobody reviews the buyer's purpose, and activation accepts any exhibition ID.
- Payment for a secondary transfer happens outside this contract and is not atomic.
- The example requests were written for this prototype by its developers, so they show the workflow and do not measure the agent's accuracy.
- After activation there is no refund, and the contract cannot compel delivery of the model.
- The contract is not upgradeable and has not been professionally audited.
- The 365-day expiry is tested locally by advancing the clock.

## Attribution

ERC-721, ERC-20, access control, pause, reentrancy guard, safe transfer and encoding utilities come from OpenZeppelin Contracts (MIT). The code was developed with AI assistance; the declaration is in the report.
