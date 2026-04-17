import { useLocation, useParams } from "wouter";
import { useGetCourse, useListModules } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, CircleDashed, Loader2, ArrowRight } from "lucide-react";

export default function Generate() {
  const params = useParams();
  const id = params.id!;
  const [, setLocation] = useLocation();

  const { data: course } = useGetCourse(id);
  
  // Poll every 3 seconds
  const { data: modules = [], isLoading } = useListModules(id, {
    query: {
      refetchInterval: 3000,
    }
  });

  const isAllDone = modules.length > 0 && modules.every(m => m.status === 'ready' || m.status === 'edited');

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'ready':
      case 'edited':
        return <CheckCircle2 className="w-5 h-5 text-success" />;
      case 'generating':
        return <Loader2 className="w-5 h-5 text-warning animate-spin" />;
      case 'queued':
      default:
        return <CircleDashed className="w-5 h-5 text-muted-foreground" />;
    }
  };

  const getStatusBg = (status: string) => {
    switch (status) {
      case 'ready':
      case 'edited':
        return 'bg-success/5 border-success/20';
      case 'generating':
        return 'bg-warning/5 border-warning/20';
      case 'queued':
      default:
        return 'bg-muted/30 border-muted';
    }
  };

  const queuedModules = modules.filter(m => m.status === 'queued');
  const generatingModules = modules.filter(m => m.status === 'generating');
  const readyModules = modules.filter(m => m.status === 'ready' || m.status === 'edited');

  return (
    <div className="min-h-screen bg-surface flex flex-col">
      <header className="bg-card border-b px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="font-bold text-xl">{course?.title || "Generating Course..."}</h1>
          <p className="text-sm text-muted-foreground">Our AI is writing your course content</p>
        </div>
        {isAllDone && (
          <Button onClick={() => setLocation(`/course/${id}/edit`)} className="bg-primary gap-2">
            Continue to Editor <ArrowRight className="w-4 h-4" />
          </Button>
        )}
      </header>

      <main className="flex-1 p-6 max-w-6xl mx-auto w-full">
        {isLoading && modules.length === 0 ? (
          <div className="flex justify-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        ) : (
          <div className="grid md:grid-cols-3 gap-6 h-full items-start">
            {/* Queued Column */}
            <div className="bg-muted/10 rounded-xl p-4 border border-dashed">
              <h2 className="font-bold mb-4 flex items-center justify-between text-muted-foreground">
                Queued <Badge variant="secondary">{queuedModules.length}</Badge>
              </h2>
              <div className="space-y-3">
                {queuedModules.map((m, i) => (
                  <Card key={m.id || i} className={`border ${getStatusBg(m.status)} shadow-sm`}>
                    <CardContent className="p-4 flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-sm">{m.title}</h3>
                        <p className="text-xs text-muted-foreground mt-1">{m.pages?.length || 0} pages</p>
                      </div>
                      {getStatusIcon(m.status)}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>

            {/* Generating Column */}
            <div className="bg-warning/5 rounded-xl p-4 border border-warning/10">
              <h2 className="font-bold mb-4 flex items-center justify-between text-warning">
                Generating <Badge variant="outline" className="text-warning border-warning/30 bg-warning/10">{generatingModules.length}</Badge>
              </h2>
              <div className="space-y-3">
                {generatingModules.map((m, i) => (
                  <Card key={m.id || i} className={`border ${getStatusBg(m.status)} shadow-sm`}>
                    <CardContent className="p-4 flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-sm">{m.title}</h3>
                        <p className="text-xs text-muted-foreground mt-1">{m.pages?.length || 0} pages</p>
                      </div>
                      {getStatusIcon(m.status)}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>

            {/* Ready Column */}
            <div className="bg-success/5 rounded-xl p-4 border border-success/10">
              <h2 className="font-bold mb-4 flex items-center justify-between text-success">
                Ready for Review <Badge variant="outline" className="text-success border-success/30 bg-success/10">{readyModules.length}</Badge>
              </h2>
              <div className="space-y-3">
                {readyModules.map((m, i) => (
                  <Card key={m.id || i} className={`border ${getStatusBg(m.status)} shadow-sm`}>
                    <CardContent className="p-4 flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-sm">{m.title}</h3>
                        <p className="text-xs text-muted-foreground mt-1">{m.pages?.length || 0} pages</p>
                      </div>
                      {getStatusIcon(m.status)}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}