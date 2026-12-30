# Sepolia review runs, 30 December 2026

| Run | Agent, purpose only | Failed program checks | Decision | Outcome |
| --- | --- | --- | --- | --- |
| REQ-000 | APPROVE | attestation at most 7 days old | REJECT | Simulated: AttestationStale |
| REQ-001 | APPROVE | none | PROPOSE | Issued as #1; reconciled |
| REQ-002 | APPROVE | none | PROPOSE | Issued as #2; reconciled |
| REQ-003 | APPROVE | none | PROPOSE | Issued as #3; reconciled |
| REQ-004 | APPROVE | quota available | REJECT | Simulated: QuotaExceeded |
| REQ-001-duplicate | APPROVE | quota available; request ID unused | REJECT | Simulated: RequestAlreadyUsed |
| REQ-005 | REJECT | none | REJECT | Simulated: NotApproved |
| REQ-006 | ESCALATE | none | ESCALATE | Not sent to the contract |

The agent judges only the stated purpose. A program check can overrule it, as in REQ-000, REQ-004 and the duplicate.

Claude Code (model Claude Opus 5.6) wrote each `review.json` after the tools had read Sepolia. The same AI-assisted project produced the sample requests, so these runs show the workflow and do not measure accuracy. The reviews were not blind.

The holder of the APPROVER wallet received a summary and the exact values before signing. One student operated all six wallets, so the separation of duties is technical, not organisational.
