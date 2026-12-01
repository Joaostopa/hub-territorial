"""Coleta semanal multi-cidade do Hub Territorial.

Lê o pacote fixo de buscas em coleta/config.json e, para cada cidade e busca:
1. roda o coletor da Apify com teto de gasto por execução (comando `run`), ou lê um arquivo
   já baixado (comando `import`);
2. valida cada anúncio e remove contatos; descarta o que não for da cidade, do tipo ou da finalidade;
3. junta o mesmo anúncio vindo de VivaReal e ZAP;
4. marca a busca como completa só quando terminou bem e voltou abaixo do limite;
5. grava em docs/dados/<cidade>/: imoveis.json (retrato atual), historico.json (últimas semanas),
   serie.json (indicadores por semana), saidas.json (anúncios que saíram do ar) e qualidade.json.

Comandos:
  python scripts/coleta_semanal.py estimar
  python scripts/coleta_semanal.py indice
  python scripts/coleta_semanal.py run [--cidade curitiba] [--busca venda-apartamento]
  python scripts/coleta_semanal.py import --cidade curitiba --busca venda-apartamento arquivo.json [--data 2026-12-14]

Usa só a biblioteca padrão. O token fica em APIFY_TOKEN (variável de ambiente ou segredo do GitHub).
"""
import argparse
import json
import math
import os
import re
import statistics
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / 'coleta' / 'config.json'
OUT = ROOT / 'docs' / 'dados'
API = 'https://api.apify.com/v2'
TERMINAL = {'SUCCEEDED', 'FAILED', 'TIMED-OUT', 'ABORTED'}


# ---------------------------------------------------------------- utilidades

def load_config(path=CONFIG):
    cfg = json.loads(Path(path).read_text(encoding='utf-8'))
    ids = [b['id'] for b in cfg['buscas']]
    if len(ids) != len(set(ids)):
        raise SystemExit('Buscas com id repetido em coleta/config.json.')
    return cfg


def now_iso():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def norm(s):
    return ''.join(c for c in unicodedata.normalize('NFD', str(s or '')) if unicodedata.category(c) != 'Mn').lower().strip()


def num(v):
    if v is None or isinstance(v, bool) or v == '':
        return None
    try:
        x = float(v)
        return x if math.isfinite(x) else None
    except (TypeError, ValueError):
        return None


def positive(v):
    x = num(v)
    return x if x is not None and x > 0 else None


def clean(s, limit=200):
    s = re.sub(r'<[^>]*>', '', str(s or ''))
    s = re.sub(r'[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}', '[contato omitido]', s)
    s = re.sub(r'(?:\+?55\s*)?\(?\d{2}\)?[\s.-]*\d{4,5}[\s.-]*\d{4}', '[contato omitido]', s)
    return s.strip()[:limit]


def km(lat1, lon1, lat2, lon2):
    r = math.pi / 180
    h = math.sin((lat2 - lat1) * r / 2) ** 2 + math.cos(lat1 * r) * math.cos(lat2 * r) * math.sin((lon2 - lon1) * r / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(min(1, h)))


def iso_date(v):
    try:
        d = datetime.fromisoformat(str(v).replace('Z', '+00:00'))
        if d.tzinfo is None:
            d = d.replace(tzinfo=timezone.utc)
        return d.astimezone(timezone.utc).isoformat() if d.year >= 2000 else None
    except (TypeError, ValueError):
        return None


def median(values):
    values = [v for v in values if v is not None]
    return round(statistics.median(values), 2) if values else None


def write_json(path, value, indent=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=indent, separators=None if indent else (',', ':')), encoding='utf-8')
    tmp.replace(path)


def read_json(path, default):
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except (FileNotFoundError, ValueError):
        return default


# ---------------------------------------------------------------- validação

def normalize(x, cidade, busca, cfg, observed_at):
    """Converte um item do coletor num registro do Hub ou levanta ValueError com o motivo."""
    if not isinstance(x, dict):
        raise ValueError('formato inválido')
    if norm(x.get('address_city')) != norm(cidade['nome']) or str(x.get('address_state_acronym', '')).upper() != cidade['uf']:
        raise ValueError('outra cidade')
    if x.get('property_type') != busca['propertyType']:
        raise ValueError('outro tipo de imóvel')
    portal, business = x.get('portal'), x.get('business')
    if portal not in ('VIVAREAL', 'ZAP') or business != busca['business'] or not x.get('listing_id'):
        raise ValueError('portal, finalidade ou identificador inválido')
    if x.get('price_currency') not in (None, '', 'BRL'):
        raise ValueError('moeda diferente de real')
    if business == 'RENTAL' and x.get('rental_period') not in (None, '', 'MONTHLY'):
        raise ValueError('aluguel não mensal')
    preco = positive(x.get('price'))
    if not preco:
        raise ValueError('sem preço')
    area = positive(x.get('area_useful')) or positive(x.get('area_total'))
    if area is not None and (area < 10 or area > 100000):
        raise ValueError('área impossível')
    url = urllib.parse.urlsplit(str(x.get('url', '')))
    domain = 'zapimoveis.com.br' if portal == 'ZAP' else 'vivareal.com.br'
    if url.scheme != 'https' or not url.hostname or not (url.hostname == domain or url.hostname.endswith('.' + domain)):
        raise ValueError('link inválido')
    lat, lon = num(x.get('latitude')), num(x.get('longitude'))
    if lat is None or lon is None or km(lat, lon, cidade['lat'], cidade['lon']) > cfg['raio_validacao_km']:
        lat = lon = None
    return {
        'id': f'{x["listing_id"]}:{business}',
        'id_externo': str(x['listing_id']),
        'fonte': f'Apify {portal}',
        'fontes': [portal],
        'cidade': cidade['nome'],
        'titulo': clean(x.get('title'), 140),
        'bairro': clean(x.get('address_neighborhood'), 100),
        'finalidade': busca['finalidade'],
        'tipo': busca['tipo'],
        'preco': preco,
        'area_m2': area,
        'quartos': num(x.get('bedrooms')),
        'vagas': num(x.get('parking_spaces')),
        'condominio': num(x.get('condominium_fee')),
        'latitude': lat,
        'longitude': lon,
        'geo_precisao': 'Portal: endereço aproximado' if lat is not None else 'sem coordenadas',
        'url': urllib.parse.urlunsplit((url.scheme, url.netloc, url.path, '', '')),
        'publicado': iso_date(x.get('created_at') or x.get('published_at')),
        'data_coleta': observed_at,
        'busca': busca['id'],
    }


def process(raw, cidade, busca, cfg, observed_at, run_status='SUCCEEDED'):
    """Valida, remove duplicados e devolve (registros, relatório de qualidade)."""
    rejected, records = {}, {}
    duplicates = 0
    for item in raw:
        try:
            r = normalize(item, cidade, busca, cfg, observed_at)
        except ValueError as e:
            rejected[str(e)] = rejected.get(str(e), 0) + 1
            continue
        old = records.get(r['id'])
        if old:
            duplicates += 1
            old['fontes'] = sorted(set(old['fontes']) | set(r['fontes']))
            if old['latitude'] is None and r['latitude'] is not None:
                old.update(latitude=r['latitude'], longitude=r['longitude'], geo_precisao=r['geo_precisao'])
        else:
            records[r['id']] = r
    rows = list(records.values())
    complete = run_status == 'SUCCEEDED' and len(raw) < busca['maxItems']
    report = {
        'busca': busca['id'],
        'status_execucao': run_status,
        'recebidos': len(raw),
        'aceitos': len(rows),
        'duplicados': duplicates,
        'rejeitados': sum(rejected.values()),
        'motivos_rejeicao': rejected,
        'com_localizacao': sum(r['latitude'] is not None for r in rows),
        'com_area': sum(r['area_m2'] is not None for r in rows),
        'limite': busca['maxItems'],
        'completa': complete,
        'aviso': '' if complete else ('busca bateu o limite: estoque maior que o pacote' if len(raw) >= busca['maxItems'] else f'execução {run_status}'),
    }
    return rows, report


# ---------------------------------------------------------------- gravação

def save_week(cidade, cfg, results, observed_at):
    """results: lista de (busca, registros, relatório) desta semana para a cidade."""
    folder = OUT / cidade['slug']
    week = observed_at[:10]
    history = read_json(folder / 'historico.json', {'version': 1, 'batches': []})
    exits = read_json(folder / 'saidas.json', {'version': 1, 'itens': []})
    serie = read_json(folder / 'serie.json', {'version': 1, 'semanas': []})
    quality = read_json(folder / 'qualidade.json', {'version': 1, 'relatorios': []})

    week_series = []
    for busca, rows, report in results:
        previous = next((b for b in reversed(history['batches']) if b['coverage'] == busca['id'] and b['complete'] and b['observed_at'][:10] < week), None)
        now_ids = {r['id'] for r in rows}
        novos = saidas = revertidos = 0
        open_exits = {e['id']: e for e in exits['itens'] if e['busca'] == busca['id'] and not e.get('revertido')}
        for r in rows:  # reaparecimento desfaz a saída estimada
            if r['id'] in open_exits:
                open_exits[r['id']]['revertido'] = week
                revertidos += 1
        if previous and report['completa']:
            prev_ids = {r['id'] for r in previous['records']}
            novos = len(now_ids - prev_ids)
            for r in previous['records']:
                if r['id'] not in now_ids:
                    saidas += 1
                    exits['itens'].append({k: r.get(k) for k in ('id', 'bairro', 'finalidade', 'tipo', 'preco', 'area_m2', 'quartos', 'latitude', 'longitude')} | {'busca': busca['id'], 'ultimo_visto': previous['observed_at'][:10], 'detectado': week, 'revertido': None})
        report.update(novos=novos, saidas_estimadas=saidas, reaparecimentos=revertidos, comparada_com=previous['observed_at'][:10] if previous else None)
        history['batches'] = [b for b in history['batches'] if not (b['coverage'] == busca['id'] and b['observed_at'][:10] == week)]
        history['batches'].append({
            'source': 'Apify VIVAREAL e ZAP', 'purpose': busca['finalidade'], 'coverage': busca['id'],
            'observed_at': observed_at, 'complete': report['completa'],
            'note': f'Busca fixa {busca["id"]} (limite {busca["maxItems"]}), configuração v{cfg["versao"]}.',
            'records': rows,
        })
        area_rows = [r for r in rows if r['area_m2']]
        week_series.append({
            'semana': week, 'busca': busca['id'], 'finalidade': busca['finalidade'], 'tipo': busca['tipo'],
            'anuncios': len(rows), 'completa': report['completa'],
            'mediana_preco': median([r['preco'] for r in rows]),
            'mediana_m2': median([r['preco'] / r['area_m2'] for r in area_rows]),
            'novos': novos, 'saidas_estimadas': saidas, 'reaparecimentos': revertidos,
        })

    keep = cfg['semanas_no_historico_do_site']
    weeks = sorted({b['observed_at'][:10] for b in history['batches']})[-keep:]
    history['batches'] = sorted([b for b in history['batches'] if b['observed_at'][:10] in weeks], key=lambda b: (b['observed_at'], b['coverage']))
    serie['semanas'] = [s for s in serie['semanas'] if s['semana'] != week] + week_series
    quality['relatorios'] = [q for q in quality['relatorios'] if q['semana'] != week] + [{
        'semana': week, 'cidade': cidade['nome'], 'configuracao': cfg['versao'], 'gerado_em': now_iso(),
        'buscas': [rep for _, _, rep in results],
    }]
    quality['relatorios'] = quality['relatorios'][-52:]

    # Retrato atual: a observação mais recente de cada anúncio nas semanas guardadas.
    latest = {}
    for b in history['batches']:
        for r in b['records']:
            latest[r['id']] = r
    current_week = [r for r in latest.values() if r['data_coleta'][:10] == week]

    write_json(folder / 'historico.json', history)
    write_json(folder / 'saidas.json', exits)
    write_json(folder / 'serie.json', serie, indent=1)
    write_json(folder / 'qualidade.json', quality, indent=1)
    write_json(folder / 'imoveis.json', current_week)
    return quality['relatorios'][-1]


def update_index(cfg):
    index = {'atualizado_em': now_iso(), 'configuracao': cfg['versao'], 'cidades': {}}
    for c in cfg['cidades']:
        q = read_json(OUT / c['slug'] / 'qualidade.json', {'relatorios': []})['relatorios']
        if not q:
            continue
        last = q[-1]
        index['cidades'][c['nome']] = {
            'slug': c['slug'], 'ultima_coleta': last['semana'],
            'anuncios': sum(b['aceitos'] for b in last['buscas']),
            'buscas_completas': sum(b['completa'] for b in last['buscas']), 'buscas': len(last['buscas']),
            'semanas': len(q),
        }
    write_json(OUT / 'indice.json', index, indent=1)
    return index


# ---------------------------------------------------------------- Apify

def apify(path, method='GET', payload=None):
    token = os.getenv('APIFY_TOKEN', '').strip()
    if not token:
        raise SystemExit('APIFY_TOKEN não configurado. Cadastre como segredo do GitHub (Settings > Secrets > Actions).')
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(API + path, data=data, method=method, headers={
        'Authorization': 'Bearer ' + token, 'Accept': 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'HubTerritorial/coleta'})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code < 500 or attempt == 3:
                raise RuntimeError(f'Apify respondeu {e.code} em {path.split("?")[0]}') from None
        except (urllib.error.URLError, TimeoutError):
            if attempt == 3:
                raise RuntimeError('Apify indisponível') from None
        time.sleep(10 * (attempt + 1))


def run_actor(cidade, busca, cfg, wait_minutes=70):
    actor = cfg['ator']
    query = urllib.parse.urlencode({'timeout': 3600, 'maxTotalChargeUsd': cfg['teto_por_execucao_usd'], 'restartOnError': 'false'})
    run = apify(f'/acts/{actor}/runs?{query}', 'POST', {
        'portal': cfg['portal'], 'business': busca['business'], 'propertyType': busca['propertyType'],
        'state': cidade['uf'], 'city': cidade['nome'], 'maxItems': busca['maxItems']})['data']
    deadline = time.time() + wait_minutes * 60
    while run['status'] not in TERMINAL and time.time() < deadline:
        time.sleep(30)
        run = apify(f'/actor-runs/{run["id"]}')['data']
    items, offset = [], 0
    while True:
        page = apify(f'/datasets/{run["defaultDatasetId"]}/items?clean=true&format=json&limit=1000&offset={offset}')
        items.extend(page)
        if len(page) < 1000:
            break
        offset += 1000
    return items, run['status'], run['id']


# ---------------------------------------------------------------- comandos

def estimate(cfg):
    rate = cfg['tarifa_usd']
    per_city = sum(b['maxItems'] for b in cfg['buscas']) * rate['por_resultado'] + len(cfg['buscas']) * rate['por_execucao']
    total = per_city * len(cfg['cidades'])
    print(f'Buscas por cidade: {len(cfg["buscas"])} · anúncios por cidade: {sum(b["maxItems"] for b in cfg["buscas"])}')
    print(f'Custo máximo por cidade por semana: US$ {per_city:.2f}')
    print(f'Custo máximo das {len(cfg["cidades"])} cidades por semana: US$ {total:.2f} · por mês (4,33 semanas): US$ {total * 4.33:.2f}')
    print(f'Tarifa consultada em {rate["consultada_em"]}: {rate["observacao"]}')
    return total


def pick(cfg, cidade=None, busca=None):
    cities = [c for c in cfg['cidades'] if not cidade or c['slug'] == cidade]
    searches = [b for b in cfg['buscas'] if not busca or b['id'] == busca]
    if not cities or not searches:
        raise SystemExit('Cidade ou busca não encontrada em coleta/config.json.')
    return cities, searches


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest='cmd', required=True)
    sub.add_parser('estimar')
    sub.add_parser('indice', help='recalcula docs/dados/indice.json')
    r = sub.add_parser('run')
    r.add_argument('--cidade'); r.add_argument('--busca')
    i = sub.add_parser('import')
    i.add_argument('--cidade', required=True); i.add_argument('--busca', required=True)
    i.add_argument('--data', help='data da coleta (AAAA-MM-DD); padrão: hoje')
    i.add_argument('--status', default='SUCCEEDED', help='status da execução que gerou o arquivo')
    i.add_argument('arquivo')
    a = p.parse_args(argv)
    cfg = load_config()
    if a.cmd == 'estimar':
        estimate(cfg)
        return
    if a.cmd == 'indice':
        print(json.dumps(update_index(cfg), ensure_ascii=False, indent=1))
        return
    observed_at = now_iso()
    if a.cmd == 'import':
        if a.data:
            observed_at = a.data + 'T06:00:00+00:00'
        (cidade,), (busca,) = pick(cfg, a.cidade, a.busca)
        raw = json.loads(Path(a.arquivo).read_text(encoding='utf-8'))
        rows, report = process(raw, cidade, busca, cfg, observed_at, a.status)
        summary = save_week(cidade, cfg, [(busca, rows, report)], observed_at)
    else:
        cities, searches = pick(cfg, a.cidade, a.busca)
        failures = 0
        for cidade in cities:
            results = []
            for busca in searches:
                try:
                    raw, status, run_id = run_actor(cidade, busca, cfg)
                except RuntimeError as e:
                    print(f'[{cidade["slug"]}/{busca["id"]}] falhou: {e}', file=sys.stderr)
                    failures += 1
                    continue
                rows, report = process(raw, cidade, busca, cfg, observed_at, status)
                report['execucao'] = run_id
                results.append((busca, rows, report))
                print(f'[{cidade["slug"]}/{busca["id"]}] {report["aceitos"]} aceitos de {report["recebidos"]}, completa={report["completa"]}')
            if results:
                summary = save_week(cidade, cfg, results, observed_at)
        if failures:
            print(f'{failures} busca(s) falharam; as demais foram gravadas.', file=sys.stderr)
    index = update_index(cfg)
    print(json.dumps(index, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
