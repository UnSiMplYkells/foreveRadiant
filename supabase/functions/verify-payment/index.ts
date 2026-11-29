import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function resolveFlutterwaveSecret(serviceClient: any): Promise<string> {
  const envSecret = (Deno.env.get("FLUTTERWAVE_SECRET_KEY") || "").trim();
  if (envSecret) return envSecret;

  const { data, error } = await serviceClient.rpc("get_internal_secret", {
    p_name: "FLUTTERWAVE_SECRET_KEY",
  });
  if (error || !data) return "";
  return String(data).trim();
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return jsonResponse({ error: "Authentication required" }, 401);
    }

    // 1. Authenticate caller via JWT
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const { data: userData, error: authError } = await userClient.auth.getUser();
    if (authError || !userData?.user) {
      return jsonResponse({ error: "Invalid or expired user session" }, 401);
    }

    const { orderId, transactionId, txRef } = await req.json();
    if (!orderId || !transactionId) {
      return jsonResponse({ error: "Missing orderId or transactionId for verification" }, 400);
    }

    const serviceClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });

    // 2. Fetch order and confirm caller ownership
    const { data: order, error: orderError } = await serviceClient
      .from("orders")
      .select("id, order_id, user_id, total_price, is_paid, inventory_deducted, status")
      .eq("order_id", String(orderId))
      .maybeSingle();

    if (orderError || !order) {
      return jsonResponse({ error: "Order not found" }, 404);
    }

    if (order.user_id !== userData.user.id) {
      return jsonResponse({ error: "Permission denied for this order" }, 403);
    }

    // 3. Fail-closed secret lookup (env first, then encrypted Vault)
    const flwSecretKey = await resolveFlutterwaveSecret(serviceClient);
    if (!flwSecretKey) {
      return jsonResponse(
        { error: "Payment verification secret is not configured on the server." },
        503
      );
    }

    // 4. Authoritative server-to-server Flutterwave transaction verify
    const verifyRes = await fetch(
      `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(String(transactionId))}/verify`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${flwSecretKey}`,
          "Content-Type": "application/json",
        },
      }
    );

    const flwPayload = await verifyRes.json();
    const flwData = flwPayload?.data;

    if (!verifyRes.ok || flwPayload?.status !== "success" || flwData?.status !== "successful") {
      return jsonResponse(
        {
          error: flwPayload?.message || "Payment has not been verified as successful with Flutterwave.",
        },
        402
      );
    }

    // 5. Verify currency, amount, and transaction reference match order strictly
    const paidCurrency = String(flwData.currency || "").toUpperCase();
    const paidAmount = Number(flwData.amount || 0);
    const expectedAmount = Number(order.total_price || 0);

    if (paidCurrency !== "NGN") {
      return jsonResponse({ error: `Unexpected payment currency: ${paidCurrency}` }, 400);
    }

    if (paidAmount + 0.01 < expectedAmount) {
      return jsonResponse(
        { error: `Paid amount (₦${paidAmount}) is less than required order total (₦${expectedAmount}).` },
        400
      );
    }

    const metaOrderId = String(flwData?.meta?.order_id || "");
    const returnedTxRef = String(flwData?.tx_ref || "");
    const refMatches =
      metaOrderId === order.order_id ||
      returnedTxRef.startsWith(order.order_id) ||
      (txRef && returnedTxRef === String(txRef) && String(txRef).startsWith(order.order_id));

    if (!refMatches) {
      return jsonResponse({ error: "Payment transaction reference does not match this order." }, 400);
    }

    // 6. Atomically record payment event, deduct inventory once, and mark order paid
    const { data: items } = await serviceClient
      .from("order_items")
      .select("product_id, product_quantity")
      .eq("order_id", order.order_id);

    const orderItemsPayload = (items || [])
      .filter((i: any) => i.product_id != null)
      .map((i: any) => ({
        product_id: Number(i.product_id),
        quantity: Number(i.product_quantity),
      }));

    const idempotencyKey = `flw_verify_${flwData.id || transactionId}`;
    const { data: rpcResult, error: rpcError } = await serviceClient.rpc("handle_payment_webhook", {
      p_idempotency_key: idempotencyKey,
      p_provider: "flutterwave",
      p_event_type: "charge.verified",
      p_order_id: order.order_id,
      p_payload: flwPayload,
      p_items: orderItemsPayload,
    });

    if (rpcError) {
      console.error("verify-payment RPC error:", rpcError);
      return jsonResponse({ error: rpcError.message }, 500);
    }

    return jsonResponse({
      success: true,
      verified: true,
      order_id: order.order_id,
      duplicate: Boolean(rpcResult?.duplicate),
      message: "Payment verified with Flutterwave and inventory updated.",
    });
  } catch (err: any) {
    console.error("verify-payment unhandled error:", err);
    return jsonResponse({ error: err?.message || "Internal verification error" }, 500);
  }
});
