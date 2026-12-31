// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AddedToast, TOAST_MS } from "./added-toast";
import { StoreProvider, useStore } from "./store-provider";

function Buttons() {
  const { add, openBag } = useStore();
  const product = {
    id: "nueve:decant:5",
    name: "9PM",
    label: "Decant 5 ml",
    pricePyg: "30000",
    availability: "available" as const,
  };
  return (
    <>
      <button onClick={() => add(product)}>Agregar</button>
      <button onClick={() => openBag()}>Abrir bolsa</button>
    </>
  );
}

const toast = () => document.querySelector<HTMLElement>(".added-toast")!;
const visible = () => toast().hasAttribute("data-visible");
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const addOne = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Agregar" }));
  await wait(0);
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  render(
    <StoreProvider>
      <Buttons />
      <AddedToast />
    </StoreProvider>,
  );
  await act(async () => {});
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("WP-S27 · aviso «Agregado a tu bolsa»", () => {
  it("aparece al agregar y se va solo", async () => {
    expect(visible()).toBe(false);
    await addOne();
    expect(visible()).toBe(true);
    await wait(TOAST_MS);
    expect(visible()).toBe(false);
  });

  it("con el mouse encima espera, y al salir vuelve a contar", async () => {
    await addOne();
    fireEvent.pointerEnter(toast());
    await wait(TOAST_MS * 3);
    expect(visible()).toBe(true);
    fireEvent.pointerLeave(toast());
    await wait(TOAST_MS);
    expect(visible()).toBe(false);
  });

  it("con el foco adentro espera", async () => {
    await addOne();
    fireEvent.focus(screen.getByRole("button", { name: "Ver bolsa" }));
    await wait(TOAST_MS * 3);
    expect(visible()).toBe(true);
  });

  it("varios agregados renuevan el mismo aviso, sin apilar", async () => {
    await addOne();
    await wait(TOAST_MS - 100);
    await addOne();
    await wait(TOAST_MS - 100);
    expect(visible()).toBe(true);
    expect(document.querySelectorAll(".added-toast")).toHaveLength(1);
  });

  it("con la bolsa abierta se va", async () => {
    await addOne();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Abrir bolsa" }));
    });
    expect(visible()).toBe(false);
  });

  it("no roba el foco ni anuncia: el agregado lo dice un solo estado", async () => {
    await addOne();
    expect(toast().contains(document.activeElement)).toBe(false);
    expect(toast().closest('[role="status"], [aria-live]')).toBeNull();
    expect(screen.getAllByRole("status").map((node) => node.textContent)).toEqual([
      "9PM, Decant 5 ml, añadido a tu bolsa.",
    ]);
  });
});
