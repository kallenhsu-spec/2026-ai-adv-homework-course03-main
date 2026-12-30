const { calculateShipping, ShippingError, FREE_SHIPPING_THRESHOLD } = require('../src/utils/shipping');

describe('Shipping module', () => {
  const fee = (input) => calculateShipping(input).shippingFee;

  it.each([
    ['宅配基本運費', { subtotal: 500 }, 120],
    ['超商取貨費用', { subtotal: 500, deliveryMethod: 'cvs' }, 60],
    ['小計 1,499 仍收基本運費', { subtotal: 1499 }, 120],
    ['小計 1,500 宅配免運', { subtotal: 1500 }, 0],
    ['小計 1,500 超商仍收費', { subtotal: 1500, deliveryMethod: 'cvs' }, 60],
    ['偏遠地區附加費', { subtotal: 500, isRemote: true }, 320],
    ['當日急件附加費', { subtotal: 500, isUrgent: true }, 370],
    ['多項附加費同時成立', { subtotal: 500, isRemote: true, isUrgent: true }, 570],
    ['滿額免運與附加費同時成立', { subtotal: 1500, isRemote: true, isUrgent: true }, 450],
  ])('%s', (_name, input, expected) => {
    expect(fee(input)).toBe(expected);
  });

  it('returns the fee breakdown', () => {
    expect(calculateShipping({ subtotal: 500, isRemote: true, isUrgent: true })).toEqual({
      baseFee: 120, remoteSurcharge: 200, urgentSurcharge: 250, shippingFee: 570,
    });
    expect(FREE_SHIPPING_THRESHOLD).toBe(1500);
  });

  it.each([
    ['未知配送方式', { subtotal: 500, deliveryMethod: 'drone' }],
    ['原型屬性名稱', { subtotal: 500, deliveryMethod: 'toString' }],
    ['配送方式為 null', { subtotal: 500, deliveryMethod: null }],
    ['字串旗標', { subtotal: 500, isRemote: 'false' }],
    ['負數小計', { subtotal: -1 }],
    ['非整數小計', { subtotal: 1.5 }],
    ['超商加偏遠', { subtotal: 500, deliveryMethod: 'cvs', isRemote: true }],
    ['超商加急件', { subtotal: 500, deliveryMethod: 'cvs', isUrgent: true }],
  ])('rejects %s', (_name, input) => {
    expect(() => calculateShipping(input)).toThrow(ShippingError);
  });
});
