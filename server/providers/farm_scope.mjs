// farm_scope.mjs — FINAL farm scoping: which models actually need farmed accounts?
//
// Three tiers of access:
//   RECURRING  free tier that keeps paying (one signup, then free forever)
//   ONE-SHOT   card-free signup credits (WaveSpeed $1, PiAPI $0.50, KIE 80/Google acct)
//   NONE       no free API route at all -> needs a farmed session (web2api) or KIE credits
//
// Rule for spending account-creation effort: only NONE-tier models earn it.
import { pathToFileURL } from "node:url";

const reg = await import(
  pathToFileURL("C:/Users/YOUR_USER/CreateStudio/site/shared/models.js").href
);
const { FALLBACKS } = await import(
  pathToFileURL("C:/Users/YOUR_USER/CreateStudio/server/providers/registry.mjs").href
);
const MODELS = reg.MODELS;

// tier: recurring | oneshot | none   (+ what the account/credit unit buys)
const HOST = {
  aistudio:     { tier: "recurring", what: "Nano Banana IMAGE only, no card" },
  elevenlabs:   { tier: "recurring", what: "10 000 credits/month, no card" },
  wavespeed:    { tier: "oneshot",   what: "$1 signup credit, no card" },
  piapi:        { tier: "oneshot",   what: "$0.50 signup credit, no card" },
  novita:       { tier: "oneshot",   what: "new-user voucher" },
  suno_web:     { tier: "none",      what: "needs a farmed Suno session (web2api)" },
  chatgpt_web:  { tier: "none",      what: "needs a farmed ChatGPT session (web2api)" },
  flow:         { tier: "none",      what: "needs a farmed Google account + Flow web2api driver" },
  kie:          { tier: "oneshot",   what: "80 credits per new Google/Microsoft OAuth account" },
  segmind:      { tier: "none",      what: "NO free tier - $10 minimum purchase (verified 2026-11-22)" },
  openai:       { tier: "none",      what: "no free API credit for gpt-image-2" }
};

const rows = [];
for (const [key, m] of Object.entries(MODELS)) {
  const chain = [...new Set([m.provider, ...(FALLBACKS[key] || []).map((r) => r.split(":")[0])])];
  const best = chain.map((p) => ({ p, t: HOST[p]?.tier ?? "none" }))
                     .sort((a, b) => ["recurring", "oneshot", "none"].indexOf(a.t) -
                                    ["recurring", "oneshot", "none"].indexOf(b.t))[0];
  rows.push({ key, label: m.label, kind: m.kind, primary: m.provider, chain, best });
}

const none = rows.filter((r) => r.best.t === "none");
const oneshot = rows.filter((r) => r.best.t === "oneshot");
const recurring = rows.filter((r) => r.best.t === "recurring");

console.log(`=== ${rows.length} models ===`);
console.log(`recurring free tier : ${recurring.length}`);
console.log(`one-shot credits    : ${oneshot.length}`);
console.log(`NO free API route   : ${none.length}   <-- the only ones worth farming accounts for\n`);

for (const [title, group] of [
  ["TIER NONE - farm these accounts", none],
  ["TIER ONE-SHOT - one signup each, then buy more credits", oneshot],
  ["TIER RECURRING - one signup each, free forever", recurring]
]) {
  console.log(`\n=== ${title} ===`);
  for (const r of group) {
    const routes = r.chain.map((p) => `${p}[${HOST[p]?.tier ?? "?"}]`).join(" -> ");
    console.log(`  ${r.key.padEnd(26)} ${String(r.kind).padEnd(6)} ${routes}`);
  }
}

// What one KIE account (80 credits) actually buys, per video model.
console.log("\n=== one KIE account = 80 credits buys ===");
for (const [key, m] of Object.entries(MODELS)) {
  if (m.kind === "video" && m.rate) {
    const c8 = m.rate["720p"] * 8;
    console.log(`  ${key.padEnd(24)} ${c8.toFixed(0).padStart(4)} cr per 720p/8s -> ${(80 / c8).toFixed(2)} clips per account`);
  }
  if (m.kind === "audio" && m.price) {
    console.log(`  ${key.padEnd(24)} ${String(m.price).padStart(4)} cr per track      -> ${(80 / m.price).toFixed(2)} tracks per account`);
  }
}
