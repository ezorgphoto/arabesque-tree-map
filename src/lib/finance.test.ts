import { describe, expect, it } from "vitest";

import {
  breakdownByType,
  cashTotals,
  entryDay,
  filterByMonth,
  logisticsStock,
  monthlySeries,
  toCsv,
  type FundEntry,
} from "@/lib/finance";

let n = 0;
const e = (over: Partial<FundEntry>): FundEntry => ({
  id: `e${++n}`,
  org_unit: "اللوجستي والمالي",
  direction: "in",
  category: "cash",
  amount: 0,
  title: "حركة",
  note: "",
  created_at: "2026-12-01T10:00:00Z",
  entry_date: "2026-12-01",
  expense_type: "other",
  ...over,
});

describe("cashTotals", () => {
  it("يحسب الوارد والصادر والرصيد للنقدي فقط", () => {
    const t = cashTotals([
      e({ direction: "in", amount: 1000 }),
      e({ direction: "out", amount: 250.5 }),
      e({ direction: "in", category: "logistics", amount: 99 }),
    ]);
    expect(t).toEqual({ income: 1000, expense: 250.5, balance: 749.5 });
  });

  it("يتجنب أخطاء الفاصلة العائمة ويقبل المبالغ النصية", () => {
    const t = cashTotals([e({ amount: "0.1" }), e({ amount: "0.2" })]);
    expect(t.income).toBe(0.3);
  });

  it("يتجاهل القيم غير الرقمية", () => {
    expect(cashTotals([e({ amount: "abc" })]).income).toBe(0);
  });

  it("الرصيد يكون سالباً عند تجاوز الصادر للوارد", () => {
    expect(cashTotals([e({ amount: 10 }), e({ direction: "out", amount: 30 })]).balance).toBe(-20);
  });
});

describe("logisticsStock", () => {
  it("وارد − صادر للوجستيات فقط", () => {
    expect(
      logisticsStock([
        e({ category: "logistics", amount: 50 }),
        e({ category: "logistics", direction: "out", amount: 15 }),
        e({ category: "cash", amount: 999 }),
      ]),
    ).toBe(35);
  });
});

describe("entryDay / filterByMonth", () => {
  it("يفضّل entry_date ثم يرجع إلى created_at", () => {
    expect(entryDay({ entry_date: "2026-11-30", created_at: "2026-12-01T00:00:00Z" })).toBe(
      "2026-11-30",
    );
    expect(entryDay({ entry_date: null, created_at: "2026-12-01T00:00:00Z" })).toBe("2026-12-01");
  });

  it("يصفّي بالشهر ويعيد الكل عند all", () => {
    const list = [e({ entry_date: "2026-11-30" }), e({ entry_date: "2026-12-02" })];
    expect(filterByMonth(list, "2026-12")).toHaveLength(1);
    expect(filterByMonth(list, "all")).toHaveLength(2);
  });
});

describe("breakdownByType", () => {
  it("يرتّب التصنيفات تنازلياً مع النسب", () => {
    const rows = breakdownByType(
      [
        e({ direction: "out", amount: 300, expense_type: "rent" }),
        e({ direction: "out", amount: 100, expense_type: "supplies" }),
        e({ direction: "out", amount: 100, expense_type: "rent" }),
        e({ direction: "in", amount: 5000, expense_type: "donations" }),
      ],
      "out",
    );
    expect(rows.map((r) => r.type)).toEqual(["rent", "supplies"]);
    expect(rows[0]).toMatchObject({ total: 400, share: 80 });
    expect(rows[1]).toMatchObject({ total: 100, share: 20 });
  });

  it("يعيد مصفوفة فارغة بلا حركات", () => {
    expect(breakdownByType([], "out")).toEqual([]);
  });
});

describe("monthlySeries", () => {
  it("يعيد ستة أشهر متتالية بما فيها الأشهر الخالية، عبر حدود السنة", () => {
    const s = monthlySeries(
      [
        e({ entry_date: "2026-12-05", amount: 100 }),
        e({ entry_date: "2026-10-05", direction: "out", amount: 40 }),
      ],
      "2026-12",
      6,
    );
    expect(s.map((p) => p.month)).toEqual([
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
    expect(s[5]).toMatchObject({ income: 100, expense: 0 });
    expect(s[3]).toMatchObject({ income: 0, expense: 40 });
    expect(s[4]).toMatchObject({ income: 0, expense: 0 });
  });

  it("يتخطى حدود السنة للخلف", () => {
    const s = monthlySeries([], "2027-02", 4);
    expect(s.map((p) => p.month)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});

describe("toCsv", () => {
  it("يضيف ترويسة ويهرّب الفواصل والاقتباسات", () => {
    const csv = toCsv([e({ title: 'شراء "ورق", حبر', amount: 25 })]);
    const [header, row] = csv.split("\r\n");
    expect(header).toContain("المبلغ");
    expect(row).toContain('"شراء ""ورق"", حبر"');
  });

  it("يعطّل الصيغ الخطرة في الخلايا", () => {
    const csv = toCsv([e({ title: '=HYPERLINK("x")' })]);
    expect(csv.split("\r\n")[1]).toContain("'=HYPERLINK");
  });
});
