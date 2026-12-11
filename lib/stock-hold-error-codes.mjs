/**
 * Semantic validation codes for profile `ocf.stock-hold` (see specs/ocf.stock-hold.md).
 * @readonly
 */
export const STOCK_HOLD_ERROR_CODES = {
  DUPLICATE_ID: "stock_hold_duplicate_id",
  UNKNOWN_SECURITY: "stock_hold_unknown_security",
  SECURITY_NOT_OUTSTANDING: "stock_hold_security_not_outstanding",
  INVALID_PREVIOUS_HOLD: "stock_hold_invalid_previous_hold",
  ORPHAN_CANCELLATION: "stock_hold_orphan_cancellation",
  CANCELLATION_WRONG_SECURITY: "stock_hold_cancellation_wrong_security",
  CANCELLATION_BEFORE_HOLD: "stock_hold_cancellation_before_hold",
  DOUBLE_CANCELLATION: "stock_hold_double_cancellation",
  CANCELLATION_OF_CLOSED_HOLD: "stock_hold_cancellation_of_closed_hold",
  SETTLEMENT_OVER_QUANTITY: "stock_hold_settlement_over_quantity",
  TERMINAL_DURING_STOP: "stock_hold_terminal_during_stop",
};

/**
 * Stock transactions that consume their source security. Each maps to the fields that name the
 * consumed securities and the securities that succeed them.
 * @readonly
 */
export const TERMINAL_STOCK_SECURITY_TX_TYPES = new Map([
  [
    "TX_STOCK_TRANSFER",
    {
      consumed: ["security_id"],
      successors: ["resulting_security_ids", "balance_security_id"],
    },
  ],
  [
    "TX_STOCK_CANCELLATION",
    { consumed: ["security_id"], successors: ["balance_security_id"] },
  ],
  [
    "TX_STOCK_REPURCHASE",
    { consumed: ["security_id"], successors: ["balance_security_id"] },
  ],
  ["TX_STOCK_RETRACTION", { consumed: ["security_id"], successors: [] }],
  [
    "TX_STOCK_CONVERSION",
    {
      consumed: ["security_id"],
      successors: ["resulting_security_ids", "balance_security_id"],
    },
  ],
  [
    "TX_STOCK_REISSUANCE",
    { consumed: ["security_id"], successors: ["resulting_security_ids"] },
  ],
  [
    "TX_STOCK_CONSOLIDATION",
    { consumed: ["security_ids"], successors: ["resulting_security_id"] },
  ],
]);
