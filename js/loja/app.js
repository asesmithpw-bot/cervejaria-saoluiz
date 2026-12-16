/* Cervejaria São Luiz — loja online.
 * Catálogo, preços e saldo vêm ao vivo do banco do PDV; o pedido é gravado no mesmo banco
 * e a equipe confirma no painel (/admin), que lança a comanda no PDV. */
import { db, auth, fs, fa } from './firebase.js';
import { codigoPix, pixConfigurado } from './pix.js?v=20261215b';
import {
  estadoLoja, textoHorarios, taxaEntrega, montarVitrine, categoriasDaVitrine, linhaDoCarrinho, brl, codigoPedido,
  semAcento, telefoneValido, bairrosDaLoja, teleGratis, taxaCartao, HORARIOS_PADRAO, ENTREGA_PADRAO, PAGAMENTOS_PADRAO,
  saboresBaly, saborPadrao, nomeSabor, precoFardo, FARDO, DESCONTO_FARDO,
  energeticosCopao, gelosCopao, nomeEnergetico,
} from './regras.js?v=20261216c';

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CARRINHO = 'sl_carrinho_v2', CLIENTE = 'sl_cliente', ULTIMO = 'sl_ultimo_pedido_v2';
const WHATS = '5554997113610';

let cards = [], categorias = [], cat = 'todos', termo = '';
let loja = { hours: HORARIOS_PADRAO, delivery: ENTREGA_PADRAO, pickup: true, minOrder: 0, featured: [], mapsKey: '', notice: '', ordersPaused: false, payments: PAGAMENTOS_PADRAO };
let carrinho = {}, modo = 'retirada', pag = '', rota = null, rotaFalhou = false, calculando = false, enviando = false;
try { carrinho = JSON.parse(localStorage.getItem(CARRINHO) || '{}') || {}; } catch { carrinho = {}; }
const salvar = () => { try { localStorage.setItem(CARRINHO, JSON.stringify(carrinho)); } catch {} };

let tt;
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2400); }

/* ---------- idade ---------- */
let maior = false; try { maior = localStorage.getItem('sl_maior18') === '1'; } catch {}
if (maior) $('idade').classList.add('hide');
$('idadeSim').addEventListener('click', () => { $('idade').classList.add('hide'); try { localStorage.setItem('sl_maior18', '1'); } catch {} });
$('idadeNao').addEventListener('click', () => { $('idadeMsg').textContent = 'Desculpe, o acesso à loja é permitido somente para maiores de 18 anos.'; });

/* ---------- horário ---------- */
function estado() { return estadoLoja(loja.hours); }
function pintarHorario() {
  const e = estado(), pausado = loja.ordersPaused;
  for (const el of document.querySelectorAll('.statusLoja')) {
    el.classList.toggle('aberto', e.aberto && !pausado);
    el.classList.toggle('fechado', !e.aberto || pausado);
    const curto = !e.aberto ? `Fechado${e.proxima ? ` · abre ${e.proxima.quando === 'hoje' ? '' : e.proxima.quando + ' '}às ${e.proxima.hora}` : ''}` : `Aberto · fecha ${e.fechaTexto || 'às ' + e.fechaAs}`;
    el.innerHTML = `<i aria-hidden="true"></i>${esc(pausado ? (el.dataset.curto != null ? 'Pedidos pausados' : 'Pedidos online pausados no momento') : el.dataset.curto != null ? curto : e.texto)}`;
  }
  $('horarios').innerHTML = textoHorarios(loja.hours).map(h => `<div><span>${esc(h.dia)}</span><b>${esc(h.texto)}</b></div>`).join('');
  $('aviso').classList.toggle('hide', !loja.notice);
  $('aviso').querySelector('.wrap').textContent = loja.notice || '';
  resumo();
}
setInterval(pintarHorario, 30000);

/* ---------- vitrine ---------- */
const ICONE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 2h4v5c0 1 2 2 2 4v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V11c0-2 2-3 2-4z"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const qtdNoCarrinho = id => Object.entries(carrinho).filter(([k]) => k.split('|')[0] === id).reduce((t, [, q]) => t + q, 0);
/* Unidades e fardos da mesma cerveja dividem o mesmo saldo. */
function maxQtd(l) {
  const c = l.card;
  if (!c || c.estoque == null || !(c.latao)) return l.estoque != null ? Math.max(0, l.estoque) : 99;
  const usado = Object.entries(carrinho).filter(([k]) => k.split('|')[0] === c.id && k !== l.chave)
    .reduce((t, [k, q]) => t + q * (k.endsWith('|fardo') ? FARDO : 1), 0);
  return Math.max(0, Math.floor((c.estoque - usado) / (l.unidades || 1)));
}

function compra(c) {
  if (!c.disponivel && !(c.dupla && c.dupla.disponivel)) return '<div class="compra"><button class="add" disabled>Esgotado</button></div>';
  if (montaCopao(c)) {
    const q = qtdNoCarrinho(c.id);
    return `<div class="compra"><button class="gold add" data-opcoes="${esc(c.id)}" aria-label="Montar ${esc(c.nome)}">${PLUS}${q ? `Montar · ${q} no carrinho` : 'Montar copão'}</button></div>`;
  }
  if (c.dupla) {
    const q = qtdNoCarrinho(c.id);
    return `<div class="compra"><button class="gold add" data-opcoes="${esc(c.id)}">${PLUS}${q ? `Escolher · ${q} no carrinho` : 'Escolher dose'}</button></div>`;
  }
  if (c.latao || (c.baly && saboresBaly(cards).length)) {
    const q = qtdNoCarrinho(c.id);
    return `<div class="compra"><button class="gold add" data-opcoes="${esc(c.id)}" aria-label="Adicionar ${esc(c.nome)}">${PLUS}${q ? `Adicionar · ${q} no carrinho` : 'Adicionar'}</button></div>`;
  }
  const q = carrinho[c.id] || 0, nome = esc(c.nome);
  if (!q) return `<div class="compra"><button class="gold add" data-add="${esc(c.id)}" aria-label="Adicionar ${nome} ao carrinho">${PLUS}Adicionar</button></div>`;
  return `<div class="compra"><div class="qtd on" role="group" aria-label="Quantidade de ${nome} no carrinho">
    <button data-car="-1" data-chave="${esc(c.id)}" aria-label="Diminuir">−</button><output>${q}</output><button data-car="1" data-chave="${esc(c.id)}" aria-label="Aumentar" ${q >= maxQtd(c) ? 'disabled' : ''}>+</button></div></div>`;
}

function card(c) {
  const off = !c.disponivel && !(c.dupla && c.dupla.disponivel);
  const foto = c.foto ? `<img src="${esc(c.foto)}" alt="${esc(c.nome)}" loading="lazy" decoding="async" width="400" height="500">` : `${ICONE}<span>Foto em breve</span>`;
  const preco = c.dupla ? `<b>${brl(c.preco)}</b><small class="precoDupla">Dose dupla ${brl(c.dupla.preco)}</small>` : `<b>${brl(c.preco)}</b>`;
  return `<article class="prod${off ? ' indisp' : ''}" data-id="${esc(c.id)}">
    ${off ? '<span class="selo off">Esgotado</span>' : ''}
    <button class="foto${c.foto ? '' : ' vazia'}" data-ver="${esc(c.id)}" aria-label="Ver detalhes de ${esc(c.nome)}">${foto}</button>
    <div class="corpo"><h3>${esc(c.nome)}</h3>${c.descricao ? `<p class="desc">${esc(c.descricao)}</p>` : ''}
      <div class="preco">${preco}</div>${compra(c)}</div></article>`;
}
function atualizarCards(id) {
  const c = cards.find(x => x.id === id); if (!c) return;
  document.querySelectorAll(`[data-id="${CSS.escape(id)}"] .compra`).forEach(el => { el.outerHTML = compra(c); });
}
function filtrados() {
  const ts = semAcento(termo).split(/\s+/).filter(Boolean);
  return cards.filter(c => { if (cat !== 'todos' && c.categoriaId !== cat) return false; const txt = semAcento(`${c.nome} ${c.descricao} ${c.categoria}`); return ts.every(t => txt.includes(t)); });
}
function vitrine() {
  $('cats').innerHTML = [{ id: 'todos', nome: 'Todos' }, ...categorias].map(c => `<button data-cat="${esc(c.id)}" aria-pressed="${c.id === cat}">${esc(c.nome)}</button>`).join('');
  const destaques = (loja.featured || []).map(id => cards.find(c => c.id === id)).filter(Boolean);
  const faixa = destaques.length ? destaques : cards.filter(c => c.categoria === 'Combos' && c.disponivel);
  $('tituloDestaques').textContent = destaques.length ? 'Destaques' : 'Combos em destaque';
  $('secCombos').classList.toggle('hide', !faixa.length);
  $('faixaCombos').innerHTML = faixa.map(card).join('');
  const lista = filtrados();
  const nomeCat = categorias.find(c => c.id === cat)?.nome;
  $('tituloCat').textContent = termo.trim() ? `Resultados para “${termo.trim()}”` : cat === 'todos' ? 'Todos os produtos' : nomeCat || 'Produtos';
  $('contagem').textContent = lista.length ? `${lista.length} produto${lista.length > 1 ? 's' : ''}` : '';
  if (!lista.length) {
    $('lista').innerHTML = `<div class="vazio"><b>${termo.trim() ? 'Nenhum produto encontrado' : 'Ainda não há produtos nesta categoria'}</b>Tente outra palavra ou veja todas as categorias.</div>`;
  } else if (cat === 'todos' && !termo.trim()) {
    $('lista').innerHTML = categorias.map(k => {
      const ps = lista.filter(c => c.categoriaId === k.id); if (!ps.length) return '';
      const lim = 6;
      return `<div class="grupo"><div class="gtopo"><h3>${esc(k.nome)} <small>${ps.length}</small></h3>${ps.length > lim ? `<button class="vermais" data-ir="${esc(k.id)}">Ver todos</button>` : ''}</div><div class="grade">${ps.slice(0, lim).map(card).join('')}</div></div>`;
    }).join('');
  } else $('lista').innerHTML = `<div class="grade">${lista.map(card).join('')}</div>`;
}

/* ---------- detalhe e escolha de dose ---------- */
/* Copão montado pelo cliente: energético em lata, gelo e dose. */
const montaCopao = c => c.copao && energeticosCopao(cards).length > 0 && gelosCopao(cards).length > 0;
function opcoesCopao(nome, lista, marcado, rotulo) {
  return lista.map(x => `<label><input type="radio" name="${nome}" value="${esc(x.id)}" ${marcado === x.id ? 'checked' : ''} ${x.disponivel ? '' : 'disabled'}><span>${esc(rotulo(x.nome))}</span><b>${x.disponivel ? 'Incluso' : 'Esgotado'}</b></label>`).join('');
}
function abrirProduto(c, escolher = false) {
  const sabores = c.baly ? saboresBaly(cards) : [];
  const copao = montaCopao(c);
  let opcao = c.dupla && !c.disponivel ? 'dupla' : 'normal', qtd = 1, energia = null, gelo = null;
  if (sabores.length) opcao = 'sabor:' + (saborPadrao(c, sabores)?.id || sabores[0].id);
  const chave = () => copao ? (energia && gelo ? `${c.id}|copao:${opcao}:${energia}:${gelo}` : null) : opcao === 'normal' ? c.id : `${c.id}|${opcao}`;
  const linha = () => chave() ? linhaDoCarrinho(chave(), cards) : null;
  const fardoOk = () => linhaDoCarrinho(c.id + '|fardo', cards);
  const pintar = () => {
    const l = linha(), falta = copao && !l, off = !falta && !l?.disponivel;
    $('modalC').innerHTML = `${c.foto ? `<img src="${esc(c.foto)}" alt="${esc(c.nome)}">` : ''}
      <div class="mTopo"><h2>${esc(c.nome)}</h2><button id="mFechar">Fechar</button></div>
      ${c.descricao ? `<p>${esc(c.descricao)}</p>` : ''}${c.volume ? `<p class="small">Volume/quantidade: ${esc(c.volume)}</p>` : ''}
      ${copao ? `<fieldset class="doses sabores"><legend>1 · Qual energético você prefere?</legend>${opcoesCopao('energia', energeticosCopao(cards), energia, nomeEnergetico)}</fieldset>
        <fieldset class="doses sabores"><legend>2 · Qual gelo você prefere?</legend>${opcoesCopao('gelo', gelosCopao(cards), gelo, n => n)}</fieldset>` : ''}
      ${c.dupla ? `<fieldset class="doses"><legend>${copao ? '3 · Dose simples ou dupla?' : 'Escolha a dose'}</legend>
        <label><input type="radio" name="dose" value="normal" ${opcao === 'normal' ? 'checked' : ''} ${c.disponivel ? '' : 'disabled'}><span>${copao ? 'Dose simples' : 'Dose normal'}</span><b>${brl(c.preco)}</b></label>
        <label><input type="radio" name="dose" value="dupla" ${opcao === 'dupla' ? 'checked' : ''} ${c.dupla.disponivel ? '' : 'disabled'}><span>Dose dupla</span><b>${brl(c.dupla.preco)}</b></label></fieldset>` : ''}
      ${c.latao ? (() => { const fl = fardoOk(), okF = fl && fl.disponivel && maxQtd(fl) > 0; return `<fieldset class="doses"><legend>Como você quer?</legend>
        <label><input type="radio" name="dose" value="normal" ${opcao === 'normal' ? 'checked' : ''} ${c.disponivel ? '' : 'disabled'}><span>1 unidade</span><b>${brl(c.preco)}</b></label>
        <label><input type="radio" name="dose" value="fardo" ${opcao === 'fardo' ? 'checked' : ''} ${okF ? '' : 'disabled'}><span>Fardo com ${FARDO} unidades<small class="fardoInfo">${okF ? `${FARDO} × ${brl(c.preco)} = ${brl(c.preco * FARDO)} · <em>– ${brl(DESCONTO_FARDO)} no fardo</em>` : 'Sem estoque para fardo no momento'}</small></span><b>${brl(precoFardo(c.preco))}</b></label></fieldset>`; })() : ''}
      ${sabores.length ? `<fieldset class="doses sabores"><legend>Qual sabor do seu energético?</legend>
        ${sabores.map(sb => `<label><input type="radio" name="dose" value="sabor:${esc(sb.id)}" ${opcao === 'sabor:' + sb.id ? 'checked' : ''} ${sb.disponivel ? '' : 'disabled'}><span>${esc(nomeSabor(sb.nome))}</span><b>${sb.disponivel ? 'Incluso' : 'Esgotado'}</b></label>`).join('')}
        <p class="small">O preço do combo não muda com o sabor.</p></fieldset>` : ''}
      ${copao ? '<p class="small">O energético e o gelo estão inclusos. A dose dupla tem o valor indicado.</p>' : ''}
      <div class="mCompra">${falta ? `<button class="gold" disabled>${energia ? 'Escolha o gelo' : 'Escolha o energético'}</button>` : off ? '<span class="selo off" style="position:static">Esgotado</span>' : `
        <div class="qtd on" role="group" aria-label="Quantidade"><button data-mq="-1" aria-label="Diminuir" ${qtd <= 1 ? 'disabled' : ''}>−</button><output>${qtd}</output><button data-mq="1" aria-label="Aumentar" ${qtd + (carrinho[l.chave] || 0) >= maxQtd(l) ? 'disabled' : ''}>+</button></div>
        <button class="gold" id="mAdd">Adicionar · ${brl(l.preco * qtd)}</button>`}</div>
      ${l?.unidades ? `<p class="small fardoResumo">${qtd} fardo${qtd > 1 ? 's' : ''} = ${qtd * FARDO} unidades · desconto de ${brl(DESCONTO_FARDO * qtd)}</p>` : ''}`;
    $('mFechar').addEventListener('click', () => $('modal').close());
    $('mAdd')?.addEventListener('click', () => { mudar(l.chave, qtd); $('modal').close(); });
  };
  $('modalC').onchange = e => {
    if (e.target.name === 'dose') opcao = e.target.value;
    else if (e.target.name === 'energia') energia = e.target.value;
    else if (e.target.name === 'gelo') gelo = e.target.value;
    else return;
    qtd = 1; const topo = $('modalC').scrollTop; pintar(); $('modalC').scrollTop = topo;
  };
  $('modalC').onclick = e => { const b = e.target.closest('[data-mq]'); if (b) { qtd = Math.max(1, qtd + +b.dataset.mq); pintar(); } };
  pintar();
  $('modal').showModal();
  if (escolher) $('mAdd')?.focus();
}

function mudar(chave, d) {
  const l = linhaDoCarrinho(chave, cards); if (!l) return;
  const atual = carrinho[chave] || 0;
  if (d > 0 && !l.disponivel) return;
  if (d > 0 && atual + d > maxQtd(l)) { toast('A quantidade disponível já está no carrinho'); return; }
  if (atual + d <= 0) delete carrinho[chave]; else carrinho[chave] = atual + d;
  resumo(); atualizarCards(l.card.id);
  if (d > 0 && !atual) toast(`${l.nome} no carrinho`);
}

function irPara(nova) {
  cat = nova; termo = ''; $('busca').value = ''; vitrine(); $('catalogo').scrollIntoView();
  document.querySelector(`#cats [data-cat="${CSS.escape(cat)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.cat) return irPara(b.dataset.cat);
  if (b.dataset.ir) return irPara(b.dataset.ir);
  if (b.dataset.ver || b.dataset.opcoes) { const c = cards.find(x => x.id === (b.dataset.ver || b.dataset.opcoes)); if (c) abrirProduto(c, !!b.dataset.opcoes); return; }
  if (b.dataset.add) return mudar(b.dataset.add, 1);
  if (b.dataset.car && b.dataset.chave) return mudar(b.dataset.chave, +b.dataset.car);
});
let tb;
$('busca').addEventListener('input', e => {
  const antes = termo.trim(); termo = e.target.value; clearTimeout(tb);
  tb = setTimeout(() => { if (termo.trim()) cat = 'todos'; vitrine(); if (termo.trim() && !antes) $('catalogo').scrollIntoView(); }, 150);
});
$('busca').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('catalogo').scrollIntoView(); } });

/* ---------- carrinho e finalização ---------- */
const linhas = () => Object.entries(carrinho).map(([k, q]) => { const l = linhaDoCarrinho(k, cards); return l ? { ...l, qtd: q } : null; }).filter(Boolean);
function totais() {
  const sub = linhas().reduce((t, l) => t + l.preco * l.qtd, 0);
  const b = bairroEscolhido();
  const ent = modo === 'retirada' ? 0 : b ? (teleGratis(loja.delivery, sub) ? 0 : b.taxa)
    : entregaAutomatica() && !entregaPorBairro() ? (rota ? taxaEntrega(rota.distanciaM, loja.delivery, sub) : null) : null;
  // Cartão na entrega: + taxa da maquininha (já somada em ent; card guarda quanto é).
  const card = modo === 'entrega' && ent != null ? taxaCartao(loja.delivery, pag, sub) : 0;
  return { sub, ent: ent == null ? null : ent + card, card, tot: sub + (ent || 0) + card };
}
/* Tele pela distância (servidor da tele + tabela por km do painel). Se o endereço não for achado no mapa,
 * o cliente escolhe o bairro e vale a taxa fixa do bairro. */
const entregaAutomatica = () => !!(loja.delivery?.enabled && loja.delivery?.auto === true && Array.isArray(loja.delivery?.tiers) && loja.delivery.tiers.length && loja.delivery.originLat && loja.delivery.originLng);
const bairros = () => bairrosDaLoja(loja.districts);
const entregaPorBairro = () => (!entregaAutomatica() || rotaFalhou) && loja.delivery?.enabled !== false && bairros().length > 0;
const OUTRO = '__outro';
const bairroEscolhido = () => entregaPorBairro() ? bairros().find(b => b.id === $('fBairroSel').value) || null : null;
const taxaTexto = c => c ? brl(c) : 'Grátis';

function pintarTaxas() {
  if (entregaAutomatica()) {
    const d = loja.delivery;
    $('taxasIntro').textContent = 'Entregamos em Passo Fundo. A taxa é calculada pela distância real, por ruas, até o seu endereço (km quebrado conta o km de cima):';
    $('taxasEntrega').innerHTML = d.tiers.map((c, i) => `<div><span>${i ? 'Até ' + (i + 1) : 'Até 1'} km</span><b>${taxaTexto(c)}</b></div>`).join('')
      + (d.freeAbove > 0 ? `<div><span>Pedidos a partir de ${brl(d.freeAbove)}</span><b>Grátis</b></div>` : '')
      + `<div><span>Mais de ${d.tiers.length} km</span><b>Não entregamos</b></div>`;
    return;
  }
  const bs = bairros();
  $('taxasIntro').textContent = bs.length ? 'Entregamos nestes bairros de Passo Fundo. A taxa é fixa por bairro:' : 'Entregamos em Passo Fundo. A taxa de entrega é combinada pelo WhatsApp.';
  $('taxasEntrega').innerHTML = bs.map(b => `<div><span>${esc(b.nome)}</span><b>${taxaTexto(b.taxa)}</b></div>`).join('') + (bs.length ? '<div><span>Outro bairro</span><b>Consulte no WhatsApp</b></div>' : '');
}

function motivoBloqueio() {
  const e = estado();
  if (loja.ordersPaused) return 'Pedidos online pausados no momento.';
  if (!e.aberto) return `Loja fechada agora. ${e.proxima ? `Abre ${e.proxima.quando} às ${e.proxima.hora}.` : ''}`;
  return '';
}

function resumo() {
  for (const k of Object.keys(carrinho)) if (!linhaDoCarrinho(k, cards) || carrinho[k] <= 0) { if (cards.length) delete carrinho[k]; }
  const ls = linhas(), n = ls.reduce((a, l) => a + l.qtd, 0), t = totais();
  $('nTopo').textContent = n; $('nTopo').classList.toggle('hide', !n);
  $('nFlut').textContent = n; $('nFlutTxt').textContent = n === 1 ? 'item' : 'itens'; $('totFlut').textContent = brl(t.sub);
  $('flutCarrinho').classList.toggle('hide', !n); document.body.classList.toggle('comItens', !!n);
  $('flutCarrinho').setAttribute('aria-label', `Ver carrinho: ${n} ${n === 1 ? 'item' : 'itens'}, ${brl(t.sub)}`);
  $('itens').innerHTML = n ? ls.map(l => `
    <div class="item">
      <img src="${esc(l.foto || 'img/logo.png')}" alt="">
      <div><b>${esc(l.nome)}</b><div class="small">${l.unidades ? `${FARDO} un × ${brl(l.precoUnidade)} – ${brl(l.desconto)} = ${brl(l.preco)} cada fardo` : `${brl(l.preco)} cada`}${l.disponivel ? '' : ' · <span class="alerta">esgotado</span>'}</div>${l.unidades && l.qtd ? `<div class="small fardoInfo">${l.qtd * FARDO} unidades · desconto <em>– ${brl(l.desconto * l.qtd)}</em></div>` : ''}
        <div class="qtd"><button data-car="-1" data-chave="${esc(l.chave)}" aria-label="${l.qtd === 1 ? 'Remover' : 'Diminuir'}">${l.qtd === 1 ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg>' : '−'}</button><output>${l.qtd}</output><button data-car="1" data-chave="${esc(l.chave)}" aria-label="Aumentar" ${l.qtd >= maxQtd(l) ? 'disabled' : ''}>+</button></div></div>
      <b>${brl(l.preco * l.qtd)}</b>
    </div>`).join('') : '<div class="vazio" style="margin-top:14px"><b>Seu carrinho está vazio</b>Escolha seus produtos para montar o pedido.</div>';
  $('fin').classList.toggle('hide', !n);
  $('tSub').textContent = brl(t.sub);
  const porBairro = modo === 'entrega' && entregaPorBairro(), outro = porBairro && $('fBairroSel').value === OUTRO, b = bairroEscolhido();
  $('tEnt').textContent = modo === 'retirada' ? 'Retirada (sem taxa)' : t.ent != null ? taxaTexto(t.ent) + (t.card ? ` (com ${brl(t.card)} da maquininha)` : '') : porBairro ? (outro ? 'A combinar' : 'Escolha o bairro') : entregaAutomatica() ? 'Calcule pelo endereço' : 'A combinar';
  $('tTot').textContent = brl(t.tot) + (modo === 'entrega' && t.ent == null ? ' + entrega' : '');
  $('blocoEnd').classList.toggle('hide', modo !== 'entrega');
  $('lTroco').classList.toggle('hide', pag !== 'Dinheiro');
  $('lBairroSel').classList.toggle('hide', !porBairro);
  $('lBairroTxt').classList.toggle('hide', porBairro && !outro);
  // Sem taxa definida (bairro fora da lista): o banco não aceita o pedido; só nesse caso a loja combina pelo WhatsApp.
  // Tele pela distância ainda não calculada: o botão pede o cálculo (não é caso de WhatsApp).
  const autoSemRota = modo === 'entrega' && entregaAutomatica() && !entregaPorBairro() && t.ent == null;
  const semMapa = modo === 'entrega' && t.ent == null && !autoSemRota;
  $('entregaManual').classList.toggle('hide', !semMapa);
  $('manualTxt').innerHTML = outro
    ? 'Seu bairro ainda não está na nossa lista. Envie o pedido pelo WhatsApp que a loja confirma a entrega e a taxa.'
    : 'Para receber em casa, envie o pedido pelo WhatsApp que a loja confirma a taxa. <b>Para retirar na loja, o pedido pelo site já funciona.</b>';
  $('calcular').classList.toggle('hide', !(modo === 'entrega' && entregaAutomatica() && !entregaPorBairro()));
  $('rota').innerHTML = modo !== 'entrega' ? ''
    : porBairro ? (b ? `Entrega no bairro <b>${esc(b.nome)}</b> · taxa <b>${taxaTexto(b.taxa)}</b>` : '')
    : rota && t.ent != null ? `Entrega para <b>${esc(rota.formatado)}</b> · ${(rota.distanciaM / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km · taxa <b>${taxaTexto(t.ent)}</b>${t.card ? ` (com ${brl(t.card)} da maquininha do cartão)` : ''}` : '';
  const bloqueio = motivoBloqueio();
  $('bloqueio').textContent = bloqueio;
  $('enviar').disabled = !!bloqueio || enviando || semMapa || autoSemRota;
  const valor = brl(t.tot) + (modo === 'entrega' && t.ent == null ? ' + entrega' : '');
  $('enviar').textContent = enviando ? 'Enviando pedido…' : autoSemRota ? 'Calcule a taxa de entrega acima' : semMapa ? (outro ? 'Para esse bairro, combine pelo WhatsApp' : 'Escolha o bairro da entrega') : vaiPix() ? `Fazer pedido e pagar com Pix · ${valor}` : `Fazer pedido · ${valor}`;
  $('lnkWhats').href = `https://wa.me/${WHATS}?text=${encodeURIComponent(textoWhatsApp())}`;
  salvar();
}

function montarFormulario() {
  const modos = [loja.pickup !== false && ['retirada', 'Retirar na loja'], loja.delivery?.enabled !== false && ['entrega', 'Receber em casa']].filter(Boolean);
  modo = modos.some(m => m[0] === modo) ? modo : modos[0]?.[0] || 'retirada';
  $('modos').innerHTML = modos.map(([v, t]) => `<label><input type="radio" name="modo" value="${v}" ${v === modo ? 'checked' : ''}>${t}</label>`).join('');
  const pags = loja.payments?.length ? loja.payments : PAGAMENTOS_PADRAO;
  if (pag && !pags.includes(pag)) pag = '';
  const rotulo = p => p === 'Pix' ? (pixConfigurado(loja.pix) ? 'Pix (QR Code na hora)' : 'Pix')  : p === 'Dinheiro' ? 'Dinheiro' : `${p} (maquininha)`;
  $('pags').innerHTML = pags.map(p => `<label><input type="radio" name="pag" value="${esc(p)}" ${p === pag ? 'checked' : ''}>${esc(rotulo(p))}</label>`).join('');
  let salvo = {}; try { salvo = JSON.parse(localStorage.getItem(CLIENTE) || '{}') || {}; } catch {}
  const bs = bairros(), sel = $('fBairroSel').value || salvo.fBairroSel || '';
  $('fBairroSel').innerHTML = '<option value="">Escolha o bairro</option>' + bs.map(b => `<option value="${esc(b.id)}">${esc(b.nome)} · ${taxaTexto(b.taxa)}</option>`).join('') + `<option value="${OUTRO}">Meu bairro não está na lista</option>`;
  $('fBairroSel').value = sel === OUTRO || bs.some(b => b.id === sel) ? sel : '';
  pintarTaxas();
  if (montarFormulario.feito) return;
  montarFormulario.feito = true;
  ['fNome', 'fTel', 'fRua', 'fNum', 'fBairro', 'fComp', 'fRef'].forEach(k => { if (salvo[k]) $(k).value = salvo[k]; });
}
$('fin').addEventListener('change', e => {
  if (e.target.name === 'modo') modo = e.target.value;
  if (e.target.name === 'pag') pag = e.target.value;
  resumo();
});
['fRua', 'fNum', 'fBairro'].forEach(id => $(id).addEventListener('input', () => { if (rota || rotaFalhou) { rota = null; rotaFalhou = false; resumo(); } }));
$('fin').addEventListener('submit', e => e.preventDefault());

const endereco = () => ({ rua: $('fRua').value.trim(), numero: $('fNum').value.trim(), bairro: bairroEscolhido()?.nome || $('fBairro').value.trim(), complemento: $('fComp').value.trim(), referencia: $('fRef').value.trim() });
$('calcular').addEventListener('click', async () => {
  const e = endereco();
  if (!e.rua || !e.numero || !e.bairro) { $('erro').textContent = 'Preencha rua, número e bairro para calcular a entrega.'; return; }
  calculando = true; $('calcular').disabled = true; $('calcular').textContent = 'Calculando…'; $('erro').textContent = '';
  try {
    const { calcularDistancia } = await import('./mapa.js?v=20261216t');
    const d = loja.delivery;
    const r = await calcularDistancia(e, { lat: d.originLat, lng: d.originLng });
    if (taxaEntrega(r.distanciaM, d, 0) == null) throw Error(`Esse endereço fica a mais de ${d.maxKm} km da loja. Escolha retirada ou fale com a gente.`);
    rota = r;
  } catch (err) {
    rota = null;
    // Endereço não achado no mapa: com bairros cadastrados, vale a taxa fixa do bairro.
    if (err.naoAchou && bairros().length) { rotaFalhou = true; $('erro').textContent = 'Não achamos esse endereço no mapa. Escolha o seu bairro abaixo para usar a taxa do bairro.'; }
    else $('erro').textContent = err.message || 'Não conseguimos calcular a entrega agora.';
  }
  calculando = false; $('calcular').disabled = false; $('calcular').textContent = 'Calcular taxa de entrega';
  resumo();
});

function validar() {
  const ls = linhas(), t = totais();
  if (!ls.length) return 'Seu carrinho está vazio.';
  const off = ls.filter(l => !l.disponivel);
  if (off.length) return `Remova os itens esgotados: ${off.map(l => l.nome).join(', ')}.`;
  if (!$('fNome').value.trim()) return 'Informe seu nome.';
  if (!telefoneValido($('fTel').value)) return 'Informe um telefone com DDD para contato.';
  if (modo === 'entrega') {
    const e = endereco();
    if (entregaPorBairro()) {
      if (!$('fBairroSel').value) return 'Escolha o seu bairro.';
      if (!e.rua || !e.numero || !e.bairro) return 'Preencha rua, número e bairro para a entrega.';
    } else {
      if (!e.rua || !e.numero || !e.bairro) return 'Preencha rua, número e bairro para a entrega.';
      if (entregaAutomatica() && !rota) return 'Toque em “Calcular taxa de entrega” antes de fazer o pedido.';
    }
  }
  if (!pag) return 'Escolha a forma de pagamento.';
  if (loja.minOrder > 0 && t.sub < loja.minOrder) return `O pedido mínimo é de ${brl(loja.minOrder)}.`;
  if (pag === 'Dinheiro' && $('fTroco').value.trim()) {
    const v = centavos($('fTroco').value);
    if (v == null || v < t.tot) return `O troco precisa ser para um valor igual ou maior que ${brl(t.tot)}.`;
  }
  return motivoBloqueio();
}
function centavos(v) { const s = String(v).replace(/[R$\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); if (!/^\d+(\.\d{1,2})?$/.test(s)) return null; return Math.round(+s * 100); }

/* Pedido pelo site: vai direto para o PDV da loja (coleção onlineOrders), que avisa a equipe e abre a comanda ao aceitar.
   O cliente acompanha a situação pela tela "Acompanhar pedido"; o WhatsApp fica só para falar com a loja sobre o pedido.
   Pix com chave cadastrada no painel: depois de gravar, mostra o QR Code com o valor. */
const totalConhecido = () => !(modo === 'entrega' && totais().ent == null);
const vaiPix = () => pag === 'Pix' && pixConfigurado(loja.pix) && totalConhecido();
const linkWhats = texto => `https://wa.me/${WHATS}?text=${encodeURIComponent(texto)}`;
function abrirWhats(texto) {
  const url = linkWhats(texto);
  if (!window.open(url, '_blank')) location.href = url;
}
function concluirPedido() {
  try { localStorage.setItem(CLIENTE, JSON.stringify(Object.fromEntries(['fNome', 'fTel', 'fRua', 'fNum', 'fBairro', 'fBairroSel', 'fComp', 'fRef'].map(k => [k, $(k).value])))); } catch {}
  carrinho = {}; rota = null; rotaFalhou = false; $('fObs').value = ''; $('fTroco').value = '';
  fecharCarrinho(); vitrine(); resumo();
}

let pixAtual = null, pendente = null;
/* Grava o pedido. O id e o código ficam guardados até dar certo: tentar de novo após uma falha não duplica o pedido. */
async function gravarPedido() {
  if (!auth.currentUser) await fa.signInAnonymously(auth);
  const assinatura = JSON.stringify([carrinho, modo, pag, $('fBairroSel').value, $('fRua').value, $('fNum').value, $('fNome').value, $('fTel').value, $('fObs').value, $('fTroco').value]);
  if (!pendente || pendente.assinatura !== assinatura) pendente = { id: crypto.randomUUID(), code: codigoPedido(), assinatura };
  const { id, code } = pendente, docRef = fs.doc(db, 'onlineOrders', id);
  const jaFoi = await fs.getDoc(docRef).then(s => s.exists(), () => false);
  const t = totais(), e = endereco(), b = modo === 'entrega' ? bairroEscolhido() : null;
  const pedido = {
    code, customerUid: auth.currentUser.uid, status: 'new',
    createdAt: fs.serverTimestamp(), statusAt: fs.serverTimestamp(),
    customer: { name: $('fNome').value.trim().slice(0, 80), phone: $('fTel').value.replace(/[^\d+]/g, '').slice(0, 20) },
    mode: modo,
    address: modo === 'entrega' ? { street: e.rua.slice(0, 120), number: e.numero.slice(0, 20), district: (b ? b.nome : e.bairro).slice(0, 80), complement: e.complemento.slice(0, 80), reference: e.referencia.slice(0, 120), formatted: `${e.rua}, ${e.numero} - ${b ? b.nome : e.bairro}, Passo Fundo - RS`.slice(0, 200), lat: rota?.lat ?? 0, lng: rota?.lng ?? 0 } : null,
    delivery: modo !== 'entrega' ? { distanceM: null, fee: 0 } : b ? { distanceM: null, fee: t.ent, district: b.id, ...(t.card ? { card: t.card } : {}) } : { distanceM: rota.distanciaM, fee: t.ent, ...(t.card ? { card: t.card } : {}) },
    payment: pag, changeFor: pag === 'Dinheiro' && $('fTroco').value.trim() ? centavos($('fTroco').value) : null,
    note: $('fObs').value.trim().slice(0, 300),
    items: linhas().map(l => ({ productId: l.productId, name: l.nome.slice(0, 120), unitPrice: l.preco, qty: l.qtd, ...(l.kit ? { kit: l.kit } : {}),
      ...(l.sabor ? { flavor: { productId: l.sabor.productId, name: l.sabor.nome.slice(0, 120) } } : {}),
      ...(l.copao ? { copao: { dose: l.copao.dose, energyId: l.copao.energia.productId, energyName: l.copao.energia.nome.slice(0, 120), iceId: l.copao.gelo.productId, iceName: l.copao.gelo.nome.slice(0, 120) } } : {}),
      ...(l.unidades ? { pack: l.unidades, packDiscount: l.desconto, unitBase: l.precoUnidade } : {}) })),
    subtotal: t.sub, total: t.tot,
  };
  if (!jaFoi) await Promise.race([fs.setDoc(docRef, pedido), new Promise((_, n) => setTimeout(() => n(Object.assign(Error('timeout'), { code: 'timeout' })), 15000))]);
  try { localStorage.setItem(ULTIMO, JSON.stringify({ id, code, at: Date.now() })); } catch {}
  pendente = null;
  return { id, code, total: t.tot };
}
$('enviar').addEventListener('click', async () => {
  const msg = validar(); $('erro').textContent = msg; if (msg || enviando) return;
  enviando = true; resumo();
  const comPix = vaiPix();
  try {
    const p = await gravarPedido();
    concluirPedido();
    if (comPix) await mostrarPix(p); else acompanhar(p.id, p.code);
  } catch (err) {
    console.error(err);
    $('erro').textContent = err?.code === 'permission-denied'
      ? 'O pedido não foi aceito. Confira o horário de funcionamento e os dados, atualize a página e tente de novo.'
      : 'Não conseguimos enviar o pedido. Confira sua internet e toque em “Fazer pedido” de novo (não duplica).';
  }
  enviando = false; resumo();
});
async function mostrarPix(p) {
  try {
    const pix = codigoPix({ chave: loja.pix.key, nome: loja.pix.name, cidade: loja.pix.city, centavos: p.total, txid: p.code });
    const { default: QR } = await import('../vendor/qrcode.js');
    $('pixQr').innerHTML = await QR.toString(pix, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
    pixAtual = { pix, ...p };
    $('pixCodigo').textContent = p.code; $('pixTotal').textContent = brl(p.total);
    $('pixRecebedor').textContent = `Recebedor: ${loja.pix.name} · confira o nome no app do banco antes de pagar.`;
    $('pixCopiar').textContent = 'Copiar código Pix (copia e cola)';
    $('pixDlg').showModal();
  } catch (err) { console.error(err); acompanhar(p.id, p.code); }
}
$('pixCopiar').addEventListener('click', async () => {
  if (!pixAtual) return;
  try { await navigator.clipboard.writeText(pixAtual.pix); $('pixCopiar').textContent = 'Código copiado ✓ Cole no app do banco'; }
  catch { prompt('Copie o código Pix:', pixAtual.pix); }
});
/* "Já paguei": o pedido já está na loja; abre o acompanhamento (de lá dá para mandar o comprovante no WhatsApp). */
$('pixEnviar').addEventListener('click', () => {
  if (!pixAtual) return;
  const { id, code } = pixAtual; pixAtual = null; $('pixDlg').close(); acompanhar(id, code, true);
});
$('pixFechar').addEventListener('click', () => { const p = pixAtual; pixAtual = null; $('pixDlg').close(); if (p) acompanhar(p.id, p.code); });

function textoWhatsApp(code) {
  const ls = linhas(), t = totais(), e = endereco(), b = modo === 'entrega' ? bairroEscolhido() : null;
  const L = [`*Pedido${code ? ' ' + code : ''}* · Cervejaria São Luiz (site)`, ''];
  ls.forEach(l => L.push(`• ${l.qtd}x ${l.nome} — ${brl(l.preco * l.qtd)}`));
  L.push('', `Subtotal: ${brl(t.sub)}`);
  if (modo === 'retirada') L.push('Retirada na loja');
  else L.push(t.ent != null ? `Entrega${b ? ` (${b.nome})` : ''}: ${taxaTexto(t.ent)}${t.card ? ` (com ${brl(t.card)} da maquininha)` : ''}` : 'Entrega: taxa a combinar');
  L.push(`*Total: ${brl(t.tot)}${t.ent == null && modo === 'entrega' ? ' + entrega' : ''}*`, '');
  if (pag) L.push(`Pagamento: ${pag}${pag === 'Dinheiro' && $('fTroco').value.trim() ? ` (troco para R$ ${$('fTroco').value.trim()})` : ''}`);
  if ($('fNome').value.trim()) L.push(`Nome: ${$('fNome').value.trim()}`);
  if ($('fTel').value.trim()) L.push(`Telefone: ${$('fTel').value.trim()}`);
  if (modo === 'entrega' && e.rua) L.push(`Endereço: ${e.rua}, ${e.numero}${e.complemento ? ' – ' + e.complemento : ''} – ${e.bairro}`);
  if (modo === 'entrega' && e.referencia) L.push(`Referência: ${e.referencia}`);
  if ($('fObs').value.trim()) L.push(`Obs.: ${$('fObs').value.trim()}`);
  return L.join('\n');
}

/* ---------- acompanhamento do pedido ---------- */
const STATUS = {
  new: ['Pedido recebido', 'Aguardando a loja confirmar. Você pode acompanhar por aqui.'],
  accepted: ['Pedido confirmado', 'A loja já está separando seus produtos.'],
  ready: ['Pronto para retirada', 'Pode vir buscar na Av. Giavarina, 199.'],
  delivering: ['Saiu para entrega', 'Seu pedido está a caminho.'],
  done: ['Pedido concluído', 'Obrigado pela preferência!'],
  canceled: ['Pedido cancelado', ''],
};
let pararAcomp = null;
function acompanhar(id, code, pagouPix = false) {
  pararAcomp?.();
  $('pedidoCodigo').textContent = code;
  const oi = pagouPix ? `Olá! Fiz o pedido ${code} pelo site e paguei pelo Pix. Segue o comprovante:` : `Olá! Quero acompanhar o meu pedido ${code} feito pelo site.`;
  $('acompWhats').href = linkWhats(oi);
  $('acompWhats').textContent = pagouPix ? 'Enviar comprovante do Pix no WhatsApp' : 'Falar com a loja no WhatsApp';
  $('pedidoStatus').textContent = 'Enviando…'; $('pedidoDet').textContent = '';
  $('pedidoStatus').dataset.st = 'wait';
  $('acomp').showModal();
  const ouvir = () => {
    pararAcomp = fs.onSnapshot(fs.doc(db, 'onlineOrders', id), s => {
      if (!s.exists()) return;
      const p = s.data(), [t, d] = STATUS[p.status] || ['', ''];
      $('pedidoStatus').textContent = t;
      $('pedidoStatus').dataset.st = p.status === 'canceled' ? 'bad' : p.status === 'new' ? 'wait' : 'ok';
      $('pedidoDet').textContent = p.status === 'canceled' ? (p.cancelReason ? `Motivo: ${p.cancelReason}` : 'Fale com a loja para saber mais.') : d;
      $('pedidoResumo').innerHTML = `${p.items.map(i => `<div><span>${i.qty}x ${esc(i.name)}</span><b>${brl(i.unitPrice * i.qty)}</b></div>`).join('')}
        ${p.delivery.fee ? `<div><span>Entrega</span><b>${brl(p.delivery.fee)}</b></div>` : ''}<div class="t"><span>Total · ${esc(p.payment)}</span><b>${brl(p.total)}</b></div>`;
      $('linkAcomp').classList.add('hide');
    }, () => { $('pedidoStatus').textContent = 'Pedido enviado'; $('pedidoDet').textContent = 'A loja vai confirmar em instantes.'; });
  };
  if (auth.currentUser) ouvir(); else fa.signInAnonymously(auth).then(ouvir, () => {});
}
$('acompFechar').addEventListener('click', () => { $('acomp').close(); pararAcomp?.(); pararAcomp = null; mostrarUltimo(); });
function mostrarUltimo() {
  let u = null; try { u = JSON.parse(localStorage.getItem(ULTIMO) || 'null'); } catch {}
  const valido = u && Date.now() - u.at < 12 * 3600 * 1000;
  $('linkAcomp').classList.toggle('hide', !valido);
  if (valido) $('linkAcomp').onclick = () => acompanhar(u.id, u.code);
}

/* ---------- gaveta ---------- */
function abrirCarrinho() { $('gaveta').classList.add('aberta'); $('gaveta').setAttribute('aria-hidden', 'false'); $('sombra').classList.remove('hide'); $('fechar').focus(); }
function fecharCarrinho() { $('gaveta').classList.remove('aberta'); $('gaveta').setAttribute('aria-hidden', 'true'); $('sombra').classList.add('hide'); }
$('btnCarrinho').addEventListener('click', abrirCarrinho);
$('flutCarrinho').addEventListener('click', abrirCarrinho);
$('fechar').addEventListener('click', fecharCarrinho);
$('sombra').addEventListener('click', fecharCarrinho);

/* ---------- ícones de informação do banner (Delivery, Retirada, Horários, Localização) ---------- */
document.querySelectorAll('[data-info]').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('#info [data-painel]').forEach(p => p.classList.toggle('hide', p.dataset.painel !== b.dataset.info));
  $('infoTitulo').textContent = b.dataset.titulo;
  if (!$('info').open) $('info').showModal();
}));
$('infoFechar').addEventListener('click', () => $('info').close());
$('info').addEventListener('click', e => { if (e.target === $('info')) $('info').close(); });
$('irLocal').addEventListener('click', () => document.querySelector('[data-info=local]').click());
document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharCarrinho(); });

/* ---------- início ---------- */
if (location.hash === '#admin') location.replace('admin/');
function erroCatalogo() {
  $('lista').innerHTML = '<div class="vazio"><b>Não foi possível carregar o catálogo</b>Confira sua internet e atualize a página.</div>';
}
fs.onSnapshot(fs.doc(db, 'storefront', 'config'), s => {
  if (s.exists()) loja = { ...loja, ...s.data(), delivery: { ...ENTREGA_PADRAO, ...(s.data().delivery || {}) } };
  montarFormulario(); pintarHorario(); vitrine();
}, () => { montarFormulario(); pintarHorario(); });
fs.onSnapshot(fs.collection(db, 'products'), s => {
  cards = montarVitrine(s.docs.map(d => ({ id: d.id, ...d.data() })));
  categorias = categoriasDaVitrine(cards);
  if (cat !== 'todos' && !categorias.some(c => c.id === cat)) cat = 'todos';
  vitrine(); resumo();
}, erroCatalogo);
montarFormulario(); pintarHorario(); mostrarUltimo();
