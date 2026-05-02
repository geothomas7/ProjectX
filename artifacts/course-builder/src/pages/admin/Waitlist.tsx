import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  fetchWaitlist,
  createWaitlistEntry,
  updateWaitlistEntry,
  admitWaitlistEntry,
  declineWaitlistEntry,
  deleteWaitlistEntry,
  type WaitlistEntry,
} from "@/lib/admin";
import { AdminLayout } from "./AdminLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";
import { useDocumentTitle } from "@/hooks/use-document-title";

const STATUS_BADGE: Record<string, string> = {
  new: "bg-primary/10 text-primary",
  contacted: "bg-warning/10 text-warning",
  admitted: "bg-success/10 text-success",
  declined: "bg-muted text-foreground",
};

export default function AdminWaitlist() {
  useDocumentTitle("Admin · Waitlist");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [noteEditing, setNoteEditing] = useState<WaitlistEntry | null>(null);
  const [declining, setDeclining] = useState<WaitlistEntry | null>(null);
  const qc = useQueryClient();
  const { toast } = useToast();

  const q = useQuery({
    queryKey: ["admin", "waitlist", status, search],
    queryFn: () => fetchWaitlist({ status, search }),
  });

  const refresh = () =>
    qc.invalidateQueries({ queryKey: ["admin", "waitlist"] });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      updateWaitlistEntry(id, { status }),
    onSuccess: refresh,
  });

  const admit = useMutation({
    mutationFn: (id: string) => admitWaitlistEntry(id),
    onSuccess: () => {
      toast({
        title: "User admitted",
        description: "Invite email will go out via Resend (stub for now).",
      });
      refresh();
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteWaitlistEntry(id),
    onSuccess: () => {
      toast({ title: "Entry removed" });
      refresh();
    },
  });

  return (
    <AdminLayout title="Waitlist">
      <div className="flex flex-wrap gap-3 mb-4">
        <Input
          placeholder="Search…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
          data-testid="input-waitlist-search"
        />
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-44" data-testid="select-waitlist-status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="new">New</SelectItem>
            <SelectItem value="contacted">Contacted</SelectItem>
            <SelectItem value="admitted">Admitted</SelectItem>
            <SelectItem value="declined">Declined</SelectItem>
          </SelectContent>
        </Select>
        <Button
          className="ml-auto"
          onClick={() => setCreateOpen(true)}
          data-testid="btn-add-waitlist"
        >
          <Plus className="w-4 h-4 mr-2" /> Add entry
        </Button>
      </div>

      <Card>
        <CardContent className="p-0">
          {q.isLoading ? (
            <div className="p-6 space-y-2">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-10" />
              ))}
            </div>
          ) : q.isError ? (
            <div className="p-10 text-center text-muted-foreground">
              Couldn’t load waitlist.
            </div>
          ) : q.data!.entries.length === 0 ? (
            <div className="p-10 text-center text-muted-foreground">
              No waitlist entries yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Person</TableHead>
                    <TableHead>Org</TableHead>
                    <TableHead>Need</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Joined</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {q.data!.entries.map((e) => (
                    <TableRow key={e.id} data-testid={`waitlist-row-${e.id}`}>
                      <TableCell>
                        <div className="font-medium">{e.fullName}</div>
                        <div className="text-xs text-muted-foreground">
                          {e.email}
                          {e.role ? ` · ${e.role}` : ""}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div>{e.organizationName || "—"}</div>
                        <div className="text-xs text-muted-foreground">
                          {[e.organizationSize, e.industry, e.country]
                            .filter(Boolean)
                            .join(" · ") || ""}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-xs">
                        <div className="text-xs line-clamp-2">
                          {e.trainingNeed || "—"}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{e.source}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="secondary"
                          className={STATUS_BADGE[e.status] || ""}
                        >
                          {e.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {format(new Date(e.createdAt), "MMM d, yyyy")}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1 flex-wrap">
                          {e.status !== "contacted" && e.status !== "admitted" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                updateStatus.mutate({
                                  id: e.id,
                                  status: "contacted",
                                })
                              }
                            >
                              Mark contacted
                            </Button>
                          )}
                          {e.status !== "admitted" && (
                            <Button
                              size="sm"
                              onClick={() => admit.mutate(e.id)}
                              data-testid={`btn-admit-${e.id}`}
                            >
                              Admit
                            </Button>
                          )}
                          {e.status !== "declined" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setDeclining(e)}
                              data-testid={`btn-decline-${e.id}`}
                            >
                              Decline
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setNoteEditing(e)}
                          >
                            Note
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive"
                            onClick={() => remove.mutate(e.id)}
                          >
                            Delete
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {createOpen && (
        <CreateDialog
          onClose={() => setCreateOpen(false)}
          onCreated={() => {
            setCreateOpen(false);
            refresh();
          }}
        />
      )}

      {noteEditing && (
        <NoteDialog
          entry={noteEditing}
          onClose={() => setNoteEditing(null)}
          onSaved={() => {
            setNoteEditing(null);
            refresh();
          }}
        />
      )}

      {declining && (
        <DeclineDialog
          entry={declining}
          onClose={() => setDeclining(null)}
          onDeclined={() => {
            setDeclining(null);
            toast({ title: "Entry declined" });
            refresh();
          }}
        />
      )}
    </AdminLayout>
  );
}

function DeclineDialog({
  entry,
  onClose,
  onDeclined,
}: {
  entry: WaitlistEntry;
  onClose: () => void;
  onDeclined: () => void;
}) {
  const { toast } = useToast();
  const [reason, setReason] = useState("");
  const decline = useMutation({
    mutationFn: () => declineWaitlistEntry(entry.id, reason.trim()),
    onSuccess: onDeclined,
    onError: () =>
      toast({ title: "Couldn’t decline entry", variant: "destructive" }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Decline {entry.fullName}?</DialogTitle>
          <DialogDescription>
            Add a short reason. It is appended to the entry’s notes so the
            next operator knows why we said no.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={4}
          placeholder="e.g. Out of scope for current cohort, or wrong industry fit."
          data-testid="input-decline-reason"
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => decline.mutate()}
            disabled={decline.isPending}
            data-testid="btn-confirm-decline"
          >
            Decline
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const { toast } = useToast();
  const [form, setForm] = useState({
    fullName: "",
    email: "",
    role: "",
    organizationName: "",
    organizationSize: "",
    industry: "",
    country: "",
    trainingNeed: "",
    notes: "",
  });
  const create = useMutation({
    mutationFn: () => createWaitlistEntry({ ...form, source: "manual" }),
    onSuccess: () => {
      toast({ title: "Entry added" });
      onCreated();
    },
    onError: () =>
      toast({ title: "Couldn’t add entry", variant: "destructive" }),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add waitlist entry</DialogTitle>
          <DialogDescription>
            Manually add someone you talked to off-site.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <Label htmlFor="w-name">Full name</Label>
            <Input
              id="w-name"
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            />
          </div>
          <div className="col-span-2">
            <Label htmlFor="w-email">Email</Label>
            <Input
              id="w-email"
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="w-role">Role</Label>
            <Input
              id="w-role"
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="w-org">Organisation</Label>
            <Input
              id="w-org"
              value={form.organizationName}
              onChange={(e) =>
                setForm({ ...form, organizationName: e.target.value })
              }
            />
          </div>
          <div>
            <Label htmlFor="w-size">Org size</Label>
            <Input
              id="w-size"
              value={form.organizationSize}
              onChange={(e) =>
                setForm({ ...form, organizationSize: e.target.value })
              }
            />
          </div>
          <div>
            <Label htmlFor="w-industry">Industry</Label>
            <Input
              id="w-industry"
              value={form.industry}
              onChange={(e) => setForm({ ...form, industry: e.target.value })}
            />
          </div>
          <div className="col-span-2">
            <Label htmlFor="w-need">Training need</Label>
            <Textarea
              id="w-need"
              value={form.trainingNeed}
              onChange={(e) =>
                setForm({ ...form, trainingNeed: e.target.value })
              }
              rows={3}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => create.mutate()}
            disabled={!form.fullName || !form.email || create.isPending}
          >
            Add entry
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NoteDialog({
  entry,
  onClose,
  onSaved,
}: {
  entry: WaitlistEntry;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [notes, setNotes] = useState(entry.notes ?? "");
  const save = useMutation({
    mutationFn: () => updateWaitlistEntry(entry.id, { notes }),
    onSuccess: onSaved,
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Notes for {entry.fullName}</DialogTitle>
        </DialogHeader>
        <Textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={6}
          placeholder="What did you talk about?"
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
