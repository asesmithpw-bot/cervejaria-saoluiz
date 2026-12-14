export const TZ = "America/Sao_Paulo";
export function openOrdersForPage(
  orders,
  pending,
  quickSale = false,
  settleLater = null,
) {
  const byId = new Map(
    orders.filter((o) => o.status === "open").map((o) => [o.id, { ...o }]),
  );
  for (const op of pending) {
    if (op.type === "open" && !byId.has(op.orderId))
      byId.set(op.orderId, {
        id: op.orderId,
        name: op.name,
        status: "open",
        total: 0,
        items: {},
        local: true,
        settleLater: op.settleLater === true,
        quickSale: op.quickSale === true,
      });
    if (op.type === "schedule" && !op.error && byId.has(op.orderId)) {
      const order = byId.get(op.orderId);
      order.settleLater = op.settleLater;
      order.quickSale = false;
      order.localMove = true;
    }
  }
  return [...byId.values()].filter(
    (o) =>
      (o.quickSale === true) === quickSale &&
      (settleLater === null || (o.settleLater === true) === settleLater),
  );
}
export function normalizeEmployeePhone(value) {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13))
    digits = digits.slice(2);
  if (!/^[1-9][0-9]{9,10}$/.test(digits))
    throw Error("Informe o telefone com DDD");
  return "+55" + digits;
}
export function employeeLoginEmail(phone) {
  return (
    "tel" + normalizeEmployeePhone(phone).slice(1) + "@equipe.sao-luiz.invalid"
  );
}
export function validateEmployeePin(pin) {
  if (!/^[0-9]{6}$/.test(String(pin)))
    throw Error("A senha deve ter exatamente 6 números");
  return String(pin);
}
export function loginIdentifier(value) {
  const input = String(value ?? "").trim();
  return input.includes("@") ? input.toLowerCase() : employeeLoginEmail(input);
}
export function customLine(order, operationId, description, price) {
  if (!Number.isSafeInteger(price) || price <= 0 || price > 100000000)
    throw Error("Informe um valor maior que zero");
  const id = "avulso-" + operationId;
  if (order.items[id]) throw Error("Venda avulsa já adicionada");
  const label = String(description ?? "")
    .trim()
    .slice(0, 80);
  return {
    ...nextLine(
      order,
      {
        id,
        name: label ? "Avulso · " + label : "Outros / Venda avulsa",
        price,
      },
      1,
    ),
    lastProduct: id,
    lastDelta: 1,
  };
}
export function requireOnline(online = globalThis.navigator?.onLine) {
  if (online !== true)
    throw Error("Sem conexão; operação financeira não confirmada");
}
export const money = (n) =>
  (n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const day = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(d));
export function cents(value) {
  const s = String(value)
    .trim()
    .replace(/^R\$\s*/, "")
    .replace(/\.(?=\d{3}(?:\D|$))/g, "")
    .replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw Error("Valor monetário inválido");
  const n = Math.round(Number(s) * 100);
  if (!Number.isSafeInteger(n) || n < 0 || n > 100000000)
    throw Error("Valor fora do limite");
  return n;
}
export function change(total, received) {
  if (
    !Number.isSafeInteger(total) ||
    total <= 0 ||
    !Number.isSafeInteger(received) ||
    received < total
  )
    throw Error("Valor recebido insuficiente");
  return received - total;
}
export function nextLine(order, product, delta) {
  if (order.status !== "open") throw Error("Comanda já encerrada");
  if (!Number.isInteger(delta) || delta === 0 || delta < -1 || delta > 999 ||
      (product.id.startsWith("avulso-") && delta > 1)) throw Error("Quantidade inválida");
  const old = order.items[product.id];
  const price = old?.price ?? product.price;
  const qty = (old?.qty ?? 0) + delta;
  if (!Number.isSafeInteger(price) || price <= 0 || qty < 0 || qty > 999)
    throw Error("Preço ou quantidade inválida");
  const total = order.total + price * delta;
  if (!Number.isSafeInteger(total) || total < 0 || total > 100000000)
    throw Error("Total fora do limite");
  return {
    items: {
      ...order.items,
      [product.id]: { name: old?.name ?? product.name, price, qty },
    },
    total,
  };
}
export function validateLegacy(d) {
  if (
    d?.version !== 1 ||
    !Array.isArray(d.products) ||
    !Array.isArray(d.orders) ||
    !Array.isArray(d.closings ?? [])
  )
    throw Error("Backup V7 inválido");
  for (const p of d.products) {
    if (
      typeof p.id !== "string" ||
      typeof p.name !== "string" ||
      !(p.price === null || (Number.isSafeInteger(p.price) && p.price > 0))
    )
      throw Error("Produto inválido");
  }
  for (const o of [
    ...d.orders,
    ...(d.closings ?? []).flatMap((c) => [
      ...(c.paid ?? []),
      ...(c.pending ?? []),
    ]),
  ]) {
    if (
      typeof o.id !== "string" ||
      typeof o.name !== "string" ||
      !["open", "paid", "canceled"].includes(o.status) ||
      !Array.isArray(o.items) ||
      !Number.isFinite(Date.parse(o.createdAt)) ||
      o.items.some(
        (i) =>
          typeof i.productId !== "string" ||
          typeof i.name !== "string" ||
          !Number.isSafeInteger(i.price) ||
          i.price <= 0 ||
          !Number.isSafeInteger(i.qty) ||
          i.qty <= 0,
      )
    )
      throw Error("Comanda inválida");
  }
  return d;
}
export async function digest(text) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
