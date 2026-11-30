'use client';
import {useEffect, useRef, useState} from 'react';
import {Crosshair, Minus, Plus} from 'lucide-react';
import {Listing} from '@/lib/domain';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {textKey} from '@/lib/market';

type Point = {lat: number; lon: number};
type Props = {
  /** Centro inicial do mapa quando ainda não há ponto escolhido (centro da cidade). */
  home: Point;
  point: Point | null;
  radius: number | null;
  onPick: (p: Point) => void;
  onRadius?: (km: number) => void;
  mesh?: any;
  /** Bairro a destacar (nome da malha). */
  bairro?: string | null;
  /** Quando verdadeiro, clicar escolhe o bairro e não desenha o raio. */
  bairroMode?: boolean;
  listings?: Listing[];
  height?: number | string;
  hint?: string;
};

const RADII = [0.3, 0.5, 0.75, 1, 1.5, 2, 3];

/** Mapa de escolha de local: clique, marcador arrastável, raio ao vivo, bairros e anúncios. */
export default function SiteMap({home, point, radius, onPick, onRadius, mesh, bairro, bairroMode = false, listings = [], height = 460, hint}: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const marker = useRef<any>(null);
  const circle = useRef<any>(null);
  const meshLayer = useRef<any>(null);
  const dots = useRef<any>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => {
        if (cancelled || !el.current) return;
        const m: any = L.map(el.current, {zoomControl: false, attributionControl: true}).setView([point?.lat ?? home.lat, point?.lon ?? home.lon], point ? 15 : 12);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19,
        }).addTo(m);
        meshLayer.current = L.layerGroup().addTo(m);
        dots.current = L.layerGroup().addTo(m);
        circle.current = L.circle([home.lat, home.lon], {radius: 1000, color: '#0f7a6c', weight: 2, fillColor: '#1f9d88', fillOpacity: 0.1, interactive: false});
        const icon = L.divIcon({className: 'site-pin', html: '<span></span>', iconSize: [28, 28], iconAnchor: [14, 28]});
        marker.current = L.marker([home.lat, home.lon], {draggable: true, icon, keyboard: true, title: 'Arraste para ajustar o local'});
        marker.current.on('dragend', () => { const ll = marker.current.getLatLng(); pick.current({lat: ll.lat, lon: ll.lng}); });
        m.on('click', (e: any) => pick.current({lat: e.latlng.lat, lon: e.latlng.lng}));
        const observer = new ResizeObserver(() => m.invalidateSize());
        observer.observe(el.current);
        m._hubObserver = observer;
        map.current = m;
        setReady(true);
      })
      .catch((e) => setError(e.message));
    return () => { cancelled = true; if (map.current) { map.current._hubObserver?.disconnect(); map.current.remove(); map.current = null; } };
    // O mapa é criado uma vez; posição e camadas são atualizadas pelos efeitos abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recentraliza na cidade quando ela muda e não há ponto
  useEffect(() => { if (ready && !point) map.current.setView([home.lat, home.lon], 12); }, [ready, home.lat, home.lon]); // eslint-disable-line react-hooks/exhaustive-deps

  // Novo ponto: aproxima no círculo (ou no ponto). Mudança só de raio não reposiciona a vista.
  const lastPoint = useRef<string>('');
  // Marcador e círculo
  useEffect(() => {
    if (!ready) return;
    const m = map.current;
    if (!point) { marker.current.remove(); circle.current.remove(); return; }
    marker.current.setLatLng([point.lat, point.lon]).addTo(m);
    const key = point.lat.toFixed(6) + ',' + point.lon.toFixed(6);
    const moved = key !== lastPoint.current;
    lastPoint.current = key;
    if (radius && !bairroMode) {
      circle.current.setLatLng([point.lat, point.lon]).setRadius(radius * 1000).addTo(m);
      const b = circle.current.getBounds();
      if (moved && m.getZoom() < 13) m.fitBounds(b, {padding: [30, 30], maxZoom: 15});
      else if (!m.getBounds().contains(b)) m.fitBounds(b, {padding: [30, 30], maxZoom: 16});
    } else {
      circle.current.remove();
      if (!m.getBounds().pad(-0.1).contains([point.lat, point.lon])) m.panTo([point.lat, point.lon]);
    }
  }, [ready, point, radius, bairroMode]);

  // Bairros: contorno leve e destaque do bairro selecionado
  useEffect(() => {
    if (!ready) return;
    meshLayer.current.clearLayers();
    if (!mesh?.geojson) return;
    const key = textKey(bairro);
    const layer: any = L.geoJSON(mesh.geojson, {
      interactive: false,
      style: (f: any) => {
        const on = !!key && textKey(f.properties.nome || f.properties.name) === key;
        return on ? {color: '#0f7a6c', weight: 2.5, fillColor: '#1f9d88', fillOpacity: bairroMode ? 0.22 : 0.06} : {color: '#5b7f86', weight: 0.8, opacity: 0.45, fillOpacity: 0};
      },
    }).addTo(meshLayer.current);
    if (bairroMode && key) {
      const sel = layer.getLayers().filter((l: any) => textKey(l.feature.properties.nome || l.feature.properties.name) === key);
      if (sel.length) { const b = L.featureGroup(sel).getBounds(); if (b.isValid()) map.current.fitBounds(b, {padding: [30, 30], maxZoom: 15}); }
    }
  }, [ready, mesh, bairro, bairroMode]);

  // Anúncios próximos (pontos pequenos, até 600 para manter o mapa leve)
  useEffect(() => {
    if (!ready) return;
    dots.current.clearLayers();
    listings.filter((r) => r.latitude != null && r.longitude != null).slice(0, 600).forEach((r) => {
      const label = document.createElement('div');
      label.textContent = `${r.titulo} · ${r.preco.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL', maximumFractionDigits: 0})}${r.area_m2 ? ' · ' + Math.round(r.area_m2) + ' m²' : ''}`;
      L.circleMarker([r.latitude!, r.longitude!], {radius: 3.5, color: r.finalidade === 'aluguel' ? '#d9822b' : '#0f6c60', weight: 1, fillOpacity: 0.75, bubblingMouseEvents: false}).bindPopup(label).addTo(dots.current);
    });
  }, [ready, listings]);

  const step = (dir: 1 | -1) => {
    if (!onRadius || radius == null) return;
    const i = RADII.findIndex((r) => r >= radius - 1e-9);
    const next = RADII[Math.max(0, Math.min(RADII.length - 1, (i < 0 ? RADII.length - 1 : i) + dir))];
    onRadius(next);
  };

  return (
    <div className="site-map" style={{height}}>
      <div ref={el} className="site-map-canvas" />
      {error && <div className="site-map-error">Mapa indisponível nesta conexão. Busque pelo endereço.</div>}
      {ready && !point && <div className="site-map-hint"><Crosshair size={15} />{hint || 'Clique no mapa para escolher o local'}</div>}
      {ready && point && onRadius && radius != null && !bairroMode && (
        <div className="site-map-radius" role="group" aria-label="Raio de análise">
          <button type="button" onClick={() => step(-1)} aria-label="Diminuir raio"><Minus size={14} /></button>
          <input type="range" min={0.3} max={3} step={0.05} value={radius} onChange={(e) => onRadius(Number(e.target.value))} aria-label="Raio em km" />
          <button type="button" onClick={() => step(1)} aria-label="Aumentar raio"><Plus size={14} /></button>
          <strong>{radius.toLocaleString('pt-BR', {maximumFractionDigits: 2})} km</strong>
        </div>
      )}
      {ready && (
        <div className="site-map-zoom">
          <button type="button" aria-label="Aproximar" onClick={() => map.current.zoomIn()}><Plus size={15} /></button>
          <button type="button" aria-label="Afastar" onClick={() => map.current.zoomOut()}><Minus size={15} /></button>
        </div>
      )}
    </div>
  );
}
