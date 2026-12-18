import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  Navigate,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import {
  LayoutDashboard,
  Network,
  Users,
  KanbanSquare,
  MapPin,
  Building2,
  FileBarChart2,
  CalendarRange,
  BrainCircuit,
  NotebookPen,
  MessagesSquare,
  Landmark,
  LogOut,
  Shield,
  ClipboardCheck,
  Radio,
} from "lucide-react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { NotificationBell } from "@/components/NotificationBell";
import { AuthProvider, ROLE_LABEL, useAuth } from "@/lib/auth";
import { colleagueUnit } from "@/lib/org-unit";
import { AuthSessionSkeleton } from "@/components/auth/AuthSessionSkeleton";

const NAV = [
  { to: "/", label: "لوحة القيادة", icon: LayoutDashboard, roles: ["manager", "deputy", "supervisor"] },
  { to: "/tasks", label: "مهامي", icon: KanbanSquare, roles: ["manager", "deputy", "supervisor"] },
  { to: "/planner", label: "المخطط المشترك", icon: CalendarRange, roles: ["manager", "deputy", "supervisor"] },
  { to: "/evaluations", label: "التقييمات", icon: ClipboardCheck, roles: ["manager", "deputy", "supervisor"] },
  { to: "/reports", label: "مركز التقارير", icon: FileBarChart2, roles: ["manager", "deputy", "supervisor"] },
  { to: "/notes", label: "الملاحظات", icon: NotebookPen, roles: ["manager", "deputy", "supervisor"] },
  { to: "/messages", label: "المراسلات", icon: MessagesSquare, roles: ["manager", "deputy", "supervisor"] },
  { to: "/committees", label: "اللجان", icon: Landmark, roles: ["manager", "deputy", "supervisor"] },
  { to: "/employees", label: "الزملاء والاستقطاب", icon: Users, roles: ["manager", "deputy"] },
  { to: "/hierarchy", label: "الهيكل التنظيمي", icon: Network, roles: ["manager", "deputy"] },
  { to: "/permissions", label: "الصلاحيات", icon: Shield, roles: ["manager"] },
  { to: "/command", label: "غرفة التخطيط", icon: Radio, roles: ["manager"] },
  { to: "/map", label: "خريطة الفروع", icon: MapPin, roles: ["manager", "deputy"] },
  { to: "/assistant", label: "المساعد الذكي", icon: BrainCircuit, roles: ["manager", "deputy"] },
] as const;

const NAV_GROUPS = [
  { title: "يومي", paths: ["/", "/tasks", "/planner"] },
  { title: "عملي", paths: ["/evaluations", "/reports", "/notes", "/messages", "/committees"] },
  {
    title: "إدارة",
    paths: [
      "/employees",
      "/hierarchy",
      "/permissions",
      "/command",
      "/map",
      "/assistant",
    ],
  },
] as const;

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold">الصفحة غير موجودة</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          الصفحة التي تبحث عنها غير متاحة أو تم نقلها.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            العودة للرئيسية
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight">تعذّر تحميل هذه الصفحة</h1>
        <p className="mt-2 text-sm text-muted-foreground">حدث خطأ ما، يمكنك المحاولة مرة أخرى.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            إعادة المحاولة
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium transition-colors hover:bg-accent"
          >
            الرئيسية
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "نظام الإدارة التنفيذية" },
      { name: "description", content: "منصة إدارة تنفيذية متكاملة للفروع والموظفين والمهام." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "theme-color", content: "#0f766e" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "الإدارة التنفيذية" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap",
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

const BOOT = `
(function () {
  var stub = {
    h: function () { this.hydrated = true; },
    e: function () { this.streamEnded = true; },
    c: function () {},
    p: function (fn) { this.buffer.push(fn); },
    buffer: [],
    router: { manifest: { routes: {} }, matches: [] }
  };
  self.__TSR_STUB = stub;
  if (!self.$_TSR) self.$_TSR = stub;
  try { sessionStorage.setItem("bootlog", "head"); } catch (e) {}
  var log = console.error;
  console.error = function () {
    try {
      sessionStorage.setItem("bootlog", (sessionStorage.getItem("bootlog") || "") + " | CON " + Array.prototype.join.call(arguments, " ").slice(0, 700));
    } catch (e) {}
    return log.apply(this, arguments);
  };
  function show(msg) {
    setTimeout(function () {
      var text = (document.body && document.body.innerText || "").trim();
      if (text.length > 1) return;
      var box = document.getElementById("boot-error");
      if (!box) {
        box = document.createElement("pre");
        box.id = "boot-error";
        box.setAttribute("dir", "rtl");
        box.style.cssText = "position:fixed;inset:12px;z-index:2147483647;margin:0;padding:16px;overflow:auto;background:#fff;color:#111;border:1px solid #ccc;border-radius:12px;font:14px/1.6 Tahoma,sans-serif;white-space:pre-wrap";
        (document.body || document.documentElement).appendChild(box);
      }
      box.textContent = msg;
    }, 0);
  }
  addEventListener("error", function (e) {
    show((e && e.message) || "تعذّر تشغيل الصفحة");
  });
  addEventListener("unhandledrejection", function (e) {
    var r = e.reason;
    show((r && (r.message || String(r))) || "تعذّر تشغيل الصفحة");
  });
})();
`;

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className="h-full">
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT }} />
        <HeadContent />
      </head>
      <body className="h-full">
        {children}
        <Scripts />
        <script
          dangerouslySetInnerHTML={{
            __html: `if(!self.$_TSR)self.$_TSR=self.__TSR_STUB;try{sessionStorage.setItem("bootlog",(sessionStorage.getItem("bootlog")||"")+" | tail "+(self.$_TSR?"yes":"no"))}catch(e){}`,
          }}
        />
      </body>
    </html>
  );
}

function Shell() {
  const { profile, role, signOut, isCentralAdmin } = useAuth();
  const items = NAV.filter((item) => {
    if (item.to === "/command" || item.to === "/permissions") return isCentralAdmin;
    return Boolean(role && item.roles.includes(role));
  });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const mainRef = useRef<HTMLElement>(null);
  const scrollByPath = useRef<Record<string, number>>({});

  useLayoutEffect(() => {
    const el = mainRef.current;
    if (el) el.scrollTop = scrollByPath.current[pathname] ?? 0;
  }, [pathname]);

  return (
    <div className="flex h-svh overflow-hidden bg-background">
      <aside className="hidden h-full w-[15.25rem] shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex">
        <div className="flex items-center gap-3 px-4 py-5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
            <Building2 className="size-4" />
          </div>
          <div>
            <p className="text-sm font-extrabold leading-tight">نظام الإدارة</p>
            <p className="text-[11px] text-sidebar-foreground/55">التنفيذية</p>
          </div>
        </div>
        <nav className="no-scrollbar flex-1 space-y-4 overflow-y-auto px-2 pb-3">
          {NAV_GROUPS.map((group) => {
            const groupItems = items.filter((item) =>
              (group.paths as readonly string[]).includes(item.to),
            );
            if (!groupItems.length) return null;
            return (
              <div key={group.title} className="space-y-0.5">
                <p className="px-3 pb-1 text-[10px] font-bold text-sidebar-foreground/40">
                  {group.title}
                </p>
                {groupItems.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    activeOptions={{ exact: item.to === "/" }}
                    className="flex items-center gap-2.5 rounded-md px-3 py-1.5 text-[13px] font-semibold text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    activeProps={{
                      className:
                        "bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary hover:text-sidebar-primary-foreground",
                    }}
                  >
                    <item.icon className="size-4 shrink-0" />
                    {item.label}
                  </Link>
                ))}
              </div>
            );
          })}
        </nav>
        <button
          type="button"
          onClick={() => void signOut()}
          className="mx-3 mb-4 flex items-center gap-2 rounded-md px-3 py-2 text-xs font-semibold text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <LogOut className="size-3.5" /> خروج
        </button>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b bg-card px-4 py-3 md:px-6">
          <div className="min-w-0">
            <p className="truncate text-sm font-extrabold">{profile?.full_name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {role ? ROLE_LABEL[role] : ""}
              {colleagueUnit(profile ?? {}) ? ` · ${colleagueUnit(profile ?? {})}` : ""}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <NotificationBell />
            <button
              type="button"
              className="text-xs font-semibold text-muted-foreground md:hidden"
              onClick={() => void signOut()}
            >
              خروج
            </button>
          </div>
        </header>
        <nav className="no-scrollbar grid shrink-0 grid-cols-3 gap-1 border-b bg-card p-2 md:hidden">
          {items.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              activeOptions={{ exact: item.to === "/" }}
              className="truncate rounded-md px-2 py-2 text-center text-[11px] font-semibold text-muted-foreground"
              activeProps={{ className: "bg-primary text-primary-foreground" }}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <main
          ref={mainRef}
          onScroll={(e) => {
            scrollByPath.current[pathname] = e.currentTarget.scrollTop;
          }}
          className="no-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto p-4 md:p-6"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function UnlinkedAccount() {
  const { signOut } = useAuth();
  return (
    <div className="mx-auto max-w-md space-y-3 p-8 text-center">
      <h1 className="text-xl font-extrabold">الحساب غير مربوط بموظف</h1>
      <p className="text-sm text-muted-foreground">
        اطلب من مسؤول العمل إدخال نفس بريدك في بطاقة الموظف ثم أنشئ الحساب من جديد.
      </p>
      <button type="button" className="text-sm font-semibold text-primary" onClick={() => void signOut()}>
        خروج
      </button>
    </div>
  );
}

function MemberNoAccount() {
  const { signOut } = useAuth();
  return (
    <div className="mx-auto max-w-md space-y-3 p-8 text-center">
      <h1 className="text-xl font-extrabold">العضو لا يملك حساب دخول</h1>
      <p className="text-sm text-muted-foreground">
        الحسابات للمسؤول والنائب ومشرف اللجنة فقط. الأعضاء يُدارون من البطاقات ويُسند إليهم العمل دون دخول.
      </p>
      <button type="button" className="text-sm font-semibold text-primary" onClick={() => void signOut()}>
        خروج
      </button>
    </div>
  );
}

function AuthGate() {
  const { loading, session, profile, role } = useAuth();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isLogin = pathname === "/login";

  // انتظر اكتمال الجلسة+الملف قبل عرض الصفحات حتى لا تظهر قوائم فارغة للمشرف
  if (loading) {
    return <AuthSessionSkeleton />;
  }
  if (!session && !isLogin) return <Navigate to="/login" />;
  if (session && isLogin) return <Navigate to="/" />;
  if (!session && isLogin) return <Outlet />;
  if (session && !profile) return <UnlinkedAccount />;
  if (role === "member") return <MemberNoAccount />;
  if (profile) return <Shell />;
  return <Shell />;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AuthGate />
        <Toaster position="top-center" richColors dir="rtl" />
      </AuthProvider>
    </QueryClientProvider>
  );
}
