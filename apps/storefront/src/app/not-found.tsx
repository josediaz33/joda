import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main" className="section empty-results">
      <h1>No encontramos esa página.</h1>
      <p>Volvé a la colección para seguir explorando.</p>
      <Link prefetch={false} className="button" href="/catalogo">
        Ver todos los productos
      </Link>
    </main>
  );
}
