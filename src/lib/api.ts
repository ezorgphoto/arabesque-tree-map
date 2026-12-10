import { rememberAccessToken, supabase } from "@/integrations/supabase/client";

export type Branch = {
  id: string;
  name: string;
  city: string;
  lat: number;
  lng: number;
  manager: string;
  employees_count: number;
  revenue: number;
  notes: string;
  created_at: string;
};

export type Employee = {
  id: string;
  full_name: string;
  job_title: string;
  department: string;
  email: string;
  phone: string;
  salary: number;
  status: string;
  branch_id: string | null;
  hired_at: string;
  created_at: string;
  // حقول الملف الشخصي والتقييم (تتطلب ترحيل 20260913120000_employees_profile_fields)
  personality_type?: string;
  strengths?: string;
  problems?: string;
  profile_notes?: string;
  intellectual_level?: string;
  religious_level?: string;
  training_level?: string;
  /** ترحيل employees-profile-enrichment */
  studies?: string;
  is_employed?: boolean;
  work_title?: string;
  sharia_program?: string;
  level_notes?: string;
  user_id?: string | null;
  app_role?: "manager" | "deputy" | "supervisor" | "member";
  org_unit?: string;
};

export type ProfileTagOptionRow = {
  id: string;
  category: "strength" | "problem" | "note";
  label: string;
  created_at?: string;
};

export type Task = {
  id: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  assignee: string;
  assignee_id?: string | null;
  due_date: string | null;
  position: number;
  created_at: string;
  project_id?: string | null;
};

export type Project = {
  id: string;
  title: string;
  description: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  manager_id: string | null;
  org_unit: string;
  parent_id: string | null;
  predecessor_id: string | null;
  created_by?: string | null;
  position: number;
  created_at: string;
};

export type OrgNode = {
  id: string;
  title: string;
  person: string;
  department: string;
  notes: string;
  parent_id: string | null;
  position: number;
  created_at: string;
};

export type Attachment = {
  path: string;
  name: string;
  type: string;
  size: number;
};

export type Report = {
  id: string;
  title: string;
  department: string;
  report_type: string;
  status: string;
  priority: string;
  submitted_by: string;
  reviewer: string;
  period_date: string;
  review_notes: string;
  fields: Record<string, string>;
  metrics: Record<string, number>;
  attachments: Attachment[];
  created_at: string;
  updated_at: string;
};

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

async function withSession() {
  if (typeof window === "undefined") return;
  const { data } = await supabase.auth.getSession();
  rememberAccessToken(data.session?.access_token ?? null);
}

export const api = {
  branches: {
    list: async () => {
      await withSession();
      return unwrap<Branch[]>(await supabase.from("branches").select("*").order("created_at"));
    },
    create: async (row: Partial<Branch>) =>
      unwrap(await supabase.from("branches").insert(row as never).select().single()),
    update: async (id: string, row: Partial<Branch>) =>
      unwrap(await supabase.from("branches").update(row as never).eq("id", id).select().single()),
    remove: async (id: string) => {
      const { error } = await supabase.from("branches").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
  },
  employees: {
    list: async () => {
      await withSession();
      const full = await supabase.rpc("employees_for_leadership" as never);
      const missingFn = Boolean(
        full.error &&
          /employees_for_leadership|schema cache|does not exist|PGRST202/i.test(full.error.message),
      );
      if (missingFn) {
        return unwrap<Employee[]>(await supabase.from("employees").select("*").order("created_at"));
      }
      if (!full.error && Array.isArray(full.data) && full.data.length > 0) {
        return full.data as Employee[];
      }
      const safe = await supabase
        .from("employees")
        .select("id, full_name, job_title, department, org_unit, app_role, status, branch_id, hired_at, created_at, user_id")
        .order("created_at");
      if (safe.error) {
        if (!full.error) return (full.data ?? []) as Employee[];
        throw new Error(safe.error.message);
      }
      return (safe.data ?? []) as Employee[];
    },
    create: async (row: Partial<Employee>) =>
      unwrap(
        await supabase
          .from("employees")
          .insert(row as never)
          .select("id, full_name, job_title, department, org_unit, app_role, status, branch_id, hired_at, created_at, user_id")
          .single(),
      ),
    update: async (id: string, row: Partial<Employee>) =>
      unwrap(
        await supabase
          .from("employees")
          .update(row as never)
          .eq("id", id)
          .select("id, full_name, job_title, department, org_unit, app_role, status, branch_id, hired_at, created_at, user_id")
          .single(),
      ),
    remove: async (id: string) => {
      const { error } = await supabase.from("employees").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
  },
  profileTags: {
    list: async () => {
      await withSession();
      const res = await supabase.from("profile_tag_options").select("*").order("label");
      if (res.error) {
        // الجدول غير مُرحَّل بعد — الواجهة تستخدم الافتراضات المحلية
        if (/relation|does not exist|schema cache/i.test(res.error.message)) return [];
        throw new Error(res.error.message);
      }
      return (res.data ?? []) as ProfileTagOptionRow[];
    },
    create: async (row: { category: ProfileTagOptionRow["category"]; label: string }) =>
      unwrap(
        await supabase
          .from("profile_tag_options")
          .insert(row as never)
          .select()
          .single(),
      ),
    remove: async (id: string) => {
      const { error } = await supabase.from("profile_tag_options").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
  },
  tasks: {
    list: async () => {
      await withSession();
      return unwrap<Task[]>(await supabase.from("tasks").select("*").order("position"));
    },
    create: async (row: Partial<Task>) =>
      unwrap(await supabase.from("tasks").insert(row as never).select().single()),
    update: async (id: string, row: Partial<Task>) =>
      unwrap(await supabase.from("tasks").update(row as never).eq("id", id).select().single()),
    remove: async (id: string) => {
      const { error } = await supabase.from("tasks").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
  },
  orgNodes: {
    list: async () => {
      await withSession();
      return unwrap<OrgNode[]>(await supabase.from("org_nodes").select("*").order("position"));
    },
    create: async (row: Partial<OrgNode>) =>
      unwrap(await supabase.from("org_nodes").insert(row as never).select().single()),
    update: async (id: string, row: Partial<OrgNode>) =>
      unwrap(await supabase.from("org_nodes").update(row as never).eq("id", id).select().single()),
    remove: async (id: string) => {
      const { error } = await supabase.from("org_nodes").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
  },
  projects: {
    list: async () => {
      await withSession();
      return unwrap<Project[]>(
        await supabase.from("projects").select("*").order("position").order("created_at"),
      );
    },
    create: async (row: Partial<Project>) =>
      unwrap(await supabase.from("projects").insert(row as never).select().single()),
    update: async (id: string, row: Partial<Project>) =>
      unwrap(await supabase.from("projects").update(row as never).eq("id", id).select().single()),
    remove: async (id: string) => {
      const { error } = await supabase.from("projects").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
  },
  reports: {
    list: async () => {
      await withSession();
      return unwrap<Report[]>(
        (await supabase
          .from("reports")
          .select("*")
          .order("created_at", { ascending: false })) as never,
      );
    },

    create: async (row: Partial<Report>) =>
      unwrap(await supabase.from("reports").insert(row as never).select().single()),
    update: async (id: string, row: Partial<Report>) =>
      unwrap(await supabase.from("reports").update(row as never).eq("id", id).select().single()),
    remove: async (id: string) => {
      const { error } = await supabase.from("reports").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
  },
};

export const REPORT_BUCKET = "report-files";

export async function uploadReportFile(file: File): Promise<Attachment> {
  const safe = file.name.replace(/[^\w.\-\u0600-\u06FF]+/g, "_");
  const path = `${crypto.randomUUID()}-${safe}`;
  const { error } = await supabase.storage.from(REPORT_BUCKET).upload(path, file, {
    cacheControl: "3600",
    upsert: false,
  });
  if (error) throw new Error(error.message);
  return { path, name: file.name, type: file.type, size: file.size };
}

export async function removeReportFile(path: string) {
  await supabase.storage.from(REPORT_BUCKET).remove([path]);
}

export async function reportFileUrl(path: string) {
  const { data, error } = await supabase.storage
    .from(REPORT_BUCKET)
    .createSignedUrl(path, 60 * 60);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}

export const REPORT_STATUSES = [
  { key: "draft", label: "مسودة" },
  { key: "submitted", label: "مُرسل" },
  { key: "in_review", label: "قيد المراجعة" },
  { key: "approved", label: "معتمد" },
  { key: "rejected", label: "مرفوض" },
] as const;

export const REPORT_STATUS_LABELS: Record<string, string> = Object.fromEntries(
  REPORT_STATUSES.map((s) => [s.key, s.label]),
);

export const REPORT_TYPES: Record<string, string> = {
  general: "عام",
  financial: "مالي",
  hr: "موارد بشرية",
  operations: "تشغيلي",
  compliance: "امتثال وجودة",
  marketing: "تسويقي",
};


export const currency = (value: number) =>
  new Intl.NumberFormat("ar-SA", { maximumFractionDigits: 0 }).format(value || 0);

/** @deprecated Prefer TASK_BOARD_COLUMNS from `@/features/tasks/constants` */
export { TASK_BOARD_COLUMNS as TASK_COLUMNS } from "@/features/tasks/constants";

/** Unified priorities (urgent used by executive workflow; kanban uses low/medium/high) */
export const PRIORITIES: Record<string, string> = {
  urgent: "عاجلة",
  high: "عالية",
  medium: "متوسطة",
  low: "منخفضة",
};

export const STATUSES: Record<string, string> = {
  active: "على رأس العمل",
  vacation: "في إجازة",
  suspended: "موقوف",
};

export const PROJECT_STATUSES: Record<string, string> = {
  planned: "مخطط",
  active: "جارٍ",
  paused: "متوقف",
  done: "مكتمل",
};
