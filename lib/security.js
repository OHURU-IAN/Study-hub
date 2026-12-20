import crypto from "crypto";

export const LIMITS = {
  title: 120,
  url: 2048,
  user: 40,
  text: 1000,
  messagesPerWindow: 5,
  windowMs: 5000
};

// Rooms look like "live", "channel:general" or "lesson:<course>:<lesson>".
const ROOM_PATTERN = /^[A-Za-z0-9_:-]{1,128}$/;

function sha256(value){
  return crypto.createHash("sha256").update(String(value), "utf-8").digest();
}

/**
 * Checks an "Authorization: Bearer <token>" header against the configured admin token.
 * Both sides are hashed first so the comparison is constant-time whatever their lengths.
 * Returns false when no admin token is configured: admin actions stay disabled.
 */
export function isAdminRequest(authHeader, adminToken){
  if(!adminToken) return false;
  const match = /^Bearer (.+)$/.exec(String(authHeader || ""));
  if(!match) return false;
  return crypto.timingSafeEqual(sha256(match[1]), sha256(adminToken));
}

/** Accepts only absolute http(s) URLs, so a stream URL can never be javascript: or data:. */
export function cleanUrl(value){
  const raw = String(value ?? "").trim();
  if(!raw) return "";
  if(raw.length > LIMITS.url) return null;
  let url;
  try{ url = new URL(raw); }catch(e){ return null; }
  if(url.protocol !== "https:" && url.protocol !== "http:") return null;
  return url.toString();
}

/** Validates the admin's live settings. Returns { value } or { error }. */
export function parseLiveUpdate(body){
  const input = body && typeof body === "object" ? body : {};
  const title = String(input.title ?? "").trim();
  if(title.length > LIMITS.title){
    return { error: `Title must be at most ${LIMITS.title} characters` };
  }
  const hlsUrl = cleanUrl(input.hlsUrl);
  if(hlsUrl === null) return { error: "HLS URL must be an http(s) URL" };
  const embedUrl = cleanUrl(input.embedUrl);
  if(embedUrl === null) return { error: "Embed URL must be an http(s) URL" };
  return { value: { isLive: input.isLive === true, title, hlsUrl, embedUrl } };
}

export function cleanRoom(value){
  const room = String(value ?? "").trim();
  return ROOM_PATTERN.test(room) ? room : null;
}

export function cleanUser(value){
  const user = String(value ?? "").replace(/\s+/g, " ").trim().slice(0, LIMITS.user);
  return user || "Guest";
}

/** Returns the trimmed message text, or null when it is empty or too long. */
export function cleanText(value){
  const text = String(value ?? "").trim();
  if(!text || text.length > LIMITS.text) return null;
  return text;
}

/** Sliding-window limiter: true if the sender may post now. Mutates the timestamps array. */
export function allowMessage(timestamps, now = Date.now()){
  while(timestamps.length && now - timestamps[0] >= LIMITS.windowMs) timestamps.shift();
  if(timestamps.length >= LIMITS.messagesPerWindow) return false;
  timestamps.push(now);
  return true;
}
