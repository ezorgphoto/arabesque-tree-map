// منطق الصندوق المالي — دوال نقية (بلا React أو Supabase) لتسهيل اختبارها.

export type FundDirection = "in" | "out";
export type FundCategory = "cash" | "logistics";

export type FundEntry = {
  id: string;
  org_unit: string;
  direction: FundDirection;
  category: FundCategory;
  amount: number | string;
  title: string;
  note: string;
  created_at: string;
  /** تاريخ الحركة المحاسبي (YYYY-MM-DD). قد يغيب قبل تشغيل الترحيل. */
  entry_date?: string | null;
  /** تصنيف المصروف/الدخل. */
  expense_type?: string | null;
};

export const ENTRY_TYPES: { key: string; label: string }[] = [
  { key: "salaries", label: "رواتب ومكافآت" },
  { key: "rent", label: "إيجار" },
  { key: "transport", label: "مواصلات ونقل" },
  { key: "supplies", label: "مشتريات ولوازم" },
  { key: "events", label: "فعاليات وضيافة" },
  { key: "donations", label: "تبرعات ومنح" },
  { key: "other", label: "أخرى" },
];

export const typeLabel = (key?: string | null) =>
  ENTRY_TYPES.find((t) => t.key === key)?.label ?? "أخرى";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const num = (v: number | string) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** يوم الحركة: entry_date إن وُجد وإلا يوم الإنشاء. */
export const entryDay = (e: Pick<FundEntry, "entry_date" | "created_at">) =>
  (e.entry_date || e.created_at || "").slice(0, 10);

export const monthKey = (day: string) => day.slice(0, 7);

export type Totals = { income: number; expense: number; balance: number };

/** إجماليات الحركات النقدية فقط (الوارد، الصادر، الرصيد). */
export function cashTotals(entries: FundEntry[]): Totals {
  let income = 0;
  let expense = 0;
  for (const e of entries) {
    if (e.category !== "cash") continue;
    if (e.direction === "in") income += num(e.amount);
    else expense += num(e.amount);
  }
  income = round2(income);
  expense = round2(expense);
  return { income, expense, balance: round2(income - expense) };
}

/** المتوفر من اللوجستيات (وارد − صادر) بالكمية. */
export function logisticsStock(entries: FundEntry[]): number {
  let total = 0;
  for (const e of entries) {
    if (e.category !== "logistics") continue;
    total += e.direction === "in" ? num(e.amount) : -num(e.amount);
  }
  return round2(total);
}

/** "all" يعيد كل الحركات، وإلا حركات الشهر YYYY-MM. */
export function filterByMonth(entries: FundEntry[], month: string): FundEntry[] {
  if (!month || month === "all") return entries;
  return entries.filter((e) => monthKey(entryDay(e)) === month);
}

export type BreakdownRow = { type: string; label: string; total: number; share: number };

/** توزيع الحركات النقدية حسب التصنيف لاتجاه واحد (وارد أو صادر)، مرتبة تنازلياً. */
export function breakdownByType(entries: FundEntry[], direction: FundDirection): BreakdownRow[] {
  const map = new Map<string, number>();
  for (const e of entries) {
    if (e.category !== "cash" || e.direction !== direction) continue;
    const key = e.expense_type || "other";
    map.set(key, (map.get(key) ?? 0) + num(e.amount));
  }
  const sum = [...map.values()].reduce((a, b) => a + b, 0);
  return [...map.entries()]
    .map(([type, total]) => ({
      type,
      label: typeLabel(type),
      total: round2(total),
      share: sum > 0 ? round2((total / sum) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total);
}

export type MonthPoint = { month: string; income: number; expense: number };

/** آخر `count` أشهر تنتهي بـ endMonth (YYYY-MM)، تشمل الأشهر الخالية بقيمة صفر. */
export function monthlySeries(entries: FundEntry[], endMonth: string, count = 6): MonthPoint[] {
  const [y = 1970, m = 1] = endMonth.split("-").map(Number);
  const months: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return months.map((month) => {
    const t = cashTotals(filterByMonth(entries, month));
    return { month, income: t.income, expense: t.expense };
  });
}

const csvCell = (value: string | number) => {
  const s = String(value ?? "");
  // حماية من حقن الصيغ في Excel/Sheets
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** CSV بترميز يُفتح عربياً في Excel (يضاف BOM عند التنزيل). */
export function toCsv(entries: FundEntry[]): string {
  const header = ["التاريخ", "البيان", "النوع", "الحركة", "التصنيف", "المبلغ", "ملاحظة"];
  const rows = entries.map((e) => [
    entryDay(e),
    e.title,
    e.category === "cash" ? "نقدي" : "لوجستي",
    e.direction === "in" ? "وارد" : "صادر",
    typeLabel(e.expense_type),
    num(e.amount),
    e.note ?? "",
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}

export const formatAmount = (n: number) =>
  new Intl.NumberFormat("ar-u-nu-latn", { maximumFractionDigits: 2 }).format(n);
