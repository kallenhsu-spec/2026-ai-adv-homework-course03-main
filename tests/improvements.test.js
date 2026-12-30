const { randomUUID } = require('crypto');
const { app, request, registerUser, getAdminToken } = require('./setup');
const db = require('../src/database');
const ecpay = require('../src/services/ecpay');
const { expirePendingOrders } = require('../src/services/orderExpiry');
const { isRemoteAddress } = require('../src/utils/shipping');

const recipient = { recipientName: '王小美', recipientEmail: 'a@example.com', recipientAddress: '台北市測試路 1 號' };

function createProduct(price = 500, stock = 10) {
  const id = randomUUID();
  db.prepare('INSERT INTO products (id, name, price, stock) VALUES (?, ?, ?, ?)').run(id, `花-${id.slice(0, 8)}`, price, stock);
  return id;
}
const stockOf = (id) => db.prepare('SELECT stock FROM products WHERE id = ?').get(id).stock;
const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const addToCart = (headers, productId, quantity) =>
  request(app).post('/api/cart').set(headers).send({ productId, quantity });

async function placeOrder(productId, quantity, extra = {}) {
  const { token } = await registerUser();
  await addToCart(bearer(token), productId, quantity);
  const res = await request(app).post('/api/orders').set(bearer(token)).send({ ...recipient, ...extra });
  return { token, order: res.body.data };
}
const age = (orderId) =>
  db.prepare("UPDATE orders SET created_at = datetime('now', '-2 days') WHERE id = ?").run(orderId);
const statusOf = (orderId) => db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId).status;

describe('訪客購物車併入會員', () => {
  const session = () => ({ 'X-Session-Id': `guest-${randomUUID()}` });
  const cartOf = async (token) => (await request(app).get('/api/cart').set(bearer(token))).body.data.items;

  it('註冊時併入', async () => {
    const guest = session();
    const product = createProduct();
    await addToCart(guest, product, 2);
    const res = await request(app).post('/api/auth/register').set(guest)
      .send({ email: `${randomUUID()}@example.com`, password: 'password123', name: 'x' });
    expect(await cartOf(res.body.data.token)).toEqual([expect.objectContaining({ product_id: product, quantity: 2 })]);
  });

  it('登入時同商品相加，上限為庫存', async () => {
    const email = `${randomUUID()}@example.com`;
    const { token } = await registerUser({ email });
    const product = createProduct(500, 3);
    await addToCart(bearer(token), product, 2);
    const guest = session();
    await addToCart(guest, product, 2);

    await request(app).post('/api/auth/login').set(guest).send({ email, password: 'password123' });

    expect(await cartOf(token)).toEqual([expect.objectContaining({ product_id: product, quantity: 3 })]);
    expect((await request(app).get('/api/cart').set(guest)).body.data.items).toEqual([]);
  });

  it('密碼錯誤不併入', async () => {
    const email = `${randomUUID()}@example.com`;
    await registerUser({ email });
    const guest = session();
    await addToCart(guest, createProduct(), 1);
    await request(app).post('/api/auth/login').set(guest).send({ email, password: 'wrong-password' });
    expect((await request(app).get('/api/cart').set(guest)).body.data.items).toHaveLength(1);
  });
});

describe('逾時未付款訂單', () => {
  afterEach(() => vi.restoreAllMocks());

  it('沒有付款嘗試且逾時：標記失敗並回補庫存，只回補一次', async () => {
    const product = createProduct(500, 10);
    const { order } = await placeOrder(product, 3);
    age(order.id);
    await expirePendingOrders();
    await expirePendingOrders();
    expect(statusOf(order.id)).toBe('failed');
    expect(stockOf(product)).toBe(10);
  });

  it('未逾時不處理', async () => {
    const product = createProduct(500, 10);
    const { order } = await placeOrder(product, 3);
    await expirePendingOrders();
    expect(statusOf(order.id)).toBe('pending');
    expect(stockOf(product)).toBe(7);
  });

  async function orderWithAttempt({ attemptIsOld = true } = {}) {
    const product = createProduct(500, 10);
    const { token, order } = await placeOrder(product, 1);
    await request(app).post(`/api/orders/${order.id}/ecpay/checkout`).set(bearer(token));
    age(order.id);
    if (attemptIsOld) db.prepare("UPDATE payments SET created_at = datetime('now', '-2 days') WHERE order_id = ?").run(order.id);
    return { token, product, order };
  }

  it('剛發起付款的訂單先不釋放', async () => {
    const { order } = await orderWithAttempt({ attemptIsOld: false });
    const query = vi.spyOn(ecpay, 'queryTradeInfo');
    await expirePendingOrders();
    expect(query).not.toHaveBeenCalled();
    expect(statusOf(order.id)).toBe('pending');
  });

  it('釋放後才付款成功：訂單改為已付款並重新扣庫存', async () => {
    const { token, product, order } = await orderWithAttempt();
    const query = vi.spyOn(ecpay, 'queryTradeInfo').mockResolvedValue({ TradeStatus: '0' });
    await expirePendingOrders();
    expect(stockOf(product)).toBe(10);
    db.prepare('UPDATE payments SET last_queried_at = NULL WHERE order_id = ?').run(order.id);
    query.mockImplementation(async (no) => ({ MerchantTradeNo: no, TradeStatus: '1', TradeAmt: String(order.total_amount) }));

    const res = await request(app).post(`/api/orders/${order.id}/ecpay/verify`).set(bearer(token));

    expect(res.body.data.state).toBe('paid');
    expect(statusOf(order.id)).toBe('paid');
    expect(stockOf(product)).toBe(9);
  });

  it('綠界回報已付款：結算為 paid，不回補', async () => {
    const { product, order } = await orderWithAttempt();
    vi.spyOn(ecpay, 'queryTradeInfo').mockImplementation(async (no) => ({
      MerchantTradeNo: no, TradeStatus: '1', TradeAmt: String(order.total_amount),
    }));
    await expirePendingOrders();
    expect(statusOf(order.id)).toBe('paid');
    expect(stockOf(product)).toBe(9);
  });

  it('查詢失敗：保持 pending，不回補', async () => {
    const { product, order } = await orderWithAttempt();
    vi.spyOn(ecpay, 'queryTradeInfo').mockRejectedValue(new Error('network'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expirePendingOrders();
    expect(statusOf(order.id)).toBe('pending');
    expect(stockOf(product)).toBe(9);
  });

  it('綠界回報未付款：標記失敗並回補', async () => {
    const { product, order } = await orderWithAttempt();
    vi.spyOn(ecpay, 'queryTradeInfo').mockResolvedValue({ TradeStatus: '0' });
    await expirePendingOrders();
    expect(statusOf(order.id)).toBe('failed');
    expect(stockOf(product)).toBe(10);
  });
});

describe('刪除購物車中的商品', () => {
  it('連同購物車項目一併刪除', async () => {
    const product = createProduct();
    const { token } = await registerUser();
    await addToCart(bearer(token), product, 1);
    const res = await request(app).delete(`/api/admin/products/${product}`).set(bearer(await getAdminToken()));
    expect(res.status).toBe(200);
    expect(db.prepare('SELECT COUNT(*) n FROM cart_items WHERE product_id = ?').get(product).n).toBe(0);
  });
});

describe('偏遠地區由地址判斷', () => {
  it.each(['880 澎湖縣馬公市', '金門縣金城鎮', '209連江縣南竿鄉', '台東縣蘭嶼鄉', '屏東縣琉球鄉', '951 台東縣綠島鄉', '台灣澎湖縣馬公市', '臺灣省澎湖縣', '福建省金門縣金城鎮'])(
    '%s 是偏遠', (address) => expect(isRemoteAddress(address)).toBe(true));
  it.each(['金門街 1 號', '台北市大安區和平東路 100 號', '台北市金門街 1 號', '新北市綠島街 880 號', '', undefined])(
    '%s 不是偏遠', (address) => expect(isRemoteAddress(address)).toBe(false));

  it('宅配地址在離島時，未勾選也加收', async () => {
    const { order } = await placeOrder(createProduct(), 1, { recipientAddress: '澎湖縣馬公市中正路 1 號' });
    expect(order).toMatchObject({ is_remote: 1, shipping_fee: 320 });
  });

  it('超商取貨不因門市地址加收', async () => {
    const { order } = await placeOrder(createProduct(), 1, { deliveryMethod: 'cvs', recipientAddress: '澎湖縣馬公門市' });
    expect(order).toMatchObject({ is_remote: 0, shipping_fee: 60 });
  });

  it('試算端點接受 address', async () => {
    const res = await request(app).get('/api/shipping/quote').query({ subtotal: 500, address: '金門縣金城鎮' });
    expect(res.body.data).toMatchObject({ remoteSurcharge: 200, shippingFee: 320, isRemote: true });
  });
});

describe('頁面運費文字取自模組', () => {
  it('首頁與結帳頁顯示常數', async () => {
    const shipping = require('../src/utils/shipping');
    expect(app.locals.shipping).toBe(shipping);
    const home = (await request(app).get('/')).text;
    expect(home).toContain(`滿 NT$ ${shipping.FREE_SHIPPING_THRESHOLD.toLocaleString('en-US')}`);
    const checkout = (await request(app).get('/checkout')).text;
    expect(checkout).toContain(`基本運費 NT$ ${shipping.BASE_FEES.home}`);
  });
});
