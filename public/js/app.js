
const state = {
  config: null,
  products: [],
  cart: JSON.parse(localStorage.getItem('fb_cart_v1') || '[]'),
  wishlist: JSON.parse(localStorage.getItem('fb_wishlist_v1') || '[]'),
  selectedCategory: 'ALL',
  highlightTab: 'featured',
  user: null,
  quantities: {}
};

function saveCart() {
  localStorage.setItem('fb_cart_v1', JSON.stringify(state.cart));
  updateCartBadge();
}

function saveWishlist() {
  localStorage.setItem('fb_wishlist_v1', JSON.stringify(state.wishlist));
  if (state.user) {
    API.put('/api/customer/preferences', { wishlist: state.wishlist }).catch(() => {});
  }
}

function effectivePrice(p) {
  return Number((p.price * (1 - (p.discount_percent || 0) / 100)).toFixed(2));
}

function updateCartBadge() {
  const totalCount = state.cart.reduce((sum, item) => sum + item.quantity, 0);
  document.getElementById('cartBadge').textContent = totalCount;
}

function getCardQty(productId) {
  return state.quantities[productId] || 1;
}

function setCardQty(productId, nextQty, maxStock) {
  const clamped = Math.max(1, Math.min(maxStock || 50, nextQty));
  state.quantities[productId] = clamped;
  const el = document.getElementById(`qty-${productId}`);
  if (el) el.textContent = clamped;
}

function addToCart(productId, customQty = null) {
  const product = state.products.find((p) => p.id === productId);
  if (!product || !product.is_available || product.stock <= 0) return;

  const qty = customQty || getCardQty(productId);
  const existing = state.cart.find((c) => c.productId === productId);
  const nextQty = Math.min(product.stock, (existing ? existing.quantity : 0) + qty);

  if (existing) existing.quantity = nextQty;
  else state.cart.push({ productId, quantity: nextQty });

  saveCart();
  renderCartDrawer();
  openCartDrawer();
}

function toggleWishlist(productId) {
  if (state.wishlist.includes(productId)) {
    state.wishlist = state.wishlist.filter((id) => id !== productId);
  } else {
    state.wishlist.push(productId);
  }
  saveWishlist();
  renderProducts();
  renderHighlights();
}

function renderProductCard(p) {
  const finalPrice = effectivePrice(p);
  const hasDiscount = p.discount_percent > 0;
  const inStock = p.is_available && p.stock > 0;
  const wished = state.wishlist.includes(p.id);
  const qty = getCardQty(p.id);

  return `
    <article class="product-card">
      <div class="product-media">
        ${
          p.image_url
            ? `<img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" loading="lazy" />`
            : `<div class="product-fallback">🍎</div>`
        }
        ${hasDiscount ? `<span class="badge-discount">${p.discount_percent}% OFF</span>` : ''}
        <button class="wishlist-btn" type="button" onclick="toggleWishlist('${escapeHtml(p.id)}')" aria-label="Wishlist">
          ${wished ? '❤️' : '🤍'}
        </button>
      </div>
      <div class="product-body">
        <div class="product-cat">${escapeHtml(p.category)}</div>
        <h3 class="product-name">${escapeHtml(p.name)}</h3>
        <p class="product-desc">${escapeHtml(p.description || `Freshly sourced ${p.name} sold per ${p.unit}.`)}</p>
        <div class="price-row">
          <span class="price-now">${formatInr(finalPrice)}</span>
          <span style="font-size:0.84rem;color:var(--muted)">/ ${escapeHtml(p.unit)}</span>
          ${hasDiscount ? `<span class="price-old">${formatInr(p.price)}</span>` : ''}
        </div>
        <div class="stock-tag ${inStock ? 'stock-in' : 'stock-out'}">
          ${inStock ? `In Stock (${p.stock} ${escapeHtml(p.unit)} available)` : 'Currently Out of Stock'}
        </div>
        <div class="card-controls">
          <div class="qty-box">
            <button type="button" onclick="setCardQty('${escapeHtml(p.id)}', getCardQty('${escapeHtml(p.id)}') - 1, ${p.stock})">-</button>
            <span id="qty-${escapeHtml(p.id)}">${qty}</span>
            <button type="button" onclick="setCardQty('${escapeHtml(p.id)}', getCardQty('${escapeHtml(p.id)}') + 1, ${p.stock})">+</button>
          </div>
          <button class="btn btn-emerald btn-sm" style="flex:1" type="button" ${inStock ? '' : 'disabled'}
            onclick="addToCart('${escapeHtml(p.id)}')">
            Add to Basket
          </button>
        </div>
        <div class="card-links">
          <button class="link-btn" type="button" onclick="openProductDetails('${escapeHtml(p.id)}')">Nutrition &amp; Details</button>
          ${
            inStock
              ? `<button class="link-btn" type="button" onclick="buyNow('${escapeHtml(p.id)}')">Buy Now →</button>`
              : ''
          }
        </div>
      </div>
    </article>
  `;
}

function buyNow(productId) {
  addToCart(productId);
  closeCartDrawer();
  openCheckoutModal();
}

function renderHighlights() {
  const grid = document.getElementById('highlightsGrid');
  let list = [];
  if (state.highlightTab === 'featured') {
    list = state.products.filter((p) => p.is_featured);
  } else if (state.highlightTab === 'seasonal') {
    list = state.products.filter((p) => p.is_seasonal);
  } else if (state.highlightTab === 'offers') {
    list = state.products.filter((p) => p.discount_percent > 0);
  } else if (state.highlightTab === 'new') {
    list = state.products.filter((p) => p.is_new_arrival);
  }
  if (list.length === 0) list = state.products.slice(0, 4);

  grid.innerHTML = list.length
    ? list.slice(0, 4).map(renderProductCard).join('')
    : '<p style="color:var(--muted)">Awaiting initial Fruit Price Google Sheet sync in Admin Dashboard.</p>';
}

function renderCategories() {
  const cats = ['ALL', ...new Set(state.products.map((p) => p.category).filter(Boolean))];
  document.getElementById('categoryPills').innerHTML = cats
    .map(
      (c) => `
      <button class="cat-pill ${state.selectedCategory === c ? 'active' : ''}" type="button"
        onclick="selectCategory('${escapeHtml(c)}')">
        ${c === 'ALL' ? 'All Fruits' : escapeHtml(c)}
      </button>`
    )
    .join('');
}

function selectCategory(cat) {
  state.selectedCategory = cat;
  renderCategories();
  renderProducts();
}

function renderProducts() {
  const grid = document.getElementById('productGrid');
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const sort = document.getElementById('sortSelect').value;

  let list = state.products.filter((p) => {
    const matchCat = state.selectedCategory === 'ALL' || p.category === state.selectedCategory;
    const matchSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      (p.description || '').toLowerCase().includes(q);
    return matchCat && matchSearch;
  });

  if (sort === 'price_asc') list.sort((a, b) => effectivePrice(a) - effectivePrice(b));
  else if (sort === 'price_desc') list.sort((a, b) => effectivePrice(b) - effectivePrice(a));
  else if (sort === 'discount') list.sort((a, b) => b.discount_percent - a.discount_percent);

  grid.innerHTML = list.length
    ? list.map(renderProductCard).join('')
    : '<p style="color:var(--muted)">No matching fruits currently found in the synced catalogue.</p>';
}

function openProductDetails(productId) {
  const p = state.products.find((item) => item.id === productId);
  if (!p) return;

  const nut = findNutritionForProduct(p.name);
  document.getElementById('pmTitle').textContent = `${p.name} — Details & Nutrition`;
  document.getElementById('pmBody').innerHTML = `
    <div class="grid-2" style="margin-bottom:1.25rem">
      <div>
        ${
          p.image_url
            ? `<img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" style="width:100%;height:240px;object-fit:cover;border-radius:16px" />`
            : `<div style="height:240px;display:grid;place-items:center;background:#ecfdf5;border-radius:16px;font-size:4rem">🍎</div>`
        }
      </div>
      <div>
        <div class="product-cat">${escapeHtml(p.category)}</div>
        <h2 style="margin:0.25rem 0">${escapeHtml(p.name)}</h2>
        <p style="color:var(--muted);margin-bottom:0.8rem">${escapeHtml(p.description || `Fresh ${p.name} sold per ${p.unit}.`)}</p>
        <p style="font-size:1.35rem;font-weight:700;color:var(--emerald-900)">
          ${formatInr(effectivePrice(p))} <span style="font-size:0.9rem;font-weight:500">/ ${escapeHtml(p.unit)}</span>
        </p>
        <p class="${p.is_available && p.stock > 0 ? 'stock-in' : 'stock-out'}" style="margin:0.4rem 0 1rem;font-weight:600">
          ${p.is_available && p.stock > 0 ? `In Stock: ${p.stock} ${escapeHtml(p.unit)}` : 'Out of Stock'}
        </p>
        <button class="btn btn-gold" type="button" ${p.is_available && p.stock > 0 ? '' : 'disabled'}
          onclick="addToCart('${escapeHtml(p.id)}');document.getElementById('productModalBackdrop').classList.remove('open')">
          Add to Fresh Basket
        </button>
      </div>
    </div>
    ${
      nut
        ? `
      <div class="glass-panel">
        <h4 style="margin-bottom:0.6rem">Approximate Nutrition Facts (per 100 g edible portion)</h4>
        <div class="grid-3" style="font-size:0.88rem;margin-bottom:0.9rem">
          <div><strong>Calories:</strong> ${nut.calories} kcal</div>
          <div><strong>Carbohydrates:</strong> ${nut.carbs}</div>
          <div><strong>Natural Sugars:</strong> ${nut.sugars}</div>
          <div><strong>Dietary Fibre:</strong> ${nut.fibre}</div>
          <div><strong>Protein:</strong> ${nut.protein}</div>
          <div><strong>Fat:</strong> ${nut.fat}</div>
        </div>
        <p style="font-size:0.88rem"><strong>Key Vitamins:</strong> ${escapeHtml(nut.vitamins)}</p>
        <p style="font-size:0.88rem"><strong>Minerals:</strong> ${escapeHtml(nut.minerals)}</p>
        <p style="font-size:0.88rem"><strong>Antioxidants:</strong> ${escapeHtml(nut.antioxidants)}</p>
        <p style="font-size:0.88rem;margin-top:0.5rem"><strong>Serving Ideas:</strong> ${escapeHtml(nut.servingIdeas)}</p>
        <p style="font-size:0.88rem"><strong>Storage Advice:</strong> ${escapeHtml(nut.storage)}</p>
        <p style="font-size:0.76rem;color:var(--muted);margin-top:0.75rem">
          Disclaimer: Nutritional values are general reference figures and vary by fruit variety, ripeness, and serving size. Provided for general information only, not to diagnose, treat, or cure any disease.
        </p>
      </div>`
        : `<p class="notice-bar">General nutritional reference data is not listed for this specific variety. Values vary by variety, ripeness, and serving size.</p>`
    }
  `;
  document.getElementById('productModalBackdrop').classList.add('open');
}

// Cart Drawer
function openCartDrawer() {
  renderCartDrawer();
  document.getElementById('cartBackdrop').classList.add('open');
}
function closeCartDrawer() {
  document.getElementById('cartBackdrop').classList.remove('open');
}

function updateCartItemQty(productId, delta) {
  const idx = state.cart.findIndex((c) => c.productId === productId);
  if (idx === -1) return;
  const prod = state.products.find((p) => p.id === productId);
  const next = state.cart[idx].quantity + delta;
  if (next <= 0) state.cart.splice(idx, 1);
  else state.cart[idx].quantity = Math.min(prod ? prod.stock : 50, next);
  saveCart();
  renderCartDrawer();
}

function renderCartDrawer() {
  const container = document.getElementById('cartItemsContainer');
  if (state.cart.length === 0) {
    container.innerHTML = '<p style="color:var(--muted)">Your Fresh Basket is empty. Add fresh fruits from the catalogue.</p>';
    document.getElementById('cartSubtotal').textContent = '₹0.00';
    return;
  }

  let subtotal = 0;
  container.innerHTML = state.cart
    .map((item) => {
      const p = state.products.find((x) => x.id === item.productId);
      if (!p) return '';
      const unitPrice = effectivePrice(p);
      const lineTotal = unitPrice * item.quantity;
      subtotal += lineTotal;
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:0.75rem 0;border-bottom:1px solid #e5ece8;gap:0.75rem">
          <div>
            <strong>${escapeHtml(p.name)}</strong>
            <div style="font-size:0.82rem;color:var(--muted)">${formatInr(unitPrice)} / ${escapeHtml(p.unit)}</div>
          </div>
          <div style="display:flex;align-items:center;gap:0.6rem">
            <div class="qty-box">
              <button type="button" onclick="updateCartItemQty('${escapeHtml(p.id)}', -1)">-</button>
              <span>${item.quantity}</span>
              <button type="button" onclick="updateCartItemQty('${escapeHtml(p.id)}', 1)">+</button>
            </div>
            <strong>${formatInr(lineTotal)}</strong>
          </div>
        </div>
      `;
    })
    .join('');

  document.getElementById('cartSubtotal').textContent = formatInr(subtotal);
}

// Checkout Flow
let checkoutState = {
  idempotencyKey: null,
  customerLat: null,
  customerLng: null,
  deliveryEstimate: { distanceKm: 0, deliveryCharge: 0, isEstimate: false }
};

async function refreshDeliveryEstimate() {
  const method = document.querySelector('input[name="deliveryMethod"]:checked')?.value || 'delivery';
  const address = document.getElementById('coAddress')?.value || '';
  const estimateBox = document.getElementById('coDeliverySummary');
  if (!estimateBox) return;

  if (method === 'pickup') {
    checkoutState.deliveryEstimate = { distanceKm: 0, deliveryCharge: 0, isEstimate: false };
    estimateBox.innerHTML = `<div class="success-bar">Shop Pickup selected — Delivery Fee: <strong>₹0.00</strong>. ${escapeHtml(state.config?.pickupInstructions || '')}</div>`;
    updateCheckoutTotalsDisplay();
    return;
  }

  try {
    const res = await API.post('/api/public/delivery-estimate', {
      deliveryMethod: 'delivery',
      customerLat: checkoutState.customerLat,
      customerLng: checkoutState.customerLng,
      deliveryAddress: address
    });
    checkoutState.deliveryEstimate = res;
    estimateBox.innerHTML = `
      <div class="${res.isEstimate ? 'notice-bar' : 'success-bar'}">
        Distance: <strong>${res.distanceKm} km</strong> • Delivery Charge: <strong>${formatInr(res.deliveryCharge)}</strong>
        ${res.note ? `<div style="font-size:0.8rem;margin-top:0.25rem">${escapeHtml(res.note)}</div>` : ''}
      </div>
    `;
  } catch (err) {
    estimateBox.innerHTML = `<div class="error-bar">${escapeHtml(err.message)}</div>`;
  }
  updateCheckoutTotalsDisplay();
}

function updateCheckoutTotalsDisplay() {
  const subtotal = state.cart.reduce((sum, item) => {
    const p = state.products.find((x) => x.id === item.productId);
    return sum + (p ? effectivePrice(p) * item.quantity : 0);
  }, 0);
  const fee = checkoutState.deliveryEstimate.deliveryCharge || 0;
  const el = document.getElementById('coReviewTotals');
  if (el) {
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between"><span>Items Total</span><strong>${formatInr(subtotal)}</strong></div>
      <div style="display:flex;justify-content:space-between"><span>Delivery Fee</span><strong>${formatInr(fee)}</strong></div>
      <div style="display:flex;justify-content:space-between;font-size:1.15rem;border-top:1px solid #dce6e0;padding-top:0.45rem;margin-top:0.45rem">
        <span>Estimated Total (Verified on server)</span><strong>${formatInr(subtotal + fee)}</strong>
      </div>
    `;
  }
}

function openCheckoutModal() {
  if (state.cart.length === 0) {
    alert('Your basket is empty.');
    return;
  }
  checkoutState.idempotencyKey = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  document.getElementById('checkoutTitle').textContent = 'Secure Checkout';
  const onlineEnabled = Boolean(state.config?.razorpayEnabled);

  document.getElementById('checkoutBody').innerHTML = `
    <form id="checkoutForm" style="display:grid;gap:0.9rem">
      <div class="grid-2">
        <label>Full Name *
          <input class="input" id="coName" value="${escapeHtml(state.user?.full_name || '')}" required />
        </label>
        <label>10-Digit Mobile Number *
          <input class="input" id="coPhone" value="${escapeHtml(state.user?.phone || '')}" placeholder="9876543210" required />
        </label>
      </div>

      <div>
        <strong>Delivery Method *</strong>
        <div style="display:flex;gap:1.2rem;margin-top:0.4rem">
          <label><input type="radio" name="deliveryMethod" value="delivery" checked /> Home Delivery</label>
          <label><input type="radio" name="deliveryMethod" value="pickup" /> Shop Pickup (₹0 Fee)</label>
        </div>
      </div>

      <div id="coAddressGroup">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.4rem;gap:0.5rem;flex-wrap:wrap">
          <strong>Delivery Address *</strong>
          <button type="button" class="btn btn-outline btn-sm" id="useMyLocationBtn">📍 Use my current location</button>
        </div>
        <textarea id="coAddress" rows="2" placeholder="House/Flat No, Street, Landmark, Area"></textarea>
        <div id="pinAdjustBox" style="display:none;margin-top:0.5rem;font-size:0.84rem;background:#f3f7f4;padding:0.65rem;border-radius:10px">
          <div>Pinned Coordinates (you may review/adjust before submitting):</div>
          <div class="grid-2" style="margin-top:0.35rem">
            <label>Latitude <input class="input" id="coLatInput" type="number" step="0.000001" /></label>
            <label>Longitude <input class="input" id="coLngInput" type="number" step="0.000001" /></label>
          </div>
        </div>
      </div>

      <div id="coDeliverySummary"></div>

      <div class="grid-2">
        <label>Payment Method *
          <select id="coPaymentMethod">
            <option value="COD">Cash on Delivery</option>
            <option value="UPI">UPI (Pay on Delivery / Counter)</option>
            ${onlineEnabled ? '<option value="ONLINE">Online Payment (Razorpay Verified)</option>' : ''}
          </select>
        </label>
        <label>Coupon Code (Optional)
          <input class="input" id="coCoupon" placeholder="e.g. FRESH10" />
        </label>
      </div>

      <label>Order Notes / Instructions (Optional)
        <input class="input" id="coNotes" placeholder="Ripeness preference, gate instructions, etc." />
      </label>

      <div class="glass-panel" id="coReviewTotals"></div>
      <div id="coErrorBox"></div>

      <button type="submit" class="btn btn-gold" id="placeOrderSubmitBtn">Confirm &amp; Place Order</button>
    </form>
  `;

  document.querySelectorAll('input[name="deliveryMethod"]').forEach((r) => {
    r.addEventListener('change', () => {
      const isPickup = r.value === 'pickup' && r.checked;
      document.getElementById('coAddressGroup').style.display = isPickup ? 'none' : 'block';
      refreshDeliveryEstimate();
    });
  });

  document.getElementById('coAddress').addEventListener('blur', refreshDeliveryEstimate);

  document.getElementById('useMyLocationBtn').addEventListener('click', () => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser. Please enter your address manually.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        checkoutState.customerLat = Number(pos.coords.latitude.toFixed(6));
        checkoutState.customerLng = Number(pos.coords.longitude.toFixed(6));
        document.getElementById('pinAdjustBox').style.display = 'block';
        document.getElementById('coLatInput').value = checkoutState.customerLat;
        document.getElementById('coLngInput').value = checkoutState.customerLng;
        refreshDeliveryEstimate();
      },
      () => {
        alert('Location permission denied. You can enter your delivery address manually.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });

  document.getElementById('coLatInput')?.addEventListener('change', (e) => {
    checkoutState.customerLat = Number(e.target.value);
    refreshDeliveryEstimate();
  });
  document.getElementById('coLngInput')?.addEventListener('change', (e) => {
    checkoutState.customerLng = Number(e.target.value);
    refreshDeliveryEstimate();
  });

  document.getElementById('checkoutForm').addEventListener('submit', handleCheckoutSubmit);
  document.getElementById('checkoutModalBackdrop').classList.add('open');
  refreshDeliveryEstimate();
}

async function handleCheckoutSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('placeOrderSubmitBtn');
  const errBox = document.getElementById('coErrorBox');
  errBox.innerHTML = '';
  btn.disabled = true;
  btn.textContent = 'Processing securely...';

  try {
    const payload = {
      idempotencyKey: checkoutState.idempotencyKey,
      customerName: document.getElementById('coName').value.trim(),
      customerPhone: document.getElementById('coPhone').value.trim(),
      deliveryMethod: document.querySelector('input[name="deliveryMethod"]:checked').value,
      deliveryAddress: document.getElementById('coAddress').value.trim(),
      customerLat: checkoutState.customerLat,
      customerLng: checkoutState.customerLng,
      paymentMethod: document.getElementById('coPaymentMethod').value,
      couponCode: document.getElementById('coCoupon').value.trim(),
      customerNotes: document.getElementById('coNotes').value.trim(),
      items: state.cart.map((c) => ({ productId: c.productId, quantity: c.quantity }))
    };

    if (payload.paymentMethod === 'ONLINE') {
      const init = await API.post('/api/orders/razorpay-init', payload);
      await new Promise((resolve, reject) => {
        const rzp = new window.Razorpay({
          key: state.config.razorpayKeyId,
          amount: init.amount,
          currency: init.currency,
          name: 'Fresh Basket',
          description: 'Fresh Fruit Order',
          order_id: init.razorpayOrderId,
          prefill: { name: payload.customerName, contact: payload.customerPhone },
          handler: async (resp) => {
            payload.razorpayOrderId = resp.razorpay_order_id;
            payload.razorpayPaymentId = resp.razorpay_payment_id;
            payload.razorpaySignature = resp.razorpay_signature;
            resolve();
          },
          modal: { ondismiss: () => reject(new Error('Payment cancelled before completion.')) }
        });
        rzp.open();
      });
    }

    const result = await API.post('/api/orders', payload);
    state.cart = [];
    saveCart();
    renderOrderConfirmation(result.order);
  } catch (err) {
    errBox.innerHTML = `<div class="error-bar">${escapeHtml(err.message)}</div>`;
    btn.disabled = false;
    btn.textContent = 'Confirm & Place Order';
  }
}

function renderOrderConfirmation(order) {
  document.getElementById('checkoutTitle').textContent = 'Order Confirmed!';
  const waMsg = encodeURIComponent(
    `Hello Fresh Basket! I placed an order.\nOrder ID: ${order.order_id}\nName: ${order.customer_name}\nPhone: ${order.customer_phone}\nMethod: ${order.delivery_method}\nItems: ${order.items_summary}\nTotal: ₹${Number(order.grand_total).toFixed(2)}\nPayment: ${order.payment_method} (${order.payment_status})`
  );
  const waLink = `https://wa.me/919014629637?text=${waMsg}`;

  document.getElementById('checkoutBody').innerHTML = `
    <div id="invoicePrintable">
      <div class="success-bar" style="margin-bottom:1rem">
        <strong>Order Saved!</strong> Your Order ID is <strong>${escapeHtml(order.order_id)}</strong> (${escapeHtml(order.order_status)}).
      </div>
      <div class="glass-panel" style="margin-bottom:1rem">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.8rem">
          <div>
            <h3>Fresh Basket Invoice</h3>
            <div style="font-size:0.84rem;color:var(--muted)">Nature’s Freshness, Delivered with Love.</div>
          </div>
          <div style="text-align:right;font-size:0.85rem">
            <div><strong>Order ID:</strong> ${escapeHtml(order.order_id)}</div>
            <div><strong>Date:</strong> ${new Date(order.created_at).toLocaleString('en-IN')}</div>
          </div>
        </div>
        <p style="font-size:0.9rem"><strong>Customer:</strong> ${escapeHtml(order.customer_name)} (${escapeHtml(order.customer_phone)})</p>
        <p style="font-size:0.9rem;margin-bottom:0.8rem"><strong>Fulfilment:</strong> ${order.delivery_method === 'pickup' ? 'Shop Pickup' : escapeHtml(order.delivery_address)}</p>
        <div class="table-wrap" style="margin-bottom:0.8rem">
          <table>
            <thead><tr><th>Fruit</th><th>Qty</th><th>Rate</th><th>Total</th></tr></thead>
            <tbody>
              ${order.items
                .map(
                  (it) => `<tr><td>${escapeHtml(it.name)}</td><td>${it.quantity} ${escapeHtml(it.unit)}</td><td>${formatInr(it.unitPrice)}</td><td>${formatInr(it.lineTotal)}</td></tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
        <div style="display:grid;gap:0.25rem;max-width:300px;margin-left:auto;font-size:0.92rem">
          <div style="display:flex;justify-content:space-between"><span>Subtotal</span><span>${formatInr(order.item_subtotal)}</span></div>
          <div style="display:flex;justify-content:space-between"><span>Discount</span><span>-${formatInr(order.discount_amount)}</span></div>
          <div style="display:flex;justify-content:space-between"><span>Delivery (${order.distance_km} km)</span><span>${formatInr(order.delivery_charge)}</span></div>
          <div style="display:flex;justify-content:space-between;font-size:1.1rem;font-weight:700;border-top:1px solid #d5e0db;padding-top:0.35rem">
            <span>Grand Total</span><span>${formatInr(order.grand_total)}</span>
          </div>
          <div style="font-size:0.82rem;color:var(--muted)">Payment: ${escapeHtml(order.payment_method)} (${escapeHtml(order.payment_status)})</div>
        </div>
      </div>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:0.7rem">
      <button type="button" class="btn btn-emerald" onclick="window.print()">Print / Save PDF Invoice</button>
      <a class="btn btn-gold" href="${waLink}" target="_blank" rel="noopener">Share Order on WhatsApp</a>
    </div>
  `;
}

// Basket Planner
function generateBasketPlan() {
  const period = document.getElementById('plannerPeriod').value;
  const budget = Math.max(100, Number(document.getElementById('plannerBudget').value || 500));
  const pref = document.getElementById('plannerPreference').value;

  const available = state.products.filter((p) => p.is_available && p.stock > 0);
  const container = document.getElementById('plannerResult');
  if (available.length === 0) {
    container.innerHTML = '<div class="notice-bar">Catalogue is awaiting initial Google Sheets sync.</div>';
    return;
  }

  let ranked = [...available];
  if (pref === 'citrus') {
    ranked.sort((a, b) => (/orange|lime|guava|kiwi|mango|straw/i.test(b.name) ? 1 : 0) - (/orange|lime|guava|kiwi|mango|straw/i.test(a.name) ? 1 : 0));
  } else if (pref === 'high_fibre') {
    ranked.sort((a, b) => (/guava|pear|pomegranate|apple|avocado|kiwi/i.test(b.name) ? 1 : 0) - (/guava|pear|pomegranate|apple|avocado|kiwi/i.test(a.name) ? 1 : 0));
  } else if (pref === 'value') {
    ranked.sort((a, b) => effectivePrice(a) - effectivePrice(b));
  }

  let remaining = budget;
  const chosen = [];
  for (const p of ranked) {
    const unitPrice = effectivePrice(p);
    if (unitPrice <= remaining) {
      const qty = period === 'weekly' && unitPrice * 2 <= remaining && p.stock >= 2 ? 2 : 1;
      chosen.push({ product: p, qty, cost: unitPrice * qty });
      remaining -= unitPrice * qty;
    }
    if (chosen.length >= (period === 'weekly' ? 6 : 4)) break;
  }

  if (chosen.length === 0) {
    container.innerHTML = '<div class="notice-bar">Increase your budget slightly to match available fruit units.</div>';
    return;
  }

  const totalCost = chosen.reduce((s, c) => s + c.cost, 0);
  container.innerHTML = `
    <h4>Suggested ${period === 'weekly' ? 'Weekly' : 'Daily'} Basket (${formatInr(totalCost)})</h4>
    <ul style="margin:0.75rem 0 1rem;padding-left:1.2rem;display:grid;gap:0.4rem">
      ${chosen
        .map((c) => {
          const nut = findNutritionForProduct(c.product.name);
          return `<li><strong>${escapeHtml(c.product.name)}</strong> — ${c.qty} ${escapeHtml(c.product.unit)} (${formatInr(c.cost)}) ${nut ? `• ~${nut.calories} kcal/100g, ${nut.vitamins}` : ''}</li>`;
        })
        .join('')}
    </ul>
    <button class="btn btn-gold btn-sm" type="button" id="addPlanToCartBtn">Add Suggested Basket to Cart</button>
  `;

  document.getElementById('addPlanToCartBtn').onclick = () => {
    for (const c of chosen) addToCart(c.product.id, c.qty);
  };
}

// Fruit Comparison
function populateCompareSelects() {
  const selects = ['compareSelect1', 'compareSelect2', 'compareSelect3'].map((id) => document.getElementById(id));
  const options = state.products
    .map((p, idx) => `<option value="${escapeHtml(p.id)}" data-idx="${idx}">${escapeHtml(p.name)} (${escapeHtml(p.unit)})</option>`)
    .join('');

  selects.forEach((sel, i) => {
    sel.innerHTML = `<option value="">-- Select Fruit ${i + 1} --</option>${options}`;
    if (state.products[i]) sel.value = state.products[i].id;
    sel.onchange = renderComparisonTable;
  });
  renderComparisonTable();
}

function renderComparisonTable() {
  const ids = ['compareSelect1', 'compareSelect2', 'compareSelect3'].map((id) => document.getElementById(id).value).filter(Boolean);
  const selected = ids.map((id) => state.products.find((p) => p.id === id)).filter(Boolean);
  const wrap = document.getElementById('compareTableWrap');

  if (selected.length === 0) {
    wrap.innerHTML = '<p style="padding:1rem;color:var(--muted)">Select fruits above to compare them.</p>';
    return;
  }

  const nuts = selected.map((p) => findNutritionForProduct(p.name));
  wrap.innerHTML = `
    <table>
      <thead>
        <tr><th>Attribute</th>${selected.map((p) => `<th>${escapeHtml(p.name)}</th>`).join('')}</tr>
      </thead>
      <tbody>
        <tr><td><strong>Price / Unit</strong></td>${selected.map((p) => `<td>${formatInr(effectivePrice(p))} / ${escapeHtml(p.unit)}</td>`).join('')}</tr>
        <tr><td><strong>Availability</strong></td>${selected.map((p) => `<td>${p.is_available && p.stock > 0 ? `In Stock (${p.stock})` : 'Out of Stock'}</td>`).join('')}</tr>
        <tr><td><strong>Calories (per 100g ref)</strong></td>${nuts.map((n) => `<td>${n ? `${n.calories} kcal` : 'N/A'}</td>`).join('')}</tr>
        <tr><td><strong>Fibre (per 100g ref)</strong></td>${nuts.map((n) => `<td>${n ? n.fibre : 'N/A'}</td>`).join('')}</tr>
        <tr><td><strong>Key Vitamins</strong></td>${nuts.map((n) => `<td>${n ? escapeHtml(n.vitamins) : 'N/A'}</td>`).join('')}</tr>
      </tbody>
    </table>
  `;
}

// Customer Account Section
async function loadCustomerAccount() {
  const box = document.getElementById('accountContainer');
  try {
    const me = await API.get('/api/customer/me');
    if (!me.user || me.user.role === 'admin') throw new Error('Not signed in as customer');
    state.user = me.user;
    if (Array.isArray(me.user.wishlist)) {
      state.wishlist = [...new Set([...state.wishlist, ...me.user.wishlist])];
    }
    const ordersData = await API.get('/api/customer/orders');

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-bottom:1.2rem">
        <div>
          <h3>Welcome, ${escapeHtml(me.user.full_name)}</h3>
          <div style="font-size:0.88rem;color:var(--muted)">${escapeHtml(me.user.phone)} ${me.user.email ? `• ${escapeHtml(me.user.email)}` : ''}</div>
        </div>
        <button class="btn btn-outline btn-sm" id="custLogoutBtn" type="button">Sign Out</button>
      </div>
      <h4>Your Order History</h4>
      ${
        ordersData.orders.length
          ? `<div class="table-wrap" style="margin-top:0.6rem"><table>
              <thead><tr><th>Order ID</th><th>Date</th><th>Items</th><th>Total</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                ${ordersData.orders
                  .map(
                    (o) => `<tr>
                    <td><strong>${escapeHtml(o.order_id)}</strong></td>
                    <td>${new Date(o.created_at).toLocaleDateString('en-IN')}</td>
                    <td>${escapeHtml(o.items_summary)}</td>
                    <td>${formatInr(o.grand_total)}</td>
                    <td>${escapeHtml(o.order_status)}</td>
                    <td><button class="btn btn-emerald btn-sm" type="button" onclick='reorderItems(${JSON.stringify(o.items)})'>Reorder</button></td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table></div>`
          : '<p style="color:var(--muted);margin-top:0.5rem">You have not placed any orders yet.</p>'
      }
    `;

    document.getElementById('custLogoutBtn').onclick = async () => {
      await API.post('/api/customer/logout');
      state.user = null;
      loadCustomerAccount();
    };
  } catch {
    state.user = null;
    box.innerHTML = `
      <div class="grid-2">
        <form id="custLoginForm" style="display:grid;gap:0.75rem">
          <h4>Customer Sign In</h4>
          <input class="input" id="loginIdentifier" placeholder="Phone or Email" required />
          <input class="input" id="loginPassword" type="password" placeholder="Password" required />
          <div id="loginMsg"></div>
          <button class="btn btn-emerald" type="submit">Sign In</button>
        </form>
        <form id="custRegisterForm" style="display:grid;gap:0.75rem">
          <h4>Create Account</h4>
          <input class="input" id="regName" placeholder="Full Name" required />
          <input class="input" id="regPhone" placeholder="10-Digit Mobile Number" required />
          <input class="input" id="regEmail" type="email" placeholder="Email (Optional)" />
          <input class="input" id="regPass" type="password" placeholder="Password (min 6 chars)" required />
          <div id="regMsg"></div>
          <button class="btn btn-gold" type="submit">Create Account</button>
        </form>
      </div>
    `;

    document.getElementById('custLoginForm').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await API.post('/api/customer/login', {
          identifier: document.getElementById('loginIdentifier').value,
          password: document.getElementById('loginPassword').value
        });
        loadCustomerAccount();
      } catch (err) {
        document.getElementById('loginMsg').innerHTML = `<div class="error-bar">${escapeHtml(err.message)}</div>`;
      }
    };

    document.getElementById('custRegisterForm').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await API.post('/api/customer/register', {
          fullName: document.getElementById('regName').value,
          phone: document.getElementById('regPhone').value,
          email: document.getElementById('regEmail').value || null,
          password: document.getElementById('regPass').value
        });
        loadCustomerAccount();
      } catch (err) {
        document.getElementById('regMsg').innerHTML = `<div class="error-bar">${escapeHtml(err.message)}</div>`;
      }
    };
  }
}

function reorderItems(items) {
  if (!Array.isArray(items)) return;
  for (const it of items) addToCart(it.productId, it.quantity);
}

// Track Order Form
document.getElementById('trackOrderForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const out = document.getElementById('trackResult');
  try {
    const orderId = document.getElementById('trackOrderId').value.trim();
    const phone = document.getElementById('trackPhone').value.trim();
    const data = await API.get(`/api/orders/track?orderId=${encodeURIComponent(orderId)}&phone=${encodeURIComponent(phone)}`);
    const o = data.order;
    out.innerHTML = `
      <div class="glass-panel">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.5rem">
          <h3>Order ${escapeHtml(o.order_id)} — ${escapeHtml(o.order_status)}</h3>
          <strong>Grand Total: ${formatInr(o.grand_total)}</strong>
        </div>
        <p style="font-size:0.9rem;margin:0.4rem 0">${escapeHtml(o.items_summary)}</p>
        <p style="font-size:0.86rem;color:var(--muted)">Payment: ${escapeHtml(o.payment_method)} (${escapeHtml(o.payment_status)})</p>
        <div class="timeline">
          ${data.history
            .map(
              (h) => `<div class="timeline-item"><strong>${escapeHtml(h.status)}</strong><span>${new Date(h.created_at).toLocaleString('en-IN')} • ${escapeHtml(h.note)}</span></div>`
            )
            .join('')}
        </div>
      </div>
    `;
  } catch (err) {
    out.innerHTML = `<div class="error-bar">${escapeHtml(err.message)}</div>`;
  }
});

// Init App
async function init() {
  updateCartBadge();

  document.getElementById('mobileMenuBtn').onclick = () => {
    document.getElementById('navLinks').classList.toggle('open');
  };
  document.getElementById('openCartBtn').onclick = openCartDrawer;
  document.getElementById('closeCartBtn').onclick = closeCartDrawer;
  document.getElementById('proceedCheckoutBtn').onclick = () => {
    closeCartDrawer();
    openCheckoutModal();
  };
  document.getElementById('closeProductModal').onclick = () => {
    document.getElementById('productModalBackdrop').classList.remove('open');
  };
  document.getElementById('closeCheckoutModal').onclick = () => {
    document.getElementById('checkoutModalBackdrop').classList.remove('open');
  };
  document.getElementById('searchInput').addEventListener('input', renderProducts);
  document.getElementById('sortSelect').addEventListener('change', renderProducts);
  document.getElementById('generatePlanBtn').addEventListener('click', generateBasketPlan);

  document.querySelectorAll('[data-highlight]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-highlight]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.highlightTab = btn.dataset.highlight;
      renderHighlights();
    });
  });

  try {
    const [cfg, prodData, revData] = await Promise.all([
      API.get('/api/public/config'),
      API.get('/api/public/products'),
      API.get('/api/public/reviews')
    ]);
    state.config = cfg;
    state.products = prodData.products || [];

    const lastSynced = prodData.lastSyncedAt
      ? `Last synced: ${new Date(prodData.lastSyncedAt).toLocaleString('en-IN')}`
      : 'Awaiting initial Google Sheet sync';
    document.getElementById('syncStatusText').textContent = lastSynced;
    document.getElementById('catalogueUpdatedSub').textContent = `Live Fruit Price Sheet • ${lastSynced}`;

    if (prodData.syncStatus === 'error') {
      const n = document.getElementById('catalogueNotice');
      n.style.display = 'block';
      n.textContent = `Showing last successfully synced catalogue (${lastSynced}). Live sheet sync is temporarily unavailable.`;
    }

    renderHighlights();
    renderCategories();
    renderProducts();
    populateCompareSelects();

    const revGrid = document.getElementById('reviewsGrid');
    revGrid.innerHTML = revData.reviews.length
      ? revData.reviews
          .map(
            (r) => `<div class="glass-panel">
              <div style="color:var(--gold-500);margin-bottom:0.35rem">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</div>
              <p style="font-size:0.92rem;margin-bottom:0.5rem">“${escapeHtml(r.comment)}”</p>
              <strong style="font-size:0.84rem">— ${escapeHtml(r.customer_name)}</strong>
            </div>`
          )
          .join('')
      : '<p style="color:var(--muted)">No verified customer reviews yet. Signed-in customers can submit reviews after ordering.</p>';
  } catch (err) {
    document.getElementById('syncStatusText').textContent = `Unable to reach server: ${err.message}`;
  }

  loadCustomerAccount();
}

init();