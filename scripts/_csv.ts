import fs from "fs";
import path from "path";
import type { Row } from "../src/lib/analytics/normalize";

export const PROCESSED = path.join("data", "processed");
export const FILES = ["event", "targets", "campaigns", "daily_marketing", "people", "engagements", "registrations", "registration_history", "checkins"] as const;

export function parseCsv(text: string): Row[] {
  const rows: string[][] = []; let cur: string[] = []; let f = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { cur.push(f); f = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; cur.push(f); f = ""; rows.push(cur); cur = []; }
    else f += ch;
  }
  if (f !== "" || cur.length) { cur.push(f); rows.push(cur); }
  const [head, ...body] = rows.filter((r) => r.some((c) => c !== ""));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

export function readProcessed(name: string): Row[] | null {
  const p = path.join(PROCESSED, `${name}.csv`);
  return fs.existsSync(p) ? parseCsv(fs.readFileSync(p, "utf8")) : null;
}
