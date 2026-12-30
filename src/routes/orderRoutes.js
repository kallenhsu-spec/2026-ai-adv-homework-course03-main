const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../database');
const authMiddleware = require('../middleware/authMiddleware');
const ecpay = require('../services/ecpay');
const { settlePaid } = require('../services/paymentSettlement');
const { calculateShipping, isRemoteAddress, ShippingError } = require('../utils/shipping');

const VERIFY_MIN_INTERVAL_MS = 10 * 1000;

const router = express.Router();

router.use(authMiddleware);

function generateOrderNo() {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
  const random = uuidv4().slice(0, 5).toUpperCase();
  return `ORD-${dateStr}-${random}`;
}

/**
 * @openapi
 * /api/orders:
 *   post:
 *     summary: 從購物車建立訂單
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [recipientName, recipientEmail, recipientAddress]
 *             properties:
 *               recipientName:
 *                 type: string
 *               recipientEmail:
 *                 type: string
 *                 format: email
 *               recipientAddress:
 *                 type: string
 *                 description: 收件地址；超商取貨時填取貨門市
 *               deliveryMethod:
 *                 type: string
 *                 enum: [home, cvs]
 *                 default: home
 *                 description: home 宅配（120 元，小計滿 1500 免收）、cvs 超商取貨（固定 60 元）
 *               isRemote:
 *                 type: boolean
 *                 default: false
 *                 description: 偏遠地區加收 200 元，僅限宅配
 *               isUrgent:
 *                 type: boolean
 *                 default: false
 *                 description: 當日急件加收 250 元，僅限宅配
 *     responses:
 *       201:
 *         description: 訂單建立成功
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                     order_no:
 *                       type: string
 *                     total_amount:
 *                       type: integer
 *                       description: 商品小計 + 運費
 *                     shipping_fee:
 *                       type: integer
 *                     delivery_method:
 *                       type: string
 *                       enum: [home, cvs]
 *                     is_remote:
 *                       type: integer
 *                       enum: [0, 1]
 *                     is_urgent:
 *                       type: integer
 *                       enum: [0, 1]
 *                     status:
 *                       type: string
 *                     items:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           product_name:
 *                             type: string
 *                           product_price:
 *                             type: integer
 *                           quantity:
 *                             type: integer
 *                     created_at:
 *                       type: string
 *                 error:
 *                   type: string
 *                   nullable: true
 *                 message:
 *                   type: string
 *       400:
 *         description: 購物車為空、庫存不足、收件資訊缺失或配送選項不正確
 */
router.post('/', (req, res) => {
  const { recipientName, recipientEmail, recipientAddress } = req.body;
  const userId = req.user.userId;

  if (!recipientName || !recipientEmail || !recipientAddress) {
    return res.status(400).json({
      data: null,
      error: 'VALIDATION_ERROR',
      message: '收件人姓名、Email 和地址為必填欄位'
    });
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(recipientEmail)) {
    return res.status(400).json({
      data: null,
      error: 'VALIDATION_ERROR',
      message: 'Email 格式不正確'
    });
  }

  // Get cart items with product info
  const cartItems = db.prepare(
    `SELECT ci.id, ci.product_id, ci.quantity,
            p.name as product_name, p.price as product_price, p.stock as product_stock
     FROM cart_items ci
     JOIN products p ON ci.product_id = p.id
     WHERE ci.user_id = ?`
  ).all(userId);

  if (cartItems.length === 0) {
    return res.status(400).json({
      data: null,
      error: 'CART_EMPTY',
      message: '購物車為空'
    });
  }

  // Check stock
  const insufficientItems = cartItems.filter(item => item.quantity > item.product_stock);
  if (insufficientItems.length > 0) {
    const names = insufficientItems.map(i => i.product_name).join(', ');
    return res.status(400).json({
      data: null,
      error: 'STOCK_INSUFFICIENT',
      message: `以下商品庫存不足：${names}`
    });
  }

  // Calculate total
  const subtotal = cartItems.reduce(
    (sum, item) => sum + item.product_price * item.quantity, 0
  );

  const { deliveryMethod = 'home', isUrgent = false } = req.body;
  let { isRemote = false } = req.body;
  // The address decides for outlying islands, so an unticked box cannot skip the surcharge.
  if (isRemote === false && deliveryMethod === 'home' && isRemoteAddress(recipientAddress)) isRemote = true;
  let shippingFee;
  try {
    ({ shippingFee } = calculateShipping({ subtotal, deliveryMethod, isRemote, isUrgent }));
  } catch (err) {
    if (!(err instanceof ShippingError)) throw err;
    return res.status(400).json({ data: null, error: 'VALIDATION_ERROR', message: err.message });
  }
  const totalAmount = subtotal + shippingFee;

  const orderId = uuidv4();
  const orderNo = generateOrderNo();

  // Transaction: create order, order items, deduct stock, clear cart
  const createOrder = db.transaction(() => {
    db.prepare(
      `INSERT INTO orders (id, order_no, user_id, recipient_name, recipient_email, recipient_address, total_amount,
                           shipping_fee, delivery_method, is_remote, is_urgent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(orderId, orderNo, userId, recipientName, recipientEmail, recipientAddress, totalAmount,
      shippingFee, deliveryMethod, Number(isRemote), Number(isUrgent));

    const insertItem = db.prepare(
      `INSERT INTO order_items (id, order_id, product_id, product_name, product_price, quantity)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    const updateStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');

    for (const item of cartItems) {
      insertItem.run(uuidv4(), orderId, item.product_id, item.product_name, item.product_price, item.quantity);
      updateStock.run(item.quantity, item.product_id);
    }

    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(userId);
  });

  createOrder();

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  const orderItems = db.prepare(
    'SELECT product_name, product_price, quantity FROM order_items WHERE order_id = ?'
  ).all(orderId);

  res.status(201).json({
    data: {
      id: order.id,
      order_no: order.order_no,
      total_amount: order.total_amount,
      shipping_fee: order.shipping_fee,
      delivery_method: order.delivery_method,
      is_remote: order.is_remote,
      is_urgent: order.is_urgent,
      status: order.status,
      items: orderItems,
      created_at: order.created_at
    },
    error: null,
    message: '訂單建立成功'
  });
});

/**
 * @openapi
 * /api/orders:
 *   get:
 *     summary: 自己的訂單列表
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: 成功
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: object
 *                   properties:
 *                     orders:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           id:
 *                             type: string
 *                           order_no:
 *                             type: string
 *                           total_amount:
 *                             type: integer
 *                           status:
 *                             type: string
 *                           created_at:
 *                             type: string
 *                 error:
 *                   type: string
 *                   nullable: true
 *                 message:
 *                   type: string
 */
router.get('/', (req, res) => {
  const orders = db.prepare(
    'SELECT id, order_no, total_amount, status, created_at FROM orders WHERE user_id = ? ORDER BY created_at DESC'
  ).all(req.user.userId);

  res.json({
    data: { orders },
    error: null,
    message: '成功'
  });
});

/**
 * @openapi
 * /api/orders/{id}:
 *   get:
 *     summary: 訂單詳情
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: 成功
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                     order_no:
 *                       type: string
 *                     recipient_name:
 *                       type: string
 *                     recipient_email:
 *                       type: string
 *                     recipient_address:
 *                       type: string
 *                     total_amount:
 *                       type: integer
 *                     shipping_fee:
 *                       type: integer
 *                     delivery_method:
 *                       type: string
 *                       enum: [home, cvs]
 *                     is_remote:
 *                       type: integer
 *                       enum: [0, 1]
 *                     is_urgent:
 *                       type: integer
 *                       enum: [0, 1]
 *                     status:
 *                       type: string
 *                     created_at:
 *                       type: string
 *                     items:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           id:
 *                             type: string
 *                           product_id:
 *                             type: string
 *                           product_name:
 *                             type: string
 *                           product_price:
 *                             type: integer
 *                           quantity:
 *                             type: integer
 *                 error:
 *                   type: string
 *                   nullable: true
 *                 message:
 *                   type: string
 *       404:
 *         description: 訂單不存在
 */
router.get('/:id', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.userId);

  if (!order) {
    return res.status(404).json({ data: null, error: 'NOT_FOUND', message: '訂單不存在' });
  }

  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);

  res.json({
    data: { ...order, items },
    error: null,
    message: '成功'
  });
});

/**
 * @openapi
 * /api/orders/{id}/ecpay/checkout:
 *   post:
 *     summary: 建立綠界 AIO 付款表單（每次呼叫產生新的 MerchantTradeNo）
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: 回傳需由瀏覽器 POST 至綠界的 action 與 fields
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: object
 *                   properties:
 *                     action:
 *                       type: string
 *                     fields:
 *                       type: object
 *                       additionalProperties:
 *                         type: string
 *                     merchantTradeNo:
 *                       type: string
 *                 error:
 *                   type: string
 *                   nullable: true
 *                 message:
 *                   type: string
 *       400:
 *         description: 訂單狀態不是 pending
 *       404:
 *         description: 訂單不存在
 */
router.post('/:id/ecpay/checkout', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.userId);
  if (!order) {
    return res.status(404).json({ data: null, error: 'NOT_FOUND', message: '訂單不存在' });
  }
  if (order.status !== 'pending') {
    return res.status(400).json({
      data: null,
      error: 'INVALID_STATUS',
      message: '訂單狀態不是 pending，無法付款'
    });
  }

  const items = db.prepare('SELECT product_name, quantity FROM order_items WHERE order_id = ?').all(order.id);
  const merchantTradeNo = ecpay.generateMerchantTradeNo();

  db.prepare(
    'INSERT INTO payments (id, order_id, merchant_trade_no) VALUES (?, ?, ?)'
  ).run(uuidv4(), order.id, merchantTradeNo);

  const form = ecpay.buildAioForm(order, items, merchantTradeNo);

  res.json({
    data: { action: form.action, fields: form.fields, merchantTradeNo },
    error: null,
    message: '請前往綠界完成付款'
  });
});

/**
 * @openapi
 * /api/orders/{id}/ecpay/verify:
 *   post:
 *     summary: 主動呼叫綠界 QueryTradeInfo 查詢並更新付款結果
 *     description: 本地端無法接收綠界 Server Notify，付款結果以此端點主動查詢確認。同一筆付款嘗試 10 秒內不可重複查詢。
 *     tags: [Orders]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: 查詢完成，state 為 paid / pending / failed_attempt
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: object
 *                   properties:
 *                     state:
 *                       type: string
 *                       enum: [paid, pending, failed_attempt]
 *                     order:
 *                       type: object
 *                 error:
 *                   type: string
 *                   nullable: true
 *                 message:
 *                   type: string
 *       404:
 *         description: 訂單或付款紀錄不存在
 *       429:
 *         description: 查詢過於頻繁
 *       502:
 *         description: 綠界查詢失敗或回應驗證失敗（訂單狀態不變）
 */
router.post('/:id/ecpay/verify', async (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.userId);
  if (!order) {
    return res.status(404).json({ data: null, error: 'NOT_FOUND', message: '訂單不存在' });
  }

  const respond = (state, message) => {
    const current = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
    return res.json({ data: { state, order: { ...current, items } }, error: null, message });
  };

  if (order.status === 'paid') {
    return respond('paid', '訂單已付款');
  }

  const attempts = db.prepare(
    "SELECT * FROM payments WHERE order_id = ? AND status = 'created' ORDER BY created_at DESC, rowid DESC"
  ).all(order.id);

  if (attempts.length === 0) {
    const any = db.prepare('SELECT COUNT(*) AS c FROM payments WHERE order_id = ?').get(order.id);
    if (any.c === 0) {
      return res.status(404).json({ data: null, error: 'NOT_FOUND', message: '尚無付款紀錄，請先前往付款' });
    }
    return respond('failed_attempt', '上次付款未成功，請重新付款');
  }

  // Throttle: ECPay blocks over-frequent callers with HTTP 403 for 30 minutes.
  const now = Date.now();
  const queryable = attempts.filter(
    (a) => !a.last_queried_at || now - new Date(a.last_queried_at).getTime() >= VERIFY_MIN_INTERVAL_MS
  );
  if (queryable.length === 0) {
    return res.status(429).json({
      data: null,
      error: 'TOO_MANY_REQUESTS',
      message: '查詢過於頻繁，請稍後再試'
    });
  }

  let pendingCount = 0;
  let failedCount = 0;
  try {
    for (const attempt of queryable) {
      const info = await ecpay.queryTradeInfo(attempt.merchant_trade_no);
      db.prepare('UPDATE payments SET last_queried_at = ? WHERE id = ?')
        .run(new Date().toISOString(), attempt.id);

      if (info.TradeStatus === '1') {
        if (settlePaid(attempt, order, info) === 'mismatch') {
          return res.status(502).json({
            data: null,
            error: 'PAYMENT_MISMATCH',
            message: '付款資料與訂單不符，請聯繫客服'
          });
        }
        return respond('paid', '付款成功');
      }

      if (info.TradeStatus === '10200095') {
        db.prepare("UPDATE payments SET status = 'failed' WHERE id = ?").run(attempt.id);
        failedCount += 1;
      } else {
        pendingCount += 1;
      }
    }
  } catch (err) {
    console.error('ECPay verify error:', err.message, err.cause ? `(${err.cause.code || err.cause.message})` : '');
    return res.status(502).json({
      data: null,
      error: 'PAYMENT_QUERY_FAILED',
      message: '查詢綠界付款結果失敗，請稍後再試'
    });
  }

  if (pendingCount > 0) {
    return respond('pending', '綠界尚未確認付款，請稍後再查詢');
  }
  return respond('failed_attempt', failedCount > 0 ? '付款未完成，可重新付款' : '尚未付款');
});

module.exports = router;
