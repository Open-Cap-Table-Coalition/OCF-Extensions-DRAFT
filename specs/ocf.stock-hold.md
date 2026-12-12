# Coalition profile proposal: `ocf.stock-hold` 1.1.0

**Status:** Draft for OCF TWG (1.0.0 Nov 12, 2026; 1.1.0 Dec 10, 2026)  
**Author:** Thibauld Favre  
**Related:** [OCIP-0001](../OCIP/proposals/0001-ocf-extension-architecture.md),
[transfer correlation discussion in OCF-Composed-Schemas](https://github.com/Open-Cap-Table-Coalition/OCF-Composed-Schemas/issues/300)

## Overview

**What it is.** `ocf.stock-hold` is a standard way to record that a stock position is frozen or
earmarked, without changing who owns what. It is an optional add-on (a "profile") that sits next to
an ordinary OCF cap table.

**Who it is for.** Transfer-agent operators, issuers and their counsel, and cap table software
vendors that need to exchange hold information in a consistent format.

**Why it matters.** Transfer agents place _stop-transfer_ orders on shares, for example because of a
lost or stolen certificate, a court order or other legal process, an ownership dispute, or a pending
legal review. They also place _register/settlement_ holds on shares that are committed to a trade
that has not settled yet. OCF v1 has no way to express either, so today this information lives in
spreadsheets or proprietary fields that other tools cannot read.

**When to use it.** Record a `TX_STOCK_HOLD` when a hold is placed. A hold then ends in one of three
ways:

- **The shares move.** The OCF transaction that consumes the security (a transfer, repurchase,
  cancellation, and so on) ends every hold on it. This is how a settlement hold ends when its trade
  settles.
- **The hold is lifted and the shares do not move.** Record a `TX_STOCK_HOLD_CANCELLATION`, for
  example when a trade is abandoned or a stop-transfer order is released.
- **A stock split voids it.** A settlement hold placed before a split of its stock class is _void_
  from the split date, because its quantity is in pre-split units.

While a stop-transfer is open, no OCF transaction may consume that security. To act on a stopped
security, including under a court order, first record the cancellation of the stop.

**When not to use it.** A hold is not a vesting condition, and it is not a contractual lockup or
transfer restriction. Those describe terms of the security itself; a hold is an operational
instruction on the register.

**Example.** On 2024-02-01 a transfer agent places a settlement hold on 50 shares of security
`sec-sh-001`, which are committed to a trade. The trade settles on 2024-02-15 with an OCF transfer
of those 50 shares, which ends the hold. On 2024-06-01 the agent receives a court order and places a
stop-transfer on the holder's remaining shares, now security `sec-sh-002`. A transfer of
`sec-sh-002` dated while the stop is open is invalid (`stock_hold_terminal_during_stop`). On
2024-06-20 the order is lifted and the stop is cancelled, so a transfer on 2024-07-01 is valid.

```json
{
    "stock_holds": [
        {
            "object_type": "TX_STOCK_HOLD",
            "id": "hold-settle-001",
            "security_id": "sec-sh-001",
            "date": "2024-02-01",
            "hold_type": "REGISTER_SETTLEMENT",
            "quantity": "50",
            "reference": "SETTLE-001",
            "reason_text": "Shares committed to trade 001"
        },
        {
            "object_type": "TX_STOCK_HOLD",
            "id": "hold-stop-001",
            "security_id": "sec-sh-002",
            "date": "2024-06-01",
            "hold_type": "STOP_TRANSFER",
            "reference": "ORDER-2024-88",
            "reason_text": "Stop transfer per court order",
            "comments": ["Copy of the order is on file with the transfer agent"]
        }
    ],
    "stock_hold_cancellations": [
        {
            "object_type": "TX_STOCK_HOLD_CANCELLATION",
            "id": "cancel-stop-001",
            "security_id": "sec-sh-002",
            "date": "2024-06-20",
            "hold_id": "hold-stop-001",
            "reason_text": "Order lifted"
        }
    ]
}
```

**Compatibility.** Holds never change ownership. A tool that ignores this profile computes exactly
the same cap table as one that understands it.

## Problem

Transfer agents need to record **stop-transfer** orders and **register/settlement** holds on stock
securities without reallocating ownership. OCF today has no first-class object for them. Profile
`ocf.stock-hold` adds non-economic annotations keyed by `security_id`, aligned with existing
transfer-agent practice (hold types, references, cancellation semantics).

## Records

The profile file has two arrays, `stock_holds[]` and `stock_hold_cancellations[]`. Records may be
split across several profile files; validation treats the profile's files as one set.

Both records are built from OCF's own building blocks, the same way OCF builds its transactions:

| Record                       | Composes                                                          | Adds                                                                                         |
| ---------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `TX_STOCK_HOLD`              | OCF `Transaction` (`date`), `SecurityTransaction` (`security_id`) | `hold_type`, `reference`, `reason_text`, optional `previous_hold_id`; `quantity` (settlement) |
| `TX_STOCK_HOLD_CANCELLATION` | OCF `Transaction` (`date`), `SecurityTransaction` (`security_id`) | `hold_id`, `reason_text`                                                                     |
| both                         |                                                                   | `id` and `comments`, as OCF's `Object` declares them; `object_type` declared on the record   |

Each record lists its own fields. OCF's approved patterns give a profile's schema no primitives of
its own: an object schema inherits only from OCF's primitives, and every schema of a profile is
closed. A later warrant or convertible hold record declares the same hold fields.

The records declare `id` and `comments` themselves, as OCF's `Object` does, and do not inherit
`Object`. `Object.object_type` only allows OCF's own type names, and this repository's validator
does not add a profile's names to that list. If these records ever graduate into OCF, OCF would add
the two names and compose `Object` whole.

| Field              | Required           | Meaning                                                                                                                   |
| ------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `hold_type`        | yes                | `REGISTER_SETTLEMENT` (shares committed to a trade) or `STOP_TRANSFER` (the whole security is frozen)                     |
| `quantity`         | settlement only    | Shares held for settlement, greater than zero, in the share units in force on the hold date. A stop takes no quantity.    |
| `reference`        | yes                | Settlement identifier, or the case or order number of a stop                                                              |
| `reason_text`      | yes                | Why the hold was placed or cancelled                                                                                      |
| `previous_hold_id` | no                 | The hold this one continues, when that hold ended because its security was consumed or a split voided it (see Re-placing) |
| `hold_id`          | yes (cancellation) | The hold being cancelled. A hold is always cancelled whole.                                                               |
| `comments`         | no                 | Free-text comments, as on any OCF object                                                                                  |

## How a hold behaves

### Life of a hold

A hold is **open** from its date until one of these ends it:

| Ending                   | What it means                                                       | Recorded as                         |
| ------------------------ | ------------------------------------------------------------------- | ----------------------------------- |
| **Closed** by a terminal | The security was consumed; for a settlement hold, the trade settled | The OCF terminal transaction itself |
| **Cancelled**            | The hold was lifted and the shares did not move                     | `TX_STOCK_HOLD_CANCELLATION`        |
| **Void** after a split   | A settlement hold's pre-split quantity no longer describes shares   | Nothing; follows from the OCF split |

A settlement hold whose trade settles must end with the transfer that settles it, not with a
cancellation. A cancellation always means the shares did not move. Validators cannot tell a settled
trade from an abandoned one, so this rule is for producers; consumers rely on it when they report
why a hold ended.

A void hold is not open: it counts for no shares and consumers show it as void, not as an open hold
of zero shares. It needs no cancellation. A producer may still cancel it to record that the trade
was abandoned.

### Terminal transactions consume the security

These OCF transactions consume their source security: `TX_STOCK_TRANSFER`, `TX_STOCK_CANCELLATION`,
`TX_STOCK_REPURCHASE`, `TX_STOCK_RETRACTION`, `TX_STOCK_CONVERSION`, `TX_STOCK_REISSUANCE` and
`TX_STOCK_CONSOLIDATION`. In OCF, a partial transaction also consumes the whole source security: the
quantity that moves goes to the resulting securities and the rest goes to a new balance security
(`balance_security_id`), each created by its own `TX_STOCK_ISSUANCE`.

So a terminal closes **every** hold on its security that is dated on or before it, partial or not.
Holds do not carry over to the resulting or balance securities.

### Re-placing a hold

When a hold should outlive the security it was on, the producer places a new hold:

- **After a terminal.** A trade still pending when another trade settles from the same security is
  re-placed on the balance security, with `previous_hold_id` naming the earlier hold.
- **After a split.** A settlement hold voided by a split is re-placed on the same security in
  post-split units, with `previous_hold_id` naming the void hold.

`previous_hold_id` is optional, and only a link: the new hold is validated on its own. When present,
it must name a hold of the same `hold_type` that a terminal or a split ended on or before the new
hold's date, and the new hold must be on one of that terminal's resulting or balance securities, or
on the same security for a split.

A stop-transfer cannot be closed by a terminal (the terminal would be invalid), so a stop that
should continue after its security is consumed is cancelled first and then placed again on the new
security, without `previous_hold_id`.

### Same-day order

OCF transactions carry a date and no time. When records share a date, they apply in this order:

1. stock class splits;
2. issuances and other OCF transactions that create securities;
3. hold placements;
4. hold cancellations;
5. the settlement quantity cap is checked (rule 7 below);
6. terminal transactions.

Consequences:

- **Splits.** An absolute quantity stated on a split's date is already in post-split units. A split
  does not scale an issuance dated on the split date, and a settlement hold dated on the split date
  is not voided by it. A settlement hold dated before the split date is voided.
- **Place, cancel and re-place on one day.** A hold placed in error can be cancelled and replaced on
  the same date. The cap is checked once the day's placements and cancellations apply, so the
  cancelled hold does not count.
- **Holds before terminals.** A stop placed on a terminal's date blocks that terminal. A stop
  cancelled on a terminal's date does not. A hold placed on a terminal's date is valid and is closed
  by that terminal.
- **Same-day re-placement.** A balance security issued on a terminal's date can receive a re-placed
  hold that same date.

### Other rules

- A settlement hold may be placed while a stop is open on the same security. The stop already blocks
  the transfer that would settle it, and refusing the hold would hide a trade that is in flight.
- The settlement cap in rule 7 is a ceiling. A producer may apply a stricter policy before it
  records a hold, for example holding only vested shares. Consumers accept any document that meets
  this profile's rules.

## Validation rules

Rules marked **yes** are checked by the reference validator in this repository. The validator checks
semantic rules only when every profile file is schema-valid, so a malformed record is reported once,
as `profile_schema_invalid`.

| #   | Rule                                                                                                                                                                              | Checked                        | Error code                                                                                                                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **No economic effect.** Holds never change ownership; readers that ignore the profile compute the same cap table.                                                                 | no (review rule, OCIP-0001 §5) | —                                                                                                                                                                                             |
| 2   | **Shape.** Settlement holds have a `quantity` greater than zero; stops have none; records match the schema.                                                                       | yes (schema)                   | `profile_schema_invalid`                                                                                                                                                                      |
| 3   | **Unique ids.** Hold ids are unique among holds, and cancellation ids among cancellations.                                                                                        | yes                            | `stock_hold_duplicate_id`                                                                                                                                                                     |
| 4   | **Outstanding security.** A hold names a security created by a `TX_STOCK_ISSUANCE` and outstanding on the hold date (issued on or before it, not consumed before it).             | yes                            | `stock_hold_unknown_security`, `stock_hold_security_not_outstanding`                                                                                                                          |
| 5   | **Valid cancellation.** `hold_id` names a known hold on the same `security_id`, dated on or before the cancellation, not already cancelled and not closed by a terminal.          | yes                            | `stock_hold_orphan_cancellation`, `stock_hold_cancellation_wrong_security`, `stock_hold_cancellation_before_hold`, `stock_hold_double_cancellation`, `stock_hold_cancellation_of_closed_hold` |
| 6   | **Stop gates terminals.** While a `STOP_TRANSFER` is open, no terminal on that security is valid.                                                                                 | yes                            | `stock_hold_terminal_during_stop`                                                                                                                                                             |
| 7   | **Settlement cap.** On any date a settlement hold is placed, the open settlement holds on the security total no more than its outstanding shares on that date (post-split units). | yes                            | `stock_hold_settlement_over_quantity`                                                                                                                                                         |
| 8   | **Previous hold link.** `previous_hold_id`, when present, meets the conditions in "Re-placing a hold".                                                                            | yes                            | `stock_hold_invalid_previous_hold`                                                                                                                                                            |
| 9   | **Settled versus abandoned.** A settlement hold whose trade settles ends with the settling transfer, not a cancellation.                                                          | no (producer rule)             | —                                                                                                                                                                                             |

Outstanding shares on a date are the security's issuance quantity, multiplied by the ratio of each
split of its class dated after the issuance date and on or before that date. A security consumed
before that date has none.

## Changes from 1.0.0

1.0.0 was published as a draft and never accepted. 1.1.0 keeps the payload shape, so producers that
emitted meaningful 1.0.0 files need no change beyond the version they declare.

- Records compose OCF `Transaction` and `SecurityTransaction` and take `id` and `comments` from
  `Object`. `comments` is now allowed. `Hold` and `HoldCancellation` are generic primitives.
- New optional `previous_hold_id` links a re-placed hold to the one it continues.
- `quantity` must be greater than zero.
- New rules: unique ids, hold only on an outstanding security, no cancellation dated before its
  hold, and a terminal closes only holds dated on or before it.
- A partial terminal consumes the whole security; holds do not carry over and are re-placed.
- A cancellation means the shares did not move; a settled trade ends with its transfer.
- A settlement hold voided by a split is named _void_, not shown as an open hold of zero shares.
- The same-day order and the split-date rule are now part of the spec.
- `stock_hold_stop_quantity_forbidden` is retired: a stop with a quantity is a schema error.

## Extension rationale

- **Additive:** no edits to OCF v1 objects or schema.
- **Portable:** `ocf.*` namespace, registry-governed, draft-07 `schema.json`, conformance fixtures
  in-repo.
- **Built from OCF:** records compose OCF's transaction primitives, so OCF tooling recognizes their
  common fields.
- **Composable:** anchors holds to `security_id` and transfer-agent references, which the transfer
  correlation discussion linked above can build on.

## Open questions

- Should consumers surface open holds in cap-table UIs, or only in transfer-agent and operations
  views?
- Minimum metadata for `reference` (settlement ID vs court order number): normalize in a later
  version?
- Warrant and convertible holds: a single `ocf.hold` umbrella, or `ocf.stock-hold` /
  `ocf.warrant-hold` siblings reusing the same primitives?
