// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { formatPyg } from "@joda/ui/format/money";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIVE_CAMPAIGN } from "@/config/campaign";
import { CHRISTMAS_WINDOW } from "@/config/home";
import { CAMPAIGN_HIDDEN_ID, hideCampaignScript } from "@/lib/home/schedule";
import { buildCatalogIndex } from "@/lib/cart/catalog-index";
import { CART_STORAGE_KEY } from "@/lib/cart/storage";
import { resolveOffers } from "@/lib/campaign/offers";
import { perfume, variant } from "@/lib/catalog/fixtures";
import type { Perfume } from "@/lib/catalog/types";
import { CatalogBrowser } from "./catalog-browser";
import { Checkout } from "./checkout";
import { Header } from "./header";
import { OfferCampaign } from "./offer-campaign";
import { OffersEnded } from "./offers-ended";
import { OffersProvider } from "./offers-provider";
import { OrderConfirmation } from "./order-confirmation";
import { ProductRow } from "./product-row";
import { PerfumePurchase } from "./purchase-panel";
import { RelatedGrid } from "./related-grid";
import { StoreProvider } from "./store-provider";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const DURING = new Date("2026-12-23T12:00:00-03:00");
const LAST_SECOND = new Date("2027-01-01T23:59:58-03:00");
const AFTER = new Date("2027-01-02T00:00:05-03:00");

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
      ended={ACTIVE_CAMPAIGN.ended}
      cards={[{ id: `${SLUG}-sealed-100`, product }]}
    />,
  ],
  ["ficha", <PerfumePurchase key="p" product={product} />],
  ["relacionados", <RelatedGrid key="t" products={[product]} />],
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

  it("la ficha abre en el formato de siempre, no en el que está en oferta", () => {
    const several = perfume(SLUG, {
      variants: [variant(SLUG, "decant", 3, 30000), variant(SLUG, "sealed", 100, 225000)],
    }) as Perfume;
    render(
      <Shop>
        <PerfumePurchase product={several} />
      </Shop>,
    );
    expect(screen.getByRole<HTMLInputElement>("radio", { name: /Decant 3 ml/ }).checked).toBe(true);
    expect(text()).toContain(OFFER);
  });

  it("el precio por ml de la oferta también se oculta con el precio vencido", () => {
    render(
      <Shop>
        <PerfumePurchase product={product} />
      </Shop>,
    );
    const perMl = screen.getAllByText(new RegExp(formatPyg("1620")));
    expect(perMl.length).toBeGreaterThan(0);
    expect(perMl.filter((node) => !node.closest("[data-offer-price]"))).toEqual([]);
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

  const campaign = (
    <Shop>
      <OfferCampaign
        banner={ACTIVE_CAMPAIGN.banner}
        ended={ACTIVE_CAMPAIGN.ended}
        cards={[{ id: `${SLUG}-sealed-100`, product }]}
      />
    </Shop>
  );
  const endedNotice = () => screen.queryByRole("heading", { name: ACTIVE_CAMPAIGN.ended.title });

  it("«hasta N % menos» sale de las ofertas vigentes y el botón lleva a «Solo ofertas»", () => {
    render(campaign);
    const [title] = screen.getAllByRole("heading", { level: 2 });
    expect(title?.textContent).toContain("hasta 31\u00a0% menos");
    const all = screen.getByRole("link", { name: ACTIVE_CAMPAIGN.banner.button });
    expect(all.getAttribute("href")).toBe("/catalogo?ofertas=1");
    expect(endedNotice()).toBeNull();
  });

  it("si vence con las ofertas en pantalla, avisa que terminaron y lleva al catálogo", () => {
    vi.setSystemTime(LAST_SECOND);
    render(campaign);
    expect(endedNotice()).toBeNull();
    act(() => void vi.advanceTimersByTime(5000));
    expect(endedNotice()).not.toBeNull();
    const link = screen.getByRole("link", { name: ACTIVE_CAMPAIGN.ended.button });
    expect(link.getAttribute("href")).toBe("/catalogo");
    expect(text()).not.toContain(OFFER);
  });

  it("el aviso armado en el HTML queda a cargo de :target (sin JavaScript)", () => {
    render(<OffersEnded ended={ACTIVE_CAMPAIGN.ended} />);
    const notice = document.getElementById("ofertas");
    expect(notice?.className).toBe("offers-ended section");
  });

  it("entrar al inicio con la campaña ya vencida no muestra el aviso", () => {
    vi.setSystemTime(AFTER);
    render(campaign);
    expect(endedNotice()).toBeNull();
  });

  it("quien llega a #ofertas con la campaña vencida ve el aviso, aunque el HTML trajera las ofertas", () => {
    vi.setSystemTime(AFTER);
    window.history.replaceState(null, "", "/#ofertas");
    HTMLElement.prototype.scrollIntoView = () => {};
    render(campaign);
    expect(endedNotice()).not.toBeNull();
  });
});

function fillOrder() {
  fireEvent.change(screen.getByLabelText("Nombre y apellido"), { target: { value: "Ana Paz" } });
  fireEvent.change(screen.getByLabelText("Teléfono (WhatsApp)"), {
    target: { value: "0981 123 456" },
  });
  fireEvent.click(screen.getByRole("radio", { name: "Retiro" }));
  fireEvent.click(screen.getByRole("button", { name: "Continuar al pago" }));
  fireEvent.click(screen.getByRole("radio", { name: "Efectivo al retirar" }));
  fireEvent.click(screen.getByRole("button", { name: "Revisar pedido" }));
}

const send = () =>
  fireEvent.click(screen.getByRole("button", { name: "Enviar pedido por WhatsApp" }));
const message = () => new URL(String(opened.mock.calls[0]?.[0])).searchParams.get("text") ?? "";

describe("WP-S12 · antes de hidratar, lo vencido del HTML estático no se ve", () => {
  const run = (at: Date) => {
    vi.setSystemTime(at);
    // Es el script que va en el HTML estático.
    new Function(hideCampaignScript(CHRISTMAS_WINDOW) ?? "")();
    return document.getElementById(CAMPAIGN_HIDDEN_ID);
  };

  afterEach(() => document.getElementById(CAMPAIGN_HIDDEN_ID)?.remove());

  it("en campaña no oculta nada", () => {
    expect(run(DURING)).toBeNull();
  });

  it("vencida, oculta las secciones y los precios de oferta hasta que React repinta", () => {
    const style = run(AFTER);
    expect(style?.textContent).toContain("[data-campaign-only]{display:none!important}");
    expect(style?.textContent).toContain("[data-offer-price]{visibility:hidden!important}");
    render(
      <Shop>
        <PerfumePurchase product={product} />
      </Shop>,
    );
    expect(document.getElementById(CAMPAIGN_HIDDEN_ID)).toBeNull();
  });
});

describe("WP-S12 · agregado en campaña, vencido con la pestaña abierta", () => {
  beforeEach(() => vi.setSystemTime(LAST_SECOND));

  it.each([
    ["desde la ficha", <PerfumePurchase key="p" product={product} />, "Agregar a la bolsa"],
    [
      "desde una tarjeta",
      <ProductRow
        key="r"
        titleId="t"
        title="Perfumes"
        href="/catalogo"
        linkLabel="Ver"
        products={[product]}
      />,
      /Agregar.*a la bolsa/,
    ],
  ])("%s: la bolsa y el mensaje vuelven al precio de catálogo", async (_name, view, button) => {
    render(
      <Shop>
        {view}
        <Checkout />
      </Shop>,
    );
    await settle();
    fireEvent.click(screen.getByRole("button", { name: button }));
    expect(text()).toContain(OFFER);
    act(() => void vi.advanceTimersByTime(5000));
    expect(text()).not.toContain(OFFER);
    fillOrder();
    send();
    expect(message()).toContain(`*Total: ${NORMAL}*`);
  });
});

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

  it("al vaciar la bolsa en la confirmación, el foco va al título nuevo (WP-S30)", async () => {
    render(
      <Shop>
        <OrderConfirmation />
      </Shop>,
    );
    await settle();
    const empty = screen.getByRole("button", { name: "Vaciar mi bolsa" });
    empty.focus();
    fireEvent.click(empty);
    const title = screen.getByRole("heading", { name: "Tu bolsa quedó vacía." });
    expect(document.activeElement).toBe(title);
  });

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

  it("el enlace para reabrir WhatsApp deja de ofrecerse cuando vencen sus precios", async () => {
    vi.setSystemTime(LAST_SECOND);
    render(
      <Shop>
        <Checkout />
        <OrderConfirmation />
      </Shop>,
    );
    await settle();
    fillOrder();
    send();
    const again = () => screen.queryByRole("link", { name: /Abrir WhatsApp de nuevo/ });
    expect(message()).toContain(`*Total: ${OFFER}*`);
    expect(again()).not.toBeNull();
    act(() => void vi.advanceTimersByTime(5000));
    expect(again()).toBeNull();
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
