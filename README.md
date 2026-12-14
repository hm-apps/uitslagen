# Verkiezingsuitslagen Tilburg

Interactieve kaart met de uitslagen van de gemeenteraadsverkiezingen 2026 in Tilburg, per PC4-gebied, per postcode (PC6) en per stembureau. Live op <https://uitslagen.hmapps.nl>.

## Functies

- Drie datasets: cirkels per PC4, vormen per PC4 en cirkels per PC6/stembureau.
- Weergaven: partijscore, % volmachten, grootste partij en tweede partij.
- Tooltip en detailpaneel met de volledige uitslag per gebied.
- Deelbare link: dataset, weergave en partij staan in de URL (`#d=1&v=grootste&p=...`).
- Mobiel: het paneel is een uitschuifbaar onderpaneel.

## Ontwikkelen

Vereist Node.js 20 of nieuwer.

```bash
npm install
npm run dev        # lokaal met hot reload
npm run build      # typecheck + productiebuild in dist/
```

## Data bijwerken

De bron is `data/osv4-3_telling_gr2026_tilburg-1.csv`. De gegenereerde bestanden staan in de repo:

```bash
npm run data                               # schrijft data/datasets.js
node data/scripts/generate-pc4-geojson.js  # schrijft public/data/pc4_tilburg_centered.geojson
node data/scripts/generate-pc6-geojson.js  # schrijft public/data/pc6_tilburg_centered.geojson
```

## Structuur

| Pad | Inhoud |
|---|---|
| `src/main.ts` | Kaartlogica (Leaflet) |
| `src/style.css` | Opmaak, inclusief mobiele weergave |
| `data/datasets.js` | Gegenereerde uitslagen (typen in `data/datasets.d.ts`) |
| `public/data/*.geojson` | Geometrie, wordt tijdens runtime opgehaald |

## Hosting

Docker: multi-stage build (Node bouwt, nginx serveert). Op de server:

```bash
cd ~/apps/uitslagen && bash deploy.sh
```

Kaartachtergrond: OpenStreetMap. Kaartbibliotheek: [Leaflet](https://leafletjs.com/).
