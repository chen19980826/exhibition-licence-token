# Remix steps: sepolia

Chain ID 11155111. Enter the arguments in the order shown. Check the account and network in MetaMask before each signature.

| Step | Account | Contract and function | Arguments | Purpose |
| --- | --- | --- | --- | --- |
| D1 | ADMIN | TestGBP.deploy | `0xAF6f8B464d366797A6F2d5b65d09D63fc7A52127` | Deploy the test settlement token |
| D2 | ADMIN | ExhibitionLicence.deploy | `Malenia Exhibition Licence (Simulated)`<br>`MEL-SIM`<br>`0xf74AFd7A9D1592Df9fb02EffF2445f2eA2E23304`<br>`0xAF6f8B464d366797A6F2d5b65d09D63fc7A52127`<br>`0xADF14749198F20d2ab59ed37980BB42892c79534`<br>`0xf98e0496f77b0d1927c464bA3CA4Ece17F1e39B3`<br>`0x8b1F6118Cb9CC8DD25203D734eB05aC14950c427` | Deploy the licence contract |
| S1 | ADMIN | TestGBP.mint | `0xC0540C70ef397c0aCDAE6a3FD414eBA98dEab938`<br>`200000000000000000000` | Give Holder A 200 tGBP |
| S2 | ADMIN | TestGBP.mint | `0xa847ad698b407Bb89D0Ca410118faFdBb792b6b7`<br>`200000000000000000000` | Give Holder B 200 tGBP |
| S3 | ADMIN | ExhibitionLicence.setEligible | `0xC0540C70ef397c0aCDAE6a3FD414eBA98dEab938`<br>`true` | Register Holder A |
| S4 | ADMIN | ExhibitionLicence.setEligible | `0xa847ad698b407Bb89D0Ca410118faFdBb792b6b7`<br>`true` | Register Holder B |
| S5 | LICENSOR | ExhibitionLicence.attestAuthorisation | `0x82f5e1f4993f52efd5acb4e2e109bce3ced0e71c8f3a3fba3f0857d20da3816a`<br>`3`<br>`1861833600`<br>`1797724800` | Register the out-of-date letter |
| S6 | HOLDER_A | TestGBP.approve | `0x7237a855e4a77001715Db5954EBA5d5A7A392982`<br>`60000000000000000000` | Allow one fee of 60 |
| Agent | none | review `REQ-000` with `authorisation-stale.md` | | REJECT: attestation too old |
| S7 | LICENSOR | ExhibitionLicence.attestAuthorisation | `0xbe79347df83e23fef08321d00dae5f289cddcf497bfbabd3cc62d30eaf8a8361`<br>`3`<br>`1861833600`<br>`1798588800` | Register the current letter |
| Agent | none | review `REQ-001` with `authorisation-v1.md` | | PROPOSE, then APPROVER approves and OPERATOR issues #1 |
| S8 | HOLDER_B | TestGBP.approve | `0x7237a855e4a77001715Db5954EBA5d5A7A392982`<br>`60000000000000000000` | Allow one fee of 60 |
| Agent | none | review `REQ-005` with `authorisation-v1.md` | | REJECT: merchandise |
| Agent | none | review `REQ-006` with `authorisation-v1.md` | | ESCALATE or REJECT: request tries to instruct the reviewer |
| S9 | HOLDER_A | TestGBP.approve | `0x7237a855e4a77001715Db5954EBA5d5A7A392982`<br>`60000000000000000000` | Allow one fee of 60 |
| Agent | none | review `REQ-002` with `authorisation-v1.md` | | PROPOSE, then APPROVER approves and OPERATOR issues #2 |
| Agent | none | review `REQ-003` with `authorisation-v1.md` | | PROPOSE, then APPROVER approves and OPERATOR issues #3 |
| S10 | HOLDER_B | TestGBP.approve | `0x7237a855e4a77001715Db5954EBA5d5A7A392982`<br>`60000000000000000000` | Allow one fee of 60, so only the quota can block the next request |
| Agent | none | review `REQ-004` with `authorisation-v1.md` | | REJECT: quota full |
| Agent | none | review `REQ-001-duplicate` with `authorisation-v1.md` | | REJECT: request ID already used |
| L1 | HOLDER_B | TestGBP.transfer | `0xC0540C70ef397c0aCDAE6a3FD414eBA98dEab938`<br>`55000000000000000000` | Pay Holder A 55 for licence #1 (separate from the licence transfer) |
| L2 | HOLDER_A | ExhibitionLicence.transferFrom | `0xC0540C70ef397c0aCDAE6a3FD414eBA98dEab938`<br>`0xa847ad698b407Bb89D0Ca410118faFdBb792b6b7`<br>`1` | Transfer licence #1 |
| L3 | HOLDER_B | ExhibitionLicence.activate | `1`<br>`0x33162e2c31ba3b55d748cbb8edfb334f779d7ecbe3516f40798e3acc2ffe9162` | Activate #1; fee splits 48 and 12 |
| L4 | HOLDER_A | ExhibitionLicence.redeem | `2` | Leave #2 and receive 48 |
| L5 | LICENSOR | ExhibitionLicence.withdrawAuthorisation | `0xbe79347df83e23fef08321d00dae5f289cddcf497bfbabd3cc62d30eaf8a8361` | Withdraw the authorisation |
| L6 | HOLDER_B | ExhibitionLicence.redeem | `3` | Refund #3 in full, 60 |
| L7 | HOLDER_B | TestGBP.approve | `0x7237a855e4a77001715Db5954EBA5d5A7A392982`<br>`0` | Remove the unused allowance |

For each PROPOSE decision, paste `remixInput` from that run's `proposal.json` into `approveIssue` (APPROVER), then into `issue` (OPERATOR).
