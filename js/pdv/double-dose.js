export function isDoubleDose(product) {
  return product.category === "Copão" && / dose dupla$/i.test(product.name);
}
export function doubleDoseFor(base, products) {
  if (base.category !== "Copão" || isDoubleDose(base)) return null;
  return products.find(p => p.category === "Copão" && p.name.toLocaleLowerCase("pt-BR") === (base.name + " dose dupla").toLocaleLowerCase("pt-BR")) ?? null;
}
export function dosePrice(basePrice, additional) {
  if (!Number.isSafeInteger(basePrice) || basePrice <= 0 || !Number.isSafeInteger(additional) || additional < 0 || basePrice + additional > 100000000)
    throw Error("Valor da dose dupla inválido");
  return basePrice + additional;
}
export function catalogCards(products) {
  return products.filter(p => !isDoubleDose(p)).map(p => {
    const variant = doubleDoseFor(p, products);
    return variant ? {...p, soldUnits: (p.soldUnits ?? 0) + (variant.soldUnits ?? 0)} : p;
  });
}
