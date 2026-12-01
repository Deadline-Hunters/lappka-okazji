import type { ComponentProps } from "react";

import { Badge } from "@/components/Badge";

import type { SubmissionStatus } from "../types";

interface Props {
  status: SubmissionStatus;
  confirmationsCount: number;
}

type BadgeProps = ComponentProps<typeof Badge>;

const STATUS_BADGE: Record<
  SubmissionStatus,
  { label: string; tone: BadgeProps["tone"]; icon?: BadgeProps["icon"] }
> = {
  active: { label: "Aktywna", tone: "primary" },
  expired: { label: "Wygasła", tone: "muted", icon: "refresh-outline" },
  in_review: { label: "W weryfikacji", tone: "accent", icon: "time-outline" },
  rejected: { label: "Odrzucona", tone: "muted", icon: "close-outline" },
};

export function SubmissionStatusBadge({ status, confirmationsCount }: Props) {
  const isActive = status === "active";
  const { label: statusLabel, tone, icon } = STATUS_BADGE[status];

  return (
    <Badge
      label={`${statusLabel} (+${confirmationsCount} 👍)`}
      tone={tone}
      size="md"
      dot={isActive}
      icon={icon}
      accessibilityLabel={`Status: ${statusLabel}, ${confirmationsCount} potwierdzeń`}
    />
  );
}
