import { useState } from "react";
import { Link, useParams, useLocation } from "wouter";
import { useGetCourse, useGetCourseAnalytics } from "@workspace/api-client-react";
import type { CourseAnalyticsRange, CourseAnalyticsDropOffItem, CourseAnalyticsRecentSessionsItem } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { ChevronLeft, BarChart3, Eye, Play, CheckCircle2, Trophy } from "lucide-react";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const RANGES: { value: CourseAnalyticsRange; label: string }[] = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "all", label: "All time" },
];

function formatDuration(seconds: number): string {
  if (!seconds || seconds < 1) return "—";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  if (m === 0) return `${s}s`;
  return `${m}m ${s}s`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export default function Analytics() {
  const params = useParams();
  const id = params.id!;
  const [, navigate] = useLocation();
  const [range, setRange] = useState<CourseAnalyticsRange>("30d");

  const { data: course } = useGetCourse(id);
  useDocumentTitle(course ? `${course.title} · Analytics` : "Analytics");

  const { data, isLoading, isError, refetch } = useGetCourseAnalytics(id, { range });

  const completionPct = data ? Math.round((data.completionRate ?? 0) * 100) : 0;
  const quizPct = data?.averageQuizScore != null ? Math.round(data.averageQuizScore * 100) : null;

  return (
    <main id="main-content" className="min-h-screen bg-background">
      <header className="h-14 border-b bg-card flex items-center px-4 gap-3 sticky top-0 z-30">
        <Button variant="ghost" size="sm" onClick={() => navigate(`/course/${id}/edit`)} className="gap-2">
          <ChevronLeft className="w-4 h-4" /> Back to editor
        </Button>
        <div className="flex items-center gap-2 ml-2">
          <BarChart3 className="w-5 h-5 text-primary" aria-hidden="true" />
          <h1 className="text-base font-semibold truncate">
            {course ? course.title : "Course"} · Analytics
          </h1>
        </div>
        <div className="ml-auto">
          <Select value={range} onValueChange={(v) => setRange(v as CourseAnalyticsRange)}>
            <SelectTrigger className="w-44" aria-label="Time range">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RANGES.map(r => (
                <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </header>

      <div className="max-w-6xl mx-auto p-6 space-y-6">
        {isError ? (
          <Card>
            <CardContent className="py-10 text-center space-y-3">
              <p className="text-muted-foreground">We couldn't load analytics for this course.</p>
              <Button onClick={() => refetch()}>Try again</Button>
            </CardContent>
          </Card>
        ) : isLoading || !data ? (
          <div role="status" aria-live="polite" className="grid gap-4 md:grid-cols-4">
            {[0, 1, 2, 3].map(i => (
              <Card key={i}><CardContent className="h-24 animate-pulse bg-muted/30" /></Card>
            ))}
            <span className="sr-only">Loading analytics…</span>
          </div>
        ) : (
          <>
            {/* KPI Cards */}
            <section aria-label="Key metrics" className="grid gap-4 md:grid-cols-4">
              <Card>
                <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Views</CardTitle>
                  <Eye className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold" data-testid="metric-views">{data.views.toLocaleString()}</div>
                  <p className="text-xs text-muted-foreground mt-1">Distinct sessions opened</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Started</CardTitle>
                  <Play className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold" data-testid="metric-started">{data.started.toLocaleString()}</div>
                  <p className="text-xs text-muted-foreground mt-1">Viewed at least one page</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Completion</CardTitle>
                  <CheckCircle2 className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold" data-testid="metric-completion">{completionPct}%</div>
                  <p className="text-xs text-muted-foreground mt-1">{data.completed.toLocaleString()} of {data.started.toLocaleString()} finished</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Avg Quiz Score</CardTitle>
                  <Trophy className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold" data-testid="metric-quiz">
                    {quizPct == null ? "—" : `${quizPct}%`}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {data.sessionsWithQuiz.toLocaleString()} session{data.sessionsWithQuiz === 1 ? "" : "s"} with quiz
                  </p>
                </CardContent>
              </Card>
            </section>

            {/* Drop-off chart */}
            <Card>
              <CardHeader>
                <CardTitle>Drop-off by page</CardTitle>
                <p className="text-sm text-muted-foreground">Share of starters that reached each page, in course order.</p>
              </CardHeader>
              <CardContent>
                {data.dropOff.length === 0 ? (
                  <div className="py-12 text-center text-muted-foreground border-2 border-dashed rounded-lg">
                    No page views in this range yet.
                  </div>
                ) : (
                  <div className="w-full h-72" aria-label="Drop-off bar chart" data-testid="dropoff-chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        layout="vertical"
                        data={data.dropOff.map((d: CourseAnalyticsDropOffItem, i: number) => ({
                          name: `${i + 1}. ${d.pageTitle}`,
                          reached: Math.round((d.reachedRate ?? 0) * 100),
                        }))}
                        margin={{ top: 8, right: 24, left: 8, bottom: 8 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                        <XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11 }} />
                        <YAxis type="category" dataKey="name" width={180} tick={{ fontSize: 11 }} interval={0} />
                        <Tooltip
                          formatter={(value: number) => [`${value}%`, "Reached"]}
                          contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8 }}
                        />
                        <Bar dataKey="reached" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Recent sessions */}
            <Card>
              <CardHeader>
                <CardTitle>Recent sessions</CardTitle>
                <p className="text-sm text-muted-foreground">Most recent {data.recentSessions.length} learner sessions.</p>
              </CardHeader>
              <CardContent>
                {data.recentSessions.length === 0 ? (
                  <div className="py-10 text-center text-muted-foreground border-2 border-dashed rounded-lg">
                    No sessions yet. Share your <Link className="underline" href={`/preview/${id}`}>preview link</Link> to start collecting data.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Session</TableHead>
                          <TableHead>Started</TableHead>
                          <TableHead>Duration</TableHead>
                          <TableHead>Last page</TableHead>
                          <TableHead>Quiz</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.recentSessions.map((s: CourseAnalyticsRecentSessionsItem) => (
                          <TableRow key={s.sessionId} data-testid="session-row">
                            <TableCell className="text-xs font-mono text-muted-foreground" title={s.sessionId}>
                              {s.sessionId.length > 8 ? `${s.sessionId.slice(0, 8)}…` : s.sessionId}
                            </TableCell>
                            <TableCell className="text-sm whitespace-nowrap">{formatDate(s.startedAt)}</TableCell>
                            <TableCell className="text-sm">{formatDuration(s.durationSeconds)}</TableCell>
                            <TableCell className="text-sm max-w-xs truncate">{s.lastPageTitle ?? "—"}</TableCell>
                            <TableCell className="text-sm">
                              {s.quizTotal > 0 ? `${s.quizCorrect}/${s.quizTotal}` : "—"}
                            </TableCell>
                            <TableCell>
                              {s.completed ? (
                                <Badge className="bg-success/15 text-success hover:bg-success/15">Completed</Badge>
                              ) : (
                                <Badge variant="secondary">In progress</Badge>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </main>
  );
}
