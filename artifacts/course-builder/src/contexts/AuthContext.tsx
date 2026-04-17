import { createContext, useContext, ReactNode, useEffect, useRef } from "react";
import { useUser, useClerk } from "@clerk/react";
import {
  useGetMe,
  setAuthTokenGetter,
  type UserProfile,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

interface AuthContextType {
  user: UserProfile | null;
  isLoading: boolean;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export function AuthProvider({ children }: { children: ReactNode }) {
  const { isLoaded: clerkLoaded, isSignedIn, user: clerkUser } = useUser();
  const { signOut } = useClerk();
  const queryClient = useQueryClient();
  const prevClerkIdRef = useRef<string | null | undefined>(undefined);

  // Browser sends the Clerk session cookie automatically; no bearer token needed.
  // Reset any previously-set getter so the API client doesn't append a stale header.
  useEffect(() => {
    setAuthTokenGetter(null);
  }, []);

  // Invalidate cached /auth/me etc. when the signed-in user changes.
  useEffect(() => {
    const id = clerkUser?.id ?? null;
    if (prevClerkIdRef.current !== undefined && prevClerkIdRef.current !== id) {
      queryClient.clear();
    }
    prevClerkIdRef.current = id;
  }, [clerkUser?.id, queryClient]);

  const { data: user, isLoading: meLoading } = useGetMe({
    query: { enabled: !!isSignedIn, retry: false } as never,
  });

  const isLoading = !clerkLoaded || (!!isSignedIn && meLoading);

  const logout = async () => {
    try {
      await signOut({ redirectUrl: `${basePath}/` || "/" });
    } catch (e) {
      console.error(e);
      window.location.href = `${basePath}/` || "/";
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user: isSignedIn ? user ?? null : null,
        isLoading,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
