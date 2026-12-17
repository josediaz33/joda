import Link from "next/link";
import { ArrowRight, Droplets, Watch, PackageCheck, Wind } from "lucide-react";
export function Hero() {
  return (
    <section className="campaign-wrap" aria-labelledby="hero-title">
      <div className="campaign">
        <div className="campaign-copy">
          <h1 id="hero-title">
            Tu próximo perfume.
            <br />
            <span>A tu medida.</span>
          </h1>
          <p>
            Descubrí una fragancia en decant o elegí el frasco completo. Vos decidís cómo empezar.
          </p>
          <div className="campaign-actions">
            <Link
              prefetch={false}
              className="button button-gold"
              href="/catalogo?categoria=decants"
            >
              Encontrar mi decant <ArrowRight size={18} />
            </Link>
            <Link
              prefetch={false}
              href="/catalogo?categoria=perfumes"
              className="campaign-secondary"
            >
              Ver perfumes
            </Link>
          </div>
          <div className="campaign-formats" aria-label="Formatos de decant">
            <span>Explorá por tamaño</span>
            {[5, 10, 30].map((size) => (
              <Link
                prefetch={false}
                key={size}
                href={`/catalogo?categoria=decants&volumen=${size}`}
              >
                {size} ml
              </Link>
            ))}
          </div>
        </div>
        <div className="campaign-aside" aria-hidden="true">
          <strong>5 · 10 · 30</strong>
          <span>mililitros para descubrir</span>
        </div>
      </div>
      <div className="shopping-guide">
        <Link prefetch={false} href="/catalogo?categoria=perfumes">
          <PackageCheck size={23} />
          <span>
            <strong>El frasco completo</strong>
            <small>Explorá perfumes sellados</small>
          </span>
        </Link>
        <Link prefetch={false} href="/#decants">
          <Droplets size={23} />
          <span>
            <strong>Probá en pequeño</strong>
            <small>Conocé los formatos decant</small>
          </span>
        </Link>
        <Link prefetch={false} href="/catalogo?categoria=relojes">
          <Watch size={23} />
          <span>
            <strong>Completá tu estilo</strong>
            <small>Descubrí la colección de relojes</small>
          </span>
        </Link>
      </div>
    </section>
  );
}
export function CategoryGallery() {
  const categories = [
    {
      name: "Perfumes",
      description: "Encontrá tu fragancia",
      Icon: PackageCheck,
      href: "/catalogo?categoria=perfumes",
    },
    {
      name: "Decants",
      description: "Elegí tus mililitros",
      Icon: Droplets,
      href: "/catalogo?categoria=decants",
    },
    {
      name: "Relojes",
      description: "Cada detalle cuenta",
      Icon: Watch,
      href: "/catalogo?categoria=relojes",
    },
    {
      name: "Por aroma",
      description: "Fresco, floral o amaderado",
      Icon: Wind,
      href: "/catalogo?categoria=perfumes&filtros=1",
    },
  ];
  return (
    <section className="category-section section" aria-labelledby="category-title">
      <div className="section-heading">
        <h2 id="category-title">¿Qué estás buscando?</h2>
        <Link prefetch={false} href="/catalogo" className="text-link">
          Explorar todo <ArrowRight size={16} />
        </Link>
      </div>
      <div className="category-gallery">
        {categories.map(({ Icon, ...category }) => (
          <Link prefetch={false} key={category.name} href={category.href}>
            <div className="category-photo" aria-hidden="true">
              <Icon size={44} strokeWidth={1.25} />
            </div>
            <div className="category-description">
              <strong>{category.name}</strong>
              <span>{category.description}</span>
              <ArrowRight size={18} />
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
