"use client";
export default function Error({ reset }: { reset: () => void }) {
  return (
    <main id="main" className="section empty-results">
      <h1>No pudimos cargar la colección.</h1>
      <p>Volvé a intentarlo para seguir explorando.</p>
      <button className="button" onClick={reset}>
        Reintentar
      </button>
    </main>
  );
}
