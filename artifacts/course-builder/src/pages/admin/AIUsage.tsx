import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchAiUsage, fetchRouting } from "@/lib/admin";
import { AdminLayout } from "./AdminLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { format } from "date-fns";
import { useDocumentTitle } from "@/hooks/use-document-title";

export default function AdminAIUsage() {
  useDocumentTitle("Admin · AI Usage");
  const [days, setDays] = useState(7);
  const q = useQuery({
    queryKey: ["admin", "ai-usage", days],
    queryFn: () => fetchAiUsage(days),
  });
  const routing = useQuery({
    queryKey: ["admin", "routing"],
    queryFn: fetchRouting,
    retry: false,
    staleTime: 60_000,
  });
  const pricingByModel = useMemo(() => {
    const m = new Map<string, { inputPer1M: number; outputPer1M: number }>();
    for (const p of routing.data?.pricing ?? []) {
      m.set(`${p.provider}::${p.modelId}`, p);
    }
    return m;
  }, [routing.data]);

  const totalCost = useMemo(
    () =>
      q.data?.rows.reduce((s, r) => s + Number(r.cost_usd || 0), 0) ?? 0,
    [q.data],
  );

  const topUsers = useMemo(() => {
    if (!q.data) return [];
    const map = new Map<
      string,
      { email: string | null; cost: number; calls: number }
    >();
    for (const r of q.data.rows) {
      const k = r.user_id;
      const cur = map.get(k) ?? { email: r.user_email, cost: 0, calls: 0 };
      cur.cost += Number(r.cost_usd || 0);
      cur.calls += Number(r.calls || 0);
      map.set(k, cur);
    }
    return [...map.entries()]
      .map(([id, v]) => ({ id, ...v }))
      .sort((a, b) => b.cost - a.cost)
      .slice(0, 10);
  }, [q.data]);

  const byTask = useMemo(() => {
    if (!q.data) return [];
    const map = new Map<string, { calls: number; cost: number }>();
    for (const r of q.data.rows) {
      const k = r.task_type ?? "unknown";
      const cur = map.get(k) ?? { calls: 0, cost: 0 };
      cur.calls += Number(r.calls || 0);
      cur.cost += Number(r.cost_usd || 0);
      map.set(k, cur);
    }
    return [...map.entries()]
      .map(([task, v]) => ({ task, ...v }))
      .sort((a, b) => b.cost - a.cost);
  }, [q.data]);

  return (
    <AdminLayout title="AI Usage">
      <div className="flex items-center gap-3 mb-4">
        <Select value={String(days)} onValueChange={(v) => setDays(Number(v))}>
          <SelectTrigger className="w-44" data-testid="select-ai-days">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7">Last 7 days</SelectItem>
            <SelectItem value="30">Last 30 days</SelectItem>
            <SelectItem value="90">Last 90 days</SelectItem>
          </SelectContent>
        </Select>
        <div className="ml-auto text-2xl font-bold">
          ${totalCost.toFixed(2)}
          <span className="text-sm font-normal text-muted-foreground ml-2">
            total
          </span>
        </div>
      </div>

      <Card className="mb-4" data-testid="routing-card">
        <CardHeader>
          <CardTitle className="text-base">
            Agent X routing{" "}
            <span className="text-xs font-normal text-muted-foreground">
              (read-only — edit in artifacts/agent-x/src/lib/router.ts)
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {routing.isLoading ? (
            <div className="p-6">
              <Skeleton className="h-32" />
            </div>
          ) : routing.isError ? (
            <div className="p-6 text-sm text-destructive" data-testid="routing-error">
              Couldn’t reach Agent X. The gateway may be down — chat and embed
              calls will fail until it returns.
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Task type</TableHead>
                    <TableHead>Provider</TableHead>
                    <TableHead>Model</TableHead>
                    <TableHead className="text-right">Input / 1M</TableHead>
                    <TableHead className="text-right">Output / 1M</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {routing.data!.rules.map((r) => {
                    const p = pricingByModel.get(`${r.provider}::${r.modelId}`);
                    return (
                      <TableRow key={r.taskType}>
                        <TableCell className="font-mono text-xs">
                          {r.taskType}
                        </TableCell>
                        <TableCell>{r.provider}</TableCell>
                        <TableCell className="text-xs">{r.modelId}</TableCell>
                        <TableCell className="text-right">
                          {p ? `$${p.inputPer1M.toFixed(2)}` : "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          {p ? `$${p.outputPer1M.toFixed(2)}` : "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <div className="px-4 py-3 border-t text-xs text-muted-foreground">
                Resolution order:{" "}
                <span className="font-mono">
                  {routing.data!.resolution.join(" → ")}
                </span>
                {" · "}
                Providers:{" "}
                <span className="font-mono">
                  {routing.data!.providers.join(", ")}
                </span>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {q.isLoading ? (
        <Skeleton className="h-72" />
      ) : q.isError ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            Couldn’t load usage data.
          </CardContent>
        </Card>
      ) : (
        <>
          <Card className="mb-4">
            <CardHeader>
              <CardTitle className="text-base">Cost per day</CardTitle>
            </CardHeader>
            <CardContent className="h-72">
              {q.data!.series.length === 0 ? (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                  No AI calls in this window.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={q.data!.series}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis
                      dataKey="day"
                      tickFormatter={(d) => format(new Date(d), "MMM d")}
                      stroke="hsl(var(--muted-foreground))"
                      fontSize={12}
                    />
                    <YAxis
                      stroke="hsl(var(--muted-foreground))"
                      fontSize={12}
                      tickFormatter={(v) => `$${v.toFixed(2)}`}
                    />
                    <Tooltip
                      formatter={(v: number) => [`$${v.toFixed(4)}`, "Cost"]}
                      labelFormatter={(d) =>
                        format(new Date(d as string), "PPP")
                      }
                    />
                    <Line
                      type="monotone"
                      dataKey="costUsd"
                      stroke="hsl(var(--primary))"
                      strokeWidth={2}
                    />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <div className="grid lg:grid-cols-2 gap-4 mb-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Top 10 users</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>User</TableHead>
                      <TableHead className="text-right">Calls</TableHead>
                      <TableHead className="text-right">Cost</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {topUsers.map((u) => (
                      <TableRow key={u.id}>
                        <TableCell className="font-mono text-xs">
                          {u.email || u.id.slice(0, 8)}
                        </TableCell>
                        <TableCell className="text-right">{u.calls}</TableCell>
                        <TableCell className="text-right">
                          ${u.cost.toFixed(2)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Cost by task type</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Task</TableHead>
                      <TableHead className="text-right">Calls</TableHead>
                      <TableHead className="text-right">Cost</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {byTask.map((t) => (
                      <TableRow key={t.task}>
                        <TableCell>{t.task}</TableCell>
                        <TableCell className="text-right">{t.calls}</TableCell>
                        <TableCell className="text-right">
                          ${t.cost.toFixed(2)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent calls</CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              {q.data!.recent.length === 0 ? (
                <div className="p-10 text-center text-sm text-muted-foreground">
                  No AI calls in this window.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>When</TableHead>
                      <TableHead>User</TableHead>
                      <TableHead>Task</TableHead>
                      <TableHead>Model</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Tokens</TableHead>
                      <TableHead className="text-right">Cost</TableHead>
                      <TableHead className="text-right">Latency</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {q.data!.recent.map((r) => {
                      const tokens =
                        (r.inputTokens ?? 0) + (r.outputTokens ?? 0);
                      const isError = r.status === "error";
                      return (
                        <TableRow
                          key={r.id}
                          data-testid={`ai-call-row-${r.id}`}
                        >
                          <TableCell className="text-xs whitespace-nowrap">
                            {format(new Date(r.createdAt), "MMM d HH:mm")}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {r.userEmail || r.userId.slice(0, 8)}
                          </TableCell>
                          <TableCell>{r.taskType || "—"}</TableCell>
                          <TableCell className="text-xs">
                            {r.modelId || "—"}
                          </TableCell>
                          <TableCell>
                            <span
                              className={
                                isError
                                  ? "text-destructive text-xs font-medium"
                                  : "text-success text-xs font-medium"
                              }
                            >
                              {r.status || "ok"}
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            {tokens.toLocaleString()}
                          </TableCell>
                          <TableCell className="text-right">
                            ${Number(r.costUsd ?? 0).toFixed(4)}
                          </TableCell>
                          <TableCell className="text-right">
                            {r.latencyMs ?? 0}ms
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </AdminLayout>
  );
}
