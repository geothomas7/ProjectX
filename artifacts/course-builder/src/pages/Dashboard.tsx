import { useListCourses } from "@workspace/api-client-react";
import type { Course } from "@workspace/api-client-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Plus, BookOpen, Clock } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { format } from "date-fns";

export default function Dashboard() {
  const { user, logout } = useAuth();
  const { data: courses, isLoading } = useListCourses();

  const getStatusColor = (status: string) => {
    switch (status) {
      case "published": return "bg-success/10 text-success hover:bg-success/20";
      case "generating": return "bg-warning/10 text-warning hover:bg-warning/20";
      case "draft":
      case "planning":
      default: return "bg-muted text-muted-foreground hover:bg-muted/80";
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
      <header className="bg-card border-b px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded bg-primary flex items-center justify-center text-white font-bold">C</div>
          <span className="font-bold text-xl text-primary">CourseAI</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-sm font-medium">{user?.fullName || user?.email}</span>
          <Button variant="ghost" size="sm" onClick={() => logout()}>Log out</Button>
          <Link href="/create">
            <Button size="sm" className="gap-2">
              <Plus className="w-4 h-4" /> New Course
            </Button>
          </Link>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-6">
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-3xl font-bold">My Courses</h1>
        </div>

        {isLoading ? (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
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
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {courses.map((course) => (
              <Link key={course.id} href={getNextStepUrl(course)}>
                <Card className="hover:shadow-md transition-all cursor-pointer h-full flex flex-col">
                  <CardHeader>
                    <div className="flex justify-between items-start mb-2">
                      <Badge variant="secondary" className={getStatusColor(course.status)}>
                        {course.status.charAt(0).toUpperCase() + course.status.slice(1)}
                      </Badge>
                    </div>
                    <CardTitle className="line-clamp-2 leading-tight">{course.title}</CardTitle>
                    {course.description && (
                      <CardDescription className="line-clamp-2 mt-2">{course.description}</CardDescription>
                    )}
                  </CardHeader>
                  <CardContent className="flex-1" />
                  <CardFooter className="text-xs text-muted-foreground border-t pt-4 flex items-center gap-2">
                    <Clock className="w-3 h-3" /> 
                    Last edited {format(new Date(course.updatedAt), "MMM d, yyyy")}
                  </CardFooter>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}