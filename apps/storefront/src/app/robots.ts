import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo/site";

// `robots.txt` estático. Las páginas del pedido se excluyen con `noindex` (no con `Disallow`: un
// buscador que no puede leer la página no ve el `noindex`); acá solo se cierra el índice interno
// del carrito, que no es contenido.
export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/catalogo-index.json" },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
