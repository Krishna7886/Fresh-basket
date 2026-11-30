const express = require('express');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { query, withTransaction } = require('../db/pool');
const { signToken, requireAdmin } = require('../middleware/auth');
const {
  inspectSpreadsheet,
  syncFruitCatalogue,
  initializeOrderHeadersIfApproved,
  appendOrderToSheet,
  updateOrderRowInSheet,
  getSetting,
  setSetting
} = require('../services/googleSheets');

const router = express.Router();

const VALID_STATUSES = [
  'Pending',
  'Confirmed',
  'Preparing',
  'Ready for Pickup',
  'Out for Delivery',
  'Delivered',
  'Cancelled'
];

router.post('/login', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  const resAdmin = await query(
    `SELECT * FROM users WHERE LOWER(email) = $1 AND role = 'admin' LIMIT 1`,
    [email]
  );
  const admin = resAdmin.rows[0];
  if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
    return res.status(401).json({ error: 'Invalid admin email or password.' });
  }

  const token = signToken({ id: admin.id, role: 'admin', email: admin.email, name: admin.full_name }, '12h');
  res.cookie('fb_token', token, { httpOnly: true, sameSite: 'lax', maxAge: 12 * 3600000 });
  res.json({ admin: { id: admin.id, name: admin.full_name, email: admin.email } });
});

router.post('/logout', (_req, res) => {
  res.clearCookie('fb_token');
  res.json({ ok: true });
});

router.get('/me', requireAdmin, (req, res) => {
  res.json({ admin: req.user });
});

// Overview & Analytics
router.get('/overview', requireAdmin, async (_req, res) => {
  const [statsRes, unreadRes, fruitStatus, orderStatus, fruitConfig, orderConfig, logsRes] = await Promise.all([
    query(`
      SELECT
        COUNT(*) AS total_orders,
        COUNT(*) FILTER (WHERE order_status = 'Pending') AS pending_orders,
        COUNT(*) FILTER (WHERE sheet_sync_status = 'failed') AS failed_sheet_syncs,
        COALESCE(SUM(grand_total) FILTER (WHERE order_status != 'Cancelled'), 0) AS total_revenue
      FROM orders
    `),
    query(`SELECT COUNT(*) AS unread FROM admin_notifications WHERE is_read = FALSE`),
    getSetting('fruit_sheet_status'),
    getSetting('order_sheet_status'),
    getSetting('fruit_sheet_config'),
    getSetting('order_sheet_config'),
    query(`SELECT * FROM sheet_sync_logs ORDER BY created_at DESC LIMIT 20`)
  ]);

  res.json({
    stats: statsRes.rows[0],
    unreadNotifications: Number(unreadRes.rows[0].unread),
    sheets: {
      fruitPrice: {
        spreadsheetId: env.fruitSheetId,
        config: fruitConfig,
        status: fruitStatus || { status: 'awaiting_inspection' }
      },
      customerOrders: {
        spreadsheetId: env.orderSheetId,
        config: orderConfig,
        status: orderStatus || { status: 'awaiting_inspection' }
      }
    },
    recentLogs: logsRes.rows
  });
});

// Read-only inspect both existing spreadsheets
router.post('/sheets/inspect', requireAdmin, async (req, res) => {
  try {
    const target = req.body.target; // 'fruit_price' | 'customer_orders'
    if (target === 'fruit_price') {
      const inspection = await inspectSpreadsheet(env.fruitSheetId, 'fruit_price');
      return res.json(inspection);
    }
    if (target === 'customer_orders') {
      const inspection = await inspectSpreadsheet(env.orderSheetId, 'customer_orders');
      return res.json(inspection);
    }
    res.status(400).json({ error: 'Specify target: fruit_price or customer_orders' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Save owner-approved mapping (does not alter sheet data)
router.post('/sheets/approve-mapping', requireAdmin, async (req, res) => {
  try {
    const { target, tabName, mapping, headers } = req.body;
    if (!tabName || !mapping) return res.status(400).json({ error: 'tabName and mapping are required.' });

    if (target === 'fruit_price') {
      await setSetting('fruit_sheet_config', { approved: true, tabName, mapping, headers: headers || [] });
      const syncRes = await syncFruitCatalogue('approval');
      return res.json({ ok: true, syncResult: syncRes });
    }

    if (target === 'customer_orders') {
      await setSetting('order_sheet_config', { approved: true, tabName, mapping, headers: headers || [] });
      return res.json({ ok: true });
    }

    res.status(400).json({ error: 'Invalid sheet target.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Owner-approved header creation ONLY if order sheet is currently empty
router.post('/sheets/init-order-headers', requireAdmin, async (_req, res) => {
  try {
    const result = await initializeOrderHeadersIfApproved();
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Manual "Sync Now" for Fruit Catalogue
router.post('/sheets/sync-products', requireAdmin, async (_req, res) => {
  const result = await syncFruitCatalogue('manual');
  if (!result.synced) return res.status(400).json(result);
  res.json(result);
});

// Retry failed Customer Order Sheet syncs
router.post('/sheets/retry-orders', requireAdmin, async (_req, res) => {
  const failedRes = await query(
    `SELECT * FROM orders WHERE sheet_sync_status != 'synced' ORDER BY created_at ASC LIMIT 50`
  );
  const results = [];
  for (const order of failedRes.rows) {
    try {
      await appendOrderToSheet(order);
      results.push({ orderId: order.order_id, status: 'synced' });
    } catch (err) {
      results.push({ orderId: order.order_id, status: 'failed', error: err.message });
    }
  }
  res.json({ retried: results.length, results });
});

// Orders Management
router.get('/orders', requireAdmin, async (req, res) => {
  const status = String(req.query.status || '').trim();
  const search = String(req.query.search || '').trim();
  const date = String(req.query.date || '').trim();

  const clauses = [];
  const params = [];

  if (status && status !== 'ALL') {
    params.push(status);
    clauses.push(`order_status = $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    clauses.push(`(order_id ILIKE $${params.length} OR customer_phone ILIKE $${params.length} OR customer_name ILIKE $${params.length})`);
  }
  if (date) {
    params.push(date);
    clauses.push(`DATE(created_at AT TIME ZONE 'Asia/Kolkata') = $${params.length}::date`);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const result = await query(`SELECT * FROM orders ${where} ORDER BY created_at DESC LIMIT 200`, params);
  res.json({ orders: result.rows });
});

router.get('/orders/:orderId', requireAdmin, async (req, res) => {
  const [orderRes, histRes] = await Promise.all([
    query(`SELECT * FROM orders WHERE order_id = $1`, [req.params.orderId]),
    query(`SELECT * FROM order_status_history WHERE order_id = $1 ORDER BY created_at ASC`, [req.params.orderId])
  ]);
  if (!orderRes.rows[0]) return res.status(404).json({ error: 'Order not found' });
  res.json({ order: orderRes.rows[0], history: histRes.rows });
});

// Update Order Status + Record History + Update EXISTING Google Sheet Row In-Place
router.patch('/orders/:orderId/status', requireAdmin, async (req, res) => {
  try {
    const { orderStatus, paymentStatus, note } = req.body;
    if (orderStatus && !VALID_STATUSES.includes(orderStatus)) {
      return res.status(400).json({ error: 'Invalid order status.' });
    }

    const updatedOrder = await withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM orders WHERE order_id = $1`, [req.params.orderId]);
      if (!existing.rows[0]) throw new Error('Order not found');

      const nextOrderStatus = orderStatus || existing.rows[0].order_status;
      const nextPaymentStatus = paymentStatus || existing.rows[0].payment_status;

      const upd = await client.query(
        `UPDATE orders
         SET order_status = $1, payment_status = $2, updated_at = NOW()
         WHERE order_id = $3
         RETURNING *`,
        [nextOrderStatus, nextPaymentStatus, req.params.orderId]
      );

      await client.query(
        `INSERT INTO order_status_history (order_id, status, note, changed_by)
         VALUES ($1, $2, $3, $4)`,
        [req.params.orderId, nextOrderStatus, note || `Status updated by admin`, req.user.email]
      );

      return upd.rows[0];
    });

    let sheetUpdated = true;
    let sheetError = null;
    try {
      await updateOrderRowInSheet(updatedOrder);
    } catch (err) {
      sheetUpdated = false;
      sheetError = err.message;
      await query(
        `UPDATE orders SET sheet_sync_status = 'failed', sheet_sync_error = $1 WHERE order_id = $2`,
        [err.message, updatedOrder.order_id]
      );
    }

    res.json({ order: updatedOrder, sheetUpdated, sheetError });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Notifications
router.get('/notifications', requireAdmin, async (_req, res) => {
  const result = await query(`SELECT * FROM admin_notifications ORDER BY created_at DESC LIMIT 50`);
  res.json({ notifications: result.rows });
});

router.post('/notifications/read-all', requireAdmin, async (_req, res) => {
  await query(`UPDATE admin_notifications SET is_read = TRUE WHERE is_read = FALSE`);
  res.json({ ok: true });
});

// Settings (Shop Coordinates, Pickup Instructions, Notifications, Coupons)
router.get('/settings', requireAdmin, async (_req, res) => {
  const [shopLocation, pickupSettings, notificationSettings, coupons, reviews] = await Promise.all([
    getSetting('shop_location'),
    getSetting('pickup_settings'),
    getSetting('notification_settings'),
    query(`SELECT * FROM coupons ORDER BY created_at DESC`),
    query(`SELECT * FROM reviews ORDER BY created_at DESC LIMIT 50`)
  ]);
  res.json({
    shopLocation,
    pickupSettings,
    notificationSettings,
    coupons: coupons.rows,
    reviews: reviews.rows
  });
});

router.put('/settings', requireAdmin, async (req, res) => {
  const { shopLocation, pickupSettings, notificationSettings } = req.body || {};
  if (shopLocation) await setSetting('shop_location', shopLocation);
  if (pickupSettings) await setSetting('pickup_settings', pickupSettings);
  if (notificationSettings) await setSetting('notification_settings', notificationSettings);
  res.json({ ok: true });
});

router.post('/coupons', requireAdmin, async (req, res) => {
  const code = String(req.body.code || '').trim().toUpperCase();
  const discountType = req.body.discountType === 'flat' ? 'flat' : 'percent';
  const discountValue = Number(req.body.discountValue || 0);
  const minOrderAmount = Number(req.body.minOrderAmount || 0);
  if (!code || discountValue <= 0) return res.status(400).json({ error: 'Valid coupon code and value required.' });

  await query(
    `INSERT INTO coupons (code, discount_type, discount_value, min_order_amount, is_active)
     VALUES ($1,$2,$3,$4,TRUE)
     ON CONFLICT (code) DO UPDATE SET discount_type=$2, discount_value=$3, min_order_amount=$4, is_active=TRUE`,
    [code, discountType, discountValue, minOrderAmount]
  );
  res.json({ ok: true });
});

router.patch('/reviews/:id', requireAdmin, async (req, res) => {
  await query(`UPDATE reviews SET is_approved = $1 WHERE id = $2`, [Boolean(req.body.isApproved), req.params.id]);
  res.json({ ok: true });
});

module.exports = router;