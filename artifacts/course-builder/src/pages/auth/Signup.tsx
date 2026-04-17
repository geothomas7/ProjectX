import { SignUp } from "@clerk/react";
import { useDocumentTitle } from "@/hooks/use-document-title";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export default function Signup() {
  // To update login providers, app branding, or OAuth settings use the Auth
  // pane in the workspace toolbar. More information can be found in the Replit docs.
  useDocumentTitle("Sign up");
  return (
    <main
      id="main-content"
      className="min-h-screen flex items-center justify-center bg-surface p-4"
    >
      <SignUp
        routing="path"
        path={`${basePath}/auth/signup`}
        signInUrl={`${basePath}/auth/login`}
        fallbackRedirectUrl={`${basePath}/dashboard`}
      />
    </main>
  );
}
