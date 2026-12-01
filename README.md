# Hub Territorial · Londrina e Curitiba

Projeto Python de coleta e análise imobiliária e apresentação estática responsiva em `docs/`.

## Novo piloto: Curitiba / Bacacheri

Abra `docs/curitiba/` na apresentação. Instruções completas: [CURITIBA_BACACHERI.md](CURITIBA_BACACHERI.md). Rotina nova: `curitiba_pipeline.py`; atalhos Windows: `coletar_curitiba.bat`, `sincronizar_curitiba.bat`, `iniciar_curitiba.bat`.

IBGE municipal e conveniências obtidos de fontes públicas. A base de anúncios de Curitiba começa vazia e precisa de coleta Apify ou importação real; não há 3.000 anúncios pré-carregados. Meta não é garantia de estoque. Endereços podem ser geocodificados com precisão identificada, usando chave Geoapify local opcional.


## Abrir a apresentação

A publicação ainda precisa ser ativada pelo proprietário em **Settings → Pages → Deploy from a branch → main → /docs → Save**.

Link das configurações: https://github.com/Joaostopa/hub-territorial-londrina/settings/pages

Endereço esperado **somente após publicação bem-sucedida**: https://joaostopa.github.io/hub-territorial-londrina/

GitHub Pages em repositório privado exige plano compatível (por exemplo, GitHub Pro). Em contas pessoais, manter o código privado não torna automaticamente o site Pages privado. Verifique a visibilidade antes de publicar: https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages

O código está mantido privado. Nenhuma mudança de visibilidade foi aplicada automaticamente.

## Dados disponíveis

- 37 anúncios reais coletados de Human Imóveis e Santamérica em 08/09/2026; 9 com coordenadas utilizáveis. A disponibilidade não foi reconfirmada.
- 100 locais das categorias exibidas no OpenStreetMap, em recorte de 1,5 km ao redor de -23.3045, -51.1696, em 08/09/2026. Fora desse recorte, cobertura desconhecida.
- População e faixas etárias municipais do Censo IBGE 2022. Não são estimativas para bairros ou círculos.
- Preços anunciados, não transações concluídas. Anúncios não equivalem a imóveis físicos nem empreendimentos únicos.

## Apresentação web

Uma única plataforma React (`web/`, publicada em `docs/`) atende todas as cidades: troque a cidade no menu lateral e a mesma página carrega os dados dela. Endereço único: https://joaostopa.github.io/hub-territorial/ (repositório `hub-territorial`); a cidade é escolhida dentro do sistema e lembrada no navegador. O antigo `…/curitiba/` abre o Hub já em Curitiba. A área **Projetos** guarda estudos de terreno/produto com mercado da região, posicionamento de preço, comparáveis e concorrência. A Visão executiva traz venda × aluguel, radar de bairros com rentabilidade bruta anunciada, mix por dormitórios, idade dos anúncios e movimento semanal estimado (depende de coletas completas recorrentes).

Itens abaixo descrevem a versão anterior da página de Londrina:

- Mapa com desenho de círculo; localização aproximada conforme os portais.
- Lista e indicadores incluem anúncios sem coordenadas enquanto nenhum raio está selecionado.
- Busca textual por dados disponíveis de título, bairro, endereço e identificador; não geocodifica automaticamente.
- Filtros por tipo, finalidade, fonte, preço e categorias de conveniência.
- Gráficos por bairro e mediana de preço/m² com amostra mínima de 5 anúncios.
- CSV e impressão do relatório / salvar como PDF pelo navegador.
- Importação temporária de JSON do Actor `jungle_synthesizer/brazil-vivareal-zap-imoveis-scraper`. Apenas Londrina/PR, portais VivaReal/ZAP, campos compatíveis, moeda BRL e coleta datada. Não aceita todo formato de Actor.

O JSON importado é processado em memória neste navegador, sem upload ou cobrança; recarregar restaura a base publicada. Para atualizar permanentemente a apresentação, substitua `docs/imoveis.json` por uma exportação normalizada e revisada. Para histórico completo, use o banco do projeto Python; GitHub Pages não executa a coleta ou sincroniza o notebook.

Dependências externas do mapa: Leaflet/Leaflet Draw via unpkg e tiles OpenStreetMap. A rede corporativa precisa permitir esses domínios. Os indicadores e a lista continuam utilizáveis se a biblioteca do mapa falhar.

## Rodar no notebook

Use Python 3.11 ou 3.12. Veja `COMECE_AQUI.md`, `ABRIR_NO_VSCODE.md` e `APIFY_LONDRINA.md`.

No PowerShell dentro da pasta do projeto:

```powershell
.\instalar_windows.bat
.\.venv\Scripts\python.exe -m streamlit run inteligencia_mercado.py --server.address 127.0.0.1 --server.port 8502
```

Configure um token novo em `.env`, apenas no computador. Nunca envie `.env`, tokens, senhas, bancos pessoais ou arquivos brutos com contatos para este repositório ou para o navegador.

A coleta de até 1.500 itens é um limite solicitado, não garantia de quantidade. O painel suplementar tem reserva preventiva de US$4 por tentativa, no máximo duas tentativas antes de bloquear novas; não limita gastos de outros aplicativos, tarefas ou execuções na conta Apify. Tarifas reais devem ser verificadas no Actor antes de executar.

As rotinas de coleta semanal e os snapshots históricos permanecem no Python. Nenhuma coleta paga foi disparada pela publicação deste projeto.

## Estudo de terreno

Menu **Estudo de terreno**: digite um endereço (ou use o ponto do mapa) e o Hub reúne:

- **Prefeitura** (consulta pública, direto do navegador): em Curitiba, zoneamento (Lei 15.511/2019) e lote cadastral do GeoCuritiba/IPPUC — área, indicação fiscal, posição na quadra, loteamento e cone aéreo; em Londrina, zona do Uso e Ocupação do Solo (Lei 13.905/2024, SIGLON/IPPUL). Londrina não publica a área do lote na consulta aberta.
- **Mercado no raio**: anúncios de venda/aluguel, R$/m² e faixa de preço, ticket, rentabilidade, idade dos anúncios e vendas estimadas (quando houver coletas semanais completas; ITBI não é publicado em formato aberto nessas cidades).
- **Moradores**: população, domicílios e renda do responsável por bairro (IBGE, Censo 2022), comparados à cidade, e o preço de imóvel compatível com a renda mediana (premissas na tela).
- **Produto**: ranking de tipologias pela oferta concorrente, R$/m² de cada tipologia e renda do bairro; padrão sugerido.
- **Potencial e valor**: área computável (terreno × CA), unidades, VGV e valor máximo do terreno pelo método residual.

Os terrenos ficam salvos no navegador e podem virar projeto com um clique. Renda por bairro: `scripts/enriquecer_renda_ibge.py`.

## Coleta semanal (6 cidades)

Pacote fixo em `coleta/config.json`: 5 buscas por cidade (venda de apartamento 1.500, casa 500 e terreno 300; aluguel de apartamento 500 e casa 200), em Curitiba, Londrina, Maringá, Sorocaba, Campinas e Campo Grande. Mesmos filtros e limites toda semana; qualquer mudança é registrada em `historico_mudancas`.

- Custo máximo: `python scripts/coleta_semanal.py estimar` (US$ 39/semana pela tarifa registrada em 11/09/2026; confirmar na Apify).
- Agendamento: workflow **Coleta semanal** (`.github/workflows/coleta-semanal.yml`), toda segunda às 03:00 de Brasília, uma cidade por job, com teto de gasto por execução. Só roda com o segredo `APIFY_TOKEN` cadastrado em Settings > Secrets and variables > Actions; sem ele nada é coletado nem cobrado. Também pode ser disparado à mão, por cidade e busca.
- Saída em `docs/dados/<cidade>/`: `imoveis.json` (retrato atual), `historico.json` (últimas 8 semanas), `serie.json` (indicadores por semana), `saidas.json` (vendas e locações estimadas) e `qualidade.json` (recebidos, rejeitados por motivo, duplicados, completas). `docs/dados/indice.json` lista as cidades com coleta; o site passa a usar esses dados automaticamente.
- Importar um arquivo baixado da Apify: `python scripts/coleta_semanal.py import --cidade curitiba --busca venda-apartamento arquivo.json`.
- Testes: `python -m unittest tests/test_coleta_semanal.py`.

