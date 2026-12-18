import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { isCentralAdminName } from "@/lib/auth";
import { showLocalNotification } from "@/lib/reminders";

/** إشعار داخل التطبيق + محاولة Push للجهاز حتى لو كان التطبيق مغلقاً. */
export async function notifyEmployees(employeeIds: string[], title: string, message: string) {
  const ids = [...new Set(employeeIds.filter(Boolean))];
  if (!ids.length) return;
  const { data, error } = await supabase.from("employees").select("id, user_id").in("id", ids);
  if (error) return;
  const userIds = [...new Set((data ?? []).map((row) => row.user_id).filter((id): id is string => Boolean(id)))];
  if (!userIds.length) return;

  const me = (await supabase.auth.getUser()).data.user?.id;
  const shownHere = me && userIds.includes(me) ? await showLocalNotification(title, message) : false;

  const rows = userIds.map((recipient_user_id) => ({
    title,
    message,
    recipient_user_id,
    is_read: false,
  }));
  const inserted = await supabase.from("notifications").insert(rows as never);
  if (inserted.error && /recipient_user_id|schema cache|column/i.test(inserted.error.message)) {
    await supabase.from("notifications").insert({ title, message, is_read: false } as never);
  }

  const payload = { userIds, title, body: message };
  const pushed = await supabase.functions.invoke("send-reminders", { body: payload }).catch(() => null);
  const sent = Number((pushed?.data as { sent?: number } | null)?.sent ?? 0);
  if (!sent) {
    const second = await supabase.functions.invoke("send-push", { body: payload }).catch(() => null);
    const sent2 = Number((second?.data as { sent?: number } | null)?.sent ?? 0);
    if (!sent2 && !shownHere) {
      toast.message("حُفظ الإشعار داخل التطبيق. لم يصل إشعار الجوال لأن خدمة الإرسال على الخادم لم تُحدَّث بعد.");
    }
  }
}

export async function notifyAllAccounts(title: string, message: string) {
  const userId = (await supabase.auth.getUser()).data.user?.id;
  const me = userId
    ? await supabase.from("employees").select("branch_id, full_name").eq("user_id", userId).maybeSingle()
    : { data: null };
  const { data } = await supabase.from("employees").select("id, branch_id").not("user_id", "is", null);
  const central = isCentralAdminName(me.data?.full_name);
  const ids = (data ?? [])
    .filter((row) => central || (me.data?.branch_id && row.branch_id === me.data.branch_id))
    .map((row) => row.id);
  await notifyEmployees(ids, title, message);
}
