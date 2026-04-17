import { SignIn } from "@clerk/react";
import { useDocumentTitle } from "@/hooks/use-document-title";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export default function Login() {
  // To update login providers, app branding, or OAuth settings use the Auth
  // pane in the workspace toolbar. More information can be found in the Replit docs.
  useDocumentTitle("Log in");
  return (
    <main
      id="main-content"
      className="min-h-screen flex items-center justify-center bg-surface p-4"
    >
      <SignIn
        routing="path"
        path={`${basePath}/auth/login`}
        signUpUrl={`${basePath}/auth/signup`}
        fallbackRedirectUrl={`${basePath}/dashboard`}
      />
    </main>
  );
}
