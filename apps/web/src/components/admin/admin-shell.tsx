"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import {
  ArrowUpRight,
  ClipboardCheck,
  Gauge,
  Inbox,
  Layers,
  Loader2,
  LogOut,
  Rss,
  Scale,
  Shield,
  Users,
} from "lucide-react";
import { apiFetch } from "../../lib/api-client";
import { cn } from "@/lib/utils";

interface SessionResponse {
  user: {
    id: string;
    email: string;
    name: string;
    role: string;
  };
}

interface NavItem {
  href: string;
  label: string;
  icon: typeof Gauge;
}

interface NavGroup {
  label: string;
  items: readonly NavItem[];
}

/**
 * Grouped so the sidebar reads as the newsroom's workflow — what came in, what it became,
 * what an editor must decide — rather than as an alphabetical list of screens.
 */
const NAV_GROUPS: readonly NavGroup[] = [
  {
    label: "Newsroom",
    items: [
      { href: "/admin", label: "Overview", icon: Gauge },
      { href: "/admin/news", label: "Incoming news", icon: Inbox },
      { href: "/admin/stories", label: "Stories", icon: Layers },
    ],
  },
  {
    label: "Editorial",
    items: [
      { href: "/admin/reports", label: "Review queue", icon: ClipboardCheck },
      { href: "/admin/policies", label: "Policies", icon: Scale },
    ],
  },
  {
    label: "Configuration",
    items: [
      { href: "/admin/sources", label: "Sources", icon: Rss },
      { href: "/admin/teams", label: "Teams", icon: Users },
      { href: "/admin/operations", label: "Jobs & operations", icon: Shield },
    ],
  },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();

  const isLoginPage = pathname === "/admin/login";

  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin", "session"],
    queryFn: () => apiFetch<SessionResponse>("/api/v1/admin/auth/session"),
    enabled: !isLoginPage,
    retry: false,
  });

  useEffect(() => {
    if (!isLoginPage && !isLoading && (isError || !data?.user)) {
      router.replace("/admin/login");
    }
  }, [isLoginPage, isLoading, isError, data, router]);

  if (isLoginPage) {
    return <>{children}</>;
  }

  if (isLoading || !data?.user) {
    return (
      <div className="text-muted-foreground flex min-h-screen items-center justify-center gap-2.5 text-sm">
        <Loader2 className="size-4 animate-spin" aria-hidden />
        Verifying administrator session…
      </div>
    );
  }

  async function handleLogout() {
    await apiFetch("/api/v1/admin/auth/logout", { method: "POST" });
    queryClient.clear();
    router.replace("/admin/login");
  }

  const user = data.user;
  const initials = user.name
    .split(" ")
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="bg-background flex min-h-screen">
      {/*
       * The inverted ink panel the public site uses for its footer. It gives the console a
       * clear "you are behind the scenes" frame without inventing a second palette.
       */}
      <aside className="panel-ink sticky top-0 hidden h-screen w-64 shrink-0 flex-col justify-between px-5 py-6 lg:flex">
        <div className="space-y-8">
          <div className="space-y-3">
            <Link href="/" className="group flex items-center gap-2.5">
              <span className="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-[var(--radius-compact)] font-mono text-xs font-semibold">
                FR
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">AI Football Reporter</span>
                <span className="text-secondary-foreground/55 flex items-center gap-1 text-xs">
                  View public site
                  <ArrowUpRight className="size-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </span>
              </span>
            </Link>
            <p className="eyebrow text-primary/90">Editorial console</p>
          </div>

          <nav className="space-y-6">
            {NAV_GROUPS.map((group) => (
              <div key={group.label} className="space-y-1.5">
                <p className="eyebrow text-secondary-foreground/40 px-3">{group.label}</p>
                {group.items.map((item) => {
                  const active =
                    pathname === item.href ||
                    (item.href !== "/admin" && pathname.startsWith(`${item.href}/`));
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2.5 rounded-[var(--radius-compact)] px-3 py-2 text-sm font-medium transition-colors",
                        active
                          ? "bg-secondary-foreground text-secondary"
                          : "text-secondary-foreground/70 hover:bg-secondary-foreground/10 hover:text-secondary-foreground",
                      )}
                    >
                      <Icon className="size-4 shrink-0" aria-hidden />
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        <div className="border-secondary-foreground/15 space-y-3 border-t pt-4">
          <div className="flex items-center gap-2.5">
            <span className="bg-secondary-foreground/12 text-secondary-foreground flex size-8 shrink-0 items-center justify-center rounded-full font-mono text-xs">
              {initials}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{user.name}</span>
              <span className="text-secondary-foreground/55 block truncate text-xs">
                {user.email}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="text-secondary-foreground/70 hover:bg-secondary-foreground/10 hover:text-secondary-foreground flex w-full items-center gap-2 rounded-[var(--radius-compact)] px-3 py-2 text-sm font-medium transition-colors"
          >
            <LogOut className="size-4" aria-hidden />
            Sign out
          </button>
        </div>
      </aside>

      {/* Below lg the sidebar collapses to a scrolling strip so the console stays usable. */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="panel-ink flex items-center gap-3 overflow-x-auto px-5 py-3 lg:hidden">
          {NAV_GROUPS.flatMap((group) => group.items).map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors",
                  active
                    ? "bg-secondary-foreground text-secondary"
                    : "text-secondary-foreground/70",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </div>

        <main className="min-w-0 flex-1 px-5 py-8 sm:px-8">
          <div className="mx-auto w-full max-w-[82rem]">{children}</div>
        </main>
      </div>
    </div>
  );
}
