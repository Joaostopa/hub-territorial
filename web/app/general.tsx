'use client';
import {useMemo, useState} from 'react';
import {AlertTriangle, BookOpen, Calculator, CheckCircle2, CircleDashed, Clock, Copy, Flag, Gauge, Loader2, UserCheck} from 'lucide-react';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '@/components/ui/tabs';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {cities} from '@/lib/domain';
import {PLAN, PLAN_END, PLAN_UPDATED, fmt, planProgress, planStatus, type ItemStatus} from '@/lib/plan';

const usd = (v: number, d = 2) => 'US$ ' + v.toLocaleString('pt-BR', {minimumFractionDigits: d, maximumFractionDigits: d});
const brl = (v: number) => v.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL', maximumFractionDigits: 0});
const int = (v: number) => v.toLocaleString('pt-BR', {maximumFractionDigits: 0});
const num = (s: string) => { const x = Number(String(s).replace(/\./g, '').replace(',', '.')); return Number.isFinite(x) && x >= 0 ? x : 0; };

const FREQ = [
  {id: 'semanal', label: 'Semanal', porAno: 52},
  {id: 'quinzenal', label: 'Quinzenal', porAno: 26},
  {id: 'mensal', label: 'Mensal', porAno: 12},
];

/* ------------------------------------------------------------------ simulador */

function Simulator() {
  const [selected, setSelected] = useState<string[]>(cities.map((c) => c.name));
  const [venda, setVenda] = useState(2000);
  const [aluguel, setAluguel] = useState(1000);
  const [freq, setFreq] = useState('semanal');
  const [porAnuncio, setPorAnuncio] = useState('0,002');
  const [porExecucao, setPorExecucao] = useState('0,10');
  const [cambio, setCambio] = useState('');
  const [banco, setBanco] = useState(true);
  const [conversas, setConversas] = useState(500);
  const [porConversa, setPorConversa] = useState(0.15);
  const [copied, setCopied] = useState(false);

  const r = useMemo(() => {
    const pa = num(porAnuncio), pe = num(porExecucao);
    const execs = (venda > 0 ? 1 : 0) + (aluguel > 0 ? 1 : 0);
    const porCidade = (venda + aluguel) * pa + execs * pe;
    const porColeta = porCidade * selected.length;
    const coletasAno = FREQ.find((f) => f.id === freq)!.porAno;
    const coletaMes = (porColeta * coletasAno) / 12, coletaAno = porColeta * coletasAno;
    const bancoMes = banco ? 25 : 0, iaMes = conversas * porConversa;
    const totalMes = coletaMes + bancoMes + iaMes;
    return {pa, pe, execs, porCidade, porColeta, coletasAno, coletaMes, coletaAno, bancoMes, iaMes, totalMes, totalAno: totalMes * 12, anunciosAno: (venda + aluguel) * selected.length * coletasAno};
  }, [selected, venda, aluguel, freq, porAnuncio, porExecucao, banco, conversas, porConversa]);
  const fx = num(cambio);
  const toggle = (c: string) => setSelected((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]));
  const configJson = JSON.stringify({buscas: [
    {id: 'venda-apartamento', finalidade: 'venda', business: 'SALE', propertyType: 'APARTMENT', tipo: 'apartamento', maxItems: venda},
    {id: 'aluguel-apartamento', finalidade: 'aluguel', business: 'RENTAL', propertyType: 'APARTMENT', tipo: 'apartamento', maxItems: aluguel},
  ].filter((b) => b.maxItems > 0), cidades: selected, frequencia: freq}, null, 2);

  return (
    <div className="sim">
      <div className="sim-grid">
        <section className="panel">
          <span className="eyebrow">PACOTE DE COLETA</span>
          <h2>Monte o cenário</h2>
          <div className="field">Cidades
            <div className="chip-row" role="group" aria-label="Cidades na coleta">
              {cities.map((c) => <button key={c.name} type="button" aria-pressed={selected.includes(c.name)} onClick={() => toggle(c.name)}>{c.name}</button>)}
            </div>
          </div>
          <label className="field">Apartamentos à venda por cidade por coleta: <b>{int(venda)}</b>
            <input type="range" min={0} max={10000} step={250} value={venda} onChange={(e) => setVenda(Number(e.target.value))} className="price-slider" />
          </label>
          <label className="field">Apartamentos para alugar por cidade por coleta: <b>{int(aluguel)}</b>
            <input type="range" min={0} max={5000} step={250} value={aluguel} onChange={(e) => setAluguel(Number(e.target.value))} className="price-slider" />
          </label>
          <div className="field">Frequência
            <div className="segmented">
              {FREQ.map((f) => <button key={f.id} type="button" aria-pressed={freq === f.id} onClick={() => setFreq(f.id)}>{f.label}</button>)}
            </div>
          </div>
          <div className="form-row">
            <label className="field">Tarifa por anúncio (US$)<Input inputMode="decimal" value={porAnuncio} onChange={(e) => setPorAnuncio(e.target.value)} /></label>
            <label className="field">Tarifa por execução (US$)<Input inputMode="decimal" value={porExecucao} onChange={(e) => setPorExecucao(e.target.value)} /></label>
          </div>
          <label className="field">Câmbio (R$ por US$), opcional<Input inputMode="decimal" value={cambio} onChange={(e) => setCambio(e.target.value)} placeholder="Ex.: o câmbio do dia" /></label>
          <span className="eyebrow">OUTROS CUSTOS DA PLATAFORMA</span>
          <label className="check-line"><input type="checkbox" checked={banco} onChange={(e) => setBanco(e.target.checked)} /> Banco com login da equipe (até US$ 25 por mês)</label>
          <label className="field">Conversas com o agente de IA por mês: <b>{int(conversas)}</b>
            <input type="range" min={0} max={3000} step={50} value={conversas} onChange={(e) => setConversas(Number(e.target.value))} className="price-slider" />
          </label>
          <label className="field">Custo médio por conversa: <b>{usd(porConversa)}</b>
            <input type="range" min={0.05} max={0.3} step={0.01} value={porConversa} onChange={(e) => setPorConversa(Number(e.target.value))} className="price-slider" />
          </label>
        </section>

        <div className="sim-results">
          <div className="sim-kpis">
            <div className="hl"><span>Coleta por mês</span><strong>{usd(r.coletaMes)}</strong>{fx > 0 && <small>{brl(r.coletaMes * fx)}</small>}</div>
            <div><span>Por coleta ({selected.length} cidades)</span><strong>{usd(r.porColeta)}</strong>{fx > 0 && <small>{brl(r.porColeta * fx)}</small>}</div>
            <div><span>Coleta por ano</span><strong>{usd(r.coletaAno, 0)}</strong>{fx > 0 && <small>{brl(r.coletaAno * fx)}</small>}</div>
            <div><span>Plataforma completa por mês</span><strong>{usd(r.totalMes)}</strong><small>{fx > 0 ? brl(r.totalMes * fx) + ' · ' : ''}{usd(r.totalAno, 0)} por ano</small></div>
          </div>
          <section className="panel">
            <span className="eyebrow">POR CIDADE</span>
            <table className="radar-table">
              <thead><tr><th>Cidade</th><th>Anúncios por coleta</th><th>Por coleta</th><th>Por mês</th><th>Por ano</th></tr></thead>
              <tbody>
                {selected.map((c) => (
                  <tr key={c}><th scope="row"><span>{c}</span></th><td>{int(venda + aluguel)}</td><td>{usd(r.porCidade)}</td><td>{usd((r.porCidade * r.coletasAno) / 12)}</td><td>{usd(r.porCidade * r.coletasAno)}</td></tr>
                ))}
                <tr className="sim-total"><th scope="row"><span>Total</span></th><td>{int((venda + aluguel) * selected.length)}</td><td>{usd(r.porColeta)}</td><td>{usd(r.coletaMes)}</td><td>{usd(r.coletaAno)}</td></tr>
              </tbody>
            </table>
            <p className="small muted">Conta: anúncios × {usd(r.pa, 3)} + {r.execs} execuções × {usd(r.pe)} por cidade, {r.coletasAno} coletas por ano ({int(r.anunciosAno)} anúncios por ano). Valores máximos: cidade com menos anúncios que o limite paga menos.</p>
          </section>
          <section className="panel">
            <span className="eyebrow">LEITURA DO CENÁRIO</span>
            <ul className="sim-notes">
              {freq !== 'semanal' && <li><AlertTriangle size={14} /> Com coleta {freq}, vendas estimadas e tempo de anúncio ficam menos precisos: um imóvel pode entrar e sair entre duas coletas.</li>}
              {venda < 1500 && venda > 0 && <li><AlertTriangle size={14} /> Abaixo de 1.500 anúncios de venda, cidades grandes como Curitiba e Campinas dificilmente terão a busca completa, e sem busca completa não há venda estimada.</li>}
              {aluguel === 0 && <li><AlertTriangle size={14} /> Sem aluguel, a rentabilidade bruta e o apelo para investidor deixam de ser calculados.</li>}
              <li><CheckCircle2 size={14} /> Cada cidade a mais soma {usd((r.porCidade * r.coletasAno) / 12)} por mês.</li>
              <li><CheckCircle2 size={14} /> A Brain já é assinada e não entra nesta conta.</li>
            </ul>
            <details className="sim-config">
              <summary>Configuração para a coleta (coleta/config.json)</summary>
              <pre>{configJson}</pre>
              <Button variant="outline" size="sm" onClick={() => { navigator.clipboard?.writeText(configJson).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined); }}><Copy size={14} />{copied ? 'Copiado' : 'Copiar'}</Button>
              <p className="small muted">O pacote em uso é alterado por pull request no repositório, com registro da mudança.</p>
            </details>
          </section>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ documentação */

const DOCS: {id: string; titulo: string; corpo: React.ReactNode}[] = [
  {id: 'visao', titulo: 'Visão geral', corpo: <>
    <p>O Hub Territorial é a plataforma de inteligência de mercado e de terrenos da incorporadora. Ele reúne anúncios de apartamentos à venda e para alugar, dados de lançamentos da Brain, cadastro das prefeituras e o Censo do IBGE para responder se um terreno vale a pena e qual produto lançar nele.</p>
    <ul><li><b>Cidades:</b> Curitiba (piloto), Londrina, Maringá, Sorocaba, Campinas e Campo Grande.</li><li><b>Produto analisado:</b> apartamentos (prédios), venda e aluguel.</li><li><b>Endereço:</b> joaostopa.github.io/hub-territorial · código em Joaostopa/hub-territorial.</li></ul>
  </>},
  {id: 'telas', titulo: 'Telas e funcionalidades', corpo: <>
    <table className="doc-table"><thead><tr><th>Tela</th><th>Para que serve</th></tr></thead><tbody>
      <tr><td>Painel da diretoria</td><td>Comparativo das 6 cidades: oferta, R$/m² de venda e aluguel, ticket, rentabilidade, renda e anos de renda, situação da base e andamento do plano.</td></tr>
      <tr><td>Visão executiva</td><td>Resumo de uma cidade: oferta, preços medianos, venda × aluguel, radar de bairros, mix por dormitórios, idade dos anúncios e movimento semanal.</td></tr>
      <tr><td>Estudo de terreno</td><td>Clique no mapa ou busque o endereço: zona e lote da prefeitura, mercado no raio, renda do bairro, ranking de tipologias, potencial construtivo e valor máximo do terreno.</td></tr>
      <tr><td>Mapa de mercado</td><td>Anúncios, bairros e entorno no mapa, com círculo de análise.</td></tr>
      <tr><td>IBGE e bairros</td><td>Perfil do município e comparação entre bairros (população, domicílios, renda).</td></tr>
      <tr><td>Evolução do mercado</td><td>Série das coletas: oferta, vendas e locações estimadas, R$/m².</td></tr>
      <tr><td>Empreendimentos e Ofertas</td><td>Catálogo de lançamentos por construtora e lista filtrável de anúncios.</td></tr>
      <tr><td>Projetos</td><td>Assistente em 5 etapas (onde, produto, preço, viabilidade, resumo) e painel de cada projeto com parecer, comparáveis e VGV.</td></tr>
      <tr><td>Relatório para comitê</td><td>Botão no Painel, no Estudo de terreno e em cada Projeto: abre a impressão em formato de relatório; escolha “Salvar como PDF”.</td></tr>
      <tr><td>Geral</td><td>Simulador de coletas, esta documentação e o progresso do plano.</td></tr>
    </tbody></table>
  </>},
  {id: 'fontes', titulo: 'Fontes de dados', corpo: <>
    <table className="doc-table"><thead><tr><th>Dado</th><th>Fonte</th><th>Atualização</th></tr></thead><tbody>
      <tr><td>Apartamentos à venda e para alugar</td><td>VivaReal e ZAP, pelo coletor da Apify</td><td>Semanal</td></tr>
      <tr><td>Lançamentos, VSO e estoque</td><td>Brain Inteligência Estratégica (assinatura)</td><td>Trimestral (fase 2)</td></tr>
      <tr><td>Zoneamento e lote</td><td>GeoCuritiba/IPPUC e SIGLON/IPPUL (Londrina)</td><td>Ao vivo</td></tr>
      <tr><td>Bairros, população, domicílios e renda</td><td>IBGE, Censo 2022</td><td>Fixo</td></tr>
      <tr><td>Endereços e entorno</td><td>OpenStreetMap</td><td>Ao vivo</td></tr>
    </tbody></table>
  </>},
  {id: 'coleta', titulo: 'Coleta semanal', corpo: <>
    <p>Toda segunda-feira às 03:00 (Brasília) o Hub roda o mesmo pacote em cada cidade: <b>2.000 apartamentos à venda e 1.000 para alugar</b>, com cidade e UF exatas, tipo apartamento e portais VivaReal e ZAP juntos. Mesmos filtros e limites toda semana permitem comparar semanas e cidades.</p>
    <ul><li>A busca só conta como <b>completa</b> quando volta abaixo do limite, ou seja, cobriu todo o estoque do filtro.</li><li>O pacote fica em <code>coleta/config.json</code>; qualquer mudança é registrada com data e motivo.</li><li>Cada execução tem teto de gasto na Apify. O custo do pacote está no Simulador.</li></ul>
  </>},
  {id: 'qualidade', titulo: 'Qualidade da base', corpo: <ol>
    <li><b>Validação na entrada:</b> rejeita anúncio de outra cidade, de outro tipo, sem preço, com área impossível ou link de outro portal.</li>
    <li><b>Contatos removidos</b> de títulos e descrições.</li>
    <li><b>Sem duplicados:</b> o mesmo anúncio em VivaReal e ZAP vira um registro.</li>
    <li><b>Completa ou parcial, nunca misturada:</b> só a completa gera venda estimada.</li>
    <li><b>Localização:</b> coordenada a mais de 40 km da cidade é descartada.</li>
    <li><b>Relatório semanal:</b> recebidos, aceitos, rejeitados por motivo, duplicados e buscas completas, por cidade.</li>
  </ol>},
  {id: 'metodo', titulo: 'Como os indicadores são calculados', corpo: <>
    <p>Todos os preços são <b>preços pedidos nos anúncios</b>, não valores de venda. Usamos medianas para que poucos anúncios extremos não distorçam o resultado.</p>
    <table className="doc-table"><thead><tr><th>Indicador</th><th>Cálculo</th></tr></thead><tbody>
      <tr><td>R$/m²</td><td>Mediana de preço ÷ área privativa (mínimo de 5 anúncios).</td></tr>
      <tr><td>Rentabilidade bruta</td><td>R$/m² de aluguel × 12 ÷ R$/m² de venda.</td></tr>
      <tr><td>Anos de renda</td><td>Ticket mediano ÷ (renda mediana mensal do responsável × 12).</td></tr>
      <tr><td>Vendas estimadas</td><td>Anúncio que some entre duas coletas completas; se reaparece, a estimativa é revertida.</td></tr>
      <tr><td>Faixa de preço</td><td>1º quartil, mediana e 3º quartil do R$/m² dos comparáveis × área do produto.</td></tr>
      <tr><td>Comparáveis</td><td>Mesmo tipo, mesma faixa de dormitórios e área até 25% maior ou menor.</td></tr>
      <tr><td>Preço compatível com a renda</td><td>Parcela de 30% da renda mediana, 360 meses, 11,5% ao ano, 20% de entrada.</td></tr>
      <tr><td>Valor máximo do terreno</td><td>VGV − obra − despesas − lucro alvo (método residual).</td></tr>
      <tr><td>Ranking de tipologias</td><td>Pontua oferta concorrente, R$/m² da tipologia e aderência à renda.</td></tr>
    </tbody></table>
  </>},
  {id: 'operacao', titulo: 'Operação e publicação', corpo: <ul>
    <li>O site é publicado pelo GitHub Pages a partir da pasta <code>docs/</code>, a cada aprovação na branch principal.</li>
    <li>A coleta roda pelo workflow “Coleta semanal” e só executa com o segredo <code>APIFY_TOKEN</code> cadastrado.</li>
    <li>Projetos e terrenos ficam no navegador de quem cadastrou até o login da fase 1; use Exportar para backup.</li>
    <li>Tokens nunca ficam no código, no site ou no chat.</li>
  </ul>},
  {id: 'limites', titulo: 'Limitações conhecidas', corpo: <ul>
    <li>Preço pedido não é preço de venda, até haver ITBI aberto ou dados da Brain.</li>
    <li>Tendência e vendas estimadas dependem de semanas de coleta.</li>
    <li>Consulta automática à prefeitura só em Curitiba (zona e lote) e Londrina (zona).</li>
    <li>Campinas e Sorocaba não têm malha oficial de bairros no Censo 2022.</li>
    <li>A renda do IBGE é a do responsável pelo domicílio; a renda familiar costuma ser maior.</li>
  </ul>},
  {id: 'glossario', titulo: 'Glossário', corpo: <table className="doc-table"><tbody>
    <tr><td>VSO</td><td>Vendas sobre oferta no período.</td></tr>
    <tr><td>VGV</td><td>Valor geral de vendas: preço × unidades.</td></tr>
    <tr><td>CA / TO</td><td>Coeficiente de aproveitamento / taxa de ocupação do terreno.</td></tr>
    <tr><td>CUB</td><td>Custo unitário básico da construção (Sinduscon).</td></tr>
    <tr><td>ITBI</td><td>Imposto de transmissão; traz o valor declarado da venda.</td></tr>
    <tr><td>Busca completa</td><td>Coleta que cobriu todo o estoque do filtro.</td></tr>
  </tbody></table>},
];

function Documentation() {
  const [q, setQ] = useState('');
  const visible = DOCS.filter((d) => !q || (d.titulo + ' ' + d.id).toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="docs-layout">
      <nav className="docs-index" aria-label="Seções da documentação">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar seções" aria-label="Filtrar seções da documentação" />
        {DOCS.map((d) => <a key={d.id} href={'#doc-' + d.id}>{d.titulo}</a>)}
      </nav>
      <div className="docs-body">
        {visible.map((d) => <section key={d.id} id={'doc-' + d.id} className="panel doc-section"><h2>{d.titulo}</h2>{d.corpo}</section>)}
        {!visible.length && <p className="muted">Nada encontrado para “{q}”.</p>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ progresso */

const STATUS: Record<ItemStatus, {label: string; icon: React.ReactNode}> = {
  feito: {label: 'Entregue', icon: <CheckCircle2 size={15} />},
  andamento: {label: 'Em andamento', icon: <Loader2 size={15} />},
  pendente: {label: 'A fazer', icon: <CircleDashed size={15} />},
  diretoria: {label: 'Depende da diretoria', icon: <UserCheck size={15} />},
};

function Progress() {
  const today = new Date();
  const prog = planProgress();
  const start = Date.parse(PLAN[0].inicio + 'T00:00:00Z'), end = Date.parse(PLAN_END + 'T23:59:59Z');
  const elapsed = Math.max(0, Math.min(1, (today.getTime() - start) / (end - start)));
  const daysLeft = Math.max(0, Math.ceil((end - today.getTime()) / 864e5));
  const current = PLAN.find((m) => planStatus(m, today).state === 'now') ?? PLAN.find((m) => planStatus(m, today).state === 'next') ?? PLAN.at(-1)!;
  const blockers = PLAN.flatMap((m) => m.itens).filter((i) => i.status === 'diretoria');
  const pos = (iso: string) => ((Date.parse(iso + 'T12:00:00Z') - start) / (end - start)) * 100;
  return (
    <div className="progress-tab">
      <div className="sim-kpis">
        <div className="hl"><span>Entregas concluídas</span><strong>{Math.round(prog.pct * 100)}%</strong><small>{prog.done} de {prog.total} entregas técnicas</small></div>
        <div><span>Previsão de término</span><strong>{fmt(PLAN_END)}</strong><small>{daysLeft} dias restantes</small></div>
        <div><span>Fase atual</span><strong>{current.fase === '0' ? current.titulo : 'Fase ' + current.fase}</strong><small>{current.fase === '0' ? 'até ' + fmt(current.fim) : current.titulo + ' · até ' + fmt(current.fim)}</small></div>
        <div><span>Pendências da diretoria</span><strong>{blockers.length}</strong><small>travam o início da coleta</small></div>
      </div>

      <section className="panel">
        <span className="eyebrow"><Clock size={12} /> LINHA DO TEMPO</span>
        <h2>De {fmt(PLAN[0].inicio)} a {fmt(PLAN_END)}</h2>
        <div className="timeline">
          {PLAN.map((m) => {
            const st = planStatus(m, today);
            return <div key={m.fase} className={'tl-band ' + st.state} style={{left: pos(m.inicio) + '%', width: Math.max(4, pos(m.fim) - pos(m.inicio)) + '%'}}><strong>{m.fase === '0' ? 'Prep.' : 'Fase ' + m.fase}</strong>{m.fase !== '0' && <small>{fmt(m.inicio).slice(0, 5)} a {fmt(m.fim).slice(0, 5)}</small>}</div>;
          })}
          <i className="tl-today" style={{left: elapsed * 100 + '%'}}><b>Hoje</b></i>
        </div>
        <p className="small muted">Atualizado em {fmt(PLAN_UPDATED)}. A cada publicação o status das entregas é revisado. Recesso considerado: só 25/12 e 01/01.</p>
      </section>

      {blockers.length > 0 && (
        <section className="panel blockers">
          <span className="eyebrow"><Flag size={12} /> PARA COMEÇAR A COLETA</span>
          <h2>O que depende da diretoria</h2>
          <ul>{blockers.map((b) => <li key={b.titulo}><UserCheck size={15} /><div><strong>{b.titulo}</strong>{b.nota && <small>{b.nota}</small>}</div></li>)}</ul>
        </section>
      )}

      <div className="phase-grid">
        {PLAN.filter((m) => m.fase !== '0').map((m) => {
          const st = planStatus(m, today);
          const done = m.itens.filter((i) => i.status === 'feito').length;
          return (
            <section key={m.fase} className={'panel phase-card ' + st.state}>
              <div className="phase-head"><div><span className="eyebrow">FASE {m.fase} · {st.label.toUpperCase()}</span><h3>{m.titulo}</h3></div><span className="phase-dates">{fmt(m.inicio)} a {fmt(m.fim)}</span></div>
              <i className="plan-bar"><b style={{width: (m.itens.length ? (done / m.itens.length) * 100 : 0) + '%'}} /></i>
              <small className="muted">{done} de {m.itens.length} entregas prontas</small>
              <ul className="item-list">{m.itens.map((i) => <li key={i.titulo} className={i.status}>{STATUS[i.status].icon}<div><span>{i.titulo}</span><small>{STATUS[i.status].label}{i.nota ? ' · ' + i.nota : ''}</small></div></li>)}</ul>
              {m.portao && <p className="plan-gate small"><Flag size={12} /> Portão ao fim da fase: {m.portao}</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ aba Geral */

export default function General() {
  const [tab, setTab] = useState('simulador');
  return (
    <div className="general">
      <section className="section-heading">
        <div><div className="eyebrow">GERAL</div><h1>Operação do Hub</h1><p className="muted">Simule o custo das coletas, consulte a documentação completa e acompanhe o andamento até a entrega de {fmt(PLAN_END)}.</p></div>
      </section>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="general-tabs">
          <TabsTrigger value="simulador"><Calculator size={15} />Simulador de coletas</TabsTrigger>
          <TabsTrigger value="documentacao"><BookOpen size={15} />Documentação</TabsTrigger>
          <TabsTrigger value="progresso"><Gauge size={15} />Progresso</TabsTrigger>
        </TabsList>
        <TabsContent value="simulador"><Simulator /></TabsContent>
        <TabsContent value="documentacao"><Documentation /></TabsContent>
        <TabsContent value="progresso"><Progress /></TabsContent>
      </Tabs>
    </div>
  );
}
