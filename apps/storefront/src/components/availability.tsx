import { CircleCheck, Clock, MessageCircle } from "lucide-react";
import type { Availability } from "@/lib/catalog/types";
import { AVAILABILITY_LABEL } from "@/lib/catalog/queries";

const ICON = { available: CircleCheck, low: Clock, consult: MessageCircle } as const;

/** Disponibilidad como estado: texto + ícono (no solo color) y nunca la cantidad. */
export function AvailabilityBadge({ state }: { state: Availability }) {
  const Icon = ICON[state];
  return (
    <span className={`availability availability-${state}`}>
      <Icon size={16} aria-hidden="true" />
      {AVAILABILITY_LABEL[state]}
    </span>
  );
}
