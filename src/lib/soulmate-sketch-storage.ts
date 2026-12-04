import { createHash } from "node:crypto";
import { getSupabaseAdmin } from "./supabase-admin";
import { downloadImage } from "./soulmate-fulfillment";
import { isPrivateSketchImage, sketchImageReference } from "./sketch-image";

/** Persist before completing the report: provider download links are temporary. */
export async function persistSoulmateSketchImage(source: string, userId: string, jobId: string | null) {
  if (isPrivateSketchImage(source)) return source;
  const asset = await downloadImage(source);
  const name = createHash("sha256").update(jobId || source).digest("hex");
  const path = `recovered_sketches/${userId}/provider-${name}.${asset.extension}`;
  const reference = sketchImageReference(path, userId);
  const bucket = getSupabaseAdmin().storage.from("palm-images");
  const { error } = await bucket.upload(path, asset.buffer, { contentType: asset.contentType, upsert: false });
  if (error) {
    if (!/already exists|duplicate/i.test(error.message)) throw new Error("Unable to store sketch image");
    // Another poll may have uploaded the same immutable job result. Verify it exists.
    const saved = await bucket.download(path);
    if (saved.error || !saved.data?.size) throw new Error("Unable to verify stored sketch image");
  }
  return reference;
}
