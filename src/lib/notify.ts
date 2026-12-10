import { supabase } from "@/integrations/supabase/client";

/** إشعار داخل التطبيق + محاولة Push للجهاز حتى لو كان التطبيق مغلقاً. */
export async function notifyEmployees(employeeIds: string[], title: string, message: string) {
  const ids = [...new Set(employeeIds.filter(Boolean))];
  if (!ids.length) return;
  const { data, error } = await supabase.from("employees").select("id, user_id").in("id", ids);
  if (error) return;
  const userIds = [...new Set((data ?? []).map((row) => row.user_id).filter((id): id is string => Boolean(id)))];
  if (!userIds.length) return;

  const rows = userIds.map((recipient_user_id) => ({
    title,
    message,
    recipient_user_id,
    is_read: false,
  }));
  const inserted = await supabase.from("notifications").insert(rows as never);
  if (inserted.error) {
    await supabase.from("notifications").insert({ title, message, is_read: false } as never);
  }

  await supabase.functions.invoke("send-push", {
    body: { userIds, title, body: message },
  }).catch(() => undefined);
}

export async function notifyAllAccounts(title: string, message: string) {
  const { data } = await supabase.from("employees").select("id").not("user_id", "is", null);
  await notifyEmployees((data ?? []).map((row) => row.id), title, message);
}
