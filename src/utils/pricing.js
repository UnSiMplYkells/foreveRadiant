/**
 * Compute discounted unit price given a base/variant price and product discount percentage.
 * @param {number|string} rawPrice
 * @param {number|string} discount
 * @returns {number}
 */
export function getDiscountedPrice(rawPrice, discount = 0) {
  const base = Number(rawPrice) || 0;
  const pct = Number(discount) || 0;
  if (pct <= 0) return base;
  return Math.round(base * (1 - pct / 100) * 100) / 100;
}

/**
 * Resolve authoritative base (pre-discount) unit price for a cart item from its product variants.
 * @param {Object} cartItem
 * @returns {number}
 */
export function resolveCartItemBasePrice(cartItem) {
  if (!cartItem) return 0;
  const product = cartItem.products || cartItem;
  const sizeLabel = String(cartItem.size ?? "").trim().toLowerCase();
  const variants = Array.isArray(product?.size) ? product.size : [];

  if (sizeLabel && variants.length > 0) {
    const match = variants.find((v) => {
      const label = String(v?.size ?? v?.volume ?? "").trim().toLowerCase();
      return label === sizeLabel || label === `${sizeLabel}ml` || label === `${sizeLabel}g`;
    });
    const matchedPrice = Number(match?.price);
    if (Number.isFinite(matchedPrice) && matchedPrice > 0) {
      return matchedPrice;
    }
  }

  return Number(product?.price) || 0;
}

/**
 * Format a size variant value cleanly (appends "ml" when numeric unit is omitted).
 * @param {string|number} size
 * @param {string} [fallback=""]
 * @returns {string}
 */
export function formatSizeLabel(size, fallback = "") {
  if (size === null || size === undefined || String(size).trim() === "") return fallback;
  const label = String(size).trim();
  const lower = label.toLowerCase();
  if (lower.endsWith("ml") || lower.endsWith("g")) return label;
  return `${label}ml`;
}

/**
 * Parse product.size JSON/array/string into uniform [{ size, price }] variants.
 * @param {Array|string} rawSize
 * @param {number|string} basePrice
 * @returns {Array<{ size: string, price: number }>}
 */
export function normalizeProductSizes(rawSize, basePrice = 5000) {
  const fallbackPrice = Number(basePrice) || 5000;
  let list = rawSize;
  if (typeof list === "string") {
    try {
      list = JSON.parse(list);
    } catch {
      list = [list];
    }
  }
  if (!Array.isArray(list)) list = list ? [list] : [];

  return list
    .filter((item) => item !== null && item !== undefined && String(item).trim() !== "")
    .map((item) => {
      if (typeof item === "object" && item !== null && (item.size || item.volume)) {
        return {
          size: String(item.size || item.volume).trim(),
          price: Number(item.price) > 0 ? Number(item.price) : fallbackPrice,
        };
      }
      return {
        size: formatSizeLabel(item),
        price: fallbackPrice,
      };
    });
}

/**
 * Format a numeric amount as Nigerian Naira with comma separators.
 * @param {number|string} amount
 * @param {{ decimals?: number }} [options]
 * @returns {string}
 */
export function formatNaira(amount, { decimals } = {}) {
  const num = Number(amount) || 0;
  if (typeof decimals === "number") {
    return `₦${num.toLocaleString("en-NG", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })}`;
  }
  const hasFraction = Math.round(num * 100) % 100 !== 0;
  return `₦${num.toLocaleString("en-NG", {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Determine whether an order record represents a paid/settled order.
 * @param {Object} order
 * @returns {boolean}
 */
export function isOrderPaid(order) {
  if (!order) return false;
  if (order.is_paid === true) return true;
  if (String(order.payment_status || "").toLowerCase() === "paid") return true;
  const status = String(order.status || "").toLowerCase();
  return ["paid", "shipped", "delivered"].includes(status);
}

/**
 * Build a concise, human-readable order reference like FR-20261127-4413.
 * @param {string} orderId
 * @param {string} [createdAt]
 * @returns {string}
 */
export function shortOrderRef(orderId, createdAt) {
  if (!orderId) return "FR-PENDING";
  const date = createdAt ? new Date(createdAt) : new Date();
  const datePart = Number.isNaN(date.getTime())
    ? "00000000"
    : date.toISOString().slice(0, 10).replace(/-/g, "");
  const codePart = String(orderId)
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 4)
    .toUpperCase();
  return `FR-${datePart}-${codePart}`;
}
