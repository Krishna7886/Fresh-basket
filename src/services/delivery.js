const env = require('../config/env');
const { getSetting } = require('./googleSheets');

/**
 * Exact delivery fee formula required:
 * Free within 1.5 km.
 * Beyond 1.5 km: ₹10 per additional started kilometre.
 */
function calculateDeliveryFee(distanceKm, deliveryMethod) {
  if (deliveryMethod === 'pickup') {
    return { distanceKm: 0, chargeableKm: 0, deliveryCharge: 0 };
  }
  const safeDist = Math.max(0, Number(distanceKm) || 0);
  const chargeableKm = Math.ceil(Math.max(0, safeDist - 1.5));
  const deliveryCharge = chargeableKm * 10;
  return {
    distanceKm: Number(safeDist.toFixed(2)),
    chargeableKm,
    deliveryCharge
  };
}

function haversineEstimateKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function getShopCoordinates() {
  const stored = await getSetting('shop_location');
  if (stored && Number.isFinite(Number(stored.lat)) && Number.isFinite(Number(stored.lng))) {
    return { lat: Number(stored.lat), lng: Number(stored.lng), address: stored.address || env.shopAddress };
  }
  if (Number.isFinite(env.shopLat) && Number.isFinite(env.shopLng)) {
    return { lat: env.shopLat, lng: env.shopLng, address: env.shopAddress };
  }
  return null;
}

/**
 * Computes road driving distance using Google Maps Routes API.
 * If Google Maps Routes API fails or is unconfigured, clearly flags isEstimate=true
 * so straight-line distance is NEVER misrepresented as road distance.
 */
async function computeRoadDistance({ customerLat, customerLng, deliveryAddress, deliveryMethod }) {
  if (deliveryMethod === 'pickup') {
    return {
      distanceKm: 0,
      chargeableKm: 0,
      deliveryCharge: 0,
      isEstimate: false,
      source: 'pickup'
    };
  }

  const shop = await getShopCoordinates();
  if (!shop) {
    return {
      distanceKm: 0,
      chargeableKm: 0,
      deliveryCharge: 0,
      isEstimate: true,
      source: 'shop_coordinates_unconfigured',
      note: 'Shop coordinates not configured yet. Admin confirmation required for delivery fee.'
    };
  }

  // Prefer Google Maps Routes API (driving distance)
  if (env.googleMapsApiKey && (Number.isFinite(customerLat) && Number.isFinite(customerLng) || deliveryAddress)) {
    try {
      const destination =
        Number.isFinite(customerLat) && Number.isFinite(customerLng)
          ? { location: { latLng: { latitude: customerLat, longitude: customerLng } } }
          : { address: deliveryAddress };

      const response = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': env.googleMapsApiKey,
          'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration'
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: shop.lat, longitude: shop.lng } } },
          destination,
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_UNAWARE'
        })
      });

      if (response.ok) {
        const data = await response.json();
        const meters = data?.routes?.[0]?.distanceMeters;
        if (Number.isFinite(meters)) {
          const distanceKm = meters / 1000;
          const fee = calculateDeliveryFee(distanceKm, 'delivery');
          return {
            ...fee,
            isEstimate: false,
            source: 'google_routes_api'
          };
        }
      }
    } catch (err) {
      console.warn('[Routes API Fallback]', err.message);
    }
  }

  // Fallback only if coordinates exist — clearly marked as estimate
  if (Number.isFinite(customerLat) && Number.isFinite(customerLng)) {
    const straightKm = haversineEstimateKm(shop.lat, shop.lng, customerLat, customerLng);
    const fee = calculateDeliveryFee(straightKm, 'delivery');
    return {
      ...fee,
      isEstimate: true,
      source: 'straight_line_estimate',
      note: 'Estimated distance (road route lookup unavailable). Subject to admin confirmation.'
    };
  }

  return {
    distanceKm: 0,
    chargeableKm: 0,
    deliveryCharge: 0,
    isEstimate: true,
    source: 'manual_pending',
    note: 'Delivery fee will be confirmed by the shop based on your delivery address.'
  };
}

module.exports = {
  calculateDeliveryFee,
  computeRoadDistance,
  getShopCoordinates
};
