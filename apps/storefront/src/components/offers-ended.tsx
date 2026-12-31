// «Las ofertas terminaron» (WP-S30, `DsOfertas`). En un export armado después del vencimiento sale en
// el HTML y el CSS lo muestra solo a quien llega a `#ofertas` (`:target`), también sin JavaScript.
import Link from "next/link";
import { Clock } from "lucide-react";
import type { Campaign } from "@/config/campaign";

export function OffersEnded({
  ended,
  shown = false,
}: {
  ended: Campaign["ended"];
  /** La página ya decidió mostrarlo (venció con ella abierta): no depende de `:target`. */
  shown?: boolean;
}) {
  return (
    <section
      className={`offers-ended section${shown ? " is-shown" : ""}`}
      id="ofertas"
      aria-labelledby="offers-ended-title"
    >
      <div className="offers-ended-box">
        <Clock size={24} aria-hidden="true" />
        <div>
          <h2 id="offers-ended-title">{ended.title}</h2>
          <p>{ended.copy}</p>
        </div>
        <Link prefetch={false} className="button button-outline" href="/catalogo">
          {ended.button}
        </Link>
      </div>
    </section>
  );
}
