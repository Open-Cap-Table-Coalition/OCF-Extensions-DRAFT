import {
  STOCK_HOLD_ERROR_CODES as C,
  TERMINAL_STOCK_SECURITY_TX_TYPES,
} from "./stock-hold-error-codes.mjs";

/*
 * Semantic checks for profile `ocf.stock-hold` (specs/ocf.stock-hold.md, "Validation rules").
 *
 * The checks assume every profile record is schema-valid. Records are replayed one date at a
 * time, and within a date in the order the spec defines:
 *
 *   1. stock class splits (an absolute figure stated on a split's date is post-split)
 *   2. hold placements
 *   3. hold cancellations
 *   4. the settlement quantity cap, measured once the date's holds and cancellations apply
 *   5. terminal transactions, which consume their security and close its holds
 *
 * Issuances need no step of their own: a security exists from its issuance date onward.
 * Neither argument is modified.
 */

/** Exact rational arithmetic on OCF Numeric strings and Ratio objects. */
const ZERO = { n: 0n, d: 1n };

function decimal(value) {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(String(value ?? "").trim());
  if (!match) {
    return null;
  }
  const fraction = match[3] ?? "";
  const n = BigInt(match[2] + fraction) * (match[1] === "-" ? -1n : 1n);
  return { n, d: 10n ** BigInt(fraction.length) };
}

function ratio(value) {
  const n = decimal(value?.numerator);
  const d = decimal(value?.denominator);
  if (!n || !d || d.n === 0n) {
    return null;
  }
  return { n: n.n * d.d, d: n.d * d.n };
}

const add = (a, b) => ({ n: a.n * b.d + b.n * a.d, d: a.d * b.d });
const mul = (a, b) => ({ n: a.n * b.n, d: a.d * b.d });
const sign = (a) => (a.n === 0n ? 0 : a.n > 0n === a.d > 0n ? 1 : -1);
const greater = (a, b) => sign(add(a, { n: -b.n, d: b.d })) > 0;
const show = (a) => {
  if (a.n % a.d === 0n) {
    return String(a.n / a.d);
  }
  return `${a.n}/${a.d}`;
};

function idsIn(tx, fields) {
  const ids = [];
  for (const field of fields) {
    const value = tx[field];
    if (typeof value === "string") {
      ids.push(value);
    } else if (Array.isArray(value)) {
      ids.push(...value.filter((v) => typeof v === "string"));
    }
  }
  return ids;
}

/**
 * Index the OCF transactions the rules depend on.
 * @param {unknown[]} transactions
 */
function indexTransactions(transactions) {
  /** @type {Map<string, { date: string, quantity: { n: bigint, d: bigint } | null, stock_class_id: string }>} */
  const issuances = new Map();
  /** @type {Map<string, Array<{ date: string, ratio: { n: bigint, d: bigint } | null }>>} */
  const splitsByClass = new Map();
  /** @type {Map<string, { tx: any, date: string, consumed: string[], successors: string[] }[]>} */
  const terminalsByDate = new Map();
  /** @type {Map<string, Array<{ date: string, ratio: any, stock_class_id: string }>>} */
  const splitsByDate = new Map();
  /** @type {Map<string, string>} first date each security is consumed */
  const consumedOn = new Map();

  for (const tx of transactions ?? []) {
    if (!tx || typeof tx !== "object") {
      continue;
    }
    const date = tx.date ?? "";
    if (tx.object_type === "TX_STOCK_ISSUANCE" && tx.security_id) {
      const known = issuances.get(tx.security_id);
      if (!known || date < known.date) {
        issuances.set(tx.security_id, {
          date,
          quantity: decimal(tx.quantity),
          stock_class_id: tx.stock_class_id,
        });
      }
    } else if (tx.object_type === "TX_STOCK_CLASS_SPLIT" && tx.stock_class_id) {
      const split = {
        date,
        ratio: ratio(tx.split_ratio),
        stock_class_id: tx.stock_class_id,
      };
      if (!splitsByClass.has(tx.stock_class_id)) {
        splitsByClass.set(tx.stock_class_id, []);
      }
      splitsByClass.get(tx.stock_class_id).push(split);
      if (!splitsByDate.has(date)) {
        splitsByDate.set(date, []);
      }
      splitsByDate.get(date).push(split);
    } else if (TERMINAL_STOCK_SECURITY_TX_TYPES.has(tx.object_type)) {
      const shape = TERMINAL_STOCK_SECURITY_TX_TYPES.get(tx.object_type);
      const terminal = {
        tx,
        date,
        consumed: idsIn(tx, shape.consumed),
        successors: idsIn(tx, shape.successors),
      };
      if (!terminalsByDate.has(date)) {
        terminalsByDate.set(date, []);
      }
      terminalsByDate.get(date).push(terminal);
      for (const sid of terminal.consumed) {
        if (!consumedOn.has(sid) || date < consumedOn.get(sid)) {
          consumedOn.set(sid, date);
        }
      }
    }
  }
  return {
    issuances,
    splitsByClass,
    splitsByDate,
    terminalsByDate,
    consumedOn,
  };
}

/**
 * Shares outstanding on a security on `date`, in the units in force on that date. A split dated
 * on the issuance date does not scale the issuance (the stated quantity is already post-split).
 */
function outstandingOn(securityId, date, index) {
  const issue = index.issuances.get(securityId);
  if (!issue || !issue.quantity) {
    return null;
  }
  const consumed = index.consumedOn.get(securityId);
  if (consumed !== undefined && consumed < date) {
    return ZERO;
  }
  let qty = issue.quantity;
  for (const split of index.splitsByClass.get(issue.stock_class_id) ?? []) {
    if (split.date > issue.date && split.date <= date) {
      if (!split.ratio) {
        return null;
      }
      qty = mul(qty, split.ratio);
    }
  }
  return qty;
}

/**
 * @param {{ stock_holds?: any[], stock_hold_cancellations?: any[] }} payload
 *   every record of the profile in the package, merged across its profile files
 * @param {unknown[]} transactions every transaction in the package's OCF transaction files
 * @param {(level: 'error' | 'warning', code: string, message: string) => void} push
 */
export function validateStockHoldProfileSemantics(payload, transactions, push) {
  const index = indexTransactions(transactions);

  // Rule: ids are unique per record type. Later duplicates are reported and left out of the replay.
  /** @type {Map<string, any>} */
  const holds = new Map();
  const cancellations = [];
  const seenCancellationIds = new Set();
  for (const record of payload.stock_holds ?? []) {
    if (holds.has(record.id)) {
      push(
        "error",
        C.DUPLICATE_ID,
        `Hold id ${record.id} is used by more than one hold`
      );
      continue;
    }
    holds.set(record.id, {
      record,
      id: record.id,
      security_id: record.security_id,
      date: record.date,
      hold_type: record.hold_type,
      quantity: decimal(record.quantity),
      state: "pending", // pending | open | void | cancelled | closed | rejected
      endedBy: null, // { kind: 'terminal' | 'split', date, successors? }
    });
  }
  for (const record of payload.stock_hold_cancellations ?? []) {
    if (seenCancellationIds.has(record.id)) {
      push(
        "error",
        C.DUPLICATE_ID,
        `Hold cancellation id ${record.id} is used by more than one cancellation`
      );
      continue;
    }
    seenCancellationIds.add(record.id);
    cancellations.push(record);
  }

  const holdsByDate = new Map();
  for (const hold of holds.values()) {
    if (!holdsByDate.has(hold.date)) {
      holdsByDate.set(hold.date, []);
    }
    holdsByDate.get(hold.date).push(hold);
  }
  const cancellationsByDate = new Map();
  for (const cancel of cancellations) {
    if (!cancellationsByDate.has(cancel.date)) {
      cancellationsByDate.set(cancel.date, []);
    }
    cancellationsByDate.get(cancel.date).push(cancel);
  }

  const dates = [
    ...new Set([
      ...index.splitsByDate.keys(),
      ...holdsByDate.keys(),
      ...cancellationsByDate.keys(),
      ...index.terminalsByDate.keys(),
    ]),
  ].sort();

  const holdsOn = (securityId, states) =>
    [...holds.values()].filter(
      (h) => h.security_id === securityId && states.includes(h.state)
    );
  const cancelledBy = new Map();

  for (const date of dates) {
    // 1. Splits void open settlement holds placed before the split date on that class.
    for (const split of index.splitsByDate.get(date) ?? []) {
      for (const hold of holds.values()) {
        if (
          hold.state === "open" &&
          hold.hold_type === "REGISTER_SETTLEMENT" &&
          hold.date < date &&
          index.issuances.get(hold.security_id)?.stock_class_id ===
            split.stock_class_id
        ) {
          hold.state = "void";
          hold.endedBy = { kind: "split", date };
        }
      }
    }

    // 2. Hold placements: the security must exist and be outstanding on the hold date.
    const placedSecurities = new Set();
    for (const hold of holdsByDate.get(date) ?? []) {
      const issue = index.issuances.get(hold.security_id);
      if (!issue) {
        push(
          "error",
          C.UNKNOWN_SECURITY,
          `Hold ${hold.id} is on security ${hold.security_id}, which no TX_STOCK_ISSUANCE creates`
        );
        hold.state = "rejected";
        continue;
      }
      const consumed = index.consumedOn.get(hold.security_id);
      if (issue.date > date || (consumed !== undefined && consumed < date)) {
        push(
          "error",
          C.SECURITY_NOT_OUTSTANDING,
          `Hold ${hold.id} is dated ${date}, when security ${hold.security_id} is not outstanding`
        );
        hold.state = "rejected";
        continue;
      }
      hold.state = "open";
      if (hold.hold_type === "REGISTER_SETTLEMENT") {
        placedSecurities.add(hold.security_id);
      }
    }

    // 3. Cancellations.
    for (const cancel of cancellationsByDate.get(date) ?? []) {
      const hold = holds.get(cancel.hold_id);
      if (!hold) {
        push(
          "error",
          C.ORPHAN_CANCELLATION,
          `Hold cancellation ${cancel.id} references unknown hold_id ${cancel.hold_id}`
        );
        continue;
      }
      if (cancel.security_id !== hold.security_id) {
        push(
          "error",
          C.CANCELLATION_WRONG_SECURITY,
          `Hold cancellation ${cancel.id} names security ${cancel.security_id}, but hold ${hold.id} is on ${hold.security_id}`
        );
        continue;
      }
      if (hold.state === "pending") {
        push(
          "error",
          C.CANCELLATION_BEFORE_HOLD,
          `Hold cancellation ${cancel.id} is dated ${date}, before hold ${hold.id} (${hold.date})`
        );
        continue;
      }
      if (hold.state === "rejected") {
        continue;
      }
      if (hold.state === "cancelled") {
        push(
          "error",
          C.DOUBLE_CANCELLATION,
          `Hold ${hold.id} is cancelled by both ${cancelledBy.get(hold.id)} and ${cancel.id}`
        );
        continue;
      }
      if (hold.state === "closed") {
        push(
          "error",
          C.CANCELLATION_OF_CLOSED_HOLD,
          `Hold cancellation ${cancel.id} targets hold ${hold.id}, already closed on ${hold.closedOn} by a terminal transaction on ${hold.security_id}`
        );
        continue;
      }
      // open, or void after a split: cancelling records that the trade will not happen.
      hold.state = "cancelled";
      cancelledBy.set(hold.id, cancel.id);
    }

    // 4. Settlement cap, measured after the date's placements and cancellations.
    for (const securityId of placedSecurities) {
      const outstanding = outstandingOn(securityId, date, index);
      if (!outstanding) {
        continue;
      }
      const open = holdsOn(securityId, ["open"]).filter(
        (h) => h.hold_type === "REGISTER_SETTLEMENT" && h.quantity
      );
      const total = open.reduce((sum, h) => add(sum, h.quantity), ZERO);
      if (greater(total, outstanding)) {
        push(
          "error",
          C.SETTLEMENT_OVER_QUANTITY,
          `Open REGISTER_SETTLEMENT holds on ${securityId} total ${show(total)} on ${date}, more than the ${show(outstanding)} shares outstanding`
        );
      }
    }

    // 5. Terminals: an open stop makes the terminal invalid; every live hold on the security closes.
    for (const terminal of index.terminalsByDate.get(date) ?? []) {
      for (const securityId of terminal.consumed) {
        for (const stop of holdsOn(securityId, ["open"])) {
          if (stop.hold_type === "STOP_TRANSFER") {
            push(
              "error",
              C.TERMINAL_DURING_STOP,
              `${terminal.tx.object_type} ${terminal.tx.id} on ${securityId} while STOP_TRANSFER hold ${stop.id} is open`
            );
          }
        }
        for (const hold of holdsOn(securityId, ["open", "void"])) {
          // A void hold keeps the split as the event that ended it.
          hold.endedBy ??= {
            kind: "terminal",
            date,
            successors: terminal.successors,
          };
          hold.state = "closed";
          hold.closedOn = date;
        }
      }
    }
  }

  // previous_hold_id: the earlier hold ended because its security was consumed (and this hold is
  // on a successor security) or because a split voided it (and this hold is on the same security).
  for (const hold of holds.values()) {
    const previousId = hold.record.previous_hold_id;
    if (previousId === undefined || hold.state === "rejected") {
      continue;
    }
    const previous = holds.get(previousId);
    const ended = previous?.endedBy;
    let ok = Boolean(
      previous &&
      previous !== hold &&
      previous.hold_type === hold.hold_type &&
      ended &&
      ended.date <= hold.date
    );
    if (ok && ended.kind === "terminal") {
      ok = ended.successors.includes(hold.security_id);
    } else if (ok && ended.kind === "split") {
      ok = previous.security_id === hold.security_id;
    }
    if (!ok) {
      push(
        "error",
        C.INVALID_PREVIOUS_HOLD,
        `Hold ${hold.id} names previous_hold_id ${previousId}, which is not a hold of the same type that a terminal transaction or split ended on or before ${hold.date} and that this hold can continue`
      );
    }
  }
}
