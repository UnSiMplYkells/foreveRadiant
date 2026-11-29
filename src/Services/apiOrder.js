import supabase from "./supabase";

export async function createVerifiedOrder({
  cartItemIds,
  shippingAddress,
  zipCode,
  contact,
  promoCode = null,
}) {
  const { data, error } = await supabase.rpc("create_verified_order", {
    p_cart_item_ids: (cartItemIds || []).map(Number),
    p_shipping_address: shippingAddress,
    p_zip_code: zipCode || "",
    p_contact: contact,
    p_promo_code: promoCode || null,
  });

  if (error) {
    console.error("Error creating verified order:", error.message);
    throw new Error(error.message);
  }

  return data;
}

export async function fetchOrderItems(userId) {
  if (!userId) return [];

  const { data: fetchedOrderItems, error } = await supabase
    .from("orders")
    .select("*, order_items(*)")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching orders:", error);
    return [];
  }
  return fetchedOrderItems;
}

/**
 * Fetch all orders across the entire store (Admin only)
 */
export async function fetchAllOrders() {
  const { data, error } = await supabase
    .from("orders")
    .select("*, order_items(*)")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching all orders:", error);
    throw new Error(error.message);
  }
  return data || [];
}

export async function updateOrderStatus(orderId, newStatus) {
  // Business Guardrail Check: Never fulfill an order if payment is not confirmed
  if (newStatus === "shipped" || newStatus === "delivered" || newStatus === "processing") {
    let checkQuery = supabase.from("orders").select("id, order_id, is_paid, payment_status, status");
    if (typeof orderId === "number" || (!isNaN(orderId) && !String(orderId).includes("-"))) {
      checkQuery = checkQuery.eq("id", Number(orderId));
    } else {
      checkQuery = checkQuery.eq("order_id", orderId);
    }
    const { data: orderRecord, error: checkError } = await checkQuery.maybeSingle();
    if (!checkError && orderRecord) {
      const isPaid =
        orderRecord.is_paid === true ||
        String(orderRecord.payment_status).toLowerCase() === "paid" ||
        String(orderRecord.status).toLowerCase() === "paid";
      if (!isPaid && (newStatus === "shipped" || newStatus === "delivered")) {
        throw new Error(
          `Action Blocked: Order #${orderRecord.order_id || orderId} is marked UNPAID. You cannot ship or fulfill an order until payment is verified.`
        );
      }
    }
  }

  let query = supabase.from("orders").update({ status: newStatus });
  if (typeof orderId === "number" || (!isNaN(orderId) && !String(orderId).includes("-"))) {
    query = query.eq("id", Number(orderId));
  } else {
    query = query.eq("order_id", orderId);
  }

  const { data, error } = await query.select();

  if (error) {
    console.error("Error updating status:", error.message);
    throw new Error(error.message);
  }

  return data?.[0] || data;
}

/**
 * Admin action: Verify and record payment for an order via atomic RPC
 * Transitions an unpaid order to paid, deducts item inventory once, and sets status to 'processing'
 */
export async function confirmOrderPayment(orderId, paymentMethod = "manual_bank_transfer") {
  const { data, error } = await supabase.rpc("admin_confirm_order_payment", {
    p_order_id: String(orderId),
    p_payment_method: paymentMethod,
  });

  if (error) {
    console.error("Error confirming payment:", error.message);
    throw new Error(error.message);
  }

  return data;
}

/**
 * Verify a Flutterwave transaction server-side via Edge Function and update inventory/order
 * @param {{ orderId: string, transactionId: string | number, txRef?: string }} params
 */
export async function verifyPaymentWithServer({ orderId, transactionId, txRef }) {
  const { data, error } = await supabase.functions.invoke("verify-payment", {
    body: { orderId, transactionId, txRef },
  });

  if (error) {
    let message = error.message || "Payment verification failed";
    try {
      if (error.context && typeof error.context.json === "function") {
        const errBody = await error.context.json();
        if (errBody?.error) message = errBody.error;
      }
    } catch {
      // Keep default invocation error message
    }
    throw new Error(message);
  }

  if (!data?.verified) {
    throw new Error(data?.error || "Payment could not be verified with Flutterwave.");
  }

  return data;
}
