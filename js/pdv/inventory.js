export function stockQuantity(value) {
  const number = Number(value);
  if (String(value).trim() === "" || !Number.isSafeInteger(number) || number < 0 || number > 1000000)
    throw Error("Informe uma quantidade inteira entre 0 e 1.000.000");
  return number;
}

const normalize = (value) => String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function parseStockEntry(text, products) {
  const input = normalize(text).replace(/^mith\s+/, "");
  const match = input.match(/^(?:adicionar|adicione|adiciona|colocar|coloque)\s+(\d+)\s+(?:unidades?\s+(?:de\s+)?)?(.+)$/);
  if (!match) throw Error('Use: “adicionar 10 Polar latão”. Informe a quantidade em unidades.');
  const quantity = stockQuantity(match[1]);
  if (!quantity) throw Error("A entrada precisa ser maior que zero");
  const wordsOf = text => normalize(text).replace(/(\d)(ml|kg|l|g)\b/g, "$1 $2").split(" ");
  const words = wordsOf(match[2]);
  const matches = products.filter(p => {
    if (!p.active) return false;
    const identity = wordsOf([p.name,p.volume].filter(Boolean).join(" "));
    const packageWords = wordsOf(p.category ?? "").filter(word => ["lata","latao","long","neck","garrafa","pet"].includes(word));
    return words.every(word => identity.includes(word) || packageWords.includes(word));
  });
  if (matches.length !== 1) throw Error(matches.length ? "Encontrei mais de um produto. Diga também a marca e o tamanho." : "Produto não encontrado. Cadastre o produto ou confira o nome.");
  return { product: matches[0], quantity };
}

// Stock is reserved when an item enters a comanda, not charged again at payment.
export const stockIsEmpty = (product) => product?.stock === 0;

export function stockReceiptPreview(product, quantity, initial = false) {
  quantity = stockQuantity(quantity);
  if (initial && product.stock != null) throw Error("Estoque já cadastrado. Use Entrada.");
  if (!initial && !quantity) throw Error("Informe uma quantidade maior que zero");
  if (!initial && product.stock == null) throw Error("Cadastre o estoque inicial na linha do produto antes de registrar entradas.");
  const before = initial ? null : stockQuantity(product.stock);
  return { before, quantity, after: stockQuantity((before ?? 0) + quantity) };
}

export function saleQuantity(value) {
  const raw = String(value).trim();
  if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 999)
    throw Error("Informe uma quantidade inteira de 1 a 999.");
  return Number(raw);
}

// Keep the barcode as text so leading zeroes survive the POS scanner.
export function parseSaleScan(input) {
  const value = String(input).trim();
  const prefixed = /^(\d+)\s*[/*x×]\s*(.*)$/i.exec(value);
  if (!prefixed) return { barcode: value, qty: 1, prefixed: false };
  return { barcode: prefixed[2].trim(), qty: saleQuantity(prefixed[1]), prefixed: true };
}

export function stockAfterSale(stock, delta) {
  if (delta !== -1) saleQuantity(delta);
  if (stock == null) return null;
  const before = stockQuantity(stock);
  if (before - delta < 0) throw Error("Sem estoque para este produto");
  return stockQuantity(before - delta);
}
