// ECPay AIO helpers.
// Source: ECPay official docs 2862 (AioCheckOut/V5), 2890 (QueryTradeInfo/V5), 2902 (CheckMacValue)
// and skill guides/13-checkmacvalue.md (Node.js implementation).
// Payment results are confirmed two ways: actively calling QueryTradeInfo (orderRoutes verify
// endpoint, works locally) and ECPay's server notify to ReturnURL (paymentRoutes, needs a public URL).
const crypto = require('crypto');

const ENDPOINTS = {
  staging: {
    aio: 'https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5',
    query: 'https://payment-stage.ecpay.com.tw/Cashier/QueryTradeInfo/V5'
  },
  production: {
    aio: 'https://payment.ecpay.com.tw/Cashier/AioCheckOut/V5',
    query: 'https://payment.ecpay.com.tw/Cashier/QueryTradeInfo/V5'
  }
};

// Read at call time so dotenv (loaded in app.js) is always applied first.
function getConfig() {
  const env = process.env.ECPAY_ENV === 'production' ? 'production' : 'staging';
  return {
    merchantId: process.env.ECPAY_MERCHANT_ID,
    hashKey: process.env.ECPAY_HASH_KEY,
    hashIv: process.env.ECPAY_HASH_IV,
    baseUrl: (process.env.BASE_URL || 'http://localhost:3001').replace(/\/$/, ''),
    endpoints: ENDPOINTS[env]
  };
}

function ecpayUrlEncode(source) {
  let encoded = encodeURIComponent(source)
    .replace(/%20/g, '+')
    .replace(/~/g, '%7e')
    .replace(/'/g, '%27');
  encoded = encoded.toLowerCase();
  const replacements = {
    '%2d': '-', '%5f': '_', '%2e': '.', '%21': '!',
    '%2a': '*', '%28': '(', '%29': ')'
  };
  for (const [from, to] of Object.entries(replacements)) {
    encoded = encoded.split(from).join(to);
  }
  return encoded;
}

function generateCheckMacValue(params, hashKey, hashIv) {
  const filtered = Object.entries(params).filter(([k]) => k !== 'CheckMacValue');
  filtered.sort((a, b) => a[0].toLowerCase().localeCompare(b[0].toLowerCase()));
  const paramStr = filtered.map(([k, v]) => `${k}=${v}`).join('&');
  const raw = `HashKey=${hashKey}&${paramStr}&HashIV=${hashIv}`;
  return crypto.createHash('sha256').update(ecpayUrlEncode(raw), 'utf8').digest('hex').toUpperCase();
}

function verifyCheckMacValue(params, hashKey, hashIv) {
  const received = Buffer.from(String(params.CheckMacValue || ''));
  const calculated = Buffer.from(generateCheckMacValue(params, hashKey, hashIv));
  if (received.length !== calculated.length) return false;
  return crypto.timingSafeEqual(received, calculated);
}

// MerchantTradeNo: <=20 chars, alphanumeric only (order_no contains '-', so it cannot be used).
function generateMerchantTradeNo() {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `EC${ts}${rand}`.slice(0, 20);
}

// yyyy/MM/dd HH:mm:ss in UTC+8, required by ECPay regardless of server timezone.
function formatTaipeiTime(date = new Date()) {
  const t = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getUTCFullYear()}/${p(t.getUTCMonth() + 1)}/${p(t.getUTCDate())} ` +
    `${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())}`;
}

// ECPay's WAF blocks some command-like words and the API rejects special characters.
function sanitizeText(text, maxLen) {
  return String(text)
    .replace(/[\x00-\x1F<>&;|`$%'"\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Build the AioCheckOut form fields. The browser must POST these to `action`
 * (top-level navigation, never an iframe).
 */
function buildAioForm(order, items, merchantTradeNo) {
  const cfg = getConfig();
  const itemName = sanitizeText(
    items.map((i) => `${i.product_name} x${i.quantity}`).join('#'),
    200
  ) || 'Flower Life';

  const fields = {
    MerchantID: cfg.merchantId,
    MerchantTradeNo: merchantTradeNo,
    MerchantTradeDate: formatTaipeiTime(),
    PaymentType: 'aio',
    TotalAmount: String(order.total_amount),
    TradeDesc: 'Flower Life Order',
    ItemName: itemName,
    // Server notify endpoint (paymentRoutes). Unreachable locally; verify via QueryTradeInfo instead.
    ReturnURL: `${cfg.baseUrl}/api/payments/ecpay/return`,
    // Only a "back to shop" link; it carries no payment result.
    ClientBackURL: `${cfg.baseUrl}/orders/${order.id}?payment=check`,
    // Every method is open for staging tests only. Before going live, restrict it (IgnorePayment):
    // the offline methods (ATM / CVS / BARCODE) have no code-issuing callback handling here.
    ChoosePayment: 'ALL',
    EncryptType: '1'
  };
  fields.CheckMacValue = generateCheckMacValue(fields, cfg.hashKey, cfg.hashIv);
  return { action: cfg.endpoints.aio, fields };
}

/**
 * Call QueryTradeInfo/V5. Throws on network/HTTP/parse/signature errors.
 * TimeStamp is only valid for 3 minutes, so it is generated per call.
 */
async function queryTradeInfo(merchantTradeNo) {
  const cfg = getConfig();
  const params = {
    MerchantID: cfg.merchantId,
    MerchantTradeNo: merchantTradeNo,
    TimeStamp: String(Math.floor(Date.now() / 1000))
  };
  params.CheckMacValue = generateCheckMacValue(params, cfg.hashKey, cfg.hashIv);

  const res = await fetch(cfg.endpoints.query, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) {
    throw new Error(`ECPay QueryTradeInfo HTTP ${res.status}`);
  }

  // Docs do not state the response encoding explicitly; it is key=value&... in practice.
  const text = await res.text();
  const parsed = Object.fromEntries(new URLSearchParams(text));
  if (!parsed.MerchantTradeNo && !parsed.TradeStatus) {
    throw new Error('ECPay QueryTradeInfo unexpected response');
  }
  if (!verifyCheckMacValue(parsed, cfg.hashKey, cfg.hashIv)) {
    throw new Error('ECPay QueryTradeInfo CheckMacValue mismatch');
  }
  return parsed;
}

module.exports = {
  getConfig,
  ecpayUrlEncode,
  generateCheckMacValue,
  verifyCheckMacValue,
  generateMerchantTradeNo,
  formatTaipeiTime,
  buildAioForm,
  queryTradeInfo
};
