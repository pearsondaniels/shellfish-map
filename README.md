# Puget Sound shellfish map

Static page (no build step): crab areas 8-2 to 13, DOH/WDFW beach status, Seattle low tides.

Live: https://pearsondaniels.github.io/shellfish-map/ (views: `#crab`, `#clams` (clams & oysters), `#razors`; `#tides` opens the clam view at the tide strip)

## Files
- `index.html`, `styles.css`, `app.js`: the page. Leaflet 1.9.4 from cdnjs; OSM tiles.
- `data/crab-seasons.json`: **update each June** (and whenever WDFW changes dates). Inclusive dates, Pacific time.
- `data/razor-digs.json`: dates refresh daily from WDFW (`scripts/update_digs.py`, run by `.github/workflows/publish.yml`). If the page can't be read with confidence, the run fails, GitHub emails, and the old data stays. **Beach closures and notes are still by hand.** Test: `python3 scripts/test_update_digs.py`.
- `data/razor-beaches.geojson`: the five razor beaches as shoreline lines, built once from OpenStreetMap coastline (ODbL, credited in the map attribution).
- `data/crab-areas.geojson`: WDFW marine area polygons, fetched once (see below). Ocean areas 1–4 are clipped at 124.9°W so they hug the coast; redo the clip if you re-fetch.
- Publishing: every push to `master` publishes to GitHub Pages.
- `deploy.sh`: the earlier AWS hosting; creates the S3 bucket, OAC and CloudFront distribution on first run (ids saved in `.deploy.env`); later runs upload and invalidate.

## Live sources (browser fetch, CORS `*`, no keys)
- Beaches: WA DOH/WDFW ArcGIS `Recreational_Shellfish_Beaches/FeatureServer/0`. Rows repeat per beach, sometimes with different statuses; the most restrictive wins (`Closed` > seasonal/unclassified > conditionally open > open).
- Tides: NOAA CO-OPS station 9447130, hi/lo predictions, lows only.

## Refresh crab polygons
```
curl -G 'https://geodataservices.wdfw.wa.gov/arcgis/rest/services/FP_Projects/Recreational_Marine_Area/MapServer/2/query' \
  --data-urlencode "where=AreaName IN ('8-2','9','10','11','12','13')" -d outFields=AreaName,AreaTitle \
  -d returnGeometry=true -d outSR=4326 -d maxAllowableOffset=0.002 -d geometryPrecision=4 -d f=geojson -o data/crab-areas.geojson
```

## Local preview
`python3 -m http.server 8000` then open http://localhost:8000

## Guide photos

`images/*.jpg` are freely licensed Wikimedia Commons photos, resized to 800 px. `images/credits.json` holds author, license and source page for each; the guide shows the credit under every photo and in a Photo credits list. Keep credits.json in step if you swap a photo.
