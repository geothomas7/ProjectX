import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { MessageSquare, CheckSquare, Rocket } from "lucide-react";
import { useDocumentTitle } from "@/hooks/use-document-title";

export default function Landing() {
  useDocumentTitle();

  return (
    <div className="min-h-screen flex flex-col bg-surface">
      <header>
        <nav aria-label="Primary" className="flex items-center justify-between gap-4 p-4 sm:p-6 bg-card border-b">
          <Link href="/" aria-label="CourseAI home" className="flex items-center gap-2 rounded-md">
            <div aria-hidden="true" className="w-8 h-8 rounded bg-primary flex items-center justify-center text-white font-bold">C</div>
            <span className="font-bold text-xl text-primary">CourseAI</span>
          </Link>
          <div className="flex items-center gap-2 sm:gap-4">
            <Link href="/auth/login" className="text-sm font-medium text-muted-foreground hover:text-foreground rounded-md px-2 py-1">
              Log in
            </Link>
            <Link href="/auth/signup">
              <Button>Get Started</Button>
            </Link>
          </div>
        </nav>
      </header>

      <main id="main-content" className="flex-1">
        <section aria-labelledby="hero-heading" className="py-16 sm:py-24 text-center px-4 max-w-4xl mx-auto">
          <h1 id="hero-heading" className="text-4xl sm:text-5xl md:text-6xl font-extrabold tracking-tight text-foreground mb-6">
            The power tool for L&D teams
          </h1>
          <p className="text-lg sm:text-xl text-muted-foreground mb-10 max-w-2xl mx-auto">
            Create workplace training courses in minutes, not weeks. Precise, confident, and deceptively simple.
          </p>
          <Link href="/auth/signup">
            <Button size="lg" className="h-14 px-8 text-lg font-semibold shadow-lg hover:shadow-xl transition-all">
              Start Building Free
            </Button>
          </Link>
        </section>

        <section aria-labelledby="how-heading" className="py-16 sm:py-20 bg-card border-y">
          <h2 id="how-heading" className="sr-only">How CourseAI works</h2>
          <div className="max-w-6xl mx-auto px-4 grid sm:grid-cols-2 md:grid-cols-3 gap-6 sm:gap-8">
            <div className="p-6 rounded-xl bg-surface border">
              <div aria-hidden="true" className="w-12 h-12 rounded-lg bg-primary/10 flex items-center justify-center text-primary mb-4">
                <MessageSquare className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold mb-2">Describe</h3>
              <p className="text-muted-foreground">Tell us what you want to teach. Our AI plans the perfect curriculum.</p>
            </div>
            <div className="p-6 rounded-xl bg-surface border">
              <div aria-hidden="true" className="w-12 h-12 rounded-lg bg-accent/10 flex items-center justify-center text-accent mb-4">
                <CheckSquare className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold mb-2">Review</h3>
              <p className="text-muted-foreground">Tweak the outline, adjust the tone, and approve the structure.</p>
            </div>
            <div className="p-6 rounded-xl bg-surface border sm:col-span-2 md:col-span-1">
              <div aria-hidden="true" className="w-12 h-12 rounded-lg bg-success/10 flex items-center justify-center text-success mb-4">
                <Rocket className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold mb-2">Publish</h3>
              <p className="text-muted-foreground">Export directly to SCORM 1.2 or share a preview link instantly.</p>
            </div>
          </div>
        </section>
      </main>

      <footer className="py-8 text-center text-sm text-muted-foreground border-t bg-card">
        <p>Built for workplace training. SCORM 1.2 compatible.</p>
      </footer>
    </div>
  );
}
