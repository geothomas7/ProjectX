import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
import Plan from "@/pages/Plan";
import Generate from "@/pages/Generate";
import Editor from "@/pages/Editor";
import Publish from "@/pages/Publish";
import Preview from "@/pages/Preview";
import Branding from "@/pages/Branding";
import ReviewRedirect from "@/pages/ReviewRedirect";

const queryClient = new QueryClient();

function Router() {
  return (
    <Switch>
      <Route path="/" component={Landing} />
      <Route path="/auth/login" component={Login} />
      <Route path="/auth/signup" component={Signup} />
      
      <Route path="/preview/:id" component={Preview} />
      
      <Route path="/dashboard">
        {() => <AuthGuard><Dashboard /></AuthGuard>}
      </Route>
      <Route path="/create">
        {() => <AuthGuard><Create /></AuthGuard>}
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
      <Route path="/course/:id/publish">
        {() => <AuthGuard><Publish /></AuthGuard>}
      </Route>
      <Route path="/course/:id/review">
        {() => <AuthGuard><ReviewRedirect /></AuthGuard>}
      </Route>
      <Route path="/settings/branding">
        {() => <AuthGuard><Branding /></AuthGuard>}
      </Route>
      
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <a href="#main-content" className="skip-link">Skip to main content</a>
            <Router />
          </WouterRouter>
          <Toaster />
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
