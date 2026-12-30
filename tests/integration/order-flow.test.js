const { randomUUID } = require('crypto');
const { app, request, registerUser } = require('../setup');
const db = require('../../src/database');

const recipient = {
  recipientName: '整合測試收件人',
  recipientEmail: 'integration@example.com',
  recipientAddress: '台北市測試路 1 號',
};

describe('Integration: 會員 → 商品 → 購物車 → 訂單', () => {
  let token;
  let userId;
  let productIds;

  const auth = () => ({ Authorization: `Bearer ${token}` });

  function createProduct(price, stock) {
    const id = randomUUID();
    db.prepare('INSERT INTO products (id, name, price, stock) VALUES (?, ?, ?, ?)')
      .run(id, `測試花束-${id.slice(0, 8)}`, price, stock);
    productIds.push(id);
    return id;
  }

  const addToCart = (productId, quantity) =>
    request(app).post('/api/cart').set(auth()).send({ productId, quantity });
  const createOrder = (extra) =>
    request(app).post('/api/orders').set(auth()).send({ ...recipient, ...extra });

  const stockOf = (id) => db.prepare('SELECT stock FROM products WHERE id = ?').get(id).stock;
  const ordersInDb = () => db.prepare('SELECT * FROM orders WHERE user_id = ?').all(userId);
  const itemsInDb = () => db.prepare(
    'SELECT oi.* FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.user_id = ?'
  ).all(userId);
  const cartInDb = () => db.prepare('SELECT * FROM cart_items WHERE user_id = ?').all(userId);
  const orphanItems = () => db.prepare(
    'SELECT COUNT(*) AS n FROM order_items WHERE order_id NOT IN (SELECT id FROM orders)'
  ).get().n;

  beforeAll(() => {
    // Guard: these tests insert and delete rows directly, so never run them against a file database.
    expect(db.name).toBe(':memory:');
  });

  beforeEach(async () => {
    productIds = [];
    const registered = await registerUser();
    token = registered.token;
    userId = registered.user.id;
  });

  afterEach(() => {
    db.prepare('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id = ?)').run(userId);
    db.prepare('DELETE FROM orders WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(userId);
    for (const id of productIds) db.prepare('DELETE FROM products WHERE id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  });

  it('登入測試會員並取得商品資料', async () => {
    const { email } = db.prepare('SELECT email FROM users WHERE id = ?').get(userId);
    const login = await request(app).post('/api/auth/login').send({ email, password: 'password123' });
    expect(login.status).toBe(200);
    expect(login.body).toMatchObject({ error: null, data: { user: { email } } });
    expect(login.body.data.token).toEqual(expect.any(String));

    const productId = createProduct(500, 5);
    const res = await request(app).get(`/api/products/${productId}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ error: null, data: { id: productId, price: 500, stock: 5 } });
  });

  it.each([
    ['宅配未滿額', 500, 2, {}, 120],
    ['宅配滿額免運', 750, 2, {}, 0],
    ['超商取貨', 750, 2, { deliveryMethod: 'cvs' }, 60],
    ['宅配偏遠加急件', 500, 2, { isRemote: true, isUrgent: true }, 570],
  ])('建立訂單：%s', async (_name, price, quantity, options, fee) => {
    const productId = createProduct(price, 10);
    const cart = await addToCart(productId, quantity);
    expect(cart.status).toBe(200);
    expect(cartInDb()).toHaveLength(1);

    const res = await createOrder(options);
    const total = price * quantity + fee;

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ error: null, message: '訂單建立成功' });
    expect(res.body.data).toMatchObject({ status: 'pending', shipping_fee: fee, total_amount: total });

    expect(ordersInDb()).toEqual([expect.objectContaining({
      id: res.body.data.id,
      order_no: res.body.data.order_no,
      recipient_name: recipient.recipientName,
      recipient_email: recipient.recipientEmail,
      recipient_address: recipient.recipientAddress,
      delivery_method: options.deliveryMethod || 'home',
      is_remote: options.isRemote ? 1 : 0,
      is_urgent: options.isUrgent ? 1 : 0,
      shipping_fee: fee,
      total_amount: total,
      status: 'pending',
    })]);
    expect(itemsInDb()).toEqual([expect.objectContaining({
      order_id: res.body.data.id, product_id: productId, product_price: price, quantity,
    })]);
    expect(stockOf(productId)).toBe(10 - quantity);
    expect(cartInDb()).toHaveLength(0);
  });

  function expectNothingWritten(stocks) {
    expect(ordersInDb()).toHaveLength(0);
    expect(itemsInDb()).toHaveLength(0);
    expect(orphanItems()).toBe(0);
    for (const [id, stock] of stocks) expect(stockOf(id)).toBe(stock);
  }

  it('多品項：經商品 API 取資料，小計、品項、庫存逐一正確，且不動到其他會員的購物車', async () => {
    const other = await registerUser();
    const otherAuth = { Authorization: `Bearer ${other.token}` };
    const ids = [createProduct(300, 10), createProduct(450, 10)];
    const quantities = [2, 1];
    const products = [];
    for (const id of ids) {
      const res = await request(app).get(`/api/products/${id}`);
      expect(res.status).toBe(200);
      products.push(res.body.data);
    }
    try {
      await request(app).post('/api/cart').set(otherAuth).send({ productId: ids[0], quantity: 1 });
      await addToCart(ids[0], quantities[0]);
      await addToCart(ids[1], quantities[1]);

      const res = await createOrder();

      expect(res.status).toBe(201);
      // 300×2 + 450×1 = 1050, below the free-shipping threshold
      expect(res.body.data).toMatchObject({ shipping_fee: 120, total_amount: 1170 });
      const lines = products.map((p, i) => ({
        product_name: p.name, product_price: p.price, quantity: quantities[i],
      }));
      expect(res.body.data.items).toHaveLength(2);
      expect(res.body.data.items).toEqual(expect.arrayContaining(lines.map((l) => expect.objectContaining(l))));
      expect(itemsInDb()).toHaveLength(2);
      expect(itemsInDb()).toEqual(expect.arrayContaining(
        lines.map((l, i) => expect.objectContaining({ ...l, product_id: ids[i] }))
      ));
      expect(ids.map(stockOf)).toEqual([8, 9]);
      expect(cartInDb()).toHaveLength(0);
      expect(db.prepare('SELECT quantity FROM cart_items WHERE user_id = ?').all(other.user.id))
        .toEqual([{ quantity: 1 }]);
    } finally {
      db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(other.user.id);
      db.prepare('DELETE FROM users WHERE id = ?').run(other.user.id);
    }
  });

  it.each([
    ['缺少收件人姓名', { recipientName: '' }, 'VALIDATION_ERROR'],
    ['缺少 Email', { recipientEmail: '' }, 'VALIDATION_ERROR'],
    ['缺少地址', { recipientAddress: '' }, 'VALIDATION_ERROR'],
    ['未知配送方式', { deliveryMethod: 'drone' }, 'VALIDATION_ERROR'],
    ['超商取貨選偏遠', { deliveryMethod: 'cvs', isRemote: true }, 'VALIDATION_ERROR'],
  ])('失敗不寫入：%s', async (_name, options, error) => {
    const productId = createProduct(500, 10);
    await addToCart(productId, 2);

    const res = await createOrder(options);

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ data: null, error });
    expectNothingWritten([[productId, 10]]);
    expect(cartInDb()).toHaveLength(1);
  });

  it('失敗不寫入：下單時庫存不足', async () => {
    const productId = createProduct(500, 10);
    await addToCart(productId, 3);
    db.prepare('UPDATE products SET stock = 1 WHERE id = ?').run(productId);

    const res = await createOrder();

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ data: null, error: 'STOCK_INSUFFICIENT' });
    expectNothingWritten([[productId, 1]]);
    expect(cartInDb()).toHaveLength(1);
  });

  it('交易中途失敗時整筆回滾', async () => {
    const first = createProduct(500, 10);
    const second = createProduct(600, 10);
    await addToCart(first, 2);
    await addToCart(second, 1);
    // Fail on the second item, after the order, the first item and its stock update were already written.
    db.exec(`CREATE TRIGGER fail_second_item BEFORE INSERT ON order_items
             WHEN NEW.product_id = '${second}' BEGIN SELECT RAISE(ABORT, 'forced failure'); END`);
    try {
      const res = await createOrder();

      expect(res.status).toBe(500);
      expect(res.body).toMatchObject({ data: null, error: 'INTERNAL_ERROR' });
      expectNothingWritten([[first, 10], [second, 10]]);
      expect(cartInDb()).toHaveLength(2);
    } finally {
      db.exec('DROP TRIGGER fail_second_item');
    }
  });
});
