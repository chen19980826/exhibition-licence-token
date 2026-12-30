# Separation of duties: issue call from the approver wallet

On 30 December 2026 at 20:45 London time, the student called `issue` for REQ-002 while MetaMask was still on the APPROVER wallet. This was an accident, not a planned test. Remix's gas estimate failed and no transaction was sent.

- `role-refusal-remix.png`: the Remix message, cropped to the dialog. The error data starts with `0xe2517d3f`, the selector of `AccessControlUnauthorizedAccount(address,bytes32)`. The two values are the APPROVER address and the operator role.
- `role-refusal.json`: the same call repeated later as a read-only call at block 12445019, one block before the operator issued licence #2.

The operator wallet then issued the licence in block 12445020.
