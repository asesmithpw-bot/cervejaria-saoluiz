/* Distância real por ruas, a partir da loja, calculada pelo servidor da tele (Cloudflare Worker com
 * OpenRouteService). A chave do OpenRouteService fica só no servidor, nunca no site. */
// No computador de teste (localhost), ?rota=http://127.0.0.1:8787 aponta para um servidor da tele local.
const TESTE = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('rota');
export const ROTA_URL = TESTE || 'https://sao-luiz-tele.asesmithpw.workers.dev';

const AREA = { latMin: -28.40, latMax: -28.10, lngMin: -52.55, lngMax: -52.20 };
const semAcento = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const TIPO = /^(rua|r|avenida|av|travessa|tv|trav|alameda|al|estrada|est|rodovia|rod|praca|pca|beco|largo)$/;
const ABREV = { gal: 'general', gen: 'general', cel: 'coronel', cmte: 'comandante', dr: 'doutor', pres: 'presidente', mal: 'marechal', sen: 'senador', dep: 'deputado', prof: 'professor', sto: 'santo', sta: 'santa', s: 'sao', n: 'nossa', sra: 'senhora', tte: 'tenente', cap: 'capitao', maj: 'major', ten: 'tenente', eng: 'engenheiro',
  um: '1', dois: '2', tres: '3', quatro: '4', cinco: '5', seis: '6', sete: '7', oito: '8', nove: '9', dez: '10', onze: '11', doze: '12', treze: '13', quinze: '15', vinte: '20', trinta: '30' };
const PEQ = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
export const palavrasDaRua = t => semAcento(t).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
  .map((p, i) => (i === 0 && TIPO.test(p)) ? '' : (ABREV[p] || p)).filter(p => p && !PEQ.has(p));
const so = n => String(n || '').replace(/\D/g, '');

/* Reserva quando o mapa do servidor não tem a rua: busca no OpenStreetMap (Photon) a partir do celular do cliente.
 * Devolve {lat, lng, formatado, exato} dentro de Passo Fundo, ou null. */
export async function buscarNoOsm(end, f = fetch) {
  const pedida = palavrasDaRua(end.rua);
  if (!pedida.length) return null;
  const q = new URLSearchParams({ q: `${end.rua} ${end.numero}, Passo Fundo`, limit: '10', bbox: `${AREA.lngMin},${AREA.latMin},${AREA.lngMax},${AREA.latMax}` });
  const r = await f(`https://photon.komoot.io/api/?${q}`);
  if (!r.ok) return null;
  const lista = ((await r.json()).features || []).map(x => {
    const p = x.properties || {};
    return { lat: x.geometry?.coordinates?.[1], lng: x.geometry?.coordinates?.[0], rua: p.street || (p.osm_key === 'highway' ? p.name : ''), num: p.housenumber, cidade: p.city || p.county || '' };
  }).filter(x => x.lat >= AREA.latMin && x.lat <= AREA.latMax && x.lng >= AREA.lngMin && x.lng <= AREA.lngMax
    && /passo fundo/i.test(semAcento(x.cidade)) && x.rua && pedida.every(w => palavrasDaRua(x.rua).includes(w)));
  const exato = lista.find(x => so(x.num) && +so(x.num) === +so(end.numero));
  const x = exato || lista.find(x => !x.num) || lista[0];
  return x ? { lat: x.lat, lng: x.lng, formatado: exato ? `${x.rua}, ${x.num}, Passo Fundo` : `${x.rua}, Passo Fundo`, exato: !!exato } : null;
}

async function pedirRota(url, corpo) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(`${url}/distancia`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal, body: JSON.stringify(corpo) });
    return { r, j: await r.json().catch(() => ({})) };
  } catch { throw Error('Não conseguimos calcular a distância agora. Tente de novo em instantes.'); }
  finally { clearTimeout(t); }
}

/* Retorna {distanciaM, formatado, lat, lng} ou lança um erro com mensagem para o cliente.
 * erro.naoAchou = true quando o endereço não foi encontrado no mapa (a loja pode usar a taxa do bairro). */
export async function calcularDistancia(end, origem, url = ROTA_URL) {
  const corpo = { rua: end.rua, numero: end.numero, bairro: end.bairro, origem };
  let { r, j } = await pedirRota(url, corpo);
  if (!r.ok && j.codigo === 'nao_achou') {
    const osm = await buscarNoOsm(end).catch(() => null);
    if (osm) ({ r, j } = await pedirRota(url, { ...corpo, destino: osm }));
  }
  if (r.ok && Number.isSafeInteger(j.distanciaM) && j.distanciaM > 0) {
    return { distanciaM: j.distanciaM, formatado: String(j.formatado || '').slice(0, 200), lat: +j.lat || 0, lng: +j.lng || 0 };
  }
  const e = Error(j.erro || 'Não conseguimos calcular a distância agora. Tente de novo em instantes.');
  e.naoAchou = j.codigo === 'nao_achou' || j.codigo === 'fora_da_cidade';
  throw e;
}

/* Painel: acha o ponto de saída (lat/lng) do endereço da loja. Lança erro com mensagem para o dono. */
export async function acharOrigem(endereco, url = ROTA_URL) {
  let r, j;
  try {
    r = await fetch(`${url}/origem`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endereco }) });
    j = await r.json().catch(() => ({}));
  } catch { throw Error('Servidor da tele fora do ar. Tente salvar de novo em instantes.'); }
  if (r.ok && Number.isFinite(j.lat) && Number.isFinite(j.lng)) return { lat: j.lat, lng: j.lng, formatado: String(j.formatado || '') };
  throw Error(j.erro || 'Não conseguimos achar o endereço de saída da loja.');
}
