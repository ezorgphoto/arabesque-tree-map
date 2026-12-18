import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Send } from "lucide-react";

import { api } from "@/lib/api";
import { inMyBranch, useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { notifyEmployees } from "@/lib/notify";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type MessageRow = {
  id: string;
  sender_id: string;
  recipient_id: string | null;
  body: string;
  created_at: string;
};

export const Route = createFileRoute("/messages")({
  component: MessagesPage,
  head: () => ({
    meta: [{ title: "المراسلات | نظام الإدارة التنفيذية" }],
  }),
});

function MessagesPage() {
  const { profile, isCentralAdmin } = useAuth();
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const [to, setTo] = useState("team");

  const people = useQuery({ queryKey: ["employees"], queryFn: api.employees.list });
  const messages = useQuery({
    queryKey: ["messages"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(80);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as MessageRow[];
      if (isCentralAdmin) return rows;
      const staff = new Set(
        ((people.data ?? []) as { id: string; branch_id?: string | null }[])
          .filter((e) => inMyBranch(profile, false, e))
          .map((e) => e.id),
      );
      return rows.filter((m) => staff.has(m.sender_id) || (m.recipient_id != null && staff.has(m.recipient_id)));
    },
    enabled: !!profile && !!people.data,
  });

  const send = useMutation({
    mutationFn: async () => {
      if (!profile?.id) throw new Error("الحساب غير مربوط بموظف");
      const text = body.trim();
      if (!text) throw new Error("اكتب الرسالة");
      const recipientId = to === "team" ? null : to;
      const { error } = await supabase.from("messages").insert({
        sender_id: profile.id,
        recipient_id: recipientId,
        body: text,
        branch_id: profile.branch_id ?? null,
      } as never);
      if (error) throw new Error(error.message);
      const targets =
        recipientId != null
          ? [recipientId]
          : (people.data ?? [])
              .filter((e) => e.id !== profile.id && inMyBranch(profile, isCentralAdmin, e))
              .map((e) => e.id);
      await notifyEmployees(targets, "رسالة جديدة", text.slice(0, 140));
    },
    onSuccess: () => {
      setBody("");
      void qc.invalidateQueries({ queryKey: ["messages"] });
      toast.success("أُرسلت الرسالة");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const nameOf = (id: string | null) =>
    id ? (people.data ?? []).find((e) => e.id === id)?.full_name ?? "زميل" : "الفريق";

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <header>
        <h1 className="text-3xl font-extrabold">المراسلات</h1>
        <p className="mt-1 text-sm text-muted-foreground">رسائل داخل الفريق، مع إشعار للمستلم.</p>
      </header>

      <div className="panel space-y-3 p-4">
        <Select value={to} onValueChange={setTo}>
          <SelectTrigger>
            <SelectValue placeholder="إلى" />
          </SelectTrigger>
          <SelectContent dir="rtl">
            <SelectItem value="team">كل الفريق</SelectItem>
            {(people.data ?? [])
              .filter((e) => e.id !== profile?.id && inMyBranch(profile, isCentralAdmin, e))
              .map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.full_name}
                  {e.org_unit ? ` · ${e.org_unit}` : ""}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={3}
          placeholder="اكتب الرسالة…"
        />
        <Button disabled={send.isPending || !body.trim()} onClick={() => send.mutate()}>
          <Send className="size-4" /> إرسال
        </Button>
      </div>

      <ul className="space-y-2">
        {(messages.data ?? []).map((m) => {
          const mine = m.sender_id === profile?.id;
          return (
            <li key={m.id} className={`rounded-xl border p-3 ${mine ? "bg-primary/5" : "bg-card"}`}>
              <p className="text-xs font-bold text-muted-foreground">
                {nameOf(m.sender_id)} ← {m.recipient_id ? nameOf(m.recipient_id) : "الفريق"}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm">{m.body}</p>
            </li>
          );
        })}
        {!messages.data?.length && (
          <li className="text-sm text-muted-foreground">لا رسائل بعد.</li>
        )}
      </ul>
    </div>
  );
}
