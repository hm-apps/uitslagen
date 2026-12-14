import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './style.css';
import { datasets } from '../data/datasets.js';
import type { Dataset, View, VoteRow } from './types';

const TILBURG_CENTER: L.LatLngTuple = [51.5655, 5.0913];
const TILBURG_ZOOM = 12;
const NO_DATA = '#cccccc';
const VOLMACHT_COLOR = '#e67e22';

/** Buurtnamen per PC4 voor wanneer de data geen wijknaam heeft. */
const NEIGHBORHOOD_NAMES: Record<string, string> = {
  '5011': 'Stokhasselt, Heikant',
  '5012': 'Quirijnstok',
  '5013': 'Kanaalzone',
  '5014': 'Groeseind-Hoefstraat, Loven-Besterd',
  '5015': 'Ind.terrein Loven',
  '5017': 'Piushaven',
  '5018': 'Armhoef, Jeruzalem, Buitengebied',
  '5021': 'Oud Zuid',
  '5022': 'Groenewoud',
  '5025': 'Korvel',
  '5026': 'Stappegoor',
  '5032': 'de Blaak',
  '5035': 'Dalem',
  '5036': 'De oude warande, Koolhoven',
  '5037': 'De Reit',
  '5038': 'Binnenstad',
  '5041': 'Oud Noord',
  '5042': 'Het Zand',
  '5043': 'Huibeven',
  '5044': 'Wandelbos',
  '5045': 'Dongewijk',
  '5046': 'Oud Noord',
  '5047': 'Vosseberg',
  '5048': 'Kraaiven',
  '5049': 'Stokhasselt',
  '5056': 'Berkel-Enschot',
  '5057': 'Berkel-Enschot',
  '5071': 'Udenhout',
  '5074': 'Biezenmortel',
};

// ── State ───────────────────────────────────────────────────────────────────

let map: L.Map;
let geojsonLayer: L.GeoJSON | null = null;
let geojsonData: GeoJSON.FeatureCollection | null = null;
const geojsonCache: Record<string, GeoJSON.FeatureCollection> = {};
let votingData: Record<string, VoteRow> = {};
let selectedParty: string | null = null;
let selectedDatasetIdx = 0;
let selectedView: View = 'partij';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const dataset = (): Dataset => datasets[selectedDatasetIdx];
const nl = (n: number) => n.toLocaleString('nl');

function isCircleDataset(): boolean {
  return geojsonData?.features[0]?.geometry.type === 'Point';
}

// ── Kleur ───────────────────────────────────────────────────────────────────

function hexToRgb(hex: string): [number, number, number] {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function blendColor(value: number | null, maxValue: number, targetHex: string): string {
  if (value === null) return NO_DATA;
  const f = maxValue > 0 ? Math.min(value / maxValue, 1) : 0;
  const hex = hexToRgb(targetHex)
    .map(c => Math.round(255 + (c - 255) * f).toString(16).padStart(2, '0'))
    .join('');
  return `#${hex}`;
}

// ── Waarden ─────────────────────────────────────────────────────────────────

function getPercentage(row: VoteRow | undefined, party: string): number | null {
  const v = row?.[party];
  if (typeof v !== 'number') return null;
  if (dataset().valueLabel === '%') return v;
  return row!.totaal_stemmen ? +((v / row!.totaal_stemmen) * 100).toFixed(1) : null;
}

function getVoteCount(row: VoteRow | undefined, party: string): number | null {
  const v = row?.[party];
  if (typeof v !== 'number') return null;
  if (dataset().valueLabel !== '%') return v;
  return row!.totaal_stemmen ? Math.round((v * row!.totaal_stemmen) / 100) : null;
}

function getVolmachtenPct(row: VoteRow | undefined): number | null {
  if (!row || row.volmachten === undefined || !row.totaal_stemmen) return null;
  return +((row.volmachten / row.totaal_stemmen) * 100).toFixed(1);
}

function maxOf(values: (number | null)[], fallback: number): number {
  const nums = values.filter((v): v is number => v !== null);
  return nums.length ? Math.max(...nums) : fallback;
}

function getTopParties(row: VoteRow | undefined): [string | null, string | null] {
  if (!row) return [null, null];
  const sorted = Object.keys(dataset().partyColors)
    .filter(p => typeof row[p] === 'number')
    .sort((a, b) => (row[b] as number) - (row[a] as number));
  return [sorted[0] ?? null, sorted[1] ?? null];
}

function rankedParty(row: VoteRow | undefined): string | null {
  const [top1, top2] = getTopParties(row);
  return selectedView === 'grootste' ? top1 : top2;
}

function getPostcodeKey(feature: GeoJSON.Feature): string {
  const p = (feature.properties ?? {}) as Record<string, unknown>;
  if (dataset().keyType === 'pc6') return String(p.Postcode ?? '') + String(p.WijkLetters ?? '');
  return String(p.postcode4naam ?? p.Postcode ?? '');
}

function getLabel(key: string): string {
  const row = votingData[key];
  return row?.naam || row?.wijk || NEIGHBORHOOD_NAMES[key] || '';
}

/** Vulkleur van een gebied voor de huidige weergave. */
function fillFor(row: VoteRow | undefined, fallback: string): string {
  const colors = dataset().partyColors;
  if (selectedView === 'volmachten') {
    const max = maxOf(Object.values(votingData).map(getVolmachtenPct), 20);
    return blendColor(getVolmachtenPct(row), max, VOLMACHT_COLOR);
  }
  if (selectedView === 'grootste' || selectedView === 'tweede') {
    const party = rankedParty(row);
    return party ? (colors[party] ?? '#888888') : fallback;
  }
  if (selectedParty && row) {
    const max = maxOf(Object.values(votingData).map(r => getPercentage(r, selectedParty!)), 40);
    return blendColor(getPercentage(row, selectedParty), max, colors[selectedParty] ?? '#888888');
  }
  return fallback;
}

function getCircleRadius(votes: number, maxVotes: number): number {
  const MIN_R = 6;
  const MAX_R = 28;
  if (!votes || !maxVotes) return MIN_R;
  return Math.round(MIN_R + (MAX_R - MIN_R) * Math.sqrt(votes / maxVotes));
}

// ── Kaart ───────────────────────────────────────────────────────────────────

function initMap(): void {
  map = L.map('map', { center: TILBURG_CENTER, zoom: TILBURG_ZOOM });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
  }).addTo(map);
}

function loadDatasetData(): void {
  votingData = {};
  for (const row of dataset().data) {
    const key = String(row.postcode);
    if (key && key !== 'undefined') votingData[key] = row;
  }
}

async function fetchGeoJSON(): Promise<GeoJSON.FeatureCollection> {
  const file = dataset().geojsonFile;
  if (geojsonCache[file]) return geojsonCache[file];
  const res = await fetch(file);
  if (!res.ok) throw new Error(`Kon ${file} niet laden (${res.status})`);
  return (geojsonCache[file] = await res.json());
}

function polygonStyle(feature?: GeoJSON.Feature): L.PathOptions {
  const row = feature ? votingData[getPostcodeKey(feature)] : undefined;
  const idle = selectedView === 'partij' && !selectedParty;
  return {
    fillColor: fillFor(row, idle ? '#b0bec5' : NO_DATA),
    weight: 1,
    color: '#607d8b',
    fillOpacity: idle ? 0.4 : 0.85,
  };
}

// ── Tooltip en infopaneel ───────────────────────────────────────────────────

function buildTooltip(key: string): string {
  const row = votingData[key];
  const label = getLabel(key);
  let html = `<strong>${key}</strong>${label ? ` – ${label}` : ''}`;
  if (!row) return html;

  if (selectedView === 'volmachten') {
    const pct = getVolmachtenPct(row);
    if (pct !== null) html += `<br>Volmachten: <strong>${pct}%</strong> <span class="dim">(${nl(row.volmachten!)})</span>`;
  } else if (selectedView === 'grootste' || selectedView === 'tweede') {
    const party = rankedParty(row);
    if (party) {
      const rank = selectedView === 'grootste' ? '1e' : '2e';
      html += `<br>${rank} partij: <strong>${party}</strong> (${getPercentage(row, party)}%)`;
    }
  } else if (selectedParty && typeof row[selectedParty] === 'number') {
    const votes = getVoteCount(row, selectedParty);
    html += `<br>${selectedParty}: <strong>${getPercentage(row, selectedParty)}%</strong>`;
    if (votes !== null) html += ` <span class="dim">(${votes} stemmen)</span>`;
  }
  return html;
}

function highlightLine(row: VoteRow): string {
  const colors = dataset().partyColors;
  let party: string | null = null;
  let prefix = '';
  if (selectedView === 'volmachten') {
    const pct = getVolmachtenPct(row);
    if (pct === null) return '';
    return `<div class="party-highlight"><span class="color-dot" style="background:${VOLMACHT_COLOR}"></span>
      Volmachten: ${pct}% (${nl(row.volmachten!)} van ${nl(row.totaal_stemmen)} stemmen)</div>`;
  }
  if (selectedView === 'grootste' || selectedView === 'tweede') {
    party = rankedParty(row);
    prefix = selectedView === 'grootste' ? 'Grootste partij: ' : 'Tweede partij: ';
  } else if (selectedParty && typeof row[selectedParty] === 'number') {
    party = selectedParty;
  }
  if (!party) return '';
  const votes = getVoteCount(row, party);
  return `<div class="party-highlight"><span class="color-dot" style="background:${colors[party] ?? '#888888'}"></span>
    ${prefix}${party}: ${getPercentage(row, party)}%${votes !== null ? ` (${votes} stemmen)` : ''}</div>`;
}

function showInfoBox(key: string): void {
  const row = votingData[key];
  const label = getLabel(key);
  let html = `<h3>${key}${label ? ` – ${label}` : ''}</h3>`;

  if (!row) {
    $('info-box').innerHTML = html + '<p class="hint">Geen kiesdata beschikbaar voor dit gebied.</p>';
    return;
  }

  html += `<p class="hint total">Totaal: <strong>${nl(row.totaal_stemmen)}</strong> stemmen`;
  if (row.volmachten !== undefined) {
    const pct = getVolmachtenPct(row);
    html += ` &nbsp;|&nbsp; Volmachten: <strong>${nl(row.volmachten)}</strong>${pct !== null ? ` <span class="dim">(${pct}%)</span>` : ''}`;
  }
  html += '</p>' + highlightLine(row) + '<table>';

  for (const [party, col] of Object.entries(dataset().partyColors)) {
    if (typeof row[party] !== 'number') continue;
    const votes = getVoteCount(row, party);
    html += `<tr${party === selectedParty ? ' class="selected-party"' : ''}>
      <td><span class="color-dot" style="background:${col}"></span></td>
      <td>${party}</td><td>${getPercentage(row, party)}%</td>
      <td class="votes-cell">${votes !== null ? `(${votes})` : ''}</td></tr>`;
  }
  $('info-box').innerHTML = html + '</table>';
}

function resetInfoBox(): void {
  const area = dataset().keyType === 'pc6' ? 'stembureau' : 'postcodegebied';
  const action = 'Tik of beweeg over een';
  let text: string;
  if (selectedView === 'volmachten') text = `${action} ${area} voor details over volmachten.`;
  else if (selectedView === 'grootste' || selectedView === 'tweede')
    text = `${action} ${area} om de ${selectedView === 'grootste' ? 'grootste' : 'tweede'} partij te zien.`;
  else text = selectedParty ? `${action} ${area} voor details.` : `Kies een partij en ${action.toLowerCase()} ${area}.`;
  $('info-box').innerHTML = `<p class="hint">${text}</p>`;
}

// ── Lagen ───────────────────────────────────────────────────────────────────

function onEachFeature(feature: GeoJSON.Feature, layer: L.Layer): void {
  const key = getPostcodeKey(feature);
  const isPoint = feature.geometry.type === 'Point';
  const radius = isPoint && layer instanceof L.CircleMarker ? layer.getRadius() : 6;
  const path = layer as L.Path;

  layer.bindTooltip(buildTooltip(key), { sticky: true, direction: 'top', offset: [0, isPoint ? -radius : -6] });
  layer.on({
    mouseover: () => {
      path.setStyle({ weight: 3, color: '#ffffff' });
      path.bringToFront();
      showInfoBox(key);
    },
    mouseout: () => {
      if (isPoint) path.setStyle({ weight: 1.5, color: '#ffffff' });
      else geojsonLayer?.resetStyle(path);
      resetInfoBox();
    },
    click: () => {
      if (layer instanceof L.CircleMarker) map.setView(layer.getLatLng(), 15);
      else if (layer instanceof L.Polygon) map.fitBounds(layer.getBounds(), { padding: [30, 30] });
    },
  });
}

function renderLayer(): void {
  if (geojsonLayer) {
    map.removeLayer(geojsonLayer);
    geojsonLayer = null;
  }
  if (!geojsonData) return;

  if (isCircleDataset()) {
    const features = geojsonData.features.filter(f => votingData[getPostcodeKey(f)] !== undefined);
    const maxVotes = Math.max(...Object.values(votingData).map(d => d.totaal_stemmen || 0), 1);
    const filtered: GeoJSON.FeatureCollection = { ...geojsonData, features };
    geojsonLayer = L.geoJSON(filtered, {
      pointToLayer: (feature, latlng) => {
        const row = votingData[getPostcodeKey(feature)];
        return L.circleMarker(latlng, {
          radius: getCircleRadius(row ? row.totaal_stemmen : 0, maxVotes),
          fillColor: fillFor(row, '#607d8b'),
          fillOpacity: 0.85,
          color: '#ffffff',
          weight: 1.5,
        });
      },
      onEachFeature,
    }).addTo(map);
  } else {
    geojsonLayer = L.geoJSON(geojsonData, { style: polygonStyle, onEachFeature }).addTo(map);
  }
}

function fitToLayer(): void {
  const bounds = geojsonLayer?.getBounds();
  if (bounds?.isValid()) map.fitBounds(bounds, { padding: [20, 20] });
}

function updateMapColors(): void {
  if (!geojsonLayer) return;
  if (isCircleDataset()) {
    geojsonLayer.eachLayer(layer => {
      const feature = (layer as L.GeoJSON & { feature?: GeoJSON.Feature }).feature;
      if (!feature) return;
      (layer as L.CircleMarker).setStyle({ fillColor: fillFor(votingData[getPostcodeKey(feature)], '#607d8b') });
    });
  } else {
    geojsonLayer.setStyle(polygonStyle as L.StyleFunction);
  }
  geojsonLayer.eachLayer(layer => {
    const feature = (layer as L.GeoJSON & { feature?: GeoJSON.Feature }).feature;
    if (feature) layer.setTooltipContent(buildTooltip(getPostcodeKey(feature)));
  });
  updateLegend();
  resetInfoBox();
}

// ── Legenda ─────────────────────────────────────────────────────────────────

function gradientLegend(title: string, color: string, max: number): string {
  return `<p class="section-label">${title}</p>
    <div class="legend-gradient" style="background:linear-gradient(to right,#ffffff,${color})"></div>
    <div class="legend-labels"><span>0%</span><span>${max}%</span></div>`;
}

function updateLegend(): void {
  const section = $('legend-section');
  const colors = dataset().partyColors;
  section.hidden = false;

  if (selectedView === 'volmachten') {
    const max = maxOf(Object.values(votingData).map(getVolmachtenPct), 0).toFixed(1);
    section.innerHTML = gradientLegend('Legenda – % volmachten', VOLMACHT_COLOR, Number(max));
  } else if (selectedView === 'grootste' || selectedView === 'tweede') {
    const appeared = new Set<string>();
    for (const row of Object.values(votingData)) {
      const party = rankedParty(row);
      if (party) appeared.add(party);
    }
    const rows = [...appeared].sort().map(p =>
      `<div class="legend-swatch-row"><span class="color-dot" style="background:${colors[p] ?? '#888'}"></span><span>${p}</span></div>`).join('');
    section.innerHTML = `<p class="section-label">Legenda – ${selectedView === 'grootste' ? 'grootste' : 'tweede'} partij</p><div class="legend-swatches">${rows}</div>`;
  } else if (selectedParty) {
    const max = maxOf(Object.values(votingData).map(r => getPercentage(r, selectedParty!)), 0);
    section.innerHTML = gradientLegend('Legenda', colors[selectedParty] ?? '#888888', max);
  } else {
    section.hidden = true;
  }
}

// ── Bediening ───────────────────────────────────────────────────────────────

function populatePartySelect(): void {
  const select = $<HTMLSelectElement>('party-select');
  select.innerHTML = '<option value="">— selecteer een partij —</option>';
  for (const party of Object.keys(dataset().partyColors)) select.add(new Option(party, party));
  select.value = selectedParty ?? '';
}

function populateDatasetSelect(): void {
  const select = $<HTMLSelectElement>('dataset-select');
  datasets.forEach((ds, i) => select.add(new Option(ds.title, String(i))));
  select.addEventListener('change', async () => {
    selectedDatasetIdx = Number(select.value);
    selectedParty = null;
    loadDatasetData();
    populatePartySelect();
    try {
      geojsonData = await fetchGeoJSON();
    } catch (err) {
      console.error('GeoJSON laadfout bij wisselen dataset:', err);
      geojsonData = null;
      showError(err);
    }
    renderLayer();
    updateLegend();
    resetInfoBox();
    fitToLayer();
    syncHash();
  });
}

function showError(err: unknown): void {
  $('error-msg').hidden = false;
  $('error-text').textContent = `⚠️ ${err instanceof Error ? err.message : String(err)}`;
}

/** Bewaart de keuze in de URL zodat een weergave deelbaar is. */
function syncHash(): void {
  const params = new URLSearchParams();
  if (selectedDatasetIdx) params.set('d', String(selectedDatasetIdx));
  if (selectedView !== 'partij') params.set('v', selectedView);
  if (selectedParty) params.set('p', selectedParty);
  const hash = params.toString();
  history.replaceState(null, '', hash ? `#${hash}` : location.pathname + location.search);
}

function readHash(): void {
  const params = new URLSearchParams(location.hash.slice(1));
  const d = Number(params.get('d') ?? 0);
  if (Number.isInteger(d) && d >= 0 && d < datasets.length) selectedDatasetIdx = d;
  const v = params.get('v');
  if (v === 'volmachten' || v === 'grootste' || v === 'tweede') selectedView = v;
  const p = params.get('p');
  if (p && p in dataset().partyColors) selectedParty = p;
}

function setupPanel(): void {
  const panel = $('panel');
  const handle = $('panel-handle');
  handle.addEventListener('click', () => {
    const open = panel.classList.toggle('open');
    handle.setAttribute('aria-expanded', String(open));
    setTimeout(() => map.invalidateSize(), 250);
  });
}

async function init(): Promise<void> {
  readHash();
  initMap();
  setupPanel();
  loadDatasetData();
  populateDatasetSelect();
  populatePartySelect();

  const datasetSelect = $<HTMLSelectElement>('dataset-select');
  const viewSelect = $<HTMLSelectElement>('view-select');
  datasetSelect.value = String(selectedDatasetIdx);
  viewSelect.value = selectedView;
  $('party-section').hidden = selectedView !== 'partij';

  viewSelect.addEventListener('change', () => {
    selectedView = viewSelect.value as View;
    $('party-section').hidden = selectedView !== 'partij';
    updateMapColors();
    syncHash();
  });

  $<HTMLSelectElement>('party-select').addEventListener('change', e => {
    selectedParty = (e.target as HTMLSelectElement).value || null;
    updateMapColors();
    syncHash();
  });

  try {
    geojsonData = await fetchGeoJSON();
    renderLayer();
    updateLegend();
    resetInfoBox();
    fitToLayer();
  } catch (err) {
    console.error('Initialisatiefout:', err);
    showError(err);
  } finally {
    $('loading-msg').hidden = true;
  }
}

document.addEventListener('DOMContentLoaded', init);
