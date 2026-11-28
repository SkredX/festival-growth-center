import { describe, expect, it } from "vitest";
import { computeOverview, forecastRegistrations, latestStatusAsOf, simulateBudgetChange, targetAsOf, verifiedExternalAttendees } from "@/lib/analytics/engine";
import { toCheckins, toHistory, toMarketing, num } from "@/lib/analytics/normalize";
import { fixture } from "./fixtures";

describe("registration status", () => {
  it("uses the latest status per registration at the reporting timestamp, never a sum of events", () => {
    const ds = fixture();
    expect(latestStatusAsOf(ds.history, "2025-01-10T00:00:00.000Z").get("R1")).toBe("confirmed");
    expect(latestStatusAsOf(ds.history, "2025-02-01T00:00:00.000Z").get("R1")).toBe("cancelled");
    expect(latestStatusAsOf(ds.history, "2025-01-01T00:00:00.000Z").size).toBe(0);
  });
  it("breaks effective_at ties by later source order", () => {
    const h = [
      { registration_id: "X", status: "interested", effective_at: "2025-01-01T00:00:00.000Z", seq: 1 },
      { registration_id: "X", status: "confirmed", effective_at: "2025-01-01T00:00:00.000Z", seq: 2 },
    ];
    expect(latestStatusAsOf(h, "2025-01-02T00:00:00.000Z").get("X")).toBe("confirmed");
  });
});

describe("verified attendance", () => {
  const ds = fixture();
  const ext = new Set(["P1", "P2", "P3"]);
  it("counts distinct external people with admitted+verified, ignoring repeats, denials, unverified and internal", () => {
    const v = verifiedExternalAttendees(ds.checkins, ext, { asOf: "2025-12-31T00:00:00.000Z" });
    expect([...v.keys()]).toEqual(["P2"]);
  });
  it("respects the reporting timestamp", () => {
    expect(verifiedExternalAttendees(ds.checkins, ext, { asOf: "2025-01-31T00:00:00.000Z" }).size).toBe(0);
  });
});

describe("targets", () => {
  it("applies the version effective at the reporting date, not the latest", () => {
    const { targets } = fixture();
    expect(targetAsOf(targets, "verified_attendees", "2025-02-15T00:00:00.000Z")?.value).toBe(100);
    expect(targetAsOf(targets, "verified_attendees", "2025-03-15T00:00:00.000Z")?.value).toBe(200);
  });
});

describe("overview", () => {
  const ds = fixture();
  const o = computeOverview(ds, { to: "2025-02-15" });
  it("computes KPIs from latest status and unique people", () => {
    expect(o.kpis.registrations).toBe(3); // P4 is internal
    expect(o.kpis.confirmed).toBe(1);     // R2 only; R1 cancelled
    expect(o.kpis.verifiedAttendees).toBe(1);
    expect(o.kpis.identifiedExternal).toBe(3);
    expect(o.kpis.attendanceConversion).toBe(1);
  });
  it("nets credits and excludes draft quotes; keeps unattributed spend out of campaign CAC", () => {
    expect(o.kpis.spend).toBe(1100); // 1000 - 200 + 300, draft 999 excluded
    expect(o.kpis.unattributedSpend).toBe(300);
    expect(o.kpis.costPerVerified).toBe(1100);
    const c1 = o.campaigns.find((c) => c.id === "a1")!;
    expect(c1.spend).toBe(800);
    expect(c1.cac).toBe(800);
    expect(c1.budgetUtilisation).toBeCloseTo(0.4);
    expect(o.excludedLedger.draft_quote).toBe(1);
  });
  it("planning assumptions have no actuals and no CAC", () => {
    const plan = o.campaigns.find((c) => c.id === "a3")!;
    expect(plan.hasActuals).toBe(false);
    expect(plan.cac).toBeNull();
    expect(plan.registrations).toBe(0);
  });
  it("uses the target effective at asOf", () => { expect(o.kpis.attendeeTarget).toBe(100); });
  it("does not mark funnel stages with different units as the same thing", () => {
    expect(new Set(o.funnel.map((f) => f.unit)).size).toBeGreaterThan(1);
    expect(o.reachNote).toMatch(/NOT summed/);
  });
  it("campaign filter restricts everything", () => {
    const f = computeOverview(ds, { to: "2025-02-15", campaignId: "a2" });
    expect(f.kpis.registrations).toBe(1);
    expect(f.kpis.verifiedAttendees).toBe(0);
    expect(f.kpis.spend).toBe(0);
  });
  it("raises a budget alert only when the threshold is genuinely crossed", () => {
    expect(o.alerts.find((a) => a.id.startsWith("budget-"))).toBeUndefined();
    const ds2 = fixture(); ds2.campaigns[0].budget = 850;
    expect(computeOverview(ds2, { to: "2025-02-15" }).alerts.some((a) => a.id === "budget-a1")).toBe(true);
  });
});

describe("normalisation", () => {
  it("parses accounting negatives and currency", () => { expect(num("(1,200)")).toBe(-1200); expect(num("₹2,500.50")).toBe(2500.5); });
  it("flags draft quotes and duplicate imports in the ledger", () => {
    const m = toMarketing([{ Date: "2025-01-01", Spend: 10, Status: "Draft quote" }, { Date: "2025-01-01", Spend: 10, Note: "duplicate import copy" }, { Date: "2025-01-01", Spend: -5 }]);
    expect(m.map((x) => x.exclude_reason)).toEqual(["draft_quote", "duplicate_import", null]);
  });
  it("drops invalid history rows instead of crashing", () => {
    expect(toHistory([{ "Registration ID": "R1", Status: "confirmed", "Effective At": "not a date" }]).length).toBe(0);
  });
  it("deduplicates check-ins by event identifier", () => {
    const c = toCheckins([{ event_id: "E1", person_id: "P1", result: "Admitted", verification: "Verified", time: "2025-01-01" }]);
    expect(c[0].result).toBe("admitted");
  });
});

describe("what-if and forecast", () => {
  it("labels budget scenarios as simulated and refuses attendee estimates without enough data", () => {
    const o = computeOverview(fixture(), { to: "2025-02-15" });
    const s = simulateBudgetChange(o.campaigns.find((c) => c.id === "a1")!, -20000);
    expect(s.label).toBe("simulated_scenario");
    expect(s.newBudget).toBe(0);
    expect(s.budgetBelowSpend).toBe(true);
    expect(s.estimatedAttendeeChange).toBeNull();
  });
  it("refuses to forecast from fewer than 14 days", () => {
    expect(forecastRegistrations([{ date: "2025-01-01", registrations: 5, verified: 0 }], 7).estimate).toBeNull();
  });
});
