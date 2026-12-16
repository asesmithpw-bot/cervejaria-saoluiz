/* Distância real por ruas, a partir da loja, calculada pelo servidor da tele (Cloudflare Worker com
 * OpenRouteService). A chave do OpenRouteService fica só no servidor, nunca no site. */
// No computador de teste (localhost), ?rota=http://127.0.0.1:8787 aponta para um servidor da tele local.
const TESTE = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('rota');
export const ROTA_URL = TESTE || 'https://sao-luiz-tele.asesmithpw.workers.dev';

/* Retorna {distanciaM, formatado, lat, lng} ou lança um erro com mensagem para o cliente.
 * erro.naoAchou = true quando o endereço não foi encontrado no mapa (a loja pode usar a taxa do bairro). */
export async function calcularDistancia(end, origem, url = ROTA_URL) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
  let r, j;
  try {
    r = await fetch(`${url}/distancia`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal,
      body: JSON.stringify({ rua: end.rua, numero: end.numero, bairro: end.bairro, origem }),
    });
    j = await r.json().catch(() => ({}));
  } catch { throw Error('Não conseguimos calcular a distância agora. Tente de novo em instantes.'); }
  finally { clearTimeout(t); }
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
