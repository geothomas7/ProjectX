import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  fetchAdminErrors,
  type AdminError,
  type AdminErrorsFilter,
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
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { format } from "date-fns";
import { useDocumentTitle } from "@/hooks/use-document-title";

const FILTERS: { value: AdminErrorsFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "errors", label: "Errors" },
  { value: "blocked", label: "Blocked" },
  { value: "flagged", label: "Flagged users" },
];

const STATUS_VARIANT: Record<string, "destructive" | "secondary"> = {
  error: "destructive",
  blocked_input: "secondary",
  blocked_output: "secondary",
  flagged: "secondary",
};

export default function AdminErrors() {
  useDocumentTitle("Admin · Errors");
  const [filter, setFilter] = useState<AdminErrorsFilter>("all");
  const q = useQuery({
    queryKey: ["admin", "errors", filter],
    queryFn: () => fetchAdminErrors(filter),
    refetchInterval: 60_000,
  });
  const [open, setOpen] = useState<AdminError | null>(null);

  return (
    <AdminLayout title="AI Errors & Refusals">
      <p className="text-sm text-muted-foreground mb-4">
        Last 100 non-OK AI events. Filter by type or click a row for the full payload.
      </p>
      <div className="flex flex-wrap gap-2 mb-4" data-testid="errors-filter-chips">
        {FILTERS.map((f) => (
          <Button
            key={f.value}
            size="sm"
            variant={filter === f.value ? "default" : "outline"}
            onClick={() => setFilter(f.value)}
            data-testid={`errors-filter-${f.value}`}
          >
            {f.label}
          </Button>
        ))}
      </div>
      <Card>
        <CardContent className="p-0">
          {q.isLoading ? (
            <div className="p-6 space-y-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-10" />
              ))}
            </div>
          ) : q.isError ? (
            <div className="p-10 text-center text-muted-foreground">
              Couldn’t load errors.
            </div>
          ) : q.data!.errors.length === 0 ? (
            <div className="p-10 text-center text-muted-foreground">
              Nothing to show for this filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Task</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Detail</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {q.data!.errors.map((e) => (
                    <TableRow
                      key={e.id}
                      className="cursor-pointer hover:bg-muted/30"
                      onClick={() => setOpen(e)}
                      data-testid={`error-row-${e.id}`}
                    >
                      <TableCell className="text-xs whitespace-nowrap">
                        {format(new Date(e.createdAt), "MMM d, HH:mm:ss")}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        <div className="flex items-center gap-1.5">
                          {e.userEmail || e.userId.slice(0, 8)}
                          {e.flagged && (
                            <Badge variant="destructive" className="text-[10px] py-0">
                              flagged
                              {e.refusalCount24h ? ` ×${e.refusalCount24h}` : ""}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">{e.taskType || "—"}</TableCell>
                      <TableCell>
                        <Badge
                          variant={STATUS_VARIANT[e.status ?? ""] ?? "destructive"}
                        >
                          {e.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {e.reason ? (
                          <span className="font-medium" data-testid={`error-reason-${e.id}`}>
                            {e.reason.replace(/_/g, " ")}
                          </span>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="text-xs max-w-xs truncate">
                        {e.errorCode || "—"}
                      </TableCell>
                      <TableCell
                        className="text-right"
                        onClick={(ev) => ev.stopPropagation()}
                      >
                        <Link
                          href={`/admin/users?userId=${e.userId}`}
                          className="text-primary text-xs underline-offset-2 hover:underline"
                          data-testid={`view-user-${e.userId}`}
                        >
                          View user
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {open && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>Event detail</DialogTitle>
              <DialogDescription>
                {format(new Date(open.createdAt), "PPpp")}
              </DialogDescription>
            </DialogHeader>
            <pre className="bg-muted/40 rounded p-3 text-xs overflow-x-auto">
              {JSON.stringify(open, null, 2)}
            </pre>
          </DialogContent>
        </Dialog>
      )}
    </AdminLayout>
  );
}
