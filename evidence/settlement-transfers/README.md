# Later settlement-token transfers, 30 December 2026

After the 25 lifecycle transactions were complete, Holder A sent 1 tGBP to each of four external test wallets, at the lecturer's request. The student signed all four transactions in MetaMask. They are plain `transfer` calls on TestGBP. All succeeded.

| # | Block | Transaction |
| --- | --- | --- |
| 1 | 12445408 | [`0x3dfc0f21…`](https://sepolia.etherscan.io/tx/0x3dfc0f218c4ababce0e0ee95421695608af190e0c09c6aaa2a6a9c5c7412f6af) |
| 2 | 12445410 | [`0x10c5744b…`](https://sepolia.etherscan.io/tx/0x10c5744b179b37ede54d94e2c836b4b70636c2facb9a0b332343e17b475c7ec3) |
| 3 | 12445412 | [`0x5618bb5f…`](https://sepolia.etherscan.io/tx/0x5618bb5ffa160b506cf71a75ecad4ef253e3ba56467de8d8c58fc9871284a8b8) |
| 4 | 12445414 | [`0xefa765f0…`](https://sepolia.etherscan.io/tx/0xefa765f0c12ab6950578934007a78dc009bc3dd9feb8572b1070fa7da25cdddf) |

No licence was sent. A licence grants a display right for a reviewed exhibition, its transfers are limited to eligible holders, and the authorisation had already been withdrawn. tGBP carries no rights, so these transfers show only that the settlement token moves between wallets.

Holder A went from 183 to 179 tGBP. No other lifecycle balance changed, and the total is still 400. The final position in [`evidence/sepolia/`](../sepolia/README.md) is the position before these transfers. The walkthrough video was also recorded before them.

[`transfers.json`](transfers.json) holds the full hashes, block times and balances, read from Sepolia with:

```
node scripts/record-transfers.js config/sepolia.json transfers.json <txHash>...
```
