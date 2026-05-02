import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  fetchAdminSettings,
  saveAdminSetting,
  sendTestEmail,
  testAdminSetting,
  type AdminSettings,
} from "@/lib/admin";
import { AdminLayout } from "./AdminLayout";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useDocumentTitle } from "@/hooks/use-document-title";

type SecretEntry = {
  isSet: boolean;
  masked: string;
  updatedAt: string | null;
  updatedBy: string | null;
};

const SECRET_FIELDS = [
  {
    key: "anthropic_api_key",
    label: "Anthropic API key",
    hint: "Powers all course/block generation. Required.",
  },
  {
    key: "openai_api_key",
    label: "OpenAI API key",
    hint: "Used for embeddings + routing. Optional.",
  },
  {
    key: "stripe_secret_key",
    label: "Stripe secret key",
    hint: "Bills Pro upgrades. Use the live key in production.",
  },
  {
    key: "stripe_webhook_secret",
    label: "Stripe webhook secret",
    hint: "Signs webhooks from /api/webhooks/stripe.",
  },
  {
    key: "resend_api_key",
    label: "Resend API key",
    hint: "Sends invite + transactional emails.",
  },
] as const;

export default function AdminSettingsPage() {
  useDocumentTitle("Admin · Settings");
  const qc = useQueryClient();
  const { toast } = useToast();
  const q = useQuery({
    queryKey: ["admin", "settings"],
    queryFn: fetchAdminSettings,
  });

  const [pending, setPending] = useState<{
    key: string;
    value: unknown;
    label: string;
  } | null>(null);

  const refresh = () =>
    qc.invalidateQueries({ queryKey: ["admin", "settings"] });

  return (
    <AdminLayout title="Platform Settings" requireOwner>
      <p className="text-sm text-muted-foreground mb-6">
        Owner-only. Saving any value triggers a re-authentication prompt and
        writes an audit-log entry.
      </p>

      {q.isLoading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : q.isError ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            Couldn’t load settings.
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid lg:grid-cols-2 gap-4">
            {SECRET_FIELDS.map((f) => (
              <SecretField
                key={f.key}
                field={f}
                entry={(q.data!.settings[f.key] as SecretEntry) ?? null}
                // Send the raw string here — saveAdminSetting wraps it as
                // {value: "..."} on the wire and the server reads
                // body.value as a string for SECRET_KEYS. Wrapping it
                // again would persist "[object Object]".
                onSaveRequested={(rawValue) =>
                  setPending({ key: f.key, value: rawValue, label: f.label })
                }
              />
            ))}
          </div>

          <BrandingSection
            data={q.data!}
            onSaveRequested={(value) =>
              setPending({ key: "branding", value, label: "Platform branding" })
            }
          />

          {pending && (
            <ReauthDialog
              label={pending.label}
              onClose={() => setPending(null)}
              onConfirm={async (password) => {
                try {
                  await saveAdminSetting(pending.key, pending.value, password);
                  toast({ title: `${pending.label} saved` });
                  setPending(null);
                  refresh();
                } catch (err) {
                  const body = (err as { body?: { error?: string } }).body;
                  toast({
                    title: "Couldn’t save",
                    description: body?.error || "Re-authentication failed.",
                    variant: "destructive",
                  });
                }
              }}
            />
          )}
        </>
      )}
    </AdminLayout>
  );
}

function SecretField({
  field,
  entry,
  onSaveRequested,
}: {
  field: (typeof SECRET_FIELDS)[number];
  entry: SecretEntry | null;
  onSaveRequested: (rawValue: string) => void;
}) {
  const { toast } = useToast();
  const [value, setValue] = useState("");
  const test = useMutation({
    mutationFn: () =>
      testAdminSetting(field.key, value.trim() ? value.trim() : undefined),
    onSuccess: (r) =>
      toast({
        title: r.ok ? "Connection OK" : "Connection failed",
        description: r.message,
        variant: r.ok ? "default" : "destructive",
      }),
  });

  // Resend gets an extra "Send test email" button that exercises the
  // full send pipeline (key + from + template render + Resend API),
  // not just the /api-keys reachability ping above. The recipient is
  // the signed-in admin's own email — server resolves it from session.
  const sendTest = useMutation({
    mutationFn: () => sendTestEmail(),
    onSuccess: (r) =>
      toast({
        title: r.ok ? "Test email sent" : "Test email failed",
        description: r.message,
        variant: r.ok ? "default" : "destructive",
      }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{field.label}</CardTitle>
        <CardDescription>{field.hint}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="text-sm font-mono text-muted-foreground">
          {entry?.isSet ? entry.masked : "Not set"}
        </div>
        <div>
          <Label htmlFor={`f-${field.key}`}>Replace value</Label>
          <Input
            id={`f-${field.key}`}
            type="password"
            placeholder={entry?.isSet ? "Enter new value to replace" : "Enter value"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            data-testid={`input-secret-${field.key}`}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!value.trim()}
            onClick={() => onSaveRequested(value.trim())}
            data-testid={`btn-save-${field.key}`}
          >
            Save
          </Button>
          <Button
            variant="outline"
            onClick={() => test.mutate()}
            disabled={test.isPending || (!value.trim() && !entry?.isSet)}
            data-testid={`btn-test-${field.key}`}
          >
            Test connection
          </Button>
          {field.key === "resend_api_key" && (
            <Button
              variant="outline"
              onClick={() => sendTest.mutate()}
              disabled={sendTest.isPending}
              data-testid="btn-send-test-email"
            >
              {sendTest.isPending ? "Sending…" : "Send test email"}
            </Button>
          )}
        </div>
        {entry?.updatedAt && (
          <div className="text-xs text-muted-foreground">
            Updated {new Date(entry.updatedAt).toLocaleString()}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function BrandingSection({
  data,
  onSaveRequested,
}: {
  data: AdminSettings;
  onSaveRequested: (value: unknown) => void;
}) {
  const branding = (data.settings.branding as { value?: unknown } | undefined)
    ?.value as
    | {
        logoUrl?: string;
        faviconUrl?: string;
        primary?: string;
        accent?: string;
      }
    | undefined;
  const [form, setForm] = useState({
    logoUrl: branding?.logoUrl ?? "",
    faviconUrl: branding?.faviconUrl ?? "",
    primary: branding?.primary ?? "#2B4B6F",
    accent: branding?.accent ?? "#C47A2E",
  });
  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="text-base">Platform branding</CardTitle>
        <CardDescription>
          Defaults below come from Brand Direction C. Per-user overrides on
          /settings/branding still take precedence.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="b-logo">Logo URL</Label>
            <Input
              id="b-logo"
              value={form.logoUrl}
              onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="b-fav">Favicon URL</Label>
            <Input
              id="b-fav"
              value={form.faviconUrl}
              onChange={(e) => setForm({ ...form, faviconUrl: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="b-primary">Primary colour</Label>
            <Input
              id="b-primary"
              type="text"
              value={form.primary}
              onChange={(e) => setForm({ ...form, primary: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="b-accent">Accent colour</Label>
            <Input
              id="b-accent"
              type="text"
              value={form.accent}
              onChange={(e) => setForm({ ...form, accent: e.target.value })}
            />
          </div>
        </div>
        <Button onClick={() => onSaveRequested(form)} data-testid="btn-save-branding">
          Save branding
        </Button>
      </CardContent>
    </Card>
  );
}

function ReauthDialog({
  label,
  onClose,
  onConfirm,
}: {
  label: string;
  onClose: () => void;
  onConfirm: (password: string) => Promise<void>;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Confirm: save {label}?</DialogTitle>
          <DialogDescription>
            Enter your password to confirm. This action is logged.
          </DialogDescription>
        </DialogHeader>
        <div>
          <Label htmlFor="reauth-pw">Password</Label>
          <Input
            id="reauth-pw"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            data-testid="input-reauth-password"
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm(password);
              } finally {
                setBusy(false);
              }
            }}
            disabled={!password || busy}
            data-testid="btn-reauth-confirm"
          >
            Confirm and save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
