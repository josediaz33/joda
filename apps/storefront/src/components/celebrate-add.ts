// Movimiento al agregar a la bolsa (WP-S27, Mj3): el botón se hunde y una copia de la foto vuela
// hasta el ícono de la bolsa. Web Animations, solo `transform` y `opacity`; decorativo y sin efecto
// con «menos movimiento».

export const FLIGHT_MS = 600;
/** Lado de la copia que vuela. */
const MIN_SIDE = 56;
const MAX_SIDE = 120;

let landsAt = 0;

/** Milisegundos que faltan para que la foto llegue a la bolsa (0 si no hay vuelo). */
export function flightDelay(): number {
  return Math.max(0, Math.round(landsAt - performance.now()));
}

/** La foto del producto que se agregó: la de su tarjeta, la de la barra fija o la de la ficha. */
function photoFor(button: HTMLElement): HTMLImageElement | null {
  const scope = button.closest("article, .buy-bar");
  return scope
    ? scope.querySelector("img")
    : document.querySelector<HTMLImageElement>(".product-gallery img");
}

function onScreen(box: DOMRect): boolean {
  const covered = document.querySelector(".header-bar")?.getBoundingClientRect().bottom ?? 0;
  return box.height > 0 && box.top + box.height / 2 > covered && box.top < window.innerHeight;
}

function fly(button: HTMLElement, photo: HTMLImageElement) {
  const bag = document.querySelector("[data-bag-target]");
  if (!bag || !photo.complete || !photo.naturalWidth) return;
  const to = bag.getBoundingClientRect();
  // Con la foto fuera de la pantalla, la copia sale del botón.
  const photoBox = photo.getBoundingClientRect();
  const from = onScreen(photoBox) ? photoBox : button.getBoundingClientRect();
  const side = Math.min(Math.max(Math.min(from.width, from.height), MIN_SIDE), MAX_SIDE);
  const x = from.left + from.width / 2;
  const y = from.top + from.height / 2;
  const dx = to.left + to.width / 2 - x;
  const dy = to.top + to.height / 2 - y;

  document.querySelectorAll(".fly-photo").forEach((node) => node.remove());
  const copy = document.createElement("img");
  copy.className = "fly-photo";
  copy.src = photo.currentSrc || photo.src;
  copy.alt = "";
  copy.setAttribute("aria-hidden", "true");
  copy.width = side;
  copy.height = side;
  copy.style.left = `${x - side / 2}px`;
  copy.style.top = `${y - side / 2}px`;
  document.body.append(copy);
  const flight = copy.animate(
    [
      { transform: "none", opacity: 1 },
      {
        transform: `translate(${dx * 0.55}px, ${dy * 0.75}px) scale(0.75)`,
        opacity: 1,
        offset: 0.6,
      },
      { transform: `translate(${dx}px, ${dy}px) scale(0.2)`, opacity: 0.2 },
    ],
    { duration: FLIGHT_MS, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" },
  );
  landsAt = performance.now() + FLIGHT_MS;
  const land = () => copy.remove();
  flight.onfinish = land;
  flight.oncancel = land;
}

/** Se llama en el clic de «Agregar», con el botón que se tocó. */
export function celebrateAdd(button: HTMLElement) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true) return;
  if (!button.animate) return;
  button.animate(
    [{ transform: "none" }, { transform: "scale(0.95)", offset: 0.4 }, { transform: "none" }],
    { duration: 240, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
  );
  const photo = photoFor(button);
  if (photo) fly(button, photo);
}
