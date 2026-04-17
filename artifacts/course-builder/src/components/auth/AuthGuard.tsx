import { ReactNode } from "react";
import { useUser } from "@clerk/react";
import { Redirect } from "wouter";

export function AuthGuard({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn } = useUser();

  if (!isLoaded) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isSignedIn) {
    return <Redirect to="/auth/login" />;
  }

  return <>{children}</>;
}
