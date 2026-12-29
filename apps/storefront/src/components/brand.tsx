import Image from "next/image";
import Link from "next/link";
export function Brand({ large = false }: { large?: boolean }) {
  return (
    <Link
      href="/"
      prefetch={false}
      className={`brand ${large ? "brand-large" : ""}`}
      aria-label="JODA PARFUMS & DECANTS, inicio"
    >
      <span className="brand-logo">
        <Image
          src="/assets/joda-logo.png"
          alt=""
          width={256}
          height={256}
          sizes="96px"
          priority={!large}
        />
      </span>
      <span className="brand-wordmark">
        JODA <span>PARFUMS & DECANTS</span>
      </span>
    </Link>
  );
}
