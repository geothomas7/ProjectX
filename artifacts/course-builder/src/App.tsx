import { Switch, Route, Router as WouterRouter, useLocation } from "wouter";
import { QueryClient, QueryClientProvider, MutationCache, QueryCache } from "@tanstack/react-query";
import { maybeHandleQuotaError } from "@/lib/upgradeBus";
import { GlobalUpgradeListener } from "@/components/GlobalUpgradeListener";
import { ClerkProvider } from "@clerk/react";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import { AuthGuard } from "@/components/auth/AuthGuard";
import NotFound from "@/pages/not-found";

import Landing from "@/pages/Landing";
import Login from "@/pages/auth/Login";
import Signup from "@/pages/auth/Signup";
import Dashboard from "@/pages/Dashboard";
import Create from "@/pages/Create";
import Intake from "@/pages/Intake";
import Plan from "@/pages/Plan";
import Generate from "@/pages/Generate";
import Editor from "@/pages/Editor";
import Analytics from "@/pages/Analytics";
import Publish from "@/pages/Publish";
import Preview from "@/pages/Preview";
import Branding from "@/pages/Branding";
import Billing from "@/pages/Billing";
import ReviewRedirect from "@/pages/ReviewRedirect";
import AdminDashboard from "@/pages/admin/Dashboard";
import AdminUsers from "@/pages/admin/Users";
import AdminWaitlist from "@/pages/admin/Waitlist";
import AdminAIUsage from "@/pages/admin/AIUsage";
import AdminErrors from "@/pages/admin/Errors";
import AdminSettingsPage from "@/pages/admin/Settings";

// Intercept every mutation/query failure: if the server returned a 402
// (course/AI cap or Pro-only feature), open the global UpgradeDialog
// instead of letting individual pages surface a generic error toast.
const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onError: (err) => {
      maybeHandleQuotaError(err);
    },
  }),
  queryCache: new QueryCache({
    onError: (err) => {
      maybeHandleQuotaError(err);
    },
  }),
});

const clerkPubKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

if (!clerkPubKey) {
  throw new Error(
    "Missing VITE_CLERK_PUBLISHABLE_KEY — run setupClerkWhitelabelAuth().",
  );
}

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

const clerkAppearance = {
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    // Brand Direction C — slate blue on warm stone with amber accents.
    colorPrimary: "hsl(211, 44%, 30%)", // #2B4B6F
    colorBackground: "hsl(40, 15%, 96%)", // #F6F5F3 stone
    colorInputBackground: "hsl(0, 0%, 100%)",
    colorText: "hsl(40, 6%, 10%)", // #1A1917 ink
    colorTextSecondary: "hsl(33, 5%, 34%)", // #5C5853 muted
    colorInputText: "hsl(40, 6%, 10%)",
    colorNeutral: "hsl(40, 6%, 10%)",
    borderRadius: "0.75rem",
    fontFamily: "Inter, system-ui, sans-serif",
    fontFamilyButtons: "DM Sans, Inter, system-ui, sans-serif",
    fontSize: "0.95rem",
  },
  elements: {
    rootBox: "w-full max-w-md",
    cardBox:
      "border border-border rounded-2xl w-full overflow-hidden shadow-sm bg-card",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    main: "gap-4",
    headerTitle: "",
    headerSubtitle: "",
    socialButtonsBlockButton:
      "border border-border bg-card hover:bg-muted/40 transition-colors",
    socialButtonsBlockButtonText: "",
    formFieldLabel: "",
    formFieldInput:
      "border border-border bg-card focus:border-primary focus:ring-2 focus:ring-primary/20",
    formButtonPrimary:
      "bg-primary hover:bg-primary/90 text-primary-foreground font-medium",
    footerAction: "",
    footerActionLink: "font-medium hover:underline",
    footerActionText: "",
    dividerLine: "bg-border",
    dividerText: "",
    identityPreviewEditButton: "",
    formFieldSuccessText: "",
    alert: "border border-destructive/20 bg-destructive/10 rounded-md",
    alertText: "",
    otpCodeFieldInput: "border border-border",
    formFieldRow: "",
    logoBox: "mb-2",
    logoImage: "h-9",
  },
} as const;

function Router() {
  return (
    <Switch>
      <Route path="/" component={Landing} />
      {/* Trailing /* lets Clerk handle deep routes like /auth/login/factor-one */}
      <Route path="/auth/login" component={Login} />
      <Route path="/auth/login/*?" component={Login} />
      <Route path="/auth/signup" component={Signup} />
      <Route path="/auth/signup/*?" component={Signup} />

      <Route path="/preview/:id" component={Preview} />

      <Route path="/dashboard">
        {() => <AuthGuard><Dashboard /></AuthGuard>}
      </Route>
      <Route path="/create">
        {() => <AuthGuard><Create /></AuthGuard>}
      </Route>
      <Route path="/course/:id/intake">
        {() => <AuthGuard><Intake /></AuthGuard>}
      </Route>
      <Route path="/course/:id/plan">
        {() => <AuthGuard><Plan /></AuthGuard>}
      </Route>
      <Route path="/course/:id/generate">
        {() => <AuthGuard><Generate /></AuthGuard>}
      </Route>
      <Route path="/course/:id/edit">
        {() => <AuthGuard><Editor /></AuthGuard>}
      </Route>
      <Route path="/course/:id/analytics">
        {() => <AuthGuard><Analytics /></AuthGuard>}
      </Route>
      <Route path="/course/:id/publish">
        {() => <AuthGuard><Publish /></AuthGuard>}
      </Route>
      <Route path="/course/:id/review">
        {() => <AuthGuard><ReviewRedirect /></AuthGuard>}
      </Route>
      <Route path="/settings/branding">
        {() => <AuthGuard><Branding /></AuthGuard>}
      </Route>
      <Route path="/billing">
        {() => <AuthGuard><Billing /></AuthGuard>}
      </Route>

      <Route path="/admin">
        {() => <AuthGuard><AdminDashboard /></AuthGuard>}
      </Route>
      <Route path="/admin/users">
        {() => <AuthGuard><AdminUsers /></AuthGuard>}
      </Route>
      <Route path="/admin/waitlist">
        {() => <AuthGuard><AdminWaitlist /></AuthGuard>}
      </Route>
      <Route path="/admin/ai-usage">
        {() => <AuthGuard><AdminAIUsage /></AuthGuard>}
      </Route>
      <Route path="/admin/errors">
        {() => <AuthGuard><AdminErrors /></AuthGuard>}
      </Route>
      <Route path="/admin/settings">
        {() => <AuthGuard><AdminSettingsPage /></AuthGuard>}
      </Route>

      <Route component={NotFound} />
    </Switch>
  );
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
      localization={{
        signIn: {
          start: { title: "Welcome back", subtitle: "Log in to CourseAI" },
        },
        signUp: {
          start: {
            title: "Create your CourseAI account",
            subtitle: "Start building AI-powered courses",
          },
        },
      }}
    >
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TooltipProvider>
            <a href="#main-content" className="skip-link">
              Skip to main content
            </a>
            <Router />
            <GlobalUpgradeListener />
            <Toaster />
          </TooltipProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <ClerkProviderWithRoutes />
    </WouterRouter>
  );
}

export default App;
