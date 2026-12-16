/* Operações do painel no banco do PDV. São cópias fiéis das transações do PDV (src/store.js),
 * para passar nas mesmas regras do Firestore. As dependências do Firebase são injetadas,
 * assim o mesmo código roda no navegador e nos testes com o emulador. */
import { nextLine, customLine } from '../pdv/domain.js';
import { stockAfterSale, stockQuantity } from '../pdv/inventory.js';
import { doubleDoseFor } from '../pdv/double-dose.js';

export function criarPdv({ fs, db, uid, online = () => globalThis.navigator?.onLine !== false }) {
  const ref = (c, id) => fs.doc(db, c, id);
  const stamp = () => ({ updatedAt: fs.serverTimestamp(), updatedBy: uid() });
  const exigirOnline = () => { if (!online()) throw Error('Sem conexão; nada foi gravado.'); };
  const novoId = () => crypto.randomUUID();

  /* ---------- produtos (saveProduct do PDV, sem mexer no código de barras) ---------- */
  const CAMPOS = ['name', 'price', 'category', 'active', 'variablePrice', 'description', 'photoPath', 'photoData', 'photoRemoved', 'brand', 'volume', 'measure', 'minStock', 'quantity', 'complements', 'source', 'reviewNote', 'priceOptions', 'blockedReason', 'showOnPdv', 'showOnSite'];
  async function salvarProduto(p, { criando = false, esperado } = {}) {
    exigirOnline();
    const productRef = ref('products', p.id);
    await fs.runTransaction(db, async tx => {
      const existing = await tx.get(productRef), previous = existing.data();
      if (criando && existing.exists()) throw Error('Já existe um produto com esse código.');
      if (!criando && !existing.exists()) throw Error('Produto não encontrado.');
      // Edição simultânea: se outra tela (PDV ou painel) salvou depois que este formulário abriu, não sobrescreve.
      if (esperado != null && previous?.updatedAt?.toMillis?.() !== esperado)
        throw Error('Este produto foi alterado em outra tela enquanto você editava. Feche e abra de novo para ver a versão atual.');
      // Código de barras: mesma reserva única do PDV (barcodeClaims).
      const barcode = p.barcode === undefined ? (previous?.barcode ?? '') : String(p.barcode ?? '').trim();
      if (barcode && !/^[A-Za-z0-9._-]{1,80}$/.test(barcode)) throw Error('Código de barras inválido. Use até 80 caracteres, sem espaços.');
      const antigo = previous?.barcode || '', mudou = antigo !== barcode;
      const claimRef = mudou && barcode ? ref('barcodeClaims', 'b-' + barcode) : null;
      const antigoRef = mudou && /^[A-Za-z0-9._-]{1,80}$/.test(antigo) ? ref('barcodeClaims', 'b-' + antigo) : null;
      const claim = claimRef ? await tx.get(claimRef) : null, claimAntigo = antigoRef ? await tx.get(antigoRef) : null;
      if (claim?.exists() && claim.data().productId !== p.id) throw Error('Esse código de barras já pertence a outro produto.');
      const value = {};
      for (const k of CAMPOS) if (p[k] !== undefined) value[k] = p[k];
      if (Object.hasOwn(p, 'photoData')) {
        if (p.photoData && !(typeof p.photoData === 'string' && p.photoData.length <= 160000 && /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(p.photoData))) throw Error('Foto inválida.');
        value.photoRemoved = !p.photoData;
        if (!p.photoData) value.photoPath = '';
      }
      const draft = { ...previous, ...value };
      if (!previous) Object.assign(value, { active: p.active ?? true, variablePrice: p.variablePrice ?? false });
      if (draft.category === 'Combos' && !draft.blockedReason) value.blockedReason = 'Vínculo dos componentes do kit ainda pendente.';
      if (!previous && p.stock != null) value.stock = stockQuantity(p.stock);
      value.barcode = barcode;
      if (claimAntigo?.data()?.productId === p.id) tx.delete(antigoRef);
      if (claimRef && !claim?.exists()) tx.set(claimRef, { productId: p.id, barcode, ...stamp() });
      Object.assign(value, stamp());
      if (previous) tx.update(productRef, value); else tx.set(productRef, value);
      tx.set(ref('audit', novoId()), { entity: 'products', entityId: p.id, value: { ...previous, ...value }, actor: uid(), at: fs.serverTimestamp() });
    });
  }

  async function salvarCategoria(nome) {
    exigirOnline();
    const key = String(nome || '').trim();
    if (!key || key.length > 80) throw Error('Nome de categoria inválido.');
    const id = encodeURIComponent(key), value = { key, label: key, active: true, ...stamp() };
    const b = fs.writeBatch(db);
    b.set(ref('catalogCategories', id), value);
    b.set(ref('audit', novoId()), { entity: 'catalogCategories', entityId: id, value, actor: uid(), at: fs.serverTimestamp() });
    await b.commit();
  }

  /* ---------- estoque (initializeStock / adjustStockBalance / addStock do PDV) ---------- */
  async function iniciarEstoque(productId, quantidade) {
    exigirOnline();
    quantidade = stockQuantity(quantidade);
    await fs.runTransaction(db, async tx => {
      const productRef = ref('products', productId), s = await tx.get(productRef);
      if (!s.exists()) throw Error('Produto não encontrado');
      if (s.data().stock != null) throw Error('Estoque já cadastrado. Use ajuste ou entrada.');
      const value = { ...s.data(), stock: quantidade, ...stamp() };
      tx.update(productRef, value);
      tx.set(ref('audit', novoId()), { entity: 'products', entityId: productId, value, actor: uid(), at: fs.serverTimestamp() });
    });
  }
  async function ajustarEstoque(productId, depois, esperado, motivo) {
    exigirOnline();
    depois = stockQuantity(depois);
    motivo = String(motivo ?? '').trim();
    if (!motivo || motivo.length > 160) throw Error('Informe um motivo válido.');
    const movementId = novoId();
    return fs.runTransaction(db, async tx => {
      const productRef = ref('products', productId), s = await tx.get(productRef);
      if (!s.exists()) throw Error('Produto não encontrado.');
      const before = s.data().stock ?? null;
      if (before !== esperado) throw Error('O saldo mudou. Abra o produto de novo.');
      if (before === depois) throw Error('O saldo já é esse.');
      tx.update(productRef, { stock: depois, stockEntry: movementId, ...stamp() });
      tx.set(ref('stockMovements', movementId), { productId, before, after: depois, quantity: depois - (before ?? 0), reason: motivo, type: 'adjustment', actor: uid(), at: fs.serverTimestamp() });
      return depois;
    });
  }
  async function entradaEstoque(productId, quantidade, esperado) {
    exigirOnline();
    quantidade = stockQuantity(quantidade);
    if (!quantidade) throw Error('Informe uma quantidade maior que zero');
    const movementId = novoId();
    return fs.runTransaction(db, async tx => {
      const productRef = ref('products', productId), s = await tx.get(productRef);
      if (!s.exists()) throw Error('Produto não encontrado');
      const before = s.data().stock;
      if (before == null) throw Error('Cadastre o estoque inicial antes de registrar entradas');
      if (esperado !== undefined && before !== esperado) throw Error('O saldo mudou. Confira de novo.');
      const after = stockQuantity(before + quantidade);
      tx.update(productRef, { stock: after, stockEntry: movementId, ...stamp() });
      tx.set(ref('stockMovements', movementId), { productId, quantity: quantidade, before, after, type: 'entry', actor: uid(), at: fs.serverTimestamp() });
      return after;
    });
  }

  /* Cria (ou atualiza) a variante "dose dupla" de um copão. */
  async function salvarDoseDupla(base, todos, preco) {
    const existente = doubleDoseFor(base, todos);
    if (existente) return salvarProduto({ id: existente.id, price: preco, active: true });
    return salvarProduto({ id: `${base.id}-dose-dupla`.slice(0, 120), name: `${base.name} dose dupla`, category: 'Copão', price: preco, active: true,
      description: base.description || '', photoPath: base.photoPath || '', volume: base.volume || '' }, { criando: true });
  }

  /* ---------- comanda no PDV a partir de um pedido do site (execute() do PDV) ---------- */
  async function executar(op) {
    if (op.uid !== uid()) throw Error('Operação pertence a outro usuário');
    return fs.runTransaction(db, async tx => {
      const receipt = ref('operations', op.id), done = await tx.get(receipt);
      if (done.exists()) return done.data();
      const orderRef = ref('orders', op.orderId), orderSnap = await tx.get(orderRef), order = orderSnap.data();
      let action;
      if (op.type === 'open') {
        if (orderSnap.exists()) throw Error('Comanda já existe');
        const sequenceRef = ref('orderSequences', 'main'), sequence = await tx.get(sequenceRef);
        const number = (sequence.data()?.lastNumber ?? 0) + 1;
        tx.set(sequenceRef, { lastNumber: number, lastOrderId: op.orderId, lastOperation: op.id, ...stamp() });
        action = { number, name: op.name, status: 'open', items: {}, total: 0, settleLater: false, quickSale: false, version: 0, createdAt: fs.serverTimestamp(), createdBy: uid(), ...stamp() };
      } else {
        if (!order || order.status !== 'open') throw Error('Comanda encerrada; operação não aplicada');
        const cs = await tx.get(ref('control', 'cash'));
        if (!cs.data()?.activeId) throw Error('Caixa fechado no PDV. Abra o caixa e tente de novo.');
        if (op.type === 'item') {
          const ps = await tx.get(ref('products', op.productId));
          if (!ps.exists() || !ps.data().active) throw Error('Produto indisponível no PDV');
          const product = { id: op.productId, ...ps.data() };
          if (product.blockedReason) throw Error(product.blockedReason);
          const remaining = stockAfterSale(product.stock, op.delta);
          action = { ...nextLine(order, product, op.delta), version: order.version + 1, lastProduct: op.productId, lastDelta: op.delta, ...stamp() };
          if (remaining !== null) tx.update(ref('products', op.productId), { stock: remaining, stockOrder: op.orderId, ...stamp() });
        } else if (op.type === 'custom') {
          action = { ...customLine(order, op.id, op.description, op.price), version: order.version + 1, ...stamp() };
        } else throw Error('Operação desconhecida');
      }
      action.lastOperation = op.id;
      if (op.type === 'open') tx.set(orderRef, action); else tx.update(orderRef, action);
      tx.set(receipt, { type: op.type, orderId: op.orderId, actor: uid(), at: fs.serverTimestamp(), version: action.version });
      return action;
    });
  }

  /* Plano de lançamento: produtos do catálogo entram como item (baixam estoque);
   * kits, packs bloqueados e a taxa entram como avulso com o valor do pedido. */
  function planoDeLancamento(pedidoId, pedido, produtos) {
    const orderId = `site-${pedidoId}`.slice(0, 120);
    const ops = [{ id: `${orderId}-abrir`, type: 'open', orderId, name: `Site ${pedido.code} · ${pedido.customer.name}`.slice(0, 80) }];
    const avisos = [];
    pedido.items.forEach((i, n) => {
      const p = produtos.find(x => x.id === i.productId);
      const usaCatalogo = p && p.active !== false && !p.blockedReason && Number.isSafeInteger(p.price) && p.price > 0;
      if (usaCatalogo) {
        if (p.price !== i.unitPrice) avisos.push(`${i.name}: preço no PDV ${(p.price / 100).toFixed(2)} (pedido ${(i.unitPrice / 100).toFixed(2)})`);
        if (p.stock != null && p.stock < i.qty) avisos.push(`${i.name}: só ${p.stock} em estoque (pedido ${i.qty})`);
        ops.push({ id: `${orderId}-i${n}`, type: 'item', orderId, productId: p.id, delta: i.qty });
      } else {
        ops.push({ id: `${orderId}-a${n}`, type: 'custom', orderId, description: `${i.qty}x ${i.name}`.slice(0, 80), price: i.unitPrice * i.qty });
      }
    });
    if (pedido.delivery?.fee > 0) {
      const km = pedido.delivery.distanceM ? ` ${(pedido.delivery.distanceM / 1000).toFixed(1).replace('.', ',')} km`
        : pedido.address?.district ? ` - ${String(pedido.address.district).slice(0, 40)}` : '';
      ops.push({ id: `${orderId}-taxa`, type: 'custom', orderId, description: `Taxa de entrega${km}${pedido.delivery.card ? ' + maquininha' : ''}`.slice(0, 80), price: pedido.delivery.fee });
    }
    return { orderId, ops, avisos };
  }

  async function lancarNoPdv(pedidoId, pedido, produtos) {
    exigirOnline();
    const cs = await fs.getDocFromServer(ref('control', 'cash'));
    if (!cs.data()?.activeId) throw Error('Caixa fechado no PDV. Abra o caixa e tente de novo.');
    const { orderId, ops } = planoDeLancamento(pedidoId, pedido, produtos);
    const jaAberta = (await fs.getDocFromServer(ref('orders', orderId))).exists();
    if (!jaAberta) {
      // Confere saldo atual antes de abrir a comanda, para não deixar comanda pela metade.
      for (const op of ops.filter(o => o.type === 'item')) {
        const s = (await fs.getDocFromServer(ref('products', op.productId))).data();
        if (s?.stock != null && s.stock < op.delta) throw Error(`Sem estoque suficiente de ${s.name}: ${s.stock} no PDV, pedido ${op.delta}.`);
      }
    }
    for (const op of ops) await executar({ ...op, uid: uid() });
    await fs.updateDoc(ref('onlineOrders', pedidoId), { status: 'accepted', statusAt: fs.serverTimestamp(), handledBy: uid(), pdvOrderId: orderId });
    return orderId;
  }

  async function mudarStatus(pedidoId, status, motivo) {
    exigirOnline();
    const v = { status, statusAt: fs.serverTimestamp(), handledBy: uid() };
    if (status === 'canceled') v.cancelReason = String(motivo || 'Cancelado pela loja').slice(0, 160);
    await fs.updateDoc(ref('onlineOrders', pedidoId), v);
  }

  return { salvarProduto, salvarCategoria, iniciarEstoque, ajustarEstoque, entradaEstoque, salvarDoseDupla, planoDeLancamento, lancarNoPdv, mudarStatus, executar };
}
