const { app, request } = require('./setup');

describe('GET /api/shipping/quote', () => {
  const quote = (query) => request(app).get(`/api/shipping/quote?${query}`);

  it('returns the breakdown without auth', async () => {
    const res = await quote('subtotal=500');
    expect(res.status).toBe(200);
    expect(res.body.error).toBeNull();
    expect(res.body.data).toEqual({
      subtotal: 500, baseFee: 120, remoteSurcharge: 0, urgentSurcharge: 0,
      shippingFee: 120, total: 620, freeShippingThreshold: 1500, isRemote: false,
    });
  });

  it.each([
    ['subtotal=1500&deliveryMethod=cvs', 60],
    ['subtotal=1500', 0],
    ['subtotal=500&isRemote=true', 320],
    ['subtotal=500&isRemote=false&isUrgent=false', 120],
  ])('%s', async (query, fee) => {
    const res = await quote(query);
    expect(res.body.data.shippingFee).toBe(fee);
  });

  it.each([
    '', 'subtotal=', 'subtotal=abc', 'subtotal=-1', 'subtotal=1&subtotal=2',
    'subtotal=500&isRemote=1', 'subtotal=500&deliveryMethod=drone',
    'subtotal=500&deliveryMethod=cvs&isUrgent=true',
  ])('rejects "%s"', async (query) => {
    const res = await quote(query);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ data: null, error: 'VALIDATION_ERROR' });
  });
});
