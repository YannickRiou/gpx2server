# gpx2server

Render a GPX hike **online**, without installing anything and without an account. The web page
runs [gpx2map](https://github.com/YannickRiou/gpx2map) (themed PNG),
[gpx2anim](https://github.com/YannickRiou/gpx2anim) (GIF / MP4, 16:9, square or vertical) and the
gpx2engraving engine (laser-ready SVG for LightBurn) **in the browser**, with
[Pyodide](https://pyodide.org) (Python compiled to WebAssembly).

```
browser (GitHub Pages) ── Pyodide: gpx2map / gpx2anim / gpx2core ──▶ PNG / GIF / MP4 / SVG
        │
        └── map extent only ──▶ IGN servers (elevation model, lakes, orthophoto)
```

The GPX file stays on the device. The page only asks the IGN servers for the data of the map
extent, so the coverage is France. The first render downloads the Python runtime (about 40 MB,
then cached by the browser).

The **SVG** output is the laser-engraving file: title, track over contour lines, lakes, elevation
profile and statistics, with one colour per LightBurn operation (fill / line / cut). It is produced
by the engine embedded in gpx2map (which is gpx2engraving itself), so it carries no theme; the
plate shape follows `format` (`auto` fits the track).

**MP4** is encoded by the browser (WebCodecs): H.264 when the browser has the encoder, otherwise
VP9. A browser without WebCodecs can still produce the GIF.

## Publishing the site (once)

1. **Fork or create the repository** with the two submodules.
2. Settings → Pages → Source: **GitHub Actions**. The `Pages` workflow then builds the site at
   each push to `main` (`scripts/build_site.sh`: the form, the engine at the versions pinned by
   the submodules, the fonts and the theme thumbnails) and publishes it at
   `https://<user>.github.io/gpx2server/`.

To try the site locally: `git clone --recursive`, `bash scripts/build_site.sh _site`, then
`python3 -m http.server -d _site`.

## Optional: render on GitHub Actions

The page can also send the job to the `Render` workflow of this repository. This mode needs a
GitHub token, so it is for the owner of the repository. It is useful on a slow device, for a
long video, or when the GPX is at a URL.

A static page cannot store a file and a workflow input is limited to a few kilobytes, so the form
gzips the GPX in the browser, base64-encodes it, splits it in 900 kB parts and creates a
**secret gist** with them. The workflow rebuilds the file from the gist, renders, and the page
**deletes the gist** as soon as the run is over. Nothing is ever committed to this repository;
the artifact is kept 7 days.

Create a personal access token (classic) at Settings → Developer settings → Personal access
tokens, with the scopes `repo` (to dispatch the workflow), `gist` (to upload the GPX) and `user`
(to read your Actions minute balance). Paste it in the *GitHub Actions* section of the page. The
token never leaves your browser except towards `api.github.com`.

You can also skip the page: run the workflow from the **Actions** tab with URL(s) of the GPX
(Dropbox and Google Drive share links are accepted).

### Workflow inputs

| Input | Default | Meaning |
|---|---|---|
| `gpx` | | URL(s) separated by spaces, or the id of a gist made by the form |
| `output` | `mp4` | `png`, `gif`, `mp4`, or `svg` (laser-ready SVG for LightBurn) |
| `title` | track name | engraved title |
| `lang` | `en` | `en` or `fr`; keep it in the language of the title |
| `theme` | `wood` | any gpx2map theme; several with commas for `png` |
| `format` | `landscape` | `auto` (png only), `landscape`, `square`, `portrait` |
| `summit` | `true` | highest point in the title |
| `extra` | | anything gpx2map / gpx2anim accepts: `--track-smooth 8 --despike 10 --speed 1.5 --fps 24 --dpi 200 --track-color #E4572E --water osm --distance 12.4`… |

The form composes `extra` from its fields (dpi, fps, drawing time or pace, hold times,
smoothing, despike) and shows the equivalent command line.

### What a run costs

About 1 to 2 minutes to install the dependencies (pip cache), a few seconds for the IGN
elevation model (cached between runs), then 1 minute for a PNG or 2 to 4 minutes for a 15 s
MP4 at 1080p. Fonts (Funnel Display and Mulish, Google Fonts) are fetched and cached on the
first run; without network to Google Fonts the runner's DejaVu is used.

## Files

| Path | Role |
|---|---|
| `.github/workflows/pages.yml` | builds and publishes the site |
| `scripts/build_site.sh` | assembles the site: form, engine, fonts, thumbnails |
| `docs/index.html`, `docs/worker.js` | the page, and the worker that runs the engine with Pyodide |
| `.github/workflows/render.yml` | the workflow: checkout with submodules, Python 3.12, caches, fetch, render, upload |
| `scripts/fetch_gpx.sh` | URL(s) or gist → `work/01.gpx`, `02.gpx`… |
| `scripts/render.sh` | builds the gpx2map / gpx2anim command from the inputs, collects `out/` |
| `scripts/fonts.sh` | downloads the variable fonts and instances the static weights the engine expects |
| `gpx2map/`, `gpx2anim/` | submodules, each with its own `core/` submodule (gpx2core) |

## Privacy

In the browser mode, the GPX is read and rendered on the device. The IGN servers receive the
bounding box of the map, nothing else.

In the GitHub Actions mode, the repository is public, so its run logs are public too. Hence: the
GPX never lands in the repository, the gist is secret (not listed, only reachable by its id), its
id is masked in the log and the gist is deleted after the run, and the log shows the title,
distances and lake names but no coordinates. Two things remain visible to others: the run log
itself, and the **artifact**, which any logged-in GitHub user can download from a public
repository's run page while it exists (7 days).

## Licence

MIT.
