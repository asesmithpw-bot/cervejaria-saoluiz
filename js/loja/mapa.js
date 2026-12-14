/* Distância real por ruas com o Google Maps (Geocoding + Routes), a partir da loja.
 * A chave fica na configuração da loja (painel → Loja) e é restrita ao endereço do site. */
let carregando = null;
function carregarMaps(chave) {
  if (window.google?.maps?.importLibrary) return Promise.resolve();
  if (carregando) return carregando;
  carregando = new Promise((ok, erro) => {
    window.__mapsPronto = () => ok();
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(chave)}&v=weekly&language=pt-BR&region=BR&loading=async&callback=__mapsPronto`;
    s.async = true; s.onerror = () => { carregando = null; erro(Error('Não foi possível abrir o mapa.')); };
    document.head.appendChild(s);
  });
  return carregando;
}

const tipos = r => new Set((r.address_components || []).flatMap(c => c.types));
const parte = (r, t) => (r.address_components || []).find(c => c.types.includes(t))?.long_name || '';

/* Retorna {distanciaM, formatado, lat, lng} ou lança um erro com mensagem para o cliente.
 * Só aceita endereço encontrado com número (não aproxima pela rua ou pelo bairro). */
export async function calcularDistancia(chave, origem, end) {
  if (!chave) throw Error('Cálculo de entrega indisponível no momento.');
  await carregarMaps(chave);
  const { Geocoder } = await google.maps.importLibrary('geocoding');
  const consulta = `${end.rua}, ${end.numero} - ${end.bairro}, Passo Fundo - RS, Brasil`;
  const { results } = await new Geocoder().geocode({ address: consulta, region: 'br', componentRestrictions: { country: 'BR', administrativeArea: 'RS' } })
    .catch(() => ({ results: [] }));
  const r = results?.[0];
  if (!r) throw Error('Não encontramos esse endereço. Confira rua, número e bairro.');
  const cidade = parte(r, 'administrative_area_level_2') || parte(r, 'locality');
  if (!/passo fundo/i.test(cidade)) throw Error('Entregamos somente em Passo Fundo. Confira o endereço.');
  const preciso = tipos(r).has('street_number') || tipos(r).has('premise') || ['ROOFTOP', 'RANGE_INTERPOLATED'].includes(r.geometry?.location_type);
  if (!preciso || r.partial_match) throw Error('Não achamos o número exato. Confira rua, número e bairro.');
  const destino = { lat: r.geometry.location.lat(), lng: r.geometry.location.lng() };
  const { Route } = await google.maps.importLibrary('routes');
  const { routes } = await Route.computeRoutes({ origin: origem, destination: destino, travelMode: 'DRIVING', fields: ['distanceMeters'] })
    .catch(() => ({ routes: [] }));
  const dist = routes?.[0]?.distanceMeters;
  if (!Number.isSafeInteger(dist) || dist <= 0) throw Error('Não conseguimos calcular a distância agora. Tente de novo em instantes.');
  return { distanciaM: dist, formatado: r.formatted_address.slice(0, 200), ...destino };
}
