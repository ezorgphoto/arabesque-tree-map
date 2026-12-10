import { createClient } from "npm:@supabase/supabase-js@2";

const LEAD_MINUTES = 12;
const TZ = "Asia/Damascus";

Deno.serve(async (req) => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const vapidPublic = Deno.env.get("VAPID_PUBLIC_KEY")?.trim();
  const vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY")?.trim();
  const vapidSubject = Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com";
  if (!supabaseUrl || !serviceKey || !vapidPublic || !vapidPrivate) {
    return json({ error: "missing secrets" }, 500);
  }

  const body = req.method === "POST"
    ? await req.json().catch(() => null) as { userIds?: string[]; title?: string; body?: string } | null
    : null;
  const userIds = (body?.userIds ?? []).filter(Boolean);
  const title = (body?.title ?? "إشعار").slice(0, 120);
  const message = (body?.body ?? "").slice(0, 240);
  if (!userIds.length) return json({ sent: 0, reason: "no recipients" });

  const supabase = createClient(supabaseUrl, serviceKey);
  const targeted = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth, user_id")
    .in("user_id", userIds);
  let devices = targeted.error ? [] : (targeted.data ?? []);
  let fallback = false;
  if (!devices.length) {
    const all = await supabase.from("push_subscriptions").select("id, endpoint, p256dh, auth");
    if (all.error) return json({ error: all.error.message }, 500);
    devices = all.data ?? [];
    fallback = true;
  }
  if (!devices.length) return json({ sent: 0, reason: "no registered devices", recipients: userIds.length, fallback });

  const text = JSON.stringify({ title, body: message, url: "/" });
  let sent = 0;
  const errors: string[] = [];
  for (const s of devices) {
    try {
      const res = await sendWebPush(s, text, vapidPublic, vapidPrivate, vapidSubject);
      if (res.ok || res.status === 201) sent++;
      else if (res.status === 404 || res.status === 410) {
        await supabase.from("push_subscriptions").delete().eq("id", s.id);
      } else {
        const t = await res.text().catch(() => "");
        errors.push(String(res.status) + " " + t.slice(0, 120));
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  return json({ sent, devices: devices.length, fallback, errors: errors.slice(0, 6) });
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function localNow() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { weekday: map[get("weekday")] ?? 0, hour: Number(get("hour")), minute: Number(get("minute")) };
}

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64Url(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function concat(chunks: Uint8Array[]) {
  let n = 0;
  for (const c of chunks) n += c.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

async function hmac(key: Uint8Array, data: Uint8Array) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, data);
  return new Uint8Array(sig);
}

async function hkdfExpand(prk: Uint8Array, info: Uint8Array, len: number) {
  const t = await hmac(prk, concat([info, new Uint8Array([1])]));
  return t.slice(0, len);
}

async function importVapidPrivate(privateB64: string, publicB64: string) {
  const pub = b64ToBytes(publicB64);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("bad VAPID public key");
  let d = b64ToBytes(privateB64);
  if (d.length > 32) d = d.slice(-32);
  if (d.length !== 32) throw new Error("bad VAPID private key");
  return await crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", d: bytesToB64Url(d), x: bytesToB64Url(pub.slice(1, 33)), y: bytesToB64Url(pub.slice(33, 65)) },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

async function sendWebPush(
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: string,
  vapidPublic: string,
  vapidPrivate: string,
  subject: string,
) {
  const priv = await importVapidPrivate(vapidPrivate, vapidPublic);
  const enc = new TextEncoder();
  const header = bytesToB64Url(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = bytesToB64Url(enc.encode(JSON.stringify({
    aud: new URL(sub.endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: subject,
  })));
  const sig = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    priv,
    enc.encode(header + "." + claims),
  ));
  const jwt = header + "." + claims + "." + bytesToB64Url(sig);

  const userPubRaw = b64ToBytes(sub.p256dh);
  const userAuth = b64ToBytes(sub.auth);
  const userKey = await crypto.subtle.importKey("raw", userPubRaw, { name: "ECDH", namedCurve: "P-256" }, true, []);
  const local = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", local.publicKey));
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: userKey }, local.privateKey, 256));
  const keyInfo = concat([enc.encode("WebPush: info"), new Uint8Array([0]), userPubRaw, asPub]);
  const ikm = await hkdfExpand(await hmac(userAuth, ecdh), keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk2 = await hmac(salt, ikm);
  const cek = await hkdfExpand(prk2, concat([enc.encode("Content-Encoding: aes128gcm"), new Uint8Array([0])]), 16);
  const nonce = await hkdfExpand(prk2, concat([enc.encode("Content-Encoding: nonce"), new Uint8Array([0])]), 12);
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce },
    aesKey,
    concat([enc.encode(payload), new Uint8Array([2])]),
  ));
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  const body = concat([salt, rs, new Uint8Array([asPub.length]), asPub, cipher]);

  return await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: "vapid t=" + jwt + ", k=" + vapidPublic,
      TTL: "86400",
      Urgency: "high",
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
    },
    body,
  });
}
