'use client';
import {useEffect, useMemo, useRef, useState} from 'react';
import {Printer, AlertTriangle, ArrowUpRight, Bookmark, Building2, Calculator, FolderPlus, Home, Info, LandPlot, Landmark, Loader2, MapPin, MapPinned, Search, Sparkles, Trash2, TrendingUp, Users, Wallet} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Area, Listing, cities, distance} from '@/lib/domain';
import {Exit} from '@/lib/market';
import {request} from '@/lib/browser';
import SiteMap from './site-map';
import {AFFORD, PARCEL_CITIES, Parcel, allAboveIncome, feasibility, lookupParcel, studyPoint} from '@/lib/terrain';

const n = (v: number | null | undefined, d = 0) => (v == null ? '—' : v.toLocaleString('pt-BR', {maximumFractionDigits: d}));
const money = (v: number | null | undefined, d = 0) => (v == null ? '—' : v.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL', maximumFractionDigits: d, minimumFractionDigits: d}));
const compact = (v: number | null | undefined) =>
  v == null ? '—' : Math.abs(v) >= 1e6 ? 'R$ ' + (v / 1e6).toLocaleString('pt-BR', {maximumFractionDigits: 1}) + ' mi' : Math.abs(v) >= 1e3 ? 'R$ ' + (v / 1e3).toLocaleString('pt-BR', {maximumFractionDigits: 0}) + ' mil' : money(v);
const pct = (v: number | null | undefined, signed = false) => {
  if (v == null) return '—';
  const r = Math.round(v * 1000) / 10;
  return (signed && r > 0 ? '+' : '') + (r === 0 ? 0 : r).toLocaleString('pt-BR', {maximumFractionDigits: 1}) + '%';
};
const num = (v: string) => {
  const s = v.trim();
  if (!s) return null;
  const norm = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
  const x = Number(norm);
  return Number.isFinite(x) && x > 0 ? x : null;
};
const asText = (v: number | null | undefined) => (v == null ? '' : Number.isInteger(v) && v >= 1000 ? v.toLocaleString('pt-BR') : String(Math.round(v * 100) / 100).replace('.', ','));

type Point = {lat: number; lon: number; label: string};
type Saved = {id: string; cidade: string; lat: number; lon: number; label: string; raio: number; inputs: Inputs; zona?: string; criado: string};
type Inputs = {areaTerreno: string; ca: string; precoPedido: string; custoObraM2: string; eficiencia: string; lucroPct: string; despesasPct: string};
const KEY = 'hub-territorial:terrenos:v1';
const blankInputs: Inputs = {areaTerreno: '', ca: '', precoPedido: '', custoObraM2: '', eficiencia: '0,8', lucroPct: '20', despesasPct: '15'};
const loadSaved = (): Saved[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const storeSaved = (list: Saved[]) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* armazenamento cheio ou bloqueado */ } };

export type ProjectSeed = Record<string, unknown>;
type Props = {
  city: string;
  onCity: (city: string) => void;
  listings: Listing[];
  exits: Exit[];
  mesh: any;
  area: Area;
  onOpenMap: (p: {lat: number; lon: number; raio: number}) => void;
  onCreateProject: (seed: ProjectSeed) => void;
};

export default function TerrainStudy({city, onCity, listings, exits, mesh, area, onOpenMap, onCreateProject}: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Point[]>([]);
  const [point, setPoint] = useState<Point | null>(null);
  const [raio, setRaio] = useState(1);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [parcel, setParcel] = useState<Parcel | null>(null);
  const [parcelState, setParcelState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [inputs, setInputs] = useState<Inputs>(blankInputs);
  const [band, setBand] = useState<number | null>(null);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [pois, setPois] = useState<{category: string; count: number}[] | null>(null);
  const autoArea = useRef(false);
  useEffect(() => setSaved(loadSaved()), []);
  const home = cities.find((c) => c.name === city) ?? cities[0];
  // Ponto muda de cidade quando a cidade é trocada
  useEffect(() => { setPoint((p) => (p && distance(p.lat, p.lon, {lat: home.lat, lon: home.lon, radius: 0}) > 60 ? null : p)); }, [home.lat, home.lon]);

  // Consulta o cadastro da prefeitura quando o ponto muda
  useEffect(() => {
    setParcel(null);
    if (!point || !PARCEL_CITIES.includes(city)) { setParcelState('idle'); return; }
    let stop = false;
    setParcelState('loading');
    if (autoArea.current) { autoArea.current = false; setInputs((i) => ({...i, areaTerreno: ''})); }
    const timer = setTimeout(() => lookupParcel(city, point.lat, point.lon)
      .then((p) => {
        if (stop) return;
        setParcel(p);
        setParcelState('done');
        if (p?.lote?.area) setInputs((i) => { if (i.areaTerreno) return i; autoArea.current = true; return {...i, areaTerreno: asText(Math.round(p.lote!.area!))}; });
      })
      .catch(() => { if (!stop) setParcelState('error'); }), 350);
    return () => { stop = true; clearTimeout(timer); };
  }, [point, city]);

  // Entorno (onde há base de conveniências publicada)
  useEffect(() => {
    setPois(null);
    if (!point || !['Curitiba', 'Londrina'].includes(city)) return;
    let stop = false;
    request('/api/public', {op: 'pois', city, area: {lat: point.lat, lon: point.lon, radius: raio}})
      .then((r: any) => {
        if (stop) return;
        const counts = new Map<string, number>();
        for (const it of r.items || []) counts.set(it.category, (counts.get(it.category) || 0) + 1);
        setPois([...counts].map(([category, count]) => ({category, count})).sort((a, b) => b.count - a.count));
      })
      .catch(() => !stop && setPois([]));
    return () => { stop = true; };
  }, [point, city, raio]);

  const study = useMemo(() => (point ? studyPoint({city, lat: point.lat, lon: point.lon, raio, listings, mesh}) : null), [point, city, raio, listings, mesh]);
  useEffect(() => { if (study && band == null && study.produtos[0]?.count) setBand(study.produtos[0].band); }, [study, band]);
  const product = study?.produtos.find((p) => p.band === band) ?? study?.produtos[0] ?? null;
  const sold = useMemo(() => (point ? exits.filter((e) => !e.reversed && e.latitude != null && e.longitude != null && distance(e.latitude, e.longitude, {lat: point.lat, lon: point.lon, radius: raio}) <= raio) : []), [exits, point, raio]);
  const feas = study ? feasibility({
    areaTerreno: num(inputs.areaTerreno), ca: num(inputs.ca), eficiencia: num(inputs.eficiencia), areaUnidade: product?.area ?? study.analise.areaMedian,
    precoM2: product?.m2 ?? study.analise.regionM2, custoObraM2: num(inputs.custoObraM2), fatorConstruida: 1.4,
    despesasPct: num(inputs.despesasPct), lucroPct: num(inputs.lucroPct), precoPedido: num(inputs.precoPedido),
  }) : null;

  async function search(e?: React.FormEvent) {
    e?.preventDefault();
    setError('');
    setResults([]);
    setSearching(true);
    try {
      const rows: any[] = await request('/api/public', {op: 'geocode', q: query, city});
      if (!rows.length) throw Error('Endereço não encontrado nesta cidade. Inclua rua e número, ou use o ponto do mapa.');
      if (rows.length === 1) choose({lat: rows[0].lat, lon: rows[0].lon, label: rows[0].label});
      else setResults(rows.map((r) => ({lat: r.lat, lon: r.lon, label: r.label})));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSearching(false);
    }
  }
  function choose(p: Point) {
    setResults([]);
    setError('');
    setPoint(p);
    setBand(null);
  }
  const reverseSeq = useRef(0);
  function pickOnMap(p: {lat: number; lon: number}) {
    const seq = ++reverseSeq.current;
    choose({...p, label: 'Ponto escolhido no mapa'});
    setTimeout(() => {
      if (seq !== reverseSeq.current) return;
      request('/api/public', {op: 'reverse', lat: p.lat, lon: p.lon})
        .then((r: any) => { if (seq === reverseSeq.current && r?.label) setPoint((cur) => (cur && cur.lat === p.lat && cur.lon === p.lon ? {...cur, label: r.full || r.label} : cur)); })
        .catch(() => undefined);
    }, 600);
  }
  function fromMap() {
    choose({lat: area.lat, lon: area.lon, label: 'Ponto do Mapa de mercado'});
    setRaio(Math.min(3, Math.max(0.3, area.radius)));
  }
  const nearby = useMemo(() => {
    if (!point) return [];
    const reach = Math.max(1.5, raio * 1.6);
    return listings.filter((r) => r.latitude != null && r.longitude != null && distance(r.latitude, r.longitude, {lat: point.lat, lon: point.lon, radius: reach}) <= reach);
  }, [listings, point, raio]);
  function save() {
    if (!point) return;
    const entry: Saved = {id: 't-' + Date.now().toString(36), cidade: city, lat: point.lat, lon: point.lon, label: point.label, raio, inputs, zona: parcel?.zona?.sigla, criado: new Date().toISOString()};
    const list = [entry, ...saved.filter((s) => !(s.cidade === city && Math.abs(s.lat - point.lat) < 1e-6 && Math.abs(s.lon - point.lon) < 1e-6))].slice(0, 50);
    setSaved(list);
    storeSaved(list);
  }
  function openSaved(s: Saved) {
    if (s.cidade !== city) onCity(s.cidade);
    setPoint({lat: s.lat, lon: s.lon, label: s.label});
    setRaio(s.raio);
    autoArea.current = false;
    setTimeout(() => setInputs(s.inputs), 0);
    setBand(null);
  }
  function removeSaved(id: string) {
    const list = saved.filter((s) => s.id !== id);
    setSaved(list);
    storeSaved(list);
  }
  function createProject() {
    if (!point || !study) return;
    const areaUn = product?.area ? Math.round(product.area) : null;
    const preco = areaUn && (product?.m2 ?? study.analise.regionM2) ? Math.round((areaUn * (product?.m2 ?? study.analise.regionM2)!) / 1000) * 1000 : null;
    onCreateProject({
      nome: 'Terreno ' + (parcel?.lote?.endereco || point.label.split(',').slice(0, 2).join(',')),
      cidade: city, tipo: 'apartamento', finalidade: 'venda',
      local: {modo: 'raio', lat: point.lat, lon: point.lon, raio, rotulo: 'Raio de ' + raio + ' km'},
      quartos: product?.band ?? null, area: areaUn, preco, unidades: feas?.unidades ?? null,
      custoTerreno: num(inputs.precoPedido), custoObraM2: num(inputs.custoObraM2), despesasPct: num(inputs.despesasPct),
      notas: [
        'Criado a partir do estudo de terreno.',
        parcel?.zona ? `Zoneamento: ${parcel.zona.sigla} (${parcel.zona.nome})${parcel.zona.lei ? ' · ' + parcel.zona.lei : ''}` : '',
        parcel?.lote?.indicacaoFiscal ? `Indicação fiscal: ${parcel.lote.indicacaoFiscal}` : '',
        num(inputs.areaTerreno) ? `Área do terreno: ${inputs.areaTerreno} m²${num(inputs.ca) ? ` · CA ${inputs.ca}` : ''}` : '',
      ].filter(Boolean).join('\n'),
    });
  }

  const set = (k: keyof Inputs) => ({value: inputs[k], onChange: (e: any) => setInputs((i) => ({...i, [k]: e.target.value}))});
  const a = study?.analise;
  const savedHere = saved;

  return (
    <div className="terrain-study">
      <section className="terrain-bar">
        <div className="terrain-bar-title">
          <span className="eyebrow">ESTUDO DE TERRENO</span>
          <h1>Escolha o terreno no mapa ou pelo endereço</h1>
        </div>
        <form className="terrain-search" onSubmit={search}>
          <select className="form-select" aria-label="Cidade" value={city} onChange={(e) => { onCity(e.target.value); setPoint(null); }}>
            {cities.map((c) => <option key={c.code} value={c.name}>{c.name} · {c.uf}</option>)}
          </select>
          <label className="terrain-input"><Search size={16} /><Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rua, número e bairro" aria-label="Endereço do terreno" /></label>
          <Button type="submit" disabled={searching || query.trim().length < 4}>{searching ? <Loader2 size={15} className="spin" /> : <Search size={15} />}Buscar</Button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
        {results.length > 0 && (
          <ul className="geo-results">
            {results.map((r, i) => <li key={i}><button type="button" onClick={() => choose(r)}><MapPin size={14} />{r.label}</button></li>)}
          </ul>
        )}
      </section>

      <div className="terrain-workspace">
        <div className="terrain-map-col">
          <SiteMap home={home} point={point} radius={raio} onPick={pickOnMap} onRadius={setRaio} mesh={mesh} bairro={study?.bairro} listings={nearby} height="100%" hint="Clique no mapa para estudar um terreno" />
          {point && <p className="map-legend"><i className="sale" />venda <i className="rent" />aluguel · arraste o marcador para ajustar · <button type="button" onClick={fromMap}>usar o círculo do Mapa de mercado</button></p>}
        </div>
        <div className="terrain-results">
      {!point && (
        <>
          {savedHere.length > 0 && (
            <section className="panel">
              <span className="eyebrow">TERRENOS SALVOS</span>
              <ul className="saved-terrains">
                {savedHere.map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => openSaved(s)}><LandPlot size={16} /><span><strong>{s.label.split(',').slice(0, 2).join(',')}</strong><small>{s.cidade}{s.zona ? ' · ' + s.zona : ''}{s.inputs.areaTerreno ? ' · ' + s.inputs.areaTerreno + ' m²' : ''}</small></span></button>
                    <Button variant="ghost" size="icon" aria-label="Remover" onClick={() => removeSaved(s.id)}><Trash2 size={14} /></Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="terrain-explainer">
            {[
              [Landmark, 'Prefeitura', 'Zoneamento oficial e, em Curitiba, o lote cadastral com área, indicação fiscal e posição na quadra.'],
              [TrendingUp, 'Mercado', 'Anúncios de venda e aluguel no raio, R$/m², faixa de preço e há quanto tempo estão no ar.'],
              [Users, 'Moradores', 'População, domicílios e renda do bairro pelo Censo 2022 do IBGE, comparados à cidade.'],
              [Sparkles, 'Produto', 'Ranking de tipologias, padrão sugerido, potencial construtivo e quanto o terreno pode custar.'],
            ].map(([Icon, t, d]: any) => <div key={t}><Icon size={20} /><strong>{t}</strong><p>{d}</p></div>)}
          </section>
        </>
      )}

      {point && study && a && (
        <>
          <section className="terrain-head">
            <div>
              <h2><MapPin size={18} />{parcel?.lote?.endereco ? parcel.lote.endereco + ' · ' : ''}{study.bairro || 'Bairro não identificado'}</h2>
              <p className="small muted">{point.label} · {point.lat.toFixed(5)}, {point.lon.toFixed(5)} · raio de {n(raio, 1)} km</p>
            </div>
            <div className="terrain-actions">
              <Button variant="outline" size="sm" onClick={() => onOpenMap({lat: point.lat, lon: point.lon, raio})}><MapPinned size={14} />Mapa de mercado</Button>
              <Button variant="outline" size="sm" onClick={save}><Bookmark size={14} />Salvar terreno</Button>
              <Button variant="outline" size="sm" onClick={() => window.print()}><Printer size={14} />Relatório para comitê</Button>
              <Button size="sm" onClick={createProject}><FolderPlus size={14} />Criar projeto</Button>
            </div>
          </section>

          <div className="terrain-grid">
            {/* Prefeitura */}
            <section className="panel terrain-card">
              <span className="eyebrow"><Landmark size={12} /> PREFEITURA</span>
              {parcelState === 'loading' && <p className="small muted"><Loader2 size={14} className="spin" /> Consultando o cadastro municipal…</p>}
              {parcelState === 'error' && <p className="small muted">O serviço da prefeitura não respondeu agora. Tente de novo em instantes.</p>}
              {parcelState === 'idle' && <p className="small muted">Consulta automática disponível para {PARCEL_CITIES.join(' e ')}. Nas demais cidades, informe zoneamento e área abaixo a partir da consulta de viabilidade da prefeitura.</p>}
              {parcel && (
                <>
                  {parcel.zona ? (
                    <div className="zone-badge"><strong>{parcel.zona.sigla}</strong><span>{parcel.zona.nome}{parcel.zona.grupo && parcel.zona.grupo !== parcel.zona.nome ? ' · ' + parcel.zona.grupo : ''}</span></div>
                  ) : <p className="small muted">Zona não encontrada neste ponto.</p>}
                  <dl className="project-facts">
                    {parcel.zona?.lei && <div><dt>Legislação</dt><dd>{parcel.zona.lei}</dd></div>}
                    {parcel.lote?.area != null && <div><dt>Área do lote (cadastro)</dt><dd>{n(parcel.lote.area)} m²</dd></div>}
                    {parcel.lote?.indicacaoFiscal && <div><dt>Indicação fiscal</dt><dd>{parcel.lote.indicacaoFiscal}</dd></div>}
                    {parcel.lote?.posicao && <div><dt>Posição na quadra</dt><dd>{parcel.lote.posicao}</dd></div>}
                    {parcel.lote?.planta && <div><dt>Loteamento</dt><dd>{parcel.lote.planta}</dd></div>}
                    {parcel.lote?.coneAereo != null && <div><dt>Cone aéreo (altitude máx.)</dt><dd>{n(parcel.lote.coneAereo, 1)} m</dd></div>}
                  </dl>
                  {parcel.aviso && <p className="insight-note"><Info size={13} /> {parcel.aviso}</p>}
                  <p className="small muted">Fonte: <a href={parcel.fonteUrl} target="_blank" rel="noreferrer">{parcel.fonte}</a></p>
                  <p className="small muted">Coeficiente de aproveitamento, taxa de ocupação e altura dependem da zona. Confira na consulta de viabilidade da prefeitura{city === 'Curitiba' ? ' (Guia Amarela)' : ''}.</p>
                </>
              )}
            </section>

            {/* Mercado */}
            <section className="panel terrain-card">
              <span className="eyebrow"><TrendingUp size={12} /> MERCADO NO RAIO</span>
              <dl className="insight-grid">
                <div><dt>Anúncios de venda</dt><dd>{n(a.saleCount)}</dd></div>
                <div><dt>Anúncios de aluguel</dt><dd>{n(a.rentCount)}</dd></div>
                <div><dt>R$/m² mediano</dt><dd>{money(a.regionM2)}</dd></div>
                <div><dt>vs. cidade</dt><dd className={a.regionM2 && a.cityM2 ? (a.regionM2 >= a.cityM2 ? 'up' : 'down') : ''}>{a.regionM2 && a.cityM2 ? pct(a.regionM2 / a.cityM2 - 1, true) : '—'}</dd></div>
                <div><dt>Ticket mediano</dt><dd>{compact(a.ticket)}</dd></div>
                <div><dt>Rentab. bruta</dt><dd>{a.yieldYear == null ? '—' : pct(a.yieldYear) + ' a.a.'}</dd></div>
              </dl>
              {study.faixaM2 && <p className="small">Faixa de R$/m²: <strong>{money(study.faixaM2.p25)}</strong> a <strong>{money(study.faixaM2.p75)}</strong> (metade central dos anúncios).</p>}
              <div className="sold-box">
                <strong>{sold.length ? n(sold.filter((e) => e.finalidade === 'venda').length) + ' vendas e ' + n(sold.filter((e) => e.finalidade !== 'venda').length) + ' locações estimadas' : 'Vendas no período'}</strong>
                <small>{sold.length ? 'Anúncios que saíram do ar entre coletas completas, dentro do raio.' : 'Ainda sem coletas semanais completas para estimar vendas. As prefeituras destas cidades não publicam o ITBI em formato aberto.'}</small>
                {study.idadeMediana != null && <small>Liquidez: anúncios da região estão no ar há <strong>{n(study.idadeMediana)} dias</strong> (mediana de {n(study.idadeAmostra)}).</small>}
              </div>
              {a.pool.length < 10 && <p className="insight-note"><AlertTriangle size={13} /> Amostra pequena no raio. Aumente o raio para referências mais firmes.</p>}
            </section>

            {/* Moradores */}
            <section className="panel terrain-card">
              <span className="eyebrow"><Users size={12} /> MORADORES · CENSO 2022</span>
              {study.feature ? (
                <>
                  <dl className="insight-grid">
                    <div><dt>População do bairro</dt><dd>{n(study.populacao)}</dd></div>
                    <div><dt>Domicílios</dt><dd>{n(study.domicilios)}</dd></div>
                    <div><dt>Renda média do responsável</dt><dd>{money(study.renda)}</dd></div>
                    <div><dt>vs. cidade</dt><dd className={study.renda && study.rendaCidade ? (study.renda >= study.rendaCidade.media ? 'down' : 'up') : ''}>{study.renda && study.rendaCidade ? pct(study.renda / study.rendaCidade.media - 1, true) : '—'}</dd></div>
                    <div><dt>Renda mediana</dt><dd>{money(study.rendaMediana)}</dd></div>
                    <div><dt>Mediana da cidade</dt><dd>{money(study.rendaCidade?.mediana)}</dd></div>
                  </dl>
                  {study.rendaPoder != null && (
                    <div className="afford-box">
                      <Wallet size={16} />
                      <div><strong>Imóvel compatível com a renda mediana: até {compact(study.rendaPoder)}</strong>
                        <small>Parcela de {n(AFFORD.comprometimento * 100)}% da renda, {n(AFFORD.meses / 12)} anos, {pct(AFFORD.taxaAno)} a.a., {n(AFFORD.entrada * 100)}% de entrada. A renda do IBGE é só a do responsável pelo domicílio; a renda familiar costuma ser maior.</small></div>
                    </div>
                  )}
                </>
              ) : <p className="small muted">Ponto fora da malha oficial de bairros{cities.find((c) => c.name === city)?.mesh ? '' : ' (esta cidade não tem bairros oficiais no IBGE)'}.</p>}
              {pois && pois.length > 0 && <p className="small muted">Entorno no raio: {pois.slice(0, 5).map((p) => `${n(p.count)} ${poiLabel(p.category)}`).join(' · ')} (OpenStreetMap, cobertura parcial).</p>}
            </section>
          </div>

          {/* Produto */}
          <section className="panel">
            <div className="panel-heading">
              <div><span className="eyebrow"><Sparkles size={12} /> PRODUTO QUE MAIS SE ENCAIXA</span><h2>{study.padrao ? study.padrao + ' · ' : ''}ranking de tipologias para este terreno</h2>
                <p className="small muted">Pontuação a partir da oferta concorrente, do R$/m² de cada tipologia no raio e da renda do bairro. Clique para usar no cálculo abaixo.</p></div>
            </div>
            {allAboveIncome(study.produtos) && <p className="insight-note"><Info size={13} /> Todas as tipologias têm ticket acima do que a renda mediana do bairro comporta. O comprador tende a vir de outras regiões ou ser investidor; a renda não entrou na pontuação.</p>}
            {a.pool.length < 5 ? (
              <p className="hint-line warn"><AlertTriangle size={14} />Não há anúncios suficientes neste raio para ranquear tipologias. Aumente o raio{study.padrao ? `; pelo perfil de renda e preço, o padrão indicado é ${study.padrao.toLowerCase()}` : ''}.</p>
            ) : <div className="product-rank">
              {study.produtos.map((p, i) => (
                <button key={p.band} type="button" aria-pressed={p.band === product?.band} onClick={() => setBand(p.band)}>
                  <span className="rank">{i + 1}º</span>
                  <strong>{p.label}</strong>
                  <i className="score"><b style={{width: p.score + '%'}} /></i>
                  <small>{p.area ? n(p.area) + ' m² · ' : ''}{p.ticket ? compact(p.ticket) : 'sem amostra'}{p.m2 ? ' · ' + money(p.m2) + '/m²' : ''}</small>
                  <small className="share">{pct(p.share)} da oferta · {n(p.count)} anúncios</small>
                  <ul>{p.reasons.slice(0, 3).map((r) => <li key={r}>{r}</li>)}</ul>
                </button>
              ))}
            </div>}
          </section>

          {/* Potencial e valor */}
          <section className="panel">
            <span className="eyebrow"><Calculator size={12} /> POTENCIAL E VALOR DO TERRENO</span>
            <h2>Quanto dá para construir e quanto o terreno pode custar</h2>
            <div className="terrain-inputs">
              <label className="field">Área do terreno (m²)<Input inputMode="decimal" {...set('areaTerreno')} placeholder="Ex.: 1.200" /></label>
              <label className="field">Coeficiente de aproveitamento (CA)<Input inputMode="decimal" {...set('ca')} placeholder="Ex.: 2" /></label>
              <label className="field">Preço pedido pelo terreno (R$)<Input inputMode="decimal" {...set('precoPedido')} placeholder="Ex.: 3.500.000" /></label>
              <label className="field">Custo de obra (R$/m² construído)<Input inputMode="decimal" {...set('custoObraM2')} placeholder="CUB + acabamento" /></label>
              <label className="field">Eficiência (privativa ÷ computável)<Input inputMode="decimal" {...set('eficiencia')} /></label>
              <label className="field">Lucro alvo (% do VGV)<Input inputMode="decimal" {...set('lucroPct')} /></label>
            </div>
            {feas ? (
              <div className="viability-grid four">
                <div><span>Área computável</span><strong>{n(feas.areaComputavel)} m²</strong><small>{n(feas.areaTerreno)} m² × CA {n(feas.ca, 2)}</small></div>
                <div><span>Área privativa vendável</span><strong>{n(feas.areaPrivativa)} m²</strong><small>{feas.unidades ? `≈ ${n(feas.unidades)} unid. de ${n(feas.areaUnidade)} m² (${product?.label})` : 'escolha uma tipologia'}</small></div>
                <div><span>VGV potencial</span><strong>{compact(feas.vgv)}</strong><small>{feas.precoM2 ? money(feas.precoM2) + '/m² da tipologia' : 'sem R$/m² de referência'}</small></div>
                <div><span>Valor máximo do terreno</span><strong className={feas.valorResidual != null && feas.valorResidual < 0 ? 'up' : 'down'}>{feas.valorResidual == null ? 'informe custo de obra' : compact(feas.valorResidual)}</strong>
                  <small>{feas.valorResidual != null ? `VGV − obra ${compact(feas.custoObra)} − despesas ${compact(feas.despesas)} − lucro ${compact(feas.lucro)}` : 'método residual'}</small></div>
                {feas.precoPedido != null && feas.valorResidual != null && (
                  <div className={'verdict-line ' + (feas.precoPedido <= feas.valorResidual ? 'good' : 'risk')}>
                    {feas.precoPedido <= feas.valorResidual
                      ? `O preço pedido (${compact(feas.precoPedido)}) cabe na conta: ${pct(1 - feas.precoPedido / feas.valorResidual)} abaixo do valor máximo.`
                      : `O preço pedido (${compact(feas.precoPedido)}) está ${pct(feas.precoPedido / feas.valorResidual - 1)} acima do valor máximo para o lucro alvo.`}
                    {feas.incidencia != null && ` Incidência do terreno no VGV: ${pct(feas.incidencia)}.`}
                  </div>
                )}
              </div>
            ) : <p className="hint-line"><Info size={14} />Informe a área do terreno e o coeficiente de aproveitamento (CA) da zona para calcular o potencial.</p>}
            <p className="small muted">Estimativa de viabilidade preliminar. Não substitui a consulta de viabilidade oficial, o levantamento topográfico e o estudo de massa.</p>
          </section>

          {/* Atalhos */}
          <section className="terrain-next">
            <Button variant="outline" onClick={() => setPoint(null)}><Search size={15} />Limpar e escolher outro</Button>
            <Button onClick={createProject}><FolderPlus size={15} />Criar projeto com este terreno<ArrowUpRight size={15} /></Button>
          </section>
        </>
      )}
      {point && !study && <p className="small muted"><Home size={14} /> Carregando dados de {city}…</p>}
      {point && a && a.region.length === 0 && (
        <p className="insight-note"><Building2 size={13} /> {city} ainda não tem anúncios publicados no Hub. Prefeitura e IBGE funcionam; o mercado aparece quando chegarem as coletas.</p>
      )}
        </div>
      </div>
    </div>
  );
}

function poiLabel(c: string) {
  const map: Record<string, string> = {restaurant: 'restaurantes', school: 'escolas', supermarket: 'mercados', pharmacy: 'farmácias', fitness_centre: 'academias', hospital: 'hospitais', university: 'universidades', clinic: 'clínicas', park: 'parques', bus_station: 'terminais'};
  return map[c] || c;
}
