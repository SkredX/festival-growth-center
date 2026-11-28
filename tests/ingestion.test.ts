import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { parseCsv } from "../scripts/_csv";
import { computeOverview, latestStatusAsOf, targetAsOf, verifiedExternalAttendees } from "@/lib/analytics/engine";
import { sourceCampaignToApp, toCheckins, toEngagements, toHistory, toMarketing, toPeople, toRegistrations, toTargets } from "@/lib/analytics/normalize";
import { DEFAULT_SETTINGS } from "@/lib/data";
import type { Dataset } from "@/types";

describe("workbook header mapping and normalization", () => {
  it("maps Campaigns owner_name, planned_start_at and planned_end_at", () => {
    const camp = sourceCampaignToApp({
      campaign_name: "Campus Ambassadors",
      channel: "ambassadors",
      target_audience: "Students",
      objective: "Registrations",
      owner_name: "Meera Iyer",
      created_at: "2025-01-15T09:00:00+05:30",
      planned_start_at: "2025-01-25T09:00:00+05:30",
      planned_end_at: "2025-04-13T20:00:00+05:30",
      campaign_id: "C01",
      owner_id: "T03",
    });
    expect(camp).not.toBeNull();
    expect(camp!.owner).toBe("Meera Iyer");
    expect(camp!.start_date).toBe("2025-01-25");
    expect(camp!.end_date).toBe("2025-04-13");
  });

  it("maps Daily Marketing activity_date, marketing_spend_inr and deduplicates activity_id", () => {
    const rows = toMarketing([
      {
        campaign_name: "Organic Search",
        owner_name: "Arjun Verma",
        activity_date: "2025-01-20",
        impressions: "772",
        clicks: "26",
        reported_reach: "398",
        landing_page_sessions: "19",
        registration_starts: "9",
        marketing_spend_inr: "1400",
        platform: "campaign link analytics",
        activity_id: "AD-C06-0120",
        campaign_id: "C06",
        owner_id: "T04",
      },
      {
        campaign_name: "Organic Search",
        owner_name: "Arjun Verma",
        activity_date: "2025-01-20",
        impressions: "772",
        clicks: "26",
        reported_reach: "398",
        landing_page_sessions: "19",
        registration_starts: "9",
        marketing_spend_inr: "1400",
        platform: "campaign link analytics",
        activity_id: "AD-C06-0120",
        campaign_id: "C06",
        owner_id: "T04",
      },
      {
        campaign_name: "Organic Search",
        owner_name: "Arjun Verma",
        activity_date: "2025-01-21",
        impressions: "0",
        clicks: "0",
        reported_reach: "0",
        landing_page_sessions: "0",
        registration_starts: "0",
        marketing_spend_inr: "-300",
        platform: "marketing ledger adjustment",
        activity_id: "AD-C06-0121",
        campaign_id: "C06",
        owner_id: "T04",
      },
    ]);
    expect(rows[0].date).toBe("2025-01-20");
    expect(rows[0].amount).toBe(1400);
    expect(rows[0].excluded).toBe(false);
    expect(rows[1].excluded).toBe(true);
    expect(rows[1].exclude_reason).toBe("duplicate_import");
    expect(rows[2].amount).toBe(-300);
    expect(rows[2].excluded).toBe(false);
  });

  it("maps Interest and Engagement occurred_at and event_type", () => {
    const eng = toEngagements([
      {
        person_id: "E2356",
        campaign_id: "C06",
        occurred_at: "2025-01-20T09:00:00+05:30",
        event_type: "page_visit",
      },
    ]);
    expect(eng).toHaveLength(1);
    expect(eng[0].activity).toBe("page_visit");
    expect(eng[0].at).toBe("2025-01-20T03:30:00.000Z");
  });

  it("maps Check-ins occurred_at and preserves IST early-morning dates", () => {
    const chk = toCheckins([
      {
        event_id: "CHK000001",
        person_id: "E0002",
        occurred_at: "2025-04-12T01:30:00+05:30",
        result: "admitted",
        verification: "verified",
      },
    ]);
    expect(chk[0].at).toBe("2025-04-11T20:00:00.000Z");
    const verified = verifiedExternalAttendees(chk, new Set(["E0002"]), {
      asOf: new Date("2025-04-11T23:59:59.999+05:30").toISOString(),
    });
    expect(verified.size).toBe(0);
    const verifiedNextDay = verifiedExternalAttendees(chk, new Set(["E0002"]), {
      asOf: new Date("2025-04-12T23:59:59.999+05:30").toISOString(),
    });
    expect(verifiedNextDay.size).toBe(1);
  });

  it("deduplicates Registration History by history_id", () => {
    const hist = toHistory([
      { history_id: "RH000101", registration_id: "R0001", effective_at: "2025-03-02T10:00:00+05:30", status: "confirmed" },
      { history_id: "RH000101", registration_id: "R0001", effective_at: "2025-03-02T10:00:00+05:30", status: "confirmed" },
    ]);
    expect(hist).toHaveLength(1);
    expect(latestStatusAsOf(hist, "2025-03-03T00:00:00.000Z").get("R0001")).toBe("confirmed");
  });

  it("converts wide-format Targets rows into effective-dated target records", () => {
    const targets = toTargets([
      {
        effective_at: "2025-01-15T09:00:00+05:30",
        identified_external_people_goal: "3200",
        registration_goal: "2800",
        unique_external_visitors_goal: "1800",
        marketing_budget_inr: "240000",
        target_version: "Attendee launch plan",
      },
      {
        effective_at: "2025-03-15T09:00:00+05:30",
        identified_external_people_goal: "3600",
        registration_goal: "3200",
        unique_external_visitors_goal: "2200",
        marketing_budget_inr: "300000",
        target_version: "Attendee revised plan",
      },
    ]).map((t, i) => ({ ...t, id: `t-${i}` }));

    expect(targets).toHaveLength(8);
    expect(targetAsOf(targets, "identified_external_people", "2025-02-01")?.value).toBe(3200);
    expect(targetAsOf(targets, "registrations", "2025-02-01")?.value).toBe(2800);
    expect(targetAsOf(targets, "verified_attendees", "2025-02-01")?.value).toBe(1800);
    expect(targetAsOf(targets, "budget", "2025-02-01")?.value).toBe(240000);

    expect(targetAsOf(targets, "identified_external_people", "2025-04-01")?.value).toBe(3600);
    expect(targetAsOf(targets, "registrations", "2025-04-01")?.value).toBe(3200);
    expect(targetAsOf(targets, "verified_attendees", "2025-04-01")?.value).toBe(2200);
    expect(targetAsOf(targets, "budget", "2025-04-01")?.value).toBe(300000);
  });
});

describe("processed workbook integration", () => {
  const dir = path.join(process.cwd(), "data", "processed");
  const hasProcessed = fs.existsSync(path.join(dir, "people.csv"));

  it.skipIf(!hasProcessed)("loads all processed CSVs and computes consistent KPIs", () => {
    const read = (name: string) => parseCsv(fs.readFileSync(path.join(dir, `${name}.csv`), "utf8"));
    const campaigns = read("campaigns")
      .map(sourceCampaignToApp)
      .filter((c): c is NonNullable<typeof c> => c !== null)
      .map((c, i) => ({ ...c, id: `app-${i}` }));
    const targets = toTargets(read("targets")).map((t, i) => ({ ...t, id: `tgt-${i}` }));
    const ds: Dataset = {
      people: toPeople(read("people")),
      engagements: toEngagements(read("engagements")),
      registrations: toRegistrations(read("registrations")),
      history: toHistory(read("registration_history")),
      checkins: toCheckins(read("checkins")),
      marketing: toMarketing(read("daily_marketing")),
      campaigns,
      targets,
      tasks: [],
      teamMembers: [],
      settings: DEFAULT_SETTINGS,
      hasHistoricalData: true,
    };

    const overview = computeOverview(ds);
    expect(ds.campaigns).toHaveLength(7);
    expect(ds.targets).toHaveLength(8);
    expect(overview.kpis.identifiedExternal).toBeGreaterThan(0);
    expect(overview.kpis.registrations).toBeGreaterThan(0);
    expect(overview.kpis.verifiedAttendees).toBeGreaterThan(0);
    expect(overview.kpis.spend).toBeGreaterThan(0);
    expect(overview.kpis.totalBudget).toBe(300000);
    expect(overview.kpis.attendeeTarget).toBe(2200);
    expect(overview.excludedLedger.duplicate_import).toBe(2);

    const earlyOverview = computeOverview(ds, { to: "2025-02-15" });
    expect(earlyOverview.kpis.totalBudget).toBe(240000);
    expect(earlyOverview.kpis.attendeeTarget).toBe(1800);
  });
});
