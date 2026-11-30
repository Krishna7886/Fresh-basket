const { signToken, requireAuth, optionalAuth } = require('../middleware/auth');
const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../db/pool');
//const { signToken, requireAuth } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');

const router = express.Router();
const authLimiter = createRateLimiter({ windowMs: 60000, max: 20 });

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return digits;
}

router.post('/register', authLimiter, async (req, res) => {
  try {
    const fullName = String(req.body.fullName || '').trim();
    const phone = normalizePhone(req.body.phone);
    const email = req.body.email ? String(req.body.email).trim().toLowerCase() : null;
    const password = String(req.body.password || '');

    if (fullName.length < 2) return res.status(400).json({ error: 'Name is required.' });
    if (!/^[6-9]\d{9}$/.test(phone)) return res.status(400).json({ error: 'Valid 10-digit mobile number required.' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await query(
      `INSERT INTO users (full_name, phone, email, password_hash, role)
       VALUES ($1, $2, $3, $4, 'customer')
       RETURNING id, full_name, phone, email, role, saved_addresses, wishlist`,
      [fullName, phone, email, passwordHash]
    );

    const user = result.rows[0];
    const token = signToken({ id: user.id, role: user.role, phone: user.phone, name: user.full_name });
    res.cookie('fb_token', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 86400000 });
    res.status(201).json({ user });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'An account with this phone number or email already exists.' });
    }
    res.status(400).json({ error: err.message });
  }
});

router.post('/login', authLimiter, async (req, res) => {
  const identifier = String(req.body.identifier || '').trim();
  const password = String(req.body.password || '');
  const phone = normalizePhone(identifier);

  const resUser = await query(
    `SELECT * FROM users WHERE role = 'customer' AND (phone = $1 OR LOWER(email) = LOWER($2)) LIMIT 1`,
    [phone, identifier]
  );
  const user = resUser.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Invalid credentials.' });
  }

  const token = signToken({ id: user.id, role: user.role, phone: user.phone, name: user.full_name });
  res.cookie('fb_token', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 86400000 });
  res.json({
    user: {
      id: user.id,
      full_name: user.full_name,
      phone: user.phone,
      email: user.email,
      saved_addresses: user.saved_addresses,
      wishlist: user.wishlist
    }
  });
});

router.post('/logout', (_req, res) => {
  res.clearCookie('fb_token');
  res.json({ ok: true });
});

router.get('/me', optionalAuth, async (req, res) => {
  if (!req.user) return res.json({ user: null });

  const result = await query(
    `SELECT id, full_name, phone, email, role, saved_addresses, wishlist FROM users WHERE id = $1`,
    [req.user.id]
  );
  if (!result.rows[0]) return res.json({ user: null });
  res.json({ user: result.rows[0] });
});

router.put('/preferences', requireAuth, async (req, res) => {
  const { savedAddresses, wishlist } = req.body || {};
  await query(
    `UPDATE users
     SET saved_addresses = COALESCE($1::jsonb, saved_addresses),
         wishlist = COALESCE($2::jsonb, wishlist),
         updated_at = NOW()
     WHERE id = $3`,
    [
      Array.isArray(savedAddresses) ? JSON.stringify(savedAddresses) : null,
      Array.isArray(wishlist) ? JSON.stringify(wishlist) : null,
      req.user.id
    ]
  );
  res.json({ ok: true });
});

router.get('/orders', requireAuth, async (req, res) => {
  const result = await query(
    `SELECT order_id, delivery_method, delivery_address, items, items_summary,
            item_subtotal, discount_amount, delivery_charge, grand_total,
            payment_method, payment_status, order_status, created_at, updated_at
     FROM orders
     WHERE customer_user_id = $1 OR customer_phone = $2
     ORDER BY created_at DESC`,
    [req.user.id, req.user.phone || '']
  );
  res.json({ orders: result.rows });
});

router.post('/reviews', requireAuth, async (req, res) => {
  const rating = Number(req.body.rating);
  const comment = String(req.body.comment || '').trim();
  const orderId = req.body.orderId ? String(req.body.orderId).trim() : null;

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Rating must be between 1 and 5.' });
  }
  if (comment.length < 5) return res.status(400).json({ error: 'Please write a short review.' });

  await query(
    `INSERT INTO reviews (order_id, customer_name, rating, comment, is_approved)
     VALUES ($1, $2, $3, $4, FALSE)`,
    [orderId, req.user.name || 'Verified Customer', rating, comment.slice(0, 500)]
  );
  res.status(201).json({ message: 'Thank you! Your review has been submitted for approval.' });
});

module.exports = router;