// Aviso de la tienda (WP-S24, DsEstados): éxito, atención, error o información, siempre con ícono y
// texto. El `role` lo decide quien lo usa: depende de si el aviso tiene que anunciarse.
import type { ReactNode } from "react";
import { CircleCheck, CircleX, Info, TriangleAlert } from "lucide-react";

export type NoticeTone = "success" | "warning" | "error" | "info";

const ICON = { success: CircleCheck, warning: TriangleAlert, error: CircleX, info: Info } as const;

export function Notice({
  tone,
  title,
  children,
  action,
  role,
  id,
}: {
  tone: NoticeTone;
  title?: string;
  /** Segunda línea; un aviso corto puede ser solo el título. */
  children?: ReactNode;
  /** Botón o enlace de la derecha (p. ej. «Reintentar»). */
  action?: ReactNode;
  role?: "status" | "alert";
  id?: string;
}) {
  const Icon = ICON[tone];
  return (
    <div className={`notice notice-${tone}`} role={role} id={id}>
      <Icon size={20} aria-hidden="true" />
      <div className="notice-body">
        <div className="notice-text">
          {title && <strong className="notice-title">{title}</strong>}
          {children && <p>{children}</p>}
        </div>
        {action}
      </div>
    </div>
  );
}
