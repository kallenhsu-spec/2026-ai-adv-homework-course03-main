const express = require('express');
const { calculateShipping, isRemoteAddress, ShippingError, FREE_SHIPPING_THRESHOLD } = require('../utils/shipping');

const router = express.Router();

// Query strings are text; anything other than "true"/"false" is passed through so the module rejects it.
const toBoolean = (value) => (value === 'true' ? true : value === 'false' ? false : value);

/**
 * @openapi
 * /api/shipping/quote:
 *   get:
 *     summary: 運費試算（公開、唯讀）
 *     tags: [Shipping]
 *     parameters:
 *       - in: query
 *         name: subtotal
 *         required: true
 *         schema:
 *           type: integer
 *           minimum: 0
 *         description: 商品小計
 *       - in: query
 *         name: deliveryMethod
 *         schema:
 *           type: string
 *           enum: [home, cvs]
 *           default: home
 *       - in: query
 *         name: isRemote
 *         schema:
 *           type: boolean
 *           default: false
 *       - in: query
 *         name: isUrgent
 *         schema:
 *           type: boolean
 *           default: false
 *       - in: query
 *         name: address
 *         schema:
 *           type: string
 *         description: 宅配地址；離島地址會自動加收偏遠費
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
 *                     subtotal:
 *                       type: integer
 *                     baseFee:
 *                       type: integer
 *                     remoteSurcharge:
 *                       type: integer
 *                     urgentSurcharge:
 *                       type: integer
 *                     isRemote:
 *                       type: boolean
 *                     shippingFee:
 *                       type: integer
 *                     total:
 *                       type: integer
 *                     freeShippingThreshold:
 *                       type: integer
 *                 error:
 *                   type: string
 *                   nullable: true
 *                 message:
 *                   type: string
 *       400:
 *         description: 參數不正確
 */
router.get('/quote', (req, res) => {
  const { subtotal, deliveryMethod, isUrgent, address } = req.query;
  let isRemote = toBoolean(req.query.isRemote);
  if (!isRemote && (deliveryMethod || 'home') === 'home' && isRemoteAddress(address)) isRemote = true;
  const amount = typeof subtotal === 'string' && /^\d+$/.test(subtotal) ? Number(subtotal) : NaN;

  try {
    const fees = calculateShipping({
      subtotal: amount,
      deliveryMethod,
      isRemote,
      isUrgent: toBoolean(isUrgent),
    });
    res.json({
      data: {
        subtotal: amount,
        ...fees,
        isRemote: fees.remoteSurcharge > 0,
        total: amount + fees.shippingFee,
        freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
      },
      error: null,
      message: '成功'
    });
  } catch (err) {
    if (!(err instanceof ShippingError)) throw err;
    res.status(400).json({ data: null, error: 'VALIDATION_ERROR', message: err.message });
  }
});

module.exports = router;
