// Unpaid orders hold stock. After ORDER_EXPIRY_MINUTES they are marked failed and the stock is returned.
const db = require('../database');
const ecpay = require('./ecpay');
const { settlePaid } = require('./paymentSettlement');

const DEFAULT_EXPIRY_MINUTES = 24 * 60;

function release(orderId) {
  return db.transaction(() => {
    // The status guard makes restocking happen at most once, even if sweeps overlap.
    const { changes } = db.prepare("UPDATE orders SET status = 'failed' WHERE id = ? AND status = 'pending'").run(orderId);
    if (!changes) return false;
    for (const item of db.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?').all(orderId)) {
      db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(item.quantity, item.product_id);
    }
    // Payment attempts stay 'created' on purpose, so a late payment can still be verified or notified.
    return true;
  })();
}

async function expirePendingOrders({ minutes = Number(process.env.ORDER_EXPIRY_MINUTES) || DEFAULT_EXPIRY_MINUTES, limit = 20 } = {}) {
  const orders = db.prepare(
    // Orders with a recent payment attempt wait. Least recently queried first, so failures cannot starve the rest.
    `SELECT o.* FROM orders o LEFT JOIN payments p ON p.order_id = o.id
     WHERE o.status = 'pending' AND o.created_at <= datetime('now', ?)
     GROUP BY o.id
     HAVING COALESCE(MAX(p.created_at), o.created_at) <= datetime('now', ?)
     ORDER BY COALESCE(MAX(p.last_queried_at), ''), o.created_at LIMIT ?`
  ).all(`-${minutes} minutes`, `-${minutes} minutes`, limit);
  const result = { released: 0, paid: 0, skipped: 0 };

  for (const order of orders) {
    const attempts = db.prepare("SELECT * FROM payments WHERE order_id = ? AND status = 'created'").all(order.id);
    let outcome = 'release';
    try {
      // Never release stock without asking ECPay first: the customer may have paid and not come back.
      for (const attempt of attempts) {
        db.prepare('UPDATE payments SET last_queried_at = ? WHERE id = ?').run(new Date().toISOString(), attempt.id);
        const info = await ecpay.queryTradeInfo(attempt.merchant_trade_no);
        if (info.TradeStatus === '1') {
          outcome = settlePaid(attempt, order, info) === 'paid' ? 'paid' : 'skip';
          break;
        }
      }
    } catch (err) {
      console.error('Order expiry query failed:', order.order_no, err.message);
      outcome = 'skip';
    }
    if (outcome === 'paid') result.paid += 1;
    else if (outcome === 'skip') result.skipped += 1;
    else if (release(order.id)) result.released += 1;
  }
  return result;
}

module.exports = { expirePendingOrders };
