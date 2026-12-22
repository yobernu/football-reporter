"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { apiFetch } from "../../lib/api-client";

interface SessionResponse {
  user: {
    id: string;
    email: string;
    name: string;
    role: string;
  };
}

const NAV_ITEMS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/news", label: "Incoming News" },
  { href: "/admin/stories", label: "Stories" },
  { href: "/admin/reports", label: "Reports Review" },
  { href: "/admin/policies", label: "Editorial Policies" },
  { href: "/admin/sources", label: "Sources" },
  { href: "/admin/teams", label: "Teams" },
  { href: "/admin/operations", label: "Jobs & Operations" },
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
      <div className="flex min-h-screen items-center justify-center text-sm text-zinc-500">
        Verifying administrator session...
      </div>
    );
  }

  async function handleLogout() {
    await apiFetch("/api/v1/admin/auth/logout", { method: "POST" });
    queryClient.clear();
    router.replace("/admin/login");
  }

  return (
    <div className="flex min-h-screen bg-zinc-50 dark:bg-zinc-950">
      <aside className="flex w-60 flex-col justify-between border-r border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="space-y-6">
          <div>
            <Link href="/" className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">
              AI Football Reporter
            </Link>
            <div className="mt-1 text-base font-semibold">Editorial Console</div>
          </div>
          <nav className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-md px-3 py-2 text-sm font-medium ${
                    active
                      ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                      : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-zinc-200 pt-4 text-xs dark:border-zinc-800">
          <div>
            <div className="font-medium text-zinc-800 dark:text-zinc-200">{data.user.name}</div>
            <div className="text-zinc-500">{data.user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full rounded-md border border-zinc-300 px-3 py-1.5 text-left font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            Sign out
          </button>
        </div>
      </aside>
      <main className="flex-1 p-8">{children}</main>
    </div>
  );
}
