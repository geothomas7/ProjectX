import { ReactNode, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  LayoutDashboard,
  Users,
  ListChecks,
  Activity,
  AlertTriangle,
  Settings as SettingsIcon,
  ArrowLeft,
} from "lucide-react";
import { fetchAdminMe } from "@/lib/admin";
import { useAuth } from "@/contexts/AuthContext";
import { Spinner } from "@/components/ui/spinner";

type NavItem = {
  href: string;
  label: string;
  icon: ReactNode;
  ownerOnly?: boolean;
};

const NAV: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: <LayoutDashboard className="w-4 h-4" /> },
  { href: "/admin/users", label: "Users", icon: <Users className="w-4 h-4" /> },
  { href: "/admin/waitlist", label: "Waitlist", icon: <ListChecks className="w-4 h-4" /> },
  { href: "/admin/ai-usage", label: "AI Usage", icon: <Activity className="w-4 h-4" /> },
  { href: "/admin/errors", label: "Errors", icon: <AlertTriangle className="w-4 h-4" /> },
  { href: "/admin/settings", label: "Settings", icon: <SettingsIcon className="w-4 h-4" />, ownerOnly: true },
];

export function AdminLayout({
  title,
  children,
  requireOwner = false,
}: {
  title: string;
  children: ReactNode;
  /**
   * When true, only is_admin (owner) users may view the wrapped page.
   * Operators get redirected to /admin even if they hit the URL
   * directly. The server still enforces the gate on every endpoint —
   * this just keeps a misleading shell from rendering.
   */
  requireOwner?: boolean;
}) {
  const [location, navigate] = useLocation();
  const { user } = useAuth();

  const me = useQuery({
    queryKey: ["admin", "me"],
    queryFn: fetchAdminMe,
    retry: false,
    staleTime: 60_000,
  });

  // Hard-redirect non-admins back to the dashboard. Server still
  // enforces the role check on every endpoint — this is just to keep
  // the URL clean for users who shouldn't be here.
  useEffect(() => {
    if (me.isError) navigate("/dashboard");
  }, [me.isError, navigate]);

  // Owner-only pages: bounce operators back to the dashboard root.
  useEffect(() => {
    if (me.data && requireOwner && !me.data.isAdmin) navigate("/admin");
  }, [me.data, requireOwner, navigate]);

  if (me.isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface">
        <Spinner />
      </div>
    );
  }
  if (!me.data) return null;
  if (requireOwner && !me.data.isAdmin) return null;

  const visibleNav = NAV.filter((n) => !n.ownerOnly || me.data.isAdmin);

  return (
    <div className="min-h-screen bg-surface flex flex-col">
      <header className="bg-card border-b px-4 sm:px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
            data-testid="link-back-dashboard"
          >
            <ArrowLeft className="w-4 h-4" /> Back to app
          </Link>
          <span className="text-muted-foreground">/</span>
          <span className="font-semibold">CourseAI Admin</span>
        </div>
        <div className="text-sm text-muted-foreground">
          {me.data.fullName || me.data.email}{" "}
          <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-accent/10 text-accent-text">
            {me.data.isAdmin ? "Owner" : "Operator"}
          </span>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        <aside className="w-56 shrink-0 border-r bg-card hidden md:block">
          <nav className="p-3 space-y-1">
            {visibleNav.map((item) => {
              const active =
                item.href === "/admin"
                  ? location === "/admin"
                  : location.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors ${
                    active
                      ? "bg-primary text-primary-foreground"
                      : "hover:bg-muted text-foreground"
                  }`}
                  data-testid={`admin-nav-${item.label.toLowerCase().replace(/\s+/g, "-")}`}
                >
                  {item.icon}
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </aside>

        <main className="flex-1 min-w-0 p-4 sm:p-6 overflow-y-auto">
          <h1 className="text-2xl font-bold mb-6">{title}</h1>
          {children}
        </main>
      </div>

      {/* Mobile nav fallback — full-screen footer bar */}
      <nav
        aria-label="Admin sections"
        className="md:hidden border-t bg-card flex justify-around py-2"
      >
        {visibleNav.map((item) => {
          const active =
            item.href === "/admin"
              ? location === "/admin"
              : location.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center text-xs gap-0.5 px-2 py-1 ${
                active ? "text-primary" : "text-muted-foreground"
              }`}
            >
              {item.icon}
              {item.label}
            </Link>
          );
        })}
      </nav>

      {!user && null}
    </div>
  );
}
