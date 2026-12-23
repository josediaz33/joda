// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { formatPyg } from "@joda/ui/format/money";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIVE_CAMPAIGN } from "@/config/campaign";
import { CHRISTMAS_WINDOW } from "@/config/home";
import { buildCatalogIndex } from "@/lib/cart/catalog-index";
import { CART_STORAGE_KEY } from "@/lib/cart/storage";
import { resolveOffers } from "@/lib/campaign/offers";
import { perfume, variant } from "@/lib/catalog/fixtures";
import type { Perfume } from "@/lib/catalog/types";
import { CatalogBrowser } from "./catalog-browser";
import { Checkout } from "./checkout";
import { Header } from "./header";
import { OfferCampaign } from "./offer-campaign";
import { OffersProvider } from "./offers-provider";
import { ProductRow } from "./product-row";
import { ProductTile } from "./product-tile";
import { PerfumePurchase } from "./purchase-panel";
import { StoreProvider } from "./store-provider";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const DURING = new Date("2026-12-23T12:00:00-03:00");
const LAST_SECOND = new Date("2026-12-31T23:59:58-03:00");
const AFTER = new Date("2027-01-01T00:00:05-03:00");

const SLUG = "rasasi-hawas-ice";
const product = perfume(SLUG, {
  name: "Hawas Ice",
  brand: "Rasasi",
  variants: [variant(SLUG, "sealed", 100, 225000)],
}) as Perfume;
const offers = resolveOffers(
  [product],
  ACTIVE_CAMPAIGN.offers.filter((offer) => offer.key === "hawas-ice"),
).applied;

const NORMAL = formatPyg("225000");
const OFFER = formatPyg("162000");
const BEFORE = formatPyg("235000");

function Shop({ children }: { children: React.ReactNode }) {
  return (
    <OffersProvider
      data={{
        window: CHRISTMAS_WINDOW,
        navLabel: ACTIVE_CAMPAIGN.navLabel,
        buildTime: DURING.getTime(),
        offers,
        hasCombos: true,
      }}
    >
      <StoreProvider>{children}</StoreProvider>
    </OffersProvider>
  );
}

const opened = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(DURING);
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
  opened.mockReset();
  vi.stubGlobal("open", opened);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("fetch", async () => Response.json(buildCatalogIndex([product])));
  HTMLElement.prototype.scrollTo = () => {};
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const text = () => document.body.textContent ?? "";
/** Deja resolver la carga del índice de la bolsa. */
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(10)));

const SURFACES = [
  [
    "inicio (fila)",
    <ProductRow
      key="r"
      titleId="t"
      title="Relojes"
      href="/catalogo"
      linkLabel="Ver"
      products={[product]}
    />,
  ],
  [
    "inicio (ofertas)",
    <OfferCampaign
      key="o"
      banner={ACTIVE_CAMPAIGN.banner}
      cards={[{ id: `${SLUG}-sealed-100`, product }]}
    />,
  ],
  ["ficha", <PerfumePurchase key="p" product={product} />],
  ["relacionados", <ProductTile key="t" product={product} />],
  ["catálogo y buscador", <CatalogBrowser key="c" products={[product]} />],
] as const;

describe("WP-S12 · el precio de oferta es el mismo en todas las superficies", () => {
  it.each(SURFACES)("%s: oferta vigente con su «antes», y catálogo al vencer", (_name, view) => {
    window.history.replaceState(null, "", "/catalogo?q=hawas");
    render(<Shop>{view}</Shop>);
    expect(text()).toContain(OFFER);
    expect(text()).toContain(BEFORE);

    act(() => {
      vi.setSystemTime(AFTER);
      fireEvent.focus(window);
    });
    expect(text()).not.toContain(OFFER);
    expect(text()).not.toContain(BEFORE);
  });

  it("vence sola con la pestaña abierta, sin que nadie toque nada", () => {
    vi.setSystemTime(LAST_SECOND);
    render(
      <Shop>
        <PerfumePurchase product={product} />
      </Shop>,
    );
    expect(text()).toContain(OFFER);
    act(() => void vi.advanceTimersByTime(5000));
    expect(text()).not.toContain(OFFER);
    expect(text()).toContain(NORMAL);
  });

  it("el menú lleva a la campaña y a los combos; la campaña desaparece al vencer", () => {
    render(
      <Shop>
        <Header />
      </Shop>,
    );
    const nav = () => within(screen.getByRole("navigation", { name: "Navegación principal" }));
    expect(nav().getByRole("link", { name: "Navidad" }).getAttribute("href")).toBe("/#ofertas");
    act(() => {
      vi.setSystemTime(AFTER);
      fireEvent.focus(window);
    });
    expect(nav().queryByRole("link", { name: "Navidad" })).toBeNull();
    expect(nav().getByRole("link", { name: "Combos" }).getAttribute("href")).toBe("/#combos");
  });

  it("«Hasta X % OFF» sale de las ofertas vigentes", () => {
    render(
      <Shop>
        <OfferCampaign
          banner={ACTIVE_CAMPAIGN.banner}
          cards={[{ id: `${SLUG}-sealed-100`, product }]}
        />
      </Shop>,
    );
    expect(screen.getByRole("heading", { level: 2 }).textContent).toContain("Hasta 31 % OFF");
  });
});

function fillOrder() {
  fireEvent.change(screen.getByLabelText("Nombre y apellido"), { target: { value: "Ana Paz" } });
  fireEvent.change(screen.getByLabelText("Teléfono (WhatsApp)"), {
    target: { value: "0981 123 456" },
  });
  fireEvent.click(screen.getByLabelText("Retiro"));
  fireEvent.click(screen.getByLabelText("Efectivo contra entrega"));
}

const send = () =>
  fireEvent.click(screen.getByRole("button", { name: "Enviar pedido por WhatsApp" }));
const message = () => new URL(String(opened.mock.calls[0]?.[0])).searchParams.get("text") ?? "";

describe("WP-S12 · bolsa guardada y mensaje de WhatsApp", () => {
  beforeEach(() => {
    window.localStorage.setItem(
      CART_STORAGE_KEY,
      JSON.stringify([{ id: `${SLUG}-sealed-100`, quantity: 1 }]),
    );
  });

  const renderCheckout = async () => {
    render(
      <Shop>
        <Checkout />
      </Shop>,
    );
    await settle();
  };

  it("en campaña, el resumen y el mensaje llevan el precio de oferta", async () => {
    await renderCheckout();
    expect(text()).toContain(OFFER);
    fillOrder();
    send();
    expect(message()).toContain(`*Total: ${OFFER}*`);
  });

  it("guardada en campaña y abierta después, vuelve al precio de catálogo", async () => {
    vi.setSystemTime(AFTER);
    await renderCheckout();
    expect(text()).not.toContain(OFFER);
    fillOrder();
    send();
    expect(message()).toContain(`*Total: ${NORMAL}*`);
  });

  it("si venció con el pedido en pantalla, no manda nada hasta que se vea el total nuevo", async () => {
    await renderCheckout();
    fillOrder();
    // Se mueve el reloj sin disparar ningún temporizador: la pantalla todavía muestra la oferta.
    vi.setSystemTime(AFTER);
    send();
    expect(opened).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("Los precios de tu pedido cambiaron");
    expect(text()).not.toContain(OFFER);
    send();
    expect(message()).toContain(`*Total: ${NORMAL}*`);
  });
});
