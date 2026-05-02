import { useListCourses } from "@workspace/api-client-react";
import type { Course } from "@workspace/api-client-react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Plus, BookOpen, Clock, Sparkles, MoreVertical, BarChart3, Pencil } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { format } from "date-fns";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { fetchBillingSnapshot } from "@/lib/billing";
import { UpgradeDialog } from "@/components/UpgradeDialog";
import { OnboardingWelcomeDialog } from "@/components/OnboardingWelcomeDialog";
import { useState, useEffect, useRef } from "react";

export default function Dashboard() {
  useDocumentTitle("Dashboard");
  const { user, logout } = useAuth();
  const { data: courses, isLoading, isError, refetch } = useListCourses();
  const billing = useQuery({
    queryKey: ["billing", "snapshot"],
    queryFn: fetchBillingSnapshot,
    staleTime: 30_000,
  });
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [, navigate] = useLocation();

  // First-run onboarding (Task #48). Open the welcome modal at most
  // once per mount for any user who hasn't completed onboarding AND
  // owns zero courses. We wait until both /auth/me and /courses have
  // resolved so we never pop the modal for an existing user just
  // because their courses list was still loading, and we use a ref
  // guard so a background refetch (which returns a new array
  // reference) can't reopen the modal after the user has closed it.
  // It WILL re-appear on the next dashboard mount if the user closes
  // without completing — that's intentional so a refresh mid-flow
  // doesn't strand them.
  const onboardingShownRef = useRef(false);
  useEffect(() => {
    if (onboardingShownRef.current) return;
    if (isLoading) return;
    if (!user) return;
    if (user.onboardingCompletedAt) return;
    if (!courses) return;
    if (courses.length > 0) return;
    onboardingShownRef.current = true;
    setOnboardingOpen(true);
  }, [isLoading, user, courses]);
  const isPro = billing.data?.plan === "pro";
  const courseLimit = billing.data?.limits.maxCourses;
  const courseCount = billing.data?.usage.courseCount ?? 0;
  const atCourseLimit =
    !isPro && courseLimit !== null && courseLimit !== undefined && courseCount >= courseLimit;

  const getStatusColor = (status: string) => {
    switch (status) {
      case "published": return "bg-success/10 text-success hover:bg-success/20";
      case "generating": return "bg-warning/10 text-warning hover:bg-warning/20";
      case "draft":
      case "planning":
      default: return "bg-muted text-foreground hover:bg-muted/80";
    }
  };

  const getNextStepUrl = (course: Course) => {
    if (course.status === "planning") return `/course/${course.id}/plan`;
    if (course.status === "generating") return `/course/${course.id}/generate`;
    if (course.status === "draft") return `/course/${course.id}/edit`;
    return `/course/${course.id}/edit`;
  };

  return (
    <div className="min-h-screen bg-surface">
      <header className="bg-card border-b px-4 sm:px-6 py-3 sm:py-4 flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard" aria-label="CourseAI home" className="flex items-center gap-2 rounded-md">
          <div aria-hidden="true" className="w-8 h-8 rounded bg-primary flex items-center justify-center text-white font-bold">C</div>
          <span className="font-bold text-xl text-primary">CourseAI</span>
        </Link>
        <div className="flex items-center gap-2 sm:gap-4">
          <Link href="/billing" aria-label="Billing and plan">
            <Badge
              variant="secondary"
              className={
                isPro
                  ? "bg-success/10 text-success hover:bg-success/20 cursor-pointer"
                  : "bg-muted text-foreground hover:bg-muted/80 cursor-pointer"
              }
            >
              {isPro ? "Pro" : "Free"}
            </Badge>
          </Link>
          <span className="text-sm font-medium hidden sm:inline truncate max-w-[10rem]" title={user?.fullName || user?.email}>
            {user?.fullName || user?.email}
          </span>
          <Button variant="ghost" size="sm" onClick={() => logout()}>Log out</Button>
          {atCourseLimit ? (
            <Button
              size="sm"
              className="gap-2"
              onClick={() => setUpgradeOpen(true)}
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" /> <span className="hidden xs:inline sm:inline">Upgrade for more</span><span className="sm:hidden">Upgrade</span>
            </Button>
          ) : (
            <Link href="/create">
              <Button size="sm" className="gap-2">
                <Plus className="w-4 h-4" aria-hidden="true" /> <span className="hidden xs:inline sm:inline">New Course</span><span className="sm:hidden">New</span>
              </Button>
            </Link>
          )}
        </div>
      </header>

      <main id="main-content" className="max-w-6xl mx-auto p-4 sm:p-6">
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-3xl font-bold">My Courses</h1>
        </div>
        <UpgradeDialog
          open={upgradeOpen}
          onOpenChange={setUpgradeOpen}
          title="You've used all 3 free courses"
          description="Upgrade to Pro for unlimited courses, AI generations, and SCORM exports."
        />
        <OnboardingWelcomeDialog
          open={onboardingOpen}
          onOpenChange={setOnboardingOpen}
          needsFocusQuestion={!user?.trainingFocus}
        />

        {isLoading ? (
          <div role="status" aria-live="polite" aria-label="Loading your courses" className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map(i => (
              <Card key={i} className="animate-pulse">
                <CardHeader className="h-32 bg-muted/50 rounded-t-xl" />
                <CardContent className="p-6 space-y-4">
                  <div className="h-6 bg-muted rounded w-3/4" />
                  <div className="h-4 bg-muted rounded w-1/2" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : isError ? (
          <div role="alert" className="text-center py-24 bg-card rounded-xl border border-dashed">
            <h2 className="text-2xl font-bold mb-2">We couldn’t load your courses</h2>
            <p className="text-muted-foreground mb-6 max-w-md mx-auto">
              Something went wrong reaching the server. Check your connection and try again.
            </p>
            <Button size="lg" onClick={() => refetch()}>Try again</Button>
          </div>
        ) : !courses || courses.length === 0 ? (
          <div className="text-center py-24 bg-card rounded-xl border border-dashed">
            <div className="w-16 h-16 bg-primary/10 text-primary rounded-2xl flex items-center justify-center mx-auto mb-6">
              <BookOpen className="w-8 h-8" />
            </div>
            <h2 className="text-2xl font-bold mb-2">No courses yet</h2>
            <p className="text-muted-foreground mb-8 max-w-md mx-auto">
              Create your first AI-powered training course. It only takes a few minutes to generate a complete curriculum.
            </p>
            <Link href="/create">
              <Button size="lg" className="gap-2">
                <Plus className="w-5 h-5" /> Create your first course
              </Button>
            </Link>
          </div>
        ) : (
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6 list-none p-0">
            {courses.map((course) => (
              <li key={course.id}>
                <Card className="hover:shadow-md transition-all h-full flex flex-col relative">
                  <div className="absolute top-3 right-3 z-10">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          aria-label={`More actions for ${course.title}`}
                          onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
                          data-testid={`course-menu-${course.id}`}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => navigate(`/course/${course.id}/edit`)}>
                          <Pencil className="w-4 h-4 mr-2" /> Open editor
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => navigate(`/course/${course.id}/analytics`)} data-testid={`course-analytics-${course.id}`}>
                          <BarChart3 className="w-4 h-4 mr-2" /> Analytics
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <Link href={getNextStepUrl(course)} className="flex-1 flex flex-col rounded-xl">
                    <CardHeader>
                      <div className="flex justify-between items-start mb-2 pr-8">
                        <Badge variant="secondary" className={getStatusColor(course.status)}>
                          {course.status.charAt(0).toUpperCase() + course.status.slice(1)}
                        </Badge>
                      </div>
                      <CardTitle className="line-clamp-2 leading-tight pr-8">{course.title}</CardTitle>
                      {course.description && (
                        <CardDescription className="line-clamp-2 mt-2">{course.description}</CardDescription>
                      )}
                    </CardHeader>
                    <CardContent className="flex-1" />
                    <CardFooter className="text-xs text-muted-foreground border-t pt-4 flex items-center gap-2">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      <span>Last edited <time dateTime={new Date(course.updatedAt).toISOString()}>{format(new Date(course.updatedAt), "MMM d, yyyy")}</time></span>
                    </CardFooter>
                  </Link>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}