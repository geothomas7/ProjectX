import { useGetCourse, useGenerateCourse } from "@workspace/api-client-react";
import { useLocation, useParams } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Loader2 } from "lucide-react";
import { useState } from "react";

export default function Plan() {
  const params = useParams();
  const id = params.id!;
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const { data: course, isLoading } = useGetCourse(id);
  const generateCourse = useGenerateCourse();

  const [tone, setTone] = useState<"professional" | "conversational" | "scenario_based" | "technical">("professional");

  const handleApprove = () => {
    generateCourse.mutate(
      { id, data: { tone } },
      {
        onSuccess: () => {
          setLocation(`/course/${id}/generate`);
        },
        onError: (err: any) => {
          toast({ title: "Failed to generate course", description: err.message, variant: "destructive" });
        }
      }
    );
  };

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center"><Loader2 className="animate-spin w-8 h-8 text-primary" /></div>;
  }

  if (!course) {
    return <div className="p-8 text-center">Course not found</div>;
  }

  const plan = course.courseBrief as any;

  return (
    <div className="min-h-screen flex flex-col bg-surface pb-24">
      <header className="bg-card border-b px-6 py-4 flex items-center justify-between sticky top-0 z-10">
        <div className="flex items-center gap-4">
          <Button variant="ghost" onClick={() => setLocation('/dashboard')}>Back</Button>
          <h1 className="font-bold text-xl">Review Plan: {course.title}</h1>
        </div>
      </header>

      <main className="flex-1 max-w-4xl mx-auto w-full p-6 space-y-8">
        <section>
          <h2 className="text-2xl font-bold mb-4">Course Brief</h2>
          <Card>
            <CardContent className="p-6 space-y-4">
              <div>
                <p className="text-sm font-semibold text-muted-foreground">Title</p>
                <p className="text-lg">{course.title}</p>
              </div>
              <div>
                <p className="text-sm font-semibold text-muted-foreground">Description</p>
                <p>{course.description}</p>
              </div>
            </CardContent>
          </Card>
        </section>

        <section>
          <h2 className="text-2xl font-bold mb-4">Modules</h2>
          <div className="space-y-4">
            {course.modules?.map((mod, i) => (
              <Card key={mod.id || i}>
                <CardContent className="p-4">
                  <h3 className="font-bold">Module {i + 1}: {mod.title}</h3>
                  <ul className="mt-2 space-y-2">
                    {mod.pages?.map((page, j) => (
                      <li key={page.id || j} className="text-sm flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-primary/50" />
                        {page.title}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        <section>
          <h2 className="text-2xl font-bold mb-4">Style & Tone</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {["professional", "conversational", "scenario_based", "technical"].map(t => (
              <button
                key={t}
                className={`p-4 text-center rounded-xl border-2 transition-all ${tone === t ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'}`}
                onClick={() => setTone(t as any)}
              >
                <div className="capitalize font-semibold">{t.replace('_', '-')}</div>
              </button>
            ))}
          </div>
        </section>
      </main>

      <div className="fixed bottom-0 left-0 right-0 p-4 bg-card border-t shadow-lg flex justify-center">
        <Button 
          size="lg" 
          className="bg-success hover:bg-success/90 text-white font-bold px-12"
          onClick={handleApprove}
          disabled={generateCourse.isPending}
        >
          {generateCourse.isPending ? <Loader2 className="w-5 h-5 animate-spin mr-2" /> : null}
          Approve & Build Course
        </Button>
      </div>
    </div>
  );
}