import { z } from "zod";

// WP-M14. Zod escribe sus mensajes por defecto en inglés («Too small: expected string to
// have >=1 characters»). Los formularios del admin los muestran tal cual, así que cada app
// que muestre errores de validación a una persona los pasa al español llamando esto una
// vez al arrancar. Es la configuración global de la instancia de Zod de este paquete (la que
// usan todos los esquemas): una pantalla nueva la hereda sin hacer nada. Idempotente.
// La API NO lo llama: sus errores de validación conservan el texto estable de Zod.
export function usarMensajesDeZodEnEspanol(): void {
  z.config(z.locales.es());
}
