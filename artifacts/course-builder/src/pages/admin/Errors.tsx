import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchAdminErrors, type AdminError } from "@/lib/admin";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { format } from "date-fns";
import { useDocumentTitle } from "@/hooks/use-document-title";

export default function AdminErrors() {
  useDocumentTitle("Admin · Errors");
  const q = useQuery({
    queryKey: ["admin", "errors"],
    queryFn: fetchAdminErrors,
    refetchInterval: 60_000,
  });
  const [open, setOpen] = useState<AdminError | null>(null);

  return (
    <AdminLayout title="AI Errors">
      <p className="text-sm text-muted-foreground mb-4">
        Last 100 failed AI calls. Click a row for the full payload.
      </p>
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
              No recent errors. Nice.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Task</TableHead>
                    <TableHead>Model</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Error</TableHead>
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
                        {e.userEmail || e.userId.slice(0, 8)}
                      </TableCell>
                      <TableCell>{e.taskType || "—"}</TableCell>
                      <TableCell className="text-xs">
                        {e.modelId || "—"}
                      </TableCell>
                      <TableCell>
                        <Badge variant="destructive">{e.status}</Badge>
                      </TableCell>
                      <TableCell className="text-xs max-w-xs truncate">
                        {e.errorCode || "—"}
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
              <DialogTitle>Error detail</DialogTitle>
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
