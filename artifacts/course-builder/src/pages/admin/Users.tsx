import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  fetchAdminUsers,
  patchAdminUser,
  suspendAdminUser,
  unsuspendAdminUser,
  deleteAdminUser,
  restoreAdminUser,
  type AdminUserRow,
} from "@/lib/admin";
import { AdminLayout } from "./AdminLayout";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useDocumentTitle } from "@/hooks/use-document-title";

type StatusFilter = "all" | "active" | "suspended" | "deleted";
type SortField = "created_at" | "last_active" | "course_count";
type SortDir = "asc" | "desc";

export default function AdminUsers() {
  useDocumentTitle("Admin · Users");
  // Honour `?userId=<uuid>` (used by the admin Errors → "View user" link)
  // by pre-filling the search box. The list query already searches by id.
  const [search, setSearch] = useState(() => {
    if (typeof window === "undefined") return "";
    const sp = new URLSearchParams(window.location.search);
    return sp.get("userId") ?? sp.get("q") ?? "";
  });
  const [status, setStatus] = useState<StatusFilter>("all");
  const [sort, setSort] = useState<SortField>("created_at");
  const [dir, setDir] = useState<SortDir>("desc");
  const [editing, setEditing] = useState<AdminUserRow | null>(null);
  const [deleting, setDeleting] = useState<AdminUserRow | null>(null);
  const [suspending, setSuspending] = useState<AdminUserRow | null>(null);
  const qc = useQueryClient();
  const { toast } = useToast();

  const list = useQuery({
    queryKey: ["admin", "users", search, status, sort, dir],
    queryFn: () => fetchAdminUsers({ search, status, sort, dir }),
  });

  // Click a sortable header → toggle direction if it's already the
  // active column, otherwise switch to that column with a sensible
  // default (desc — most recent / largest first).
  const toggleSort = (field: SortField) => {
    if (sort === field) {
      setDir(dir === "asc" ? "desc" : "asc");
    } else {
      setSort(field);
      setDir("desc");
    }
  };

  const sortIcon = (field: SortField) =>
    sort !== field ? (
      <ArrowUpDown className="w-3 h-3 opacity-40" />
    ) : dir === "asc" ? (
      <ArrowUp className="w-3 h-3" />
    ) : (
      <ArrowDown className="w-3 h-3" />
    );

  const refresh = () => qc.invalidateQueries({ queryKey: ["admin", "users"] });

  const suspendMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      suspendAdminUser(id, reason),
    onSuccess: () => {
      toast({ title: "User suspended" });
      setSuspending(null);
      refresh();
    },
  });
  const unsuspendMut = useMutation({
    mutationFn: (id: string) => unsuspendAdminUser(id),
    onSuccess: () => {
      toast({ title: "User unsuspended" });
      refresh();
    },
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteAdminUser(id),
    onSuccess: () => {
      toast({ title: "User deleted (recoverable for 30 days)" });
      setDeleting(null);
      refresh();
    },
  });
  const restoreMut = useMutation({
    mutationFn: (id: string) => restoreAdminUser(id),
    onSuccess: () => {
      toast({ title: "User restored" });
      refresh();
    },
  });

  return (
    <AdminLayout title="Users">
      <div className="flex flex-wrap gap-3 mb-4">
        <Input
          placeholder="Search by email or name…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
          data-testid="input-user-search"
        />
        <Select value={status} onValueChange={(v) => setStatus(v as StatusFilter)}>
          <SelectTrigger className="w-44" data-testid="select-user-status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All active</SelectItem>
            <SelectItem value="active">Active only</SelectItem>
            <SelectItem value="suspended">Suspended</SelectItem>
            <SelectItem value="deleted">Deleted</SelectItem>
          </SelectContent>
        </Select>
        <div className="text-sm text-muted-foreground self-center">
          {list.data ? `${list.data.total} user${list.data.total === 1 ? "" : "s"}` : ""}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {list.isLoading ? (
            <div className="p-6 space-y-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-10" />
              ))}
            </div>
          ) : list.isError ? (
            <div className="p-10 text-center text-muted-foreground">
              Couldn’t load users.
            </div>
          ) : list.data!.users.length === 0 ? (
            <div className="p-10 text-center text-muted-foreground">
              No users match your filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Plan</TableHead>
                    <TableHead className="text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort("course_count")}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                        data-testid="sort-course-count"
                      >
                        Courses {sortIcon("course_count")}
                      </button>
                    </TableHead>
                    <TableHead className="text-right">AI 7d</TableHead>
                    <TableHead>
                      <button
                        type="button"
                        onClick={() => toggleSort("created_at")}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                        data-testid="sort-created-at"
                      >
                        Joined {sortIcon("created_at")}
                      </button>
                    </TableHead>
                    <TableHead>
                      <button
                        type="button"
                        onClick={() => toggleSort("last_active")}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                        data-testid="sort-last-active"
                      >
                        Last active {sortIcon("last_active")}
                      </button>
                    </TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.data!.users.map((u) => (
                    <TableRow key={u.id} data-testid={`user-row-${u.id}`}>
                      <TableCell>
                        <div className="font-medium">{u.fullName || "—"}</div>
                        <div className="text-xs text-muted-foreground">
                          {u.email}
                        </div>
                        <div className="flex gap-1 mt-1">
                          {u.isAdmin && (
                            <Badge variant="secondary" className="text-xs">
                              Owner
                            </Badge>
                          )}
                          {u.isOperator && !u.isAdmin && (
                            <Badge variant="secondary" className="text-xs">
                              Operator
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="secondary"
                          className={
                            u.plan === "pro"
                              ? "bg-success/10 text-success"
                              : "bg-muted text-foreground"
                          }
                        >
                          {u.plan}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">{u.courseCount}</TableCell>
                      <TableCell className="text-right">
                        <div>{u.aiUsage7d}</div>
                        <div className="text-xs text-muted-foreground">
                          ${u.aiCost7d.toFixed(2)}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {format(new Date(u.createdAt), "MMM d, yyyy")}
                      </TableCell>
                      <TableCell className="text-xs">
                        {u.lastActive
                          ? format(new Date(u.lastActive), "MMM d, yyyy")
                          : "—"}
                      </TableCell>
                      <TableCell>
                        {u.deletedAt ? (
                          <Badge variant="destructive">Deleted</Badge>
                        ) : u.suspended ? (
                          <Badge variant="destructive" title={u.suspendedReason ?? ""}>
                            Suspended
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="bg-success/10 text-success">
                            Active
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1 flex-wrap">
                          {u.deletedAt ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => restoreMut.mutate(u.id)}
                              data-testid={`btn-restore-${u.id}`}
                            >
                              Restore
                            </Button>
                          ) : (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setEditing(u)}
                                data-testid={`btn-edit-${u.id}`}
                              >
                                Edit
                              </Button>
                              {u.suspended ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => unsuspendMut.mutate(u.id)}
                                >
                                  Unsuspend
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setSuspending(u)}
                                >
                                  Suspend
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                asChild
                              >
                                <a href={`mailto:${u.email}?subject=CourseAI`}>
                                  Email
                                </a>
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                onClick={() => setDeleting(u)}
                              >
                                Delete
                              </Button>
                            </>
                          )}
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

      {editing && (
        <EditUserDialog
          user={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}

      {suspending && (
        <SuspendDialog
          user={suspending}
          onClose={() => setSuspending(null)}
          onConfirm={(reason) =>
            suspendMut.mutate({ id: suspending.id, reason })
          }
          loading={suspendMut.isPending}
        />
      )}

      {deleting && (
        <DeleteDialog
          user={deleting}
          onClose={() => setDeleting(null)}
          onConfirm={() => deleteMut.mutate(deleting.id)}
          loading={deleteMut.isPending}
        />
      )}
    </AdminLayout>
  );
}

function EditUserDialog({
  user,
  onClose,
  onSaved,
}: {
  user: AdminUserRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [fullName, setFullName] = useState(user.fullName ?? "");
  const [plan, setPlan] = useState<"free" | "pro">(
    user.plan === "pro" ? "pro" : "free",
  );
  const [isOperator, setIsOperator] = useState(user.isOperator);
  const [resetQuota, setResetQuota] = useState(false);

  const save = useMutation({
    mutationFn: () =>
      patchAdminUser(user.id, {
        fullName: fullName.trim() || null,
        plan,
        isOperator,
        resetAiQuota: resetQuota,
      }),
    onSuccess: () => {
      toast({ title: "User updated" });
      onSaved();
    },
    onError: () => toast({ title: "Couldn’t save changes", variant: "destructive" }),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit user</DialogTitle>
          <DialogDescription>{user.email}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label htmlFor="edit-name">Full name</Label>
            <Input
              id="edit-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="edit-plan">Plan</Label>
            <Select value={plan} onValueChange={(v) => setPlan(v as "free" | "pro")}>
              <SelectTrigger id="edit-plan">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="free">Free</SelectItem>
                <SelectItem value="pro">Pro</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="edit-operator">Operator role</Label>
            <Switch
              id="edit-operator"
              checked={isOperator}
              onCheckedChange={setIsOperator}
              disabled={user.isAdmin}
            />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="edit-quota">Reset AI quota for today</Label>
            <Switch
              id="edit-quota"
              checked={resetQuota}
              onCheckedChange={setResetQuota}
            />
          </div>
        </div>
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

function SuspendDialog({
  user,
  onClose,
  onConfirm,
  loading,
}: {
  user: AdminUserRow;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  loading: boolean;
}) {
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Suspend {user.email}?</DialogTitle>
          <DialogDescription>
            They’ll be blocked from every API call until you unsuspend them. The
            reason is shown to them on every request.
          </DialogDescription>
        </DialogHeader>
        <div>
          <Label htmlFor="suspend-reason">Reason (optional)</Label>
          <Input
            id="suspend-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Payment dispute"
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => onConfirm(reason)}
            disabled={loading}
            variant="destructive"
          >
            Suspend user
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({
  user,
  onClose,
  onConfirm,
  loading,
}: {
  user: AdminUserRow;
  onClose: () => void;
  onConfirm: () => void;
  loading: boolean;
}) {
  const [confirm, setConfirm] = useState("");
  const ok = confirm === user.email;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {user.email}?</DialogTitle>
          <DialogDescription>
            This is a soft-delete. The row stays in the database for 30 days
            and you can restore it from the “Deleted” filter. Type the email
            to confirm.
          </DialogDescription>
        </DialogHeader>
        <Input
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder={user.email}
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={!ok || loading}
            onClick={onConfirm}
          >
            Delete user
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
