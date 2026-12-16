/* Painel da loja online (/admin): pedidos do site para a equipe; produtos, estoque e
 * configurações da loja só para o administrador. Tudo grava no banco do PDV e as regras
 * do Firestore conferem as permissões no servidor. */
import { db, auth, fs, fa } from '../loja/firebase.js';
import { criarPdv } from './pdv.js?v=20261216c';
import { HORARIOS_PADRAO, ENTREGA_PADRAO, PAGAMENTOS_PADRAO, DIAS_LONGOS, brl, fotoProduto, slug, estadoLoja, lerTabelaKm, textoTabelaKm } from '../loja/regras.js?v=20261216c';
import { isDoubleDose, doubleDoseFor } from '../pdv/double-dose.js';
import { normalizarChavePix, tipoChavePix, textoPix } from '../loja/pix.js?v=20261215b';

const ADMIN_UID = 'BmmtW8ULAGPKl45diJAG7Kzrqyk2';
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let tt; function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3200); }
const reais = c => c == null ? '' : (c / 100).toFixed(2).replace('.', ',');
/* Tabela sugerida da Cervejaria São Luiz (combinada com o dono em 15/12/2026): R$ 10 até 1 km … R$ 21 em 6 km,
 * mais R$ 2 por km até 19 km e R$ 50 em 20 km. Só preenche o campo; vale depois de salvar. */
const TABELA_KM_PADRAO = [1000, 1200, 1500, 1600, 1800, 2100, ...Array.from({ length: 13 }, (_, i) => 2300 + i * 200), 5000];
function centavos(v, { vazio = null } = {}) {
  const s = String(v ?? '').trim().replace(/^R\$\s*/, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!s) return vazio;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw Error('Valor inválido: use o formato 12,90');
  return Math.round(+s * 100);
}

const pdv = criarPdv({ fs, db, uid: () => auth.currentUser?.uid });
let perfil = null, admin = false, aba = 'pedidos';
let produtos = [], loja = null, pedidos = [], filtroPedidos = 'abertos';
const paradas = [];

/* ---------- login (mesmo acesso do PDV) ---------- */
function loginIdentifier(v) {
  const s = String(v ?? '').trim();
  if (s.includes('@')) return s.toLowerCase();
  let d = s.replace(/\D/g, '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
  if (!/^[1-9][0-9]{9,10}$/.test(d)) throw Error('Informe o telefone com DDD ou o e-mail.');
  return `tel55${d}@equipe.sao-luiz.invalid`;
}
$('fLogin').addEventListener('submit', async e => {
  e.preventDefault(); $('lErro').textContent = ''; $('lBtn').disabled = true;
  try { await fa.signInWithEmailAndPassword(auth, loginIdentifier($('lUser').value), $('lPass').value); $('lPass').value = ''; }
  catch (err) { $('lErro').textContent = /auth\//.test(err.code || '') ? 'Telefone/e-mail ou senha incorretos.' : err.message; }
  $('lBtn').disabled = false;
});
$('sair').addEventListener('click', () => fa.signOut(auth));

fa.onAuthStateChanged(auth, async u => {
  paradas.splice(0).forEach(f => f());
  perfil = null; admin = false;
  if (!u || u.isAnonymous) return mostrarLogin();
  try {
    const s = await fs.getDocFromServer(fs.doc(db, 'users', u.uid));
    perfil = s.data();
  } catch { perfil = null; }
  if (!perfil?.active || !['admin', 'employee'].includes(perfil.role)) {
    mostrarLogin('Este acesso não tem permissão no painel.'); return fa.signOut(auth);
  }
  admin = perfil.role === 'admin' && u.uid === ADMIN_UID;
  $('quem').textContent = `${perfil.name || ''}${admin ? ' · administrador' : ''}`;
  $('sair').classList.remove('hide'); $('login').classList.add('hide'); $('abas').classList.remove('hide');
  document.querySelectorAll('[data-adm]').forEach(b => b.classList.toggle('hide', !admin));
  iniciarDados(); trocarAba(admin ? aba : 'pedidos');
});
function mostrarLogin(msg = '') {
  ['sPedidos', 'sProdutos', 'sLoja'].forEach(id => $(id).classList.add('hide'));
  $('abas').classList.add('hide'); $('sair').classList.add('hide'); $('quem').textContent = '';
  $('login').classList.remove('hide'); $('lErro').textContent = msg;
}

/* ---------- abas ---------- */
$('abas').addEventListener('click', e => { const b = e.target.closest('[data-aba]'); if (b) trocarAba(b.dataset.aba); });
function trocarAba(a) {
  aba = a;
  document.querySelectorAll('#abas [data-aba]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.aba === a)));
  $('sPedidos').classList.toggle('hide', a !== 'pedidos');
  $('sProdutos').classList.toggle('hide', a !== 'produtos' || !admin);
  $('sLoja').classList.toggle('hide', a !== 'loja' || !admin);
  if (a === 'loja') pintarLoja();
}

/* Indicador de integração: verde = confirmado pelo servidor, amarelo = gravação ou leitura pendente, vermelho = sem conexão. */
const sinc = { cache: true, pendente: false, erro: false, hora: null };
function pintarSinc() {
  const e = $('sinc'); if (!e) return;
  const st = !navigator.onLine || sinc.erro ? 'vermelho' : sinc.pendente || sinc.cache ? 'amarelo' : 'verde';
  const txt = st === 'verde' ? 'PDV e loja sincronizados' : st === 'amarelo' ? 'Atualização pendente' : 'Falha de comunicação';
  const hora = sinc.hora ? sinc.hora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
  e.className = 'sinc sinc-' + st; e.hidden = false;
  e.innerHTML = '<i aria-hidden="true"></i>' + esc(txt) + ' · ' + esc(hora);
  e.title = txt + '. Última sincronização confirmada: ' + hora;
}
addEventListener('online', pintarSinc); addEventListener('offline', pintarSinc);
function iniciarDados() {
  paradas.push(fs.onSnapshot(fs.collection(db, 'products'), { includeMetadataChanges: true }, s => {
    sinc.cache = s.metadata.fromCache; sinc.pendente = s.metadata.hasPendingWrites; sinc.erro = false;
    if (!s.metadata.fromCache && !s.metadata.hasPendingWrites) sinc.hora = new Date();
    pintarSinc();
    if (!s.docChanges().length && produtos.length) return;
    produtos = s.docs.map(d => ({ id: d.id, ...d.data() }));
    pintarProdutos(); pintarPedidos();
  }, e => { sinc.erro = true; pintarSinc(); toast('Erro ao ler produtos: ' + e.message); }));
  paradas.push(fs.onSnapshot(fs.doc(db, 'storefront', 'config'), s => {
    loja = s.exists() ? s.data() : null;
    pintarProdutos(); if (aba === 'loja' && !$('fLoja').dataset.editando) pintarLoja();
  }));
  let primeira = true;
  paradas.push(fs.onSnapshot(fs.query(fs.collection(db, 'onlineOrders'), fs.orderBy('createdAt', 'desc'), fs.limit(80)), s => {
    const novos = s.docChanges().filter(c => c.type === 'added' && c.doc.data().status === 'new');
    pedidos = s.docs.map(d => ({ id: d.id, ...d.data() }));
    if (!primeira && novos.length) avisarNovo();
    primeira = false; pintarPedidos();
  }, e => toast('Erro ao ler pedidos: ' + e.message)));
}

/* ---------- pedidos ---------- */
function avisarNovo() {
  toast('Novo pedido pelo site!');
  if (!$('somAtivo').checked) return;
  try {
    const ctx = new AudioContext(), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; o.connect(g); g.connect(ctx.destination); g.gain.setValueAtTime(.25, ctx.currentTime);
    o.start(); o.stop(ctx.currentTime + .6);
  } catch {}
}
const STATUS = { new: 'Novo', accepted: 'Aceito · no PDV', ready: 'Pronto p/ retirada', delivering: 'Saiu p/ entrega', done: 'Concluído', canceled: 'Cancelado' };
const hora = t => t?.toDate ? t.toDate().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
function pintarPedidos() {
  const abertos = pedidos.filter(p => !['done', 'canceled'].includes(p.status));
  const novos = pedidos.filter(p => p.status === 'new').length;
  $('nNovos').textContent = novos; $('nNovos').classList.toggle('hide', !novos);
  document.title = (novos ? `(${novos}) ` : '') + 'Painel · Cervejaria São Luiz';
  $('fPedidos').innerHTML = [['abertos', `Em andamento (${abertos.length})`], ['todos', 'Todos (últimos 80)']]
    .map(([v, t]) => `<button data-fp="${v}" aria-pressed="${filtroPedidos === v}">${t}</button>`).join('');
  const lista = filtroPedidos === 'abertos' ? abertos : pedidos;
  $('listaPedidos').innerHTML = lista.length ? lista.map(cardPedido).join('') : '<div class="vazio"><b>Nenhum pedido aqui.</b>Os pedidos feitos no site aparecem nesta tela na hora.</div>';
}
function cardPedido(p) {
  const a = p.address, plano = p.status === 'new' ? pdv.planoDeLancamento(p.id, p, produtos) : null;
  const mapa = a ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a.formatted || `${a.street}, ${a.number} - ${a.district}, Passo Fundo - RS`)}` : '';
  const acoes = {
    new: `<button class="gold" data-acao="aceitar" data-id="${p.id}">Aceitar e lançar no PDV</button><button data-acao="cancelar" data-id="${p.id}">Cancelar</button>`,
    accepted: `${p.mode === 'entrega' ? `<button class="gold" data-acao="delivering" data-id="${p.id}">Saiu para entrega</button>` : `<button class="gold" data-acao="ready" data-id="${p.id}">Pronto para retirada</button>`}<button data-acao="done" data-id="${p.id}">Concluir</button><button data-acao="cancelar" data-id="${p.id}">Cancelar</button>`,
    ready: `<button class="gold" data-acao="done" data-id="${p.id}">Concluir (retirado)</button><button data-acao="cancelar" data-id="${p.id}">Cancelar</button>`,
    delivering: `<button class="gold" data-acao="done" data-id="${p.id}">Concluir (entregue)</button><button data-acao="cancelar" data-id="${p.id}">Cancelar</button>`,
  }[p.status] || '';
  return `<article class="pedido st-${esc(p.status)}">
    <div class="pTopo2"><b>${esc(p.code)}</b><span class="st">${STATUS[p.status] || esc(p.status)}</span><span class="small">${hora(p.createdAt)}</span></div>
    <div><b>${esc(p.customer?.name)}</b> · <a href="tel:${esc(p.customer?.phone)}">${esc(p.customer?.phone)}</a> · <a href="https://wa.me/55${esc(String(p.customer?.phone || '').replace(/\D/g, '').replace(/^55/, ''))}" target="_blank" rel="noopener">WhatsApp</a></div>
    <div>${p.mode === 'entrega' ? `<b>Entrega</b> · <a href="${mapa}" target="_blank" rel="noopener">${esc(a.street)}, ${esc(a.number)}${a.complement ? ' – ' + esc(a.complement) : ''} – ${esc(a.district)}</a>${a.reference ? `<br><span class="small">Ref.: ${esc(a.reference)}</span>` : ''}<br><span class="small">${p.delivery?.distanceM ? `${(p.delivery.distanceM / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km por ruas` : `Taxa do bairro ${esc(a.district)}`}</span>` : '<b>Retirada na loja</b>'}</div>
    <div class="itensP">${p.items.map(i => `<div><span>${i.qty}x ${esc(i.name)}${i.kit ? ' <small>(kit)</small>' : ''}</span><b>${brl(i.unitPrice * i.qty)}</b></div>`).join('')}
      ${p.delivery?.fee ? `<div><span>Taxa de entrega${p.delivery.card ? ` (com ${brl(p.delivery.card)} da maquininha)` : ''}</span><b>${brl(p.delivery.fee)}</b></div>` : ''}
      <div class="t"><span>Total · ${esc(p.payment)}${p.changeFor ? ` · troco para ${brl(p.changeFor)}` : ''}</span><b>${brl(p.total)}</b></div></div>
    ${p.note ? `<div class="nota">Obs.: ${esc(p.note)}</div>` : ''}
    ${p.cancelReason ? `<div class="nota">Motivo: ${esc(p.cancelReason)}</div>` : ''}
    ${plano?.avisos.length ? `<div class="avisoP">Confira antes de aceitar:<br>${plano.avisos.map(esc).join('<br>')}</div>` : ''}
    ${p.pdvOrderId ? '<div class="small">Comanda aberta no PDV com o nome “Site ' + esc(p.code) + '”. Receba o pagamento pelo PDV.</div>' : ''}
    <div class="acoes">${acoes}</div>
    <div class="cancelar hide" data-cancelar="${p.id}"><input placeholder="Motivo do cancelamento" maxlength="160"><button data-acao="confirmarCancelar" data-id="${p.id}">Confirmar cancelamento</button></div>
  </article>`;
}
$('fPedidos').addEventListener('click', e => { const b = e.target.closest('[data-fp]'); if (b) { filtroPedidos = b.dataset.fp; pintarPedidos(); } });
$('listaPedidos').addEventListener('click', async e => {
  const b = e.target.closest('[data-acao]'); if (!b) return;
  const p = pedidos.find(x => x.id === b.dataset.id); if (!p) return;
  if (b.dataset.acao === 'cancelar') { document.querySelector(`[data-cancelar="${CSS.escape(p.id)}"]`).classList.remove('hide'); return; }
  b.disabled = true;
  try {
    if (b.dataset.acao === 'aceitar') { await pdv.lancarNoPdv(p.id, p, produtos); toast('Pedido aceito e lançado no PDV.'); }
    else if (b.dataset.acao === 'confirmarCancelar') {
      const motivo = document.querySelector(`[data-cancelar="${CSS.escape(p.id)}"] input`).value.trim();
      if (!motivo) { toast('Escreva o motivo para o cliente.'); b.disabled = false; return; }
      await pdv.mudarStatus(p.id, 'canceled', motivo);
      toast(p.pdvOrderId ? 'Pedido cancelado. Cancele também a comanda no PDV para devolver o estoque.' : 'Pedido cancelado.');
    } else { await pdv.mudarStatus(p.id, b.dataset.acao); toast('Status atualizado.'); }
  } catch (err) { console.error(err); toast(err.message || 'Não foi possível concluir.'); }
  b.disabled = false;
});

/* ---------- produtos ---------- */
const destaques = () => loja?.featured || [];
/* Produto não é apagado (as vendas antigas apontam para ele): fica inativo e marcado como removido. */
const REMOVIDO = 'Removido pelo painel';
const removido = p => p.active === false && p.reviewNote === REMOVIDO;
function estadoProduto(p) {
  const t = [];
  if (removido(p)) return [['removido', 'Removido']];
  if (p.active === false) t.push(['pausado', 'Pausado']);
  if (p.stock === 0) t.push(['esgotado', 'Esgotado']);
  if (!Number.isSafeInteger(p.price) || p.price <= 0) t.push(['sempreco', 'Sem preço']);
  if (!fotoProduto(p)) t.push(['semfoto', 'Sem foto']);
  if (destaques().includes(p.id)) t.push(['destaque', 'Destaque']);
  if (p.blockedReason) t.push(['kit', 'Kit: avulso no PDV']);
  if (p.showOnSite === false) t.push(['canal', 'Só no PDV']);
  if (p.showOnPdv === false) t.push(['canal', 'Só na loja']);
  return t;
}
function pintarProdutos() {
  if (!admin) return;
  const cats = [...new Set(produtos.map(p => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const sel = $('fCat').value;
  $('fCat').innerHTML = '<option value="">Todas as categorias</option>' + cats.map(c => `<option ${c === sel ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const termos = slug($('bProd').value).split('-').filter(Boolean), cat = $('fCat').value, est = $('fEstado').value;
  const lista = produtos.filter(p => !isDoubleDose(p))
    .filter(p => est === 'removido' ? removido(p) : !removido(p))
    .filter(p => termos.every(t => slug(`${p.name} ${p.category}`).includes(t)) && (!cat || p.category === cat) && (!est || estadoProduto(p).some(([k]) => k === est)))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'));
  $('contProd').textContent = `${lista.length} produto${lista.length === 1 ? '' : 's'}`;
  $('listaProd').innerHTML = lista.map(p => {
    const f = fotoProduto(p), dupla = doubleDoseFor(p, produtos);
    return `<button class="pLinha" data-prod="${esc(p.id)}">
      ${f ? `<img src="${esc(f)}" alt="" loading="lazy">` : '<span class="semFoto">sem foto</span>'}
      <span class="pInfo"><b>${esc(p.name)}</b><span class="small">${esc(p.category)} · ${Number.isSafeInteger(p.price) ? brl(p.price) : 'sem preço'}${dupla ? ` · dupla ${Number.isSafeInteger(dupla.price) ? brl(dupla.price) : 'sem preço'}` : ''} · ${p.stock == null ? 'estoque livre' : `${p.stock} em estoque`}</span>
      <span class="tags">${estadoProduto(p).map(([k, v]) => `<i class="tg-${k}">${v}</i>`).join('')}</span></span></button>`;
  }).join('');
}
['bProd', 'fCat', 'fEstado'].forEach(id => $(id).addEventListener('input', pintarProdutos));
$('listaProd').addEventListener('click', e => { const b = e.target.closest('[data-prod]'); if (b) abrirProduto(produtos.find(p => p.id === b.dataset.prod)); });
$('novoProd').addEventListener('click', () => abrirProduto(null));

let fotoNova; // undefined = sem mudança; '' = remover; data URL = nova
function abrirProduto(p) {
  const novo = !p; p = p || { name: '', category: '', price: null, description: '', volume: '', active: true, stock: null };
  fotoNova = undefined;
  const dupla = novo ? null : doubleDoseFor(p, produtos), ehCopao = p.category === 'Copão';
  const cats = [...new Set(produtos.map(x => x.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const f = fotoProduto(p), dest = destaques().includes(p.id);
  $('fProd').innerHTML = `
    <div class="mTopo"><h2>${novo ? 'Novo produto' : 'Editar produto'}</h2><button type="button" id="pFechar">Fechar</button></div>
    <div class="fotoEd"><img id="pFoto" src="${esc(f)}" alt="" class="${f ? '' : 'hide'}"><div>
      <label class="botao ghost">Trocar foto<input type="file" id="pArq" accept="image/*" class="hide"></label>
      <button type="button" id="pSemFoto" class="${f ? '' : 'hide'}">Remover foto</button><p class="small" id="pFotoInfo">A foto é reduzida automaticamente para carregar rápido no celular.</p></div></div>
    <label>Nome<input id="pNome" maxlength="120" value="${esc(p.name)}" required></label>
    <label>Descrição<textarea id="pDesc" rows="2" maxlength="1200">${esc(p.description || '')}</textarea></label>
    <div class="dupla"><label>Marca<input id="pMarca" maxlength="80" value="${esc(p.brand || '')}"></label><label>Código de barras<input id="pCod" maxlength="80" autocomplete="off" spellcheck="false" value="${esc(p.barcode || '')}"></label></div>
    <div class="dupla"><label>Categoria<input id="pCat" list="listaCats" maxlength="80" value="${esc(p.category)}" required></label><label>Volume<input id="pVol" maxlength="50" value="${esc(p.volume || '')}"></label></div>
    <datalist id="listaCats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    <div class="dupla"><label>Preço (R$)<input id="pPreco" inputmode="decimal" value="${reais(p.price)}" placeholder="0,00"></label>
      ${ehCopao || novo ? `<label>Dose dupla (R$)<input id="pDupla" inputmode="decimal" value="${reais(dupla?.price)}" placeholder="${ehCopao ? 'sem dose dupla' : 'só para copão'}"></label>` : '<span></span>'}</div>
    <label class="chk"><input type="checkbox" id="pAtivo" ${p.active !== false ? 'checked' : ''}> Ativo (desmarque para pausar: some da loja e do PDV)</label>
    <fieldset class="canais"><legend>Onde vender</legend>
      <label class="chk"><input type="checkbox" id="pNoPdv" ${p.showOnPdv === false ? '' : 'checked'}> Exibir no PDV</label>
      <label class="chk"><input type="checkbox" id="pNaLoja" ${p.showOnSite === false ? '' : 'checked'}> Exibir na loja virtual</label></fieldset>
    <label class="chk"><input type="checkbox" id="pDest" ${dest ? 'checked' : ''}> Mostrar em Destaques na loja</label>
    ${p.blockedReason ? `<p class="small">Kit/pack: no PDV entra como venda avulsa (${esc(p.blockedReason)})</p>` : ''}
    <fieldset class="estoque"><legend>Estoque</legend>${novo ? `<label>Estoque inicial (deixe vazio para não controlar)<input id="pEstIni" inputmode="numeric"></label>` :
      p.stock == null ? `<p class="small">Sem controle de estoque: o produto sempre aparece disponível.</p>
        <div class="dupla"><label>Saldo inicial<input id="pEstIni" inputmode="numeric" placeholder="ex.: 24"></label><button type="button" id="pIniciar">Controlar estoque</button></div>` :
      `<p>Saldo atual: <b>${p.stock}</b> ${p.stock === 0 ? '<i class="tg-esgotado">Esgotado</i>' : ''}</p>
        <div class="dupla"><label>Entrada (+)<input id="pEntrada" inputmode="numeric" placeholder="ex.: 12"></label><button type="button" id="pEntrar">Somar entrada</button></div>
        <div class="dupla"><label>Corrigir saldo para<input id="pSaldo" inputmode="numeric"></label><label>Motivo<input id="pMotivo" maxlength="160" placeholder="ex.: contagem"></label></div>
        <div class="acoesEst"><button type="button" id="pAjustar">Corrigir saldo</button>${p.stock !== 0 ? '<button type="button" id="pEsgotar">Marcar esgotado</button>' : ''}</div>`}
    </fieldset>
    <p class="erro" id="pErro" role="alert"></p>
    <button type="button" class="gold" id="pSalvar">${novo ? 'Cadastrar produto' : 'Salvar alterações'}</button>
    ${novo ? '' : removido(p) ? '<button type="button" id="pRestaurar">Restaurar produto</button>' : '<button type="button" class="perigo" id="pRemover">Remover produto</button><p class="small">Remover tira o produto da loja, do PDV e desta lista. As vendas antigas continuam no histórico.</p>'}`;
  const fechar = () => $('dProd').close();
  $('pFechar').onclick = fechar;
  $('pArq').onchange = async e => {
    const arq = e.target.files?.[0]; if (!arq) return;
    $('pFotoInfo').textContent = 'Preparando foto…';
    try { fotoNova = await comprimirFoto(arq); $('pFoto').src = fotoNova; $('pFoto').classList.remove('hide'); $('pSemFoto').classList.remove('hide'); $('pFotoInfo').textContent = `Foto pronta (${Math.round(fotoNova.length / 1024)} KB). Toque em salvar.`; }
    catch (err) { $('pFotoInfo').textContent = err.message; }
  };
  $('pSemFoto').onclick = () => { fotoNova = ''; $('pFoto').classList.add('hide'); $('pSemFoto').classList.add('hide'); $('pFotoInfo').textContent = 'A foto será removida ao salvar.'; };
  const executar = async (fn, ok) => { $('pErro').textContent = ''; try { await fn(); toast(ok); fechar(); } catch (err) { console.error(err); $('pErro').textContent = err.message || 'Não foi possível salvar.'; } };
  $('pIniciar')?.addEventListener('click', () => executar(() => pdv.iniciarEstoque(p.id, $('pEstIni').value.trim()), 'Estoque ativado.'));
  $('pEntrar')?.addEventListener('click', () => executar(() => pdv.entradaEstoque(p.id, $('pEntrada').value.trim(), p.stock), 'Entrada registrada.'));
  $('pAjustar')?.addEventListener('click', () => executar(() => pdv.ajustarEstoque(p.id, $('pSaldo').value.trim(), p.stock, $('pMotivo').value || 'Ajuste pelo painel da loja'), 'Saldo corrigido.'));
  $('pEsgotar')?.addEventListener('click', () => executar(() => pdv.ajustarEstoque(p.id, '0', p.stock, $('pMotivo').value || 'Marcado como esgotado no painel da loja'), 'Produto marcado como esgotado.'));
  $('pRemover')?.addEventListener('click', e => {
    const b = e.currentTarget;
    if (!b.dataset.confirmar) { b.dataset.confirmar = '1'; b.textContent = `Toque de novo para remover "${p.name}"`; return; }
    b.disabled = true;
    executar(async () => {
      await pdv.salvarProduto({ id: p.id, active: false, reviewNote: REMOVIDO });
      const dupla = doubleDoseFor(p, produtos);
      if (dupla && dupla.active !== false) await pdv.salvarProduto({ id: dupla.id, active: false });
      if (destaques().includes(p.id)) await salvarLoja({ featured: destaques().filter(x => x !== p.id) });
    }, 'Produto removido.').finally(() => { b.disabled = false; });
  });
  $('pRestaurar')?.addEventListener('click', () => executar(() => pdv.salvarProduto({ id: p.id, active: true, reviewNote: '' }), 'Produto restaurado.'));
  $('pSalvar').onclick = () => executar(async () => {
    const nome = $('pNome').value.trim(), categoria = $('pCat').value.trim();
    if (!nome || !categoria) throw Error('Preencha nome e categoria.');
    const preco = centavos($('pPreco').value);
    if (preco === 0) throw Error('O preço deve ser maior que zero.');
    const id = novo ? `loja-${slug(nome)}-${Math.random().toString(36).slice(2, 6)}` : p.id;
    const dados = { id, name: nome, category: categoria, price: preco, description: $('pDesc').value.trim(), volume: $('pVol').value.trim(), active: $('pAtivo').checked,
      brand: $('pMarca').value.trim(), barcode: $('pCod').value.trim(), showOnPdv: $('pNoPdv').checked, showOnSite: $('pNaLoja').checked };
    if (fotoNova !== undefined) dados.photoData = fotoNova;
    if (novo) { const ini = $('pEstIni').value.trim(); if (ini) dados.stock = ini; }
    if (!cats.includes(categoria)) await pdv.salvarCategoria(categoria);
    await pdv.salvarProduto(dados, { criando: novo, esperado: novo ? undefined : p.updatedAt?.toMillis?.() });
    const duplaTxt = $('pDupla')?.value.trim();
    if (duplaTxt && categoria === 'Copão') {
      const base = { ...p, ...dados, photoPath: p.photoPath || '' };
      await pdv.salvarDoseDupla(base, produtos, centavos(duplaTxt));
    }
    const quer = $('pDest').checked, tem = destaques().includes(id);
    if (quer !== tem) await salvarLoja({ featured: quer ? [...destaques(), id].slice(0, 60) : destaques().filter(x => x !== id) });
  }, novo ? 'Produto cadastrado.' : 'Produto salvo.');
  $('dProd').showModal();
}

/* Reduz a foto para WebP de até ~150 KB (limite do banco: 160 KB). */
async function comprimirFoto(arq) {
  if (!/^image\//.test(arq.type)) throw Error('Escolha um arquivo de imagem.');
  const bmp = await createImageBitmap(arq);
  for (const [max, q] of [[900, .82], [800, .75], [700, .7], [600, .62], [500, .55]]) {
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/webp', q);
    if (!url.startsWith('data:image/webp')) throw Error('Este navegador não gera fotos WebP. Use o Chrome.');
    if (url.length <= 150000) return url;
  }
  throw Error('Não consegui deixar a foto leve o suficiente. Tente outra foto.');
}

/* ---------- configurações da loja ---------- */
function base() {
  return { hours: HORARIOS_PADRAO, pickup: true, minOrder: 0, featured: [], mapsKey: '', notice: '', ordersPaused: false, payments: PAGAMENTOS_PADRAO, districts: {}, ...(loja || {}), delivery: { ...ENTREGA_PADRAO, ...(loja?.delivery || {}) } };
}

/* ---------- taxa por bairro ---------- */
// Sugestão de nomes para começar; os valores ficam em branco para a loja preencher.
const BAIRROS_PF = ['Annes', 'Boqueirão', 'Centro', 'Cidade Nova', 'Exposição', 'Hípica', 'Integração', 'Jaboticabal', 'José Alexandre Zachia', 'Lucas Araújo', 'Nenê Graeff', 'Parque Farroupilha', 'Petrópolis', 'Planaltina', 'Santa Maria', 'Santa Marta', 'São Cristóvão', 'São José', 'São Luiz Gonzaga', 'Valinhos', 'Vera Cruz', 'Victor Issler', 'Vila Fátima', 'Vila Luiza', 'Vila Rodrigues', 'Vila Schell'];
function linhaBairro(nome = '', taxa = null) {
  return `<div class="bLinha"><input class="bNome" maxlength="60" placeholder="Bairro" aria-label="Bairro" value="${esc(nome)}"><input class="bTaxa" inputmode="decimal" placeholder="Taxa R$" aria-label="Taxa de ${esc(nome || 'entrega')} em reais" value="${reais(taxa)}"><button type="button" class="bDel" aria-label="Remover ${esc(nome || 'bairro')}">✕</button></div>`;
}
function pintarBairros(districts) {
  const lista = Object.values(districts || {}).filter(b => b && b.n).sort((a, b) => a.n.localeCompare(b.n, 'pt-BR'));
  $('cBairros').innerHTML = lista.map(b => linhaBairro(b.n, b.f)).join('') || '<p class="small" id="semBairros">Nenhum bairro cadastrado.</p>';
}
function lerBairros() {
  const out = {}, semValor = [];
  for (const el of document.querySelectorAll('#cBairros .bLinha')) {
    const nome = el.querySelector('.bNome').value.trim().replace(/\s+/g, ' '), txt = el.querySelector('.bTaxa').value;
    if (!nome && !txt.trim()) continue;
    if (!nome) throw Error('Há uma taxa de bairro sem o nome do bairro.');
    let f; try { f = centavos(txt); } catch { throw Error(`Taxa inválida em ${nome}: use o formato 7,00`); }
    if (f == null) { semValor.push(nome); continue; }
    const id = slug(nome);
    if (!id) throw Error(`Nome de bairro inválido: ${nome}`);
    if (out[id]) throw Error(`O bairro ${nome} aparece duas vezes.`);
    out[id] = { n: nome.slice(0, 60), f };
  }
  if (Object.keys(out).length > 150) throw Error('Cadastre no máximo 150 bairros.');
  return { districts: out, semValor };
}
$('cAddBairro').addEventListener('click', () => {
  $('semBairros')?.remove();
  $('cBairros').insertAdjacentHTML('beforeend', linhaBairro());
  $('cBairros').lastElementChild.querySelector('.bNome').focus();
  $('fLoja').dataset.editando = '1';
});
$('cSugBairros').addEventListener('click', () => {
  $('semBairros')?.remove();
  const tem = new Set([...document.querySelectorAll('#cBairros .bNome')].map(i => slug(i.value)));
  const novos = BAIRROS_PF.filter(n => !tem.has(slug(n)));
  $('cBairros').insertAdjacentHTML('beforeend', novos.map(n => linhaBairro(n)).join(''));
  $('fLoja').dataset.editando = '1';
  toast(novos.length ? `${novos.length} bairros adicionados. Preencha a taxa dos que vocês atendem e apague os outros.` : 'Os bairros sugeridos já estão na lista.');
});
$('cBairros').addEventListener('click', e => { const b = e.target.closest('.bDel'); if (b) { b.closest('.bLinha').remove(); $('fLoja').dataset.editando = '1'; } });
async function salvarLoja(mud) {
  const { updatedAt, updatedBy, ...atual } = base();
  const novo = { ...atual, ...mud, updatedAt: fs.serverTimestamp(), updatedBy: auth.currentUser.uid };
  if (!novo.pix) delete novo.pix;
  await fs.setDoc(fs.doc(db, 'storefront', 'config'), novo);
}
function pintarLoja() {
  if (!admin) return;
  const c = base();
  $('cPausado').checked = c.ordersPaused; $('cAviso').value = c.notice; $('cMinimo').value = reais(c.minOrder); $('cRetirada').checked = c.pickup;
  $('cPags').innerHTML = PAGAMENTOS_PADRAO.map(p => `<label><input type="checkbox" value="${esc(p)}" ${c.payments.includes(p) ? 'checked' : ''}>${esc(p)}</label>`).join('');
  $('cHoras').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => { const h = c.hours[String(d)] || {}; return `<div class="hora" data-dia="${d}"><div class="hd"><b>${DIAS_LONGOS[d]}</b><label class="chk"><input type="checkbox" ${h.closed ? 'checked' : ''}> Fechado</label></div>
    <input type="time" value="${esc(h.open || '')}" aria-label="Abre ${DIAS_LONGOS[d]}"><span>às</span><input type="time" value="${esc(h.close || '')}" aria-label="Fecha ${DIAS_LONGOS[d]}"></div>`; }).join('');
  const d = c.delivery;
  $('cEntrega').checked = d.enabled; $('cBaseKm').value = d.baseKm; $('cBaseFee').value = reais(d.baseFee); $('cPerKm').value = reais(d.perKm); $('cMaxKm').value = d.maxKm; $('cOrigem').value = d.origin;
  $('cAuto').checked = d.auto === true; $('cTabelaKm').value = textoTabelaKm(d.tiers?.length ? d.tiers : TABELA_KM_PADRAO); $('cGratis').value = d.freeAbove > 0 ? reais(d.freeAbove) : ''; $('cCartao').value = d.cardFee > 0 ? reais(d.cardFee) : '';
  $('cAutoBloco').classList.toggle('hide', !$('cAuto').checked);
  pintarBairros(c.districts);
  const px = c.pix || {};
  $('cPixTipo').value = tipoChavePix(px.key); $('cPixChave').value = px.key || ''; $('cPixNome').value = px.name || ''; $('cPixCidade').value = px.city || 'Passo Fundo';
  $('cPixInfo').textContent = px.key ? 'Pix ativo: o cliente vê o QR Code com o valor ao finalizar.' : 'Sem chave: quem escolher Pix vai direto pro WhatsApp e a loja manda a chave.';
  const nB = Object.keys(c.districts || {}).length;
  $('cMapsInfo').textContent = d.auto === true ? `Tele pela distância ligada (até ${(d.tiers || []).length} km).${nB ? ` Endereço não achado no mapa usa a taxa do bairro (${nB} bairro${nB === 1 ? '' : 's'}).` : ''}`
    : nB ? `A loja usa a taxa por bairro (${nB} bairro${nB === 1 ? '' : 's'}).`
    : 'Sem tele pela distância e sem bairros: a loja aceita retirada pelo site; para entrega, mostra o WhatsApp.';
  $('cErro').textContent = ''; delete $('fLoja').dataset.editando;
}
$('fLoja').addEventListener('input', () => { $('fLoja').dataset.editando = '1'; });
$('cAuto').addEventListener('change', () => $('cAutoBloco').classList.toggle('hide', !$('cAuto').checked));
$('fLoja').addEventListener('submit', async e => {
  e.preventDefault(); $('cErro').textContent = ''; $('cSalvar').disabled = true;
  try {
    const hours = {};
    document.querySelectorAll('#cHoras .hora').forEach(el => {
      const [a, f] = el.querySelectorAll('input[type=time]'), fechado = el.querySelector('input[type=checkbox]').checked;
      if (!fechado && (!a.value || !f.value)) throw Error(`Preencha o horário de ${DIAS_LONGOS[el.dataset.dia]} ou marque Fechado.`);
      hours[el.dataset.dia] = { open: a.value || '00:00', close: f.value || '00:00', closed: fechado };
    });
    const pays = [...document.querySelectorAll('#cPags input:checked')].map(i => i.value);
    if (!pays.length) throw Error('Escolha ao menos uma forma de pagamento.');
    const int = (v, min, max, nome) => { const n = Number(String(v).trim()); if (!Number.isInteger(n) || n < min || n > max) throw Error(`${nome}: informe um número entre ${min} e ${max}.`); return n; };
    const atual = base().delivery;
    const delivery = { ...atual, enabled: $('cEntrega').checked, baseKm: int($('cBaseKm').value, 0, 50, 'Km da taxa base'), baseFee: centavos($('cBaseFee').value, { vazio: 0 }), perKm: centavos($('cPerKm').value, { vazio: 0 }), maxKm: int($('cMaxKm').value, 1, 100, 'Distância máxima'), origin: $('cOrigem').value.trim().slice(0, 200) };
    if (delivery.origin !== atual.origin) { delivery.originLat = 0; delivery.originLng = 0; }
    delivery.auto = $('cAuto').checked;
    if (delivery.auto || $('cTabelaKm').value.trim()) { delivery.tiers = lerTabelaKm($('cTabelaKm').value); delivery.maxKm = delivery.tiers.length; }
    const gratis = centavos($('cGratis').value, { vazio: 0 });
    if (gratis == null) throw Error('Tele grátis: informe um valor em reais ou deixe vazio.');
    delivery.freeAbove = gratis;
    const cartao = centavos($('cCartao').value, { vazio: 0 });
    if (cartao == null || cartao > 5000) throw Error('Taxa do cartão na entrega: informe um valor até R$ 50,00 ou deixe vazio.');
    delivery.cardFee = cartao;
    let saida = '';
    if (delivery.auto && !(delivery.originLat && delivery.originLng)) {
      const { acharOrigem } = await import('../loja/mapa.js?v=20261216t');
      const o = await acharOrigem(delivery.origin);
      delivery.originLat = o.lat; delivery.originLng = o.lng; saida = o.formatado;
    }
    const { districts, semValor } = lerBairros();
    let pix = null;
    if ($('cPixTipo').value) {
      const key = normalizarChavePix($('cPixTipo').value, $('cPixChave').value);
      if (!key) throw Error('Chave Pix inválida para o tipo escolhido. Confira os números (celular com DDD).');
      const name = textoPix($('cPixNome').value, 25), city = textoPix($('cPixCidade').value, 15);
      if (!name || !city) throw Error('Preencha o nome do recebedor e a cidade do Pix.');
      pix = { key, name, city };
    }
    await salvarLoja({ hours, payments: pays, ordersPaused: $('cPausado').checked, notice: $('cAviso').value.trim().slice(0, 300), minOrder: centavos($('cMinimo').value, { vazio: 0 }), pickup: $('cRetirada').checked, delivery, mapsKey: base().mapsKey || '', districts, pix });
    delete $('fLoja').dataset.editando;
    const e2 = estadoLoja(hours);
    if (saida) toast(`Ponto de saída da tele: ${saida}. Confira se é a loja.`);
    else toast(semValor.length ? `Salvo. ${semValor.length === 1 ? '1 bairro sem taxa ficou' : `${semValor.length} bairros sem taxa ficaram`} de fora:${semValor.slice(0, 3).join(', ')}${semValor.length > 3 ? '…' : ''}` : `Salvo. Agora: ${e2.texto}`);
  } catch (err) { console.error(err); $('cErro').textContent = err.message; }
  $('cSalvar').disabled = false;
});
