import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main" className="section empty-results">
      <h1>No encontramos esa página.</h1>
      <p>Volvé a la colección para seguir explorando.</p>
      <Link className="button" href="/#coleccion">
        Ver todos los productos
      </Link>
    </main>
  );
}
