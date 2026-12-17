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
            <Link className="button button-gold" href="/?categoria=decants#coleccion">
              Encontrar mi decant <ArrowRight size={18} />
            </Link>
            <Link href="/?categoria=perfumes#coleccion" className="campaign-secondary">
              Ver perfumes
            </Link>
          </div>
          <div className="campaign-formats" aria-label="Formatos de decant">
            <span>Explorá por tamaño</span>
            {[5, 10, 30].map((size) => (
              <Link key={size} href={`/?categoria=decants&volumen=${size}#coleccion`}>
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
        <Link href="/?categoria=perfumes#coleccion">
          <PackageCheck size={23} />
          <span>
            <strong>El frasco completo</strong>
            <small>Explorá perfumes sellados</small>
          </span>
        </Link>
        <Link href="/#decants">
          <Droplets size={23} />
          <span>
            <strong>Probá en pequeño</strong>
            <small>Conocé los formatos decant</small>
          </span>
        </Link>
        <Link href="/?categoria=relojes#coleccion">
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
      href: "/?categoria=perfumes#coleccion",
    },
    {
      name: "Decants",
      description: "Elegí tus mililitros",
      Icon: Droplets,
      href: "/?categoria=decants#coleccion",
    },
    {
      name: "Relojes",
      description: "Cada detalle cuenta",
      Icon: Watch,
      href: "/?categoria=relojes#coleccion",
    },
    {
      name: "Por aroma",
      description: "Fresco, floral o amaderado",
      Icon: Wind,
      href: "/?categoria=perfumes&filtros=aroma#coleccion",
    },
  ];
  return (
    <section className="category-section section" aria-labelledby="category-title">
      <div className="section-heading">
        <h2 id="category-title">¿Qué estás buscando?</h2>
        <Link href="/#coleccion" className="text-link">
          Explorar todo <ArrowRight size={16} />
        </Link>
      </div>
      <div className="category-gallery">
        {categories.map(({ Icon, ...category }) => (
          <Link key={category.name} href={category.href}>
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
