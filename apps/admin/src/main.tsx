import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@joda/ui/tokens.css";
import "./fonts.css";
import { App } from "./App";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { usarMensajesDeZodEnEspanol } from "@joda/contracts";

// WP-M14: los mensajes de validación de los formularios, en español (una vez, al arrancar).
usarMensajesDeZodEnEspanol();

const container = document.getElementById("root");
if (!container) {
  throw new Error("No se encontró el elemento #root en index.html");
}

const queryClient = new QueryClient();

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
