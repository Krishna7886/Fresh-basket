let soundEnabled = true;
let lastUnreadCount = 0;
let cachedOrders = [];

function playAlertBeep() {
  if (!soundEnabled) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch { /* ignore autoplay restrictions */ }
}

async function checkAdminSession() {
  try {
    await API.get('/api/admin/me');
    document.getElementById('adminLoginView').style.display = 'none';
    document.getElementById('adminDashboardView').style.display = 'block';
    document.getElementById('adminHeaderActions').style.display = 'flex';
    await loadDashboard();
    setInterval(loadOverviewAndAlerts, 15000);
  } catch {
    document.getElementById('adminLoginView').style.display = 'block';
    document.getElementById('adminDashboardView').style.display = 'none';
    document.getElementById('adminHeaderActions').style.display = 'none';
  }
}

async function loadOverviewAndAlerts() {
  const [ov, notifData] = await Promise.all([
    API.get('/api/admin/overview'),
    API.get('/api/admin/notifications')
  ]);

  document.getElementById('kpiTotalOrders').textContent = ov.stats.total_orders;
  document.getElementById('kpiPendingOrders').textContent = ov.stats.pending_orders;
  document.getElementById('kpiRevenue').textContent = formatInr(ov.stats.total_revenue);
  document.getElementById('kpiUnreadAlerts').textContent = ov.unreadNotifications;

  if (ov.unreadNotifications > lastUnreadCount) {
    playAlertBeep();
    const banner = document.getElementById('liveAlertBanner');
    banner.style.display = 'block';
    banner.textContent = `You have ${ov.unreadNotifications} unread order/sync alert(s).`;
    loadAdminOrders();
  }
  lastUnreadCount = ov.unreadNotifications;

  const fs = ov.sheets.fruitPrice;
  document.getElementById('fruitSheetStatusBox').innerHTML = `
    <div class="${fs.status?.status === 'connected' ? 'success-bar' : 'notice-bar'}">
      Status: <strong>${escapeHtml(fs.status?.status || 'awaiting_inspection')}</strong>
      ${fs.status?.lastSuccessAt ? `<br/>Last Synced: ${new Date(fs.status.lastSuccessAt).toLocaleString('en-IN')}` : ''}
      ${fs.status?.lastError ? `<br/>Error: ${escapeHtml(fs.status.lastError)}` : ''}
    </div>
  `;

  const os = ov.sheets.customerOrders;
  document.getElementById('orderSheetStatusBox').innerHTML = `
    <div class="${os.status?.status === 'connected' ? 'success-bar' : 'notice-bar'}">
      Status: <strong>${escapeHtml(os.status?.status || 'awaiting_inspection')}</strong>
      • Failed Order Syncs: <strong>${ov.stats.failed_sheet_syncs}</strong>
      ${os.status?.lastSuccessAt ? `<br/>Last Synced: ${new Date(os.status.lastSuccessAt).toLocaleString('en-IN')}` : ''}
      ${os.status?.lastError ? `<br/>Error: ${escapeHtml(os.status.lastError)}` : ''}
    </div>
  `;

  document.getElementById('notificationsList').innerHTML = notifData.notifications
    .map(
      (n) => `<div style="padding:0.6rem;border-radius:10px;background:${n.is_read ? '#f4f7f5' : '#fffbeb'};border:1px solid #e2ebe6">
        <strong>${escapeHtml(n.title)}</strong>
        <div style="font-size:0.82rem">${escapeHtml(n.message)}</div>
        <div style="font-size:0.74rem;color:var(--muted)">${new Date(n.created_at).toLocaleString('en-IN')}</div>
      </div>`
    )
    .join('');
}

async function loadAdminOrders() {
  const search = document.getElementById('filterSearch').value.trim();
  const status = document.getElementById('filterStatus').value;
  const date = document.getElementById('filterDate').value;
  const data = await API.get(
    `/api/admin/orders?search=${encodeURIComponent(search)}&status=${encodeURIComponent(status)}&date=${encodeURIComponent(date)}`
  );
  cachedOrders = data.orders;
  const statuses = ['Pending', 'Confirmed', 'Preparing', 'Ready for Pickup', 'Out for Delivery', 'Delivered', 'Cancelled'];

  document.getElementById('adminOrdersTbody').innerHTML = cachedOrders
    .map(
      (o) => `<tr>
      <td><strong>${escapeHtml(o.order_id)}</strong><br/><span style="font-size:0.75rem;color:var(--muted)">${new Date(o.created_at).toLocaleString('en-IN')}</span></td>
      <td>${escapeHtml(o.customer_name)}<br/><span style="font-size:0.78rem">${escapeHtml(o.customer_phone)}</span></td>
      <td>${escapeHtml(o.delivery_method)}</td>
      <td style="max-width:240px">${escapeHtml(o.items_summary)}</td>
      <td><strong>${formatInr(o.grand_total)}</strong></td>
      <td>${escapeHtml(o.payment_method)} (${escapeHtml(o.payment_status)})</td>
      <td><span style="color:${o.sheet_sync_status === 'synced' ? '#065f46' : '#b91c1c'}">${escapeHtml(o.sheet_sync_status)}</span></td>
      <td>
        <select onchange="updateOrderStatus('${escapeHtml(o.order_id)}', this.value)">
          ${statuses.map((s) => `<option value="${s}" ${o.order_status === s ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
      </td>
    </tr>`
    )
    .join('');
}

async function updateOrderStatus(orderId, nextStatus) {
  try {
    const res = await API.patch(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, { orderStatus: nextStatus });
    if (!res.sheetUpdated) {
      alert(`Order status saved in database, but Google Sheet row update failed: ${res.sheetError}`);
    }
    await loadOverviewAndAlerts();
    await loadAdminOrders();
  } catch (err) {
    alert(err.message);
  }
}

async function inspectSheet(target, containerId) {
  const box = document.getElementById(containerId);
  box.innerHTML = 'Inspecting existing tabs & headers (read-only)...';
  try {
    const data = await API.post('/api/admin/sheets/inspect', { target });
    if (!data.tabs.length) {
      box.innerHTML = '<div class="error-bar">No worksheet tabs found.</div>';
      return;
    }
    const tab = data.tabs[0];
    box.innerHTML = `
      <div style="background:#f8fbf9;border:1px solid #d5e2dc;border-radius:12px;padding:0.85rem;font-size:0.84rem">
        <strong>Spreadsheet:</strong> ${escapeHtml(data.spreadsheetTitle)}<br/>
        <strong>Select Tab:</strong>
        <select id="tabSel-${target}" style="margin:0.35rem 0">
          ${data.tabs.map((t) => `<option value="${escapeHtml(t.title)}">${escapeHtml(t.title)} (${t.headers.length} headers)</option>`).join('')}
        </select>
        <div id="mappingPreview-${target}"></div>
        <button class="btn btn-gold btn-sm" style="margin-top:0.6rem" type="button" id="approveBtn-${target}">
          Approve Mapping &amp; Connect
        </button>
        ${
          target === 'customer_orders' && tab.isEmpty
            ? `<button class="btn btn-outline btn-sm" style="margin-top:0.6rem" type="button" id="initOrderHeadersBtn">Approve Adding Header Row</button>`
            : ''
        }
      </div>
    `;

    const renderTabPreview = () => {
      const selectedTitle = document.getElementById(`tabSel-${target}`).value;
      const tObj = data.tabs.find((x) => x.title === selectedTitle) || tab;
      document.getElementById(`mappingPreview-${target}`).innerHTML = `
        <div style="margin-top:0.4rem"><strong>Detected Headers:</strong> ${tObj.headers.length ? escapeHtml(tObj.headers.join(', ')) : '<em>Empty sheet</em>'}</div>
        <div style="margin-top:0.4rem"><strong>Proposed Column Mapping:</strong></div>
        <pre style="white-space:pre-wrap;font-size:0.76rem;background:#fff;padding:0.5rem;border-radius:8px;margin-top:0.25rem">${escapeHtml(JSON.stringify(tObj.proposedMapping, null, 2))}</pre>
      `;

      document.getElementById(`approveBtn-${target}`).onclick = async () => {
        const res = await API.post('/api/admin/sheets/approve-mapping', {
          target,
          tabName: tObj.title,
          headers: tObj.headers,
          mapping: tObj.proposedMapping
        });
        alert(target === 'fruit_price' ? `Approved & Synced: ${JSON.stringify(res.syncResult)}` : 'Customer Order Sheet mapping approved!');
        loadOverviewAndAlerts();
      };
    };

    document.getElementById(`tabSel-${target}`).onchange = renderTabPreview;
    renderTabPreview();

    const initBtn = document.getElementById('initOrderHeadersBtn');
    if (initBtn) {
      initBtn.onclick = async () => {
        await API.post('/api/admin/sheets/init-order-headers');
        alert('Recommended order header row initialized safely.');
        inspectSheet(target, containerId);
      };
    }
  } catch (err) {
    box.innerHTML = `<div class="error-bar">${escapeHtml(err.message)}</div>`;
  }
}

async function loadSettings() {
  const s = await API.get('/api/admin/settings');
  if (s.shopLocation) {
    document.getElementById('setShopLat').value = s.shopLocation.lat || '';
    document.getElementById('setShopLng').value = s.shopLocation.lng || '';
    document.getElementById('setShopAddress').value = s.shopLocation.address || '';
  }
  if (s.pickupSettings) {
    document.getElementById('setPickupInstr').value = s.pickupSettings.instructions || '';
  }
  if (s.notificationSettings) {
    document.getElementById('setAlertEmail').value = s.notificationSettings.adminEmail || '';
  }
}

async function loadDashboard() {
  await Promise.all([loadOverviewAndAlerts(), loadAdminOrders(), loadSettings()]);
}

// Event Listeners
document.getElementById('adminLoginForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await API.post('/api/admin/login', {
      email: document.getElementById('admEmail').value,
      password: document.getElementById('admPassword').value
    });
    checkAdminSession();
  } catch (err) {
    document.getElementById('admLoginError').innerHTML = `<div class="error-bar">${escapeHtml(err.message)}</div>`;
  }
};

document.getElementById('adminLogoutBtn').onclick = async () => {
  await API.post('/api/admin/logout');
  checkAdminSession();
};

document.getElementById('muteSoundBtn').onclick = () => {
  soundEnabled = !soundEnabled;
  document.getElementById('muteSoundBtn').textContent = soundEnabled ? '🔔 Sound: ON' : '🔕 Sound: MUTED';
};

document.getElementById('syncNowBtn').onclick = async () => {
  try {
    const res = await API.post('/api/admin/sheets/sync-products');
    alert(`Sync complete! Added: ${res.added}, Updated: ${res.updated}, Removed: ${res.removed}`);
    loadOverviewAndAlerts();
  } catch (err) {
    alert(err.message);
  }
};

document.getElementById('inspectFruitBtn').onclick = () => inspectSheet('fruit_price', 'fruitInspectArea');
document.getElementById('inspectOrderBtn').onclick = () => inspectSheet('customer_orders', 'orderInspectArea');
document.getElementById('retryOrdersBtn').onclick = async () => {
  const res = await API.post('/api/admin/sheets/retry-orders');
  alert(`Retried ${res.retried} pending order(s).`);
  loadOverviewAndAlerts();
  loadAdminOrders();
};

document.getElementById('filterSearch').oninput = loadAdminOrders;
document.getElementById('filterStatus').onchange = loadAdminOrders;
document.getElementById('filterDate').onchange = loadAdminOrders;

document.getElementById('markReadBtn').onclick = async () => {
  await API.post('/api/admin/notifications/read-all');
  document.getElementById('liveAlertBanner').style.display = 'none';
  loadOverviewAndAlerts();
};

document.getElementById('adminSettingsForm').onsubmit = async (e) => {
  e.preventDefault();
  await API.put('/api/admin/settings', {
    shopLocation: {
      lat: Number(document.getElementById('setShopLat').value),
      lng: Number(document.getElementById('setShopLng').value),
      address: document.getElementById('setShopAddress').value.trim()
    },
    pickupSettings: { instructions: document.getElementById('setPickupInstr').value.trim() },
    notificationSettings: { adminEmail: document.getElementById('setAlertEmail').value.trim() }
  });
  document.getElementById('settingsSavedMsg').innerHTML = '<div class="success-bar">Store settings saved.</div>';
};

document.getElementById('exportCsvBtn').onclick = () => {
  const headers = ['Order ID', 'Date', 'Name', 'Phone', 'Method', 'Items', 'Subtotal', 'Discount', 'Delivery', 'Grand Total', 'Payment', 'Status'];
  const rows = cachedOrders.map((o) => [
    o.order_id, o.created_at, o.customer_name, o.customer_phone, o.delivery_method,
    o.items_summary, o.item_subtotal, o.discount_amount, o.delivery_charge, o.grand_total, o.payment_method, o.order_status
  ]);
  const csv = [headers, ...rows].map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `fresh-basket-orders-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
};

checkAdminSession();