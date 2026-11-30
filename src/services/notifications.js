const nodemailer = require('nodemailer');
const env = require('../config/env');
const { query } = require('../db/pool');
const { getSetting } = require('./googleSheets');

async function sendEmailAlert(subject, text) {
  const settings = (await getSetting('notification_settings')) || {};
  const toEmail = settings.adminEmail || env.adminAlertEmail;

  if (!toEmail) return { status: 'skipped', reason: 'No admin email configured' };
  if (!env.smtpHost || !env.smtpUser || !env.smtpPass) {
    return { status: 'failed', reason: 'SMTP server credentials not configured' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpPort === 465,
      auth: { user: env.smtpUser, pass: env.smtpPass }
    });
    await transporter.sendMail({
      from: `"Fresh Basket Alerts" <${env.smtpUser}>`,
      to: toEmail,
      subject,
      text
    });
    return { status: 'sent', to: toEmail };
  } catch (err) {
    return { status: 'failed', reason: err.message };
  }
}

async function sendOfficialWhatsAppAlert(order) {
  const settings = (await getSetting('notification_settings')) || {};
  const toPhone = settings.adminWhatsappTo || env.adminAlertWhatsappTo;

  if (!env.whatsappCloudToken || !env.whatsappPhoneNumberId || !toPhone) {
    return {
      status: 'skipped',
      reason: 'Official WhatsApp Cloud API credentials/template not configured'
    };
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/v20.0/${env.whatsappPhoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.whatsappCloudToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: toPhone,
          type: 'template',
          template: {
            name: settings.whatsappTemplateName || 'fresh_basket_new_order',
            language: { code: 'en' },
            components: [
              {
                type: 'body',
                parameters: [
                  { type: 'text', text: order.order_id },
                  { type: 'text', text: order.customer_name },
                  { type: 'text', text: `₹${Number(order.grand_total).toFixed(2)}` }
                ]
              }
            ]
          }
        })
      }
    );

    if (!res.ok) {
      const errBody = await res.text();
      return { status: 'failed', reason: errBody };
    }
    return { status: 'sent', to: toPhone };
  } catch (err) {
    return { status: 'failed', reason: err.message };
  }
}

async function notifyAdminNewOrder(order) {
  // Prevent duplicate notifications for the same order_id
  const existing = await query(
    `SELECT id FROM admin_notifications WHERE order_id = $1 AND type = 'new_order' LIMIT 1`,
    [order.order_id]
  );
  if (existing.rows.length > 0) return;

  const subject = `New Fresh Basket Order: ${order.order_id} (₹${Number(order.grand_total).toFixed(2)})`;
  const body = [
    `Order ID: ${order.order_id}`,
    `Customer: ${order.customer_name} (${order.customer_phone})`,
    `Method: ${order.delivery_method === 'pickup' ? 'Shop Pickup' : 'Home Delivery'}`,
    `Items: ${order.items_summary}`,
    `Grand Total: ₹${Number(order.grand_total).toFixed(2)}`,
    `Payment: ${order.payment_method} (${order.payment_status})`
  ].join('\n');

  const [emailRes, waRes] = await Promise.all([
    sendEmailAlert(subject, body),
    sendOfficialWhatsAppAlert(order)
  ]);

  await query(
    `INSERT INTO admin_notifications (type, title, message, order_id, channel_status)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [
      'new_order',
      `New Order ${order.order_id}`,
      `${order.customer_name} — ₹${Number(order.grand_total).toFixed(2)} (${order.delivery_method})`,
      order.order_id,
      JSON.stringify({ dashboard: 'delivered', email: emailRes, whatsapp: waRes })
    ]
  );
}

module.exports = { notifyAdminNewOrder };