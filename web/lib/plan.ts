/**
 * Cronograma de execução do Hub (entrega completa em 05/03/2027).
 * Fonte única para o Painel da diretoria e para a aba Geral > Progresso.
 * Atualize `status` de cada entrega a cada publicação.
 */
export type ItemStatus = 'feito' | 'andamento' | 'pendente' | 'diretoria';
export type PlanItem = {titulo: string; status: ItemStatus; nota?: string};
export type Milestone = {fase: string; titulo: string; inicio: string; fim: string; itens: PlanItem[]; portao?: string};

export const PLAN_UPDATED = '2026-12-01';
export const PLAN_END = '2027-03-05';

export const PLAN: Milestone[] = [
  {fase: '0', titulo: 'Preparação', inicio: '2026-12-01', fim: '2026-12-05', itens: [
    {titulo: 'Aprovar custo da coleta (US$ 37,20 por semana)', status: 'diretoria'},
    {titulo: 'Cadastrar o token da Apify no GitHub', status: 'diretoria', nota: 'Segredo APIFY_TOKEN em Settings > Secrets and variables > Actions'},
    {titulo: 'Confirmar com a Brain o formato de exportação', status: 'diretoria', nota: 'Planilha ou API'},
    {titulo: 'Lista de usuários e perfis para o login', status: 'diretoria'},
  ]},
  {fase: '1', titulo: 'Base confiável', inicio: '2026-12-07', fim: '2027-01-08', portao: '4 coletas completas e equipe usando o login', itens: [
    {titulo: 'Estudo de terreno com mapa, prefeitura e IBGE', status: 'feito'},
    {titulo: 'Assistente de projeto e parecer automático', status: 'feito'},
    {titulo: 'Painel da diretoria com as 6 cidades', status: 'feito'},
    {titulo: 'Relatório para comitê (salvar em PDF)', status: 'feito'},
    {titulo: 'Simulador de coletas, documentação e progresso', status: 'feito'},
    {titulo: 'Coleta semanal automática nas 6 cidades', status: 'andamento', nota: 'Código pronto; começa quando o token for cadastrado'},
    {titulo: 'Relatório semanal de qualidade da base', status: 'andamento', nota: 'Pronto; sai a cada coleta'},
    {titulo: 'Login e base compartilhada', status: 'pendente'},
    {titulo: 'Parâmetros urbanísticos por zona (CA, TO, altura)', status: 'pendente'},
    {titulo: 'CUB atualizado automaticamente', status: 'pendente'},
  ]},
  {fase: '2', titulo: 'Lançamentos e finanças', inicio: '2027-01-11', fim: '2027-02-05', portao: 'VSO em 2 cidades e 1º terreno levado ao comitê', itens: [
    {titulo: 'Dados da Brain no Hub: lançamentos, VSO e estoque', status: 'pendente'},
    {titulo: 'Fluxo de caixa mensal com TIR, VPL e exposição', status: 'pendente'},
    {titulo: 'Funil de terrenos (landbank)', status: 'pendente'},
    {titulo: 'Transações por ITBI onde houver', status: 'pendente'},
  ]},
  {fase: '3', titulo: 'Demanda e IA', inicio: '2027-02-08', fim: '2027-03-05', itens: [
    {titulo: 'Demanda por setor censitário', status: 'pendente'},
    {titulo: 'Agente de IA no Hub', status: 'pendente'},
    {titulo: 'Terrenos sugeridos pelo perfil', status: 'pendente'},
    {titulo: 'Estudo de massa e alertas no raio', status: 'pendente'},
  ]},
];

const day = (iso: string) => Date.parse(iso + 'T12:00:00Z');
export function planStatus(m: Milestone, today = new Date()) {
  const t = today.getTime(), a = day(m.inicio), b = day(m.fim) + 12 * 3600e3;
  if (t > b) return {label: 'Período encerrado', state: 'done' as const, progress: 1};
  if (t < a) return {label: 'Próxima', state: 'next' as const, progress: 0};
  return {label: 'Em andamento', state: 'now' as const, progress: Math.max(0, Math.min(1, (t - a) / (b - a)))};
}
/** Avanço do plano: feito = 1, em andamento = 0,5. Itens que dependem da diretoria não contam como entrega técnica. */
export function planProgress(plan = PLAN) {
  const items = plan.flatMap((m) => m.itens).filter((i) => i.status !== 'diretoria');
  const score = items.reduce((s, i) => s + (i.status === 'feito' ? 1 : i.status === 'andamento' ? 0.5 : 0), 0);
  return {done: items.filter((i) => i.status === 'feito').length, total: items.length, pct: items.length ? score / items.length : 0};
}
export const fmt = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
