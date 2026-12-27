// Runs the gpx2map / gpx2anim / engraving Python tools in the browser with Pyodide.
// In: {files, output, lang, title, summit, theme, format, extra}
// Out: {type: "progress"|"log", text}, then {type: "done", files: [{name, data}]} or {type: "error", text, detail}

const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";
const MUXER = "https://cdn.jsdelivr.net/npm/mp4-muxer@5.2.2/build/mp4-muxer.mjs";
const PACKAGES = ["numpy", "scipy", "shapely", "pyproj", "requests", "contourpy", "fonttools", "matplotlib", "pillow"];
const ENGINE = ["gpx2map.py", "gpx2anim.py", "core/engine.py", "core/render.py"];
const FONTS = ["core/fonts/FunnelDisplay-Bold.ttf", "core/fonts/Mulish-Regular.ttf"];

const BOOTSTRAP = `
import argparse, os, shlex, shutil, sys, traceback
os.environ["MPLBACKEND"] = "Agg"
sys.argv = ["/app/gpx2map.py"]          # the engine derives its tool folder from argv[0]
sys.path.insert(0, "/app")
import gpx2map, gpx2anim, engine

def _error(self, message):
    raise SystemExit("Invalid option: " + message)
argparse.ArgumentParser.error = _error

def clear():
    os.chdir("/")                       # the current folder cannot be removed
    for d in ("/work", "/out"):
        shutil.rmtree(d, ignore_errors=True)
        os.makedirs(d)
    os.chdir("/out")                    # relative -o names land in the results

def run(output, names, lang, title, summit, theme, fmt, extra):
    """Same argument lists as scripts/render.sh. Returns (job to encode or None, error, traceback)."""
    try:
        args = [*names.to_py(), "--lang", lang, "--cache-dir", "/app/cache"]
        if title:
            args += ["--title", title]
        if summit:
            args.append("--summit")
        extra = shlex.split(extra)
        anim = output in ("gif", "mp4")
        if anim and fmt == "auto":
            fmt = "landscape"
        if output != "svg":
            args += ["--theme", theme]
        args += ["--format", fmt, "--out-dir", "/out"]
        if output == "gif":
            args.append("--gif")
        args += extra
        if anim:
            job = gpx2anim.plan(args, need_ffmpeg=False)
            if job is not None and job.ext == ".gif":
                gpx2anim.write_gif(job.frames(), job.out, job.fps, job.gif_scale)
                job = None
            return job, None, None
        tool = engine if output == "svg" else gpx2map
        sys.argv = ["/app/core/engine.py" if output == "svg" else "/app/gpx2map.py", *args]
        tool.main()
        return None, None, None
    except SystemExit as e:
        if e.code in (None, 0):
            return None, None, None
        return None, str(e.code), None
    except Exception as e:
        message = f"{type(e).__name__}: {e}".splitlines()[0]
        if type(e).__name__ == "ParseError":
            message = f"This file is not a valid GPX ({e})"
        return None, message, "".join(traceback.format_exc().splitlines(True)[-8:])

def rgba(image):
    return image.convert("RGBA").tobytes()
`;

const post = (type, text) => self.postMessage({ type, text });
const tick = () => new Promise(r => setTimeout(r, 2));
let ready;

async function fetchBytes(path) {
  const r = await fetch(new URL("./engine/" + path, self.location), { cache: "no-cache" });
  if (!r.ok) throw Object.assign(new Error(`Cannot load engine/${path}: HTTP ${r.status}`), { status: r.status });
  return new Uint8Array(await r.arrayBuffer());
}

async function init() {
  post("progress", "Loading the Python runtime…");
  const { loadPyodide } = await import(PYODIDE + "pyodide.mjs");
  const py = await loadPyodide({ indexURL: PYODIDE });
  py.setStdout({ batched: line => post("log", line) });
  py.setStderr({ batched: line => post("log", line) });
  post("progress", "Loading the Python packages…");
  await py.loadPackage(PACKAGES, { messageCallback: () => {}, errorCallback: line => post("log", line) });
  const loaded = Object.keys(py.loadedPackages).map(n => n.toLowerCase());
  const missing = PACKAGES.filter(p => !loaded.includes(p));
  if (missing.length) throw new Error("Could not load the Python packages: " + missing.join(", "));

  post("progress", "Loading the render engine…");
  py.FS.mkdirTree("/app/core/fonts");
  py.FS.mkdirTree("/app/cache");
  await Promise.all(ENGINE.map(async f => py.FS.writeFile("/app/" + f, await fetchBytes(f))));
  let fallback = false;
  await Promise.all(FONTS.map(async f => {
    try { py.FS.writeFile("/app/" + f, await fetchBytes(f)); }
    catch (e) { if (e.status !== 404) throw e; fallback = true; }
  }));
  if (fallback) py.runPython(`
import os, shutil, matplotlib
for f in ("DejaVuSans.ttf", "DejaVuSans-Bold.ttf"):
    shutil.copy(os.path.join(matplotlib.get_data_path(), "fonts", "ttf", f), "/app/core/fonts")
`);
  py.runPython(BOOTSTRAP);
  return py;
}

// H.264 first (plays everywhere), VP9 when the browser has no H.264 encoder.
async function pickCodec(width, height, fps) {
  if (typeof VideoEncoder === "undefined") throw new Error("This browser cannot encode video. Choose GIF animation instead.");
  const bitrate = Math.round(8e6 * (width * height) / (1920 * 1080));
  // the last H.264 entry is a higher level, for large or 60 fps videos
  for (const codec of ["avc1.640028", "avc1.4d0028", "avc1.42e028", "avc1.640033", "vp09.00.40.08"]) {
    const config = { codec, width, height, bitrate, framerate: fps };
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
    } catch (e) { /* unknown codec string: try the next one */ }
  }
  throw new Error("This browser has no usable video encoder. Choose GIF animation instead.");
}

// Frames are pulled from the Python generator one at a time, so memory stays flat.
async function encodeMp4(py, job) {
  const [width, height] = job.size.toJs(), { fps, n } = job;
  const config = await pickCodec(width, height, fps);
  const vp9 = config.codec.startsWith("vp09");
  post("log", `MP4 encoder: ${config.codec}`);
  if (vp9) post("log", "No H.264 encoder here, using VP9. Some players, such as QuickTime, cannot read VP9 in MP4.");
  const { Muxer, ArrayBufferTarget } = await import(MUXER);
  const muxer = new Muxer({
    target: new ArrayBufferTarget(), fastStart: "in-memory",
    video: { codec: vp9 ? "vp9" : "avc", width, height, frameRate: fps },
  });
  let failure = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: e => { failure = e; },
  });
  encoder.configure(config);
  const rgba = py.globals.get("rgba"), frames = job.frames();
  try {
    for (let i = 0; i < n; i++) {
      const { done, value: image } = frames.next();
      if (done) break;
      const bytes = rgba(image);
      image.destroy();
      const view = bytes.getBuffer("u8");
      const frame = new VideoFrame(view.data, {
        format: "RGBA", codedWidth: width, codedHeight: height,
        timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps),
      });
      view.release();
      bytes.destroy();
      if (failure) { frame.close(); throw failure; }
      encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      do await tick(); while (encoder.encodeQueueSize > 4 && !failure);   // let the encoder output run
    }
    await encoder.flush();
    if (failure) throw failure;
    muxer.finalize();
  } finally {
    if (encoder.state !== "closed") encoder.close();
    frames.destroy();
    rgba.destroy();
  }
  return new Uint8Array(muxer.target.buffer);
}

async function render(req) {
  ready ||= init().catch(e => { ready = null; throw e; });
  const py = await ready;
  py.runPython("clear()");
  const names = [];
  for (const [i, file] of req.files.entries()) {
    names.push(`/work/${String(i + 1).padStart(2, "0")}.gpx`);
    py.FS.writeFile(names[i], new Uint8Array(await file.arrayBuffer()));
  }
  post("progress", "Rendering…");
  const run = py.globals.get("run");
  const result = run(req.output, names, req.lang, req.title, req.summit, req.theme, req.format, req.extra);
  const [job, error, detail] = [result.get(0), result.get(1), result.get(2)];
  result.destroy();
  run.destroy();
  if (error) return self.postMessage({ type: "error", text: error, detail });

  const files = [];
  if (job) {
    post("progress", `Encoding ${job.n} frames…`);
    files.push({ name: job.out.split("/").pop(), data: await encodeMp4(py, job) });
    job.destroy();
  }
  for (const name of py.FS.readdir("/out")) {
    const path = "/out/" + name;
    if (name !== "." && name !== ".." && py.FS.isFile(py.FS.stat(path).mode)) files.push({ name, data: py.FS.readFile(path) });
  }
  self.postMessage({ type: "done", files }, files.map(f => f.data.buffer));
}

self.onmessage = async ({ data }) => {
  try { await render(data); }
  catch (e) {
    const lines = String(e?.message || e).trim().split("\n");
    self.postMessage({ type: "error", text: lines[lines.length - 1], detail: lines.slice(-8).join("\n") });
  }
};
