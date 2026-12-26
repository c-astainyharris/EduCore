import { describe, expect, it } from "vitest";
import { PHONES, signIn } from "./helpers.js";

describe("role dashboard and calendar", () => {
  it("returns live pending actions and analytics for the owner", async () => {
    const owner = await signIn(PHONES.owner);
    const pending = await owner.get("/dashboard/pending-actions");
    expect(pending.status).toBe(200);
    expect(pending.body).toHaveProperty("setup");
    expect(pending.body).toHaveProperty("operational");
    expect(pending.body).toHaveProperty("total");

    const analytics = await owner.get("/dashboard/analytics");
    expect(analytics.status).toBe(200);
    expect(analytics.body).toHaveProperty("academicYear");
    expect(analytics.body).toHaveProperty("enrollment");

    const charts = await owner.get("/dashboard/charts?days=90");
    expect(charts.status).toBe(200);
    expect(charts.body).toHaveProperty("enrollmentTrend");
    expect(charts.body).toHaveProperty("enrollmentByLevel");
    expect(charts.body).toHaveProperty("attendanceTrend");
    expect(charts.body).toHaveProperty("academicPerformance");
    expect(charts.body).toHaveProperty("gradesheetProgress");
  });

  it("creates, lists, updates, and deletes an authorized calendar event", async () => {
    const owner = await signIn(PHONES.owner);
    const created = await owner.post("/calendar/events", {
      title: "Dashboard integration check",
      description: "Local test event",
      category: "meeting",
      startDate: "2026-12-14",
      endDate: "2026-12-14",
      startTime: "09:00",
      endTime: "10:00",
      location: "Conference room",
      allDay: false,
      isPublic: true,
      audience: "staff",
      recurrenceRule: "none",
    });
    expect(created.status).toBe(201);
    const id = created.body.id as string;

    const listed = await owner.get("/calendar/events?startDate=2026-12-14&endDate=2026-12-14");
    expect(listed.status).toBe(200);
    expect(listed.body.data.some((event: { id: string }) => event.id === id)).toBe(true);

    const updated = await owner.patch(`/calendar/events/${id}`, {
      title: "Dashboard integration check updated",
    });
    expect(updated.status).toBe(200);

    const deleted = await owner.agent
      .delete(`/api/v1/calendar/events/${id}`)
      .set("X-CSRF-Token", owner.csrf);
    expect(deleted.status).toBe(200);
  });
});
