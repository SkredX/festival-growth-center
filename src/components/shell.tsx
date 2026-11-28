"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Bot, Database, LayoutDashboard, ListChecks, Megaphone, Settings, Users } from "lucide-react";
import clsx from "clsx";
import { signOutAction } from "@/app/actions";

const NAV = [
  { href: "/overview", label: "Overview", icon: LayoutDashboard }, { href: "/campaigns", label: "Campaigns", icon: Megaphone },
  { href: "/audience", label: "Audience", icon: Users }, { href: "/execution", label: "Execution", icon: ListChecks },
  { href: "/analyst", label: "AI Growth Analyst", icon: Bot }, { href: "/settings", label: "Settings", icon: Settings },
];

export function Sidebar() {
  const path = usePathname();
  return (
    <aside className="flex w-14 shrink-0 flex-col bg-navy-900 text-slate-300 md:w-56">
      <div className="px-3 py-4 text-sm font-semibold tracking-wide text-white md:px-4"><span className="md:hidden">FO</span><span className="hidden md:inline">FESTIVAL OS</span></div>
      <nav className="flex-1 space-y-0.5 px-1.5">
        {NAV.map((n) => {
          const active = path === n.href || path.startsWith(n.href + "/");
          return (
            <Link key={n.href} href={n.href} title={n.label} className={clsx("flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm", active ? "bg-navy-700 text-white" : "hover:bg-navy-800")}>
              <n.icon size={16} /><span className="hidden md:inline">{n.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="hidden px-4 py-3 text-[11px] text-slate-500 md:block">Growth Command Centre</div>
    </aside>
  );
}

export function Topbar({ email, alertCount, hasHistory, window: win }: { email: string; alertCount: number; hasHistory: boolean; window: string }) {
  const path = usePathname();
  const current = NAV.find((n) => path === n.href || path.startsWith(n.href + "/"))?.label ?? "";
  return (
    <header className="flex h-12 items-center justify-between border-b border-slate-200 bg-white px-4">
      <div className="text-sm font-medium text-slate-700">{current}</div>
      <div className="flex items-center gap-3 text-xs">
        <span className="hidden items-center gap-1 rounded bg-slate-100 px-2 py-1 text-slate-600 sm:flex">{win}</span>
        <span className={clsx("flex items-center gap-1 rounded px-2 py-1", hasHistory ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")}>
          <Database size={12} />{hasHistory ? "Historical actuals loaded" : "No historical data"}
        </span>
        <Link href="/overview#alerts" className="relative text-slate-500 hover:text-slate-800" title="Alerts"><Bell size={16} />
          {alertCount > 0 && <span className="absolute -right-1.5 -top-1.5 rounded-full bg-red-500 px-1 text-[9px] text-white">{alertCount}</span>}
        </Link>
        <span className="hidden text-slate-500 md:inline">{email}</span>
        <form action={signOutAction}><button className="text-slate-500 hover:text-slate-800">Sign out</button></form>
      </div>
    </header>
  );
}
