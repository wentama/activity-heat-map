# Activity Heat Map

Explore repeated passes along GPX tracks, narrow the area and dates, and download a high-resolution PNG. The app runs entirely in the browser. The default view uses the Ocean palette and Kernel density (KDE) with 100% opacity, a 2 px density spread and smoothing off. It opens with 53 fictional Los Angeles metro activities (18 runs, 18 walks and 17 rides). The Westside routes follow fictional loops and out-and-back paths with generated speeds, sampling intervals and start times. All routes and dates are synthetic. **Load sample data** restores the demo. **Clear data** removes the current dataset, clears the selection and filters, and returns to an empty map while keeping appearance preferences. **Reset** under Filters keeps the loaded activities.

## Local development

Use Node.js 24 and npm. From the repository root run these commands.

```sh
npm ci
npm test
npm run dev
```

Open the URL printed by Vite, normally http://localhost:5173/activity-heat-map/. Use a recent browser with Web Workers, OffscreenCanvas, and Canvas 2D support. Chrome is used for the browser checks.

- Run `npm run build` to create the static site in `dist/`.
- Run `npm run preview` to serve that build locally.
- With the dev server running, use `npm run smoke` in another terminal to drive an installed Google Chrome through rectangle edits, export, ZIP import and time filtering. This requires network access to OpenFreeMap. For a preview server use `npm run smoke -- http://localhost:4173/activity-heat-map/`.
- The offline Node tests cover parsing, CRC errors, duplicate detection, UTC filters, clipped statistics, cell traversal, and normalization.

## Using the app

1. Upload or drop one UTF-8 GPX or a ZIP. Open **Supported formats** for five downloadable synthetic examples. Nested folders and mixed-case extensions work. macOS metadata entries in __MACOSX folders or with a `._` filename prefix count as ignored. The summary reports successful, ignored, duplicate, and invalid files. Failed or empty imports leave the previous dataset in place.
2. Running is selected by default on startup, upload, and Reset. Select any combination of activity types. If **unclassified** appears, assign those files together or keep them excluded. Type matching uses the first recognized type, activityType or sport value in a file. For example, Trail Run maps to Running, Hiking to Walking, and Ride to Cycling. Speed plays no role.
3. Adjust the date range and optionally expand **Time range**. The start and end define one continuous interval. They do not repeat daily. Times include the entire selected end minute. An omitted time means the beginning or end of its day. GPX offsets are honored. Local start times without offsets are compared as written, without browser timezone conversion.
4. Choose **Draw area**, then drag a rectangle. Drag its center to move it and its corners to resize. Draw again to replace it, or use **Clear**. The expand icon fits the current results. **Reset** clears the area and restores Running, the full date range and Most frequent. On narrow screens the sliders button opens the controls.
5. Turn off **Appearance → Map labels** to hide place names while keeping roads, boundaries, and routes. The export preview inherits this setting and lets you override it for the PNG.
6. **Export PNG** opens a preview with landscape (2400 × 1800), square (2400 × 2400), and portrait (1920 × 2400) options. Choose a title, legend, and statistics. Choose a background to switch to a route-only image. Different aspect ratios may include additional basemap around the selected region to avoid stretching or cropping the routes.

## Map views and statistics

- **Most frequent** opens automatically on import. Each activity contributes one vote at the center of its filtered track bounds. The app counts other centers within a 150-mile great-circle radius of each candidate and fits the tracks in the largest group. Ties favor tighter groups, then import order. There is no chain of overlapping neighborhoods. This is a framing tool, so other filtered tracks visible in the same viewport also count.
- **Central** fits every filtered track. The expand button is a shortcut to this view.
- **Current** restores the last manual pan and zoom for this dataset. Dragging or zooming switches to Current. Until you move the map it keeps the current framing.
- **Visible area** shows only the portions inside the map. Drawing a rectangle switches the statistics and PNG to **Drawn area**, even if you pan away. Clear the rectangle to return to the viewport. In the PNG preview, **Statistics → Selected region** uses the drawn area or visible map. **Global totals** uses all locations without changing the map framing. **Global** shows totals across all locations for the selected activity types and UTC date and time range. Zoom, pan, and drawn rectangles affect only the local figures. Unclassified activities count when assigned to a selected type.

## Frequency modes

**Traversal frequency** shows repeated passes. In the tiled grid, consecutive samples in one cell count once. Leaving and returning adds another visit. The table below describes how each method renders this mode.

**Activity frequency** (default) counts each activity once per 5 m cell across all tracks, segment breaks and returns to the selection. Twelve laps in one file contribute one per visited cell. Three separate activities contribute three where they overlap. The worker clears its per-tile visit bitsets at each activity boundary. All three methods use these counts and the same tile limits. Tiled grid displays the counts directly, Vector accumulation colors the GPS lines by count, and Kernel density smooths the counts into a relative intensity.

Changing mode updates the map and PNG normalization. Both modes use the same clipped geometry and statistics, so all laps still contribute distance and recorded time.

## Heatmap methods in traversal mode

| Method | What to expect |
| --- | --- |
| Tiled grid | Traversal counts in cells about 5 ground meters wide at the reference latitude. Up to 1,536 occupied tiles of 128 × 128 cells. |
| Vector accumulation | Overlapping GPS strokes brighten through additive blending. Brightness is relative and can saturate after about 51 full overlaps. |
| Kernel density (default) | Samples projected route length and approximates Gaussian smoothing with three box filters. Thickness controls bandwidth. |

In traversal mode, Vector accumulation and Kernel density normalize each rendering to its peak. Colors can differ between the screen and high-resolution export. All three use the same clipped statistics.

Run `node scripts/compare.mjs` with the dev server running, or pass the preview URL as an argument. This Chrome check blocks external requests and exercises the three methods, views, clipping and exports with synthetic data.

## Automatic import detection

Single and combined GPX files work directly or in a ZIP of individual, combined or mixed files. Distinct numeric track source IDs or dated track names identify separate activities. For ambiguous tracks, confirm whether to split them or keep them together. A dated name beginning with YYYY-MM-DD can supply a missing start, using midnight for date-only names. A simple distance description such as `3.50 mi` can supply a recorded total.

For the fifth format, include a UTF-8 CSV and GPX files in the same ZIP. The required columns are `activity_id,distance_meters,start_datetime,sport_type`. Use a local ISO date and time or an ISO timestamp with offset. Match the ID as text to GPX track `<src>` or the filename stem of an individual GPX. Optional columns include `moving_time_seconds`, `elapsed_time_seconds` and `has_route`. Only a matched table can add CSV-only rows marked `has_route=no`. Unrelated tables are ignored. Standalone CSV is unsupported. Limits include 50,000 CSV records and 50,000 activities.

Global statistics prefer recorded distance and moving time (elapsed time as fallback) and include explicit no-route records. Regional distance is clipped GPS geometry. For untimed routes with duration, an ≈ prefix marks estimates proportional to the route length in the region. Time-clipped timestamped routes use GPS-derived statistics. The same rules apply in PNG previews.

## Processing and statistics

- JSZip expands one candidate at a time and verifies its CRC. DOMParser preserves track and segment order. Each detected activity keeps all of its track segments. A segment needs two usable track points. Invalid coordinates break the path. Duplicate detection uses activity IDs first, otherwise start time, ordered coordinates, point timestamps and segment breaks. Identical untimed activities can therefore collapse into one.
- With the default full range, untimed edges contribute distance and visits. With narrower filters a timed track needs both timestamps on each edge. Entirely untimed tracks use the activity start or are omitted when unknown. Missing or decreasing timestamps contribute no duration. A dash indicates no timed duration observations. Recorded duration includes pauses between recorded points and sums across activities.
- Each consecutive pair is intersected with the selected longitude, latitude and time intervals using a shared linear parameter. Only the overlapping fraction contributes haversine distance and elapsed time. Each contributing activity counts once. A segment break or excursion outside the selection ends the current run of cells.
- Proj4js projects clipped coordinates to Web Mercator for alignment with Leaflet.
- For grid counts, a worker walks each line through grid boundaries in order (DDA). At exact corner crossings both axes advance together. In traversal mode only consecutive repeats are suppressed. A A B C B A adds two visits to A, two to B and one to C. Retracing and laps count again after leaving a cell. Counts stay separate from display styling.
- Appearance controls reuse raw counts. For grids, thickness expands centerlines, keeping the maximum where strokes overlap. Smoothing applies visual blur. Linear or logarithmic color mapping spans one visit through the observed maximum. Palettes are interpolated for map contrast. Opacity is composited separately.
- The map and PNG use the same Canvas renderer for [OpenFreeMap](https://openfreemap.org/quick_start/) vector tiles. The export preserves projected proportions, includes OpenMapTiles and OpenStreetMap credits with a basemap, and blocks incomplete tile exports. Choose **None** to export without network imagery.

## Privacy and limits

There is no application server, account, analytics, or persistent activity store. GPX data and filenames stay in browser memory. The hosting provider receives ordinary page requests. The default basemap requests public tiles from OpenFreeMap, revealing your IP address and approximate viewed areas. Choose **None before importing** to avoid tile requests associated with your routes. PNGs can reveal homes or other sensitive locations. Review them before sharing. ZIP and GPX files are ignored by Git.

The MVP limits archives to 40 MiB, 5,000 entries, 8 MiB per GPX or CSV, 96 MiB of expanded candidate data and 500,000 retained track points. Individual oversized files count as invalid. A calculation stops after 30 million cell visits. Use smaller archives on memory-constrained devices. XML parsing runs on the main thread and a large single file can briefly pause interaction. Use trusted archives. Encrypted archives, nested ZIP extraction, GPX route-only files, FIT and Strava sync are unsupported.

Designed for local and regional routes within Web Mercator's latitude range (about ±85.05°). Antimeridian crossings are unsupported. Sparse samples, long gaps, GPS drift and projection scale changes can affect accuracy. Tiles show a simplified street map, with limited labels and detail above zoom 14. Synthetic tracks are illustrative and unsuitable for navigation.

## GitHub Pages

Before the first push, run `git status --short --ignored` and confirm that any local `do_not_upload/` folder is marked `!!`. Run `git ls-files -- do_not_upload/` and `git log --all --oneline -- do_not_upload/` and verify both return no files or commits. Ignore rules do not remove previously committed data. Avoid force-adding private files or sharing a ZIP of the project directory. Local Git hooks are not transferred by cloning.

Create a GitHub repository named `activity-heat-map` and push these files to its `main` branch. In **Settings → Pages → Build and deployment**, select **GitHub Actions**. Run **Publish Pages** from Actions or push another change to main. The [Pages workflow](.github/workflows/pages.yml) installs locked dependencies, runs unit tests, builds Vite, and deploys only `dist/` using GitHub's [custom Pages workflow](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

The project URL is `https://<owner>.github.io/activity-heat-map/`. Change the base in [vite.config.js](vite.config.js) if deploying under a different path.
