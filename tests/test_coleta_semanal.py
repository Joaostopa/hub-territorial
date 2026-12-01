"""Testes da coleta semanal: rode com `python -m unittest tests/test_coleta_semanal.py` na raiz."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('coleta', ROOT / 'scripts' / 'coleta_semanal.py')
coleta = importlib.util.module_from_spec(spec)
spec.loader.exec_module(coleta)


def item(listing, portal='VIVAREAL', city='Curitiba', uf='PR', ptype='APARTMENT', business='SALE', price=500000, area=70, lat=-25.43, lon=-49.27):
    host = 'www.vivareal.com.br' if portal == 'VIVAREAL' else 'www.zapimoveis.com.br'
    return {'listing_id': listing, 'portal': portal, 'business': business, 'property_type': ptype,
            'address_city': city, 'address_state_acronym': uf, 'address_neighborhood': 'Centro',
            'price': price, 'price_currency': 'BRL', 'area_useful': area, 'bedrooms': 2,
            'latitude': lat, 'longitude': lon, 'url': f'https://{host}/imovel/{listing}?utm=x',
            'title': f'Apto {listing} ligue (41) 99999-1234', 'created_at': '2026-10-01T00:00:00Z'}


class ColetaSemanal(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        coleta.OUT = Path(self.tmp.name)
        self.cfg = coleta.load_config()
        self.cidade = next(c for c in self.cfg['cidades'] if c['slug'] == 'curitiba')
        self.busca = next(b for b in self.cfg['buscas'] if b['id'] == 'venda-apartamento')

    def tearDown(self):
        self.tmp.cleanup()

    def week(self, raw, date, status='SUCCEEDED'):
        observed = date + 'T06:00:00+00:00'
        rows, rep = coleta.process(raw, self.cidade, self.busca, self.cfg, observed, status)
        return coleta.save_week(self.cidade, self.cfg, [(self.busca, rows, rep)], observed)

    def test_custo_semanal_do_pacote_padrao(self):
        self.assertAlmostEqual(coleta.estimate(self.cfg), 37.2, places=2)

    def test_validacao_duplicados_e_contatos(self):
        raw = [item('1'), item('1', portal='ZAP'), item('2', city='Londrina'), item('3', ptype='HOUSE'), item('4', price=0), item('5', lat=-23.0, lon=-51.0)]
        rows, rep = coleta.process(raw, self.cidade, self.busca, self.cfg, '2026-12-14T06:00:00+00:00')
        self.assertEqual(rep['aceitos'], 2)
        self.assertEqual(rep['duplicados'], 1)
        self.assertEqual(rep['motivos_rejeicao'], {'outra cidade': 1, 'outro tipo de imóvel': 1, 'sem preço': 1})
        first = next(r for r in rows if r['id'] == '1:SALE')
        self.assertEqual(first['fontes'], ['VIVAREAL', 'ZAP'])
        self.assertNotIn('99999', first['titulo'])
        self.assertNotIn('utm', first['url'])
        far = next(r for r in rows if r['id'] == '5:SALE')
        self.assertIsNone(far['latitude'], 'coordenada a mais de 40 km é descartada')
        self.assertTrue(rep['completa'])

    def test_busca_no_limite_nao_e_completa(self):
        self.busca = dict(self.busca, maxItems=2)
        rows, rep = coleta.process([item('1'), item('2')], self.cidade, self.busca, self.cfg, '2026-12-14T06:00:00+00:00')
        self.assertFalse(rep['completa'])
        rows, rep = coleta.process([item('1')], self.cidade, self.busca, self.cfg, '2026-12-14T06:00:00+00:00', 'TIMED-OUT')
        self.assertFalse(rep['completa'])

    def test_saida_estimada_e_reaparecimento(self):
        self.week([item('1'), item('2'), item('3')], '2026-12-14')
        rep = self.week([item('1'), item('2'), item('4')], '2026-12-21')['buscas'][0]
        self.assertEqual((rep['novos'], rep['saidas_estimadas']), (1, 1))
        rep = self.week([item('1'), item('2'), item('3'), item('4')], '2026-12-28')['buscas'][0]
        self.assertEqual(rep['reaparecimentos'], 1)
        folder = coleta.OUT / 'curitiba'
        exits = json.loads((folder / 'saidas.json').read_text())['itens']
        self.assertEqual(exits[0]['id'], '3:SALE')
        self.assertEqual(exits[0]['revertido'], '2026-12-28')
        serie = json.loads((folder / 'serie.json').read_text())['semanas']
        self.assertEqual([s['semana'] for s in serie], ['2026-12-14', '2026-12-21', '2026-12-28'])
        self.assertEqual(len(json.loads((folder / 'imoveis.json').read_text())), 4)

    def test_parcial_nao_gera_saida(self):
        self.week([item('1'), item('2')], '2026-12-14')
        rep = self.week([item('1')], '2026-12-21', status='FAILED')['buscas'][0]
        self.assertEqual(rep['saidas_estimadas'], 0)
        self.assertFalse(rep['completa'])

    def test_historico_guarda_so_as_ultimas_semanas(self):
        for d in ['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08']:
            self.week([item('1')], d)
        history = json.loads((coleta.OUT / 'curitiba' / 'historico.json').read_text())
        self.assertEqual(len(history['batches']), self.cfg['semanas_no_historico_do_site'])
        index = coleta.update_index(self.cfg)
        self.assertEqual(index['cidades']['Curitiba']['semanas'], 10)


if __name__ == '__main__':
    unittest.main()
