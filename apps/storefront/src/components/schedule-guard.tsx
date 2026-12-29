"use client";
// Script de vigencias del HTML estático (WP-S19). React no admite un <script> dentro del árbol: en el
// navegador nunca se ejecuta y Next lo marca como error. Acá no forma parte del árbol: Next lo pone
// en el <head> solo al renderizar en el servidor (export y `next dev`), antes del contenido.
import { useRef } from "react";
import { useServerInsertedHTML } from "next/navigation";

export function ScheduleGuard({ script }: { script: string }) {
  const inserted = useRef(false);
  useServerInsertedHTML(() => {
    // Next pide el contenido en cada tramo del HTML: va una sola vez.
    if (inserted.current) return null;
    inserted.current = true;
    return <script dangerouslySetInnerHTML={{ __html: script }} />;
  });
  return null;
}
