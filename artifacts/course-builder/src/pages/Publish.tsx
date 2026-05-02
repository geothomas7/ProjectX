import { useLocation, useParams } from "wouter";
import {
  useGetCourse,
  useUpdateMe,
  getGetMeQueryKey,
} from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, Download, Link as LinkIcon, CheckCircle2, Loader2, Sparkles } from "lucide-react";
import { useState } from "react";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { fetchBillingSnapshot } from "@/lib/billing";
import { UpgradeDialog } from "@/components/UpgradeDialog";
import { useAuth } from "@/contexts/AuthContext";

const apiBase = import.meta.env.BASE_URL.replace(/\/$/, "");

export default function Publish() {
  const params = useParams();
  const id = params.id!;
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { data: course, isLoading: isCourseLoading, isError: isCourseError, refetch: refetchCourse } = useGetCourse(id);
  useDocumentTitle(course ? `${course.title} · Publish` : "Publish");

  const [copied, setCopied] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  const billing = useQuery({
    queryKey: ["billing", "snapshot"],
    queryFn: fetchBillingSnapshot,
    staleTime: 30_000,
  });
  const canDownloadScorm = billing.data?.limits.scormDownload ?? false;

  // First-run onboarding (Task #48): when a brand-new user kicks off
  // their first SCORM export we show a celebratory toast and stamp
  // `users.onboarding_completed_at` so the welcome modal + publish
  // tooltip never replay. The download itself is a `window.location`
  // navigation so we can't easily wait for actual completion; we treat
  // "user clicked + we initiated the download" as success — a server
  // error would surface as a download failure on the browser side and
  // is rare enough not to gate the milestone.
  const { user: currentUser } = useAuth();
  const updateMe = useUpdateMe();
  const queryClient = useQueryClient();

  const previewUrl = `${window.location.origin}${apiBase}/preview/${id}`;

  const handleCopyLink = () => {
    navigator.clipboard.writeText(previewUrl);
    setCopied(true);
    toast({ title: "Link copied to clipboard!" });
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadScorm = () => {
    if (!canDownloadScorm) {
      setUpgradeOpen(true);
      return;
    }
    const isFirstExport = !!currentUser && !currentUser.onboardingCompletedAt;
    // Trigger the download via a synthetic anchor click rather than
    // assigning window.location.href. The server returns the file with
    // Content-Disposition: attachment, so a navigation would normally
    // be intercepted as a download — but some browsers (and ad blockers
    // / extensions) will replace the page anyway, which would unmount
    // this component before the success toast renders. A click on an
    // <a download> never replaces the current page.
    const a = document.createElement("a");
    a.href = `${apiBase}/api/courses/${id}/export-scorm`;
    a.rel = "noopener";
    a.setAttribute("download", "");
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (isFirstExport) {
      toast({
        title: "Your first course is live!",
        description:
          "Send the SCORM zip to your LMS team to test. We'll keep your draft saved here.",
        duration: 8000,
      });
      updateMe.mutate(
        { data: { completeOnboarding: true } },
        { onSuccess: () => queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() }) },
      );
    }
  };

  return (
    <div className="min-h-screen bg-surface flex flex-col">
      <header className="h-14 bg-card border-b flex items-center px-2 sm:px-4 shrink-0">
        <Button variant="ghost" className="gap-2" onClick={() => setLocation(`/course/${id}/edit`)} aria-label="Back to editor">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" /> <span className="hidden sm:inline">Back to Editor</span><span className="sm:hidden">Back</span>
        </Button>
      </header>

      <main id="main-content" className="flex-1 p-4 sm:p-6 flex items-center justify-center">
        {isCourseLoading ? (
          <div role="status" className="text-center">
            <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto" aria-hidden="true" />
            <span className="sr-only">Loading course…</span>
          </div>
        ) : isCourseError || !course ? (
          <div role="alert" className="text-center max-w-md">
            <h1 className="text-2xl font-bold mb-2">
              {isCourseError ? "We couldn’t load this course" : "Course not found"}
            </h1>
            <p className="text-muted-foreground mb-6">
              {isCourseError
                ? "Something went wrong reaching the server. Check your connection and try again."
                : "This course may have been removed or you don’t have access."}
            </p>
            {isCourseError && <Button onClick={() => refetchCourse()}>Try again</Button>}
          </div>
        ) : (
        <div className="w-full max-w-4xl">
          <div className="text-center mb-8 sm:mb-10">
            <div aria-hidden="true" className="w-16 h-16 bg-success/10 text-success rounded-full flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground">Course Ready!</h1>
            <p className="text-muted-foreground mt-2 text-base sm:text-lg">Your course "{course.title}" is ready to be shared with learners.</p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4 sm:gap-6">
            <Card className="border-2 hover:border-primary/50 transition-colors">
              <CardHeader>
                <div className="flex items-start justify-between">
                  <div className="w-10 h-10 bg-primary/10 text-primary rounded-lg flex items-center justify-center mb-2">
                    <Download className="w-5 h-5" />
                  </div>
                  {!canDownloadScorm && (
                    <Badge variant="secondary" className="gap-1">
                      <Sparkles className="w-3 h-3" /> Pro
                    </Badge>
                  )}
                </div>
                <CardTitle>SCORM Package</CardTitle>
                <CardDescription>Download a SCORM 1.2 compatible ZIP file to upload to your Learning Management System.</CardDescription>
              </CardHeader>
              <CardContent>
                <Button
                  className="w-full gap-2 h-12 text-base"
                  onClick={handleDownloadScorm}
                  variant={canDownloadScorm ? "default" : "outline"}
                  data-testid="button-download-scorm"
                >
                  {canDownloadScorm ? (
                    <>
                      <Download className="w-5 h-5" /> Download .zip
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-5 h-5" /> Upgrade to download SCORM
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>

            <Card className="border-2 hover:border-primary/50 transition-colors">
              <CardHeader>
                <div className="w-10 h-10 bg-accent/10 text-accent rounded-lg flex items-center justify-center mb-2">
                  <LinkIcon className="w-5 h-5" />
                </div>
                <CardTitle>Share Link</CardTitle>
                <CardDescription>Share a direct link to the learner preview. No login required to view.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex gap-2">
                  <label htmlFor="preview-url" className="sr-only">Preview URL</label>
                  <Input id="preview-url" readOnly value={previewUrl} className="bg-muted/50" />
                  <Button variant={copied ? "secondary" : "default"} onClick={handleCopyLink} className="min-w-[100px]" aria-label="Copy preview link">
                    {copied ? "Copied!" : "Copy"}
                  </Button>
                </div>
                <Button variant="outline" className="w-full gap-2 h-12" onClick={() => window.open(previewUrl, '_blank')}>
                  Open Preview <LinkIcon className="w-4 h-4" />
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
        )}
      </main>

      <UpgradeDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        title="SCORM export is a Pro feature"
        description="Upgrade to Pro to download SCORM 1.2 packages and unlock unlimited courses and AI generations."
      />
    </div>
  );
}
