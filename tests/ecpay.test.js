const { app, request, registerUser } = require('./setup');
const ecpay = require('../src/services/ecpay');
const vectors = require('./fixtures/ecpay-checkmacvalue.json');

const HASH_KEY = process.env.ECPAY_HASH_KEY;
const HASH_IV = process.env.ECPAY_HASH_IV;

function mockQueryResponse(overrides, requestedNo = 'X') {
  const body = {
    MerchantID: process.env.ECPAY_MERCHANT_ID,
    MerchantTradeNo: requestedNo,
    TradeNo: '2611300000000001',
    TradeAmt: '0',
    PaymentDate: '2026/11/30 12:00:00',
    PaymentType: 'Credit_CreditCard',
    TradeStatus: '1',
    ItemName: 'test',
    ...overrides
  };
  body.CheckMacValue = ecpay.generateCheckMacValue(body, HASH_KEY, HASH_IV);
  return new Response(new URLSearchParams(body).toString(), { status: 200 });
}

async function createPendingOrder() {
  const { token } = await registerUser();
  const prod = await request(app).get('/api/products');
  const productId = prod.body.data.products[0].id;
  await request(app).post('/api/cart').set('Authorization', `Bearer ${token}`).send({ productId, quantity: 1 });
  const order = await request(app)
    .post('/api/orders')
    .set('Authorization', `Bearer ${token}`)
    .send({ recipientName: '綠界測試', recipientEmail: 'ecpay@example.com', recipientAddress: '台北市測試路 1 號' });
  return { token, order: order.body.data };
}

describe('ECPay CheckMacValue', () => {
  it('matches official test vectors (SHA256)', () => {
    for (const v of vectors.vectors.filter((x) => x.method === 'SHA256' && x.params)) {
      expect(ecpay.generateCheckMacValue(v.params, v.hashKey, v.hashIV)).toBe(v.expected);
    }
  });

  it('rejects tampered values', () => {
    const params = { MerchantID: '1', TradeStatus: '1' };
    params.CheckMacValue = ecpay.generateCheckMacValue(params, HASH_KEY, HASH_IV);
    expect(ecpay.verifyCheckMacValue(params, HASH_KEY, HASH_IV)).toBe(true);
    expect(ecpay.verifyCheckMacValue({ ...params, TradeStatus: '0' }, HASH_KEY, HASH_IV)).toBe(false);
  });
});

describe('ECPay checkout & verify', () => {
  let token;
  let order;
  let fetchSpy;

  beforeAll(async () => {
    ({ token, order } = await createPendingOrder());
  });

  afterEach(() => {
    if (fetchSpy) fetchSpy.mockRestore();
  });

  it('checkout requires auth', async () => {
    const res = await request(app).post(`/api/orders/${order.id}/ecpay/checkout`);
    expect(res.status).toBe(401);
  });

  it('checkout returns a signed AIO form', async () => {
    const res = await request(app)
      .post(`/api/orders/${order.id}/ecpay/checkout`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const { action, fields } = res.body.data;
    expect(action).toContain('AioCheckOut/V5');
    expect(fields.MerchantTradeNo.length).toBeLessThanOrEqual(20);
    expect(fields.MerchantTradeNo).toMatch(/^[A-Za-z0-9]+$/);
    expect(fields.TotalAmount).toBe(String(order.total_amount));
    expect(ecpay.verifyCheckMacValue(fields, HASH_KEY, HASH_IV)).toBe(true);
  });

  it('checkout returns 404 for another user\'s order', async () => {
    const other = await registerUser();
    const res = await request(app)
      .post(`/api/orders/${order.id}/ecpay/checkout`)
      .set('Authorization', `Bearer ${other.token}`);
    expect(res.status).toBe(404);
  });

  it('verify keeps order pending when TradeStatus=0', async () => {
    fetchSpy = echoFetch({ TradeStatus: '0', TradeAmt: String(order.total_amount) });
    const res = await request(app)
      .post(`/api/orders/${order.id}/ecpay/verify`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.state).toBe('pending');
    expect(res.body.data.order.status).toBe('pending');
  });

  it('verify throttles repeated queries', async () => {
    const res = await request(app)
      .post(`/api/orders/${order.id}/ecpay/verify`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(429);
  });
});

describe('ECPay verify outcomes', () => {
  async function checkout(token, order) {
    await request(app).post(`/api/orders/${order.id}/ecpay/checkout`).set('Authorization', `Bearer ${token}`);
  }
  const verify = (token, order) =>
    request(app).post(`/api/orders/${order.id}/ecpay/verify`).set('Authorization', `Bearer ${token}`);

  afterEach(() => vi.restoreAllMocks());

  it('marks order paid when TradeStatus=1, then is idempotent', async () => {
    const { token, order } = await createPendingOrder();
    await checkout(token, order);
    const spy = echoFetch({ TradeStatus: '1', TradeAmt: String(order.total_amount) });
    const res = await verify(token, order);
    expect(res.body.data.state).toBe('paid');
    expect(res.body.data.order.status).toBe('paid');

    spy.mockClear();
    const again = await verify(token, order);
    expect(again.body.data.state).toBe('paid');
    expect(spy).not.toHaveBeenCalled();
  });

  it('keeps order pending and allows retry when TradeStatus=10200095', async () => {
    const { token, order } = await createPendingOrder();
    await checkout(token, order);
    echoFetch({ TradeStatus: '10200095' });
    const res = await verify(token, order);
    expect(res.body.data.state).toBe('failed_attempt');
    expect(res.body.data.order.status).toBe('pending');

    const retry = await request(app).post(`/api/orders/${order.id}/ecpay/checkout`).set('Authorization', `Bearer ${token}`);
    expect(retry.status).toBe(200);
  });

  it('rejects amount mismatch without changing status', async () => {
    const { token, order } = await createPendingOrder();
    await checkout(token, order);
    echoFetch({ TradeStatus: '1', TradeAmt: '1' });
    const res = await verify(token, order);
    expect(res.status).toBe(502);
    expect(res.body.error).toBe('PAYMENT_MISMATCH');
    const detail = await request(app).get(`/api/orders/${order.id}`).set('Authorization', `Bearer ${token}`);
    expect(detail.body.data.status).toBe('pending');
  });

  it('rejects a bad CheckMacValue without changing status', async () => {
    const { token, order } = await createPendingOrder();
    await checkout(token, order);
    vi.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
      const no = new URLSearchParams(init.body).get('MerchantTradeNo');
      const text = (await mockQueryResponse({ TradeStatus: '1', TradeAmt: String(order.total_amount) }, no).text())
        .replace(/CheckMacValue=[0-9A-F]+/, 'CheckMacValue=' + '0'.repeat(64));
      return new Response(text, { status: 200 });
    });
    const res = await verify(token, order);
    expect(res.status).toBe(502);
    const detail = await request(app).get(`/api/orders/${order.id}`).set('Authorization', `Bearer ${token}`);
    expect(detail.body.data.status).toBe('pending');
  });
});

describe('ECPay ReturnURL notify', () => {
  async function checkoutNo(token, order) {
    const res = await request(app).post(`/api/orders/${order.id}/ecpay/checkout`).set('Authorization', `Bearer ${token}`);
    return res.body.data.merchantTradeNo;
  }
  function notify(overrides) {
    const body = { MerchantID: process.env.ECPAY_MERCHANT_ID, RtnCode: '1', TradeNo: '2611300000000002',
      PaymentType: 'Credit_CreditCard', ...overrides };
    if (!('CheckMacValue' in overrides)) body.CheckMacValue = ecpay.generateCheckMacValue(body, HASH_KEY, HASH_IV);
    return request(app).post('/api/payments/ecpay/return').type('form').send(body);
  }
  const status = async (token, order) =>
    (await request(app).get(`/api/orders/${order.id}`).set('Authorization', `Bearer ${token}`)).body.data.status;

  it('marks order paid without JWT and replies 1|OK (idempotent)', async () => {
    const { token, order } = await createPendingOrder();
    const no = await checkoutNo(token, order);
    const params = { MerchantTradeNo: no, TradeAmt: String(order.total_amount) };
    const res = await notify(params);
    expect(res.status).toBe(200);
    expect(res.text).toBe('1|OK');
    expect(await status(token, order)).toBe('paid');
    expect((await notify(params)).text).toBe('1|OK');
  });

  it('rejects a bad CheckMacValue', async () => {
    const { token, order } = await createPendingOrder();
    const no = await checkoutNo(token, order);
    const res = await notify({ MerchantTradeNo: no, TradeAmt: String(order.total_amount), CheckMacValue: '0'.repeat(64) });
    expect(res.status).toBe(400);
    expect(res.text).toMatch(/^0\|/);
    expect(await status(token, order)).toBe('pending');
  });

  it('rejects an amount mismatch', async () => {
    const { token, order } = await createPendingOrder();
    const no = await checkoutNo(token, order);
    const res = await notify({ MerchantTradeNo: no, TradeAmt: '1' });
    expect(res.status).toBe(400);
    expect(await status(token, order)).toBe('pending');
  });

  it('keeps order pending when RtnCode is not 1', async () => {
    const { token, order } = await createPendingOrder();
    const no = await checkoutNo(token, order);
    const res = await notify({ MerchantTradeNo: no, TradeAmt: String(order.total_amount), RtnCode: '10100058' });
    expect(res.text).toBe('1|OK');
    expect(await status(token, order)).toBe('pending');
  });
});

// Build a fetch mock that echoes the MerchantTradeNo found in the request body.
function echoFetch(overrides) {
  return vi.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
    const no = new URLSearchParams(init.body).get('MerchantTradeNo');
    return mockQueryResponse(overrides, no);
  });
}
