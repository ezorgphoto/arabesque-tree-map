import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Pencil, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import {
  breakdownByType,
  cashTotals,
  ENTRY_TYPES,
  entryDay,
  filterByMonth,
  formatAmount,
  logisticsStock,
  monthlySeries,
  toCsv,
  typeLabel,
  type FundCategory,
  type FundDirection,
  type FundEntry,
} from "@/lib/finance";

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

type FormState = {
  id?: string;
  title: string;
  amount: string;
  direction: FundDirection;
  category: FundCategory;
  expense_type: string;
  entry_date: string;
  note: string;
};

const emptyForm = (): FormState => ({
  title: "",
  amount: "",
  direction: "out",
  category: "cash",
  expense_type: "other",
  entry_date: todayIso(),
  note: "",
});

const monthLabel = (key: string) => {
  const [y = 1970, m = 1] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("ar", { month: "short", year: "2-digit" }).format(
    new Date(y, m - 1, 1),
  );
};

export function FinancePanel({
  unit,
  branchId,
  canEdit,
  userId,
}: {
  unit: string;
  branchId?: string | null;
  canEdit: boolean;
  userId: string | null;
}) {
  const qc = useQueryClient();
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [form, setForm] = useState<FormState>(emptyForm);
  const [pendingDelete, setPendingDelete] = useState<FundEntry | null>(null);

  const key = ["fund_entries", unit, branchId ?? "all"];
  const entries = useQuery({
    queryKey: key,
    queryFn: async () => {
      let query = supabase
        .from("fund_entries" as never)
        .select("*")
        .eq("org_unit", unit)
        .order("created_at", { ascending: false });
      if (branchId) query = query.eq("branch_id", branchId);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as FundEntry[];
    },
  });

  const all = useMemo(() => entries.data ?? [], [entries.data]);
  const period = useMemo(() => filterByMonth(all, month), [all, month]);
  const allTime = useMemo(() => cashTotals(all), [all]);
  const periodTotals = useMemo(() => cashTotals(period), [period]);
  const stock = useMemo(() => logisticsStock(all), [all]);
  const series = useMemo(
    () =>
      monthlySeries(all, month === "all" ? todayIso().slice(0, 7) : month, 6).map((p) => ({
        ...p,
        label: monthLabel(p.month),
      })),
    [all, month],
  );
  const expenseRows = useMemo(() => breakdownByType(period, "out"), [period]);
  const incomeRows = useMemo(() => breakdownByType(period, "in"), [period]);
  const sorted = useMemo(
    () =>
      [...period].sort(
        (a, b) =>
          entryDay(b).localeCompare(entryDay(a)) || b.created_at.localeCompare(a.created_at),
      ),
    [period],
  );

  const save = useMutation({
    mutationFn: async (f: FormState) => {
      const amount = Number(f.amount);
      if (!f.title.trim()) throw new Error("اكتب البيان");
      if (!Number.isFinite(amount) || amount <= 0)
        throw new Error("المبلغ يجب أن يكون أكبر من صفر");
      const row = {
        org_unit: unit,
        branch_id: branchId ?? null,
        direction: f.direction,
        category: f.category,
        amount,
        title: f.title.trim(),
        note: f.note.trim(),
        entry_date: f.entry_date || todayIso(),
        expense_type: f.category === "cash" ? f.expense_type : "other",
      };
      const table = supabase.from("fund_entries" as never) as unknown as {
        insert: (r: unknown) => Promise<{ error: { message: string } | null }>;
        update: (r: unknown) => {
          eq: (c: string, v: string) => Promise<{ error: { message: string } | null }>;
        };
      };
      const { error } = f.id
        ? await table.update(row).eq("id", f.id)
        : await table.insert({ ...row, created_by: userId });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      setForm(emptyForm());
      void qc.invalidateQueries({ queryKey: key });
      toast.success("سُجّلت الحركة");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const table = supabase.from("fund_entries" as never) as unknown as {
        delete: () => {
          eq: (c: string, v: string) => Promise<{ error: { message: string } | null }>;
        };
      };
      const { error } = await table.delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      setPendingDelete(null);
      void qc.invalidateQueries({ queryKey: key });
      toast.success("حُذفت الحركة");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const exportCsv = () => {
    const blob = new Blob(["\uFEFF" + toCsv(sorted)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `الصندوق-${month === "all" ? "الكل" : month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const startEdit = (e: FundEntry) =>
    setForm({
      id: e.id,
      title: e.title,
      amount: String(e.amount),
      direction: e.direction,
      category: e.category,
      expense_type: e.expense_type || "other",
      entry_date: entryDay(e),
      note: e.note ?? "",
    });

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold">الصندوق والمحاسبة</h2>
          <p className="text-xs text-muted-foreground">
            الرصيد المتوفر يُحسب من كل الحركات النقدية، والإحصائيات تتبع الفترة المختارة.
          </p>
        </div>
        <div className="flex items-end gap-2">
          <div>
            <Label htmlFor="fin-month">الفترة</Label>
            <Input
              id="fin-month"
              type="month"
              value={month === "all" ? "" : month}
              onChange={(e) => setMonth(e.target.value || "all")}
            />
          </div>
          <Button variant="outline" size="sm" onClick={() => setMonth("all")}>
            كل الفترات
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!sorted.length}>
            <Download className="size-4" /> تصدير CSV
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="الرصيد المتوفر الآن"
          value={formatAmount(allTime.balance)}
          tone={allTime.balance < 0 ? "bad" : "good"}
        />
        <Stat label="الوارد (الفترة)" value={formatAmount(periodTotals.income)} tone="good" />
        <Stat label="الصادر (الفترة)" value={formatAmount(periodTotals.expense)} tone="bad" />
        <Stat label="لوجستيات متوفرة" value={formatAmount(stock)} />
      </div>
      <p className="text-xs text-muted-foreground">
        صافي الفترة: <b>{formatAmount(periodTotals.balance)}</b>
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="panel p-4">
          <h3 className="mb-2 text-sm font-extrabold">الوارد والصادر — آخر 6 أشهر</h3>
          <div dir="ltr" className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} width={48} />
                <Tooltip formatter={(v: number) => formatAmount(v)} />
                <Legend />
                <Bar dataKey="income" name="وارد" fill="#0f766e" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expense" name="صادر" fill="#dc2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="panel space-y-4 p-4">
          <Breakdown title="توزيع الصادر حسب التصنيف" rows={expenseRows} color="bg-destructive" />
          <Breakdown title="توزيع الوارد حسب التصنيف" rows={incomeRows} color="bg-emerald-600" />
        </div>
      </div>

      {canEdit && (
        <div className="panel grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <h3 className="text-sm font-extrabold sm:col-span-2 lg:col-span-3">
            {form.id ? "تعديل حركة" : "حركة جديدة"}
          </h3>
          <div className="sm:col-span-2">
            <Label>البيان</Label>
            <Input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>
          <div>
            <Label>المبلغ / الكمية</Label>
            <Input
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
          </div>
          <div>
            <Label>التاريخ</Label>
            <Input
              type="date"
              value={form.entry_date}
              onChange={(e) => setForm({ ...form, entry_date: e.target.value })}
            />
          </div>
          <div>
            <Label>الحركة</Label>
            <Select
              value={form.direction}
              onValueChange={(v) => setForm({ ...form, direction: v as FundDirection })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent dir="rtl">
                <SelectItem value="in">وارد / متوفر</SelectItem>
                <SelectItem value="out">صادر / مستهلك</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>النوع</Label>
            <Select
              value={form.category}
              onValueChange={(v) => setForm({ ...form, category: v as FundCategory })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent dir="rtl">
                <SelectItem value="cash">نقدي</SelectItem>
                <SelectItem value="logistics">لوجستي</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {form.category === "cash" && (
            <div>
              <Label>التصنيف</Label>
              <Select
                value={form.expense_type}
                onValueChange={(v) => setForm({ ...form, expense_type: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  {ENTRY_TYPES.map((t) => (
                    <SelectItem key={t.key} value={t.key}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="sm:col-span-2 lg:col-span-3">
            <Label>ملاحظة</Label>
            <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </div>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
            <Button disabled={save.isPending} onClick={() => save.mutate(form)}>
              {form.id ? "حفظ التعديل" : "تسجيل الحركة"}
            </Button>
            {form.id && (
              <Button variant="outline" onClick={() => setForm(emptyForm())}>
                إلغاء التعديل
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="panel overflow-x-auto p-4">
        <h3 className="mb-2 text-sm font-extrabold">كشف الصندوق ({sorted.length})</h3>
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b text-right text-xs text-muted-foreground">
              <th className="py-1.5 font-semibold">التاريخ</th>
              <th className="font-semibold">البيان</th>
              <th className="font-semibold">التصنيف</th>
              <th className="font-semibold">المبلغ</th>
              {canEdit && <th className="w-20" />}
            </tr>
          </thead>
          <tbody>
            {sorted.map((e) => (
              <tr key={e.id} className="border-b last:border-0">
                <td className="py-1.5 text-xs text-muted-foreground">{entryDay(e)}</td>
                <td className="font-semibold">
                  {e.title}
                  {e.category === "logistics" && (
                    <span className="text-xs text-muted-foreground"> · لوجستي</span>
                  )}
                </td>
                <td className="text-xs">
                  {e.category === "cash" ? typeLabel(e.expense_type) : "—"}
                </td>
                <td
                  className={`font-bold ${e.direction === "in" ? "text-emerald-700" : "text-destructive"}`}
                >
                  {e.direction === "in" ? "+" : "−"}
                  {formatAmount(Number(e.amount))}
                </td>
                {canEdit && (
                  <td className="whitespace-nowrap text-left">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="تعديل"
                      onClick={() => startEdit(e)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="حذف"
                      onClick={() => setPendingDelete(e)}
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </td>
                )}
              </tr>
            ))}
            {!sorted.length && (
              <tr>
                <td colSpan={canEdit ? 5 : 4} className="py-4 text-center text-muted-foreground">
                  {entries.isLoading ? "جارٍ التحميل…" : "لا حركات في هذه الفترة."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Dialog
        open={Boolean(pendingDelete)}
        onOpenChange={(next) => !next && setPendingDelete(null)}
      >
        <DialogContent dir="rtl">
          <DialogHeader>
            <DialogTitle>حذف الحركة؟</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {pendingDelete
              ? `ستُحذف «${pendingDelete.title}» من السجل ويتغير الرصيد تبعاً لذلك.`
              : ""}
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setPendingDelete(null)}>
              إلغاء
            </Button>
            <Button
              variant="destructive"
              disabled={!pendingDelete || remove.isPending}
              onClick={() => pendingDelete && remove.mutate(pendingDelete.id)}
            >
              حذف
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  const color = tone === "good" ? "text-emerald-700" : tone === "bad" ? "text-destructive" : "";
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="text-[11px] font-semibold text-muted-foreground">{label}</p>
      <p className={`mt-1 text-2xl font-extrabold ${color}`}>{value}</p>
    </div>
  );
}

function Breakdown({
  title,
  rows,
  color,
}: {
  title: string;
  rows: { type: string; label: string; total: number; share: number }[];
  color: string;
}) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-extrabold">{title}</h3>
      {rows.length ? (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.type}>
              <div className="flex justify-between text-xs">
                <span className="font-semibold">{r.label}</span>
                <span className="text-muted-foreground">
                  {formatAmount(r.total)} · {formatAmount(r.share)}%
                </span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-muted">
                <div
                  className={`h-2 rounded-full ${color}`}
                  style={{ width: `${Math.min(100, r.share)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">لا بيانات في هذه الفترة.</p>
      )}
    </div>
  );
}
