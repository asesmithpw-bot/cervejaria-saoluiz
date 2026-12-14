// Pix estático (BR Code) com valor. Base: src/pix.js do PDV (Manual de Padrões para Iniciação do Pix, BCB).
// Só gera o código de pagamento: não confirma recebimento. A loja confere o comprovante no WhatsApp.
function campo(id, valor) {
  const t = String(valor), n = new TextEncoder().encode(t).length;
  if (n < 1 || n > 99) throw Error('Campo Pix fora do limite');
  return id + String(n).padStart(2, '0') + t;
}
export function textoPix(valor, limite) {
  return String(valor ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/[^A-Z0-9 $%*+\-./:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limite);
}
export function crc16(texto) {
  let crc = 0xffff;
  for (const b of new TextEncoder().encode(texto)) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/* Converte o que o lojista digitou no painel para o formato oficial da chave. Devolve null se inválida. */
export function normalizarChavePix(tipo, valor) {
  const v = String(valor ?? '').trim(), d = v.replace(/\D/g, '');
  if (tipo === 'celular') { const n = d.startsWith('55') && d.length >= 12 ? d.slice(2) : d; return /^[1-9]{2}9?\d{8}$/.test(n) ? '+55' + n : null; }
  if (tipo === 'cpf') return d.length === 11 ? d : null;
  if (tipo === 'cnpj') return d.length === 14 ? d : null;
  if (tipo === 'email') { const e = v.toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 77 ? e : null; }
  if (tipo === 'aleatoria') { const e = v.toLowerCase(); return UUID.test(e) ? e : null; }
  return null;
}
export function tipoChavePix(chave) {
  const c = String(chave || '');
  if (c.startsWith('+55')) return 'celular';
  if (c.includes('@')) return 'email';
  if (UUID.test(c)) return 'aleatoria';
  if (/^\d{14}$/.test(c)) return 'cnpj';
  if (/^\d{11}$/.test(c)) return 'cpf';
  return '';
}
export const pixConfigurado = p => !!(p && tipoChavePix(p.key) && textoPix(p.name, 25) && textoPix(p.city, 15));

export function codigoPix({ chave, nome, cidade, centavos, txid = '***' }) {
  if (!Number.isSafeInteger(centavos) || centavos <= 0 || centavos > 100000000) throw Error('Valor Pix inválido');
  if (!tipoChavePix(chave)) throw Error('Chave Pix inválida');
  const id = txid === '***' ? txid : String(txid).replace(/[^a-zA-Z0-9]/g, '').slice(0, 25) || '***';
  const n = textoPix(nome, 25), c = textoPix(cidade, 15);
  if (!n || !c) throw Error('Nome ou cidade do Pix não configurado');
  const valor = Math.floor(centavos / 100) + '.' + String(centavos % 100).padStart(2, '0');
  const p = campo('00', '01') + campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', chave)) +
    campo('52', '0000') + campo('53', '986') + campo('54', valor) + campo('58', 'BR') +
    campo('59', n) + campo('60', c) + campo('62', campo('05', id)) + '6304';
  return p + crc16(p);
}
