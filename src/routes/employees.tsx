import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ClipboardList, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { api, STATUSES, TASK_COLUMNS, type Employee } from "@/lib/api";
import { colleagueUnit } from "@/lib/org-unit";
import { RecruitmentReport } from "@/components/RecruitmentReport";
import { inMyBranch, ROLE_LABEL, useAuth } from "@/lib/auth";
import { listReports, formatDate } from "@/lib/reports-hub";
import { DEPARTMENT_LABELS } from "@/lib/report-templates";
import { getMbti, isMbtiCode, MBTI_TYPES, mbtiLabel } from "@/lib/mbti";
import {
  DEFAULT_TAG_LABELS,
  joinTagList,
  LEVEL_DEFINITIONS,
  LEVELS,
  parseTagList,
  type LevelValue,
} from "@/lib/profile-tags";
import { TagMultiSelect } from "@/components/TagMultiSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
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
import { Switch } from "@/components/ui/switch";

export const Route = createFileRoute("/employees")({
  component: EmployeesPage,
  head: () => ({
    meta: [
      { title: "الموظفون | نظام الإدارة التنفيذية" },
      { name: "description", content: "إدارة بيانات الموظفين: إضافة وتعديل وحذف." },
      { property: "og:title", content: "الموظفون | نظام الإدارة التنفيذية" },
      { property: "og:description", content: "إدارة بيانات الموظفين: إضافة وتعديل وحذف." },
    ],
  }),
});

const empty: Partial<Employee> = {
  full_name: "",
  job_title: "",
  department: "",
  email: "",
  phone: "",
  salary: 0,
  status: "active",
  branch_id: null,
  org_unit: "",
  app_role: "member",
};

// الحقول التي يحفظها ملف الموظف
const PROFILE_FIELDS: (keyof Employee)[] = [
  "personality_type",
  "strengths",
  "problems",
  "profile_notes",
  "intellectual_level",
  "religious_level",
  "training_level",
  "studies",
  "is_employed",
  "work_title",
  "sharia_program",
  "level_notes",
];

function EmployeesPage() {
  const { isLeadership, isCentralAdmin, profile: me } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Partial<Employee>>(empty);
  const [term, setTerm] = useState("");
  const [view, setView] = useState<"people" | "recruitment">("people");
  const [profileOpen, setProfileOpen] = useState(false);
  const [profile, setProfile] = useState<Partial<Employee>>({});

  const employees = useQuery({ queryKey: ["employees"], queryFn: api.employees.list });
  const tasks = useQuery({ queryKey: ["tasks"], queryFn: api.tasks.list });
  const branches = useQuery({ queryKey: ["branches"], queryFn: api.branches.list });
  const reports = useQuery({ queryKey: ["reports"], queryFn: listReports });
  const tagOptions = useQuery({ queryKey: ["profile-tags"], queryFn: api.profileTags.list });
  const relatedReports = (reports.data ?? []).filter((r) => r.employee_id === profile.id);

  const tagsByCategory = useMemo(() => {
    const rows = tagOptions.data ?? [];
    const fromDb = (cat: "strength" | "problem" | "note") =>
      rows.filter((t) => t.category === cat).map((t) => t.label);
    return {
      strength: fromDb("strength").length ? fromDb("strength") : DEFAULT_TAG_LABELS.strength,
      problem: fromDb("problem").length ? fromDb("problem") : DEFAULT_TAG_LABELS.problem,
      note: fromDb("note").length ? fromDb("note") : DEFAULT_TAG_LABELS.note,
    };
  }, [tagOptions.data]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["employees"] });

  const save = useMutation({
    mutationFn: async (payload: Partial<Employee>) => {
      const { id, created_at, ...rest } = payload;
      const scoped = isCentralAdmin ? rest : { ...rest, branch_id: me?.branch_id ?? rest.branch_id };
      return id ? api.employees.update(id, scoped) : api.employees.create(scoped);
    },
    onSuccess: () => {
      invalidate();
      setOpen(false);
      toast.success("تم حفظ بيانات الموظف بنجاح");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: api.employees.remove,
    onSuccess: () => {
      invalidate();
      toast.success("تم حذف الموظف");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveProfile = useMutation({
    mutationFn: async (payload: Partial<Employee>) => {
      const { id } = payload;
      if (!id) throw new Error("معرّف الموظف مفقود");
      const patch: Partial<Employee> = {};
      for (const key of PROFILE_FIELDS) {
        if (key === "is_employed") {
          patch.is_employed = Boolean(payload.is_employed);
        } else {
          patch[key] = (payload[key] ?? "") as never;
        }
      }
      return api.employees.update(id, patch);
    },
    onSuccess: () => {
      invalidate();
      setProfileOpen(false);
      toast.success("تم حفظ ملف الموظف");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addTagOption = useMutation({
    mutationFn: async (input: { category: "strength" | "problem" | "note"; label: string }) => {
      try {
        return await api.profileTags.create(input);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "";
        if (/duplicate|unique/i.test(msg)) return null;
        if (/relation|does not exist|schema cache/i.test(msg)) return null;
        throw e;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profile-tags"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const openProfile = (e: Employee) => {
    setProfile(e);
    setProfileOpen(true);
  };

  const setProfileField = (key: keyof Employee, value: string | boolean) =>
    setProfile((p) => ({ ...p, [key]: value }));

  const levelHint = (value?: string) => {
    if (value && value in LEVEL_DEFINITIONS) {
      return LEVEL_DEFINITIONS[value as LevelValue];
    }
    return "اختر مستوى لعرض تعريفه.";
  };

  const rows = (employees.data ?? []).filter(
    (e) =>
      inMyBranch(me, isCentralAdmin, e) &&
      [e.full_name, e.job_title, e.department, e.email, e.org_unit].join(" ").includes(term.trim()),
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold">{isLeadership ? "الزملاء والاستقطاب" : "زملاء القسم"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isLeadership
              ? "بطاقات الزملاء، مهامهم، وتقرير الاستقطاب في صفحة واحدة."
              : "الأعضاء العاملون معك في القسم. لا يمكنك الاطلاع على مهام أو ملفات الآخرين الخاصة."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isLeadership && (
            <div className="flex rounded-lg border bg-card p-1">
              <button
                type="button"
                onClick={() => setView("people")}
                className={`rounded-md px-3 py-1.5 text-sm font-bold ${view === "people" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                الزملاء والمهام
              </button>
              <button
                type="button"
                onClick={() => setView("recruitment")}
                className={`rounded-md px-3 py-1.5 text-sm font-bold ${view === "recruitment" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                الاستقطاب
              </button>
            </div>
          )}
          {isLeadership && view === "people" && (
            <Button
              onClick={() => {
                setForm(empty);
                setOpen(true);
              }}
            >
              <Plus className="size-4" /> إضافة موظف
            </Button>
          )}
        </div>
      </header>

      {employees.error ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm">
          تعذر جلب الأعضاء: {employees.error.message}
        </div>
      ) : null}

      {isLeadership && view === "recruitment" ? (
        <RecruitmentReport />
      ) : (
      <>
      <div className="panel overflow-hidden">
        <div className="border-b p-4">
          <div className="relative max-w-sm">
            <Search className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="ابحث بالاسم أو المهمة..."
              className="pr-9"
            />
          </div>
        </div>
        <ul className="divide-y">
          {rows.map((e) => {
            const unit = colleagueUnit(e);
            const role = e.app_role && e.app_role in ROLE_LABEL ? ROLE_LABEL[e.app_role] : null;
            const mbti = getMbti(e.personality_type);
            return (
              <li key={e.id} className="flex w-full items-center gap-3 px-4 py-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-extrabold text-primary">
                  {e.full_name.trim().slice(0, 1)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-extrabold">{e.full_name}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    {e.job_title || "بدون مسمى"}
                    {unit && unit !== "عام" ? ` · ${unit}` : ""}
                    {mbti ? ` · ${mbti.code}` : ""}
                  </p>
                </div>
                {mbti ? (
                  <Badge variant="outline" className="hidden shrink-0 font-mono text-[10px] sm:inline-flex">
                    {mbti.code}
                  </Badge>
                ) : null}
                {role ? (
                  <span className="hidden shrink-0 text-xs font-semibold text-muted-foreground md:block">
                    {role}
                  </span>
                ) : null}
                <Badge variant={e.status === "active" ? "default" : "secondary"}>
                  {STATUSES[e.status] ?? e.status}
                </Badge>
                {isLeadership && (
                  <div className="flex shrink-0 gap-0.5">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="الملف الشخصي والتقييم"
                      title="الملف الشخصي والتقييم"
                      onClick={() => openProfile(e)}
                    >
                      <ClipboardList className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="تعديل"
                      onClick={() => {
                        setForm(e);
                        setOpen(true);
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    {isLeadership && (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="حذف"
                        onClick={() => {
                          if (confirm(`حذف ${e.full_name}؟`)) remove.mutate(e.id);
                        }}
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
          {!rows.length && (
            <li className="px-4 py-10 text-center text-sm text-muted-foreground">لا يوجد أعضاء مطابقون.</li>
          )}
        </ul>
      </div>

      <section className="panel p-4">
        <h2 className="font-extrabold">مهام الزملاء</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {(tasks.data ?? [])
            .filter((t) => {
              const ids = new Set(rows.map((e) => e.id));
              const names = new Set(rows.map((e) => e.full_name));
              return ids.has(t.assignee_id ?? "") || names.has(t.assignee ?? "");
            })
            .slice(0, 20)
            .map((t) => (
              <li key={t.id} className="flex flex-wrap justify-between gap-2">
                <span className="font-semibold">{t.title}</span>
                <span className="text-muted-foreground">
                  {TASK_COLUMNS.find((c) => c.key === t.status)?.label} · {t.assignee || "بدون إسناد"}
                </span>
              </li>
            ))}
          {!(tasks.data ?? []).some((t) => {
            const ids = new Set(rows.map((e) => e.id));
            const names = new Set(rows.map((e) => e.full_name));
            return ids.has(t.assignee_id ?? "") || names.has(t.assignee ?? "");
          }) && <li className="text-muted-foreground">لا مهام مسندة لهؤلاء الزملاء.</li>}
        </ul>
      </section>
      </>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent dir="rtl" className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{form.id ? "تعديل بيانات موظف" : "إضافة موظف جديد"}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label>الاسم الكامل</Label>
              <Input
                value={form.full_name ?? ""}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                placeholder="مثال: أحمد العتيبي"
              />
            </div>
            <div>
              <Label>المسمى الوظيفي</Label>
              <Input
                value={form.job_title ?? ""}
                onChange={(e) => setForm({ ...form, job_title: e.target.value })}
                placeholder="مدير مشاريع"
              />
            </div>
            <div>
              <Label>القسم (نفس الاسم يظهر في اللجان)</Label>
              <Input
                list="colleague-units"
                value={form.org_unit ?? form.department ?? ""}
                onChange={(e) => setForm({ ...form, org_unit: e.target.value, department: e.target.value })}
                placeholder="اللوجستي والمالي"
              />
              <datalist id="colleague-units">
                {[...new Set((employees.data ?? []).map((row) => colleagueUnit(row)).filter(Boolean))].map(
                  (name) => (
                    <option key={name} value={name} />
                  ),
                )}
              </datalist>
            </div>
            <div>
              <Label>البريد الإلكتروني (لحساب الدخول)</Label>
              <Input
                dir="ltr"
                value={form.email ?? ""}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="name@example.com"
              />
            </div>
            <div>
              <Label>رقم الجوال</Label>
              <Input
                value={form.phone ?? ""}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="05xxxxxxxx"
              />
            </div>
            <div>
              <Label>الراتب</Label>
              <Input
                type="number"
                value={String(form.salary ?? 0)}
                onChange={(e) => setForm({ ...form, salary: Number(e.target.value) })}
              />
            </div>
            <div>
              <Label>الحالة</Label>
              <Select
                value={form.status ?? "active"}
                onValueChange={(v) => setForm({ ...form, status: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  {Object.entries(STATUSES).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>الصلاحية</Label>
              <Select
                value={form.app_role ?? "member"}
                onValueChange={(v) => setForm({ ...form, app_role: v as Employee["app_role"] })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  <SelectItem value="member">عضو</SelectItem>
                  <SelectItem value="supervisor">مشرف قسم / لجنة</SelectItem>
                  <SelectItem value="deputy">نائب المسؤول</SelectItem>
                  {isCentralAdmin && <SelectItem value="manager">مسؤول العمل</SelectItem>}
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label>الفرع</Label>
              <Select
                value={form.branch_id ?? "none"}
                onValueChange={(v) => setForm({ ...form, branch_id: v === "none" ? null : v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="اختر الفرع" />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  {isCentralAdmin && <SelectItem value="none">بدون فرع</SelectItem>}
                  {(branches.data ?? []).filter((b) => isCentralAdmin || b.id === me?.branch_id).map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              إلغاء
            </Button>
            <Button
              disabled={!form.full_name?.trim() || save.isPending}
              onClick={() => save.mutate(form)}
            >
              حفظ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
        <DialogContent dir="rtl" className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>المتابعة والتقييم — {profile.full_name}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="space-y-3 rounded-xl border bg-muted/30 p-4">
              <div>
                <Label>نمط الشخصية (MBTI)</Label>
                <Select
                  value={isMbtiCode(profile.personality_type) ? profile.personality_type : "__none__"}
                  onValueChange={(v) =>
                    setProfileField("personality_type", v === "__none__" ? "" : v)
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="اختر أحد الأنماط الـ16..." />
                  </SelectTrigger>
                  <SelectContent dir="rtl" className="max-h-72">
                    <SelectItem value="__none__">غير محدد</SelectItem>
                    {MBTI_TYPES.map((t) => (
                      <SelectItem key={t.code} value={t.code}>
                        {mbtiLabel(t.code)} · {t.groupLabel}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {profile.personality_type && !isMbtiCode(profile.personality_type) ? (
                  <p className="mt-1 text-[11px] text-amber-700">
                    كان محفوظاً نصاً حراً: «{profile.personality_type}» — اختر نمط MBTI لاستبداله.
                  </p>
                ) : null}
              </div>

              {(() => {
                const mbti = getMbti(profile.personality_type);
                if (!mbti) {
                  return (
                    <p className="text-xs text-muted-foreground">
                      اختر نمطاً لعرض تحليل المتابعة والتقييم الخاص به (16 شخصية MBTI).
                    </p>
                  );
                }
                return (
                  <div className="space-y-3 text-sm">
                    <div>
                      <p className="text-[11px] font-bold text-primary">
                        {mbti.code} — {mbti.nameAr}
                        <span className="ms-2 font-normal text-muted-foreground">({mbti.groupLabel})</span>
                      </p>
                      <p className="mt-1 text-muted-foreground">{mbti.summary}</p>
                      <p className="mt-1 text-xs">
                        <span className="font-semibold">أسلوب العمل: </span>
                        {mbti.workStyle}
                      </p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-lg border bg-background p-3">
                        <p className="mb-1 text-[11px] font-extrabold text-emerald-700">نقاط القوة النمطية</p>
                        <ul className="space-y-1 text-xs text-muted-foreground">
                          {mbti.strengths.map((s) => (
                            <li key={s}>• {s}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="rounded-lg border bg-background p-3">
                        <p className="mb-1 text-[11px] font-extrabold text-amber-700">تنبّه أثناء المتابعة</p>
                        <ul className="space-y-1 text-xs text-muted-foreground">
                          {mbti.watchFor.map((s) => (
                            <li key={s}>• {s}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="rounded-lg border bg-background p-3">
                        <p className="mb-1 text-[11px] font-extrabold">كيف تتابعه؟</p>
                        <ul className="space-y-1 text-xs text-muted-foreground">
                          {mbti.followUp.map((s) => (
                            <li key={s}>• {s}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="rounded-lg border bg-background p-3">
                        <p className="mb-1 text-[11px] font-extrabold">على ماذا تقيّمه؟</p>
                        <ul className="space-y-1 text-xs text-muted-foreground">
                          {mbti.evaluateBy.map((s) => (
                            <li key={s}>• {s}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
            <div className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <p className="text-xs font-extrabold">البيانات الدراسية والعملية والشرعية</p>
              </div>
              <div className="sm:col-span-2">
                <Label>ماذا يدرس؟</Label>
                <Input
                  value={profile.studies ?? ""}
                  onChange={(e) => setProfileField("studies", e.target.value)}
                  placeholder="التخصص / المرحلة الدراسية…"
                />
              </div>
              <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/20 px-3 py-2 sm:col-span-2">
                <div>
                  <p className="text-sm font-bold">يعمل حالياً؟</p>
                  <p className="text-[11px] text-muted-foreground">إن كان نعم، أدخل مسمى العمل.</p>
                </div>
                <Switch
                  checked={Boolean(profile.is_employed)}
                  onCheckedChange={(v) => setProfileField("is_employed", v)}
                />
              </div>
              {profile.is_employed ? (
                <div className="sm:col-span-2">
                  <Label>مسمى / مكان العمل</Label>
                  <Input
                    value={profile.work_title ?? ""}
                    onChange={(e) => setProfileField("work_title", e.target.value)}
                    placeholder="مثال: موظف في شركة…"
                  />
                </div>
              ) : null}
              <div className="sm:col-span-2">
                <Label>البرنامج الشرعي الذي يمضي به</Label>
                <Input
                  value={profile.sharia_program ?? ""}
                  onChange={(e) => setProfileField("sharia_program", e.target.value)}
                  placeholder="اسم الكتاب / الدورة / المسار…"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              {(
                [
                  ["intellectual_level", "المستوى الفكري"],
                  ["religious_level", "المستوى الشرعي"],
                  ["training_level", "المستوى التدريبي"],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <Label>{label}</Label>
                  <Select
                    value={profile[key] || undefined}
                    onValueChange={(v) => setProfileField(key, v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="اختر..." />
                    </SelectTrigger>
                    <SelectContent dir="rtl">
                      {LEVELS.map((l) => (
                        <SelectItem key={l} value={l}>
                          {l}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
                    {levelHint(profile[key])}
                  </p>
                </div>
              ))}
            </div>
            <div>
              <Label>مبرّر تحديث المستويات</Label>
              <Textarea
                value={profile.level_notes ?? ""}
                onChange={(e) => setProfileField("level_notes", e.target.value)}
                placeholder="لماذا هذا المستوى الآن؟ (ملاحظات موجزة عند التغيير)"
                rows={2}
              />
            </div>

            <TagMultiSelect
              category="strength"
              options={tagsByCategory.strength}
              selected={parseTagList(profile.strengths)}
              onChange={(next) => setProfileField("strengths", joinTagList(next))}
              onAddOption={(label) => addTagOption.mutateAsync({ category: "strength", label })}
            />
            <TagMultiSelect
              category="problem"
              options={tagsByCategory.problem}
              selected={parseTagList(profile.problems)}
              onChange={(next) => setProfileField("problems", joinTagList(next))}
              onAddOption={(label) => addTagOption.mutateAsync({ category: "problem", label })}
            />
            <TagMultiSelect
              category="note"
              options={tagsByCategory.note}
              selected={parseTagList(profile.profile_notes)}
              onChange={(next) => setProfileField("profile_notes", joinTagList(next))}
              onAddOption={(label) => addTagOption.mutateAsync({ category: "note", label })}
            />
            <div className="border-t pt-3">
              <Label>تقارير الأقسام المرتبطة ({relatedReports.length})</Label>
              <div className="mt-2 max-h-44 space-y-2 overflow-y-auto rounded-lg bg-muted/40 p-2">
                {relatedReports.length === 0 ? (
                  <p className="py-3 text-center text-xs text-muted-foreground">
                    لا توجد تقارير مرتبطة بهذا الموظف بعد. اربط تقريراً به من «مركز التقارير».
                  </p>
                ) : (
                  relatedReports.map((r) => (
                    <div key={r.id} className="rounded-md border bg-background p-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">
                          {DEPARTMENT_LABELS[r.department_type] ?? r.department_type}
                        </span>
                        <span className="text-muted-foreground">{formatDate(r.created_at)}</span>
                      </div>
                      {r.submitter_name && (
                        <p className="mt-0.5 text-muted-foreground">مقدّم: {r.submitter_name}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setProfileOpen(false)}>
              إلغاء
            </Button>
            <Button disabled={saveProfile.isPending} onClick={() => saveProfile.mutate(profile)}>
              حفظ الملف
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
