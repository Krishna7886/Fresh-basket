require('dotenv').config();

const requiredEnv = ['DATABASE_URL', 'JWT_SECRET'];
for (const key of requiredEnv) {
  if (!process.env[key]) {
    console.warn(`[WARN] Missing required environment variable: ${key}`);
  }
}

module.exports = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  appBaseUrl: process.env.APP_BASE_URL || 'http://localhost:3000',
  jwtSecret: process.env.JWT_SECRET || 'dev_insecure_change_in_production',
  databaseUrl: process.env.DATABASE_URL,
  databaseSsl: process.env.DATABASE_SSL === 'true',

  // Exact Existing Google Spreadsheet IDs
  fruitSheetId: process.env.FRUIT_SHEET_ID || '1mcmu2PG5XhqX2mB-cuh_9qbCRIJWUNk-bZvE7nhtVVY',
  orderSheetId: process.env.ORDER_SHEET_ID || '1osFM_R1ygWZZkthD86hK4g3vGMpkinpN3KxxJEkxymc',

  googleClientEmail: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '',
  googlePrivateKey: (process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
  syncIntervalMs: Number(process.env.PRODUCT_SYNC_INTERVAL_MS || 300000),

  whatsappBusinessNumber: process.env.WHATSAPP_BUSINESS_NUMBER || '919014629637',
  shopMapLink: process.env.SHOP_MAP_LINK || 'https://maps.app.goo.gl/a3QGvxSjk5BivC828',
  shopLat: process.env.SHOP_LAT ? Number(process.env.SHOP_LAT) : null,
  shopLng: process.env.SHOP_LNG ? Number(process.env.SHOP_LNG) : null,
  shopAddress: process.env.SHOP_ADDRESS || '',
  googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || '',

  razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',

  initialAdminEmail: process.env.INITIAL_ADMIN_EMAIL || '',
  initialAdminPassword: process.env.INITIAL_ADMIN_PASSWORD || '',

  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  adminAlertEmail: process.env.ADMIN_ALERT_EMAIL || '',

  whatsappCloudToken: process.env.WHATSAPP_CLOUD_TOKEN || '',
  whatsappPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  adminAlertWhatsappTo: process.env.ADMIN_ALERT_WHATSAPP_TO || ''
};