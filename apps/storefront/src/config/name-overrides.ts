// Correcciones del nombre que muestra la tienda, por slug. El slug (y con él la URL, la portada y la
// categoría) no cambia: se sigue calculando con el nombre del v2. Si el nombre se corrige en el v2,
// el slug cambia: hay que sacar la línea y actualizar las claves de src/config.

export const NAME_OVERRIDES: Readonly<Record<string, string>> = {
  "yves-saint-laurent-black-opium-red-velvet": "Black Opium Over Red",
};
