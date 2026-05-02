import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useGetMe, useUpdateMe } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Loader2 } from "lucide-react";

export default function Branding() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { data: me, isLoading } = useGetMe();
  const updateMe = useUpdateMe();

  const [orgName, setOrgName] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  // Brand Direction C platform defaults (slate blue + warm amber).
  const [primaryColor, setPrimaryColor] = useState("#2B4B6F");
  const [accentColor, setAccentColor] = useState("#C47A2E");

  useEffect(() => {
    if (me) {
      setOrgName(me.orgName ?? "");
      setLogoUrl(me.logoUrl ?? "");
      setPrimaryColor(me.primaryColor ?? "#2B4B6F");
      setAccentColor(me.accentColor ?? "#C47A2E");
    }
  }, [me]);

  const handleSave = () => {
    updateMe.mutate({ data: { orgName, logoUrl, primaryColor, accentColor } }, {
      onSuccess: () => toast({ title: "Branding saved", description: "It will apply silently to all new courses." }),
      onError: (err: unknown) => toast({ title: "Save failed", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" }),
    });
  };

  if (isLoading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;

  return (
    <div className="min-h-screen bg-surface">
      <header className="bg-card border-b px-6 py-4 flex items-center gap-4">
        <Button variant="ghost" size="sm" onClick={() => setLocation("/dashboard")}>← Back</Button>
        <h1 className="font-bold text-xl">Branding Settings</h1>
      </header>
      <main className="max-w-2xl mx-auto p-6 py-10 space-y-6">
        <p className="text-sm text-muted-foreground">Set your organization's brand once. We'll apply it silently to every course you create — no per-course styling required.</p>

        <Card>
          <CardHeader><CardTitle className="text-lg">Organization</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label>Organization name</Label>
              <Input value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="Acme Corp" data-testid="input-org-name" />
            </div>
            <div className="space-y-1.5">
              <Label>Logo URL</Label>
              <Input value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} placeholder="https://..." data-testid="input-logo-url" />
              {logoUrl && <img src={logoUrl} alt="Logo preview" className="mt-2 h-12 object-contain" />}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-lg">Colors</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Primary color</Label>
              <div className="flex gap-2 items-center">
                <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="h-10 w-14 rounded border" data-testid="input-primary-color" />
                <Input value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="flex-1 font-mono text-xs" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Accent color</Label>
              <div className="flex gap-2 items-center">
                <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="h-10 w-14 rounded border" data-testid="input-accent-color" />
                <Input value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="flex-1 font-mono text-xs" />
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-2">
          <Button onClick={handleSave} disabled={updateMe.isPending} data-testid="button-save-branding">
            {updateMe.isPending && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
            Save branding
          </Button>
        </div>
      </main>
    </div>
  );
}
