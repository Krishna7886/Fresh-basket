const express = require('express');
const path = require('path');
const fs = require('fs');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');

const env = require('./src/config/env');
const { query } = require('./src/db/pool');
const { syncFruitCatalogue } = require('./src/services/googleSheets');
const publicRoutes = require('./src/routes/public');
const orderRoutes = require('./src/routes/orders');
const customerRoutes = require('./src/routes/customer');
const adminRoutes = require('./src/routes/admin');

const app = express();

app.use(
  helmet({
    contentSecurityPolicy: false // Allow inline/external fruit images and Razorpay Checkout script
  })
);
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// API Routes
app.use('/api/public', publicRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/customer', customerRoutes);
app.use('/api/admin', adminRoutes);

// Static Frontend
app.use(express.static(path.join(__dirname, 'public')));

app.get('/admin', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('/health', async (_req, res) => {
  try {
    await query('SELECT 1');
    res.json({ status: 'ok', time: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ status: 'db_error', error: err.message });
  }
});

async function bootstrapDatabase() {
  const schemaSql = fs.readFileSync(path.join(__dirname, 'db', 'schema.sql'), 'utf8');
  await query(schemaSql);

  // Create initial admin if configured and no admin exists
  if (env.initialAdminEmail && env.initialAdminPassword) {
    const existing = await query(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`);
    if (existing.rows.length === 0) {
      const hash = await bcrypt.hash(env.initialAdminPassword, 12);
      await query(
        `INSERT INTO users (full_name, email, password_hash, role) VALUES ($1, $2, $3, 'admin')`,
        ['Fresh Basket Owner', env.initialAdminEmail.toLowerCase(), hash]
      );
      console.log(`[Bootstrap] Created initial admin: ${env.initialAdminEmail}`);
    }
  }
}

async function start() {
  try {
    await bootstrapDatabase();
    console.log('[DB] Schema verified.');
  } catch (err) {
    console.error('[DB Startup Error]', err.message);
  }

  // Initial sync attempt + automatic 5-minute sync scheduler
  syncFruitCatalogue('startup').catch((err) => console.warn('[Initial Sync]', err.message));
  setInterval(() => {
    syncFruitCatalogue('scheduler').catch((err) => console.warn('[Scheduled Sync]', err.message));
  }, env.syncIntervalMs);

  app.listen(env.port, () => {
    console.log(`Fresh Basket server running on http://localhost:${env.port}`);
  });
}

start();