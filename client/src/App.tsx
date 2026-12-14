import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/useAuth";
import Landing from "@/pages/landing";
import Login from "@/pages/login";
import Register from "@/pages/register";
import Home from "@/pages/home";
import Validate from "@/pages/validate";
import History from "@/pages/history";
import Reports from "@/pages/reports";
import Settings from "@/pages/settings";
import Profile from "@/pages/profile";
import ValidationDetail from "@/pages/validation-detail";
import Pricing from "@/pages/pricing";
import NotFound from "@/pages/not-found";
import AdminLogin from "@/pages/admin-login";
import AdminDashboard from "@/pages/admin-dashboard";
import Integrations from "@/pages/integrations";
import ChangePassword from "@/pages/change-password";
import { AppFooter } from "@/components/layout/app-footer";
import { hasActivePlan } from "@shared/plans";

function Router() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [location] = useLocation();
  const isLanding = location === "/" && !isAuthenticated;
  const needsPasswordChange = isAuthenticated && !isLoading && Boolean(user?.mustChangePassword);
  const needsPlanSelection = isAuthenticated && !isLoading && !needsPasswordChange && !hasActivePlan(user?.plan);
  const hasSidebar =
    !needsPasswordChange &&
    !needsPlanSelection &&
    ((location === "/" && isAuthenticated) ||
      ["/validate", "/history", "/settings", "/profile", "/integrations", "/pricing"].includes(
        location
      ));

  const guarded = <T extends React.ComponentType<any>>(Component: T) =>
    needsPasswordChange ? ChangePassword : needsPlanSelection ? Pricing : Component;

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <div className="flex-1">
        <Switch>
          <Route path="/login" component={Login} />
          <Route path="/register" component={Register} />
          <Route path="/admin/login" component={AdminLogin} />
          <Route path="/admin/dashboard" component={AdminDashboard} />
          <Route path="/">
            {() => (
              isAuthenticated
                ? (needsPasswordChange ? <ChangePassword /> : needsPlanSelection ? <Pricing /> : <Home />)
                : <Landing />
            )}
          </Route>
          <Route path="/validate" component={guarded(Validate)} />
          <Route path="/history" component={guarded(History)} />
          <Route path="/reports" component={guarded(Reports)} />
          <Route path="/settings" component={guarded(Settings)} />
          <Route path="/profile" component={guarded(Profile)} />
          <Route path="/validation/:id" component={guarded(ValidationDetail)} />
          <Route path="/pricing" component={needsPasswordChange ? ChangePassword : Pricing} />
          <Route path="/integrations" component={guarded(Integrations)} />
          <Route component={needsPasswordChange ? ChangePassword : needsPlanSelection ? Pricing : NotFound} />
        </Switch>
      </div>
      {!isLanding && <AppFooter withSidebarOffset={hasSidebar} />}
    </div>
  );
}

import { ThemeProvider } from "@/components/theme-provider";

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
