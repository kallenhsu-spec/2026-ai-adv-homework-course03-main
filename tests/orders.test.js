const { app, request, registerUser, getAdminToken } = require('./setup');

describe('Orders API', () => {
  let userToken;
  let productId;
  let orderId;

  beforeAll(async () => {
    // Register a user for order tests
    const { token } = await registerUser();
    userToken = token;

    // Get a product id
    const prodRes = await request(app).get('/api/products');
    productId = prodRes.body.data.products[0].id;

    // Add product to cart
    await request(app)
      .post('/api/cart')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ productId, quantity: 1 });
  });

  it('should create an order from cart', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        recipientName: '測試收件人',
        recipientEmail: 'recipient@example.com',
        recipientAddress: '台北市測試路 123 號',
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('data');
    expect(res.body).toHaveProperty('error', null);
    expect(res.body).toHaveProperty('message');
    expect(res.body.data).toHaveProperty('id');
    expect(res.body.data).toHaveProperty('order_no');
    expect(res.body.data).toHaveProperty('total_amount');
    expect(res.body.data).toHaveProperty('status', 'pending');
    expect(res.body.data).toHaveProperty('items');
    expect(Array.isArray(res.body.data.items)).toBe(true);

    orderId = res.body.data.id;
  });

  it('should fail to create order with empty cart', async () => {
    // The cart was already cleared by the previous order
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        recipientName: '測試收件人',
        recipientEmail: 'recipient@example.com',
        recipientAddress: '台北市測試路 123 號',
      });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('data', null);
    expect(res.body).toHaveProperty('error');
  });

  it('should fail to create order without auth', async () => {
    const res = await request(app)
      .post('/api/orders')
      .send({
        recipientName: '測試收件人',
        recipientEmail: 'recipient@example.com',
        recipientAddress: '台北市測試路 123 號',
      });

    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error');
    expect(res.body.error).not.toBeNull();
  });

  it('should get order list', async () => {
    const res = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${userToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('data');
    expect(res.body).toHaveProperty('error', null);
    expect(res.body.data).toHaveProperty('orders');
    expect(Array.isArray(res.body.data.orders)).toBe(true);
    expect(res.body.data.orders.length).toBeGreaterThan(0);
  });

  it('should get order detail', async () => {
    const res = await request(app)
      .get(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${userToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('data');
    expect(res.body).toHaveProperty('error', null);
    expect(res.body.data).toHaveProperty('id', orderId);
    expect(res.body.data).toHaveProperty('order_no');
    expect(res.body.data).toHaveProperty('items');
    expect(Array.isArray(res.body.data.items)).toBe(true);
  });

  it('should return 404 for non-existent order', async () => {
    const res = await request(app)
      .get('/api/orders/non-existent-order-id')
      .set('Authorization', `Bearer ${userToken}`);

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('data', null);
    expect(res.body).toHaveProperty('error');
  });
});

describe('Orders API - shipping', () => {
  let token;
  let cheap; // price < 1500
  let pricey; // price >= 1500
  const recipient = {
    recipientName: '測試收件人',
    recipientEmail: 'recipient@example.com',
    recipientAddress: '台北市測試路 123 號',
  };

  const auth = () => ({ Authorization: `Bearer ${token}` });
  const addToCart = (product) =>
    request(app).post('/api/cart').set(auth()).send({ productId: product.id, quantity: 1 });
  const order = (extra) =>
    request(app).post('/api/orders').set(auth()).send({ ...recipient, ...extra });

  beforeAll(async () => {
    ({ token } = await registerUser());
    const { products } = (await request(app).get('/api/products?limit=100')).body.data;
    cheap = products.find((p) => p.price < 1500 && p.stock > 10);
    pricey = products.find((p) => p.price >= 1500 && p.stock > 10);
  });

  // Orders deduct stock in the shared DB; put it back so other test files keep working.
  afterAll(async () => {
    const adminToken = await getAdminToken();
    for (const { id, stock } of [cheap, pricey]) {
      await request(app)
        .put(`/api/admin/products/${id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ stock });
    }
  });

  it.each([
    ['home by default', () => cheap, {}, 120],
    ['remote and urgent', () => cheap, { isRemote: true, isUrgent: true }, 570],
    ['store pickup', () => cheap, { deliveryMethod: 'cvs' }, 60],
    ['store pickup over threshold', () => pricey, { deliveryMethod: 'cvs' }, 60],
    ['home over threshold', () => pricey, {}, 0],
    ['home over threshold with surcharges', () => pricey, { isRemote: true, isUrgent: true }, 450],
  ])('adds the shipping fee: %s', async (_name, product, options, fee) => {
    await addToCart(product());
    const res = await order(options);

    expect(res.status).toBe(201);
    const expected = {
      shipping_fee: fee,
      total_amount: product().price + fee,
      delivery_method: options.deliveryMethod || 'home',
      is_remote: options.isRemote ? 1 : 0,
      is_urgent: options.isUrgent ? 1 : 0,
    };
    expect(res.body.data).toMatchObject(expected);

    const detail = await request(app).get(`/api/orders/${res.body.data.id}`).set(auth());
    expect(detail.body.data).toMatchObject(expected);
  });

  it('rejects invalid shipping options and keeps the cart and stock', async () => {
    await addToCart(cheap);
    const stock = async () => (await request(app).get(`/api/products/${cheap.id}`)).body.data.stock;
    const before = await stock();

    for (const options of [
      { deliveryMethod: 'cvs', isRemote: true },
      { deliveryMethod: 'cvs', isUrgent: true },
      { deliveryMethod: 'drone' },
      { isRemote: 'false' },
    ]) {
      const res = await order(options);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('VALIDATION_ERROR');
    }

    const cart = await request(app).get('/api/cart').set(auth());
    expect(cart.body.data.items).toHaveLength(1);
    expect(await stock()).toBe(before);
  });
});
