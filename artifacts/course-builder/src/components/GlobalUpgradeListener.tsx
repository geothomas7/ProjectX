import { useEffect, useState } from "react";
import { UpgradeDialog } from "@/components/UpgradeDialog";
import { onUpgradeRequired, type UpgradePromptDetail } from "@/lib/upgradeBus";

const COPY: Record<
  UpgradePromptDetail["reason"],
  { title: string; description: string }
> = {
  course_limit: {
    title: "You've used all 3 free courses",
    description:
      "Upgrade to Pro for unlimited courses, AI generations, and SCORM exports.",
  },
  ai_limit: {
    title: "Daily AI limit reached",
    description:
      "Free plan allows 5 AI generations per day. Upgrade to Pro for unlimited generations.",
  },
  pro_required: {
    title: "This is a Pro feature",
    description:
      "Upgrade to Pro to unlock SCORM exports, unlimited courses, and unlimited AI.",
  },
};

/**
 * Mounted once at the App root. Any code path can call
 * `triggerUpgrade({ reason })` (or rely on `maybeHandleQuotaError` inside
 * a mutation onError) to open this dialog with the right copy.
 */
export function GlobalUpgradeListener() {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<UpgradePromptDetail | null>(null);

  useEffect(() => {
    return onUpgradeRequired((d) => {
      setDetail(d);
      setOpen(true);
    });
  }, []);

  const copy = detail ? COPY[detail.reason] : COPY.ai_limit;

  return (
    <UpgradeDialog
      open={open}
      onOpenChange={setOpen}
      title={copy.title}
      description={detail?.message ?? copy.description}
    />
  );
}
