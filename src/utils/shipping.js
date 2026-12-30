// All shipping rules live here. Pure functions: no DB, no HTTP.
const BASE_FEES = { home: 120, cvs: 60 };
const FREE_SHIPPING_THRESHOLD = 1500;
const REMOTE_SURCHARGE = 200;
const URGENT_SURCHARGE = 250;

class ShippingError extends Error {}

function calculateShipping({ subtotal, deliveryMethod = 'home', isRemote = false, isUrgent = false }) {
  if (!Number.isInteger(subtotal) || subtotal < 0) {
    throw new ShippingError('商品小計必須為非負整數');
  }
  if (!Object.hasOwn(BASE_FEES, deliveryMethod)) {
    throw new ShippingError('配送方式不正確');
  }
  if (typeof isRemote !== 'boolean' || typeof isUrgent !== 'boolean') {
    throw new ShippingError('偏遠地區與當日急件必須為布林值');
  }
  if (deliveryMethod !== 'home' && (isRemote || isUrgent)) {
    throw new ShippingError('偏遠地區與當日急件僅適用宅配');
  }

  // Free shipping waives only the home-delivery base fee; the pickup fee is always charged.
  const isFree = deliveryMethod === 'home' && subtotal >= FREE_SHIPPING_THRESHOLD;
  const baseFee = isFree ? 0 : BASE_FEES[deliveryMethod];
  const remoteSurcharge = isRemote ? REMOTE_SURCHARGE : 0;
  const urgentSurcharge = isUrgent ? URGENT_SURCHARGE : 0;

  return {
    baseFee,
    remoteSurcharge,
    urgentSurcharge,
    shippingFee: baseFee + remoteSurcharge + urgentSurcharge,
  };
}

module.exports = { calculateShipping, ShippingError, FREE_SHIPPING_THRESHOLD };
