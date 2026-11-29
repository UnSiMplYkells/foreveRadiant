import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

function timingSafeEqualStr(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

async function resolveSecret(name: string): Promise<string> {
  const envVal = (Deno.env.get(name) || "").trim();
  if (envVal) return envVal;

  const { data } = await supabase.rpc("get_internal_secret", { p_name: name });
  return data ? String(data).trim() : "";
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "content-type, verif-hash",
      },
    });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const rawBody = await req.text();
    let body: any;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    const flwSig = req.headers.get("verif-hash");

    // 1. Fail-closed Flutterwave webhook signature verification
    const flwHash = await resolveSecret("FLUTTERWAVE_SECRET_HASH");
    if (!flwHash) return jsonResponse({ error: "Flutterwave webhook secret hash not configured" }, 500);
    if (!flwSig || !timingSafeEqualStr(flwSig, flwHash)) {
      return jsonResponse({ error: "Invalid Flutterwave secret hash" }, 401);
    }

    const provider = "flutterwave";
    const eventType = body?.event || "charge.completed";
    const flwTransactionId = String(body?.data?.id || "");
    const idempotencyKey = `flw_${flwTransactionId || body?.data?.tx_ref || ""}`;
    const rawTxRef: string = body?.data?.tx_ref ?? "";
    const metaOrderId: string = body?.data?.meta?.order_id ?? body?.data?.customer?.meta?.order_id ?? "";
    const orderId = metaOrderId || rawTxRef.replace(/-\d+$/, "");
    const isSuccess = body?.data?.status === "successful";
    let paidAmount = Number(body?.data?.amount || 0);
    let paidCurrency = String(body?.data?.currency || "NGN").toUpperCase();

    if (!flwTransactionId && !rawTxRef) {
      return jsonResponse({ error: "Missing event identifier for idempotency" }, 400);
    }

    if (!isSuccess) {
      return jsonResponse({
        received: true,
        ignored: true,
        message: `Event ${eventType} is not a successful charge`,
      });
    }

    if (!orderId) {
      return jsonResponse({ error: "Missing order identifier in webhook payload" }, 400);
    }

    // 2. Verify order exists and paid amount/currency match authoritative order total
    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select("id, order_id, total_price")
      .eq("order_id", orderId)
      .maybeSingle();

    if (orderError || !order) {
      return jsonResponse({ error: `Order not found: ${orderId}` }, 404);
    }

    // Re-verify Flutterwave charge against API when FLUTTERWAVE_SECRET_KEY is present
    if (provider === "flutterwave" && flwTransactionId) {
      const flwSecretKey = await resolveSecret("FLUTTERWAVE_SECRET_KEY");
      if (flwSecretKey) {
        const verifyRes = await fetch(
          `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(flwTransactionId)}/verify`,
          { headers: { Authorization: `Bearer ${flwSecretKey}` } }
        );
        const verifyBody = await verifyRes.json();
        if (!verifyRes.ok || verifyBody?.data?.status !== "successful") {
          return jsonResponse({ error: "Flutterwave transaction API verification failed" }, 400);
        }
        paidAmount = Number(verifyBody?.data?.amount || paidAmount);
        paidCurrency = String(verifyBody?.data?.currency || paidCurrency).toUpperCase();
      }
    }

    if (paidCurrency !== "NGN" || paidAmount + 0.01 < Number(order.total_price || 0)) {
      return jsonResponse(
        {
          error: `Payment mismatch: received ${paidCurrency} ${paidAmount}, expected NGN ${order.total_price}`,
        },
        400
      );
    }

    // 3. Fetch items for atomic inventory deduction
    let orderItemsPayload: { product_id: number; quantity: number }[] = [];
    const { data: items, error: itemsError } = await supabase
      .from("order_items")
      .select("product_id, product_quantity")
      .eq("order_id", order.order_id);

    if (!itemsError && items && items.length > 0) {
      orderItemsPayload = items
        .filter((i: any) => i.product_id != null)
        .map((i: any) => ({
          product_id: Number(i.product_id),
          quantity: Number(i.product_quantity),
        }));
    }

    // 4. Atomic Execution via RPC
    const { data: rpcResult, error: rpcError } = await supabase.rpc("handle_payment_webhook", {
      p_idempotency_key: idempotencyKey,
      p_provider: provider,
      p_event_type: eventType,
      p_order_id: order.order_id,
      p_payload: body,
      p_items: orderItemsPayload,
    });

    if (rpcError) {
      console.error("RPC Error in handle_payment_webhook:", rpcError);
      return jsonResponse({ error: rpcError.message }, 500);
    }

    if (rpcResult?.duplicate) {
      return jsonResponse({
        received: true,
        duplicate: true,
        message: "Idempotency key matched. Event was already processed.",
      });
    }

    return jsonResponse({
      received: true,
      success: true,
      order_id: order.order_id,
      message: "Order confirmed and inventory decremented atomically.",
    });
  } catch (err: any) {
    console.error("Unhandled webhook error:", err);
    return jsonResponse({ error: err?.message || "Internal server error" }, 500);
  }
});
