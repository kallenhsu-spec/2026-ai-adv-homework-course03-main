// Shared settlement logic for ECPay results, used by both the active-query
// endpoint (orderRoutes verify) and the ReturnURL notify endpoint (paymentRoutes).
const db = require('../database');

// An expired order gave its stock back; a late payment takes it again. The money is already received,
// so a shortfall cannot reject the order: it is logged for manual handling.
function retakeStock(orderId) {
  for (const item of db.prepare('SELECT product_id, product_name, quantity FROM order_items WHERE order_id = ?').all(orderId)) {
    const product = db.prepare('SELECT stock FROM products WHERE id = ?').get(item.product_id);
    if (!product || product.stock < item.quantity) {
      console.error('Late payment oversold, handle manually:', orderId, item.product_name);
    }
    db.prepare('UPDATE products SET stock = MAX(stock - ?, 0) WHERE id = ?').run(item.quantity, item.product_id);
  }
}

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
    // Read the status inside the transaction: the order may have expired since the caller loaded it.
    const current = db.prepare('SELECT status FROM orders WHERE id = ?').get(order.id);
    if (current.status === 'failed') retakeStock(order.id);
    db.prepare("UPDATE orders SET status = 'paid' WHERE id = ? AND status != 'paid'").run(order.id);
  })();
  return 'paid';
}

module.exports = { settlePaid };
