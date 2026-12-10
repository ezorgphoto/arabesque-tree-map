import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { api, TASK_COLUMNS } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { listReports } from "@/lib/reports-hub";
import { DEPARTMENT_LABELS } from "@/lib/report-templates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type FundRow = {
  id: string;
  org_unit: string;
  direction: "in" | "out";
  category: "cash" | "logistics";
  amount: number;
  title: string;
  note: string;
  created_at: string;
};

export const Route = createFileRoute("/committees")({
  component: CommitteesPage,
  head: () => ({
    meta: [{ title: "اللجان | نظام الإدارة التنفيذية" }],
  }),
});

function CommitteesPage() {
  const { profile, isLeadership, canManageTasks } = useAuth();
  const qc = useQueryClient();
  const myUnit = (profile?.org_unit || profile?.department || "").trim();
  const [picked, setPicked] = useState("");
  const [form, setForm] = useState({
    title: "",
    amount: "",
    direction: "in" as "in" | "out",
    category: "cash" as "cash" | "logistics",
    note: "",
  });

  const employees = useQuery({ queryKey: ["employees"], queryFn: api.employees.list });
  const nodes = useQuery({ queryKey: ["org_nodes"], queryFn: api.orgNodes.list });
  const tasks = useQuery({ queryKey: ["tasks"], queryFn: api.tasks.list });
  const projects = useQuery({ queryKey: ["projects"], queryFn: api.projects.list });
  const reports = useQuery({ queryKey: ["reports"], queryFn: listReports });

  const committees = useMemo(() => {
    const fromNodes = (nodes.data ?? [])
      .map((n) => {
        const label = (n.title || n.department || "").trim();
        const keys = [n.title, n.department, n.person].map((s) => (s || "").trim()).filter(Boolean);
        return { id: n.id, label, person: (n.person || "").trim(), notes: n.notes || "", keys };
      })
      .filter((n) => n.label);
    if (fromNodes.length) return fromNodes;
    const seen = new Map<string, { id: string; label: string; person: string; notes: string; keys: string[] }>();
    for (const e of employees.data ?? []) {
      const name = (e.org_unit || e.department || "").trim();
      if (!name || seen.has(name)) continue;
      seen.set(name, { id: `unit:${name}`, label: name, person: "", notes: "", keys: [name] });
    }
    return [...seen.values()];
  }, [nodes.data, employees.data]);

  const visibleCommittees = committees.filter((c) => {
    if (isLeadership || !myUnit) return true;
    return c.keys.some((key) => key === myUnit || key.includes(myUnit) || myUnit.includes(key));
  });
  const current = visibleCommittees.find((c) => c.id === picked) ?? visibleCommittees[0];
  const active = current?.label ?? "";
  const fund = useQuery({
    queryKey: ["fund_entries", active],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("fund_entries")
        .select("*")
        .eq("org_unit", active)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as FundRow[];
    },
    enabled: !!active,
  });
  const people = (employees.data ?? []).filter((e) => {
    if (!current) return false;
    const unit = (e.org_unit || e.department || "").trim();
    const name = e.full_name.trim();
    return current.keys.some((key) => key === unit || key === name || (unit && (key.includes(unit) || unit.includes(key))));
  });
  const peopleIds = new Set(people.map((e) => e.id));
  const unitTasks = (tasks.data ?? []).filter(
    (t) => peopleIds.has(t.assignee_id ?? "") || (t.assignee && people.some((p) => p.full_name === t.assignee)),
  );
  const done = unitTasks.filter((t) => t.status === "done").length;
  const unitProjects = (projects.data ?? []).filter((p) => (p.org_unit || "").trim() === active);
  const unitReports = (reports.data ?? []).filter((r) =>
    peopleIds.has(r.employee_id ?? "") || (DEPARTMENT_LABELS[r.department_type] ?? "").includes(active),
  );

  const cashIn = (fund.data ?? []).filter((f) => f.category === "cash" && f.direction === "in").reduce((s, f) => s + Number(f.amount), 0);
  const cashOut = (fund.data ?? []).filter((f) => f.category === "cash" && f.direction === "out").reduce((s, f) => s + Number(f.amount), 0);
  const logistics = (fund.data ?? []).filter((f) => f.category === "logistics" && f.direction === "in").reduce((s, f) => s + Number(f.amount), 0)
    - (fund.data ?? []).filter((f) => f.category === "logistics" && f.direction === "out").reduce((s, f) => s + Number(f.amount), 0);

  const addFund = useMutation({
    mutationFn: async () => {
      if (!active) throw new Error("اختر اللجنة");
      const { error } = await supabase.from("fund_entries").insert({
        org_unit: active,
        direction: form.direction,
        category: form.category,
        amount: Number(form.amount) || 0,
        title: form.title.trim(),
        note: form.note.trim(),
        created_by: profile?.id ?? null,
      } as never);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      setForm({ title: "", amount: "", direction: "in", category: "cash", note: "" });
      void qc.invalidateQueries({ queryKey: ["fund_entries", active] });
      toast.success("سُجّلت الحركة");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold">لجان العمل</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            مهام اللجنة وتقاريرها وصندوقها، مربوطة بأعضاء القسم.
          </p>
        </div>
      </header>

      {visibleCommittees.length ? (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {visibleCommittees.map((c) => {
            const selected = c.id === current?.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setPicked(c.id)}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-bold ${
                  selected ? "border-primary bg-primary text-primary-foreground" : "bg-card"
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          لا توجد لجان بعد. أضف وحدات الهيكل التنظيمي، أو اكتب اسم القسم في بطاقة الزميل.
        </p>
      )}

      {current?.person ? (
        <p className="text-sm">
          المسؤول في الهيكل: <span className="font-extrabold">{current.person}</span>
          {people.some((p) => p.full_name.trim() === current.person)
            ? " — مربوط بحساب زميل"
            : " — لم يُطابق اسماً في الزملاء بعد"}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card label="الأعضاء" value={String(people.length)} />
        <Card label="مهام منجزة / مسندة" value={`${done} / ${unitTasks.length}`} />
        <Card label="رصيد الصندوق" value={String(cashIn - cashOut)} />
        <Card label="لوجستيات متوفرة" value={String(logistics)} />
      </div>

      <section className="panel p-4">
        <h2 className="font-extrabold">المسؤولون والأعضاء</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {people.map((e) => (
            <li key={e.id}>
              <span className="font-bold">{e.full_name}</span>
              <span className="text-muted-foreground"> — {e.job_title || e.app_role || "عضو"}</span>
            </li>
          ))}
          {!people.length && <li className="text-muted-foreground">لا أعضاء مرتبطون بهذا الاسم في الزملاء.</li>}
        </ul>
      </section>

      <section className="panel p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-extrabold">المهام</h2>
          <Link to="/tasks" className="text-xs font-semibold text-primary">فتح المهام</Link>
        </div>
        <ul className="space-y-1 text-sm">
          {unitTasks.slice(0, 12).map((t) => (
            <li key={t.id} className="flex justify-between gap-2">
              <span className="font-semibold">{t.title}</span>
              <span className="text-muted-foreground">
                {TASK_COLUMNS.find((c) => c.key === t.status)?.label} · {t.assignee}
              </span>
            </li>
          ))}
          {!unitTasks.length && <li className="text-muted-foreground">لا مهام مسندة لأعضاء هذه اللجنة.</li>}
        </ul>
      </section>

      <section className="panel p-4">
        <h2 className="font-extrabold">التقارير والمشاريع</h2>
        <p className="mt-1 text-xs text-muted-foreground">{unitProjects.length} مشروع · {unitReports.length} تقرير مرتبط</p>
        <ul className="mt-2 space-y-1 text-sm">
          {unitProjects.slice(0, 6).map((p) => (
            <li key={p.id}>
              <Link to="/projects/$id" params={{ id: p.id }} className="font-semibold hover:text-primary">
                {p.title}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel space-y-3 p-4">
        <h2 className="font-extrabold">الصندوق واللوجستيات</h2>
        <p className="text-xs text-muted-foreground">وارد {cashIn} · صادر {cashOut}</p>
        {canManageTasks && (
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label>البيان</Label>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div>
              <Label>المبلغ / الكمية</Label>
              <Input type="number" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </div>
            <div>
              <Label>النوع</Label>
              <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v as "cash" | "logistics" })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent dir="rtl">
                  <SelectItem value="cash">نقدي</SelectItem>
                  <SelectItem value="logistics">لوجستي</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>الحركة</Label>
              <Select value={form.direction} onValueChange={(v) => setForm({ ...form, direction: v as "in" | "out" })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent dir="rtl">
                  <SelectItem value="in">وارد / متوفر</SelectItem>
                  <SelectItem value="out">صادر / مستهلك</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Button disabled={!form.title.trim() || addFund.isPending} onClick={() => addFund.mutate()}>
                تسجيل الحركة
              </Button>
            </div>
          </div>
        )}
        <ul className="space-y-1 text-sm">
          {(fund.data ?? []).slice(0, 15).map((f) => (
            <li key={f.id} className="flex justify-between gap-2">
              <span>{f.title} · {f.category === "cash" ? "نقد" : "لوجستي"}</span>
              <span className={f.direction === "in" ? "text-emerald-700" : "text-destructive"}>
                {f.direction === "in" ? "+" : "−"}{f.amount}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Card({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="text-[11px] font-semibold text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-extrabold">{value}</p>
    </div>
  );
}
