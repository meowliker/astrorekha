import { acquisitionTouch } from "@/lib/admin-acquisition";
import { mapChannel } from "@/lib/astro-map/admin-tracking";
import {
  ASTRO_MAP_ADMIN_START,
  istDay,
  businessDay,
  shiftDay,
  type MapDaily,
} from "@/lib/astro-map/admin-metrics";
import { readMapSpend, syncMapSpend } from "@/lib/astro-map/admin-reporting";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { readAdminAccess, withAdminAccess } from "@/lib/admin-access";
import { ASTRO_MAP_BUCKET, validOrderId } from "@/lib/astro-map/catalog";
import { database, json, limitedJson } from "@/lib/astro-map/server";
import { getOrder, reconcileOrder } from "@/lib/astro-map/payments";
import { ASTRO_MAP_REPORT_ATTACHMENTS, attachmentsForPlan } from "@/lib/astro-map/report-delivery-template";
import { invoicePdf, reconcileDelivery } from "@/lib/astro-map/delivery";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
function date(value: string | null, fallback: string) {
  const v = value || fallback;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    Number.isFinite(Date.parse(v + "T00:00:00Z")) &&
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
    const [asset, invoice, deliveries, generation, files] = await Promise.all([
      db.from("us_astro_map_assets").select("*").eq("order_id", id).maybeSingle(),
      db.from("us_astro_map_invoices").select("number,issued_at,snapshot").eq("order_id", id).maybeSingle(),
      db
        .from("us_astro_map_deliveries")
        .select("id,kind,status,scheduled_at,submitted_at,provider_message_id,delivered_at,last_error")
        .eq("order_id", id),
      db
        .from("us_astro_map_report_jobs")
        .select("status,stage,attempts,last_error,updated_at,next_attempt_at")
        .eq("order_id", id)
        .maybeSingle(),
      db.from("us_astro_map_report_files").select("*").eq("order_id", id),
    ]);
    if (asset.error || invoice.error || deliveries.error || generation.error || files.error)
      throw new Error("Order details unavailable");
    if (download === "report") {
      const report = files.data?.find(
        (f) => f.kind === (request.nextUrl.searchParams.get("kind") || "astrocartography"),
      );
      if (!report) return json({ error: "The report is still being generated" }, 404);
      const signed = await db.storage.from(ASTRO_MAP_BUCKET).createSignedUrl(report.storage_path, 300);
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
      files: (files.data || []).map(({ kind, size_bytes, uploaded_at }) => ({
        kind,
        size_bytes,
        uploaded_at,
      })),
      invoice: invoice.data,
      deliveries: deliveries.data,
      generation: generation.data,
    });
  }
  const today = istDay(),
    start = date(request.nextUrl.searchParams.get("start"), ASTRO_MAP_ADMIN_START),
    end = date(request.nextUrl.searchParams.get("end"), today);
  if (end < start || (Date.parse(end) - Date.parse(start)) / 86400000 > 365)
    return json({ error: "Select a date range of up to 366 days." }, 400);
  if (
    request.nextUrl.searchParams.get("view") === "orders" ||
    request.nextUrl.searchParams.get("view") === "reports"
  ) {
    const page = Math.max(
        0,
        Math.min(10000, Math.floor(Number(request.nextUrl.searchParams.get("page")) || 0)),
      ),
      search = (request.nextUrl.searchParams.get("search") || "")
        .replace(/[^\p{L}\p{N} @._+-]/gu, "")
        .slice(0, 100),
      status = request.nextUrl.searchParams.get("status");
    const paidOnly = request.nextUrl.searchParams.get("view") === "reports" || status === "paid";
    const dateField = paidOnly ? "paid_at" : "created_at";
    let query = db
      .from("us_astro_map_orders")
      .select(
        "id,plan_id,environment,payment_mode,attribution,report_bundle_approved_at,customer_name,customer_email,amount_cents,payment_status,review_status,paid_at,created_at,delivery_due_at,refunded_cents,birth_details_required,birth_details_confirmed_at,birth_details",
        { count: "exact" },
      )
      .eq("environment", "production")
      .gte(dateField, start + "T00:00:00+05:30")
      .lt(dateField, shiftDay(end, 1) + "T00:00:00+05:30");
    const mode = request.nextUrl.searchParams.get("mode");
    if (mode !== "all") query = query.eq("payment_mode", mode === "test" ? "test" : "live");
    if (paidOnly) query = query.eq("payment_status", "paid");
    if (search)
      query = query.or(
        `id.ilike.%${search}%,customer_name.ilike.%${search}%,customer_email.ilike.%${search}%,birth_details->>fullName.ilike.%${search}%`,
      );
    if (!paidOnly && ["created", "pending", "failed"].includes(status || ""))
      query = query.eq("payment_status", status!);
    const orders = await query
      .order(dateField, { ascending: false })
      .order("id")
      .range(page * 25, page * 25 + 24);
    if (orders.error) throw new Error("Orders unavailable");
    const ids = orders.data.map((order) => order.id);
    if (!ids.length) return json({ orders: [], total: orders.count, page });
    // Fetch only this page's fulfillment records, without relying on inferred joins across schema views.
    const [jobs, deliveries, files] = await Promise.all([
      db.from("us_astro_map_report_jobs").select("order_id,status,stage,last_error").in("order_id", ids),
      db
        .from("us_astro_map_deliveries")
        .select("order_id,kind,status,scheduled_at,submitted_at,delivered_at,last_error")
        .in("order_id", ids),
      db.from("us_astro_map_report_files").select("order_id,kind,size_bytes,uploaded_at").in("order_id", ids),
    ]);
    if (jobs.error || deliveries.error || files.error) throw new Error("Delivery details unavailable");
    return json({
      orders: orders.data.map(({ attribution, ...order }) => ({
        ...order,
        ad_source: order.payment_mode === "test" ? "test" : mapChannel(acquisitionTouch({ attribution })),
        us_astro_map_report_jobs: jobs.data.find((job) => job.order_id === order.id) ?? null,
        us_astro_map_deliveries: deliveries.data.filter((item) => item.order_id === order.id),
        us_astro_map_report_files: files.data.filter((file) => file.order_id === order.id),
      })),
      total: orders.count,
      page,
    });
  }
  const dayMode =
    request.nextUrl.searchParams.get("dayMode") === "calendar_ist" ? "calendar_ist" : "business_1130_ist";
  const report = await db.rpc("us_astro_map_admin_dashboard", {
    p_start: start,
    p_end: end,
    p_business: request.nextUrl.searchParams.get("view") === "profit" && dayMode === "business_1130_ist",
  });
  if (report.error) throw new Error("Dashboard unavailable");
  if (request.nextUrl.searchParams.get("view") === "profit") {
    const daily: MapDaily[] = report.data.daily;
    try {
      return json({ ...report.data, ...(await readMapSpend(db, daily, start, end, dayMode)) });
    } catch {
      // Never fall back to business-day costs or a previous campaign selection.
      console.warn("[us-astro-map] Saved spend unavailable", { start, end, dayMode });
      return json({
        ...report.data,
        spendUnavailable: true,
        daily: daily.map((row) => ({ ...row, ad_spend: null, profit: null })),
      });
    }
  }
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
      file = form.get("file"),
      kind = form.get("kind");
    if (
      !validOrderId(id) ||
      !ASTRO_MAP_REPORT_ATTACHMENTS.some((r) => r.kind === kind) ||
      !(file instanceof File) ||
      file.size > 3 * 1024 * 1024 ||
      file.size < 100
    )
      return json({ error: "Choose a PDF under 3 MiB." }, 400);
    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.toString("ascii", 0, 5) !== "%PDF-" || !buffer.subarray(-1024).includes(Buffer.from("%%EOF")))
      return json({ error: "The uploaded file must be a PDF." }, 400);
    const order = await getOrder(id);
    if (
      !order ||
      order.payment_status !== "paid" ||
      !!order.report_bundle_approved_at ||
      order.refunded_cents > 0
    )
      return json({ error: "Only paid orders awaiting review accept uploads." }, 409);
    if (!attachmentsForPlan(order.plan_id).some(r => r.kind === kind))
      return json({ error: "This report is outside the purchased package." }, 400);
    const path = `${id}/${crypto.randomUUID()}.pdf`,
      sha = crypto.createHash("sha256").update(buffer).digest("hex");
    const upload = await db.storage
      .from(ASTRO_MAP_BUCKET)
      .upload(path, buffer, { contentType: "application/pdf", upsert: false });
    if (upload.error) throw new Error("Upload failed");
    const registered = await db.rpc("register_us_astro_map_report_file", {
      p_kind: kind,
      p_order: id,
      p_path: path,
      p_sha: sha,
      p_size: buffer.length,
      p_actor: actor.id,
    });
    if (registered.error) {
      await db.storage.from(ASTRO_MAP_BUCKET).remove([path]);
      return json({ error: "This order changed. Reload it before uploading." }, 409);
    }
    return json({ ok: true });
  }
  const body = await limitedJson(request);
  if (body.action === "sync-spend") {
    const dayMode = body.dayMode === "calendar_ist" ? "calendar_ist" : "business_1130_ist";
    const end = date(body.end, dayMode === "calendar_ist" ? istDay() : businessDay()),
      start = date(body.start, shiftDay(end, -1));
    try {
      return json(await syncMapSpend(db, start, end, dayMode));
    } catch (e) {
      return json(
        { error: e instanceof Error ? e.message : "Refresh failed; saved figures were kept." },
        503,
      );
    }
  }
  if (body.action === "costs") {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(body.day || "") ||
      !["adSpend", "fulfillment"].every(
        (k) => Number.isSafeInteger(body[k]) && body[k] >= 0 && body[k] <= 100000000,
      )
    )
      return json({ error: "Enter a date and nonnegative USD costs." }, 400);
    const result = await db.rpc("set_us_astro_map_admin_cost", {
      p_day: body.day,
      p_ad: body.adSpend,
      p_fulfillment: body.fulfillment,
      p_note: String(body.note || "").slice(0, 1000),
      p_actor: actor.id,
    });
    if (result.error) throw new Error("Unable to save costs");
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
          error: "Only failed generation jobs on eligible paid orders can be retried.",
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
          error:
            "A paid, nonrefunded order with confirmed details and all purchased PDFs (6 MiB combined) is required.",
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
    if (result.error || !result.data) return json({ error: "Delivery not found" }, 404);
    if (body.action === "email-status") await reconcileDelivery(result.data);
    else {
      // Only preparation failures are retryable. An attempted POST is never requeued.
      if (
        body.confirmedNotSent !== true ||
        result.data.status !== "failed" ||
        result.data.submitted_at !== null ||
        result.data.provider_message_id !== null
      )
        return json(
          {
            error:
              "Only an email that failed before submission can be retried. Reconcile submitted messages with Brevo; they cannot be sent again.",
          },
          409,
        );
      const order = await getOrder(body.order);
      if (!order || order.payment_status !== "paid" || order.refunded_cents > 0)
        return json({ error: "Refunded or unpaid orders cannot be sent." }, 409);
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
        .eq("status", "failed")
        .is("submitted_at", null)
        .is("provider_message_id", null)
        .select("id");
      if (retry.error || retry.data?.length !== 1)
        throw new Error("Delivery changed; reload before retrying");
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
