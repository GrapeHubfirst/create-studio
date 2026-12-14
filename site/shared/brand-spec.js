// The Brands tab's shared rules (PRD swipe-engine-brands §9.2): the limits, the accepted text file types, the photo note
// and a file's shown state. The Worker checks with these and the browser shows the same, so no Node-only APIs.
import { LIMITS } from './edit-spec.js';

const MB = 1024 * 1024;
export const BRAND_LIMITS = { brands: 50, nameChars: 80, fileNameChars: 200, files: 40, chars: 1000000, fileChars: 200000,
  pdfBytes: 50 * MB, textBytes: 25 * MB, photos: 30, photoBytes: 20 * MB, readChars: 30000, readingMs: 10 * 60 * 1000,
  // Brand B-roll (2026-11-17): the brand's own video clips, MP4 or MOV, each up to the one upload cap (over one request's
  // size in parts).
  broll: 50, brollBytes: LIMITS.uploadBytes };
export const BROLL_TYPES = { 'video/mp4': 'mp4', 'video/quicktime': 'mov' };
export const BROLL_NOTE = 'Your own short videos of your product: someone using it, making it, or opening the box. When you remake a winning ad in the Swipe tab, your AI agent can use these instead of making new clips. That costs you nothing.';
export const BRAND_FILE_TYPES = { 'application/pdf': 'pdf', 'text/plain': 'txt', 'text/markdown': 'md' };   // plus .md/.txt by name when the browser sends no type
export const PHOTO_NOTE = 'The cleaner the product photo, the higher quality the outputs.';
// A PDF still reading after readingMs is shown as failed: the queue never retries, so it will not finish.
export const fileState = (f, now = Date.now()) => (f.status === 'reading' && now - Date.parse(f.created_at) > BRAND_LIMITS.readingMs ? 'failed' : f.status);
