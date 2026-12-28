import Link from "next/link";
import { ArrowRight, Droplets } from "lucide-react";
import { DECANTS_GUIDE } from "@/config/home";

export function DecantFeature() {
  return (
    <section className="decant-section section" id="decants" aria-labelledby="decants-title">
      <div className="decant-banner">
        <div className="decant-intro">
          <Droplets size={32} strokeWidth={1.5} aria-hidden="true" />
          <h2 id="decants-title">{DECANTS_GUIDE.title}</h2>
          <p>{DECANTS_GUIDE.copy}</p>
          <Link prefetch={false} href={DECANTS_GUIDE.link.href} className="button">
            {DECANTS_GUIDE.link.label} <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
        <div className="size-guide">
          <div className="size-guide-options">
            {DECANTS_GUIDE.steps.map((step, position) => (
              <Link prefetch={false} key={step.title} href={step.href}>
                <strong>
                  {position + 1}
                  <span>paso</span>
                </strong>
                <div>
                  <b>{step.title}</b>
                  <p>{step.detail}</p>
                </div>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
