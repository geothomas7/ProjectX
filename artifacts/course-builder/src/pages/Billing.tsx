import { Link } from "wouter";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  fetchBillingSnapshot,
  fetchPrices,
  startCheckout,
  openBillingPortal,
  formatMoney,
  type BillingPrice,
} from "@/lib/billing";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, Check, ExternalLink, Loader2, Sparkles } from "lucide-react";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuth } from "@/contexts/AuthContext";

function getQueryParam(name: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(name);
}

export default function Billing() {
  useDocumentTitle("Billing");
  const { toast } = useToast();
  const { user } = useAuth();

  const snapshotQuery = useQuery({
    queryKey: ["billing", "snapshot"],
    queryFn: fetchBillingSnapshot,
    refetchOnWindowFocus: true,
  });
  const pricesQuery = useQuery({
    queryKey: ["billing", "prices"],
    queryFn: fetchPrices,
  });

  const checkoutMutation = useMutation({
    mutationFn: startCheckout,
    onSuccess: (url) => {
      window.open(url, "_blank", "noopener");
    },
    onError: () =>
      toast({
        title: "Couldn't open checkout",
        description: "Please try again in a moment.",
        variant: "destructive",
      }),
  });

  const portalMutation = useMutation({
    mutationFn: openBillingPortal,
    onSuccess: (url) => {
      window.open(url, "_blank", "noopener");
    },
    onError: () =>
      toast({
        title: "Couldn't open billing portal",
        description: "Please try again in a moment.",
        variant: "destructive",
      }),
  });

  // Bounce-back from Stripe Checkout: refresh the snapshot every couple
  // seconds for ~30s so the user sees their Pro badge as soon as the
  // webhook finishes processing.
  const [pollUntil, setPollUntil] = useState<number>(0);
  useEffect(() => {
    if (getQueryParam("status") === "success") {
      setPollUntil(Date.now() + 30_000);
      toast({
        title: "Payment received",
        description: "We're activating your Pro plan now.",
      });
    } else if (getQueryParam("status") === "cancelled") {
      toast({ title: "Checkout cancelled" });
    }
  }, [toast]);
  useEffect(() => {
    if (Date.now() >= pollUntil) return;
    const id = setInterval(() => {
      void snapshotQuery.refetch();
      if (Date.now() >= pollUntil) clearInterval(id);
    }, 3000);
    return () => clearInterval(id);
  }, [pollUntil, snapshotQuery]);

  const snapshot = snapshotQuery.data;
  const prices = pricesQuery.data ?? [];
  const isPro = snapshot?.plan === "pro";

  const sortedPrices = useMemo(
    () =>
      [...prices].sort((a, b) => {
        const order = (p: BillingPrice) =>
          p.recurring?.interval === "year" ? 1 : 0;
        return order(a) - order(b);
      }),
    [prices],
  );

  return (
    <div className="min-h-screen bg-surface">
      <header className="bg-card border-b px-4 sm:px-6 py-3 flex items-center gap-2">
        <Link href="/dashboard">
          <Button variant="ghost" className="gap-2" aria-label="Back to dashboard">
            <ArrowLeft className="w-4 h-4" /> <span className="hidden sm:inline">Dashboard</span>
          </Button>
        </Link>
        <div className="ml-2 flex items-center gap-2">
          <span className="font-bold text-lg text-primary">CourseAI</span>
          <span className="text-muted-foreground">/ Billing</span>
        </div>
      </header>

      <main id="main-content" className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-3xl font-bold">Billing &amp; usage</h1>
            <p className="text-muted-foreground mt-1">
              {user?.email}
            </p>
          </div>
          {snapshot && (
            <Badge
              variant="secondary"
              className={
                isPro
                  ? "bg-success/10 text-success hover:bg-success/20 text-sm py-1 px-3"
                  : "bg-muted text-foreground text-sm py-1 px-3"
              }
            >
              {isPro ? "Pro" : "Free"}
            </Badge>
          )}
        </div>

        {snapshotQuery.isLoading ? (
          <div role="status" className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading your plan…
          </div>
        ) : snapshotQuery.isError || !snapshot ? (
          <Card role="alert">
            <CardHeader>
              <CardTitle>Couldn't load billing info</CardTitle>
              <CardDescription>
                Please refresh the page or try again in a moment.
              </CardDescription>
            </CardHeader>
            <CardFooter>
              <Button onClick={() => snapshotQuery.refetch()}>Try again</Button>
            </CardFooter>
          </Card>
        ) : (
          <>
            <Card>
              <CardHeader>
                <CardTitle>Current usage</CardTitle>
                <CardDescription>
                  {isPro
                    ? "You're on the Pro plan — everything is unlimited."
                    : "Free plan limits reset daily. Upgrade for unlimited usage."}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <UsageRow
                  label="Courses"
                  used={snapshot.usage.courseCount}
                  limit={snapshot.limits.maxCourses}
                />
                <UsageRow
                  label="AI generations today"
                  used={snapshot.usage.aiUsageToday}
                  limit={snapshot.limits.aiGenerationsPerDay}
                />
                <div className="flex items-center justify-between gap-3 pt-1">
                  <div>
                    <div className="text-sm font-medium">SCORM download</div>
                    <div className="text-xs text-muted-foreground">
                      Export your course as a SCORM 1.2 ZIP for any LMS.
                    </div>
                  </div>
                  {snapshot.limits.scormDownload ? (
                    <Badge className="bg-success/10 text-success">Included</Badge>
                  ) : (
                    <Badge variant="secondary">Pro only</Badge>
                  )}
                </div>
              </CardContent>
              {isPro && snapshot.subscription?.stripeCustomerId && (
                <CardFooter className="border-t pt-4 flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    className="gap-2"
                    disabled={portalMutation.isPending}
                    onClick={() => portalMutation.mutate()}
                  >
                    {portalMutation.isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ExternalLink className="w-4 h-4" />
                    )}
                    Manage subscription
                  </Button>
                  <span className="text-xs text-muted-foreground self-center">
                    Update card, view invoices, or cancel any time.
                  </span>
                </CardFooter>
              )}
            </Card>

            {!isPro && (
              <Card className="border-2 border-primary/40">
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-primary" />
                    <CardTitle>Upgrade to Pro</CardTitle>
                  </div>
                  <CardDescription>
                    Unlimited courses, unlimited AI generations, SCORM export,
                    and priority support.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="text-sm space-y-2 mb-6">
                    {[
                      "Unlimited courses (Free plan caps at 3)",
                      "Unlimited AI generations per day",
                      "Download SCORM 1.2 packages",
                      "Cancel any time",
                    ].map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <Check
                          className="w-4 h-4 text-success mt-0.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                  {sortedPrices.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Pricing is being set up. Please check back shortly.
                    </p>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-3">
                      {sortedPrices.map((p) => (
                        <Button
                          key={p.id}
                          size="lg"
                          variant={
                            p.recurring?.interval === "year"
                              ? "default"
                              : "outline"
                          }
                          className="h-auto py-4 flex-col items-start gap-1"
                          disabled={checkoutMutation.isPending}
                          onClick={() => checkoutMutation.mutate(p.id)}
                        >
                          <span className="text-base font-semibold">
                            {formatMoney(p.unit_amount, p.currency)} /{" "}
                            {p.recurring?.interval ?? "one-time"}
                          </span>
                          <span className="text-xs opacity-80">
                            {p.recurring?.interval === "year"
                              ? "Best value — 2 months free"
                              : "Billed monthly"}
                          </span>
                        </Button>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function UsageRow({
  label,
  used,
  limit,
}: {
  label: string;
  used: number;
  limit: number | null;
}) {
  const unlimited = limit === null;
  const pct = unlimited ? 0 : Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  return (
    <div>
      <div className="flex items-baseline justify-between mb-1">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-sm text-muted-foreground tabular-nums">
          {unlimited ? `${used} used` : `${used} of ${limit}`}
        </span>
      </div>
      {!unlimited && <Progress value={pct} aria-label={`${label} usage`} />}
    </div>
  );
}
