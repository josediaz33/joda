import Link from "next/link";
import { BusinessText } from "@/components/content-page";
import { buildFaqs } from "@/content/faq";

/** Preguntas frecuentes del inicio (`#preguntas`); el contenido vive en `content/faq.ts`. */
export function Questions() {
  return (
    <section
      className="home-section section questions"
      id="preguntas"
      aria-labelledby="questions-title"
    >
      <h2 id="questions-title">Preguntas frecuentes</h2>
      <div className="question-list">
        {buildFaqs().map((faq) => (
          <details key={faq.id}>
            <summary>
              <span className={faq.shortQuestion ? "question-wide" : undefined}>
                {faq.question}
              </span>
              {faq.shortQuestion && <span className="question-narrow">{faq.shortQuestion}</span>}
              <span className="question-mark" aria-hidden="true" />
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
