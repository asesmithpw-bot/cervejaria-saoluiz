const beerCategories = ["Cerveja latão", "Cerveja litrão e 600 ml", "Cerveja long neck", "Cerveja retornável 300 ml"];
const collator = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });
export function catalogCategory(product) {
  if (["Bebidas prontas / Ice", "Beats e Ice", "Bets e Ice"].includes(product.category)) return "Beats e Ice";
  if (product.category === "Long Neck") return "Cerveja long neck";
  if (["Gelo", "Gelo de sabor"].includes(product.category)) return "Gelo + gelo de sabor";
  if (["Cerveja litrão", "Cerveja 600 ml"].includes(product.category)) return "Cerveja litrão e 600 ml";
  return product.category;
}
function compareCategories(a,b) {const ai=beerCategories.indexOf(a),bi=beerCategories.indexOf(b);return ai>=0||bi>=0?(ai<0?99:ai)-(bi<0?99:bi):collator.compare(a,b);}
export function orderedCategories(products){return ["Todos",...[...new Set(products.filter(p=>p.active).map(catalogCategory))].sort(compareCategories)];}
export function compareCatalogProducts(a,b){return compareCategories(catalogCategory(a),catalogCategory(b))||collator.compare(a.name,b.name);}
