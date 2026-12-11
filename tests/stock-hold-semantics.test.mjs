import { validateStockHoldProfileSemantics } from "../lib/validate-profile-stock-hold.mjs";

const issuance = {
  object_type: "TX_STOCK_ISSUANCE",
  id: "tx-issue",
  security_id: "sec-1",
  date: "2024-01-01",
  stock_class_id: "class-1",
  quantity: "100",
};
const transfer = {
  object_type: "TX_STOCK_TRANSFER",
  id: "tx-transfer",
  security_id: "sec-1",
  date: "2024-03-01",
  quantity: "100",
  resulting_security_ids: ["sec-2"],
};
const hold = {
  object_type: "TX_STOCK_HOLD",
  id: "hold-1",
  security_id: "sec-1",
  date: "2024-02-01",
  hold_type: "REGISTER_SETTLEMENT",
  quantity: "40",
  reference: "S-1",
  reason_text: "Pending trade",
};

describe("ocf.stock-hold semantic validator", () => {
  test("does not reorder or modify its inputs", () => {
    const transactions = [transfer, issuance];
    const payload = { stock_holds: [hold], stock_hold_cancellations: [] };
    const before = JSON.stringify({ transactions, payload });
    const codes = [];
    validateStockHoldProfileSemantics(payload, transactions, (_l, code) =>
      codes.push(code)
    );
    expect(codes).toEqual([]);
    expect(JSON.stringify({ transactions, payload })).toBe(before);
  });

  test("measures the settlement cap in exact decimal arithmetic", () => {
    const codes = [];
    validateStockHoldProfileSemantics(
      {
        stock_holds: [
          { ...hold, id: "a", quantity: "33.3333333333" },
          { ...hold, id: "b", quantity: "66.6666666667" },
        ],
        stock_hold_cancellations: [],
      },
      [issuance],
      (_l, code) => codes.push(code)
    );
    expect(codes).toEqual([]);
    validateStockHoldProfileSemantics(
      {
        stock_holds: [
          { ...hold, id: "a", quantity: "33.3333333334" },
          { ...hold, id: "b", quantity: "66.6666666667" },
        ],
        stock_hold_cancellations: [],
      },
      [issuance],
      (_l, code) => codes.push(code)
    );
    expect(codes).toEqual(["stock_hold_settlement_over_quantity"]);
  });
});
