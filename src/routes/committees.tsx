import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api, TASK_COLUMNS } from "@/lib/api";
import { colleagueUnit } from "@/lib/org-unit";
import { inMyBranch, useAuth } from "@/lib/auth";
import { listReports } from "@/lib/reports-hub";
import { DEPARTMENT_LABELS } from "@/lib/report-templates";
import { FinancePanel } from "@/components/finance/FinancePanel";

export const Route = createFileRoute("/committees")({
  component: CommitteesPage,
  head: () => ({
    meta: [{ title: "اللجان | نظام الإدارة التنفيذية" }],
  }),
});

function CommitteesPage() {
  const { profile, isLeadership, isCentralAdmin, canManageTasks } = useAuth();
  const myUnit = colleagueUnit(profile ?? {});
  const [picked, setPicked] = useState("");
  const employees = useQuery({ queryKey: ["employees"], queryFn: api.employees.list });
  const branches = useQuery({ queryKey: ["branches"], queryFn: api.branches.list });
  const tasks = useQuery({ queryKey: ["tasks"], queryFn: api.tasks.list });
  const projects = useQuery({ queryKey: ["projects"], queryFn: api.projects.list });
  const reports = useQuery({ queryKey: ["reports"], queryFn: listReports });
  const staff = (employees.data ?? []).filter((e) => inMyBranch(profile, isCentralAdmin, e));
  const branchName = (id?: string | null) =>
    (id && branches.data?.find((b) => b.id === id)?.name) || "بدون فرع";

  const committees = useMemo(() => {
    const seen = new Map<string, { id: string; label: string; unit: string; branchId: string | null }>();
    for (const e of staff) {
      const name = colleagueUnit(e);
      if (!name) continue;
      const id = isCentralAdmin ? `${e.branch_id ?? "none"}::${name}` : name;
      if (seen.has(id)) continue;
      seen.set(id, {
        id,
        unit: name,
        branchId: e.branch_id ?? null,
        label: isCentralAdmin ? `${name} · ${branchName(e.branch_id)}` : name,
      });
    }
    return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label, "ar"));
  }, [staff, isCentralAdmin, branches.data]);

  const visibleCommittees = committees.filter((c) => isLeadership || !myUnit || c.unit === myUnit);
  const current = visibleCommittees.find((c) => c.id === picked) ?? visibleCommittees[0];
  const active = current?.unit ?? "";
  const financeUnit = /مالي|لوجست/.test(active.replace(/\s/g, ""));
  const people = staff.filter((e) => {
    const unit = colleagueUnit(e);
    if (!active || unit !== active) return false;
    if (isCentralAdmin && current?.branchId) return e.branch_id === current.branchId;
    return true;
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

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold">لجان العمل</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            الأقسام بأسماء قائمة الزملاء. الصندوق يظهر لقسم اللوجستي والمالي فقط.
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
          لا توجد أقسام بعد. اكتب اسم القسم في بطاقة الزميل، مثل: اللوجستي والمالي.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Card label="الأعضاء" value={String(people.length)} />
        <Card label="مهام منجزة / مسندة" value={`${done} / ${unitTasks.length}`} />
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

      {financeUnit && active && (
        <FinancePanel
          unit={active}
          branchId={current?.branchId ?? profile?.branch_id ?? null}
          canEdit={canManageTasks}
          userId={profile?.id ?? null}
        />
      )}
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
