# EAS attestation anchoring

A Telegraph **receipt** proves the purchase happened. An **EAS attestation** pins the *decision Axiom reached
from it* — the counterparty, the GO / REVIEW / STOP verdict, and the receipt hashes — as a signed, on-chain
record on the Ethereum Attestation Service (Sepolia), publicly re-readable by anyone with no wallet and no trust
in us at `https://sepolia.easscan.org/attestation/view/<uid>`.

- **EAS:** `0xC2679fBD37d54388Ce493F1DB75320D236e1815e` · **SchemaRegistry:** `0x0a7E2Ff54e76B8E6659aedc9103FB21c038050D0` (Sepolia)
- **Schema:** `string subject,string decision,string receipts,uint64 timestamp` (self-registers on first use; UID is deterministic)
- **Env:** `EVM_PRIVATE_KEY` (burner, a little Sepolia ETH for gas). viem only — no EAS SDK.

## Run it

```bash
node src/attest.ts "Siemens AG" GO 0x23c617d3…feafd    # anchor a decision, print the easscan URL
```

Live example (real on-chain attestation):

```
uid:       0xaa55bcee3bf32ee402bdbb10baf20b25e35fb8e4dac4f0bf7008368da44a26e7
url:       https://sepolia.easscan.org/attestation/view/0xaa55bcee3bf32ee402bdbb10baf20b25e35fb8e4dac4f0bf7008368da44a26e7
txHash:    0x423e3931a71c501e40bcaafff08b2cc400948cbe12de5fd3cb0fdf5b9ffc56b4
```

`anchorDecision({ subject, decision, receipts })` is exported for use after any clearance/verify decision; the
counterparty-clearance CLI anchors on `--anchor` and attaches the UID + easscan URL to the evidence pack. Testnet
only.
