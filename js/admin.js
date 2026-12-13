/* Cervejaria São Luiz — painel do administrador (index.html#admin).
 *
 * Dois modos, escolhidos sozinhos:
 *  • Banco: o site tem banco de dados (coleção "produtos" + documento "loja/config").
 *    Cada alteração é gravada na hora e aparece para os clientes.
 *  • Rascunho: sem banco (ex.: hospedagem própria sem backend). Alterações ficam neste
 *    navegador e são exportadas como produtos.json / config.json.
 * Importador de CSV e JSON (iFood, PDV, planilhas) nos dois modos. Não altera o PDV.
 */
{
const D = window.Dados, esc = D.esc, brl = D.brl;
const root = document.getElementById('admin');
root.dataset.on = '1'; root.classList.remove('hide');

const st = {config: null, produtos: []};      // produtos em formato bruto (como gravados)
let modo = 'carregando', db = null, podeEditar = true, assets = null, bancoVazio = false;
let aba = 'produtos', editando = null, busca = '', filtroCat = '', filtroEstado = '', ocupado = false;
const desfazer = [];                           // cada item: {produtos:{id: doc|null}, config?: obj}

const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const $ = id => document.getElementById(id);
const clone = o => o == null ? null : JSON.parse(JSON.stringify(o));
let ultimaMsg = '';
function msg(t) { ultimaMsg = t; const m = $('admMsg'); if (m) m.textContent = t; }

/* ---------- gravação (banco ou rascunho) ---------- */
async function aplicar(mud, {registrar = true, rotulo = ''} = {}) {
  if (ocupado) { msg('Aguarde a operação anterior terminar.'); return false; }
  ocupado = true;
  const inverso = {produtos: {}};
  Object.keys(mud.produtos || {}).forEach(id => { inverso.produtos[id] = clone(st.produtos.find(p => p.id === id) || null); });
  if (mud.config) inverso.config = clone(st.config);
  try {
    if (modo === 'banco') {
      const ids = Object.keys(mud.produtos || {});
      let n = 0;
      for (const id of ids) {
        const doc = mud.produtos[id];
        const ref = db.collection('produtos').doc(id);
        if (doc) await ref.set(doc); else await ref.delete();
        if (ids.length > 10 && ++n % 10 === 0) msg(`${rotulo || 'Gravando'}… ${n} de ${ids.length}`);
      }
      if (mud.config) await db.doc('loja/config').set(mud.config);
    }
    // estado local (no modo banco o snapshot confirma em seguida)
    Object.entries(mud.produtos || {}).forEach(([id, doc]) => {
      const i = st.produtos.findIndex(p => p.id === id);
      if (doc && i >= 0) st.produtos[i] = doc; else if (doc) st.produtos.push(doc); else if (i >= 0) st.produtos.splice(i, 1);
    });
    if (mud.config) st.config = mud.config;
    if (modo === 'rascunho') D.salvarRascunho({config: st.config, produtos: st.produtos, salvo_em: new Date().toLocaleString('pt-BR')});
    if (registrar) { desfazer.push(inverso); if (desfazer.length > 30) desfazer.shift(); }
    return true;
  } catch (e) {
    msg(e?.code === 'invalid_argument' ? 'Sem permissão para alterar: entre como administrador (Editor ou dono do site).' : e?.code === 'quota_exceeded' ? 'Limite do banco atingido: ' + (e.message || '') : 'Não foi possível gravar agora. Tente de novo em instantes.');
    return false;
  } finally { ocupado = false; }
}

/* ---------- carga ---------- */
async function arquivosPublicados() {
  const [config, prods] = await Promise.all(['dados/config.json', 'dados/produtos.json'].map(u => fetch(u, {cache: 'no-store'}).then(x => x.json())));
  return {config, produtos: prods.produtos || []};
}

async function iniciar() {
  root.innerHTML = '<div class="wrap adm"><p>Carregando painel…</p></div>';
  const pub = await arquivosPublicados();
  db = await D.obterBanco();
  if (db) {
    try {
      const u = await window.claude.use('user');
      if (u?.canEdit) { const r = await u.canEdit(); if (r === false) podeEditar = false; }
    } catch (e) {}
    try { assets = await window.claude.use('assets'); } catch (e) { assets = null; }
    modo = 'banco';
    let primeira = true;
    D.ouvirBanco(db, ({produtos, config, fromCache}) => {
      if (ocupado) return;                         // evita redesenhar no meio de uma gravação em lote
      bancoVazio = !produtos.length && !fromCache;
      st.produtos = produtos.length ? produtos.map(clone) : (fromCache ? st.produtos : []);
      st.config = config ? clone(config) : (st.config || pub.config);
      st.publicados = pub;
      if (primeira || !editando) { primeira = false; tela(); }
    }, e => { if (modo === 'banco' && !st.produtos.length) { modo = 'rascunho'; usarRascunho(pub); } });
    st.config = pub.config; st.publicados = pub;
    tela();
  } else {
    modo = 'rascunho';
    usarRascunho(pub);
  }
}
function usarRascunho(pub) {
  const r = D.lerRascunho();
  st.config = r?.config || pub.config;
  st.produtos = r ? (r.produtos.produtos || r.produtos) : pub.produtos;
  st.publicados = pub;
  tela();
}

/* ---------- tela ---------- */
function tela() {
  const conferir = st.produtos.filter(p => p.conferir).length, semFoto = st.produtos.filter(p => !p.foto).length;
  root.innerHTML = `<div class="wrap adm">
    <div class="linha" style="justify-content:space-between">
      <div class="linha"><img src="img/logo.png" alt="" width="48" height="48"><div><h1 style="font-size:28px">Painel da loja</h1>
        <span class="small">${modo === 'banco' ? 'Banco de dados do site · alterações publicadas na hora' : D.lerRascunho() ? 'Rascunho neste navegador · exporte para publicar' : 'Arquivos publicados · sem banco de dados'}</span></div></div>
      <div class="linha"><button id="admDesfazer" ${desfazer.length ? '' : 'disabled'}>Desfazer</button>
        <a class="gold" href="${modo === 'banco' ? '#inicio' : '#rascunho'}" style="display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border-radius:12px;text-decoration:none;font-weight:700">Ver loja</a></div>
    </div>
    ${!podeEditar ? '<p class="aviso" style="border-radius:12px;padding:10px 14px">Você pode ver o painel, mas só administradores (Editor ou dono do site) gravam alterações.</p>' : ''}
    ${modo === 'banco' && bancoVazio ? `<div class="aviso" style="border-radius:12px;padding:12px 14px;display:flex;gap:12px;flex-wrap:wrap;align-items:center"><span style="flex:1">O banco de dados está vazio. A loja está mostrando o catálogo publicado (${st.publicados?.produtos.length || 0} produtos).</span><button class="gold" id="admSemear">Carregar catálogo publicado no banco</button></div>` : ''}
    <p id="admMsg" role="status"></p>
    <div class="abas">${[['produtos', `Produtos (${st.produtos.length})`], ['config', 'Entrega, pagamento e contato'], ['publicar', 'Importar e exportar']].map(([k, t]) => `<button data-aba="${k}" aria-pressed="${aba === k}">${t}</button>`).join('')}</div>
    ${aba === 'produtos' && (conferir || semFoto) ? `<p class="small" style="margin:-4px 0 12px">${conferir ? `<b style="color:var(--orange)">${conferir} para conferir</b> · ` : ''}${semFoto} sem foto</p>` : ''}
    <div id="admCorpo"></div></div>`;
  $('admMsg').textContent = ultimaMsg;
  ({produtos: telaProdutos, config: telaConfig, publicar: telaPublicar})[aba]();
}

/* ---------- produtos ---------- */
const vazio = () => ({id: '', codigo_pdv: '', nome: '', descricao: '', categoria: st.config.categorias?.[0]?.id || '', preco: '', preco_promocional: '', volume: '', estoque: '', disponivel: true, destaque: false, ordem: '', foto: '', conferir: ''});
const virgula = v => v == null || v === '' ? '' : String(v).replace('.', ',');

function telaProdutos() {
  const cats = st.config.categorias || [];
  const nomeCat = id => cats.find(c => c.id === id)?.nome || 'Sem categoria';
  const t = slug(busca);
  const lista = st.produtos.filter(p =>
    (!filtroCat || p.categoria === filtroCat) &&
    (!t || slug(p.nome + ' ' + (p.codigo_pdv || '')).includes(t)) &&
    (!filtroEstado || (filtroEstado === 'conferir' && p.conferir) || (filtroEstado === 'semfoto' && !p.foto) || (filtroEstado === 'indisp' && (p.disponivel === false || p.estoque === 0)))
  ).sort((a, b) => cats.findIndex(c => c.id === a.categoria) - cats.findIndex(c => c.id === b.categoria) || (a.ordem ?? 999) - (b.ordem ?? 999));
  const e = editando;
  $('admCorpo').innerHTML = `
    ${e ? `<form class="form" id="fProd">
      <h2 class="larga" style="font-size:22px">${e.novo ? 'Novo produto' : 'Editar produto'}</h2>
      <label class="larga">Nome do produto *<input id="pNome" value="${esc(e.p.nome)}" required></label>
      <label>Categoria *<select id="pCat">${cats.map(c => `<option value="${esc(c.id)}" ${c.id === e.p.categoria ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
      <label>Código no PDV<input id="pCod" value="${esc(e.p.codigo_pdv)}" placeholder="Código interno ou EAN"></label>
      <label>Preço (R$) *<input id="pPreco" inputmode="decimal" value="${esc(virgula(e.p.preco))}" placeholder="0,00"></label>
      <label>Preço promocional (R$)<input id="pPromo" inputmode="decimal" value="${esc(virgula(e.p.preco_promocional))}" placeholder="Vazio se não houver"></label>
      <label>Volume ou quantidade<input id="pVol" value="${esc(e.p.volume)}" placeholder="Ex.: 473 ml, 2,5 kg"></label>
      <label>Estoque<input id="pEst" inputmode="numeric" value="${esc(e.p.estoque ?? '')}" placeholder="Vazio = não controlar"></label>
      <label>Ordem na vitrine<input id="pOrdem" inputmode="numeric" value="${esc(e.p.ordem ?? '')}"></label>
      <label class="larga">Descrição completa<textarea id="pDesc" rows="3" placeholder="Volume, embalagem, sabor, o que acompanha o combo…">${esc(e.p.descricao)}</textarea></label>
      <div class="larga linha" style="align-items:start">
        ${D.fotoSegura(e.p.foto) ? `<img src="${esc(e.p.foto)}" alt="" style="width:96px;height:120px;object-fit:cover;border-radius:12px;background:#fff">` : '<div class="vazio" style="width:96px;padding:10px">Sem foto</div>'}
        <div style="display:grid;gap:8px;flex:1">
          <label>Foto (imagem limpa, sem preço escrito)<input id="pFoto" type="file" accept="image/jpeg,image/png,image/webp"></label>
          <label>ou caminho do arquivo<input id="pFotoUrl" value="${/^data:/.test(e.p.foto) ? '' : esc(e.p.foto)}" placeholder="fotos/nome-do-arquivo.jpg"></label>
          ${e.p.foto ? '<button type="button" id="pSemFoto">Remover foto</button>' : ''}
        </div>
      </div>
      <label class="chk"><input type="checkbox" id="pDisp" ${e.p.disponivel !== false ? 'checked' : ''}>Disponível para venda</label>
      <label class="chk"><input type="checkbox" id="pDest" ${e.p.destaque ? 'checked' : ''}>Destaque na página inicial</label>
      <label class="larga">Para conferir (só aparece no painel)<textarea id="pConf" rows="2" placeholder="Anotações internas. Apague quando estiver conferido.">${esc(e.p.conferir)}</textarea></label>
      <div class="larga linha"><button class="gold" type="submit">Salvar produto</button><button type="button" id="pCancelar">Cancelar</button></div>
    </form>` : ''}
    <div class="linha" style="margin-bottom:12px">
      <button class="gold" id="novo">Novo produto</button>
      <input id="aBusca" type="search" placeholder="Buscar por nome ou código" value="${esc(busca)}" style="flex:1;min-width:180px;width:auto">
      <select id="aCat" style="width:auto"><option value="">Todas as categorias</option>${cats.map(c => `<option value="${esc(c.id)}" ${c.id === filtroCat ? 'selected' : ''}>${esc(c.nome)} (${st.produtos.filter(p => p.categoria === c.id).length})</option>`).join('')}</select>
      <select id="aEstado" style="width:auto">${[['', 'Todos'], ['conferir', 'Para conferir'], ['semfoto', 'Sem foto'], ['indisp', 'Indisponíveis']].map(([v, n]) => `<option value="${v}" ${v === filtroEstado ? 'selected' : ''}>${n}</option>`).join('')}</select>
    </div>
    ${lista.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Foto</th><th>Produto</th><th>Preço</th><th>Disponível</th><th></th></tr></thead><tbody>
      ${lista.map(p => `<tr data-id="${esc(p.id)}">
        <td>${D.fotoSegura(p.foto) ? `<img src="${esc(p.foto)}" alt="" loading="lazy">` : '<span class="small">sem foto</span>'}</td>
        <td><b>${esc(p.nome)}</b><div class="small">${esc(nomeCat(p.categoria))}${p.codigo_pdv ? ' · ' + esc(p.codigo_pdv) : ''}${p.estoque != null && p.estoque !== '' ? ' · estoque ' + esc(p.estoque) : ''}</div>${p.conferir ? `<div class="small" style="color:var(--orange)">Conferir: ${esc(p.conferir)}</div>` : ''}</td>
        <td>${brl(D.num(p.preco))}${D.num(p.preco_promocional) ? `<div class="small">oferta ${brl(D.num(p.preco_promocional))}</div>` : ''}</td>
        <td><label class="chk"><input type="checkbox" data-disp ${p.disponivel !== false ? 'checked' : ''} aria-label="Disponível"></label></td>
        <td><div class="linha"><button data-ed>Editar</button><button data-dup>Duplicar</button><button data-del>Excluir</button></div></td>
      </tr>`).join('')}</tbody></table></div>`
    : `<div class="vazio"><b>${st.produtos.length ? 'Nenhum produto com esse filtro' : 'Nenhum produto cadastrado'}</b>${st.produtos.length ? '' : 'Use “Novo produto” ou importe um CSV/JSON na aba “Importar e exportar”.'}</div>`}`;

  if (e) {
    $('fProd').addEventListener('submit', ev => { ev.preventDefault(); salvarProduto(); });
    $('pCancelar').onclick = () => { editando = null; tela(); };
    $('pSemFoto')?.addEventListener('click', () => { lerForm(); e.p.foto = ''; telaProdutos(); });
    $('pFoto').addEventListener('change', async ev => {
      const file = ev.target.files[0]; if (!file) return;
      try {
        lerForm(); msg('Preparando foto…');
        const blob = await reduzir(file);
        if (assets) { const r = await assets.upload(blob); e.p.foto = '/_blob/' + r.id; }
        else e.p.foto = await new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(blob); });
        msg('Foto pronta. Salve o produto para gravar.'); telaProdutos();
      } catch (err) { msg(err?.message ? 'Não foi possível enviar a foto: ' + err.message : 'Não foi possível ler essa imagem.'); }
    });
    $('pNome').focus();
  }
  $('novo').onclick = () => { editando = {novo: true, p: vazio()}; telaProdutos(); scrollTo(0, 0); };
  $('aBusca').oninput = ev => { busca = ev.target.value; const pos = ev.target.selectionStart; telaProdutos(); const b = $('aBusca'); b.focus(); b.setSelectionRange(pos, pos); };
  $('aCat').onchange = ev => { filtroCat = ev.target.value; telaProdutos(); };
  $('aEstado').onchange = ev => { filtroEstado = ev.target.value; telaProdutos(); };
}

function lerForm() {
  const p = editando.p;
  Object.assign(p, {nome: $('pNome').value.trim(), categoria: $('pCat').value, codigo_pdv: $('pCod').value.trim(), preco: $('pPreco').value.trim(), preco_promocional: $('pPromo').value.trim(), volume: $('pVol').value.trim(), estoque: $('pEst').value.trim(), ordem: $('pOrdem').value.trim(), descricao: $('pDesc').value.trim(), disponivel: $('pDisp').checked, destaque: $('pDest').checked, conferir: $('pConf').value.trim()});
  const url = $('pFotoUrl').value.trim();
  if (url && url !== p.foto) p.foto = url;
}

function limpar(p, idAntigo) {
  const preco = D.num(p.preco), promo = p.preco_promocional === '' || p.preco_promocional == null ? null : D.num(p.preco_promocional);
  return {
    id: idAntigo || p.id || slug(p.codigo_pdv || p.nome) || 'p' + Date.now(),
    codigo_pdv: String(p.codigo_pdv || ''), nome: String(p.nome), descricao: String(p.descricao || ''), categoria: String(p.categoria || ''),
    preco: +preco.toFixed(2), preco_promocional: promo != null ? +promo.toFixed(2) : null, volume: String(p.volume || ''),
    itens_combo: Array.isArray(p.itens_combo) ? p.itens_combo : [],
    estoque: p.estoque === '' || p.estoque == null ? null : Math.max(0, Math.floor(D.num(p.estoque) || 0)),
    disponivel: p.disponivel !== false, destaque: !!p.destaque, ordem: p.ordem === '' || p.ordem == null ? null : D.num(p.ordem),
    foto: p.foto || '', conferir: String(p.conferir || ''),
    ...(p.origem ? {origem: p.origem} : {}), ...(p.nome_ifood ? {nome_ifood: p.nome_ifood} : {}), ...(p.categoria_ifood ? {categoria_ifood: p.categoria_ifood} : {}),
    atualizado_em: new Date().toISOString()
  };
}

async function salvarProduto() {
  lerForm();
  const p = editando.p, preco = D.num(p.preco), promo = D.num(p.preco_promocional);
  if (!p.nome) return msg('Informe o nome do produto.');
  if (!preco || preco <= 0) return msg('Informe um preço válido (ex.: 12,90).');
  if (p.preco_promocional !== '' && p.preco_promocional != null && (promo == null || promo >= preco)) return msg('O preço promocional precisa ser menor que o preço normal.');
  if (p.foto && !D.fotoSegura(p.foto)) return msg('Caminho de foto inválido. Use fotos/nome-do-arquivo.jpg ou envie a imagem.');
  const doc = limpar(p, editando.novo ? '' : p.id);
  if (editando.novo) while (st.produtos.some(x => x.id === doc.id)) doc.id += '-2';
  if (await aplicar({produtos: {[doc.id]: doc}})) { editando = null; tela(); msg(`“${doc.nome}” salvo${modo === 'banco' ? ' e publicado' : ' no rascunho'}.`); }
}

function reduzir(file) {
  return new Promise((ok, falha) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const W = 800, H = 1000, c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d');
      // mesmo padrão das fotos importadas: 4:5, produto inteiro, fundo da própria foto desfocado
      const kf = Math.max(W / img.width, H / img.height);
      x.filter = 'blur(24px) brightness(.7)'; x.drawImage(img, (W - img.width * kf) / 2, (H - img.height * kf) / 2, img.width * kf, img.height * kf);
      x.filter = 'none';
      const k = Math.min(W / img.width, H / img.height);
      x.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? ok(b) : falha(), 'image/jpeg', 0.8);
    };
    img.onerror = () => { URL.revokeObjectURL(url); falha(); };
    img.src = url;
  });
}

/* ---------- configurações ---------- */
function telaConfig() {
  const c = clone(st.config), e = c.entrega || (c.entrega = {}), l = c.loja || (c.loja = {}), w = c.whatsapp || (c.whatsapp = {});
  e.taxas = e.taxas || [];
  const desenhar = () => {
    $('admCorpo').innerHTML = `
    <form class="form" id="fCfg">
      <h2 class="larga" style="font-size:22px">Contato</h2>
      <label>Número do WhatsApp da loja<input id="cZap" inputmode="tel" value="${esc(w.numero)}" placeholder="55 54 9XXXX-XXXX"><span class="small">Com DDI 55 e DDD. Sem número, o pedido é copiado e abre o link do WhatsApp.</span></label>
      <label>Link alternativo do WhatsApp<input id="cZapAlt" value="${esc(w.link_alternativo)}"></label>
      <label class="larga">Endereço<input id="cEnd" value="${esc(l.endereco)}"></label>
      <label class="larga">Horários de funcionamento<textarea id="cHor" rows="3" placeholder="Seg a sex: …&#10;Sáb e dom: …">${esc(l.horarios)}</textarea></label>
      <h2 class="larga" style="font-size:22px;margin-top:8px">Entrega e retirada</h2>
      <label class="chk"><input type="checkbox" id="cRet" ${e.retirada !== false ? 'checked' : ''}>Aceitar retirada na loja</label>
      <label class="chk"><input type="checkbox" id="cEnt" ${e.entrega !== false ? 'checked' : ''}>Aceitar entrega</label>
      <div class="larga"><b>Taxas de entrega por região</b><p class="small" style="margin:4px 0 8px">Sem regiões cadastradas, a loja mostra “taxa a combinar” e você confirma pelo WhatsApp.</p>
        <div id="cTaxas" style="display:grid;gap:8px">${e.taxas.map((t, i) => `<div class="linha" data-t="${i}"><input data-tn value="${esc(t.nome)}" placeholder="Região ou bairro" style="flex:2;width:auto"><input data-tv inputmode="decimal" value="${esc(virgula(t.valor))}" placeholder="Taxa R$" style="flex:1;width:auto"><button type="button" data-trm>Remover</button></div>`).join('')}</div>
        <button type="button" id="cAddTaxa" style="margin-top:8px">Adicionar região</button></div>
      <label>Pedido mínimo (R$)<input id="cMin" inputmode="decimal" value="${esc(virgula(e.pedido_minimo || ''))}" placeholder="Vazio = sem mínimo"></label>
      <label>Entrega grátis acima de (R$)<input id="cGratis" inputmode="decimal" value="${esc(virgula(e.frete_gratis_acima || ''))}" placeholder="Vazio = não oferecer"></label>
      <label class="larga">Aviso sobre a entrega<input id="cObsEnt" value="${esc(e.observacao)}" placeholder="Ex.: entregas até 23h"></label>
      <h2 class="larga" style="font-size:22px;margin-top:8px">Formas de pagamento</h2>
      <label class="larga">Uma por linha<textarea id="cPags" rows="4">${esc((c.pagamentos || []).join('\n'))}</textarea></label>
      <h2 class="larga" style="font-size:22px;margin-top:8px">Categorias</h2>
      <label class="larga">Uma por linha, na ordem da loja, no formato <code>id | Nome</code><textarea id="cCats" rows="8">${esc((c.categorias || []).map(k => k.id + ' | ' + k.nome).join('\n'))}</textarea></label>
      <div class="larga linha"><button class="gold" type="submit">Salvar configurações</button></div>
    </form>`;
    $('cAddTaxa').onclick = () => { ler(); e.taxas.push({nome: '', valor: ''}); desenhar(); };
    $('cTaxas').onclick = ev => { const b = ev.target.closest('[data-trm]'); if (!b) return; ler(); e.taxas.splice(+b.closest('[data-t]').dataset.t, 1); desenhar(); };
    $('fCfg').onsubmit = async ev => {
      ev.preventDefault(); ler();
      if (w.numero && (w.numero.length < 12 || w.numero.length > 13)) return msg('O número do WhatsApp deve ter DDI 55 + DDD + número (12 ou 13 dígitos).');
      if (!e.retirada && !e.entrega) return msg('Ative pelo menos retirada ou entrega.');
      if (!c.pagamentos.length) return msg('Informe pelo menos uma forma de pagamento.');
      if (!c.categorias.length) return msg('Informe pelo menos uma categoria.');
      e.taxas = e.taxas.filter(t => t.nome);
      if (await aplicar({config: clone(c)})) { tela(); msg('Configurações salvas.'); }
    };
  };
  const ler = () => {
    w.numero = $('cZap').value.replace(/\D/g, ''); w.link_alternativo = $('cZapAlt').value.trim();
    l.endereco = $('cEnd').value.trim(); l.horarios = $('cHor').value.trim();
    e.retirada = $('cRet').checked; e.entrega = $('cEnt').checked;
    e.taxas = [...document.querySelectorAll('[data-t]')].map(r => ({nome: r.querySelector('[data-tn]').value.trim(), valor: D.num(r.querySelector('[data-tv]').value) ?? 0}));
    e.pedido_minimo = D.num($('cMin').value) || 0; e.frete_gratis_acima = D.num($('cGratis').value) || 0; e.observacao = $('cObsEnt').value.trim();
    c.pagamentos = $('cPags').value.split('\n').map(s => s.trim()).filter(Boolean);
    c.categorias = $('cCats').value.split('\n').map(s => s.split('|')).filter(x => x[0].trim()).map(([id, nome]) => ({id: slug(id), nome: (nome || id).trim()}));
  };
  desenhar();
}

/* ---------- importar / exportar ---------- */
function arquivos() {
  const campos = ['id', 'codigo_pdv', 'nome', 'categoria', 'preco', 'preco_promocional', 'volume', 'estoque', 'disponivel', 'destaque', 'descricao', 'foto', 'conferir'];
  const cel = v => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return {
    'produtos.json': JSON.stringify({versao: 1, atualizado_em: new Date().toISOString(), origem: 'painel', produtos: st.produtos}, null, 1),
    'config.json': JSON.stringify(st.config, null, 2),
    'produtos.csv': '﻿' + [campos.join(';'), ...st.produtos.map(p => campos.map(k => cel(k.startsWith('preco') && p[k] != null ? String(p[k]).replace('.', ',') : p[k])).join(';'))].join('\n')
  };
}

function telaPublicar() {
  const a = arquivos();
  const kb = s => Math.max(1, Math.round(new Blob([s]).size / 1024)) + ' KB';
  $('admCorpo').innerHTML = `
    <div class="info">
      <div><h3>Importar catálogo (CSV ou JSON)</h3>
        <p style="margin:0 0 10px">Aceita a planilha do iFood (<code>categoria;item;preco</code>), exportações do PDV e o <code>produtos.json</code> da loja. Colunas reconhecidas: código/EAN, nome/item/produto, descrição, categoria/grupo, preço, promoção, volume, estoque, disponível, imagem.</p>
        <input type="file" id="imp" accept=".csv,.json,.txt,text/csv,application/json">
        <label class="chk" style="margin-top:10px"><input type="checkbox" id="impPreco" checked>Atualizar o preço de produtos que já existem</label>
        <label class="chk"><input type="checkbox" id="impNovos" checked>Cadastrar produtos novos</label>
        <p class="small" style="margin:8px 0 0">Produtos já cadastrados são reconhecidos pelo código do PDV ou pelo nome. Fotos, descrições e destaques existentes são mantidos.</p>
        <div id="impPrev"></div></div>
      <div><h3>Exportar</h3><p style="margin:0 0 10px">Backup e arquivos para hospedagem própria ou para o PDV.</p>
        <div style="display:grid;gap:8px">${Object.keys(a).map(n => `<div class="linha"><b style="flex:1">${n}</b><span class="small">${kb(a[n])}</span><button data-baixar="${n}">Baixar</button><button data-copiar="${n}">Copiar</button></div>`).join('')}</div></div>
      ${modo === 'rascunho' ? `<div><h3>Descartar rascunho</h3><p style="margin:0 0 10px">Volta para os arquivos publicados. Alterações não exportadas se perdem.</p><button id="descartar">Descartar rascunho</button></div>` : `<div><h3>Recarregar catálogo publicado</h3><p style="margin:0 0 10px">Regrava no banco os ${st.publicados?.produtos.length || 0} produtos do arquivo publicado, substituindo os de mesmo id. Produtos criados no painel são mantidos.</p><button id="admSemear2">Regravar do arquivo</button></div>`}
    </div>`;
  $('admCorpo').onclick = async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    const arq = arquivos();
    if (b.dataset.copiar) {
      try { await navigator.clipboard.writeText(arq[b.dataset.copiar]); msg(b.dataset.copiar + ' copiado.'); } catch (e) { msg('O navegador não permitiu copiar.'); }
    } else if (b.dataset.baixar) {
      const nome = b.dataset.baixar;
      try { const dl = window.claude?.use ? await window.claude.use('downloads') : null; if (dl) { await dl.save({filename: nome, data: arq[nome]}); return; } } catch (e) {}
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([arq[nome]], {type: nome.endsWith('csv') ? 'text/csv' : 'application/json'})); link.download = nome;
      document.body.appendChild(link); link.click(); link.remove();
    } else if (b.id === 'descartar') {
      D.apagarRascunho(); desfazer.length = 0; usarRascunho(await arquivosPublicados()); msg('Rascunho descartado.');
    } else if (b.id === 'admSemear2') semear();
    else if (b.id === 'impConfirmar') confirmarImportacao();
    else if (b.id === 'impCancelar') { pendente = null; $('impPrev').innerHTML = ''; }
  };
  $('imp').onchange = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    try {
      const txt = await f.text();
      const brutos = /\.json$/i.test(f.name) || /^\s*[[{]/.test(txt) ? (j => Array.isArray(j) ? j : j.produtos || [])(JSON.parse(txt)) : lerCSV(txt);
      if (!brutos.length) return msg('Nenhum produto encontrado no arquivo.');
      prever(brutos, f.name);
    } catch (e) { msg('Não foi possível ler o arquivo: ' + e.message); }
  };
}

// nomes de categoria usados no iFood e em planilhas comuns
const SINONIMOS = {kit: 'combos', kits: 'combos', combo: 'combos', whisky: 'whiskies', whiskys: 'whiskies', vinho: 'vinhos', seda: 'narguile', diversos: 'conveniencia', 'refrigerantes-sucos-agua': 'refrigerantes', refrigerante: 'refrigerantes', cerveja: 'cervejas', vodka: 'vodkas', energetico: 'energeticos', espumante: 'espumantes', doce: 'doces', aguas: 'agua'};
function categoriaDe(nomeCat, item, novas) {
  const cats = st.config.categorias || [];
  const s = slug(nomeCat || '');
  if (!s) return '';
  if (s === 'destilados' && /\bvodka\b/i.test(item)) return 'vodkas';
  if (s === 'refrigerantes-sucos-agua' && /\bágua\b/i.test(item)) return 'agua';
  const alvo = SINONIMOS[s] || s;
  const achou = cats.find(c => c.id === alvo || slug(c.nome) === alvo);
  if (achou) return achou.id;
  if (!novas.some(c => c.id === s)) novas.push({id: s, nome: String(nomeCat).trim()});
  return s;
}

function lerCSV(txt) {
  txt = txt.replace(/^﻿/, '');
  const prim = txt.split('\n')[0];
  const sep = (prim.match(/;/g) || []).length >= (prim.match(/,/g) || []).length ? ';' : ',';
  const linhas = []; let campo = '', linha = [], aspas = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (aspas) { if (ch === '"' && txt[i + 1] === '"') { campo += '"'; i++; } else if (ch === '"') aspas = false; else campo += ch; }
    else if (ch === '"') aspas = true;
    else if (ch === sep) { linha.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; linha.push(campo); linhas.push(linha); linha = []; campo = ''; }
    else campo += ch;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  const cab = linhas.shift().map(h => slug(h));
  const col = (...nomes) => { for (const n of nomes) { const i = cab.findIndex(h => h === n); if (i >= 0) return i; } for (const n of nomes) { const i = cab.findIndex(h => h.includes(n)); if (i >= 0) return i; } return -1; };
  const m = {id: col('id'), cod: col('codigo-pdv', 'codigo', 'cod', 'sku', 'ean', 'barras'), nome: col('nome', 'item', 'produto'), desc: col('descricao', 'detalhe'), cat: col('categoria', 'grupo', 'secao'), preco: col('preco', 'valor', 'venda'), promo: col('preco-promocional', 'promo', 'oferta'), vol: col('volume'), est: col('estoque', 'saldo', 'qtd'), disp: col('disponivel', 'ativo'), foto: col('foto', 'imagem'), dest: col('destaque')};
  if (m.nome < 0 || m.preco < 0) throw new Error('a planilha precisa das colunas nome (ou item) e preço');
  if (m.promo === m.preco) m.promo = -1;
  const v = (r, i) => i >= 0 ? (r[i] || '').trim() : '';
  return linhas.filter(r => r.some(x => x.trim())).map(r => ({
    id: v(r, m.id), codigo_pdv: v(r, m.cod), nome: v(r, m.nome), descricao: v(r, m.desc), categoria_origem: v(r, m.cat),
    preco: D.num(v(r, m.preco)), preco_promocional: D.num(v(r, m.promo)), volume: v(r, m.vol),
    estoque: v(r, m.est) === '' ? null : D.num(v(r, m.est)),
    disponivel: m.disp >= 0 ? !/^(n|nao|não|false|0|inativo)$/i.test(v(r, m.disp)) : undefined,
    destaque: m.dest >= 0 ? /^(s|sim|true|1)$/i.test(v(r, m.dest)) : undefined,
    foto: (f => !f ? '' : /^(fotos\/|\/_blob\/|https:\/\/)/.test(f) ? f : 'fotos/' + f)(v(r, m.foto))
  }));
}

let pendente = null;
function prever(brutos, nomeArq) {
  const novas = [], porId = new Map(st.produtos.map(p => [p.id, p])), porCod = new Map(), porNome = new Map();
  st.produtos.forEach(p => { if (p.codigo_pdv) porCod.set(p.codigo_pdv, p); porNome.set(slug(p.nome), p); (p.nome_ifood ? [p.nome_ifood] : []).forEach(n => porNome.set(slug(n), p)); });
  const vistos = new Set(), mud = {}, rel = {novos: 0, atualizados: 0, iguais: 0, duplicados: [], divergentes: [], invalidos: 0, novasCats: novas};
  const atualizarPreco = $('impPreco').checked, criarNovos = $('impNovos').checked;
  brutos.forEach(b => {
    const nome = String(b.nome || '').trim(), preco = D.num(b.preco);
    if (!nome || !preco || preco <= 0) { rel.invalidos++; return; }
    const chave = b.codigo_pdv || slug(nome);
    if (vistos.has(chave)) { rel.duplicados.push(nome); return; }
    vistos.add(chave);
    const cat = b.categoria && !b.categoria_origem ? b.categoria : categoriaDe(b.categoria_origem || b.categoria, nome, novas);
    const ex = (b.id && porId.get(b.id)) || (b.codigo_pdv && porCod.get(String(b.codigo_pdv))) || porNome.get(slug(nome));
    if (ex) {
      const d = clone(ex); let mudou = false;
      if (atualizarPreco && Math.abs(preco - D.num(ex.preco)) > 0.001) { rel.divergentes.push({nome: ex.nome, antes: D.num(ex.preco), depois: preco}); d.preco = +preco.toFixed(2); mudou = true; }
      if (b.estoque != null && b.estoque !== ex.estoque) { d.estoque = b.estoque; mudou = true; }
      if (b.disponivel !== undefined && b.disponivel !== (ex.disponivel !== false)) { d.disponivel = b.disponivel; mudou = true; }
      if (b.codigo_pdv && !ex.codigo_pdv) { d.codigo_pdv = String(b.codigo_pdv); mudou = true; }
      if (b.descricao && !ex.descricao) { d.descricao = b.descricao; mudou = true; }
      if (b.foto && !ex.foto && D.fotoSegura(b.foto)) { d.foto = b.foto; mudou = true; }
      if (mudou) { d.atualizado_em = new Date().toISOString(); mud[ex.id] = d; rel.atualizados++; } else rel.iguais++;
    } else if (criarNovos) {
      let id = b.id || slug(b.codigo_pdv || nome) || 'p' + Date.now();
      while (porId.has(id) || mud[id]) id += '-2';
      mud[id] = limpar({...b, nome, preco, categoria: cat, preco_promocional: D.num(b.preco_promocional) && D.num(b.preco_promocional) < preco ? b.preco_promocional : null, foto: D.fotoSegura(b.foto) || '', conferir: b.conferir || (cat ? '' : 'Sem categoria no arquivo importado.')}, id);
      rel.novos++;
    }
  });
  pendente = {mud, rel, novas};
  $('impPrev').innerHTML = `<div class="totais" style="margin-top:12px">
    <b>${esc(nomeArq)}: ${brutos.length} linhas</b>
    <div><span>Novos</span><b>${rel.novos}</b></div><div><span>Atualizados</span><b>${rel.atualizados}</b></div><div><span>Sem mudança</span><b>${rel.iguais}</b></div>
    ${rel.duplicados.length ? `<div><span>Duplicados no arquivo (ignorados)</span><b>${rel.duplicados.length}</b></div>` : ''}
    ${rel.invalidos ? `<div><span>Sem nome ou preço (ignorados)</span><b>${rel.invalidos}</b></div>` : ''}
    ${novas.length ? `<p class="small" style="margin:4px 0">Categorias novas: ${novas.map(c => esc(c.nome)).join(', ')}</p>` : ''}
    ${rel.divergentes.length ? `<p class="small" style="margin:4px 0">Preços que mudam: ${rel.divergentes.slice(0, 12).map(d => `${esc(d.nome)} (${brl(d.antes)} → ${brl(d.depois)})`).join('; ')}${rel.divergentes.length > 12 ? '…' : ''}</p>` : ''}
    <div class="linha" style="margin-top:6px"><button class="gold" id="impConfirmar" ${Object.keys(rel).length && (rel.novos + rel.atualizados) ? '' : 'disabled'}>Importar ${rel.novos + rel.atualizados} produto(s)</button><button id="impCancelar">Cancelar</button></div></div>`;
}

async function confirmarImportacao() {
  if (!pendente) return;
  const {mud, rel, novas} = pendente;
  const muda = {produtos: mud};
  if (novas.length) muda.config = {...clone(st.config), categorias: [...(st.config.categorias || []), ...novas]};
  if (await aplicar(muda, {rotulo: 'Importando'})) {
    pendente = null; aba = 'produtos'; tela();
    msg(`Importação concluída: ${rel.novos} novo(s), ${rel.atualizados} atualizado(s)${rel.divergentes.length ? `, ${rel.divergentes.length} preço(s) alterado(s)` : ''}.`);
  }
}

async function semear() {
  const pub = st.publicados || await arquivosPublicados();
  const mud = {}; pub.produtos.forEach(p => { mud[p.id] = clone(p); });
  const cfgAtual = modo === 'banco' && !bancoVazio ? null : pub.config;
  if (await aplicar({produtos: mud, ...(cfgAtual ? {config: clone(cfgAtual)} : {})}, {rotulo: 'Gravando catálogo'})) { bancoVazio = false; tela(); msg(`${pub.produtos.length} produtos gravados no banco.`); }
}

/* ---------- eventos gerais ---------- */
root.addEventListener('click', async ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.aba) { aba = b.dataset.aba; editando = null; ultimaMsg = ''; tela(); return; }
  if (b.id === 'admSemear') return semear();
  if (b.id === 'admDesfazer' && desfazer.length) {
    const inv = desfazer.pop();
    if (await aplicar(inv, {registrar: false})) { editando = null; tela(); msg('Alteração desfeita.'); } else desfazer.push(inv);
    return;
  }
  const tr = b.closest('tr[data-id]'); if (!tr) return;
  const p = st.produtos.find(x => x.id === tr.dataset.id); if (!p) return;
  if (b.hasAttribute('data-ed')) { editando = {novo: false, p: clone(p)}; telaProdutos(); scrollTo(0, 0); }
  else if (b.hasAttribute('data-dup')) {
    let id = p.id + '-copia'; while (st.produtos.some(x => x.id === id)) id += '-2';
    if (await aplicar({produtos: {[id]: {...clone(p), id, nome: p.nome + ' (cópia)', codigo_pdv: '', destaque: false}}})) { tela(); msg('Cópia criada.'); }
  } else if (b.hasAttribute('data-del')) {
    if (await aplicar({produtos: {[p.id]: null}})) { tela(); msg(`“${p.nome}” excluído. Use Desfazer se foi engano.`); }
  }
});
root.addEventListener('change', async ev => {
  if (!ev.target.hasAttribute('data-disp')) return;
  const p = st.produtos.find(x => x.id === ev.target.closest('tr').dataset.id); if (!p) return;
  const d = {...clone(p), disponivel: ev.target.checked, atualizado_em: new Date().toISOString()};
  if (await aplicar({produtos: {[p.id]: d}})) msg(`${p.nome}: ${ev.target.checked ? 'disponível' : 'indisponível'}.`); else ev.target.checked = !ev.target.checked;
});

iniciar().catch(() => { root.innerHTML = '<div class="wrap adm"><p class="erro">Não foi possível carregar o painel.</p></div>'; });
}
