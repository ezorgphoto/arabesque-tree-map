import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarClock, ChevronLeft, ChevronRight, FolderKanban, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DAYS,
  HOURS,
  hhmm,
  pad,
  scheduleApi,
  type ScheduleBlock,
} from "@/lib/extras";
import { api, PROJECT_STATUSES, type Project } from "@/lib/api";
import { inMyBranch, useAuth } from "@/lib/auth";
import { colleagueUnit } from "@/lib/org-unit";
import { notifyAllAccounts, notifyEmployees } from "@/lib/notify";
import { blocksOnDate, dateOnly, isoDate } from "@/lib/planner-dates";

export const Route = createFileRoute("/planner")({
  component: PlannerPage,
  head: () => ({
    meta: [
      { title: "المخطط المشترك | نظام الإدارة التنفيذية" },
      {
        name: "description",
        content: "مواعيد مشتركة وعمل الفريق في مكان واحد.",
      },
      { property: "og:title", content: "المخطط المشترك | نظام الإدارة التنفيذية" },
      {
        property: "og:description",
        content: "مواعيد مشتركة وعمل الفريق في مكان واحد.",
      },
    ],
  }),
});

const emptyProject: Partial<Project> = {
  title: "",
  description: "",
  status: "planned",
  org_unit: "",
  parent_id: null,
  predecessor_id: null,
  manager_id: null,
  start_date: null,
  end_date: null,
};

type PlannerView = "week" | "month" | "year";

const VIEW_LABELS: { key: PlannerView; label: string }[] = [
  { key: "week", label: "أسبوع" },
  { key: "month", label: "شهر" },
  { key: "year", label: "سنة" },
];


type BlockForm = Partial<ScheduleBlock> & { repeats_weekly?: boolean };

const emptyBlock = (day: number, hour: number, eventDate: string | null = null): BlockForm => ({
  title: "",
  description: "",
  day_of_week: day,
  start_time: `${pad(hour)}:00`,
  end_time: `${pad(Math.min(hour + 1, 23))}:00`,
  event_date: eventDate,
  repeats_weekly: !eventDate,
});

const palette = [
  "bg-primary/12 border-primary/40 text-primary",
  "bg-emerald-500/12 border-emerald-500/40 text-emerald-700",
  "bg-amber-500/15 border-amber-500/40 text-amber-700",
  "bg-sky-500/12 border-sky-500/40 text-sky-700",
  "bg-violet-500/12 border-violet-500/40 text-violet-700",
];

const colorFor = (title: string) => palette[title.length % palette.length];

const monthLabel = (year: number, month: number) =>
  new Intl.DateTimeFormat("ar", { month: "long", year: "numeric" }).format(new Date(year, month, 1));

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

// شبكة أيام الشهر: تبدأ من الأحد (يطابق day_of_week حيث 0 = الأحد)
function monthMatrix(year: number, month: number): (Date | null)[] {
  const first = new Date(year, month, 1);
  const startPad = first.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < startPad; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function PlannerPage() {
  const { profile, isLeadership, isSupervisor, isCentralAdmin, canManageTasks } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<BlockForm>(emptyBlock(0, 8));
  const [view, setView] = useState<PlannerView>(() => {
    if (typeof window === "undefined") return "week";
    const saved = window.sessionStorage.getItem("planner-view");
    return saved === "month" || saved === "year" || saved === "week" ? saved : "week";
  });
  const [cursor, setCursor] = useState<Date>(() => {
    if (typeof window === "undefined") return new Date();
    const saved = window.sessionStorage.getItem("planner-cursor");
    const parsed = saved ? new Date(saved) : new Date();
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  });
  const [projectOpen, setProjectOpen] = useState(false);
  const [projectForm, setProjectForm] = useState<Partial<Project>>(emptyProject);

  const blocks = useQuery({
    queryKey: ["weekly_schedule"],
    queryFn: scheduleApi.list,
    enabled: !!profile,
  });
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: api.projects.list,
    enabled: !!profile,
  });
  const people = useQuery({
    queryKey: ["employees"],
    queryFn: api.employees.list,
    enabled: !!profile && (isLeadership || isSupervisor),
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: ["weekly_schedule"] });
  const [pendingDelete, setPendingDelete] = useState<ScheduleBlock | null>(null);
  const all = (blocks.data ?? []).filter(
    (b) => isCentralAdmin || !b.branch_id || b.branch_id === profile?.branch_id,
  );
  const pastBlocks = useMemo(() => {
    const today = isoDate(new Date());
    return all.filter((b) => {
      const day = dateOnly(b.event_date);
      return Boolean(day) && day < today;
    });
  }, [all]);
  const branchPeople = (people.data ?? []).filter((e) => inMyBranch(profile, isCentralAdmin, e));
  const branchStaffIds = new Set(branchPeople.map((e) => e.id));
  const roots = useMemo(
    () =>
      (projects.data ?? []).filter(
        (p) =>
          !p.parent_id &&
          (isCentralAdmin ||
            branchStaffIds.has(p.manager_id ?? "") ||
            branchStaffIds.has(p.created_by ?? "")),
      ),
    [projects.data, isCentralAdmin, people.data, profile, isCentralAdmin],
  );
  const canDeleteProject = (p: Project) =>
    isLeadership || p.created_by === profile?.id || p.manager_id === profile?.id;

  const saveProject = useMutation({
    mutationFn: async (row: Partial<Project>) => {
      const person = branchPeople.find((e) => e.id === row.manager_id);
      const created = (await api.projects.create({
        ...row,
        created_by: profile?.id,
        org_unit: row.org_unit || colleagueUnit(person ?? {}) || colleagueUnit(profile ?? {}),
      })) as Project;
      if (row.manager_id) {
        await api.tasks.create({
          title: `مشروع: ${row.title ?? "جديد"}`,
          description: row.description ?? "",
          status: "todo",
          priority: "medium",
          assignee: person?.full_name ?? "",
          assignee_id: row.manager_id,
          due_date: row.end_date ?? null,
          project_id: created.id,
        });
        await notifyEmployees([row.manager_id], "أُسند إليك مشروع", row.title ?? "مشروع جديد");
      }
      return created;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["projects"] });
      setProjectOpen(false);
      toast.success("أُضيف المشروع إلى عمل الفريق");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeProject = useMutation({
    mutationFn: api.projects.remove,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["projects"] });
      toast.success("حُذف المشروع");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  useEffect(() => {
    window.sessionStorage.setItem("planner-view", view);
    window.sessionStorage.setItem("planner-cursor", cursor.toISOString());
  }, [view, cursor]);

  const save = useMutation({
    mutationFn: async (payload: BlockForm) => {
      const { id, created_at, repeats_weekly, ...rest } = payload;
      const eventDate = repeats_weekly ? null : dateOnly(rest.event_date) || null;
      const row = { ...rest, event_date: eventDate, branch_id: rest.branch_id ?? profile?.branch_id ?? null };
      const saved = id ? await scheduleApi.update(id, row) : await scheduleApi.create(row);
      await notifyAllAccounts("تحديث في المخطط", row.title ?? "موعد");
      return saved;
    },
    onSuccess: () => {
      invalidate();
      setOpen(false);
      toast.success("تم حفظ الموعد في المخطط");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: scheduleApi.remove,
    onSuccess: () => {
      invalidate();
      setOpen(false);
      toast.success("تم حذف الموعد");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const openSlot = (day: number, hour: number, eventDate: string | null = null) => {
    if (!canManageTasks) return;
    setForm(emptyBlock(day, hour, eventDate));
    setOpen(true);
  };

  const openEdit = (b: ScheduleBlock) => {
    setForm({
      ...b,
      start_time: hhmm(b.start_time),
      end_time: hhmm(b.end_time),
      event_date: dateOnly(b.event_date) || null,
      repeats_weekly: !b.event_date,
    });
    setOpen(true);
  };

  const weeklyBlocks = useMemo(() => all.filter((b) => !b.event_date), [all]);

  const blockAt = (day: number, hour: number) =>
    weeklyBlocks.find((b) => {
      if (b.day_of_week !== day) return false;
      const start = Number(hhmm(b.start_time).slice(0, 2));
      const end = Number(hhmm(b.end_time).slice(0, 2));
      return hour >= start && hour < Math.max(end, start + 1);
    });

  const isStart = (b: ScheduleBlock, hour: number) =>
    Number(hhmm(b.start_time).slice(0, 2)) === hour;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold">المخطط المشترك</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            مواعيد البرنامج المشتركة وعمل الفريق — يمكن للمشرف إضافة مواعيد ومشاريع.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border bg-muted/40 p-0.5">
            {VIEW_LABELS.map((v) => (
              <button
                key={v.key}
                type="button"
                onClick={() => setView(v.key)}
                className={`rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${
                  view === v.key
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
          {canManageTasks && (
            <Button onClick={() => openSlot(0, 9)}>
              <Plus className="size-4" /> موعد جديد
            </Button>
          )}
        </div>
      </header>

      {view === "week" && (
        <>
          <div className="space-y-2 md:hidden">
            {DAYS.map((d) => {
              const items = weeklyBlocks.filter((b) => b.day_of_week === d.key);
              return (
                <section key={d.key} className="rounded-xl border bg-card p-3">
                  <h3 className="text-sm font-extrabold">{d.label}</h3>
                  <ul className="mt-2 space-y-1">
                    {items.map((b) => (
                      <li key={b.id}>
                        <button type="button" className="text-sm font-semibold" onClick={() => openEdit(b)}>
                          {hhmm(b.start_time)} — {b.title}
                        </button>
                      </li>
                    ))}
                    {!items.length && <li className="text-xs text-muted-foreground">لا مواعيد</li>}
                  </ul>
                </section>
              );
            })}
          </div>
          <div className="panel hidden overflow-x-auto p-2 md:block">
            <div className="min-w-[52rem]">
              <div className="grid grid-cols-[5rem_repeat(7,minmax(0,1fr))] gap-1">
                <div className="sticky top-0 z-10 rounded-md bg-muted/60 p-2 text-center text-xs font-bold">
                  الساعة
                </div>
                {DAYS.map((d) => (
                  <div
                    key={d.key}
                    className="rounded-md bg-muted/60 p-2 text-center text-xs font-bold"
                  >
                    {d.label}
                  </div>
                ))}

                {HOURS.map((hour) => (
                  <div key={hour} className="contents">
                    <div className="flex items-center justify-center rounded-md bg-muted/30 p-2 text-[11px] font-semibold text-muted-foreground">
                      {pad(hour)}:00
                    </div>
                    {DAYS.map((d) => {
                      const b = blockAt(d.key, hour);
                      if (b && !isStart(b, hour)) {
                        return (
                          <div
                            key={`${d.key}-${hour}`}
                            className="rounded-md border border-dashed border-border/60 bg-accent/20"
                          />
                        );
                      }
                      if (b) {
                        return (
                          <button
                            key={`${d.key}-${hour}`}
                            type="button"
                            onClick={() => openEdit(b)}
                            className={`min-h-14 rounded-md border p-2 text-right text-xs font-semibold transition-shadow hover:shadow-md ${colorFor(
                              b.title,
                            )}`}
                          >
                            <span className="block leading-snug">{b.title}</span>
                            <span className="mt-1 block text-[10px] font-medium opacity-75">
                              {hhmm(b.start_time)} — {hhmm(b.end_time)}
                            </span>
                          </button>
                        );
                      }
                      return (
                        <button
                          key={`${d.key}-${hour}`}
                          type="button"
                          onClick={() => openSlot(d.key, hour)}
                          aria-label={`إضافة موعد يوم ${DAYS[d.key]?.label} الساعة ${pad(hour)}:00`}
                          className="group min-h-14 rounded-md border border-transparent bg-background transition-colors hover:border-primary/40 hover:bg-primary/5"
                        >
                          <Plus className="mx-auto size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <section className="panel p-4">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <CalendarClock className="size-4 text-primary" /> المواعيد الأسبوعية المتكررة ({weeklyBlocks.length})
            </h2>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {weeklyBlocks.map((b) => (
                <article key={b.id} className="rounded-xl border bg-background p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold leading-snug">{b.title}</p>
                    {canManageTasks && (
                    <button
                      type="button"
                      onClick={() => setPendingDelete(b)}
                      aria-label="حذف"
                      className="text-muted-foreground transition-colors hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </button>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {DAYS[b.day_of_week]?.label} · {hhmm(b.start_time)} — {hhmm(b.end_time)}
                  </p>
                  {b.description && (
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                      {b.description}
                    </p>
                  )}
                </article>
              ))}
              {!weeklyBlocks.length && (
                <p className="text-sm text-muted-foreground">لا توجد مواعيد أسبوعية متكررة.</p>
              )}
            </div>
          </section>
        </>
      )}

      {view === "month" && (
        <MonthView
          cursor={cursor}
          setCursor={setCursor}
          blocks={all}
          onEdit={openEdit}
          onNew={(date) => openSlot(date.getDay(), 9, isoDate(date))}
        />
      )}

      {view === "year" && (
        <YearView
          year={cursor.getFullYear()}
          blocks={all}
          setYear={(y) => setCursor(new Date(y, cursor.getMonth(), 1))}
          openMonth={(m) => {
            setCursor(new Date(cursor.getFullYear(), m, 1));
            setView("month");
          }}
        />
      )}

      <section className="panel space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-extrabold">
              <FolderKanban className="size-5 text-primary" /> عمل الفريق
            </h2>
            <p className="text-xs text-muted-foreground">مشاريع مشتركة — إضافة وحذف من هنا مباشرة.</p>
          </div>
          <Button
            size="sm"
            onClick={() => {
              setProjectForm({
                ...emptyProject,
                org_unit: colleagueUnit(profile ?? {}),
                manager_id: profile?.id ?? null,
              });
              setProjectOpen(true);
            }}
          >
            <Plus className="size-4" /> مشروع جديد
          </Button>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {roots.map((p) => (
            <div key={p.id} className="rounded-xl border bg-background p-4">
              <div className="flex items-start justify-between gap-2">
                <Link
                  to="/projects/$id"
                  params={{ id: p.id }}
                  className="min-w-0 flex-1 font-extrabold hover:text-primary"
                >
                  {p.title}
                </Link>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="rounded-md bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                    {PROJECT_STATUSES[p.status] ?? p.status}
                  </span>
                  {canDeleteProject(p) && (
                    <button
                      type="button"
                      aria-label="حذف المشروع"
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() => {
                        if (confirm(`حذف المشروع «${p.title}»؟`)) removeProject.mutate(p.id);
                      }}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">
                {p.description || "بدون وصف"}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {p.org_unit || "عام"}
                {p.start_date || p.end_date ? ` · ${p.start_date || "؟"} → ${p.end_date || "؟"}` : ""}
              </p>
            </div>
          ))}
          {!roots.length && (
            <p className="text-sm text-muted-foreground">لا مشاريع بعد — أضف أول مشروع للفريق.</p>
          )}
        </div>
      </section>

      {pastBlocks.length > 0 && (
        <section className="panel p-4">
          <h2 className="text-lg font-bold">مواعيد منتهية ({pastBlocks.length})</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            تبقى في السجل ولا تُحذف إلا بالزر.
          </p>
          <ul className="mt-3 space-y-2">
            {pastBlocks.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
                <span className="min-w-0">
                  <span className="block font-semibold">{b.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {dateOnly(b.event_date)} · {hhmm(b.start_time)}
                  </span>
                </span>
                {canManageTasks && (
                  <Button size="sm" variant="outline" onClick={() => setPendingDelete(b)}>
                    حذف
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Dialog open={Boolean(pendingDelete)} onOpenChange={(next) => !next && setPendingDelete(null)}>
        <DialogContent dir="rtl">
          <DialogHeader>
            <DialogTitle>حذف الموعد؟</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {pendingDelete ? `سيُحذف «${pendingDelete.title}» من المخطط.` : ""}
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setPendingDelete(null)}>
              إلغاء
            </Button>
            <Button
              variant="destructive"
              disabled={!pendingDelete || remove.isPending}
              onClick={() => {
                if (!pendingDelete) return;
                remove.mutate(pendingDelete.id, { onSuccess: () => setPendingDelete(null) });
              }}
            >
              حذف
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent dir="rtl">
          <DialogHeader>
            <DialogTitle>{form.id ? "تعديل الموعد" : "موعد جديد"}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <div>
              <Label htmlFor="block-title">العنوان</Label>
              <Input
                id="block-title"
                value={form.title ?? ""}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="مثال: اجتماع مراجعة الحملة"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-3 flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
                <div>
                  <p className="text-sm font-bold">يتكرر كل أسبوع</p>
                  <p className="text-[11px] text-muted-foreground">
                    مع التكرار يظهر في نفس اليوم من كل أسبوع داخل الشهر والسنة، وبدونه يظهر في التاريخ المحدد فقط.
                  </p>
                </div>
                <input
                  type="checkbox"
                  className="size-4"
                  checked={Boolean(form.repeats_weekly)}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      repeats_weekly: e.target.checked,
                      event_date: e.target.checked ? null : form.event_date || isoDate(cursor),
                    })
                  }
                />
              </div>
              {!form.repeats_weekly && (
                <div className="sm:col-span-3">
                  <Label htmlFor="block-date">التاريخ</Label>
                  <Input
                    id="block-date"
                    type="date"
                    value={dateOnly(form.event_date) || isoDate(cursor)}
                    onChange={(e) => {
                      const value = e.target.value;
                      const picked = value ? new Date(`${value}T12:00:00`) : cursor;
                      setForm({
                        ...form,
                        event_date: value,
                        day_of_week: Number.isNaN(picked.getTime()) ? form.day_of_week : picked.getDay(),
                      });
                    }}
                  />
                </div>
              )}
              <div>
                <Label>اليوم</Label>
                <Select
                  value={String(form.day_of_week ?? 0)}
                  onValueChange={(v) => setForm({ ...form, day_of_week: Number(v) })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent dir="rtl">
                    {DAYS.map((d) => (
                      <SelectItem key={d.key} value={String(d.key)}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="block-start">من</Label>
                <Input
                  id="block-start"
                  type="time"
                  value={hhmm(form.start_time ?? "08:00")}
                  onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="block-end">إلى</Label>
                <Input
                  id="block-end"
                  type="time"
                  value={hhmm(form.end_time ?? "09:00")}
                  onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="block-desc">الوصف</Label>
              <Textarea
                id="block-desc"
                value={form.description ?? ""}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="تفاصيل الموعد أو المخرجات المتوقعة"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            {form.id && (
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => {
                  const current = (blocks.data ?? []).find((b) => b.id === form.id);
                  if (!current) return;
                  setOpen(false);
                  setPendingDelete(current);
                }}
              >
                حذف
              </Button>
            )}
            <Button variant="outline" onClick={() => setOpen(false)}>
              إلغاء
            </Button>
            <Button
              disabled={!form.title?.trim() || save.isPending}
              onClick={() => {
                if (!form.title?.trim()) {
                  toast.error("العنوان مطلوب");
                  return;
                }
                save.mutate(form);
              }}
            >
              حفظ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={projectOpen} onOpenChange={setProjectOpen}>
        <DialogContent dir="rtl">
          <DialogHeader>
            <DialogTitle>مشروع جديد لعمل الفريق</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div>
              <Label>العنوان</Label>
              <Input
                value={projectForm.title ?? ""}
                onChange={(e) => setProjectForm({ ...projectForm, title: e.target.value })}
              />
            </div>
            <div>
              <Label>الوصف</Label>
              <Textarea
                value={projectForm.description ?? ""}
                onChange={(e) => setProjectForm({ ...projectForm, description: e.target.value })}
              />
            </div>
            <div>
              <Label>القسم</Label>
              <Input
                value={projectForm.org_unit ?? ""}
                onChange={(e) => setProjectForm({ ...projectForm, org_unit: e.target.value })}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>البداية</Label>
                <Input
                  type="date"
                  value={projectForm.start_date ?? ""}
                  onChange={(e) =>
                    setProjectForm({ ...projectForm, start_date: e.target.value || null })
                  }
                />
              </div>
              <div>
                <Label>النهاية</Label>
                <Input
                  type="date"
                  value={projectForm.end_date ?? ""}
                  onChange={(e) =>
                    setProjectForm({ ...projectForm, end_date: e.target.value || null })
                  }
                />
              </div>
            </div>
            <div>
              <Label>يسنده إلى</Label>
              <Select
                value={projectForm.manager_id ?? "none"}
                onValueChange={(v) =>
                  setProjectForm({ ...projectForm, manager_id: v === "none" ? null : v })
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="اختر شخصاً" />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  <SelectItem value="none">بدون إسناد بعد</SelectItem>
                  {branchPeople.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setProjectOpen(false)}>
              إلغاء
            </Button>
            <Button
              disabled={!projectForm.title?.trim() || saveProject.isPending}
              onClick={() => saveProject.mutate(projectForm)}
            >
              إنشاء
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MonthView({
  cursor,
  setCursor,
  blocks,
  onEdit,
  onNew,
}: {
  cursor: Date;
  setCursor: (d: Date) => void;
  blocks: ScheduleBlock[];
  onEdit: (b: ScheduleBlock) => void;
  onNew: (date: Date) => void;
}) {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const cells = monthMatrix(year, month);
  const today = new Date();
  const monthCount = cells.reduce((acc, d) => acc + (d ? blocksOnDate(blocks, d).length : 0), 0);

  return (
    <div className="panel p-4">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            aria-label="الشهر السابق"
            onClick={() => setCursor(new Date(year, month - 1, 1))}
          >
            <ChevronRight className="size-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            aria-label="الشهر التالي"
            onClick={() => setCursor(new Date(year, month + 1, 1))}
          >
            <ChevronLeft className="size-4" />
          </Button>
        </div>
        <div className="text-center">
          <h2 className="text-lg font-bold">{monthLabel(year, month)}</h2>
          <p className="text-[11px] text-muted-foreground">{monthCount} موعد خلال الشهر</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setCursor(new Date())}>
          اليوم
        </Button>
      </div>

      <div className="mb-3 grid grid-cols-7 gap-1 md:hidden">
        {DAYS.map((d) => (
          <div key={d.key} className="text-center text-[10px] font-bold text-muted-foreground">
            {d.label.slice(0, 3)}
          </div>
        ))}
        {cells.map((date, i) => {
          if (!date) return <div key={i} />;
          const count = blocksOnDate(blocks, date).length;
          const isToday = sameDay(date, today);
          return (
            <button
              key={i}
              type="button"
              onClick={() => {
                if (!count) onNew(date);
              }}
              className={`flex h-9 flex-col items-center justify-center rounded-md border text-xs font-bold ${
                isToday ? "border-primary bg-primary/10 text-primary" : "border-border"
              }`}
            >
              {date.getDate()}
              {count > 0 && <span className="mt-0.5 size-1.5 rounded-full bg-primary" />}
            </button>
          );
        })}
      </div>
      <ul className="space-y-2 md:hidden">
        {cells
          .filter((date): date is Date => Boolean(date))
          .flatMap((date) => blocksOnDate(blocks, date).map((b) => ({ date, b })))
          .map(({ date, b }) => (
            <li key={`${b.id}-${isoDate(date)}`}>
              <button
                type="button"
                onClick={() => onEdit(b)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border bg-card px-3 py-2 text-right"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-extrabold">{b.title}</span>
                  <span className="block text-xs text-muted-foreground">
                    {date.getDate()} {monthLabel(year, month).split(" ")[0]} · {hhmm(b.start_time)} — {hhmm(b.end_time)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        {monthCount === 0 && (
          <li className="rounded-xl border px-3 py-4 text-center text-sm text-muted-foreground">
            لا مواعيد في هذا الشهر
          </li>
        )}
      </ul>

      <div className="hidden grid-cols-7 gap-1 md:grid">
        {DAYS.map((d) => (
          <div key={d.key} className="p-2 text-center text-xs font-bold text-muted-foreground">
            {d.label}
          </div>
        ))}
        {cells.map((date, i) => {
          if (!date) return <div key={i} className="min-h-24 rounded-md bg-muted/20" />;
          const dayBlocks = blocksOnDate(blocks, date);
          const isToday = sameDay(date, today);
          return (
            <div
              key={i}
              className={`flex min-h-24 flex-col rounded-md border p-1 ${
                isToday ? "border-primary bg-primary/5" : "border-border"
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`text-[11px] font-bold ${
                    isToday ? "text-primary" : "text-muted-foreground"
                  }`}
                >
                  {date.getDate()}
                </span>
                <button
                  type="button"
                  onClick={() => onNew(date)}
                  aria-label="إضافة موعد"
                  className="text-muted-foreground/50 transition-colors hover:text-primary"
                >
                  <Plus className="size-3" />
                </button>
              </div>
              <div className="mt-1 space-y-0.5">
                {dayBlocks.slice(0, 3).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onEdit(b)}
                    title={`${b.title} · ${hhmm(b.start_time)}—${hhmm(b.end_time)}`}
                    className={`block w-full truncate rounded border px-1 py-0.5 text-right text-[10px] font-semibold ${colorFor(
                      b.title,
                    )}`}
                  >
                    {hhmm(b.start_time)} {b.title}
                  </button>
                ))}
                {dayBlocks.length > 3 && (
                  <span className="block px-1 text-[10px] text-muted-foreground">
                    + {dayBlocks.length - 3} أخرى
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function YearView({
  year,
  blocks,
  setYear,
  openMonth,
}: {
  year: number;
  blocks: ScheduleBlock[];
  setYear: (y: number) => void;
  openMonth: (month: number) => void;
}) {

  return (
    <div className="panel p-4">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            aria-label="السنة السابقة"
            onClick={() => setYear(year - 1)}
          >
            <ChevronRight className="size-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            aria-label="السنة التالية"
            onClick={() => setYear(year + 1)}
          >
            <ChevronLeft className="size-4" />
          </Button>
        </div>
        <h2 className="text-lg font-bold">{year}</h2>
        <span className="w-16" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 12 }).map((_, m) => {
          const cells = monthMatrix(year, m);
          const count = cells.reduce((acc, d) => acc + (d ? blocksOnDate(blocks, d).length : 0), 0);
          return (
            <button
              key={m}
              type="button"
              onClick={() => openMonth(m)}
              className="rounded-xl border bg-background p-3 text-right transition-colors hover:border-primary/50 hover:bg-primary/5"
            >
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-bold">
                  {new Intl.DateTimeFormat("ar", { month: "long" }).format(new Date(year, m, 1))}
                </p>
                <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                  {count}
                </span>
              </div>
              <div className="grid grid-cols-7 gap-0.5">
                {DAYS.map((d) => (
                  <span
                    key={d.key}
                    className="text-center text-[8px] text-muted-foreground/70"
                  >
                    {d.label.slice(0, 1)}
                  </span>
                ))}
                {cells.map((date, i) =>
                  date ? (
                    <span
                      key={i}
                      className={`flex aspect-square items-center justify-center rounded text-[9px] ${
                        blocksOnDate(blocks, date).length > 0
                          ? "bg-primary/15 font-bold text-primary"
                          : "text-muted-foreground/60"
                      }`}
                    >
                      {date.getDate()}
                    </span>
                  ) : (
                    <span key={i} />
                  ),
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
