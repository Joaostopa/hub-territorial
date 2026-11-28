import {Listing, cities, median} from './domain';
import {textKey} from './market';
import {Analysis, MIN_SAMPLE, analyze, quantile} from './project-analysis';
import rendaMunicipios from './renda-municipios.json';

/* ------------------------------------------------------------------ */
/* Fontes públicas das prefeituras (ArcGIS REST, com CORS liberado)    */
/* ------------------------------------------------------------------ */

const CURITIBA = 'https://geocuritiba.ippuc.org.br/server/rest/services/GeoCuritiba/Publico_GeoCuritiba_MapaCadastral/MapServer';
const LONDRINA = 'https://geo.londrina.pr.gov.br/server/rest/services/Portal_Publico/Uso_e_Ocupa%C3%A7%C3%A3o_do_Solo_VIGENTE_P%C3%BAblico/MapServer';

export type Parcel = {
  fonte: string;
  fonteUrl: string;
  zona?: {sigla: string; nome: string; grupo?: string; lei?: string};
  lote?: {indicacaoFiscal?: string; inscricao?: string; endereco?: string; area?: number; posicao?: string; bairro?: string; planta?: string; coneAereo?: number};
  aviso?: string;
};

/** Cidades em que o Hub consulta o cadastro público da prefeitura. */
export const PARCEL_CITIES = ['Curitiba', 'Londrina'];

async function arcgis(base: string, layer: number, lat: number, lon: number, fields = '*') {
  const url = `${base}/${layer}/query?geometry=${lon},${lat}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=${fields}&returnGeometry=false&f=json`;
  const res = await fetch(url);
  if (!res.ok) throw Error('Serviço da prefeitura indisponível.');
  const data = await res.json();
  if (data.error) throw Error('Serviço da prefeitura recusou a consulta.');
  return (data.features || []).map((f: any) => f.attributes) as Record<string, any>[];
}
const clean = (v: unknown) => String(v ?? '').trim();

export async function lookupParcel(city: string, lat: number, lon: number): Promise<Parcel | null> {
  if (city === 'Curitiba') {
    const [lots, zones] = await Promise.all([arcgis(CURITIBA, 15, lat, lon), arcgis(CURITIBA, 36, lat, lon, 'nm_grupo,nm_zona,sg_zona,legislacao')]);
    const lot = lots[0], zone = zones[0];
    return {
      fonte: 'GeoCuritiba (IPPUC) · Mapa Cadastral',
      fonteUrl: CURITIBA,
      zona: zone ? {sigla: clean(zone.sg_zona), nome: clean(zone.nm_zona), grupo: clean(zone.nm_grupo), lei: clean(zone.legislacao)} : lot ? {sigla: clean(lot.gtm_sigla_zoneamento), nome: clean(lot.gtm_desc_grupo_zoneamento)} : undefined,
      lote: lot ? {
        indicacaoFiscal: clean(lot.gtm_ind_fiscal), inscricao: clean(lot.gtm_insc_imob),
        endereco: [clean(lot.gtm_nm_logradouro), clean(lot.gtm_num_predial)].filter(Boolean).join(', '),
        area: Number(lot.gtm_mtr_area_terreno) || Number(lot['st_area(shape)']) || undefined,
        posicao: clean(lot.geo_desc_posicao_quadra), bairro: clean(lot.gtm_nm_bairro), planta: clean(lot.gtm_nm_planta),
        coneAereo: Number(lot.gtm_mtr_cone_aer) || undefined,
      } : undefined,
      aviso: lot ? undefined : 'Nenhum lote cadastral exatamente neste ponto (pode ser rua ou praça). Ajuste o endereço com o número.',
    };
  }
  if (city === 'Londrina') {
    const zones = await arcgis(LONDRINA, 0, lat, lon, 'ZONA,DESCRICAO');
    const zone = zones[0];
    return {
      fonte: 'SIGLON / IPPUL · Uso e Ocupação do Solo (Lei 13.905/2024)',
      fonteUrl: LONDRINA,
      zona: zone ? {sigla: clean(zone.ZONA), nome: clean(zone.DESCRICAO) || clean(zone.ZONA), lei: 'Lei nº 13.905/2024'} : undefined,
      aviso: 'A prefeitura de Londrina não publica a área dos lotes na consulta aberta. Informe a área do terreno.',
    };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Território: bairro do ponto e renda                                 */
/* ------------------------------------------------------------------ */

function inRing(x: number, y: number, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function featureAt(mesh: any, lat: number, lon: number) {
  return (mesh?.geojson?.features || []).find((f: any) => {
    const g = f.geometry;
    const polys = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
    return polys.some((p: number[][][]) => inRing(lon, lat, p[0]) && !p.slice(1).some((hole) => inRing(lon, lat, hole)));
  }) || null;
}

export function cityIncome(city: string) {
  const code = cities.find((c) => c.name === city)?.code;
  const r = code ? (rendaMunicipios as any).municipios[code] : null;
  return r ? {media: r.renda_media as number, mediana: r.renda_mediana as number} : null;
}

/** Preço de imóvel compatível com uma renda mensal (financiamento Price, parcela = 30% da renda). */
export const AFFORD = {taxaAno: 0.115, meses: 360, comprometimento: 0.3, entrada: 0.2};
export function affordablePrice(rendaMensal: number) {
  const i = Math.pow(1 + AFFORD.taxaAno, 1 / 12) - 1;
  const factor = (1 - Math.pow(1 + i, -AFFORD.meses)) / i;
  const loan = rendaMensal * AFFORD.comprometimento * factor;
  return loan / (1 - AFFORD.entrada);
}

/* ------------------------------------------------------------------ */
/* Recomendação de produto                                             */
/* ------------------------------------------------------------------ */

export type ProductOption = {
  band: number; label: string; score: number; area: number | null; m2: number | null; ticket: number | null;
  share: number; count: number; affordable: boolean | null; reasons: string[];
};

/**
 * Ordena as tipologias (1 a 4+ dormitórios) para o recorte. Critérios, todos a partir dos dados:
 * lacuna de oferta (participação baixa), preço por m² sustentado (R$/m² da tipologia vs. recorte),
 * aderência à renda (ticket ≤ preço compatível com a renda do bairro) e amostra suficiente.
 */
export function recommendProducts(a: Analysis, rendaBairro: number | null): ProductOption[] {
  const affordable = rendaBairro ? affordablePrice(rendaBairro) : null;
  const total = a.mix.reduce((s, m) => s + m.count, 0);
  // A renda só diferencia as tipologias quando ao menos uma delas cabe no orçamento típico do bairro.
  const fits = a.mix.map((m) => (affordable && m.ticket ? m.ticket <= affordable * 1.15 : null));
  const discriminates = fits.some((f) => f === true) && fits.some((f) => f === false);
  return a.mix.map((m, idx) => {
    const reasons: string[] = [];
    let score = 50;
    if (total >= 20) {
      if (m.share <= 0.12) { score += 18; reasons.push('pouca oferta concorrente'); }
      else if (m.share >= 0.4) { score -= 15; reasons.push('oferta saturada'); }
      else reasons.push('oferta equilibrada');
    }
    if (m.m2 && a.regionM2) {
      const prem = m.m2 / a.regionM2 - 1;
      if (prem >= 0.08) { score += 12; reasons.push('R$/m² acima da média do recorte'); }
      else if (prem <= -0.12) { score -= 8; reasons.push('R$/m² abaixo da média do recorte'); }
    }
    const ok = fits[idx];
    if (discriminates && ok === true) { score += 12; reasons.push('ticket compatível com a renda do bairro'); }
    if (discriminates && ok === false) { score -= 10; reasons.push('ticket acima da renda típica do bairro'); }
    if (m.count < MIN_SAMPLE) { score -= 20; reasons.push('poucos anúncios para referência'); }
    else if (m.count < 20) { score -= 5; reasons.push('amostra pequena (' + m.count + ' anúncios)'); }
    return {band: m.band, label: m.band >= 4 ? '4+ dorm.' : m.band + ' dorm.', score: Math.max(0, Math.min(100, score)), area: m.area, m2: m.m2, ticket: m.ticket, share: m.share, count: m.count, affordable: ok, reasons};
  }).sort((x, y) => y.score - x.score);
}

/** Padrão de produto sugerido a partir do R$/m² do recorte e da renda do bairro, ambos comparados à cidade. */
export function suggestedStandard(a: Analysis, renda: number | null, rendaCidade: number | null) {
  const pm = a.regionM2 && a.cityM2 ? a.regionM2 / a.cityM2 : null;
  const pr = renda && rendaCidade ? renda / rendaCidade : null;
  const idx = pm != null && pr != null ? (pm + pr) / 2 : pm ?? pr;
  if (idx == null) return null;
  return idx >= 1.35 ? 'Alto padrão' : idx >= 1.05 ? 'Médio-alto padrão' : idx >= 0.8 ? 'Médio padrão' : 'Econômico';
}

/* ------------------------------------------------------------------ */
/* Potencial construtivo e valor residual do terreno                    */
/* ------------------------------------------------------------------ */

export type Feasibility = {
  areaTerreno: number; ca: number; eficiencia: number; areaComputavel: number; areaPrivativa: number;
  unidades: number | null; areaUnidade: number | null; precoM2: number | null; vgv: number | null;
  custoObraM2: number | null; fatorConstruida: number; despesasPct: number; lucroPct: number;
  custoObra: number | null; despesas: number | null; lucro: number | null; valorResidual: number | null;
  precoPedido: number | null; incidencia: number | null;
};

/**
 * Método residual simplificado: VGV − obra − despesas − lucro alvo = quanto o terreno pode custar.
 * Área computável = terreno × CA; área privativa = computável × eficiência.
 */
export function feasibility(input: {areaTerreno: number | null; ca: number | null; eficiencia: number | null; areaUnidade: number | null; precoM2: number | null; custoObraM2: number | null; fatorConstruida: number | null; despesasPct: number | null; lucroPct: number | null; precoPedido: number | null}): Feasibility | null {
  const {areaTerreno, ca} = input;
  if (!areaTerreno || !ca) return null;
  const eficiencia = input.eficiencia ?? 0.8, fatorConstruida = input.fatorConstruida ?? 1.4, despesasPct = input.despesasPct ?? 15, lucroPct = input.lucroPct ?? 20;
  const areaComputavel = areaTerreno * ca;
  const areaPrivativa = areaComputavel * eficiencia;
  const unidades = input.areaUnidade ? Math.floor(areaPrivativa / input.areaUnidade) : null;
  const vgv = input.precoM2 ? areaPrivativa * input.precoM2 : null;
  const custoObra = input.custoObraM2 ? areaComputavel * fatorConstruida * input.custoObraM2 : null;
  const despesas = vgv != null ? vgv * (despesasPct / 100) : null;
  const lucro = vgv != null ? vgv * (lucroPct / 100) : null;
  const valorResidual = vgv != null && custoObra != null ? vgv - custoObra - despesas! - lucro! : null;
  return {
    areaTerreno, ca, eficiencia, areaComputavel, areaPrivativa, unidades, areaUnidade: input.areaUnidade, precoM2: input.precoM2, vgv,
    custoObraM2: input.custoObraM2, fatorConstruida, despesasPct, lucroPct, custoObra, despesas, lucro, valorResidual,
    precoPedido: input.precoPedido, incidencia: input.precoPedido && vgv ? input.precoPedido / vgv : null,
  };
}

/* ------------------------------------------------------------------ */
/* Estudo completo de um ponto                                          */
/* ------------------------------------------------------------------ */

/** Verdadeiro quando nenhuma tipologia cabe na renda típica: o comprador tende a vir de fora do bairro ou ser investidor. */
export const allAboveIncome = (p: ProductOption[]) => p.length > 0 && p.every((o) => o.affordable === false);

export function studyPoint(opts: {city: string; lat: number; lon: number; raio: number; finalidade?: 'venda' | 'aluguel'; listings: Listing[]; mesh: any}) {
  const {city, lat, lon, raio, listings, mesh} = opts;
  const finalidade = opts.finalidade ?? 'venda';
  const feature = featureAt(mesh, lat, lon);
  const bairro: string | null = feature ? feature.properties.nome || feature.properties.name : null;
  const draft = {cidade: city, tipo: 'apartamento', finalidade, local: {modo: 'raio' as const, lat, lon, raio, rotulo: 'Raio de ' + raio + ' km'}, quartos: null, area: null, preco: null, unidades: null, custoTerreno: null, custoObraM2: null, fatorConstruida: null, despesasPct: null};
  const a = analyze(draft, listings, mesh);
  const rendaCidade = cityIncome(city);
  const renda = feature?.properties?.renda_media ?? null;
  const rendaMediana = feature?.properties?.renda_mediana ?? null;
  const ages = a.pool.filter((r) => r.publicado).map((r) => (new Date(r.data_coleta).getTime() - new Date(r.publicado!).getTime()) / 86400000).filter((d) => d >= 0).sort((x, y) => x - y);
  const m2s = a.pool.filter((r) => r.area_m2).map((r) => r.preco / r.area_m2!).sort((x, y) => x - y);
  return {
    bairro, feature,
    populacao: feature?.properties?.populacao ?? null, domicilios: feature?.properties?.domicilios ?? null,
    renda, rendaMediana, rendaCidade,
    rendaPoder: rendaMediana ? affordablePrice(rendaMediana) : renda ? affordablePrice(renda) : null,
    analise: a,
    ofertaTotal: a.region.length,
    faixaM2: m2s.length >= MIN_SAMPLE ? {p25: quantile(m2s, 0.25)!, p50: quantile(m2s, 0.5)!, p75: quantile(m2s, 0.75)!} : null,
    idadeMediana: ages.length >= MIN_SAMPLE ? median(ages) : null,
    idadeAmostra: ages.length,
    produtos: recommendProducts(a, rendaMediana ?? renda),
    padrao: suggestedStandard(a, renda, rendaCidade?.media ?? null),
  };
}
export type Study = ReturnType<typeof studyPoint>;

/** Bairro informado num anúncio corresponde ao bairro do terreno? (para destacar a oferta do próprio bairro) */
export const sameBairro = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && textKey(a) === textKey(b);
