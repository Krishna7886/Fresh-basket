const express = require('express');
const env = require('../config/env');
const { query } = require('../db/pool');
const { getSetting } = require('../services/googleSheets');
const { computeRoadDistance, getShopCoordinates } = require('../services/delivery');
const { isRazorpayConfigured } = require('../services/payments');

const router = express.Router();

router.get('/config', async (_req, res) => {
  const [fruitStatus, shopCoords, pickupSettings] = await Promise.all([
    getSetting('fruit_sheet_status'),
    getShopCoordinates(),
    getSetting('pickup_settings')
  ]);

  res.json({
    brand: 'Fresh Basket',
    tagline: 'Nature’s Freshness, Delivered with Love.',
    whatsappNumber: env.whatsappBusinessNumber,
    whatsappLink: `https://wa.me/${env.whatsappBusinessNumber}`,
    shopMapLink: env.shopMapLink,
    shopLocationConfigured: Boolean(shopCoords),
    shopAddress: shopCoords?.address || env.shopAddress,
    pickupInstructions: pickupSettings?.instructions || 'Collect your Fresh Basket order from the shop counter. Please show your Order ID.',
    razorpayEnabled: isRazorpayConfigured(),
    razorpayKeyId: isRazorpayConfigured() ? env.razorpayKeyId : null,
    catalogueLastSyncedAt: fruitStatus?.lastSuccessAt || null,
    catalogueSyncStatus: fruitStatus?.status || 'awaiting_setup'
  });
});

router.get('/products', async (_req, res) => {
  const [productsRes, fruitStatus] = await Promise.all([
    query(`SELECT id, name, category, description, price, discount_percent, unit, stock,
                  is_available, is_featured, is_seasonal, is_new_arrival, image_url, tags, last_synced_at
           FROM products_cache
           ORDER BY is_available DESC, is_featured DESC, name ASC`),
    getSetting('fruit_sheet_status')
  ]);

  res.json({
    products: productsRes.rows.map((p) => ({
      ...p,
      price: Number(p.price),
      discount_percent: Number(p.discount_percent),
      stock: Number(p.stock)
    })),
    lastSyncedAt: fruitStatus?.lastSuccessAt || null,
    syncStatus: fruitStatus?.status || 'awaiting_setup'
  });
});

router.get('/reviews', async (_req, res) => {
  const result = await query(
    `SELECT id, customer_name, rating, comment, created_at
     FROM reviews
     WHERE is_approved = TRUE
     ORDER BY created_at DESC
     LIMIT 20`
  );
  res.json({ reviews: result.rows });
});

router.post('/delivery-estimate', async (req, res) => {
  try {
    const { deliveryMethod, customerLat, customerLng, deliveryAddress } = req.body || {};
    const result = await computeRoadDistance({
      deliveryMethod: deliveryMethod === 'pickup' ? 'pickup' : 'delivery',
      customerLat: customerLat !== undefined && customerLat !== null ? Number(customerLat) : null,
      customerLng: customerLng !== undefined && customerLng !== null ? Number(customerLng) : null,
      deliveryAddress: String(deliveryAddress || '').trim()
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;