'use client';
import {useEffect, useState} from 'react';
import {ArrowUpRight, CalendarCheck, Database, Flag, Printer, RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Listing, cities, median} from '@/lib/domain';
import {replay} from '@/lib/market';
import {request} from '@/lib/browser';
import {collectionIndex} from '@/lib/pages-api';
import {affordablePrice} from '@/lib/terrain';
import {PLAN, PLAN_END, fmt, planStatus} from '@/lib/plan';
import rendaMunicipios from '@/lib/renda-municipios.json';

const n = (v: number | null | undefined, d = 0) => (v == null ? '—' : v.toLocaleString('pt-BR', {maximumFractionDigits: d}));
const money = (v: number | null | undefined, d = 0) => (v == null ? '—' : v.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL', maximumFractionDigits: d, minimumFractionDigits: d}));
const compact = (v: number | null | undefined) =>
  v == null ? '—' : v >= 1e6 ? 'R$ ' + (v / 1e6).toLocaleString('pt-BR', {maximumFractionDigits: 2}) + ' mi' : 'R$ ' + (v / 1e3).toLocaleString('pt-BR', {maximumFractionDigits: 0}) + ' mil';
const pct = (v: number | null | undefined) => (v == null ? '—' : (v * 100).toLocaleString('pt-BR', {maximumFractionDigits: 1}) + '%');
const m2 = (rows: Listing[]) => median(rows.filter((r) => r.area_m2).map((r) => r.preco / r.area_m2!));

type CityRow = {
  name: string; uf: string; population: number | null; rendaMedia: number | null; rendaMediana: number | null;
  sale: number; rent: number; saleM2: number | null; rentM2: number | null; ticket: number | null; yieldYear: number | null;
  anosRenda: number | null; acessivel: number | null; base: string; baseState: 'weekly' | 'initial' | 'empty'; located: number;
};

async function loadCity(name: string, index: any): Promise<CityRow> {
  const info = cities.find((c) => c.name === name)!;
  const [ref, hub, ibge] = await Promise.allSettled([
    request('/reference/market.json?city=' + encodeURIComponent(name)),
    request('/api/hub?city=' + encodeURIComponent(name)),
    request('/api/public', {op: 'ibge', city: name}),
  ]);
  const reference = ref.status === 'fulfilled' && ref.value ? ref.value : {listings: [], batches: []};
  const own = hub.status === 'fulfilled' ? hub.value.listings || [] : [];
  const current = replay(reference.batches || [], [...(reference.listings || []), ...own]).current;
  const apts = current.filter((r: Listing) => r.tipo === 'apartamento');
  const sale = apts.filter((r: Listing) => r.finalidade === 'venda'), rent = apts.filter((r: Listing) => r.finalidade === 'aluguel');
  const saleM2 = sale.length >= 5 ? m2(sale) : null, rentM2 = rent.filter((r: Listing) => r.area_m2).length >= 3 ? m2(rent) : null;
  const ticket = sale.length >= 5 ? median(sale.map((r: Listing) => r.preco)) : null;
  const renda = (rendaMunicipios as any).municipios[info.code] || null;
  const acessivel = renda?.renda_mediana ? affordablePrice(renda.renda_mediana) : null;
  const entry = index?.cidades?.[name];
  const last = current.reduce((v: string, r: Listing) => (r.data_coleta > v ? r.data_coleta : v), '');
  return {
    name, uf: info.uf,
    population: ibge.status === 'fulfilled' ? ibge.value?.population ?? null : null,
    rendaMedia: renda?.renda_media ?? null, rendaMediana: renda?.renda_mediana ?? null,
    sale: sale.length, rent: rent.length, saleM2, rentM2, ticket,
    yieldYear: saleM2 && rentM2 ? (rentM2 * 12) / saleM2 : null,
    anosRenda: ticket && renda?.renda_mediana ? ticket / (renda.renda_mediana * 12) : null,
    acessivel,
    base: entry ? 'Coleta semanal · ' + fmt(entry.ultima_coleta) : last ? 'Base inicial · ' + new Date(last).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : 'Aguardando 1ª coleta',
    baseState: entry ? 'weekly' : last ? 'initial' : 'empty',
    located: apts.filter((r: Listing) => r.latitude != null).length,
  };
}

export default function BoardOverview({onOpenCity}: {onOpenCity: (city: string, tab: string) => void}) {
  const [rows, setRows] = useState<CityRow[] | null>(null);
  const [error, setError] = useState('');
  const [stamp, setStamp] = useState(0);
  useEffect(() => {
    let stop = false;
    setRows(null);
    collectionIndex()
      .then((index) => Promise.all(cities.map((c) => loadCity(c.name, index))))
      .then((r) => { if (!stop) setRows(r); })
      .catch(() => { if (!stop) setError('Não foi possível montar o comparativo agora. Tente atualizar.'); });
    return () => { stop = true; };
  }, [stamp]);

  const totalSale = rows?.reduce((s, r) => s + r.sale, 0) ?? 0;
  const totalRent = rows?.reduce((s, r) => s + r.rent, 0) ?? 0;
  const weekly = rows?.filter((r) => r.baseState === 'weekly').length ?? 0;
  const ranked = rows ? [...rows].filter((r) => r.saleM2 != null) : [];
  const maxM2 = Math.max(1, ...ranked.map((r) => r.saleM2!));
  const today = new Date();
  const current = PLAN.find((m) => planStatus(m, today).state === 'now') ?? PLAN.find((m) => planStatus(m, today).state === 'next') ?? PLAN.at(-1)!;
  const daysLeft = Math.max(0, Math.ceil((Date.parse(PLAN_END + 'T23:59:59Z') - today.getTime()) / 864e5));

  return (
    <div className="board">
      <section className="board-hero">
        <div>
          <span className="eyebrow">PAINEL DA DIRETORIA</span>
          <h1>Seis praças, uma leitura: onde o apartamento vende melhor e a que preço</h1>
          <p>Curitiba, Londrina, Maringá, Sorocaba, Campinas e Campo Grande, lado a lado. Só apartamentos, preços anunciados, renda do Censo 2022.</p>
        </div>
        <div className="board-actions">
          <Button variant="outline" size="sm" onClick={() => setStamp((s) => s + 1)}><RefreshCw size={14} />Atualizar</Button>
          <Button size="sm" onClick={() => window.print()}><Printer size={14} />Relatório para comitê</Button>
        </div>
      </section>

      <div className="board-kpis">
        <div><span>Cidades monitoradas</span><strong>6</strong><small>{n(weekly)} com coleta semanal ativa</small></div>
        <div><span>Apartamentos à venda na base</span><strong>{rows ? n(totalSale) : '…'}</strong><small>{rows ? n(totalRent) + ' para alugar' : 'carregando'}</small></div>
        <div><span>Entrega completa do plano</span><strong>{fmt(PLAN_END)}</strong><small>{n(daysLeft)} dias · fase atual: {current.titulo}</small></div>
      </div>

      {error && <p className="form-error">{error}</p>}

      <section className="panel board-table-panel">
        <div className="panel-heading"><div><span className="eyebrow">COMPARATIVO DE PRAÇAS</span><h2>Apartamentos por cidade</h2>
          <p className="small muted">Indicadores com pelo menos 5 anúncios de venda ou 3 de aluguel com área. “Anos de renda” = ticket mediano ÷ renda anual mediana do responsável pelo domicílio.</p></div></div>
        <div className="radar-scroll">
          <table className="radar-table board-table">
            <thead><tr><th>Cidade</th><th>Base de dados</th><th>Venda</th><th>R$/m² venda</th><th>Ticket mediano</th><th>Aluguel</th><th>R$/m² aluguel</th><th>Rentab. bruta</th><th>Renda mediana</th><th>Anos de renda</th><th aria-label="Abrir" /></tr></thead>
            <tbody>
              {(rows ?? cities.map((c) => null)).map((r, i) => r ? (
                <tr key={r.name}>
                  <th scope="row"><span>{r.name}</span><small>{r.uf} · {n(r.population)} hab.</small></th>
                  <td className="left"><span className={'base-chip ' + r.baseState}>{r.base}</span></td>
                  <td>{n(r.sale)}</td>
                  <td><span className="m2-cell">{money(r.saleM2)}{r.saleM2 && <i style={{width: (100 * r.saleM2) / maxM2 + '%'}} />}</span></td>
                  <td>{compact(r.ticket)}</td>
                  <td>{n(r.rent)}</td>
                  <td>{money(r.rentM2, 2)}</td>
                  <td>{r.yieldYear == null ? '—' : <span className="yield-chip">{pct(r.yieldYear)}</span>}</td>
                  <td>{money(r.rendaMediana)}</td>
                  <td>{r.anosRenda == null ? '—' : n(r.anosRenda, 1)}</td>
                  <td><Button variant="ghost" size="icon" aria-label={'Abrir ' + r.name} onClick={() => onOpenCity(r.name, 'overview')}><ArrowUpRight size={16} /></Button></td>
                </tr>
              ) : (
                <tr key={i}><th scope="row"><span>{cities[i].name}</span></th><td className="left" colSpan={10}><span className="muted small">Carregando…</span></td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted">Preços pedidos nos anúncios, não valores de venda. Cidades sem anúncios mostram só território e renda até a primeira coleta semanal.</p>
      </section>

      <div className="board-grid">
        <section className="panel">
          <span className="eyebrow"><CalendarCheck size={12} /> PLANO DE EXECUÇÃO</span>
          <h2>Tudo entregue até {fmt(PLAN_END)}</h2>
          <ol className="plan-list">
            {PLAN.map((m) => {
              const st = planStatus(m, today);
              return (
                <li key={m.fase} className={st.state}>
                  <div className="plan-head"><strong>{m.fase === '0' ? '' : 'Fase ' + m.fase + ' · '}{m.titulo}</strong><span>{fmt(m.inicio)} a {fmt(m.fim)}</span></div>
                  <i className="plan-bar"><b style={{width: st.progress * 100 + '%'}} /></i>
                  <small>{st.label} · {m.itens.filter((i) => i.status === 'feito').length} de {m.itens.length} entregas prontas</small>
                  {m.portao && <small className="plan-gate"><Flag size={11} /> Portão: {m.portao}</small>}
                </li>
              );
            })}
          </ol>
        </section>
        <section className="panel">
          <span className="eyebrow"><Database size={12} /> COMO LER</span>
          <h2>Perguntas que o painel responde</h2>
          <ul className="board-questions">
            <li><b>Onde o m² é mais caro?</b> Coluna R$/m² venda: a barra compara as praças entre si.</li>
            <li><b>Onde investir para alugar?</b> Rentabilidade bruta anunciada: aluguel por m² × 12 ÷ venda por m².</li>
            <li><b>O público local compra o produto?</b> Anos de renda: acima de 8 indica ticket distante da renda típica da cidade.</li>
            <li><b>Quanto a base é confiável?</b> Coleta semanal ativa é a referência; base inicial é uma fotografia única.</li>
          </ul>
          <div className="board-links"><Button variant="outline" size="sm" onClick={() => onOpenCity('Curitiba', 'terrain')}>Estudar um terreno<ArrowUpRight size={14} /></Button><Button variant="outline" size="sm" onClick={() => onOpenCity('', 'geral')}>Simulador, documentação e progresso<ArrowUpRight size={14} /></Button></div>
        </section>
      </div>
    </div>
  );
}
