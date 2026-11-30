const express = require('express');
const crypto = require('crypto');
const { query, withTransaction } = require('../db/pool');
const { optionalAuth } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { computeRoadDistance } = require('../services/delivery');
const { appendOrderToSheet, logSync } = require('../services/googleSheets');
const { createGatewayOrder, verifyGatewaySignature, isRazorpayConfigured } = require('../services/payments');
const { notifyAdminNewOrder } = require('../services/notifications');

const router = express.Router();
const orderLimiter = createRateLimiter({ windowMs: 60000, max: 15 });

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return digits;
}

function validateOrderPayload(body) {
  const name = String(body.customerName || '').trim();
  const phone = normalizePhone(body.customerPhone);
  const deliveryMethod = body.deliveryMethod === 'pickup' ? 'pickup' : 'delivery';
  const deliveryAddress = String(body.deliveryAddress || '').trim();
  const paymentMethod = ['COD', 'UPI', 'ONLINE'].includes(body.paymentMethod) ? body.paymentMethod : null;
  const items = Array.isArray(body.items) ? body.items : [];

  if (name.length < 2) throw new Error('Please enter your full name.');
  if (!/^[6-9]\d{9}$/.test(phone)) throw new Error('Please enter a valid 10-digit Indian mobile number.');
  if (deliveryMethod === 'delivery' && deliveryAddress.length < 6) {
    throw new Error('Please enter a complete delivery address.');
  }
  if (!paymentMethod) throw new Error('Please select a valid payment method.');
  if (items.length === 0) throw new Error('Your basket is empty.');

  return {
    name,
    phone,
    deliveryMethod,
    deliveryAddress,
    paymentMethod,
    items,
    couponCode: String(body.couponCode || '').trim().toUpperCase(),
    customerNotes: String(body.customerNotes || '').trim().slice(0, 400),
    customerLat: body.customerLat !== undefined && body.customerLat !== null ? Number(body.customerLat) : null,
    customerLng: body.customerLng !== undefined && body.customerLng !== null ? Number(body.customerLng) : null,
    idempotencyKey: String(body.idempotencyKey || crypto.randomUUID()).trim()
  };
}

// Revalidate all item prices, discounts, and stock strictly on the backend
async function calculateAuthoritativeOrder(client, parsed) {
  const ids = parsed.items.map((i) => String(i.productId));
  const prodRes = await client.query(
    `SELECT * FROM products_cache WHERE id = ANY($1::text[])`,
    [ids]
  );
  const productMap = new Map(prodRes.rows.map((p) => [p.id, p]));

  let itemSubtotal = 0;
  let itemDiscount = 0;
  const lineItems = [];
  const summaryParts = [];

  for (const reqItem of parsed.items) {
    const product = productMap.get(String(reqItem.productId));
    if (!product) {
      throw new Error(`Product "${reqItem.productId}" is no longer in the catalogue. Please refresh.`);
    }
    if (!product.is_available || Number(product.stock) <= 0) {
      throw new Error(`"${product.name}" is currently out of stock.`);
    }

    const qty = Number(reqItem.quantity);
    if (!Number.isFinite(qty) || qty <= 0 || qty > 100) {
      throw new Error(`Invalid quantity for "${product.name}".`);
    }
    if (qty > Number(product.stock)) {
      throw new Error(`Only ${product.stock} ${product.unit} available for "${product.name}".`);
    }

    const basePrice = Number(product.price);
    const discPct = Number(product.discount_percent || 0);
    const effectiveUnitPrice = Number((basePrice * (1 - discPct / 100)).toFixed(2));
    const lineGross = Number((basePrice * qty).toFixed(2));
    const lineNet = Number((effectiveUnitPrice * qty).toFixed(2));

    itemSubtotal += lineGross;
    itemDiscount += Number((lineGross - lineNet).toFixed(2));

    lineItems.push({
      productId: product.id,
      name: product.name,
      unit: product.unit,
      quantity: qty,
      basePrice,
      discountPercent: discPct,
      unitPrice: effectiveUnitPrice,
      lineTotal: lineNet
    });

    summaryParts.push(`${product.name} — ${qty} ${product.unit} × ₹${effectiveUnitPrice}/${product.unit}`);
  }

  let couponDiscount = 0;
  let appliedCoupon = null;
  const netAfterItemDiscount = itemSubtotal - itemDiscount;

  if (parsed.couponCode) {
    const coupRes = await client.query(
      `SELECT * FROM coupons WHERE code = $1 AND is_active = TRUE AND (expires_at IS NULL OR expires_at > NOW())`,
      [parsed.couponCode]
    );
    const coupon = coupRes.rows[0];
    if (!coupon) throw new Error(`Coupon "${parsed.couponCode}" is invalid or expired.`);
    if (netAfterItemDiscount < Number(coupon.min_order_amount)) {
      throw new Error(`Coupon "${parsed.couponCode}" requires a minimum order of ₹${coupon.min_order_amount}.`);
    }
    couponDiscount =
      coupon.discount_type === 'percent'
        ? Number(((netAfterItemDiscount * Number(coupon.discount_value)) / 100).toFixed(2))
        : Math.min(netAfterItemDiscount, Number(coupon.discount_value));
    appliedCoupon = coupon.code;
  }

  const totalDiscount = Number((itemDiscount + couponDiscount).toFixed(2));
  const delivery = await computeRoadDistance({
    deliveryMethod: parsed.deliveryMethod,
    customerLat: parsed.customerLat,
    customerLng: parsed.customerLng,
    deliveryAddress: parsed.deliveryAddress
  });

  const grandTotal = Number(
    Math.max(0, itemSubtotal - totalDiscount + delivery.deliveryCharge).toFixed(2)
  );

  return {
    lineItems,
    itemsSummary: summaryParts.join('; '),
    itemSubtotal: Number(itemSubtotal.toFixed(2)),
    totalDiscount,
    appliedCoupon,
    delivery,
    grandTotal
  };
}

async function generateUniqueOrderId(client) {
  const now = new Date();
  const ist = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const y = ist.getFullYear();
  const m = String(ist.getMonth() + 1).padStart(2, '0');
  const d = String(ist.getDate()).padStart(2, '0');
  const dateKey = `${y}${m}${d}`;

  const seqRes = await client.query(
    `INSERT INTO daily_order_counters (order_date, last_seq)
     VALUES ($1, 1)
     ON CONFLICT (order_date)
     DO UPDATE SET last_seq = daily_order_counters.last_seq + 1
     RETURNING last_seq`,
    [dateKey]
  );

  const seq = String(seqRes.rows[0].last_seq).padStart(4, '0');
  return `FB-${dateKey}-${seq}`;
}

// Step 1 for Online Payment: Create Razorpay Order with backend-calculated amount
router.post('/razorpay-init', orderLimiter, optionalAuth, async (req, res) => {
  try {
    if (!isRazorpayConfigured()) {
      return res.status(400).json({ error: 'Online payment gateway is not enabled yet.' });
    }
    const parsed = validateOrderPayload({ ...req.body, paymentMethod: 'ONLINE' });
    const calc = await withTransaction((client) => calculateAuthoritativeOrder(client, parsed));
    const gatewayOrder = await createGatewayOrder({
      amountInr: calc.grandTotal,
      receipt: `fb_${Date.now()}`,
      notes: { customerPhone: parsed.phone }
    });
    res.json({
      razorpayOrderId: gatewayOrder.id,
      amount: gatewayOrder.amount,
      currency: gatewayOrder.currency,
      grandTotal: calc.grandTotal
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Main Checkout Route:
// 1. Validate prices & stock
// 2. Calculate totals & delivery fee on server
// 3. Verify payment if ONLINE
// 4. Save to primary DB inside transaction (idempotent!)
// 5. Append 1 row to existing Customer Order Sheet
// 6. Trigger admin notification
router.post('/', orderLimiter, optionalAuth, async (req, res) => {
  try {
    const parsed = validateOrderPayload(req.body);

    // Check idempotency key first to avoid duplicate orders on double-click/retry
    const existingRes = await query(`SELECT * FROM orders WHERE idempotency_key = $1`, [parsed.idempotencyKey]);
    if (existingRes.rows[0]) {
      return res.json({ order: existingRes.rows[0], deduplicated: true });
    }

    let paymentStatus = 'Pending';
    let gatewayOrderId = null;
    let gatewayPaymentId = null;

    if (parsed.paymentMethod === 'ONLINE') {
      const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;
      const verified = verifyGatewaySignature({
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature
      });
      if (!verified) {
        return res.status(400).json({
          error: 'Online payment verification failed. Order was not marked paid.'
        });
      }
      paymentStatus = 'Paid';
      gatewayOrderId = razorpayOrderId;
      gatewayPaymentId = razorpayPaymentId;
    }

    const savedOrder = await withTransaction(async (client) => {
      const calc = await calculateAuthoritativeOrder(client, parsed);
      const orderId = await generateUniqueOrderId(client);

      const insertRes = await client.query(
        `INSERT INTO orders (
           order_id, idempotency_key, customer_user_id, customer_name, customer_phone,
           delivery_method, delivery_address, customer_lat, customer_lng,
           distance_km, distance_is_estimate, items, items_summary,
           item_subtotal, discount_amount, coupon_code, delivery_charge, grand_total,
           payment_method, payment_status, payment_gateway_order_id, payment_gateway_payment_id,
           order_status, customer_notes
         )
         VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,'Pending',$23
         )
         RETURNING *`,
        [
          orderId,
          parsed.idempotencyKey,
          req.user?.id || null,
          parsed.name,
          parsed.phone,
          parsed.deliveryMethod,
          parsed.deliveryMethod === 'pickup' ? 'Shop Pickup' : parsed.deliveryAddress,
          parsed.customerLat,
          parsed.customerLng,
          calc.delivery.distanceKm,
          calc.delivery.isEstimate,
          JSON.stringify(calc.lineItems),
          calc.itemsSummary,
          calc.itemSubtotal,
          calc.totalDiscount,
          calc.appliedCoupon,
          calc.delivery.deliveryCharge,
          calc.grandTotal,
          parsed.paymentMethod,
          paymentStatus,
          gatewayOrderId,
          gatewayPaymentId,
          parsed.customerNotes
        ]
      );

      await client.query(
        `INSERT INTO order_status_history (order_id, status, note, changed_by)
         VALUES ($1, 'Pending', 'Order placed by customer', $2)`,
        [orderId, parsed.phone]
      );

      return insertRes.rows[0];
    });

    // Sync to existing Customer Order Spreadsheet (preserve DB order even if sheet sync fails!)
    let sheetSync = { status: 'synced' };
    try {
      await appendOrderToSheet(savedOrder);
    } catch (sheetErr) {
      sheetSync = { status: 'failed', error: sheetErr.message };
      await query(
        `UPDATE orders SET sheet_sync_status = 'failed', sheet_sync_error = $1 WHERE order_id = $2`,
        [sheetErr.message, savedOrder.order_id]
      );
      await logSync('customer_orders', 'append_order', 'failed', `${savedOrder.order_id}: ${sheetErr.message}`);
      await query(
        `INSERT INTO admin_notifications (type, title, message, order_id)
         VALUES ('sync_error', $1, $2, $3)`,
        [
          `Order Sheet Sync Failed (${savedOrder.order_id})`,
          `Order was saved safely in database, but Google Sheets sync failed: ${sheetErr.message}`,
          savedOrder.order_id
        ]
      );
    }

    // Trigger Admin Notifications (non-blocking)
    notifyAdminNewOrder(savedOrder).catch((err) => console.error('[Notification Error]', err));

    res.status(201).json({ order: savedOrder, sheetSync });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Public Customer Order Tracking — Requires BOTH Order ID AND Phone Number!
router.get('/track', orderLimiter, async (req, res) => {
  const orderId = String(req.query.orderId || '').trim().toUpperCase();
  const phone = normalizePhone(req.query.phone);

  if (!orderId || !/^[6-9]\d{9}$/.test(phone)) {
    return res.status(400).json({ error: 'Both a valid Order ID and 10-digit phone number are required.' });
  }

  const orderRes = await query(
    `SELECT order_id, customer_name, delivery_method, delivery_address,
            distance_km, items, items_summary, item_subtotal, discount_amount,
            delivery_charge, grand_total, payment_method, payment_status,
            order_status, created_at, updated_at
     FROM orders
     WHERE UPPER(order_id) = $1 AND customer_phone = $2`,
    [orderId, phone]
  );

  const order = orderRes.rows[0];
  if (!order) {
    return res.status(404).json({ error: 'No matching order found for that Order ID and phone number.' });
  }

  const historyRes = await query(
    `SELECT status, note, created_at FROM order_status_history WHERE order_id = $1 ORDER BY created_at ASC`,
    [order.order_id]
  );

  res.json({ order, history: historyRes.rows });
});

module.exports = router;
