import { describe, expect, it } from "vitest";

import type { ScheduleBlock } from "@/lib/extras";
import { blocksOnDate, dateOnly, isoDate } from "@/lib/planner-dates";

const block = (over: Partial<ScheduleBlock>): ScheduleBlock => ({
  id: "b1",
  title: "اجتماع",
  day_of_week: 1,
  start_time: "09:00",
  end_time: "10:00",
  description: "",
  created_at: new Date(2026, 11, 13, 10).toISOString(), // الأحد 13 ديسمبر 2026
  event_date: null,
  ...over,
});

describe("isoDate / dateOnly", () => {
  it("يكوّن YYYY-MM-DD بالتوقيت المحلي", () => {
    expect(isoDate(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
  });

  it("يقتطع التاريخ من قيمة تحمل وقتاً ويتعامل مع الفراغ", () => {
    expect(dateOnly("2026-12-14T08:00:00Z")).toBe("2026-12-14");
    expect(dateOnly(null)).toBe("");
    expect(dateOnly(undefined)).toBe("");
  });
});

describe("blocksOnDate", () => {
  it("الموعد ذو التاريخ يظهر في تاريخه فقط", () => {
    const b = block({ event_date: "2026-12-16" });
    expect(blocksOnDate([b], new Date(2026, 11, 16))).toHaveLength(1);
    expect(blocksOnDate([b], new Date(2026, 11, 23))).toHaveLength(0);
  });

  it("الموعد الأسبوعي المتكرر يظهر في نفس اليوم من كل أسبوع (الإصلاح)", () => {
    const b = block({ day_of_week: 1 }); // كل إثنين
    expect(blocksOnDate([b], new Date(2026, 11, 14))).toHaveLength(1);
    expect(blocksOnDate([b], new Date(2026, 11, 21))).toHaveLength(1);
    expect(blocksOnDate([b], new Date(2027, 0, 4))).toHaveLength(1);
  });

  it("الموعد الأسبوعي لا يظهر في أيام الأسبوع الأخرى", () => {
    const b = block({ day_of_week: 1 });
    expect(blocksOnDate([b], new Date(2026, 11, 15))).toHaveLength(0); // الثلاثاء
  });

  it("الموعد الأسبوعي لا يظهر قبل يوم إنشائه", () => {
    const b = block({ day_of_week: 1 });
    expect(blocksOnDate([b], new Date(2026, 11, 7))).toHaveLength(0); // إثنين سابق
  });

  it("الموعد الأسبوعي يظهر لو غاب تاريخ الإنشاء", () => {
    const b = block({ day_of_week: 1, created_at: "" });
    expect(blocksOnDate([b], new Date(2026, 11, 7))).toHaveLength(1);
  });

  it("يجمع المواعيد المتكررة والمؤرَّخة في نفس اليوم", () => {
    const recurring = block({ id: "r", day_of_week: 3 }); // الأربعاء
    const dated = block({ id: "d", event_date: "2026-12-16" }); // الأربعاء
    const ids = blocksOnDate([recurring, dated], new Date(2026, 11, 16)).map((x) => x.id);
    expect(ids.sort()).toEqual(["d", "r"]);
  });
});
