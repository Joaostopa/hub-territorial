"""Acrescenta a renda do responsável (IBGE, Censo 2022) às malhas de bairros e gera a referência municipal.

Uso: python scripts/enriquecer_renda_ibge.py PASTA_CSV web/public/territorio web/lib/renda-municipios.json
PASTA_CSV deve conter os arquivos descompactados de
ftp.ibge.gov.br/Censos/Censo_Demografico_2022/Agregados_por_Setores_Censitarios_Rendimento_do_Responsavel/:
Agregados_por_bairros_renda_responsavel_BR.csv e Agregados_por_municipios_renda_responsavel_BR.csv.
V06004 = rendimento nominal médio mensal; V06006 = mediano; V06001 = responsáveis.
"""
import csv, json, sys
from pathlib import Path

FONTE = 'https://ftp.ibge.gov.br/Censos/Censo_Demografico_2022/Agregados_por_Setores_Censitarios_Rendimento_do_Responsavel/'

def num(v):
    try:
        return float(str(v).replace('.', '').replace(',', '.')) if v not in ('', 'X', '.', '-', None) else None
    except ValueError:
        return None

def read(path, key):
    with open(path, encoding='latin-1', newline='') as f:
        return {r[key]: r for r in csv.DictReader(f, delimiter=';')}

def main():
    src, mesh_dir, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    bairros = read(src / 'Agregados_por_bairros_renda_responsavel_BR.csv', 'CD_BAIRRO')
    municipios = read(src / 'Agregados_por_municipios_renda_responsavel_BR.csv', 'CD_MUN')
    codes = []
    for path in sorted(mesh_dir.glob('*.geojson')):
        code = path.stem
        codes.append(code)
        data = json.loads(path.read_text(encoding='utf-8'))
        hit = 0
        for ft in data['features']:
            r = bairros.get(str(ft['properties'].get('codigo')))
            if r:
                ft['properties']['renda_media'] = num(r['V06004'])
                ft['properties']['renda_mediana'] = num(r['V06006'])
                ft['properties']['responsaveis'] = num(r['V06001'])
                hit += 1
        data['renda_fonte'] = FONTE
        path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        print(code, f'{hit}/{len(data["features"])} bairros com renda')
    extra = sys.argv[4:]  # códigos municipais adicionais sem malha (ex.: Campinas, Sorocaba)
    result = {}
    for code in codes + extra:
        r = municipios.get(code)
        if r:
            result[code] = {'renda_media': num(r['V06004']), 'renda_mediana': num(r['V06006']), 'responsaveis': num(r['V06001'])}
    out.write_text(json.dumps({'fonte': FONTE, 'ano': 2022, 'descricao': 'Rendimento nominal mensal da pessoa responsável pelo domicílio (com rendimento)', 'municipios': result}, ensure_ascii=False, indent=1), encoding='utf-8')
    print('municípios:', len(result))

if __name__ == '__main__':
    main()
