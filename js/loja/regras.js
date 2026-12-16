/* Regras da loja online sem dependências de navegador: horários, taxa de entrega,
 * conversão do catálogo do PDV e copões com dose dupla. Testadas em tests/loja.test.mjs. */
import { isDoubleDose, doubleDoseFor } from '../pdv/double-dose.js';
import { catalogCategory } from '../pdv/catalog-order.js';

export const TZ = 'America/Sao_Paulo';
export const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const DIAS_LONGOS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
// 0 = domingo. "00:00" no fechamento significa meia-noite; fechamento antes da abertura passa da meia-noite.
export const HORARIOS_PADRAO = {
  '0': { open: '10:00', close: '20:00', closed: false },
  '1': { open: '18:00', close: '00:00', closed: false },
  '2': { open: '16:00', close: '00:00', closed: false },
  '3': { open: '16:00', close: '00:00', closed: false },
  '4': { open: '16:00', close: '00:00', closed: false },
  '5': { open: '16:00', close: '02:00', closed: false },
  '6': { open: '14:00', close: '02:00', closed: false },
};
export const ENTREGA_PADRAO = { enabled: true, baseKm: 2, baseFee: 1000, perKm: 200, maxKm: 15, origin: 'Av. Giavarina, 199 - São Luiz Gonzaga, Passo Fundo - RS, 99054-040', originLat: 0, originLng: 0 };
export const PAGAMENTOS_PADRAO = ['Pix', 'Cartão de débito', 'Cartão de crédito', 'Dinheiro'];

const minutos = hhmm => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '')); if (!m) return null; const v = +m[1] * 60 + +m[2]; return +m[1] <= 24 && +m[2] < 60 ? v : null; };
export const horaValida = h => minutos(h) != null;

/* Dia da semana (0–6) e minutos desde meia-noite no horário de Brasília. */
export function agoraSP(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date).map(x => [x.type, x.value]));
  const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { dia, min: (+p.hour % 24) * 60 + +p.minute };
}

/* Intervalo do dia em minutos; fim > 1440 quando passa da meia-noite. */
function intervalo(h) {
  if (!h || h.closed) return null;
  const a = minutos(h.open), f = minutos(h.close);
  if (a == null || f == null || a === f) return null;
  return { a, f: f <= a ? f + 1440 : f };
}
const hm = m => { m = ((m % 1440) + 1440) % 1440; const h = Math.floor(m / 60), mm = m % 60; return mm ? `${h}h${String(mm).padStart(2, '0')}` : `${h}h`; };
// Meia-noite por extenso: "fecha à meia-noite" em vez de "fecha às 0h".
const asHora = m => hm(m) === '0h' ? 'à meia-noite' : `às ${hm(m)}`;

export function estadoLoja(hours = HORARIOS_PADRAO, date = new Date()) {
  const { dia, min } = agoraSP(date);
  const hoje = intervalo(hours[String(dia)]), ontem = intervalo(hours[String((dia + 6) % 7)]);
  if (hoje && min >= hoje.a && min < hoje.f) return { aberto: true, fechaAs: hm(hoje.f), fechaTexto: asHora(hoje.f), texto: `Aberto agora · fecha ${asHora(hoje.f)}` };
  if (ontem && ontem.f > 1440 && min < ontem.f - 1440) return { aberto: true, fechaAs: hm(ontem.f), fechaTexto: asHora(ontem.f), texto: `Aberto agora · fecha ${asHora(ontem.f)}` };
  for (let k = 0; k <= 7; k++) {
    const d = (dia + k) % 7, i = intervalo(hours[String(d)]);
    if (!i || (k === 0 && i.a <= min)) continue;
    const quando = k === 0 ? 'hoje' : k === 1 ? 'amanhã' : DIAS[d];
    return { aberto: false, proxima: { dia: d, hora: hm(i.a), quando }, texto: `Fechado no momento · abre ${quando} às ${hm(i.a)}` };
  }
  return { aberto: false, proxima: null, texto: 'Fechado no momento' };
}

export function textoHorarios(hours = HORARIOS_PADRAO) {
  return [1, 2, 3, 4, 5, 6, 0].map(d => {
    const h = hours[String(d)], i = intervalo(h);
    return { dia: DIAS_LONGOS[d], texto: i ? `${hm(i.a)} ${asHora(i.f)}` : 'Fechado' };
  });
}

/* Taxa em centavos para uma distância por ruas em metros. Mesma conta das regras do Firestore.
 * Com tabela por km (cfg.tiers: centavos de 1 km, 2 km, …; km quebrado conta o km de cima) ela vale no lugar
 * da conta base + por km. Com cfg.freeAbove > 0, pedido com subtotal a partir desse valor não paga entrega. */
export function taxaEntrega(distM, cfg = ENTREGA_PADRAO, subtotal = 0) {
  if (!Number.isSafeInteger(distM) || distM <= 0) throw Error('Distância inválida');
  if (distM > cfg.maxKm * 1000) return null;
  if (teleGratis(cfg, subtotal)) return 0;
  if (Array.isArray(cfg.tiers) && cfg.tiers.length) {
    const v = cfg.tiers[Math.ceil(distM / 1000) - 1];
    return Number.isSafeInteger(v) && v >= 0 ? v : null;
  }
  const base = cfg.baseKm * 1000;
  return distM <= base ? cfg.baseFee : cfg.baseFee + cfg.perKm * Math.ceil((distM - base) / 1000);
}

/* Entrega paga com cartão: o motoboy volta com a maquininha, então soma cfg.cardFee na tele (não vale com tele grátis). */
export const PAGAMENTOS_CARTAO = ['Cartão de débito', 'Cartão de crédito'];
export const taxaCartao = (cfg, pagamento, subtotal) =>
  PAGAMENTOS_CARTAO.includes(pagamento) && Number.isSafeInteger(cfg?.cardFee) && cfg.cardFee > 0 && !teleGratis(cfg, subtotal) ? cfg.cardFee : 0;
export const teleGratis = (cfg, subtotal) => Number.isSafeInteger(cfg?.freeAbove) && cfg.freeAbove > 0 && subtotal >= cfg.freeAbove;

/* Tabela por km do painel: uma linha por km, "1 km = 10,00". Devolve a lista em centavos (1 km, 2 km, …)
 * ou lança erro dizendo a linha errada. Os km precisam começar em 1 e seguir sem pular. */
export function lerTabelaKm(texto) {
  const linhas = String(texto || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!linhas.length) throw Error('Preencha a tabela de tele por km.');
  const out = [];
  for (const l of linhas) {
    const m = /^(\d{1,3})\s*(?:km)?\s*[=:\-–]\s*(?:R\$\s*)?(\d{1,4}(?:[.,]\d{1,2})?)$/i.exec(l);
    if (!m) throw Error(`Linha da tabela não entendida: "${l}". Use, por exemplo, 3 km = 15,00`);
    const km = +m[1], c = Math.round(Number(m[2].replace(',', '.')) * 100);
    if (km !== out.length + 1) throw Error(`A tabela precisa seguir 1 km, 2 km, 3 km… sem pular (veio ${km} km depois de ${out.length} km).`);
    out.push(c);
  }
  if (out.length > 100) throw Error('A tabela vai até no máximo 100 km.');
  return out;
}
export const textoTabelaKm = tiers => (tiers || []).map((c, i) => `${i + 1} km = ${(c / 100).toFixed(2).replace('.', ',')}`).join('\n');

/* Tabela de taxa por bairro (storefront/config.districts = { id: { n: nome, f: centavos } })
 * em lista ordenada por nome. Entradas inválidas ficam de fora. */
export function bairrosDaLoja(districts) {
  if (!districts || typeof districts !== 'object') return [];
  return Object.entries(districts)
    .filter(([id, b]) => id && b && typeof b.n === 'string' && b.n.trim() && Number.isSafeInteger(b.f) && b.f >= 0)
    .map(([id, b]) => ({ id, nome: b.n.trim(), taxa: b.f }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

/* ---------- catálogo do PDV → vitrine ---------- */
export const PDV_HOST = 'https://sao-luiz-cervejaria.web.app';
export const semAcento = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const slug = s => semAcento(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

const ORDEM_CATEGORIAS = ['Combos', 'Cerveja latão', 'Cerveja litrão e 600 ml', 'Cerveja long neck', 'Cerveja retornável 300 ml', 'Chopp', 'Copão', 'Whiskies', 'Vodkas', 'Destilados', 'Mansão Maromba', 'Beats e Ice', 'Maracutala', 'Caipirinhas', 'Vinho', 'Espumantes', 'Energéticos', 'Refrigerantes e sucos', 'Água', 'Gelo + gelo de sabor', 'Picolé Sorvete e Açaí', 'Doces', 'Carvão', 'Narguilé', 'Conveniência'];
const NOME_CATEGORIA = { 'Gelo + gelo de sabor': 'Gelo', 'Cerveja litrão e 600 ml': 'Litrão e 600 ml', 'Cerveja long neck': 'Long Neck', 'Cerveja retornável 300 ml': 'Retornável', 'Cerveja latão': 'Latão', 'Picolé Sorvete e Açaí': 'Picolé, sorvete e açaí', 'Vinho': 'Vinhos' };

export function fotoProduto(p) {
  if (typeof p.photoData === 'string' && /^data:image\/webp;base64,/.test(p.photoData)) return p.photoData;
  const f = String(p.photoPath || '');
  if (/^\/products\/[\w./?=-]+$/.test(f)) return PDV_HOST + f;
  if (/^https:\/\//.test(f)) return f;
  return '';
}

export const ehKit = p => !!p.blockedReason || p.category === 'Combos';

/* Fardo de latão: 12 unidades com R$ 2,00 de desconto no total do fardo (não por unidade). */
export const FARDO = 12, DESCONTO_FARDO = 200;
export const precoFardo = unit => unit * FARDO - DESCONTO_FARDO;
/* Combo com energético: o cliente escolhe o sabor do Baly 2 L; o preço do combo não muda. */
export const comboComBaly = p => p.category === 'Combos' && /baly|energ[eé]tico/i.test(`${p.name} ${p.description || ''}`);
export const ehBaly2l = c => /^energ[eé]tico baly .+ 2 ?l$/i.test(String(c.nome || c.name || '').trim());
export const nomeSabor = nome => String(nome || '').replace(/^energ[eé]tico\s+/i, '').replace(/\s*2\s*l$/i, '').trim() + ' 2L';
export function saboresBaly(cards) {
  return cards.filter(c => ehBaly2l(c)).sort((a, b) => (/tradicional/i.test(b.nome) - /tradicional/i.test(a.nome)) || a.nome.localeCompare(b.nome, 'pt-BR'));
}
/* Sabor sugerido pela descrição do combo ("1 Baly Melancia 2 L"); sem correspondência, o primeiro disponível. */
export function saborPadrao(combo, sabores) {
  const d = semAcento(`${combo.nome} ${combo.descricao}`);
  const ok = sabores.filter(s => s.disponivel);
  return ok.find(s => d.includes(semAcento(nomeSabor(s.nome).replace(/^baly\s+/i, '').replace(/ 2L$/, '')))) || ok[0] || null;
}

/* Copão: o cliente escolhe o energético em lata e o gelo; só a dose dupla muda o preço.
 * O PDV desconta do estoque o energético e o gelo escolhidos. Saco de gelo 2,5 kg não entra no copão. */
export const ehEnergeticoLata = c => c.categoria === 'Energéticos' && !/\b2\s?l\b/i.test(c.nome);
export const ehGeloCopao = c => c.categoria === 'Gelo + gelo de sabor' && !/2[,.]?5\s?kg/i.test(c.nome);
const ordemNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true });
export const energeticosCopao = cards => cards.filter(ehEnergeticoLata).sort(ordemNome);
export const gelosCopao = cards => cards.filter(ehGeloCopao).sort(ordemNome);
export const nomeEnergetico = nome => String(nome || '').replace(/^energ[eé]tico\s+/i, '').trim();

/* Converte os documentos do PDV em cartões da vitrine. Pausados, sem preço e doses duplas
 * (que viram opção do copão) não aparecem como produtos. */
export function montarVitrine(docs) {
  // Produto marcado como "não exibir na loja virtual" fica só no PDV.
  const ativos = docs.filter(p => p.active !== false && p.showOnSite !== false && p.name);
  const cards = [];
  for (const p of ativos) {
    if (isDoubleDose(p)) continue;
    if (!Number.isSafeInteger(p.price) || p.price <= 0) continue;
    const dupla = doubleDoseFor(p, ativos);
    const categoria = catalogCategory(p);
    cards.push({
      id: p.id, nome: p.name.trim(), descricao: String(p.description || '').trim(), volume: String(p.volume || ''),
      categoria, categoriaId: slug(categoria), preco: p.price, foto: fotoProduto(p),
      estoque: Number.isSafeInteger(p.stock) ? p.stock : null,
      disponivel: p.stock !== 0, kit: ehKit(p), vendidos: p.soldUnits || 0,
      latao: categoria === 'Cerveja latão' && !isDoubleDose(p), baly: comboComBaly(p), copao: p.category === 'Copão',
      dupla: dupla && Number.isSafeInteger(dupla.price) && dupla.price > 0 && dupla.active !== false
        ? { id: dupla.id, nome: dupla.name.trim(), preco: dupla.price, estoque: Number.isSafeInteger(dupla.stock) ? dupla.stock : null, disponivel: dupla.stock !== 0 && p.stock !== 0 } // copão esgotado vale para as duas doses
        : null,
    });
  }
  cards.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  return cards;
}

export function categoriasDaVitrine(cards) {
  const presentes = [...new Set(cards.map(c => c.categoria))];
  const pos = c => { const i = ORDEM_CATEGORIAS.indexOf(c); return i < 0 ? 999 : i; };
  return presentes.sort((a, b) => pos(a) - pos(b) || a.localeCompare(b, 'pt-BR'))
    .map(c => ({ id: slug(c), nome: NOME_CATEGORIA[c] || c, original: c }));
}

/* Item do carrinho: chave "id" (produto), "id|dupla" (copão com dose dupla),
 * "id|fardo" (latão em fardo de 12), "id|sabor:<id do Baly 2 L>" (combo com o sabor escolhido)
 * ou "id|copao:<normal|dupla>:<id do energético>:<id do gelo>" (copão montado). */
export function linhaDoCarrinho(chave, cards) {
  const [id, opcao] = String(chave).split('|');
  const c = cards.find(x => x.id === id);
  if (!c) return null;
  if (opcao === 'fardo') {
    if (!c.latao) return null;
    return { chave, productId: c.id, nome: `Fardo ${FARDO} un · ${c.nome}`, preco: precoFardo(c.preco), unidades: FARDO, desconto: DESCONTO_FARDO, precoUnidade: c.preco,
      estoque: c.estoque != null ? Math.floor(c.estoque / FARDO) : null, disponivel: c.disponivel && (c.estoque == null || c.estoque >= FARDO), kit: false, foto: c.foto, card: c };
  }
  if (String(opcao || '').startsWith('sabor:')) {
    const s = cards.find(x => x.id === opcao.slice(6));
    if (!c.baly || !s || !ehBaly2l(s)) return null;
    return { chave, productId: c.id, nome: `${c.nome} · ${nomeSabor(s.nome)}`, preco: c.preco, sabor: { productId: s.id, nome: s.nome },
      estoque: c.estoque, disponivel: c.disponivel && s.disponivel, kit: true, foto: c.foto, card: c };
  }
  if (String(opcao || '').startsWith('copao:')) {
    const [, dose, energiaId, geloId] = opcao.split(':');
    const e = cards.find(x => x.id === energiaId), g = cards.find(x => x.id === geloId);
    const base = dose === 'dupla' ? c.dupla : dose === 'normal' ? c : null;
    if (!c.copao || !base || !e || !g || !ehEnergeticoLata(e) || !ehGeloCopao(g)) return null;
    const estoques = [base.estoque, e.estoque, g.estoque].filter(n => n != null);
    return { chave, productId: base.id, nome: `${base.nome} · ${nomeEnergetico(e.nome)} · ${g.nome}`, preco: base.preco,
      copao: { dose, energia: { productId: e.id, nome: e.nome }, gelo: { productId: g.id, nome: g.nome } },
      estoque: estoques.length ? Math.min(...estoques) : null, disponivel: base.disponivel && e.disponivel && g.disponivel, kit: false, foto: c.foto, card: c };
  }
  if (opcao === 'dupla') {
    if (!c.dupla) return null;
    return { chave, productId: c.dupla.id, nome: c.dupla.nome, preco: c.dupla.preco, estoque: c.dupla.estoque, disponivel: c.dupla.disponivel, kit: false, foto: c.foto, card: c };
  }
  return { chave, productId: c.id, nome: c.nome + (c.dupla ? ' (dose normal)' : ''), preco: c.preco, estoque: c.estoque, disponivel: c.disponivel, kit: c.kit, foto: c.foto, card: c };
}

export const brl = cents => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function codigoPedido(date = new Date(), rnd = Math.random) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: '2-digit', month: '2-digit', day: '2-digit' }).formatToParts(date).map(x => [x.type, x.value]));
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = ''; for (let i = 0; i < 4; i++) s += abc[Math.floor(rnd() * abc.length)];
  return `SL-${p.year}${p.month}${p.day}-${s}`;
}

export function telefoneValido(t) { const d = String(t || '').replace(/\D/g, ''); return d.length >= 10 && d.length <= 13; }
