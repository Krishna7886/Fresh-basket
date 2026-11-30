const { google } = require('googleapis');
const crypto = require('crypto');
const env = require('../config/env');
const { query, withTransaction } = require('../db/pool');

const RECOMMENDED_ORDER_COLUMNS = [
  'Order ID',
  'Order Date & Time',
  'Customer Name',
  'Customer Phone',
  'Delivery Address',
  'Delivery Method',
  'Order Items',
  'Item Subtotal',
  'Discount',
  'Delivery Distance (km)',
  'Delivery Charge',
  'Grand Total',
  'Payment Method',
  'Payment Status',
  'Order Status',
  'Customer Notes',
  'Last Updated'
];

const PRODUCT_FIELD_ALIASES = {
  name: ['fruit name', 'product name', 'name', 'fruit', 'item', 'title'],
  price: ['price', 'rate', 'selling price', 'unit price', 'mrp', 'cost'],
  unit: ['unit', 'uom', 'weight unit', 'pack', 'per'],
  stock: ['stock', 'qty', 'quantity', 'available stock', 'inventory'],
  availability: ['availability', 'available', 'status', 'in stock', 'active'],
  discount: ['discount', 'discount %', 'discount percent', 'offer', 'offer %'],
  category: ['category', 'type', 'group'],
  description: ['description', 'details', 'info', 'notes'],
  imageUrl: ['image', 'image url', 'photo', 'picture', 'img'],
  tags: ['tags', 'badge', 'badges', 'labels']
};

const ORDER_FIELD_ALIASES = {
  orderId: ['order id', 'order_id', 'id'],
  orderDate: ['order date & time', 'order date', 'date & time', 'date', 'created at'],
  customerName: ['customer name', 'name', 'customer'],
  customerPhone: ['customer phone', 'phone', 'mobile', 'phone number'],
  deliveryAddress: ['delivery address', 'address'],
  deliveryMethod: ['delivery method', 'method', 'order type'],
  orderItems: ['order items', 'items', 'fruits'],
  itemSubtotal: ['item subtotal', 'subtotal'],
  discount: ['discount', 'discount amount'],
  deliveryDistance: ['delivery distance (km)', 'distance (km)', 'distance'],
  deliveryCharge: ['delivery charge', 'delivery fee', 'shipping'],
  grandTotal: ['grand total', 'total', 'amount'],
  paymentMethod: ['payment method', 'payment mode'],
  paymentStatus: ['payment status'],
  orderStatus: ['order status', 'status'],
  customerNotes: ['customer notes', 'notes', 'instructions'],
  lastUpdated: ['last updated', 'updated at']
};

function getSheetsClient() {
  if (!env.googleClientEmail || !env.googlePrivateKey) {
    throw new Error('Google Service Account credentials are not configured on the server.');
  }
  const auth = new google.auth.JWT({
    email: env.googleClientEmail,
    key: env.googlePrivateKey,
    scopes: ['https://www.googleapis.com/auth/spreadsheets']
  });
  return google.sheets({ version: 'v4', auth });
}

function normalizeHeader(h) {
  return String(h || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function proposeMapping(headers, aliases) {
  const mapping = {};
  const normalizedHeaders = headers.map((h, idx) => ({
    index: idx,
    raw: String(h || '').trim(),
    norm: normalizeHeader(h)
  }));

  for (const [field, candidateNames] of Object.entries(aliases)) {
    const match = normalizedHeaders.find((h) => candidateNames.includes(h.norm));
    mapping[field] = match ? match.raw : null;
  }
  return mapping;
}

function columnIndexToLetter(index) {
  let temp;
  let letter = '';
  let col = index + 1;
  while (col > 0) {
    temp = (col - 1) % 26;
    letter = String.fromCharCode(temp + 65) + letter;
    col = (col - temp - 1) / 26;
  }
  return letter;
}

function quoteTabName(tabName) {
  return `'${String(tabName).replace(/'/g, "''")}'`;
}

async function logSync(sheetType, action, status, details) {
  await query(
    `INSERT INTO sheet_sync_logs (sheet_type, action, status, details) VALUES ($1, $2, $3, $4)`,
    [sheetType, action, status, details]
  );
}

async function getSetting(key) {
  const res = await query(`SELECT value FROM app_settings WHERE key = $1`, [key]);
  return res.rows[0] ? res.rows[0].value : null;
}

async function setSetting(key, value) {
  await query(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, JSON.stringify(value)]
  );
}

// Read-only inspection of both existing spreadsheets (NEVER writes or modifies)
async function inspectSpreadsheet(spreadsheetId, type) {
  const sheets = getSheetsClient();
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    includeGridData: false
  });

  const tabs = (meta.data.sheets || []).map((s) => ({
    sheetId: s.properties.sheetId,
    title: s.properties.title,
    rowCount: s.properties.gridProperties?.rowCount || 0
  }));

  const tabPreviews = [];
  for (const tab of tabs) {
    const range = `${quoteTabName(tab.title)}!A1:Z2`;
    const res = await sheets.spreadsheets.values.get({ spreadsheetId, range });
    const rows = res.data.values || [];
    const headers = (rows[0] || []).map((h) => String(h).trim());
    const hasDataRow = Boolean(rows[1] && rows[1].some((cell) => String(cell).trim() !== ''));

    tabPreviews.push({
      title: tab.title,
      headers,
      isEmpty: headers.length === 0,
      hasDataRow,
      proposedMapping: proposeMapping(
        headers,
        type === 'fruit_price' ? PRODUCT_FIELD_ALIASES : ORDER_FIELD_ALIASES
      )
    });
  }

  return {
    spreadsheetId,
    spreadsheetTitle: meta.data.properties?.title || 'Untitled',
    tabs: tabPreviews,
    recommendedOrderColumns: type === 'customer_orders' ? RECOMMENDED_ORDER_COLUMNS : undefined
  };
}

function makeProductId(name, unit) {
  const slug = `${name}-${unit}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const hash = crypto.createHash('md5').update(`${name}::${unit}`).digest('hex').slice(0, 6);
  return `${slug || 'fruit'}-${hash}`;
}

function parseAvailability(val, stock) {
  if (val === undefined || val === null || String(val).trim() === '') {
    return stock > 0;
  }
  const s = String(val).trim().toLowerCase();
  if (['no', 'false', '0', 'out of stock', 'unavailable', 'inactive', 'sold out'].includes(s)) {
    return false;
  }
  return stock > 0 || ['yes', 'true', '1', 'available', 'in stock', 'active'].includes(s);
}

// Auto-image fallback for newly added fruits using Wikimedia / Unsplash keyword-safe search or curated SVG/fruit mapping
function resolveFruitImage(rawImageUrl, name) {
  const clean = String(rawImageUrl || '').trim();
  if (clean && /^https?:\/\//i.test(clean)) return clean;

  // Curated deterministic fruit photo lookup (only real photography URLs or graceful inline SVG fallback handled on frontend)
  const lower = name.toLowerCase();
  const known = [
    ['apple', 'https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6?auto=format&fit=crop&w=600&q=80'],
    ['banana', 'https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?auto=format&fit=crop&w=600&q=80'],
    ['mango', 'https://images.unsplash.com/photo-1553279768-865429fa0078?auto=format&fit=crop&w=600&q=80'],
    ['orange', 'https://images.unsplash.com/photo-1547514701-42782101795e?auto=format&fit=crop&w=600&q=80'],
    ['grape', 'https://images.unsplash.com/photo-1537640538966-79f369143f8f?auto=format&fit=crop&w=600&q=80'],
    ['pomegranate', 'https://images.unsplash.com/photo-1615485290382-441e4d049cb5?auto=format&fit=crop&w=600&q=80'],
    ['watermelon', 'https://images.unsplash.com/photo-1589984662646-e7b2e4962f18?auto=format&fit=crop&w=600&q=80'],
    ['papaya', 'https://images.unsplash.com/photo-1526318472351-c75fcf070305?auto=format&fit=crop&w=600&q=80'],
    ['pineapple', 'https://images.unsplash.com/photo-1550258987-190a2d41a8ba?auto=format&fit=crop&w=600&q=80'],
    ['guava', 'https://images.unsplash.com/photo-1536511132770-e5058c7e8c46?auto=format&fit=crop&w=600&q=80'],
    ['strawberr', 'https://images.unsplash.com/photo-1464965911861-746a04b4bca6?auto=format&fit=crop&w=600&q=80'],
    ['blueberr', 'https://images.unsplash.com/photo-1498557850523-fd3d118b962e?auto=format&fit=crop&w=600&q=80'],
    ['kiwi', 'https://images.unsplash.com/photo-1585059895524-72359e06133a?auto=format&fit=crop&w=600&q=80'],
    ['dragon', 'https://images.unsplash.com/photo-1527325678964-54921661f888?auto=format&fit=crop&w=600&q=80'],
    ['avocado', 'https://images.unsplash.com/photo-1523049673857-eb18f1d7b578?auto=format&fit=crop&w=600&q=80'],
    ['pear', 'https://images.unsplash.com/photo-1514756331096-242fdeb70d6a?auto=format&fit=crop&w=600&q=80'],
    ['cherr', 'https://images.unsplash.com/photo-1528821128474-27f963b062bf?auto=format&fit=crop&w=600&q=80']
  ];
  for (const [kw, url] of known) {
    if (lower.includes(kw)) return url;
  }
  return ''; // Frontend displays an elegant generated fruit emblem if empty
}

// Sync Fruit Price Sheet -> products_cache (READ-ONLY against sheet)
async function syncFruitCatalogue(triggeredBy = 'scheduler') {
  const config = await getSetting('fruit_sheet_config');
  if (!config || !config.approved || !config.tabName || !config.mapping) {
    return {
      synced: false,
      reason: 'Fruit Price Google Sheet mapping has not been inspected and approved by the administrator yet.'
    };
  }

  const { tabName, mapping } = config;
  if (!mapping.name || !mapping.price) {
    const msg = 'Required column mapping missing: Product Name and Price must be mapped.';
    await logSync('fruit_price', `sync_${triggeredBy}`, 'failed', msg);
    return { synced: false, reason: msg };
  }

  try {
    const sheets = getSheetsClient();
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: env.fruitSheetId,
      range: `${quoteTabName(tabName)}!A1:Z1000`
    });

    const rows = res.data.values || [];
    if (rows.length < 1) {
      throw new Error('Fruit Price worksheet is empty.');
    }

    const headers = rows[0].map((h) => String(h).trim());
    const colIdx = {};
    for (const [field, headerName] of Object.entries(mapping)) {
      if (!headerName) continue;
      const idx = headers.findIndex((h) => normalizeHeader(h) === normalizeHeader(headerName));
      if (idx !== -1) colIdx[field] = idx;
    }

    if (colIdx.name === undefined || colIdx.price === undefined) {
      throw new Error('Configured Name or Price column was not found in the sheet header row.');
    }

    const parsedProducts = [];
    const warnings = [];

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      const name = String(row[colIdx.name] || '').trim();
      if (!name) continue; // skip empty row

      const rawPrice = String(row[colIdx.price] || '').replace(/[₹,\s]/g, '');
      const price = Number(rawPrice);
      if (!Number.isFinite(price) || price < 0) {
        warnings.push(`Row ${r + 1} (${name}): invalid price "${row[colIdx.price]}" skipped.`);
        continue;
      }

      const rawStock = colIdx.stock !== undefined ? String(row[colIdx.stock] || '').replace(/[^\d.]/g, '') : '';
      const stock = rawStock === '' ? 99 : Number(rawStock);
      if (!Number.isFinite(stock) || stock < 0) {
        warnings.push(`Row ${r + 1} (${name}): invalid stock "${row[colIdx.stock]}" skipped.`);
        continue;
      }

      const rawDiscount = colIdx.discount !== undefined ? String(row[colIdx.discount] || '').replace(/[%\s]/g, '') : '0';
      const discount = Math.min(100, Math.max(0, Number(rawDiscount) || 0));
      const unit = colIdx.unit !== undefined && row[colIdx.unit] ? String(row[colIdx.unit]).trim() : 'kg';
      const category = colIdx.category !== undefined && row[colIdx.category] ? String(row[colIdx.category]).trim() : 'Seasonal Fruits';
      const description = colIdx.description !== undefined && row[colIdx.description] ? String(row[colIdx.description]).trim() : '';
      const rawImg = colIdx.imageUrl !== undefined ? row[colIdx.imageUrl] : '';
      const rawTags = colIdx.tags !== undefined && row[colIdx.tags] ? String(row[colIdx.tags]) : '';
      const tags = rawTags.split(',').map((t) => t.trim()).filter(Boolean);
      const isAvailable = parseAvailability(colIdx.availability !== undefined ? row[colIdx.availability] : '', stock);

      const lowerTags = tags.map((t) => t.toLowerCase());
      const id = makeProductId(name, unit);

      parsedProducts.push({
        id,
        name,
        category,
        description,
        price,
        discount_percent: discount,
        unit,
        stock,
        is_available: isAvailable,
        is_featured: lowerTags.some((t) => t.includes('best') || t.includes('featured')),
        is_seasonal: lowerTags.some((t) => t.includes('seasonal')) || category.toLowerCase().includes('seasonal'),
        is_new_arrival: lowerTags.some((t) => t.includes('new')),
        image_url: resolveFruitImage(rawImg, name),
        tags,
        sheet_row_number: r + 1,
        raw_row: row
      });
    }

    const summary = await withTransaction(async (client) => {
      const existingRes = await client.query(`SELECT id, name FROM products_cache`);
      const existingIds = new Set(existingRes.rows.map((x) => x.id));
      const incomingIds = new Set(parsedProducts.map((x) => x.id));

      let added = 0;
      let updated = 0;
      let removed = 0;

      for (const p of parsedProducts) {
        if (existingIds.has(p.id)) updated++;
        else added++;

        await client.query(
          `INSERT INTO products_cache (
             id, name, category, description, price, discount_percent, unit, stock,
             is_available, is_featured, is_seasonal, is_new_arrival, image_url, tags,
             sheet_row_number, raw_row, last_synced_at
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16::jsonb,NOW())
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             category = EXCLUDED.category,
             description = EXCLUDED.description,
             price = EXCLUDED.price,
             discount_percent = EXCLUDED.discount_percent,
             unit = EXCLUDED.unit,
             stock = EXCLUDED.stock,
             is_available = EXCLUDED.is_available,
             is_featured = EXCLUDED.is_featured,
             is_seasonal = EXCLUDED.is_seasonal,
             is_new_arrival = EXCLUDED.is_new_arrival,
             image_url = EXCLUDED.image_url,
             tags = EXCLUDED.tags,
             sheet_row_number = EXCLUDED.sheet_row_number,
             raw_row = EXCLUDED.raw_row,
             last_synced_at = NOW()`,
          [
            p.id, p.name, p.category, p.description, p.price, p.discount_percent,
            p.unit, p.stock, p.is_available, p.is_featured, p.is_seasonal, p.is_new_arrival,
            p.image_url, JSON.stringify(p.tags), p.sheet_row_number, JSON.stringify(p.raw_row)
          ]
        );
      }

      // Remove products deleted from sheet
      for (const oldId of existingIds) {
        if (!incomingIds.has(oldId)) {
          await client.query(`DELETE FROM products_cache WHERE id = $1`, [oldId]);
          removed++;
        }
      }

      return { added, updated, removed, total: parsedProducts.length };
    });

    const syncMeta = {
      status: 'connected',
      lastSuccessAt: new Date().toISOString(),
      lastError: null,
      warnings,
      summary
    };
    await setSetting('fruit_sheet_status', syncMeta);
    await logSync('fruit_price', `sync_${triggeredBy}`, 'success', JSON.stringify({ ...summary, warningsCount: warnings.length }));
    return { synced: true, ...summary, warnings, lastSuccessAt: syncMeta.lastSuccessAt };
  } catch (err) {
    const prev = (await getSetting('fruit_sheet_status')) || {};
    await setSetting('fruit_sheet_status', {
      ...prev,
      status: 'error',
      lastErrorAt: new Date().toISOString(),
      lastError: err.message
    });
    await logSync('fruit_price', `sync_${triggeredBy}`, 'failed', err.message);

    // Notify admin of sync failure
    await query(
      `INSERT INTO admin_notifications (type, title, message) VALUES ($1, $2, $3)`,
      ['sync_error', 'Fruit Price Sheet Sync Failed', err.message]
    );
    return { synced: false, error: err.message };
  }
}

// Owner-approved header creation ONLY when existing order sheet is empty
async function initializeOrderHeadersIfApproved() {
  const config = await getSetting('order_sheet_config');
  if (!config || !config.approved || !config.tabName) {
    throw new Error('Order sheet configuration is not approved.');
  }

  const sheets = getSheetsClient();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: env.orderSheetId,
    range: `${quoteTabName(config.tabName)}!A1:Z5`
  });

  const rows = res.data.values || [];
  if (rows.length > 0 && rows[0].some((c) => String(c).trim() !== '')) {
    throw new Error('Header row already exists. Refusing to overwrite existing columns.');
  }

  await sheets.spreadsheets.values.update({
    spreadsheetId: env.orderSheetId,
    range: `${quoteTabName(config.tabName)}!A1`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [RECOMMENDED_ORDER_COLUMNS] }
  });

  const mapping = proposeMapping(RECOMMENDED_ORDER_COLUMNS, ORDER_FIELD_ALIASES);
  await setSetting('order_sheet_config', { ...config, headers: RECOMMENDED_ORDER_COLUMNS, mapping });
  await logSync('customer_orders', 'init_headers', 'success', 'Initialized recommended header row on empty sheet.');
  return { headers: RECOMMENDED_ORDER_COLUMNS, mapping };
}

function buildOrderRowValues(order, headers, mapping) {
  const fieldValues = {
    orderId: order.order_id,
    orderDate: new Date(order.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
    customerName: order.customer_name,
    customerPhone: order.customer_phone,
    deliveryAddress: order.delivery_method === 'pickup' ? 'SHOP PICKUP' : order.delivery_address,
    deliveryMethod: order.delivery_method === 'pickup' ? 'Shop Pickup' : 'Home Delivery',
    orderItems: order.items_summary,
    itemSubtotal: Number(order.item_subtotal).toFixed(2),
    discount: Number(order.discount_amount).toFixed(2),
    deliveryDistance: Number(order.distance_km).toFixed(2),
    deliveryCharge: Number(order.delivery_charge).toFixed(2),
    grandTotal: Number(order.grand_total).toFixed(2),
    paymentMethod: order.payment_method,
    paymentStatus: order.payment_status,
    orderStatus: order.order_status,
    customerNotes: order.customer_notes || '',
    lastUpdated: new Date(order.updated_at || Date.now()).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
  };

  // Map strictly to existing sheet header positions without rearranging or renaming columns
  const row = new Array(headers.length).fill('');
  for (const [field, headerName] of Object.entries(mapping)) {
    if (!headerName) continue;
    const idx = headers.findIndex((h) => normalizeHeader(h) === normalizeHeader(headerName));
    if (idx !== -1 && fieldValues[field] !== undefined) {
      row[idx] = fieldValues[field];
    }
  }
  return row;
}

// Append ONE row for a new order (idempotent: checks existing Order ID first)
async function appendOrderToSheet(order) {
  const config = await getSetting('order_sheet_config');
  if (!config || !config.approved || !config.tabName || !config.mapping || !config.mapping.orderId) {
    throw new Error('Customer Order Google Sheet is not configured/approved yet.');
  }

  const sheets = getSheetsClient();
  const tab = quoteTabName(config.tabName);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: env.orderSheetId,
    range: `${tab}!A1:Z2000`
  });

  const rows = res.data.values || [];
  if (rows.length === 0) {
    throw new Error('Customer Order sheet has no header row. Approve header setup in Admin first.');
  }

  const headers = rows[0].map((h) => String(h).trim());
  const orderIdColIdx = headers.findIndex(
    (h) => normalizeHeader(h) === normalizeHeader(config.mapping.orderId)
  );
  if (orderIdColIdx === -1) {
    throw new Error(`Mapped Order ID column "${config.mapping.orderId}" not found in sheet.`);
  }

  // Prevent duplicate row if retrying
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][orderIdColIdx] || '').trim() === order.order_id) {
      await query(
        `UPDATE orders SET sheet_sync_status = 'synced', sheet_sync_error = NULL, sheet_row_number = $1 WHERE order_id = $2`,
        [i + 1, order.order_id]
      );
      return { alreadyExisted: true, rowNumber: i + 1 };
    }
  }

  const rowValues = buildOrderRowValues(order, headers, config.mapping);
  const appendRes = await sheets.spreadsheets.values.append({
    spreadsheetId: env.orderSheetId,
    range: `${tab}!A1`,
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: [rowValues] }
  });

  const updatedRange = appendRes.data.updates?.updatedRange || '';
  const match = updatedRange.match(/![A-Z]+(\d+)/);
  const rowNumber = match ? Number(match[1]) : rows.length + 1;

  await query(
    `UPDATE orders SET sheet_sync_status = 'synced', sheet_sync_error = NULL, sheet_row_number = $1 WHERE order_id = $2`,
    [rowNumber, order.order_id]
  );
  await setSetting('order_sheet_status', {
    status: 'connected',
    lastSuccessAt: new Date().toISOString(),
    lastError: null
  });
  await logSync('customer_orders', 'append_order', 'success', `Order ${order.order_id} appended at row ${rowNumber}`);
  return { alreadyExisted: false, rowNumber };
}

// Update EXISTING row in-place by Order ID (NEVER appends a duplicate row)
async function updateOrderRowInSheet(order) {
  const config = await getSetting('order_sheet_config');
  if (!config || !config.approved || !config.tabName || !config.mapping || !config.mapping.orderId) {
    throw new Error('Customer Order Google Sheet is not configured/approved yet.');
  }

  const sheets = getSheetsClient();
  const tab = quoteTabName(config.tabName);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: env.orderSheetId,
    range: `${tab}!A1:Z2000`
  });

  const rows = res.data.values || [];
  if (rows.length === 0) throw new Error('Customer Order sheet is empty.');

  const headers = rows[0].map((h) => String(h).trim());
  const orderIdColIdx = headers.findIndex(
    (h) => normalizeHeader(h) === normalizeHeader(config.mapping.orderId)
  );
  if (orderIdColIdx === -1) throw new Error('Mapped Order ID column missing.');

  let targetRowIndex = -1;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][orderIdColIdx] || '').trim() === order.order_id) {
      targetRowIndex = i;
      break;
    }
  }

  if (targetRowIndex === -1) {
    // Order wasn't synced yet — append once instead of failing
    return appendOrderToSheet(order);
  }

  const rowNumber = targetRowIndex + 1;
  const existingRow = rows[targetRowIndex] || [];
  const updatedRow = new Array(Math.max(headers.length, existingRow.length)).fill('');
  for (let i = 0; i < existingRow.length; i++) updatedRow[i] = existingRow[i];

  const updates = {
    orderStatus: order.order_status,
    paymentStatus: order.payment_status,
    lastUpdated: new Date(order.updated_at || Date.now()).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
  };

  for (const [field, val] of Object.entries(updates)) {
    const headerName = config.mapping[field];
    if (!headerName) continue;
    const idx = headers.findIndex((h) => normalizeHeader(h) === normalizeHeader(headerName));
    if (idx !== -1) updatedRow[idx] = val;
  }

  const lastCol = columnIndexToLetter(updatedRow.length - 1);
  await sheets.spreadsheets.values.update({
    spreadsheetId: env.orderSheetId,
    range: `${tab}!A${rowNumber}:${lastCol}${rowNumber}`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [updatedRow] }
  });

  await query(
    `UPDATE orders SET sheet_sync_status = 'synced', sheet_sync_error = NULL, sheet_row_number = $1 WHERE order_id = $2`,
    [rowNumber, order.order_id]
  );
  await setSetting('order_sheet_status', {
    status: 'connected',
    lastSuccessAt: new Date().toISOString(),
    lastError: null
  });
  await logSync('customer_orders', 'update_status', 'success', `Updated row ${rowNumber} for ${order.order_id} -> ${order.order_status}`);
  return { rowNumber };
}

module.exports = {
  RECOMMENDED_ORDER_COLUMNS,
  inspectSpreadsheet,
  syncFruitCatalogue,
  initializeOrderHeadersIfApproved,
  appendOrderToSheet,
  updateOrderRowInSheet,
  getSetting,
  setSetting,
  logSync
};