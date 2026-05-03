import { useQuery } from "@tanstack/react-query";
import { AdminLayout } from "./AdminLayout";
import { fetchAdminDashboard } from "@/lib/admin";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Users, BookOpen, DollarSign, AlertTriangle, Activity } from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import { useDocumentTitle } from "@/hooks/use-document-title";

function StatCard({
  label,
  value,
  icon,
  hint,
  testId,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  hint?: string;
  testId?: string;
}) {
  return (
    <Card data-testid={testId}>
      <CardHeader className="pb-2 flex flex-row items-center justify-between">
        <CardTitle className="text-sm text-muted-foreground font-normal">
          {label}
        </CardTitle>
        <span className="text-muted-foreground">{icon}</span>
      </CardHeader>
      <CardContent>
        <div className="text-3xl font-bold">{value}</div>
        {hint && (
          <div className="text-xs text-muted-foreground mt-1">{hint}</div>
        )}
      </CardContent>
    </Card>
  );
}

const KIND_LABELS: Record<string, string> = {
  signup: "New signup",
  publish: "Course published",
  ai_error: "AI error",
  safety_flag: "Safety flag",
};

export default function AdminDashboard() {
  useDocumentTitle("Admin · Dashboard");
  const q = useQuery({
    queryKey: ["admin", "dashboard"],
    queryFn: fetchAdminDashboard,
    refetchInterval: 30_000,
  });

  return (
    <AdminLayout title="Dashboard">
      {q.isLoading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : q.isError ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            Couldn’t load dashboard. Try refreshing.
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
            <StatCard
              label="Total users"
              value={q.data!.stats.totalUsers.toLocaleString()}
              icon={<Users className="w-4 h-4" />}
              testId="stat-total-users"
            />
            <StatCard
              label="Active (7d)"
              value={q.data!.stats.active7d.toLocaleString()}
              icon={<Activity className="w-4 h-4" />}
              hint="Distinct users w/ AI activity"
            />
            <StatCard
              label="Courses created (7d)"
              value={q.data!.stats.coursesCreated7d.toLocaleString()}
              icon={<BookOpen className="w-4 h-4" />}
            />
            <StatCard
              label="AI cost (7d)"
              value={`$${q.data!.stats.aiCost7d.toFixed(2)}`}
              icon={<DollarSign className="w-4 h-4" />}
            />
            <StatCard
              label="Error rate (24h)"
              value={`${(q.data!.stats.aiErrorRate24h * 100).toFixed(1)}%`}
              icon={<AlertTriangle className="w-4 h-4" />}
              hint={`${q.data!.stats.aiCalls24h} calls`}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent activity</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {q.data!.activity.length === 0 ? (
                <div className="text-sm text-muted-foreground py-10 text-center">
                  Nothing to show yet.
                </div>
              ) : (
                <ul className="divide-y">
                  {q.data!.activity.map((a, i) => (
                    <li
                      key={i}
                      className="flex items-center justify-between gap-4 px-4 py-3 text-sm"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-medium shrink-0 ${
                            a.kind === "signup"
                              ? "bg-success/10 text-success"
                              : a.kind === "publish"
                                ? "bg-primary/10 text-primary"
                                : a.kind === "safety_flag"
                                  ? "bg-amber-500/10 text-amber-700"
                                  : "bg-destructive/10 text-destructive"
                          }`}
                        >
                          {KIND_LABELS[a.kind] || a.kind}
                        </span>
                        <span className="font-medium truncate">{a.label}</span>
                        {a.detail && (
                          <span className="text-muted-foreground truncate">
                            {a.detail}
                          </span>
                        )}
                      </div>
                      <time
                        title={format(new Date(a.createdAt), "PPpp")}
                        className="text-xs text-muted-foreground shrink-0"
                      >
                        {formatDistanceToNow(new Date(a.createdAt), {
                          addSuffix: true,
                        })}
                      </time>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </AdminLayout>
  );
}
