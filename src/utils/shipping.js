// All shipping rules live here. Pure functions: no DB, no HTTP.
const BASE_FEES = { home: 120, cvs: 60 };
const FREE_SHIPPING_THRESHOLD = 1500;
const REMOTE_SURCHARGE = 200;
const URGENT_SURCHARGE = 250;

// Outlying islands, by 3-digit postal code or district name. Extend here if carriers add areas.
const REMOTE_POSTCODES = /^\s*(209|21[0-2]|817|819|88[0-5]|89[0-46]|929|951|952)/;
// Optional postal code and country / province prefix, then the county. "金門街" alone is a street, not Kinmen.
const REMOTE_NAMES = /^\s*(\d{3,6}\s*)?(中華民國)?((台|臺)灣省?|福建省)?\s*((澎湖|金門|連江)縣|(台|臺)東縣(綠島|蘭嶼)|屏東縣琉球)/;

function isRemoteAddress(address) {
  return typeof address === 'string' && (REMOTE_POSTCODES.test(address) || REMOTE_NAMES.test(address));
}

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

module.exports = {
  calculateShipping,
  isRemoteAddress,
  ShippingError,
  BASE_FEES,
  FREE_SHIPPING_THRESHOLD,
  REMOTE_SURCHARGE,
  URGENT_SURCHARGE,
};
