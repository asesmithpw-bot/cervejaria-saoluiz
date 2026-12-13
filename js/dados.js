/* Cervejaria São Luiz — camada de dados.
 * Toda leitura de produtos/configurações e todo envio de pedidos passa por aqui.
 * Hoje a fonte é o arquivo dados/produtos.json; na integração com o PDV basta
 * trocar config.integracao (ver docs/INTEGRACAO-PDV.md) sem mexer na loja.
 */
window.Dados = (() => {
  const RASCUNHO = 'sl_rascunho_v1';

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const brl = v => Number(v || 0).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
  // Aceita 12.90, 12,90, 1.234,56 e "R$ 12,90".
  const num = v => {
    if (v == null || v === '') return null;
    let s = String(v).replace(/[R$\s]/g, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    const n = Number(s); return Number.isFinite(n) ? n : null;
  };
  // Só aceita fotos locais (fotos/...), imagens embutidas ou https.
  const fotoSegura = f => typeof f === 'string' && (/^(fotos|img)\/[\w\-.]+$/.test(f) || /^\/_blob\/[\w\-.]+$/.test(f) || /^data:image\/(jpeg|png|webp);base64,/.test(f) || /^https:\/\//.test(f)) ? f : '';

  function normalizaProduto(p, i) {
    const preco = num(p.preco);
    const promo = num(p.preco_promocional);
    const estoque = p.estoque === '' || p.estoque == null ? null : num(p.estoque);
    return {
      id: String(p.id || p.codigo_pdv || 'p' + i),
      codigo_pdv: String(p.codigo_pdv || ''),
      nome: String(p.nome || '').trim(),
      descricao: String(p.descricao || '').trim(),
      categoria: String(p.categoria || ''),
      preco: preco ?? 0,
      preco_promocional: promo && preco && promo < preco ? promo : null,
      foto: fotoSegura(p.foto),
      disponivel: p.disponivel !== false && (estoque == null || estoque > 0),
      estoque,
      destaque: !!p.destaque,
      ordem: num(p.ordem) ?? i,
      volume: String(p.volume || ''),
      itens_combo: Array.isArray(p.itens_combo) ? p.itens_combo.map(String) : [],
      conferir: String(p.conferir || '')
    };
  }
  const precoFinal = p => p.preco_promocional ?? p.preco;

  async function lerJSON(url) {
    const r = await fetch(url, {cache: 'no-store'});
    if (!r.ok) throw new Error(url + ' respondeu ' + r.status);
    return r.json();
  }

  function lerRascunho() { try { return JSON.parse(localStorage.getItem(RASCUNHO) || 'null'); } catch (e) { return null; } }
  function salvarRascunho(d) { localStorage.setItem(RASCUNHO, JSON.stringify(d)); }
  function apagarRascunho() { try { localStorage.removeItem(RASCUNHO); } catch (e) {} }

  /* Carrega config + produtos. opcoes.rascunho=true usa a versão em edição no painel. */
  async function carregar(opcoes = {}) {
    let config, bruto;
    const rasc = opcoes.rascunho ? lerRascunho() : null;
    if (rasc) { config = rasc.config; bruto = rasc.produtos; }
    else {
      config = await lerJSON('dados/config.json');
      const integ = config.integracao || {};
      // Futuro: fonte_produtos "api" lê direto do PDV (GET {url_api_pdv}/produtos).
      const url = integ.fonte_produtos === 'api' && integ.url_api_pdv ? integ.url_api_pdv.replace(/\/$/, '') + '/produtos' : (integ.url_produtos || 'dados/produtos.json');
      bruto = await lerJSON(url);
    }
    const lista = (Array.isArray(bruto) ? bruto : bruto.produtos || []).map(normalizaProduto).filter(p => p.nome);
    lista.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR'));
    return {config, produtos: lista, bruto, rascunho: !!rasc};
  }

  /* Pedido em formato estruturado: é o mesmo objeto que o PDV vai receber. */
  function montarPedido({itens, produtos, cliente, modalidade, endereco, zona, pagamento, troco, observacao, config}) {
    const linhas = Object.entries(itens).map(([id, qtd]) => {
      const p = produtos.find(x => x.id === id);
      if (!p) return null;
      const unit = precoFinal(p);
      return {id: p.id, codigo_pdv: p.codigo_pdv, nome: p.nome, quantidade: qtd, preco_unitario: unit, subtotal: +(unit * qtd).toFixed(2)};
    }).filter(Boolean);
    const subtotal = +linhas.reduce((t, l) => t + l.subtotal, 0).toFixed(2);
    const e = config.entrega || {};
    let taxa = null; // null = a combinar
    if (modalidade === 'retirada') taxa = 0;
    else if (e.frete_gratis_acima > 0 && subtotal >= e.frete_gratis_acima) taxa = 0;
    else if (zona) taxa = num(zona.valor);
    const agora = new Date();
    const p2 = n => String(n).padStart(2, '0');
    const codigo = 'SL' + String(agora.getFullYear()).slice(2) + p2(agora.getMonth() + 1) + p2(agora.getDate()) + '-' + p2(agora.getHours()) + p2(agora.getMinutes()) + '-' + Math.random().toString(36).slice(2, 5).toUpperCase();
    return {
      codigo, criado_em: agora.toISOString(), origem: 'loja_online',
      cliente, modalidade, endereco: modalidade === 'entrega' ? endereco : null,
      zona_entrega: modalidade === 'entrega' && zona ? zona.nome : null,
      pagamento, troco_para: pagamento === 'Dinheiro' && troco ? num(troco) : null,
      observacao: observacao || '', itens: linhas, subtotal,
      taxa_entrega: taxa, total: +(subtotal + (taxa || 0)).toFixed(2), status: 'novo'
    };
  }

  function textoWhatsApp(p, config) {
    const L = [];
    L.push(`*Pedido ${p.codigo}* · ${config.loja?.nome || 'Cervejaria São Luiz'}`, '');
    p.itens.forEach(i => L.push(`• ${i.quantidade}x ${i.nome}${i.codigo_pdv ? ' [' + i.codigo_pdv + ']' : ''} — ${brl(i.subtotal)}`));
    L.push('', `Subtotal: ${brl(p.subtotal)}`);
    if (p.modalidade === 'retirada') L.push('Retirada na loja');
    else L.push(`Entrega${p.zona_entrega ? ' (' + p.zona_entrega + ')' : ''}: ${p.taxa_entrega == null ? 'taxa a combinar' : p.taxa_entrega ? brl(p.taxa_entrega) : 'grátis'}`);
    L.push(`*Total: ${brl(p.total)}*${p.taxa_entrega == null ? ' + entrega' : ''}`, '');
    L.push(`Pagamento: ${p.pagamento}${p.troco_para ? ' (troco para ' + brl(p.troco_para) + ')' : ''}`);
    L.push(`Nome: ${p.cliente.nome}`);
    if (p.cliente.telefone) L.push(`Telefone: ${p.cliente.telefone}`);
    if (p.endereco) {
      const e = p.endereco;
      L.push(`Endereço: ${e.rua}, ${e.numero}${e.complemento ? ' – ' + e.complemento : ''} – ${e.bairro}`);
      if (e.referencia) L.push(`Referência: ${e.referencia}`);
    }
    if (p.observacao) L.push(`Obs.: ${p.observacao}`);
    return L.join('\n');
  }

  function linkWhatsApp(texto, config) {
    const n = String(config.whatsapp?.numero || '').replace(/\D/g, '');
    return n.length >= 12 ? `https://wa.me/${n}?text=${encodeURIComponent(texto)}` : null;
  }

  /* Futuro: envio_pedidos "api+whatsapp" grava o pedido no PDV (POST {url_api_pdv}/pedidos)
   * para impressão automática, e depois abre o WhatsApp normalmente. */
  async function registrarPedido(pedido, config) {
    const integ = config.integracao || {};
    if (!/api/.test(integ.envio_pedidos || '') || !integ.url_api_pdv) return {registrado: false};
    const r = await fetch(integ.url_api_pdv.replace(/\/$/, '') + '/pedidos', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(pedido)});
    return {registrado: r.ok};
  }

  /* ---------- banco de dados (capability db do site) ----------
   * Coleção "produtos" (um documento por produto, id = id do produto) e documento "loja/config".
   * Sem banco (site em hospedagem própria sem backend, ou visitante sem acesso), a loja usa os arquivos JSON. */
  let _db;
  async function obterBanco() {
    if (_db !== undefined) return _db;
    try { _db = window.claude?.use ? await window.claude.use('db') : null; } catch (e) { _db = null; }
    return _db;
  }
  function ouvirBanco(db, aoReceber, aoFalhar) {
    let prods = null, cfg = null, ok = false;
    const timer = setTimeout(() => { if (!ok) aoFalhar?.({code: 'timeout'}); }, 10000);
    const emitir = () => {
      if (!prods || !cfg) return;
      const cache = prods.cache || cfg.cache;
      if (!cache && !ok) { ok = true; clearTimeout(timer); }
      aoReceber({produtos: prods.lista, config: cfg.dado, fromCache: cache});
    };
    const erro = e => { clearTimeout(timer); aoFalhar?.(e); };
    const u1 = db.collection('produtos').onSnapshot(s => { prods = {lista: s.docs.map(d => d.data()), cache: s.metadata.fromCache}; emitir(); }, erro);
    const u2 = db.doc('loja/config').onSnapshot(s => { cfg = {dado: s.exists ? s.data() : null, cache: s.metadata.fromCache}; emitir(); }, erro);
    return () => { u1(); u2(); };
  }
  // Ordena e normaliza uma lista bruta (do JSON, do banco ou da API do PDV).
  function prepararLista(bruto) {
    const lista = (Array.isArray(bruto) ? bruto : bruto?.produtos || []).map(normalizaProduto).filter(p => p.nome);
    lista.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR'));
    return lista;
  }

  return {obterBanco, ouvirBanco, prepararLista, esc, brl, num, fotoSegura, normalizaProduto, precoFinal, carregar, montarPedido, textoWhatsApp, linkWhatsApp, registrarPedido, lerRascunho, salvarRascunho, apagarRascunho};
})();
