// دوال تواريخ المخطط المشترك — نقية (بلا React أو Supabase) لتسهيل اختبارها.

import type { ScheduleBlock } from "@/lib/extras";

const pad = (n: number) => `${n}`.padStart(2, "0");

/** YYYY-MM-DD بالتوقيت المحلي. */
export const isoDate = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** يقتطع الجزء التاريخي فقط من قيمة قد تحمل وقتاً. */
export const dateOnly = (value?: string | null) => (value ? value.slice(0, 10) : "");

/**
 * مواعيد يوم محدد في العرض الشهري/السنوي:
 * - موعد بتاريخ: يظهر في ذلك التاريخ فقط.
 * - موعد أسبوعي متكرر (بلا تاريخ): يظهر في نفس اليوم من كل أسبوع، ابتداءً من يوم إنشائه.
 */
export function blocksOnDate(blocks: ScheduleBlock[], date: Date): ScheduleBlock[] {
  const key = isoDate(date);
  return blocks.filter((b) => {
    const day = dateOnly(b.event_date);
    if (day) return day === key;
    if (b.day_of_week !== date.getDay()) return false;
    const created = b.created_at ? new Date(b.created_at) : null;
    if (!created || Number.isNaN(created.getTime())) return true;
    return key >= isoDate(created);
  });
}
