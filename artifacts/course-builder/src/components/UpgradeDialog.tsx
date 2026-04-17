import { Link } from "wouter";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Sparkles } from "lucide-react";

export interface UpgradeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  primaryActionHref?: string;
}

/**
 * Reusable "Upgrade to Pro" prompt — used whenever a Free user bumps
 * into a quota: 4th course, daily AI cap, or SCORM download.
 */
export function UpgradeDialog({
  open,
  onOpenChange,
  title = "Upgrade to Pro",
  description = "You've hit a Free plan limit. Upgrade to Pro for unlimited courses, AI generations, and SCORM exports.",
  primaryActionHref = "/billing",
}: UpgradeDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <div
            aria-hidden="true"
            className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-2"
          >
            <Sparkles className="w-6 h-6" />
          </div>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Not now
          </Button>
          <Link href={primaryActionHref}>
            <Button onClick={() => onOpenChange(false)}>See plans</Button>
          </Link>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
