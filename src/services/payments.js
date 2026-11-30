const Razorpay = require('razorpay');
const crypto = require('crypto');
const env = require('../config/env');

function isRazorpayConfigured() {
  return Boolean(env.razorpayKeyId && env.razorpayKeySecret);
}

function getRazorpayInstance() {
  if (!isRazorpayConfigured()) {
    throw new Error('Online payment gateway (Razorpay) is not configured on the server.');
  }
  return new Razorpay({
    key_id: env.razorpayKeyId,
    key_secret: env.razorpayKeySecret
  });
}

async function createGatewayOrder({ amountInr, receipt, notes = {} }) {
  const rzp = getRazorpayInstance();
  const amountPaise = Math.round(Number(amountInr) * 100);
  if (amountPaise < 100) {
    throw new Error('Minimum online payment amount is ₹1.00');
  }
  return rzp.orders.create({
    amount: amountPaise,
    currency: 'INR',
    receipt,
    notes
  });
}

function verifyGatewaySignature({ razorpayOrderId, razorpayPaymentId, razorpaySignature }) {
  if (!isRazorpayConfigured()) return false;
  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) return false;

  const expected = crypto
    .createHmac('sha256', env.razorpayKeySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(String(razorpaySignature), 'utf8');
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

module.exports = {
  isRazorpayConfigured,
  createGatewayOrder,
  verifyGatewaySignature
};