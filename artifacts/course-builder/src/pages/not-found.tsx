import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AlertCircle, Home } from "lucide-react";
import { useDocumentTitle } from "@/hooks/use-document-title";

export default function NotFound() {
  useDocumentTitle("Page not found");

  return (
    <main id="main-content" className="min-h-screen w-full flex items-center justify-center bg-surface px-4">
      <Card className="w-full max-w-md">
        <CardContent className="pt-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-destructive/10 text-destructive flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-bold text-foreground">Page not found</h1>
          </div>

          <p className="text-sm text-muted-foreground">
            We couldn't find the page you were looking for. It may have been moved or deleted.
          </p>

          <Link href="/">
            <Button className="gap-2">
              <Home className="w-4 h-4" aria-hidden="true" /> Back to home
            </Button>
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
