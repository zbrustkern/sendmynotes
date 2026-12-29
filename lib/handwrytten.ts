import { postSupplierOrder, orderFingerprint } from "./handwrytten-pacing";
import { createHash, randomUUID } from "node:crypto";
import { readOrderUploadMaster } from "./upload/order-master";
import fs from "fs";
import path from "path";
import { HandwryttenOrderParams, HandwryttenOrderResult } from "./types";
import { getSystemConfig, setSystemConfig } from "./firebase-admin";
import type { FoldedOrientation } from "./handwrytten-text-policy";
import { getSupplierCountry } from "./mailing-destinations";
import { normalizeBodyText, normalizeGreetingText } from "./multi-send/contracts";

const FONT_MAP: Record<string, string> = {
  "1": "Casual David",
  "2": "Charming Chase",
  "3": "Carefree Kate",
  "4": "Executive Adam",
  "5": "Dapper Will",
  "hwDavid": "Casual David",
  "hwChase": "Charming Chase",
  "hwKate": "Carefree Kate",
  "hwAdam": "Executive Adam",
  "hwWill": "Dapper Will",
  "hwCharity": "Chill Charity",
  "hwAnita": "Ambitious Anita",
  "hwSeraphim": "Sweet Seraphim",
  "hwDarleen": "Darlin' Darleen",
  "hwJenna": "Fancy Jenna",
  "hwRuthie": "Loopy Ruthie",
  "hwCaitlin": "Cozy Caitlin",
  "hwMadeline": "Merry Madeline",
  "hwJonathan": "Genuine Jonathan",
  "font-casual": "Casual David",
  "font-calligraphy": "Charming Chase",
  "font-classic": "Executive Adam",
};


export function buildSingleStepOrderPayload(
  params: HandwryttenOrderParams,
  customCardId: string | number,
  isTestMode: boolean
): Record<string, unknown> {
  const recipientCountry = getSupplierCountry(params.recipient.country || "US");
  const senderCountry = getSupplierCountry(params.returnAddress.country || "US");
  if (!recipientCountry || recipientCountry.suspended || !senderCountry || senderCountry.countryCode !== "US") {
    throw new Error("Unsupported recipient or sender country for supplier order.");
  }
  const senderFirstName = (params.returnAddress.firstName || "").trim();
  const senderLastName = (params.returnAddress.lastName || "").trim();
  if (!senderFirstName) throw new Error("Personal sender name is required for supplier order.");
  const normalizedGreeting = normalizeGreetingText(params.printedGreeting);
  const normalizedBody = normalizeBodyText(params.handwrittenMessage);
  const fullMessage = params.exactMessage
    ? normalizedBody
    : [normalizedGreeting, normalizedBody].filter(Boolean).join("\n\n");
  return {
    card_id: customCardId,
    font_label: FONT_MAP[params.fontId || "1"] || "Executive Adam",
    message: fullMessage,
    ...(isTestMode ? { test_mode: 1 } : {}),
    ...(params.scheduledSendDate ? { date_send: params.scheduledSendDate } : {}),
    recipient_first_name: (params.recipient.firstName || "Friend").trim(),
    recipient_last_name: (params.recipient.lastName || "").trim(),
    recipient_address1: params.recipient.street1.trim(),
    recipient_address2: (params.recipient.street2 || "").trim(),
    recipient_city: params.recipient.city.trim(),
    recipient_state: recipientCountry.countryCode === "US" || recipientCountry.countryCode === "CA"
      ? (params.recipient.state || "").trim().toUpperCase()
      : (params.recipient.state || "").trim(),
    recipient_zip: params.recipient.zip.trim(),
    recipient_country_id: recipientCountry.supplierCountryId,
    recipient_country: recipientCountry.supplierCountryName,
    sender_first_name: senderFirstName,
    sender_last_name: senderLastName,
    sender_address1: params.returnAddress.street1.trim(),
    sender_address2: (params.returnAddress.street2 || "").trim(),
    sender_city: params.returnAddress.city.trim(),
    sender_state: params.returnAddress.state.trim().toUpperCase(),
    sender_zip: params.returnAddress.zip.trim(),
    sender_country_id: 1,
    sender_country: "United States",
  };
}

/** Old single-card jobs may use the original portrait override and cache. Each
 * group master is keyed by supplier account, mode, folded format and exact plate. */
export async function getOrCreateBackplateImageId(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  orientation?: FoldedOrientation,
  onFailure?: (diagnostic: SupplierDiagnostic) => void,
): Promise<number | null> {
  const startedAt = Date.now();
  let statusCode: number | null = null;
  let stage: SupplierDiagnosticStage = "preparation_other";
  let reason: SupplierDiagnosticReason = "preparation_failed";
  const failed = () => { onFailure?.(supplierDiagnostic(stage, reason, startedAt, statusCode)); return null; };
  const legacy = orientation === undefined;
  if (legacy) {
    const configured = Number(process.env.HANDWRYTTEN_BACKPLATE_IMAGE_ID);
    if (Number.isSafeInteger(configured) && configured > 0) return configured;
  }
  const filename = orientation === "landscape"
    ? "aster-blanche-landscape-backplate.png"
    : "aster-blanche-backplate.png";
  try {
    const fileBytes = await fs.promises.readFile(path.join(process.cwd(), "public", filename));
    const account = createHash("sha256").update(apiKey).digest("hex").slice(0, 16);
    const version = createHash("sha256").update(fileBytes).digest("hex").slice(0, 16);
    const mode = process.env.HANDWRYTTEN_TEST_MODE === "true" ? "test" : "live";
    const key = legacy ? "handwrytten" : `handwrytten-${account}-${mode}-${orientation}-${version}`;
    try {
      const config = await getSystemConfig<{ backplateImageId?: number }>(key);
      const id = Number(config?.backplateImageId);
      if (Number.isSafeInteger(id) && id > 0) return id;
    } catch {
      console.warn("[Handwrytten] Backplate cache unavailable. Uploading the selected plate.");
    }
    const formData = new FormData();
    formData.append("file", new Blob([new Uint8Array(fileBytes)], { type: "image/png" }), filename);
    formData.append("type", "logo");
    stage = "logo_upload"; reason = "network_error";
    const res = await fetchImpl("https://api.handwrytten.com/v2/cards/uploadCustomLogo", {
      method: "POST", headers: { Authorization: apiKey }, body: formData, signal: AbortSignal.timeout(20_000),
    });
    statusCode = res.status; reason = "unreadable_response";
    if ([401, 402, 403].includes(statusCode)) {
      reason = statusCode === 402 ? "billing_ambiguous" : "authentication_denied";
      return failed();
    }
    const data = await res.json();
    const id = Number(data?.id);
    if (!res.ok || data?.status !== "ok" || !Number.isSafeInteger(id) || id <= 0) {
      reason = statusCode === 401 || statusCode === 403 ? "authentication_denied" : statusCode === 402 ? "billing_ambiguous" :
        hasExplicitSupplierSystemicFailure(data?.message) ? "systemic_ambiguous" : res.ok && data?.status === "ok" ? "missing_id" : "unknown_response";
      return failed();
    }
    try {
      await setSystemConfig(key, { backplateImageId: id, updatedAt: Date.now() });
    } catch {
      console.warn("[Handwrytten] Backplate cache write unavailable.");
    }
    return id;
  } catch {
    return failed();
  }
}

function customCardPayload(name: string, coverId: number | string, backId: number | null, orientation?: FoldedOrientation) {
  if (orientation && !backId) throw new Error("The selected card back could not be prepared.");
  return {
    dimension_id: orientation === "landscape" ? 3 : 4,
    name, cover_id: coverId, back_type: "logo",
    ...(backId ? { back_logo_id: backId } : {}),
    ...(orientation ? { back_size_percent: 100, back_align: "center", back_vertical_align: "center" } : {}),
  };
}

/**
 * Handwrytten API v2 Client for real ink card fulfillment.
 * Executes the 3-step pipeline:
 * 1. Upload custom cover image via /cards/uploadCustomLogo
 * 2. Upload/Retrieve Aster & Blanche backplate
 * 3. Create custom folded portrait card (dimension_id: 4, cover_id, back_id, header_text)
 * 4. Dispatch singleStepOrder with flat recipient & sender fields
 */
/**
 * Validates cover image path or URL against path traversal, insecure schemes, and SSRF targets.
 */
export function validateCoverImagePathOrUrl(imageUrl: string): void {
  if (!imageUrl || typeof imageUrl !== "string") {
    throw new Error("Missing or invalid cover image URL");
  }

  if (imageUrl.startsWith("data:")) {
    const matches = imageUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches || !matches[2]) {
      throw new Error("Invalid base64 data URI for card cover art");
    }
  } else if (imageUrl.startsWith("/") && !imageUrl.startsWith("//")) {
    if (imageUrl.includes("..")) {
      throw new Error("Invalid image path: traversal outside public directory is prohibited");
    }
    const publicDir = path.resolve(process.cwd(), "public");
    const localFilePath = path.resolve(publicDir, "." + imageUrl);

    if (!localFilePath.startsWith(publicDir + path.sep)) {
      throw new Error("Invalid image path: traversal outside public directory is prohibited");
    }
  } else {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(imageUrl);
    } catch {
      throw new Error("Invalid cover image URL format");
    }

    if (parsedUrl.protocol !== "https:") {
      throw new Error("Only secure HTTPS cover image URLs are permitted");
    }

    const hostname = parsedUrl.hostname.toLowerCase();
    if (
      hostname === "localhost" ||
      hostname.endsWith(".internal") ||
      hostname.endsWith(".local") ||
      hostname === "169.254.169.254" ||
      hostname === "metadata.google.internal" ||
      /^127\./.test(hostname) ||
      /^10\./.test(hostname) ||
      /^192\.168\./.test(hostname) ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(hostname) ||
      /^0\./.test(hostname)
    ) {
      throw new Error("Prohibited host for cover image fetch");
    }
  }
}

export async function fulfillHandwryttenOrder(
  params: HandwryttenOrderParams
): Promise<HandwryttenOrderResult> {
  if (process.env.STAGING_REVIEW_ONLY === "true") return { success: false, error: "Physical fulfillment is disabled in staging review." };
  // Validate image safety (containment & SSRF) immediately
  if (!params.uploadMaster) validateCoverImagePathOrUrl(params.imageUrl);

  const apiKey =
    process.env.HANDWRYTTEN_API_KEY || process.env["handwrytten-api-key"];

  if (!apiKey) {
    return {
      success: true,
      order_id: `mock_hw_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      details: {
        mode: "mock_simulation",
        cardType: params.orientation === "landscape" ? "A2 Folded Landscape" : "A2 Folded Portrait",
        robotPenStatus: "queued_for_writing",
      },
    };
  }

  try {
    // 1. Fetch cover image bytes and upload via uploadCustomLogo
    let imgBuffer: ArrayBuffer;
    let mimeType = "image/jpeg";
    let fileName = "cover.jpg";

    if (params.uploadMaster) {
      const bytes = await readOrderUploadMaster(params.uploadMaster);
      imgBuffer = new Uint8Array(bytes).buffer;
      mimeType = params.uploadMaster.contentType || "image/png";
      fileName = `accepted-cover.${mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "png"}`;
    } else if (params.imageUrl.startsWith("data:")) {
      console.log("[Handwrytten] Extracting cover image from base64 data URI...");
      const matches = params.imageUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      if (matches && matches[2]) {
        mimeType = matches[1] || "image/jpeg";
        fileName = mimeType.includes("png") ? "cover.png" : "cover.jpg";
        const buffer = Buffer.from(matches[2], "base64");
        imgBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
      } else {
        throw new Error("Invalid base64 data URI for card cover art");
      }
    } else if (params.imageUrl.startsWith("/") && !params.imageUrl.startsWith("//")) {
      // Local public asset (e.g. /presets/birthday-balloons.jpg)
      if (params.imageUrl.includes("..")) {
        throw new Error("Invalid image path: traversal outside public directory is prohibited");
      }
      const publicDir = path.resolve(process.cwd(), "public");
      const localFilePath = path.resolve(publicDir, "." + params.imageUrl);

      // Enforce strict containment within the public directory
      if (!localFilePath.startsWith(publicDir + path.sep)) {
        throw new Error("Invalid image path: traversal outside public directory is prohibited");
      }

      if (fs.existsSync(localFilePath)) {
        const fileBuffer = fs.readFileSync(localFilePath);
        imgBuffer = fileBuffer.buffer.slice(fileBuffer.byteOffset, fileBuffer.byteOffset + fileBuffer.byteLength);
        mimeType = localFilePath.endsWith(".png") ? "image/png" : "image/jpeg";
        fileName = path.basename(localFilePath);
      } else {
        const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://sendmynotes.com";
        const fullUrl = `${baseUrl.replace(/\/$/, "")}${params.imageUrl.startsWith("/") ? "" : "/"}${params.imageUrl}`;
        const imgRes = await fetch(fullUrl);
        if (!imgRes.ok) {
          throw new Error(`Failed to download cover image (${imgRes.status}): ${imgRes.statusText}`);
        }
        imgBuffer = await imgRes.arrayBuffer();
      }
    } else {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(params.imageUrl);
      } catch {
        throw new Error("Invalid cover image URL format");
      }

      if (parsedUrl.protocol !== "https:") {
        throw new Error("Only secure HTTPS cover image URLs are permitted");
      }

      const hostname = parsedUrl.hostname.toLowerCase();
      // Block local, private, and cloud metadata destinations
      if (
        hostname === "localhost" ||
        hostname.endsWith(".internal") ||
        hostname.endsWith(".local") ||
        hostname === "169.254.169.254" ||
        hostname === "metadata.google.internal" ||
        /^127\./.test(hostname) ||
        /^10\./.test(hostname) ||
        /^192\.168\./.test(hostname) ||
        /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(hostname) ||
        /^0\./.test(hostname)
      ) {
        throw new Error("Prohibited host for cover image fetch");
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      try {
        const imgRes = await fetch(params.imageUrl, { signal: controller.signal });
        if (!imgRes.ok) {
          throw new Error(`Failed to download cover image (${imgRes.status}): ${imgRes.statusText}`);
        }
        imgBuffer = await imgRes.arrayBuffer();
      } finally {
        clearTimeout(timeoutId);
      }

      if (imgBuffer.byteLength > 15 * 1024 * 1024) {
        throw new Error("Cover image exceeds 15MB size limit");
      }
    }

    const formData = new FormData();
    const blob = new Blob([imgBuffer], { type: mimeType });
    formData.append("file", blob, fileName);
    formData.append("type", "cover");

    console.log("[Handwrytten] Uploading cover image to /v2/cards/uploadCustomLogo...");
    const uploadRes = await fetch("https://api.handwrytten.com/v2/cards/uploadCustomLogo", {
      method: "POST",
      headers: {
        Authorization: apiKey,
      },
      body: formData,
    });

    const uploadData = await uploadRes.json();
    if (!uploadRes.ok || uploadData.status !== "ok" || !uploadData.id) {
      console.error("[Handwrytten] Image upload failed.");
      return {
        success: false,
        error: "Failed to upload custom card cover to Handwrytten",
      };
    }

    const coverId = uploadData.id;
    console.log(`[Handwrytten] Cover uploaded successfully. Cover ID: ${coverId}`);

    // 2. Resolve Aster & Blanche backplate ID
    const backId = await getOrCreateBackplateImageId(apiKey, fetch, params.orientation);
    console.log(`[Handwrytten] Using backplate ID: ${backId || "(none)"}`);

    const name = params.orderId ? `SendMyNotes-${params.orderId}` : `SendMyNotes-${Date.now()}`;
    const cardPayload = customCardPayload(name, coverId, backId, params.orientation);

    const cardRes = await fetch("https://api.handwrytten.com/v2/cards/createCustomCard", {
      method: "POST",
      headers: {
        Authorization: apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(cardPayload),
    });

    const cardData = await cardRes.json();
    if (!cardRes.ok || cardData.status !== "ok" || !cardData.card_id) {
      console.error("[Handwrytten] Card creation failed.");
      return {
        success: false,
        error: "Failed to create custom card in Handwrytten",
      };
    }

    const customCardId = cardData.card_id;
    console.log(`[Handwrytten] Custom card created. Card ID: ${customCardId}`);

    const isTestMode = process.env.HANDWRYTTEN_TEST_MODE === "true";
    let orderPayload: Record<string, unknown>;
    try {
      orderPayload = buildSingleStepOrderPayload(params, customCardId, isTestMode);
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Unsupported supplier destination." };
    }

    return submitSupplierPayload(orderPayload, String(customCardId), apiKey, fetch);
  } catch {
    return { success: false, error: "Supplier artwork preparation failed." };
  }
}

export type SupplierDiagnosticStage = "preparation_other" | "logo_upload" | "card_creation" | "delivery";
export type SupplierDiagnosticReason = "environment_blocked" | "credentials_missing" | "validation_failed" | "authentication_denied" | "billing_ambiguous" | "systemic_ambiguous" | "unreadable_response" | "missing_id" | "unknown_response" | "network_error" | "preparation_failed" | "lease_expired" | "snapshot_mismatch" | "late_acceptance";
export interface SupplierDiagnostic {
  version: 1;
  stage: SupplierDiagnosticStage;
  reason: SupplierDiagnosticReason;
  statusCode: number | null;
  attempt: number;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  correlationId: string;
  providerRequestId: null;
}

/** Only locally generated tokens and bounded enums belong in operator diagnostics. */
export function supplierDiagnostic(stage: SupplierDiagnosticStage, reason: SupplierDiagnosticReason,
  startedAt = Date.now(), statusCode: number | null = null, attempt = 1, finishedAt = Date.now()): SupplierDiagnostic {
  return { version: 1, stage, reason,
    statusCode: Number.isInteger(statusCode) && statusCode! >= 100 && statusCode! <= 599 ? statusCode : null,
    attempt, startedAt: new Date(startedAt).toISOString(), finishedAt: new Date(finishedAt).toISOString(),
    durationMs: Math.max(0, finishedAt - startedAt), correlationId: randomUUID(), providerRequestId: null };
}

export interface PrepareHandwryttenCustomCardParams
  extends Pick<HandwryttenOrderParams, "imageUrl" | "uploadMaster" | "orderId" | "orientation"> {
  rawCoverBytes?: {
    bytes: Buffer | Uint8Array;
    mimeType?: string;
    fileName?: string;
    sha256?: string;
  };
  allowTestMode?: boolean;
}

/** Creates the shared custom-card artwork once for a paid multi-send or wedding parent. */
export async function prepareHandwryttenCustomCard(
  params: PrepareHandwryttenCustomCardParams,
  fetchImpl: typeof fetch = fetch
): Promise<{ success: true; cardId: string; environment: "test" | "live" } | { success: false; error: string; diagnostic?: SupplierDiagnostic; systemic?: boolean }> {
  const startedAt = Date.now();
  let stage: SupplierDiagnosticStage = "preparation_other";
  let statusCode: number | null = null;
  let reason: SupplierDiagnosticReason = "preparation_failed";
  const failed = (why: SupplierDiagnosticReason, systemic = false) => ({ success: false as const, error: "Shared card preparation requires operator review.", diagnostic: supplierDiagnostic(stage, why, startedAt, statusCode), systemic });
  const allowTestMode = params.allowTestMode === true;
  const stagingTestDispatch =
    allowTestMode &&
    process.env.WEDDING_STAGING_HANDWRYTTEN_TEST_DISPATCH === "true" &&
    process.env.HANDWRYTTEN_TEST_MODE === "true";

  if (process.env.STAGING_REVIEW_ONLY === "true" && !stagingTestDispatch) {
    return failed("environment_blocked");
  }
  if (process.env.STAGING_REVIEW_ONLY === "true" && process.env.HANDWRYTTEN_TEST_MODE !== "true") {
    return failed("environment_blocked");
  }

  const apiKey = process.env.HANDWRYTTEN_API_KEY || process.env["handwrytten-api-key"];
  const isTestMode = allowTestMode && process.env.HANDWRYTTEN_TEST_MODE === "true";
  if (!apiKey || (!allowTestMode && process.env.HANDWRYTTEN_TEST_MODE === "true")) {
    return failed(!apiKey ? "credentials_missing" : "environment_blocked");
  }
  try {
    if (!params.uploadMaster && !params.rawCoverBytes) {
      validateCoverImagePathOrUrl(params.imageUrl);
    }
    let bytes: ArrayBuffer;
    let mime = "image/jpeg";
    let fileName = "cover.jpg";
    if (params.rawCoverBytes) {
      const rawBuf = Buffer.isBuffer(params.rawCoverBytes.bytes)
        ? params.rawCoverBytes.bytes
        : Buffer.from(params.rawCoverBytes.bytes);
      if (rawBuf.byteLength === 0) {
        throw new Error("Cover image bytes are empty");
      }
      if (rawBuf.byteLength > 15 * 1024 * 1024) {
        throw new Error("Cover image exceeds 15MB size limit");
      }
      if (params.rawCoverBytes.sha256) {
        const actualSha = createHash("sha256").update(rawBuf).digest("hex");
        if (actualSha !== params.rawCoverBytes.sha256.toLowerCase()) {
          throw new Error("Cover image SHA-256 verification failed");
        }
      }
      bytes = new Uint8Array(rawBuf).buffer;
      mime = params.rawCoverBytes.mimeType || "image/png";
      fileName =
        params.rawCoverBytes.fileName ||
        (mime === "image/jpeg" ? "cover.jpg" : mime === "image/webp" ? "cover.webp" : "cover.png");
    } else if (params.uploadMaster) {
      const raw = await readOrderUploadMaster(params.uploadMaster);
      bytes = new Uint8Array(raw).buffer;
      mime = params.uploadMaster.contentType || "image/png";
      fileName = `accepted-cover.${mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" : "png"}`;
    } else if (params.imageUrl.startsWith("data:")) {
      const match = params.imageUrl.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      if (!match?.[2]) throw new Error("Invalid base64 data URI for card cover art");
      mime = match[1] || mime; fileName = mime.includes("png") ? "cover.png" : "cover.jpg";
      const buf = Buffer.from(match[2], "base64"); bytes = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    } else if (params.imageUrl.startsWith("/") && !params.imageUrl.startsWith("//")) {
      const publicDir = path.resolve(process.cwd(), "public");
      const localPath = path.resolve(publicDir, "." + params.imageUrl);
      if (!localPath.startsWith(publicDir + path.sep) || !fs.existsSync(localPath)) throw new Error("Shared cover asset is unavailable for preparation.");
      const raw = fs.readFileSync(localPath); bytes = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
      mime = localPath.endsWith(".png") ? "image/png" : "image/jpeg"; fileName = path.basename(localPath);
    } else {
      reason = "network_error";
      const response = await fetchImpl(params.imageUrl, { signal: AbortSignal.timeout(15000) });
      statusCode = response.status;
      reason = "preparation_failed";
      if (!response.ok) throw new Error(`Failed to download cover image (${response.status})`);
      bytes = await response.arrayBuffer();
    }
    if (bytes.byteLength > 15 * 1024 * 1024) throw new Error("Cover image exceeds 15MB size limit");
    const form = new FormData(); form.append("file", new Blob([bytes], { type: mime }), fileName); form.append("type", "cover");
    stage = "logo_upload"; statusCode = null; reason = "network_error";
    const upload = await fetchImpl("https://api.handwrytten.com/v2/cards/uploadCustomLogo", { method: "POST", headers: { Authorization: apiKey }, body: form, signal: AbortSignal.timeout(20_000) });
    statusCode = upload.status; reason = "unreadable_response";
    if ([401, 402, 403].includes(statusCode)) return failed(statusCode === 402 ? "billing_ambiguous" : "authentication_denied", true);
    const uploaded: any = await upload.json();
    if (!upload.ok || uploaded?.status !== "ok" || !uploaded?.id) {
      const systemic = hasExplicitSupplierSystemicFailure(uploaded?.message);
      return failed(systemic ? "systemic_ambiguous" : upload.ok && uploaded?.status === "ok" ? "missing_id" : "unknown_response", systemic);
    }
    stage = "preparation_other"; statusCode = null; reason = "preparation_failed";
    let backFailure: SupplierDiagnostic | undefined;
    const backId = await getOrCreateBackplateImageId(apiKey, fetchImpl, params.orientation, d => { backFailure = d; });
    if (params.orientation && !backId) {
      const diagnostic = backFailure || supplierDiagnostic("preparation_other", "preparation_failed", startedAt);
      return { success: false, error: "Shared card preparation requires operator review.", diagnostic,
        systemic: ["authentication_denied", "billing_ambiguous", "systemic_ambiguous"].includes(diagnostic.reason) };
    }
    stage = "card_creation"; reason = "network_error";
    const card = await fetchImpl("https://api.handwrytten.com/v2/cards/createCustomCard", { method: "POST", headers: { Authorization: apiKey, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(customCardPayload(`SendMyNotes-${params.orderId}`, uploaded.id, backId, params.orientation)), signal: AbortSignal.timeout(20_000) });
    statusCode = card.status; reason = "unreadable_response";
    if ([401, 402, 403].includes(statusCode)) return failed(statusCode === 402 ? "billing_ambiguous" : "authentication_denied", true);
    const data: any = await card.json();
    if (!card.ok || data?.status !== "ok" || !data?.card_id) {
      const systemic = hasExplicitSupplierSystemicFailure(data?.message);
      return failed(systemic ? "systemic_ambiguous" : card.ok && data?.status === "ok" ? "missing_id" : "unknown_response", systemic);
    }
    return { success: true, cardId: String(data.card_id), environment: isTestMode ? "test" : "live" };
  } catch (error) {
    return failed(reason);
  }
}

function hasExplicitSupplierSystemicFailure(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const message = value.trim();
  if (!message) return false;
  const authFailure = /\b(?:unauthorized|forbidden|access denied|permission denied|authentication failed|invalid (?:api|access) key|(?:api|access) key (?:is )?(?:invalid|expired))\b/i;
  const billingFailure = /\binsufficient\s+(?:(?:account|wholesale)\s+)?(?:balance|funds|credit)\b|\b(?:account|wholesale|credit)\s+(?:balance|funds)\s+(?:is\s+)?(?:check\s+)?(?:low|insufficient|empty|zero|unavailable|failed)\b|\bpayment(?:\s+method)?\s+(?:was\s+)?(?:declined|failed|unavailable|expired)\b|\bbilling\s+account\s+(?:disabled|suspended|unavailable|failed)\b/i;
  return authFailure.test(message) || billingFailure.test(message);
}

/** Submits one recipient against the already prepared, shared custom card. */
export async function submitPreparedHandwryttenOrder(
  params: HandwryttenOrderParams,
  cardId: string,
  fetchImpl: typeof fetch = fetch,
  options: { allowTestMode?: boolean } = {}
): Promise<HandwryttenOrderResult> {
  const startedAt = Date.now();
  const diagnostic = (reason: SupplierDiagnosticReason, statusCode: number | null = null) => supplierDiagnostic("delivery", reason, startedAt, statusCode);
  const allowTestMode = options.allowTestMode === true;
  const stagingTestDispatch =
    allowTestMode &&
    process.env.WEDDING_STAGING_HANDWRYTTEN_TEST_DISPATCH === "true" &&
    process.env.HANDWRYTTEN_TEST_MODE === "true";

  if (process.env.STAGING_REVIEW_ONLY === "true" && !stagingTestDispatch) {
    return { success: false, error: "Live batch dispatch is disabled in staging or supplier test mode.", details: { diagnostic: diagnostic("environment_blocked"), providerSystemicFailure: true, providerOutcome: "not_sent" } };
  }
  if (process.env.STAGING_REVIEW_ONLY === "true" && process.env.HANDWRYTTEN_TEST_MODE !== "true") {
    return { success: false, error: "Staging test dispatch requires HANDWRYTTEN_TEST_MODE=true.", details: { diagnostic: diagnostic("environment_blocked"), providerSystemicFailure: true, providerOutcome: "not_sent" } };
  }
  if (!allowTestMode && process.env.HANDWRYTTEN_TEST_MODE === "true") {
    return { success: false, error: "Live batch dispatch is disabled in staging or supplier test mode.", details: { diagnostic: diagnostic("environment_blocked"), providerSystemicFailure: true, providerOutcome: "not_sent" } };
  }
  const apiKey = process.env.HANDWRYTTEN_API_KEY || process.env["handwrytten-api-key"];
  if (!apiKey) return { success: false, error: "Supplier credentials are unavailable; no recipient was submitted.", details: { diagnostic: diagnostic("credentials_missing"), providerSystemicFailure: true, providerOutcome: "not_sent" } };
  const isTestMode = allowTestMode && process.env.HANDWRYTTEN_TEST_MODE === "true";
  let payload: Record<string, unknown>;
  try { payload = buildSingleStepOrderPayload({ ...params, exactMessage: params.exactMessage ?? true }, cardId, isTestMode); }
  catch (error) { return { success: false, error: "Supplier payload validation failed.", details: { diagnostic: diagnostic("validation_failed"), providerRejected: true, providerOutcome: "not_sent" } }; }
  return submitSupplierPayload(payload, cardId, apiKey, fetchImpl);
}

async function submitSupplierPayload(payload: Record<string, unknown>, cardId: string, apiKey: string,
  fetchImpl: typeof fetch): Promise<HandwryttenOrderResult> {
  const startedAt = Date.now();
  const diagnostic = (reason: SupplierDiagnosticReason, code: number | null = null) =>
    supplierDiagnostic("delivery", reason, startedAt, code);
  const classify = async (): Promise<HandwryttenOrderResult> => {
    try {
      const response = await postSupplierOrder(payload, apiKey, fetchImpl);
      if (!response) return { success: false, paced: { cardId, fingerprint: orderFingerprint(payload) } };
      // These exact authorization responses reject the request before order creation.
      // Do not use body text to infer that billing/auth failures were not submitted.
      if (response.status === 401 || response.status === 403) return { success: false, error: "Supplier authentication or authorization failed; dispatch paused.", details: { diagnostic: diagnostic("authentication_denied", response.status), providerSystemicFailure: true, providerOutcome: "not_sent", providerStatusCode: response.status } };
      // Billing status is systemic, but without a documented order-creation guarantee
      // the result remains ambiguous and must not be retried automatically.
      if (response.status === 402) return { success: false, error: "Supplier billing response requires account review; request outcome is unconfirmed.", details: { diagnostic: diagnostic("billing_ambiguous", response.status), providerSystemicFailure: true, providerOutcome: "unknown", providerStatusCode: response.status } };
      if (response.status === 429) return { success: false,
        error: "Supplier rate limit reached. Reconcile before resuming.",
        details: { diagnostic: diagnostic("systemic_ambiguous", 429), providerSystemicFailure: true,
          providerOutcome: "unknown", providerStatusCode: 429 } };
      let data: any;
      try { data = await response.json(); }
      catch { return { success: false, error: "Supplier response was unreadable; request outcome is unconfirmed.", details: { diagnostic: diagnostic("unreadable_response", response.status), providerOutcome: "unknown", providerStatusCode: response.status } }; }
      const validId = (typeof data?.order_id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(data.order_id)) ||
        (Number.isSafeInteger(data?.order_id) && data.order_id > 0);
      if (!response.ok || !validId || data.status === "error") {
        const errorText = typeof data?.message === "string" ? data.message : typeof data?.error === "string" ? data.error : "";
        const systemic = data?.status === "error" && hasExplicitSupplierSystemicFailure(errorText);
        return { success: false, error: systemic ? "Supplier account billing or authentication issue requires review; request outcome is unconfirmed." : "Supplier response did not establish acceptance or non-submission.", details: { diagnostic: diagnostic(systemic ? "systemic_ambiguous" : response.ok && data?.status !== "error" && !data?.order_id ? "missing_id" : "unknown_response", response.status), ...(systemic ? { providerSystemicFailure: true } : {}), providerOutcome: "unknown", providerStatusCode: response.status } };
      }
      return { success: true, order_id: String(data.order_id), details: { providerStatusCode: response.status } };
    } catch (error) {
      // Any exception after crossing the request boundary is ambiguous.
      return { success: false, error: "Supplier request failed; outcome is unconfirmed.", details: { providerOutcome: "unknown", diagnostic: diagnostic("network_error") } };
    }
  };
  const result = await classify();
  if (result.details?.providerSystemicFailure) {
    const { pauseSupplierSubmissions } = await import("./handwrytten-pacing");
    await pauseSupplierSubmissions().catch(() => {
      console.error("[Handwrytten] Global pause could not be recorded. Check controls immediately.");
    });
  }
  return result;
}

export interface HandwryttenStatusResult {
  success: boolean;
  status?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  dateSent?: string;
  raw?: unknown;
  error?: string;
}

/**
 * Queries live status from Handwrytten API v2 via /orders/view
 */
export async function fetchHandwryttenOrderStatus(
  orderId: string,
  fetchImpl: typeof fetch = fetch,
  options: { timeoutMs?: number } = {},
): Promise<HandwryttenStatusResult> {
  const timeoutMs = Math.max(0, Math.min(5_000, options.timeoutMs ?? 5_000));
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return { success: false, error: "Status read budget exhausted." };
  const apiKey = process.env.HANDWRYTTEN_API_KEY || process.env["handwrytten-api-key"];
  if (orderId.startsWith("mock_hw_")) return { success: true, status: "processing" };
  if (!apiKey) return { success: false, error: "Status read credentials unavailable." };

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Race the entire operation, including body parsing. Abort also releases a
    // real transport; the race bounds adapters that fail to honor the signal.
    const deadline = new Promise<HandwryttenStatusResult>(resolve => {
      timer = setTimeout(() => {
        controller.abort();
        resolve({ success: false, error: "Status read timed out." });
      }, timeoutMs);
    });
    const read = async (): Promise<HandwryttenStatusResult> => {
      const res = await fetchImpl(
        `https://api.handwrytten.com/v2/orders/details?id=${encodeURIComponent(orderId)}&order_id=${encodeURIComponent(orderId)}`,
        { method: "GET", signal: controller.signal, headers: { Authorization: apiKey, Accept: "application/json" } },
      );
      if (!res.ok) {
        controller.abort();
        return { success: false, error: `Status read failed (HTTP ${res.status}).` };
      }
      const data = await res.json();
      if (!data || typeof data !== "object" || Array.isArray(data) || data.status === "error") {
        return { success: false, error: "Invalid status response." };
      }
      const order = data.order || data.data || data;
      const returnedId = order.order_id ?? order.id;
      if (returnedId != null && String(returnedId) !== orderId)
        return { success:false, error:"Supplier status identity mismatch." };
      const status = order.order_status || data.order_status || order.status;
      if (typeof status !== "string" || !status.trim() || status.length > 100 || status === "ok") {
        return { success: false, error: "Missing supplier order status." };
      }
      const value = (input: unknown) => typeof input === "string" && input.length <= 2_048 ? input : undefined;
      return { success: true, status: status.trim().toLowerCase(),
        trackingNumber: value(order.tracking_number || order.tracking), trackingUrl: value(order.tracking_url),
        dateSent: value(order.date_sent || order.mailed_date) };
    };
    return await Promise.race([read(), deadline]);
  } catch {
    return { success: false, error: "Status read failed or response was unreadable." };
  } finally {
    if (timer) clearTimeout(timer);
    controller.abort();
  }
}
