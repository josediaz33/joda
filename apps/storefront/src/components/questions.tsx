import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { BusinessText } from "@/components/content-page";
import { buildFaqs } from "@/content/faq";

/** Preguntas frecuentes del inicio (`#preguntas`); el contenido vive en `content/faq.ts`. */
export function Questions() {
  return (
    <section className="questions section" id="preguntas" aria-labelledby="questions-title">
      <div>
        <h2 id="questions-title">Preguntas frecuentes</h2>
        <p>Lo esencial para elegir con más información.</p>
      </div>
      <div className="question-list">
        {buildFaqs().map((faq) => (
          <details key={faq.id}>
            <summary>
              {faq.question}
              <ChevronDown size={20} aria-hidden="true" />
            </summary>
            {faq.answer.map((paragraph) => (
              <BusinessText key={paragraph} text={paragraph} />
            ))}
            {faq.link && (
              <Link prefetch={false} href={faq.link.href} className="text-link">
                {faq.link.label}
              </Link>
            )}
          </details>
        ))}
      </div>
    </section>
  );
}
