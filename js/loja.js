/* Cervejaria São Luiz — vitrine, carrinho e finalização pelo WhatsApp. */
{
const D = window.Dados, $ = id => document.getElementById(id), esc = D.esc, brl = D.brl;
const CARRINHO = 'sl_carrinho_v1';

const ICONES = {
  combos: '<path d="M4 9h16v11H4zM3 6h18v3H3zM12 6v14"/><path d="M12 6c-2-3-6-3-6 0M12 6c2-3 6-3 6 0"/>',
  cervejas: '<path d="M10 2h4v5c0 1 2 2 2 4v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V11c0-2 2-3 2-4z"/><path d="M8 13h8v5H8z"/>',
  chopp: '<path d="M5 8h10v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><path d="M15 10h2a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-2"/><path d="M5 8a2.5 2.5 0 0 1 3-3 3 3 0 0 1 5 0 2.5 2.5 0 0 1 2 3"/><path d="M8 12v6M12 12v6"/>',
  whiskies: '<path d="M5 6h14l-1.5 14h-11z"/><path d="M6 12h12"/><path d="M9 15l2 2 3-3"/>',
  vodkas: '<path d="M10 2h4v4l1 2v13a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V8l1-2z"/><path d="M9 12h6v5H9z"/>',
  destilados: '<path d="M9 2h6M10 2v6L5 18a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-10V2"/><path d="M7 15h10"/>',
  energeticos: '<path d="M7 3h10l-1 2v14l1 2H7l1-2V5z"/><path d="M13 7l-3 5h4l-3 5"/>',
  refrigerantes: '<path d="M10 2h4v3c2 1 3 3 3 5v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V10c0-2 1-4 3-5z"/><path d="M7 12h10M7 17h10"/>',
  gelo: '<path d="M12 2l8 4.5v9L12 20l-8-4.5v-9z"/><path d="M12 11l8-4.5M12 11 4 6.5M12 11v9"/>',
  conveniencia: '<path d="M5 8h14l-1 13H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  'long-neck': '<path d="M10.5 2h3v6c0 1 2.5 2 2.5 4.5V21a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-8.5C8 10 10.5 9 10.5 8z"/><path d="M8 15h8"/>',
  copao: '<path d="M6 5h12l-1.5 16h-9z"/><path d="M14 2l-2 9"/><path d="M6.5 10h11"/>',
  maromba: '<path d="M8 3h8v18H8z"/><path d="M8 7h8M8 17h8"/><path d="M12 10v4"/>',
  'beats-e-ice': '<path d="M10 2h4v4c1.5 1 2 2.5 2 4v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10c0-1.5.5-3 2-4z"/><path d="M9.5 14l2 2 3-3"/>',
  maracutala: '<path d="M10 2h4v5l2 3v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10l2-3z"/><circle cx="12" cy="15" r="2.5"/>',
  vinhos: '<path d="M8 2h8l-.5 6a3.5 3.5 0 0 1-7 0z"/><path d="M12 11.5V20M8.5 21h7"/>',
  espumantes: '<path d="M9 2h6l-.5 7a2.5 2.5 0 0 1-5 0z"/><path d="M12 11.5V20M9 21h6"/><path d="M17 3l2-1M18 6h2"/>',
  agua: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/><path d="M9 14a3 3 0 0 0 3 3"/>',
  'picole-sorvete-e-acai': '<path d="M8 4a4 4 0 0 1 8 0v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2z"/><path d="M12 16v6"/>',
  doces: '<path d="M8 8h8v8H8z"/><path d="M8 8 4 5v14l4-3M16 8l4-3v14l-4-3"/>',
  carvao: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2-6 1 1.5 2 2 3 1.5-1-2 0-4 0-5.5z"/>',
  narguile: '<path d="M9 21h6l-1-6h-4z"/><path d="M12 15V6M10 6h4M12 6V3"/><path d="M12 11c3 0 6 1 6 4"/>'
};
const icone = id => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONES[id] || ICONES.conveniencia}</svg>`;

let config = null, produtos = [], categorias = [], cat = 'todos', termo = '';
let carrinho = {}, modo = 'retirada', pag = '';
try { carrinho = JSON.parse(localStorage.getItem(CARRINHO) || '{}') || {}; } catch (e) {}
const salvar = () => { try { localStorage.setItem(CARRINHO, JSON.stringify(carrinho)); } catch (e) {} };
const prod = id => produtos.find(p => p.id === id);
const maxQtd = p => p.estoque != null ? Math.max(0, Math.floor(p.estoque)) : 99;

let tt;
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2200); }

/* ---------- idade ---------- */
let maior = false; try { maior = localStorage.getItem('sl_maior18') === '1'; } catch (e) {}
if (maior) $('idade').classList.add('hide');
$('idadeSim').addEventListener('click', () => { $('idade').classList.add('hide'); try { localStorage.setItem('sl_maior18', '1'); } catch (e) {} });
$('idadeNao').addEventListener('click', () => { $('idadeMsg').textContent = 'Desculpe, o acesso à loja é permitido somente para maiores de 18 anos.'; });

/* ---------- vitrine ---------- */
/* Fotos do catálogo têm uma versão leve (400×500) em fotos/m/ para a vitrine;
   a original (800×1000) fica para telas maiores e para o detalhe do produto. */
const mini = f => /^fotos\/[\w.-]+\.jpg$/.test(f) ? f.replace('fotos/', 'fotos/m/') : '';
function imgProduto(p) {
  const m = mini(p.foto);
  return m
    ? `<img src="${esc(m)}" srcset="${esc(m)} 400w, ${esc(p.foto)} 800w" sizes="(min-width:1000px) 240px, (min-width:600px) 32vw, 50vw" data-full="${esc(p.foto)}" alt="${esc(p.nome)}" loading="lazy" decoding="async" width="400" height="500">`
    : `<img src="${esc(p.foto)}" alt="${esc(p.nome)}" loading="lazy" decoding="async" width="400" height="500">`;
}
// se a versão leve não existir (foto nova enviada pelo painel), usa a original
document.addEventListener('error', e => {
  const i = e.target;
  if (i.tagName === 'IMG' && i.dataset.full) { const f = i.dataset.full; delete i.dataset.full; i.removeAttribute('srcset'); i.src = f; }
}, true);

const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
function compra(p) {
  const q = carrinho[p.id] || 0, nome = esc(p.nome);
  if (!p.disponivel) return `<div class="compra"><button class="add" disabled>Esgotado</button></div>`;
  if (!q) return `<div class="compra"><button class="gold add" data-add aria-label="Adicionar ${nome} ao carrinho">${PLUS}Adicionar</button></div>`;
  return `<div class="compra"><div class="qtd on" role="group" aria-label="Quantidade de ${nome} no carrinho">
    <button data-car="-1" aria-label="Diminuir">−</button><output>${q}</output><button data-car="1" aria-label="Aumentar" ${q >= maxQtd(p) ? 'disabled' : ''}>+</button></div></div>`;
}

function card(p) {
  const off = !p.disponivel;
  const foto = p.foto ? imgProduto(p) : `${icone(p.categoria)}<span>Foto em breve</span>`;
  return `<article class="prod${off ? ' indisp' : ''}" data-id="${esc(p.id)}">
    ${off ? '<span class="selo off">Indisponível</span>' : p.preco_promocional ? '<span class="selo">Oferta</span>' : ''}
    <button class="foto${p.foto ? '' : ' vazia'}" data-ver="${esc(p.id)}" aria-label="Ver detalhes de ${esc(p.nome)}">${foto}</button>
    <div class="corpo">
      <h3>${esc(p.nome)}</h3>
      ${p.descricao ? `<p class="desc">${esc(p.descricao)}</p>` : ''}
      <div class="preco"><b>${brl(D.precoFinal(p))}</b>${p.preco_promocional ? `<s>${brl(p.preco)}</s>` : ''}</div>
      ${compra(p)}
    </div>
  </article>`;
}
function atualizarCards(id) {
  const p = prod(id); if (!p) return;
  document.querySelectorAll(`[data-id="${CSS.escape(id)}"] .compra`).forEach(el => { el.outerHTML = compra(p); });
}

const semAcento = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function filtrados() {
  const t = semAcento(termo.trim());
  return produtos.filter(p => (cat === 'todos' || p.categoria === cat) && (!t || semAcento(p.nome + ' ' + p.descricao + ' ' + p.codigo_pdv).includes(t)));
}

function vitrine() {
  const nomeCat = id => categorias.find(c => c.id === id)?.nome || 'Outros';
  $('cats').innerHTML = [{id: 'todos', nome: 'Todos'}, ...categorias].map(c => `<button data-cat="${esc(c.id)}" aria-pressed="${c.id === cat}">${esc(c.nome)}</button>`).join('');

  const combos = produtos.filter(p => p.categoria === 'combos' && p.disponivel).sort((a, b) => b.destaque - a.destaque);
  $('secCombos').classList.toggle('hide', !combos.length);
  $('faixaCombos').innerHTML = combos.map(card).join('');
  const ofertas = produtos.filter(p => p.preco_promocional && p.disponivel);
  $('secOfertas').classList.toggle('hide', !ofertas.length);
  $('faixaOfertas').innerHTML = ofertas.map(card).join('');
  $('avisoCatalogo').classList.toggle('hide', produtos.length > 0);

  const lista = filtrados();
  $('tituloCat').textContent = termo.trim() ? `Resultados para “${termo.trim()}”` : cat === 'todos' ? 'Todos os produtos' : nomeCat(cat);
  $('contagem').textContent = lista.length ? `${lista.length} produto${lista.length > 1 ? 's' : ''}` : '';
  if (!lista.length) {
    $('lista').innerHTML = `<div class="vazio"><b>${termo.trim() ? 'Nenhum produto encontrado' : produtos.length ? 'Ainda não há produtos nesta categoria' : 'Catálogo em atualização'}</b>Não achou o que procura? Chame no WhatsApp que a gente verifica para você.</div>`;
  } else if (cat === 'todos' && !termo.trim()) {
    // combos já aparecem na faixa "Combos em destaque" logo acima
    $('lista').innerHTML = categorias.concat([{id: '', nome: 'Outros'}]).filter(c => !(c.id === 'combos' && combos.length)).map(c => {
      const ps = lista.filter(p => c.id ? p.categoria === c.id : !categorias.some(k => k.id === p.categoria));
      if (!ps.length) return '';
      const lim = 6;
      return `<div class="grupo"><div class="gtopo"><h3>${esc(c.nome)} <small>${ps.length}</small></h3>${ps.length > lim && c.id ? `<button class="vermais" data-ir="${esc(c.id)}">Ver todos</button>` : ''}</div><div class="grade">${ps.slice(0, lim).map(card).join('')}</div></div>`;
    }).join('');
  } else {
    $('lista').innerHTML = `<div class="grade">${lista.map(card).join('')}</div>`;
  }
}

function abrirProduto(p) {
  const off = !p.disponivel;
  $('modalC').innerHTML = `${p.foto ? `<img src="${esc(p.foto)}" alt="${esc(p.nome)}">` : ''}
    <div style="display:flex;justify-content:space-between;gap:10px;align-items:start;margin-top:16px"><h2 style="font-size:22px">${esc(p.nome)}</h2><button id="mFechar">Fechar</button></div>
    ${p.descricao ? `<p>${esc(p.descricao)}</p>` : ''}
    ${p.volume ? `<p class="small">Volume/quantidade: ${esc(p.volume)}</p>` : ''}
    <div class="preco"><b>${brl(D.precoFinal(p))}</b>${p.preco_promocional ? `<s>${brl(p.preco)}</s>` : ''}${off ? ' <span class="selo off" style="position:static">Indisponível</span>' : ''}</div>
    <div class="prod modalCompra" data-id="${esc(p.id)}">${compra(p)}</div>`;
  $('modal').showModal();
  $('mFechar').addEventListener('click', () => $('modal').close());
}

/* altera a quantidade no carrinho (cards, detalhe do produto e carrinho usam a mesma regra) */
function mudar(id, d) {
  const p = prod(id); if (!p) return;
  const atual = carrinho[id] || 0;
  if (d > 0 && !p.disponivel) return;
  if (d > 0 && atual + d > maxQtd(p)) { toast('Quantidade máxima disponível já está no carrinho'); return; }
  if (atual + d <= 0) delete carrinho[id]; else carrinho[id] = atual + d;
  resumo(); atualizarCards(id);
  if (d > 0 && !atual) toast(`${p.nome} no carrinho`);
}

function irPara(novaCat) {
  cat = novaCat; termo = ''; $('busca').value = ''; vitrine(); $('catalogo').scrollIntoView();
  document.querySelector(`#cats [data-cat="${CSS.escape(cat)}"]`)?.scrollIntoView({block: 'nearest', inline: 'center'});
}
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.cat) { irPara(b.dataset.cat); return; }
  if (b.dataset.ir) { irPara(b.dataset.ir); return; }
  if (b.dataset.ver) { const p = prod(b.dataset.ver); if (p) abrirProduto(p); return; }
  const art = b.closest('[data-id]'); if (!art) return;
  if (b.dataset.car) mudar(art.dataset.id, +b.dataset.car);
  else if (b.hasAttribute('data-add')) mudar(art.dataset.id, 1);
});
let tb;
$('busca').addEventListener('input', e => {
  const antes = termo.trim(); termo = e.target.value; clearTimeout(tb);
  tb = setTimeout(() => { if (termo.trim()) cat = 'todos'; vitrine(); if (termo.trim() && !antes) $('catalogo').scrollIntoView(); }, 150);
});
$('busca').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('catalogo').scrollIntoView(); } });

/* ---------- entrega / informações ---------- */
function infoEntrega() {
  const e = config.entrega || {}, l = config.loja || {};
  const taxas = (e.taxas || []).filter(t => t.nome);
  const blocos = [];
  if (e.retirada !== false) blocos.push(`<div><h3>Retirada na loja</h3><p style="margin:0"><a class="mapa" href="${linkMapa(l.endereco)}" target="_blank" rel="noopener">${esc(l.endereco || '')}</a></p><p class="small" style="margin:6px 0 0"><a class="mapa" href="${linkMapa(l.endereco)}" target="_blank" rel="noopener">Ver no Google Maps</a></p>${l.horarios ? `<p class="small" style="margin:8px 0 0;white-space:pre-line">${esc(l.horarios)}</p>` : ''}</div>`);
  if (e.entrega !== false) blocos.push(`<div><h3>Entrega</h3>${taxas.length ? `<div class="taxas">${taxas.map(t => `<div><span>${esc(t.nome)}</span><b>${D.num(t.valor) ? brl(D.num(t.valor)) : 'Grátis'}</b></div>`).join('')}</div>` : '<p style="margin:0">A taxa de entrega é informada pelo WhatsApp quando confirmamos o pedido.</p>'}
    ${e.pedido_minimo > 0 ? `<p class="small" style="margin:8px 0 0">Pedido mínimo: ${brl(e.pedido_minimo)}</p>` : ''}
    ${e.frete_gratis_acima > 0 ? `<p class="small" style="margin:8px 0 0">Entrega grátis acima de ${brl(e.frete_gratis_acima)}</p>` : ''}
    ${e.observacao ? `<p class="small" style="margin:8px 0 0">${esc(e.observacao)}</p>` : ''}</div>`);
  blocos.push(`<div><h3>Pagamento</h3><ul>${(config.pagamentos || []).map(p => `<li>${esc(p)}</li>`).join('')}</ul></div>`);
  blocos.push(`<div><h3>Como pedir</h3><ul><li>Escolha os produtos e as quantidades</li><li>Informe entrega ou retirada e o pagamento</li><li>Envie o pedido pronto pelo WhatsApp</li><li>A loja confirma disponibilidade e valor final</li></ul></div>`);
  $('infoEntrega').innerHTML = blocos.join('');
  if (l.endereco) { $('rodEnd').textContent = l.endereco; $('rodEnd').href = linkMapa(l.endereco); $('bannerMapa').href = linkMapa(l.endereco); $('bannerEnd').textContent = l.endereco; }
}

/* ---------- carrinho ---------- */
function zonaAtual() { const t = (config.entrega?.taxas || []).filter(t => t.nome); return t[+$('fZona').value] || null; }
function totais() {
  const e = config.entrega || {};
  const sub = Object.entries(carrinho).reduce((t, [id, q]) => { const p = prod(id); return t + (p ? D.precoFinal(p) * q : 0); }, 0);
  let ent = null;
  if (modo === 'retirada') ent = 0;
  else if (e.frete_gratis_acima > 0 && sub >= e.frete_gratis_acima) ent = 0;
  else if (zonaAtual()) ent = D.num(zonaAtual().valor) || 0;
  return {sub, ent, tot: sub + (ent || 0)};
}

function resumo() {
  // remove itens que saíram do catálogo
  Object.keys(carrinho).forEach(id => { if (!prod(id) || carrinho[id] <= 0) delete carrinho[id]; });
  const n = Object.values(carrinho).reduce((a, b) => a + b, 0), t = totais();
  $('nTopo').textContent = n; $('nTopo').classList.toggle('hide', !n);
  $('nFlut').textContent = n; $('nFlutTxt').textContent = n === 1 ? 'item' : 'itens'; $('totFlut').textContent = brl(t.sub);
  $('flutCarrinho').classList.toggle('hide', !n); document.body.classList.toggle('comItens', !!n);
  $('flutCarrinho').setAttribute('aria-label', `Ver carrinho: ${n} ${n === 1 ? 'item' : 'itens'}, ${brl(t.sub)}`);
  $('itens').innerHTML = n ? Object.entries(carrinho).map(([id, q]) => { const p = prod(id); return `
    <div class="item" data-id="${esc(id)}">
      ${p.foto ? `<img src="${esc(mini(p.foto) || p.foto)}" data-full="${esc(p.foto)}" alt="">` : '<img src="img/logo.png" alt="">'}
      <div><b>${esc(p.nome)}</b><div class="small">${brl(D.precoFinal(p))} cada${p.disponivel ? '' : ' · <span style="color:#ff9a7a">indisponível</span>'}</div>
        <div class="qtd"><button data-car="-1" aria-label="${q === 1 ? 'Remover' : 'Diminuir'}">${q === 1 ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg>' : '−'}</button><output>${q}</output><button data-car="1" aria-label="Aumentar" ${q >= maxQtd(p) ? 'disabled' : ''}>+</button></div></div>
      <b>${brl(D.precoFinal(p) * q)}</b>
    </div>`; }).join('') : '<div class="vazio" style="margin-top:14px"><b>Seu carrinho está vazio</b>Escolha seus produtos para montar o pedido.</div>';
  $('fin').classList.toggle('hide', !n);
  $('tSub').textContent = brl(t.sub);
  $('tEnt').textContent = modo === 'retirada' ? 'Retirada (sem taxa)' : t.ent == null ? 'A combinar' : t.ent ? brl(t.ent) : 'Grátis';
  $('tTot').textContent = brl(t.tot) + (t.ent == null ? ' + entrega' : '');
  $('enviar').textContent = `Enviar pelo WhatsApp · ${brl(t.tot)}`;
  $('blocoEnd').classList.toggle('hide', modo !== 'entrega');
  $('lTroco').classList.toggle('hide', pag !== 'Dinheiro');
  salvar();
}

function montarFormulario() {
  const e = config.entrega || {};
  const modos = [e.retirada !== false && ['retirada', 'Retirar na loja'], e.entrega !== false && ['entrega', 'Receber em casa']].filter(Boolean);
  modo = modos.some(m => m[0] === modo) ? modo : modos[0]?.[0] || 'retirada';
  $('modos').innerHTML = modos.map(([v, t]) => `<label><input type="radio" name="modo" value="${v}" ${v === modo ? 'checked' : ''}>${t}</label>`).join('');
  const taxas = (e.taxas || []).filter(t => t.nome);
  $('lZona').classList.toggle('hide', !taxas.length);
  setTimeout(() => { if (zonaSel && $('fZona').options[+zonaSel + 1]) $('fZona').value = zonaSel; });
  const zonaSel = $('fZona').value;
  $('fZona').innerHTML = '<option value="">Selecione</option>' + taxas.map((t, i) => `<option value="${i}">${esc(t.nome)}${D.num(t.valor) ? ' · ' + brl(D.num(t.valor)) : ' · grátis'}</option>`).join('');
  if (pag && !(config.pagamentos || []).includes(pag)) pag = '';
  $('pags').innerHTML = (config.pagamentos || []).map(p => `<label><input type="radio" name="pag" value="${esc(p)}" ${p === pag ? 'checked' : ''}>${esc(p)}</label>`).join('');
  if (montarFormulario.feito) return;
  montarFormulario.feito = true;
  // recupera dados do último pedido neste aparelho
  try { const c = JSON.parse(localStorage.getItem('sl_cliente') || '{}'); ['fNome', 'fTel', 'fRua', 'fNum', 'fBairro', 'fComp', 'fRef'].forEach(k => { if (c[k]) $(k).value = c[k]; }); } catch (err) {}
}
$('fin').addEventListener('change', e => {
  if (e.target.name === 'modo') modo = e.target.value;
  if (e.target.name === 'pag') pag = e.target.value;
  resumo();
});
$('fin').addEventListener('submit', e => e.preventDefault());

function validar() {
  const e = config.entrega || {}, t = totais();
  if (!Object.keys(carrinho).length) return 'Seu carrinho está vazio.';
  const indisp = Object.keys(carrinho).map(prod).filter(p => !p.disponivel);
  if (indisp.length) return `Remova os itens indisponíveis: ${indisp.map(p => p.nome).join(', ')}.`;
  if (!$('fNome').value.trim()) return 'Informe seu nome.';
  if (modo === 'entrega') {
    if ((e.taxas || []).some(x => x.nome) && !zonaAtual()) return 'Selecione a região de entrega.';
    if (!$('fRua').value.trim() || !$('fNum').value.trim() || !$('fBairro').value.trim()) return 'Preencha rua, número e bairro para a entrega.';
  }
  if (!pag) return 'Escolha a forma de pagamento.';
  if (e.pedido_minimo > 0 && t.sub < e.pedido_minimo) return `O pedido mínimo é de ${brl(e.pedido_minimo)}.`;
  return '';
}

$('enviar').addEventListener('click', ev => {
  const msg = validar();
  $('erro').textContent = msg;
  if (msg) { ev.preventDefault(); return; }
  const pedido = D.montarPedido({
    itens: carrinho, produtos, config, modalidade: modo, pagamento: pag, troco: $('fTroco').value, observacao: $('fObs').value.trim(),
    cliente: {nome: $('fNome').value.trim(), telefone: $('fTel').value.trim()},
    endereco: {rua: $('fRua').value.trim(), numero: $('fNum').value.trim(), bairro: $('fBairro').value.trim(), complemento: $('fComp').value.trim(), referencia: $('fRef').value.trim()},
    zona: zonaAtual()
  });
  const texto = D.textoWhatsApp(pedido, config);
  const link = D.linkWhatsApp(texto, config);
  try { localStorage.setItem('sl_cliente', JSON.stringify(Object.fromEntries(['fNome', 'fTel', 'fRua', 'fNum', 'fBairro', 'fComp', 'fRef'].map(k => [k, $(k).value])))); localStorage.setItem('sl_ultimo_pedido', JSON.stringify(pedido)); } catch (e) {}
  D.registrarPedido(pedido, config).catch(() => {});
  if (link) { $('enviar').href = link; }
  else {
    // Sem número cadastrado: copia o pedido e abre o link do WhatsApp da loja.
    $('enviar').href = config.whatsapp?.link_alternativo || 'https://wa.me/qr/IGE23RNUQKGPC1';
    navigator.clipboard?.writeText(texto).then(() => toast('Pedido copiado: cole na conversa do WhatsApp'), () => toast('Abra o WhatsApp e descreva o pedido'));
  }
  $('posEnvio').classList.remove('hide');
});
$('limpar').addEventListener('click', () => { carrinho = {}; $('posEnvio').classList.add('hide'); resumo(); vitrine(); fecharCarrinho(); toast('Carrinho esvaziado'); });

function abrirCarrinho() { $('gaveta').classList.add('aberta'); $('gaveta').setAttribute('aria-hidden', 'false'); $('sombra').classList.remove('hide'); $('fechar').focus(); }
function fecharCarrinho() { $('gaveta').classList.remove('aberta'); $('gaveta').setAttribute('aria-hidden', 'true'); $('sombra').classList.add('hide'); }
$('btnCarrinho').addEventListener('click', abrirCarrinho);
$('flutCarrinho').addEventListener('click', abrirCarrinho);
$('fechar').addEventListener('click', fecharCarrinho);
$('sombra').addEventListener('click', fecharCarrinho);
document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharCarrinho(); });

function linkMapa(endereco) {
  /* abre o endereço no Google Maps (no celular, abre o app de mapas) */
  const q = String(endereco || 'Av. Giavarina, 199 - Passo Fundo - RS, 99054-040').replace(/\s*–\s*/g, ' - ').replace(/CEP\s*/i, '');
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
}

function linksWhatsApp() {
  const n = String(config.whatsapp?.numero || '').replace(/\D/g, '');
  const href = n.length >= 12 ? 'https://wa.me/' + n : (config.whatsapp?.link_alternativo || 'https://wa.me/qr/IGE23RNUQKGPC1');
  $('flutZap').href = href; $('bannerZap').href = href;
  $('dicaEnvio').textContent = n.length >= 12
    ? 'O WhatsApp abre com o pedido escrito; é só tocar em enviar. A loja confirma o pedido e o valor final.'
    : 'Ao tocar, o pedido é copiado e o WhatsApp da loja abre: cole a mensagem na conversa e envie.';
}

/* ---------- início ---------- */
async function iniciar() {
  const hash = location.hash;
  if (hash === '#admin') {
    document.querySelectorAll('main,footer,.flut,#topo').forEach(el => el.classList.add('hide'));
    const s = document.createElement('script'); s.src = 'js/admin.js'; document.body.appendChild(s);
    return;
  }
  try {
    const r = await D.carregar({rascunho: hash === '#rascunho'});
    config = r.config; produtos = r.produtos; categorias = config.categorias || [];
    $('faixaRasc').classList.toggle('hide', !r.rascunho);
  } catch (e) {
    $('lista').innerHTML = '<div class="vazio"><b>Não foi possível carregar o catálogo</b>Atualize a página ou chame no WhatsApp.</div>';
    return;
  }
  linksWhatsApp(); infoEntrega(); montarFormulario(); vitrine(); resumo();
  if (hash !== '#rascunho') conectarBanco();
}

/* Catálogo ao vivo: quando o banco do site está disponível, ele substitui o JSON
   e qualquer alteração do painel aparece na hora. */
async function conectarBanco() {
  const db = await D.obterBanco();
  if (!db) return;
  D.ouvirBanco(db, ({produtos: brutos, config: cfg}) => {
    if (!brutos.length) return;          // banco ainda vazio: segue com o JSON
    produtos = D.prepararLista(brutos);
    if (cfg) { config = {...config, ...cfg}; categorias = config.categorias || categorias; }
    linksWhatsApp(); infoEntrega(); montarFormulario(); vitrine(); resumo();
  }, () => {});
}
window.addEventListener('hashchange', () => { if (location.hash === '#admin' || location.hash === '#rascunho' || document.getElementById('admin').dataset.on) location.reload(); });
iniciar();
}
