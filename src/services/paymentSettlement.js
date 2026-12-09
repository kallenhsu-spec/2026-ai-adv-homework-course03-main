// Shared settlement logic for ECPay results, used by both the active-query
// endpoint (orderRoutes verify) and the ReturnURL notify endpoint (paymentRoutes).
const db = require('../database');

/**
 * Settle a successful payment for one payment attempt.
 * `info` needs MerchantTradeNo, TradeAmt, TradeNo, PaymentType (strings, as sent by ECPay).
 * Returns 'paid' on success or 'mismatch' when trade number / amount do not match.
 */
function settlePaid(attempt, order, info) {
  if (info.MerchantTradeNo !== attempt.merchant_trade_no ||
      Number(info.TradeAmt) !== order.total_amount) {
    console.error('ECPay settle mismatch:', attempt.merchant_trade_no);
    return 'mismatch';
  }
  db.transaction(() => {
    db.prepare(
      "UPDATE payments SET status = 'paid', trade_no = ?, payment_type = ?, trade_amt = ? WHERE id = ?"
    ).run(info.TradeNo || null, info.PaymentType || null, Number(info.TradeAmt), attempt.id);
    db.prepare("UPDATE orders SET status = 'paid' WHERE id = ? AND status = 'pending'").run(order.id);
  })();
  return 'paid';
}

module.exports = { settlePaid };
