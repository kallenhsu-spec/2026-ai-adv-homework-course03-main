const express = require('express');
const db = require('../database');
const ecpay = require('../services/ecpay');
const { settlePaid } = require('../services/paymentSettlement');

const router = express.Router();

// ECPay requires a plain-text body: "1|OK" means received; anything else makes ECPay retry.
const ok = (res) => res.type('text/plain').send('1|OK');
const fail = (res, status, msg) => res.status(status).type('text/plain').send(`0|${msg}`);

/**
 * @openapi
 * /api/payments/ecpay/return:
 *   post:
 *     summary: 綠界付款結果通知（ReturnURL，Server Notify）
 *     description: 由綠界伺服器呼叫，不使用 JWT。驗證 CheckMacValue 後比對金額並更新付款與訂單狀態，回應純文字 `1|OK`。
 *     tags: [Payments]
 *     requestBody:
 *       required: true
 *       content:
 *         application/x-www-form-urlencoded:
 *           schema:
 *             type: object
 *             properties:
 *               MerchantTradeNo: { type: string }
 *               RtnCode: { type: string }
 *               TradeAmt: { type: string }
 *               TradeNo: { type: string }
 *               PaymentType: { type: string }
 *               CheckMacValue: { type: string }
 *     responses:
 *       200:
 *         description: 純文字 `1|OK`
 *       400:
 *         description: 純文字 `0|...`（簽章錯誤、金額不符或查無交易）
 */
router.post('/ecpay/return', (req, res) => {
  const body = req.body || {};
  const cfg = ecpay.getConfig();

  if (!body.CheckMacValue || !ecpay.verifyCheckMacValue(body, cfg.hashKey, cfg.hashIv)) {
    return fail(res, 400, 'CheckMacValue Error');
  }

  const attempt = db.prepare('SELECT * FROM payments WHERE merchant_trade_no = ?').get(body.MerchantTradeNo);
  if (!attempt) {
    return fail(res, 400, 'Trade Not Found');
  }
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(attempt.order_id);

  // Already settled: ECPay may notify repeatedly, so stay idempotent.
  if (attempt.status === 'paid') {
    return ok(res);
  }

  if (body.RtnCode === '1') {
    if (settlePaid(attempt, order, body) === 'mismatch') {
      return fail(res, 400, 'Amount Mismatch');
    }
    return ok(res);
  }

  // Non-success RtnCode: record the failed attempt, keep the order pending so it can be re-paid.
  db.prepare("UPDATE payments SET status = 'failed' WHERE id = ? AND status = 'created'").run(attempt.id);
  return ok(res);
});

module.exports = router;
