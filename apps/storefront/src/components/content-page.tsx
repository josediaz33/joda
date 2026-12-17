import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { hasText, isPending } from "@/config/business";

/**
 * Texto de negocio tomado de `config/business.ts`. Respeta los párrafos
 * (línea en blanco) y resalta un marcador pendiente para que la revisión lo
 * vea; el build de publicación no deja pasar ninguno (`config/enforce.ts`).
 * Un valor vacío no se dibuja.
 */
export function BusinessText({ text }: { text: string }) {
  if (!hasText(text)) return null;
  const pending = isPending(text);
  return (
    <>
      {text.split(/\n{2,}/).map((paragraph, index) => (
        <p key={index} className={pending ? "pending-marker" : undefined}>
          {paragraph.trim()}
        </p>
      ))}
    </>
  );
}

/** Fila «etiqueta: valor» de una lista de datos (contacto, transferencia). Sin valor no se dibuja. */
export function DataRow({
  label,
  value,
  href,
}: {
  label: string;
  value: string;
  href?: string | null;
}) {
  if (!hasText(value)) return null;
  return (
    <div className="data-row">
      <dt>{label}</dt>
      <dd className={isPending(value) ? "pending-marker" : undefined}>
        {href ? (
          <a href={href} rel="noopener noreferrer" target="_blank">
            {value}
          </a>
        ) : (
          value
        )}
      </dd>
    </div>
  );
}

/** Sección de contenido: un `h2` y su cuerpo. */
export function ContentSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="content-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

/** Marco común de las páginas de contenido: migas, un único `h1` y una introducción. */
export function ContentPage({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: React.ReactNode;
}) {
  return (
    <main id="main" className="content-page section">
      <nav className="breadcrumb" aria-label="Ruta de navegación">
        <ol>
          <li>
            <Link prefetch={false} href="/">
              Inicio
            </Link>
          </li>
          <li aria-current="page">
            <ChevronRight size={14} aria-hidden="true" />
            {title}
          </li>
        </ol>
      </nav>
      <article className="content-body">
        <h1>{title}</h1>
        <p className="content-intro">{intro}</p>
        {children}
      </article>
    </main>
  );
}
