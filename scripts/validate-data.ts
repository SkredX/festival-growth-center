/** Data-quality report over data/processed/*.csv. Usage: npm run data:validate */
import fs from "fs";
import { FILES, readProcessed } from "./_csv";
import { COLS } from "../src/config/columns";
import { normRow, pick, str, toIso, num, lower } from "../src/lib/analytics/normalize";

const missing = FILES.filter((f) => !readProcessed(f));
if (missing.length === FILES.length) {
  console.error("No processed CSVs found. Run `npm run data:parse` first (needs data/source/Attendee Dataset.xlsx). Nothing validated.");
  process.exit(1);
}
const t = (n: string) => (readProcessed(n) ?? []).map(normRow);
const issues: { check: string; count: number; examples: string[] }[] = [];
const add = (check: string, bad: string[]) => { if (bad.length) issues.push({ check, count: bad.length, examples: bad.slice(0, 5) }); };
const dupes = (ids: (string | null)[]) => { const s = new Set<string>(); const d = new Set<string>(); ids.forEach((i) => { if (i) { if (s.has(i)) d.add(i); s.add(i); } }); return [...d]; };

const people = t("people"), regs = t("registrations"), hist = t("registration_history"), chk = t("checkins"),
  mk = t("daily_marketing"), camps = t("campaigns"), eng = t("engagements"), targets = t("targets");
const personIds = new Set(people.map((r) => str(pick(r, COLS.person_id))).filter(Boolean) as string[]);
const regIds = new Set(regs.map((r) => str(pick(r, COLS.registration_id))).filter(Boolean) as string[]);
const campIds = new Set(camps.map((r) => str(r["campaign_id"] ?? r["id"])).filter(Boolean) as string[]);

add("people: missing person_id", people.filter((r) => !str(pick(r, COLS.person_id))).map((_, i) => `row ${i + 2}`));
add("people: duplicate person_id", dupes(people.map((r) => str(pick(r, COLS.person_id)))));
add("registrations: missing registration_id", regs.filter((r) => !str(pick(r, COLS.registration_id))).map((_, i) => `row ${i + 2}`));
add("registrations: duplicate registration_id", dupes(regs.map((r) => str(pick(r, COLS.registration_id)))));
add("registrations: invalid person reference", regs.filter((r) => { const p = str(pick(r, COLS.person_id)); return !p || !personIds.has(p); }).map((r) => String(pick(r, COLS.registration_id))));
add("registrations: orphaned campaign reference", regs.filter((r) => { const c = str(pick(r, COLS.campaign_id)); return c && campIds.size && !campIds.has(c); }).map((r) => String(pick(r, COLS.registration_id))));
add("registrations: missing campaign attribution", regs.filter((r) => !str(pick(r, COLS.campaign_id))).map((r) => String(pick(r, COLS.registration_id))));
add("registrations: invalid created date", regs.filter((r) => { const v = pick(r, COLS.reg_created_at); return v !== undefined && !toIso(v); }).map((r) => String(pick(r, COLS.registration_id))));
add("history: invalid registration reference", hist.filter((r) => !regIds.has(String(str(pick(r, COLS.registration_id))))).map((r) => String(pick(r, COLS.registration_id))));
add("history: invalid effective_at", hist.filter((r) => !toIso(pick(r, COLS.effective_at))).map((r) => String(pick(r, COLS.registration_id))));
add("history: registration with no history", [...regIds].filter((id) => !hist.some((h) => str(pick(h, COLS.registration_id)) === id)));
add("history: inconsistent (event after cancellation without re-confirmation is unusual)", (() => {
  const by = new Map<string, { at: string; s: string }[]>();
  hist.forEach((r) => { const id = str(pick(r, COLS.registration_id)); const at = toIso(pick(r, COLS.effective_at)); if (id && at) by.set(id, [...(by.get(id) ?? []), { at, s: lower(pick(r, COLS.status)) }]); });
  return [...by].filter(([, e]) => { e.sort((a, b) => (a.at < b.at ? -1 : 1)); const ix = e.findIndex((x) => x.s.startsWith("cancel")); return ix >= 0 && e.slice(ix + 1).some((x) => x.s === "interested"); }).map(([id]) => id);
})());
add("history: repeated history_id (deduplicated by the engine)", dupes(hist.map((r) => str(pick(r, COLS.history_id)))));
add("check-ins: missing person_id", chk.filter((r) => !str(pick(r, COLS.person_id))).map((_, i) => `row ${i + 2}`));
add("check-ins: invalid person reference", chk.filter((r) => { const p = str(pick(r, COLS.person_id)); return p && !personIds.has(p); }).map((r) => String(pick(r, COLS.person_id))));
add("check-ins: invalid timestamp", chk.filter((r) => !toIso(pick(r, COLS.checkin_at))).map((_, i) => `row ${i + 2}`));
add("check-ins: repeated event identifiers (deduplicated by the engine)", dupes(chk.map((r) => str(pick(r, COLS.checkin_event_id)))));
add("check-ins: unrecognised result values", chk.filter((r) => !["admitted", "denied", "pending", "rejected", "refused", ""].includes(lower(pick(r, COLS.result)))).map((r) => lower(pick(r, COLS.result))));
add("engagements: invalid person reference", eng.filter((r) => { const p = str(pick(r, COLS.person_id)); return p && !personIds.has(p); }).map((r) => String(pick(r, COLS.person_id))));
add("engagements: invalid timestamp", eng.filter((r) => !toIso(pick(r, COLS.engagement_at))).map((_, i) => `row ${i + 2}`));
add("marketing: repeated activity_id (deduplicated by the engine)", dupes(mk.map((r) => str(pick(r, COLS.activity_id)))));
add("marketing: invalid date", mk.filter((r) => !toIso(pick(r, COLS.date))).map((_, i) => `row ${i + 2}`));
add("marketing: orphaned campaign reference", mk.filter((r) => { const c = str(pick(r, COLS.campaign_id)); return c && campIds.size && !campIds.has(c); }).map((r) => String(pick(r, COLS.campaign_id))));
add("marketing: missing campaign attribution (kept as 'unattributed' spend)", mk.filter((r) => !str(pick(r, COLS.campaign_id))).map((_, i) => `row ${i + 2}`));
add("marketing: negative reach/impressions/clicks/sessions", mk.filter((r) => [COLS.reach, COLS.impressions, COLS.clicks, COLS.sessions].some((c) => num(pick(r, c)) < 0)).map((_, i) => `row ${i + 2}`));
add("marketing: negative amounts (credits - netted, not an error)", mk.filter((r) => num(pick(r, COLS.amount)) < 0).map((_, i) => `row ${i + 2}`));
add("campaigns: negative budget", camps.filter((r) => num(pick(r, COLS.budget)) < 0).map((r) => String(r["campaign_id"])));
add("targets: invalid effective_at", targets.filter((r) => !toIso(pick(r, COLS.target_effective))).map((_, i) => `row ${i + 2}`));

const report = ["# Data-quality report", `Generated ${new Date().toISOString()}`, "",
  `Missing processed files: ${missing.length ? missing.join(", ") : "none"}`, "",
  ...(issues.length ? issues.map((i) => `- **${i.check}**: ${i.count} (e.g. ${i.examples.join(", ")})`) : ["No issues detected."]), ""].join("\n");
fs.mkdirSync("docs", { recursive: true });
fs.writeFileSync("docs/data_quality_report.md", report);
console.log(report);
