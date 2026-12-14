// اشتراك Web Push — يسجّل الجهاز في push_subscriptions لإشعارات وأنت خارج التطبيق.
// يتطلب: HTTPS + VITE_VAPID_PUBLIC_KEY + تشغيل ترحيل push_subscriptions.

import { supabase } from "@/integrations/supabase/client";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export const pushSupported = (): boolean =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "PushManager" in window;

export function getVapidPublicKey(): string {
  return (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() ?? "";
}

/** يسجّل اشتراك Push في المتصفح ويحفظه في Supabase. */
export async function registerPushSubscription(): Promise<{
  ok: boolean;
  reason?: string;
}> {
  if (!pushSupported()) return { ok: false, reason: "المتصفح لا يدعم Web Push" };

  const vapid = getVapidPublicKey();
  if (!vapid) {
    return {
      ok: false,
      reason: "مفتاح VAPID غير مضبوط (VITE_VAPID_PUBLIC_KEY)",
    };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid) as BufferSource,
      });
    }

    const json = sub.toJSON();
    const endpoint = json.endpoint;
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (!endpoint || !p256dh || !auth) {
      return { ok: false, reason: "تعذّر قراءة مفاتيح الاشتراك" };
    }

    // الجدول غير موجود بعد في الأنواع المولَّدة — نستخدم استدعاءاً مرناً.
    const { data: userData } = await supabase.auth.getUser();
    const { error } = await (supabase as unknown as {
      from: (t: string) => {
        upsert: (
          row: Record<string, string | null>,
          opts: { onConflict: string },
        ) => Promise<{ error: { message: string } | null }>;
      };
    })
      .from("push_subscriptions")
      .upsert(
        {
          endpoint,
          p256dh,
          auth,
          user_agent: navigator.userAgent.slice(0, 300),
          user_id: userData.user?.id ?? null,
        },
        { onConflict: "endpoint" },
      );

    if (error && /user_id|schema cache|column/i.test(error.message)) {
      const retry = await (supabase as unknown as {
        from: (t: string) => {
          upsert: (
            row: Record<string, string | null>,
            opts: { onConflict: string },
          ) => Promise<{ error: { message: string } | null }>;
        };
      })
        .from("push_subscriptions")
        .upsert(
          { endpoint, p256dh, auth, user_agent: navigator.userAgent.slice(0, 300) },
          { onConflict: "endpoint" },
        );
      if (retry.error) return { ok: false, reason: retry.error.message };
      return { ok: true };
    }
    if (error) return { ok: false, reason: error.message };
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      reason: e instanceof Error ? e.message : "فشل تسجيل الاشتراك",
    };
  }
}

/** يرسل إشعار Push حقيقياً من الخادم إلى حسابك ويعيد شرحاً واضحاً لما حدث. */
export async function testServerPush(): Promise<{ ok: boolean; message: string }> {
  if (!getVapidPublicKey()) {
    return { ok: false, message: "مفتاح VAPID غير مضبوط في Vercel (VITE_VAPID_PUBLIC_KEY)" };
  }
  const { data: userData } = await supabase.auth.getUser();
  const me = userData.user?.id;
  if (!me) return { ok: false, message: "لا توجد جلسة دخول" };

  const reg = await registerPushSubscription();
  if (!reg.ok) return { ok: false, message: `تعذّر تسجيل الجهاز: ${reg.reason ?? "سبب غير معروف"}` };

  const res = await supabase.functions.invoke("send-reminders", {
    body: {
      userIds: [me],
      title: "اختبار الإشعارات",
      body: "إن وصلك هذا وأنت خارج التطبيق فالإشعارات تعمل.",
    },
  });
  if (res.error) {
    const status = (res.error as { context?: { status?: number } }).context?.status;
    return {
      ok: false,
      message: `رفض الخادم الطلب (رمز ${status ?? "غير معروف"}). تأكد أنك نشرت آخر نسخة من الدالة send-reminders.`,
    };
  }
  const d = (res.data ?? {}) as {
    sent?: number;
    devices?: number;
    reason?: string;
    error?: string;
    errors?: string[];
  };
  if (d.error) return { ok: false, message: `خطأ من الخادم: ${d.error}` };
  if (d.reason === "no registered devices") {
    return { ok: false, message: "الخادم لا يجد أي جهاز مرتبط بحسابك في جدول push_subscriptions" };
  }
  if (d.errors?.length) {
    return { ok: false, message: `رفضت خدمة الإشعارات الإرسال: ${d.errors[0]}` };
  }
  if (!d.sent) return { ok: false, message: "لم يُرسل أي إشعار" };
  return { ok: true, message: `أُرسل إشعار حقيقي إلى ${d.sent} جهاز. أغلق التطبيق وانتظر ثوانٍ.` };
}
