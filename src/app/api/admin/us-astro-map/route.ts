import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { readAdminAccess, withAdminAccess } from "@/lib/admin-access";
import { ASTRO_MAP_BUCKET, validOrderId } from "@/lib/astro-map/catalog";
import { database, json, limitedJson } from "@/lib/astro-map/server";
import { getOrder, reconcileOrder } from "@/lib/astro-map/payments";
import { invoicePdf, reconcileDelivery } from "@/lib/astro-map/delivery";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
function date(value: string | null, fallback: string) {
  const v = value || fallback;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v
    ? v
    : fallback;
}
async function handleGET(request: NextRequest) {
  const db = database(),
    id = request.nextUrl.searchParams.get("order"),
    download = request.nextUrl.searchParams.get("download");
  if (id) {
    if (!validOrderId(id)) return json({ error: "Invalid order" }, 400);
    const order = await getOrder(id);
    if (!order) return json({ error: "Order not found" }, 404);
    if (download === "invoice") {
      const pdf = await invoicePdf(id);
      return new NextResponse(new Uint8Array(pdf.buffer), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${pdf.filename}"`,
          "Cache-Control": "private, no-store",
        },
      });
    }
    const [asset, invoice, deliveries, generation] = await Promise.all([
      db
        .from("us_astro_map_assets")
        .select("*")
        .eq("order_id", id)
        .maybeSingle(),
      db
        .from("us_astro_map_invoices")
        .select("number,issued_at,snapshot")
        .eq("order_id", id)
        .maybeSingle(),
      db
        .from("us_astro_map_deliveries")
        .select(
          "id,kind,status,scheduled_at,submitted_at,provider_message_id,delivered_at,last_error",
        )
        .eq("order_id", id),
      db
        .from("us_astro_map_report_jobs")
        .select("status,stage,attempts,last_error,updated_at,next_attempt_at")
        .eq("order_id", id)
        .maybeSingle(),
    ]);
    if (asset.error || invoice.error || deliveries.error || generation.error)
      throw new Error("Order details unavailable");
    if (download === "report") {
      if (!asset.data)
        return json({ error: "The report is still being generated" }, 404);
      const signed = await db.storage
        .from(ASTRO_MAP_BUCKET)
        .createSignedUrl(asset.data.storage_path, 300);
      if (signed.error) throw new Error("Preview unavailable");
      return json({ url: signed.data.signedUrl });
    }
    return json({
      order,
      asset: asset.data
        ? {
            size_bytes: asset.data.size_bytes,
            uploaded_at: asset.data.uploaded_at,
            sha256: asset.data.sha256,
          }
        : null,
      invoice: invoice.data,
      deliveries: deliveries.data,
      generation: generation.data,
    });
  }
  const today = new Date().toISOString().slice(0, 10),
    start = date(
      request.nextUrl.searchParams.get("start"),
      new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10),
    ),
    end = date(request.nextUrl.searchParams.get("end"), today);
  if (end < start || (Date.parse(end) - Date.parse(start)) / 86400000 > 92)
    return json({ error: "Select a date range of up to 93 days." }, 400);
  if (request.nextUrl.searchParams.get("view") === "orders") {
    const page = Math.max(
        0,
        Math.min(
          10000,
          Math.floor(Number(request.nextUrl.searchParams.get("page")) || 0),
        ),
      ),
      search = (request.nextUrl.searchParams.get("search") || "")
        .replace(/[^\p{L}\p{N} @._+-]/gu, "")
        .slice(0, 100),
      status = request.nextUrl.searchParams.get("status");
    let query = db
      .from("us_astro_map_orders")
      .select(
        "id,customer_name,customer_email,amount_cents,payment_status,review_status,paid_at,created_at,delivery_due_at,refunded_cents,us_astro_map_report_jobs(status,stage,last_error)",
        { count: "exact" },
      )
      .eq("environment", "production")
      .eq("payment_mode", "live")
      .gte("created_at", start + "T00:00:00Z")
      .lt("created_at", new Date(Date.parse(end) + 86400000).toISOString());
    if (search)
      query = query.or(
        `id.ilike.%${search}%,customer_name.ilike.%${search}%,customer_email.ilike.%${search}%`,
      );
    if (["created", "pending", "paid", "failed"].includes(status || ""))
      query = query.eq("payment_status", status!);
    const orders = await query
      .order("created_at", { ascending: false })
      .order("id")
      .range(page * 25, page * 25 + 24);
    if (orders.error) throw new Error("Orders unavailable");
    return json({ orders: orders.data, total: orders.count, page });
  }
  const report = await db.rpc("us_astro_map_dashboard", {
    p_start: start,
    p_end: end,
  });
  if (report.error) throw new Error("Dashboard unavailable");
  return json(report.data);
}
async function handlePOST(request: NextRequest) {
  const actor = (await readAdminAccess(request))!;
  const db = database();
  if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
    if (Number(request.headers.get("content-length")) > 3 * 1024 * 1024 + 20000)
      return json({ error: "PDF must be smaller than 3 MiB." }, 413);
    const form = await request.formData(),
      id = form.get("order"),
      file = form.get("file");
    if (
      !validOrderId(id) ||
      !(file instanceof File) ||
      file.size > 3 * 1024 * 1024 ||
      file.size < 5
    )
      return json({ error: "Choose a PDF under 3 MiB." }, 400);
    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.toString("ascii", 0, 5) !== "%PDF-")
      return json({ error: "The uploaded file must be a PDF." }, 400);
    const order = await getOrder(id);
    if (
      !order ||
      order.payment_status !== "paid" ||
      order.review_status !== "pending" ||
      order.refunded_cents > 0
    )
      return json(
        { error: "Only paid orders awaiting review accept uploads." },
        409,
      );
    const path = `${id}/${crypto.randomUUID()}.pdf`,
      sha = crypto.createHash("sha256").update(buffer).digest("hex");
    const upload = await db.storage
      .from(ASTRO_MAP_BUCKET)
      .upload(path, buffer, { contentType: "application/pdf", upsert: false });
    if (upload.error) throw new Error("Upload failed");
    const registered = await db.rpc("register_us_astro_map_asset", {
      p_order: id,
      p_path: path,
      p_sha: sha,
      p_size: buffer.length,
      p_actor: actor.id,
    });
    if (registered.error) {
      await db.storage.from(ASTRO_MAP_BUCKET).remove([path]);
      return json(
        { error: "This order changed. Reload it before uploading." },
        409,
      );
    }
    return json({ ok: true });
  }
  const body = await limitedJson(request);
  if (body.action === "costs") {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(body.day || "") ||
      !["adSpend", "fulfillment"].every(
        (k) =>
          Number.isSafeInteger(body[k]) && body[k] >= 0 && body[k] <= 100000000,
      )
    )
      return json({ error: "Enter a date and nonnegative USD costs." }, 400);
    const result = await db.from("us_astro_map_costs").upsert({
      day: body.day,
      ad_spend_cents: body.adSpend,
      fulfillment_cents: body.fulfillment,
      note: String(body.note || "").slice(0, 1000),
      updated_by: actor.id,
      updated_at: new Date().toISOString(),
    });
    if (result.error) throw new Error("Unable to save costs");
    const audit = await db.from("us_astro_map_audit").insert({
      actor: actor.id,
      action: "costs",
      detail: {
        day: body.day,
        adSpend: body.adSpend,
        fulfillment: body.fulfillment,
      },
    });
    if (audit.error) throw new Error("Audit unavailable");
    return json({ ok: true });
  }
  if (!validOrderId(body.order)) return json({ error: "Invalid order" }, 400);
  if (body.action === "retry-generation") {
    const result = await db.rpc("retry_us_astro_map_report", {
      p_order: body.order,
      p_actor: actor.id,
    });
    if (result.error)
      return json(
        {
          error:
            "Only failed generation jobs on eligible paid orders can be retried.",
        },
        409,
      );
  } else if (body.action === "approve") {
    const result = await db.rpc("approve_us_astro_map_order", {
      p_order: body.order,
      p_actor: actor.id,
      p_note: String(body.note || "").slice(0, 2000),
    });
    if (result.error)
      return json(
        {
          error: "A paid, nonrefunded order and an uploaded PDF are required.",
        },
        409,
      );
  } else if (body.action === "reconcile") {
    const order = await getOrder(body.order);
    if (!order) return json({ error: "Order not found" }, 404);
    await reconcileOrder(order);
  } else if (body.action === "email-status" || body.action === "retry-email") {
    const result = await db
      .from("us_astro_map_deliveries")
      .select("*")
      .eq("id", body.delivery)
      .eq("order_id", body.order)
      .single();
    if (result.error || !result.data)
      return json({ error: "Delivery not found" }, 404);
    if (body.action === "email-status") await reconcileDelivery(result.data);
    else {
      // A human must check provider history before retrying an ambiguous or failed send.
      if (
        body.confirmedNotSent !== true ||
        !["failed", "needs_review"].includes(result.data.status)
      )
        return json(
          {
            error:
              "Confirm in Brevo that this message was not sent before retrying.",
          },
          409,
        );
      const order = await getOrder(body.order);
      if (!order || order.payment_status !== "paid" || order.refunded_cents > 0)
        return json(
          { error: "Refunded or unpaid orders cannot be sent." },
          409,
        );
      const retry = await db
        .from("us_astro_map_deliveries")
        .update({
          status: "queued",
          provider_message_id: null,
          submitted_at: null,
          lease_id: null,
          lease_until: null,
          last_error: null,
          scheduled_at: new Date().toISOString(),
        })
        .eq("id", result.data.id)
        .eq("status", result.data.status);
      if (retry.error) throw new Error("Unable to retry delivery");
      const audit = await db.from("us_astro_map_audit").insert({
        actor: actor.id,
        action: "retry_email",
        order_id: body.order,
        detail: { delivery: body.delivery, confirmedNotSent: true },
      });
      if (audit.error) throw new Error("Audit unavailable");
    }
  } else return json({ error: "Unknown action" }, 400);
  return json({ ok: true });
}
export const GET = withAdminAccess(handleGET, "us-astro-map");
export const POST = withAdminAccess(handlePOST, "us-astro-map");
