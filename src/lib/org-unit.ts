/** اسم القسم المعتمد: حقل القسم، ثم المسمى الوظيفي إذا كان القسم فارغاً. */
export function colleagueUnit(row: {
  org_unit?: string | null;
  department?: string | null;
  job_title?: string | null;
}): string {
  const clean = (value?: string | null) => (value || "").trim().replace(/\s+/g, " ");
  return clean(row.org_unit) || clean(row.department) || clean(row.job_title);
}
