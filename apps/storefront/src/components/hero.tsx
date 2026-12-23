import Link from "next/link";
import { ArrowRight, Droplets, MessageCircle, PackageCheck, Truck } from "lucide-react";
import { PRODUCT_COVERS, STYLE_COVERS, TRUST_POINTS, type HeroSlide } from "@/config/home";
import { hideInactiveScript } from "@/lib/home/schedule";
import { CampaignSlider } from "./campaign-slider";

/** Un ícono por punto de `TRUST_POINTS`, en el mismo orden. */
const TRUST_ICONS = [PackageCheck, Droplets, Truck, MessageCircle];

export function Hero({ slides, buildTime }: { slides: HeroSlide[]; buildTime: number }) {
  const hideInactive = hideInactiveScript(slides);
  return (
    <div className="campaign-wrap">
      {/* Antes que las diapositivas: una vencida no llega a verse mientras carga el JavaScript. */}
      {hideInactive && <script dangerouslySetInnerHTML={{ __html: hideInactive }} />}
      <CampaignSlider slides={slides} buildTime={buildTime} />
      <div className="shopping-guide shopping-guide-four">
        {TRUST_POINTS.map((point, index) => {
          const Icon = TRUST_ICONS[index] ?? PackageCheck;
          return (
            <div key={point.title}>
              <Icon size={23} aria-hidden="true" />
              <span>
                <strong>{point.title}</strong>
                <small>{point.detail}</small>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ProductCovers() {
  return (
    <section className="category-section section" aria-labelledby="covers-title">
      <div className="section-heading">
        <div>
          <h2 id="covers-title">{PRODUCT_COVERS.title}</h2>
          <p>{PRODUCT_COVERS.subtitle}</p>
        </div>
      </div>
      <div className="category-gallery category-gallery-three">
        {PRODUCT_COVERS.items.map((cover) => (
          <Link prefetch={false} key={cover.title} href={cover.href}>
            <div className="category-photo">
              <img
                src={cover.image}
                alt=""
                width={PRODUCT_COVERS.width}
                height={PRODUCT_COVERS.height}
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="category-description">
              <strong>{cover.title}</strong>
              <span>{cover.subtitle}</span>
              <b className="category-more">
                Ver todos <ArrowRight size={16} aria-hidden="true" />
              </b>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function StyleCovers() {
  return (
    <section className="category-section section" aria-labelledby="style-title">
      <div className="section-heading">
        <div>
          <h2 id="style-title">{STYLE_COVERS.title}</h2>
          <p>{STYLE_COVERS.subtitle}</p>
        </div>
      </div>
      <div className="category-gallery category-gallery-row">
        {STYLE_COVERS.items.map((cover) => (
          <Link prefetch={false} key={cover.title} href={cover.href}>
            <div className="category-photo">
              <img
                src={`${cover.base}-${STYLE_COVERS.widths[0]}.webp`}
                srcSet={STYLE_COVERS.widths
                  .map((width) => `${cover.base}-${width}.webp ${width}w`)
                  .join(", ")}
                sizes="(max-width: 700px) 42vw, 19vw"
                alt=""
                width={480}
                height={600}
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="category-description">
              <strong>{cover.title}</strong>
              <ArrowRight size={18} aria-hidden="true" />
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
