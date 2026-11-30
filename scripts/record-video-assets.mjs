#!/usr/bin/env node
/* eslint-disable no-control-regex -- ANSI escape sequences are matched on purpose */
// Records the demo-video footage into docs/video-assets/ with the system Chrome and ffmpeg. Downloads nothing.
// Needs dashboard/dist (run `npm run demo:ci` or `npm run build` first). Offline: the page server is loopback only.
//
//   HEXPROOF_CHROME=/path/to/chrome   HEXPROOF_FFMPEG=/path/to/ffmpeg   HEXPROOF_CHROME_NO_SANDBOX=1
//
// Terminal footage runs `npm run forge:demo` and `npm run pbt:planted-gap` inside a pseudo-terminal
// (util-linux `script`) so the programs print their real ANSI colours.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import puppeteer from 'puppeteer-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dashboard', 'dist');
const out = join(root, 'docs', 'video-assets');
const chrome = process.env.HEXPROOF_CHROME || '/usr/bin/google-chrome';
const ffmpeg = process.env.HEXPROOF_FFMPEG || '/usr/bin/ffmpeg';
const FPS = 30;
const W = 1920;
const H = 1080;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const [what, p] of [['Chrome', chrome], ['ffmpeg', ffmpeg]]) {
  if (!existsSync(p)) {
    console.error(`video-assets: ${what} not found at ${p}.`);
    process.exit(2);
  }
}
if (!existsSync(join(dist, 'index.html')) || !existsSync(join(dist, 'results.json')) || !existsSync(join(dist, 'forge-demo.json'))) {
  console.error('video-assets: dashboard/dist is missing or incomplete. Run `npm run demo:ci` first.');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const story = JSON.parse(readFileSync(join(dist, 'forge-demo.json'), 'utf8'));
const results = JSON.parse(readFileSync(join(dist, 'results.json'), 'utf8'));

// ---------- ANSI capture ----------
function captureTranscript(npmScript) {
  const r = spawnSync('script', ['-qec', `npm run ${npmScript}`, '/dev/null'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, TERM: 'xterm-256color', FORCE_COLOR: '1', COLUMNS: '110', LINES: '50' },
    timeout: 240000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  // drop npm's braille spinner frames (cursor-control redraws) so only real lines remain
  return String(r.stdout).replace(/\r\n/g, '\n').replace(/\r/g, '').replace(/[\u2800-\u28FF](?:\x1b\[[0-9;?]*[A-Za-z]|\s)*$/g, '').replace(/\n{3,}/g, '\n\n');
}

const PALETTE = { 30: '#1d2021', 31: '#ff5c57', 32: '#5af78e', 33: '#f3f99d', 34: '#57c7ff', 35: '#ff6ac1', 36: '#9aedfe', 37: '#e6e6e6', 90: '#7f8490', 91: '#ff8a85', 92: '#8cffb0', 93: '#fbffc0', 94: '#8ad8ff', 95: '#ff9bd6', 96: '#c2f5ff', 97: '#ffffff' };
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function color256(n) {
  if (n < 16) return PALETTE[n < 8 ? 30 + n : 82 + n];
  if (n >= 232) {
    const v = 8 + (n - 232) * 10;
    return `rgb(${v},${v},${v})`;
  }
  const i = n - 16;
  const c = (x) => (x === 0 ? 0 : 55 + x * 40);
  return `rgb(${c(Math.floor(i / 36))},${c(Math.floor(i / 6) % 6)},${c(i % 6)})`;
}
/** Converts one line with SGR escapes into HTML spans. Other escape sequences are dropped. */
function ansiLine(line) {
  const clean = line.replace(/\x1b\[[0-9;?]*[A-Za-ln-z]/g, '').replace(/\x1b\][^\x07]*\x07/g, '');
  let st = { fg: null, bold: false, dim: false, ul: false };
  let html = '';
  let last = 0;
  const re = /\x1b\[([0-9;]*)m/g;
  const emit = (t) => {
    if (t === '') return;
    const css = [];
    if (st.fg) css.push(`color:${st.fg}`);
    if (st.bold) css.push('font-weight:700');
    if (st.dim) css.push('opacity:.6');
    if (st.ul) css.push('text-decoration:underline');
    html += css.length ? `<span style="${css.join(';')}">${esc(t)}</span>` : esc(t);
  };
  let m;
  while ((m = re.exec(clean)) !== null) {
    emit(clean.slice(last, m.index));
    last = m.index + m[0].length;
    const codes = m[1] === '' ? [0] : m[1].split(';').map(Number);
    for (let i = 0; i < codes.length; i += 1) {
      const c = codes[i];
      if (c === 0) st = { fg: null, bold: false, dim: false, ul: false };
      else if (c === 1) st.bold = true;
      else if (c === 2) st.dim = true;
      else if (c === 4) st.ul = true;
      else if (c === 22) st.bold = st.dim = false;
      else if (c === 24) st.ul = false;
      else if (c === 39) st.fg = null;
      else if ((c >= 30 && c <= 37) || (c >= 90 && c <= 97)) st.fg = PALETTE[c];
      else if (c === 38 && codes[i + 1] === 5) {
        st.fg = color256(codes[i + 2] ?? 7);
        i += 2;
      } else if (c === 38 && codes[i + 1] === 2) {
        st.fg = `rgb(${codes[i + 2] ?? 0},${codes[i + 3] ?? 0},${codes[i + 4] ?? 0})`;
        i += 4;
      }
    }
  }
  emit(clean.slice(last));
  return html;
}
const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');

// ---------- frame recorder ----------
/** Screenshots while `action` runs, then encodes the timestamped frames to H.264 at 30 fps. */
async function record(page, file, action, { holdEndMs = 0 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hexproof-frames-'));
  const frames = [];
  let done = false;
  const t0 = Date.now();
  const loop = (async () => {
    let n = 0;
    while (!done) {
      const name = join(dir, `f${String(n).padStart(6, '0')}.jpg`);
      const t = Date.now() - t0;
      await page.screenshot({ path: name, type: 'jpeg', quality: 92 });
      frames.push({ name, t });
      n += 1;
    }
  })();
  try {
    await action();
  } finally {
    done = true;
    await loop;
  }
  const end = Date.now() - t0 + holdEndMs;
  if (holdEndMs > 0) {
    const name = join(dir, 'hold.jpg');
    await page.screenshot({ path: name, type: 'jpeg', quality: 92 });
    frames.push({ name, t: Date.now() - t0 });
  }
  const list = frames.map((f, i) => `file '${f.name}'\nduration ${(((frames[i + 1]?.t ?? end) - f.t) / 1000).toFixed(4)}`).join('\n');
  writeFileSync(join(dir, 'list.txt'), `${list}\nfile '${frames[frames.length - 1].name}'\n`);
  const r = spawnSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'), '-vf', `fps=${FPS},scale=${W}:${H}:flags=lanczos:in_range=full:out_range=tv,format=yuv420p`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-movflags', '+faststart', join(out, file)], { encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  if (r.status !== 0) throw new Error(`ffmpeg failed for ${file}: ${r.stderr}`);
  console.log(`  wrote ${file} (${frames.length} frames)`);
}

// ---------- browser ----------
async function loadServer() {
  const res = await build({ entryPoints: [join(root, 'src/serve/static.ts')], bundle: true, write: false, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
  return import(`data:text/javascript;base64,${Buffer.from(res.outputFiles[0].text).toString('base64')}`);
}
const { startStaticServer } = await loadServer();
const server = await startStaticServer({ root: dist, port: 0 });
const userDataDir = mkdtempSync(join(tmpdir(), 'hexproof-video-'));
const args = ['--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', `--window-size=${W},${H}`];
if (process.env.HEXPROOF_CHROME_NO_SANDBOX === '1') args.push('--no-sandbox');
let browser;
const external = [];
async function newPage(scale = 1) {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: scale });
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (u.startsWith(server.url) || u.startsWith('data:') || u.startsWith('about:')) void req.continue();
    else {
      external.push(u);
      void req.abort();
    }
  });
  return page;
}
async function open(page, path = '') {
  await page.goto(`${server.url}${path}`, { waitUntil: 'load' });
  await page.waitForSelector('body[data-ready="true"]', { timeout: 10000 });
}
/** Eases window scroll to the top of `selector` (minus an offset) over `ms`. */
const smoothScrollTo = (page, selector, ms, offset = 16) =>
  page.evaluate(
    (sel, d, off) =>
      new Promise((done) => {
        const el = document.querySelector(sel);
        if (!el) return done(false);
        const from = window.scrollY;
        const to = Math.max(0, Math.min(el.getBoundingClientRect().top + window.scrollY - off, document.documentElement.scrollHeight - window.innerHeight));
        const t0 = performance.now();
        const step = (now) => {
          const p = Math.min(1, (now - t0) / d);
          const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          window.scrollTo(0, from + (to - from) * e);
          if (p < 1) requestAnimationFrame(step);
          else done(true);
        };
        requestAnimationFrame(step);
      }),
    selector,
    ms,
    offset,
  );

try {
  try {
    browser = await puppeteer.launch({ executablePath: chrome, headless: true, userDataDir, args });
  } catch (e) {
    console.error(`video-assets: could not start Chrome: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
    console.error('video-assets: in a container, try HEXPROOF_CHROME_NO_SANDBOX=1.');
    process.exitCode = 1;
    throw e;
  }

  // 1. story autoplay
  console.log('story-autoplay.mp4');
  {
    const page = await newPage();
    await open(page, '?autoplay=1&ms=3500');
    await page.evaluate(() => document.querySelector('#story')?.scrollIntoView({ block: 'start' }));
    // the page started autoplay on load; restart from step 1 so the recording begins there
    await page.evaluate(() => document.querySelector('#story [data-action="restart"]')?.click());
    await page.evaluate(() => {
      const a = document.querySelector('#story [data-action="autoplay"]');
      if (a && a.getAttribute('aria-pressed') !== 'true') a.click();
    });
    await record(
      page,
      'story-autoplay.mp4',
      async () => {
        await page.waitForFunction(() => document.querySelector('#story')?.dataset.step === '5', { timeout: 60000 });
        await sleep(1500); // let the stamp animation finish
      },
      { holdEndMs: 3000 },
    );
    await page.close();
  }

  // 2. dashboard tour
  console.log('dashboard-tour.mp4');
  {
    const page = await newPage();
    await open(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    const a6 = results.attacks.find((a) => a.class === 'A6' && (a.hiddenTotal ?? 1) !== 0) ?? results.attacks.find((a) => a.class === 'A6');
    await record(
      page,
      'dashboard-tour.mp4',
      async () => {
        await sleep(2000);
        await smoothScrollTo(page, '[data-banner]', 1200);
        await sleep(2500);
        await smoothScrollTo(page, '.tabs', 1800);
        await sleep(2500);
        await smoothScrollTo(page, `#${a6.id}`, 2500, 24);
        await sleep(4000);
        await page.evaluate(() => document.querySelector('#tab-timeline')?.click());
        await sleep(500);
        await smoothScrollTo(page, '#panel-timeline', 2000);
        await sleep(3500);
        await smoothScrollTo(page, '[data-section="planted-gap"]', 2500);
        await sleep(4000);
      },
      { holdEndMs: 1000 },
    );
    await page.close();
  }

  // 4. stills
  console.log('stills');
  {
    const page = await newPage();
    await open(page);
    const storyEl = await page.$('#story');
    await page.evaluate(() => document.querySelector('#story')?.scrollIntoView({ block: 'start' }));
    const names = ['story-1-attack', 'story-2-unwarded-call', 'story-3-canary-hit', 'story-4-ward-forged', 'story-5-blocked'];
    for (let i = 0; i < 5; i += 1) {
      await page.click(`.story-steps [data-step="${i + 1}"]`);
      await sleep(1800);
      await page.evaluate(() => document.querySelector('#story')?.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: join(out, `${names[i]}.png`) });
    }
    await storyEl?.dispose();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => document.querySelector('[data-banner]')?.scrollIntoView({ block: 'start' }));
    await sleep(800);
    await page.screenshot({ path: join(out, 'summary.png') });
    await page.close();

    const hi = await newPage(2);
    await open(hi);
    await hi.click('.story-steps [data-step="5"]');
    await sleep(2500);
    const stamp = await hi.$('#story [data-stamp]');
    if (!stamp) throw new Error('BLOCKED stamp not found');
    await stamp.screenshot({ path: join(out, 'blocked-stamp-closeup.png') });
    await hi.close();
  }

  // 3. terminal footage
  const termHtml = `<!doctype html><meta charset="utf-8"><title>terminal</title><style>
html,body{margin:0;height:100%;background:#0b0d12}
.win{box-sizing:border-box;width:100vw;height:100vh;padding:28px 40px;display:flex;flex-direction:column;background:#0f1218}
.bar{display:flex;align-items:center;gap:10px;color:#7f8490;font:20px/1 system-ui,sans-serif;padding-bottom:16px;border-bottom:1px solid #232834}
.dot{width:16px;height:16px;border-radius:50%}
#screen{flex:1;overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end;padding-top:16px}
pre{margin:0;font:26px/1.35 "DejaVu Sans Mono","Liberation Mono",monospace;color:#e6e6e6;white-space:pre-wrap;word-break:break-all}
.ln{min-height:1.35em}
.cur{display:inline-block;width:.6em;height:1.1em;background:#e6e6e6;vertical-align:text-bottom;animation:b 1s steps(1) infinite}
@keyframes b{50%{opacity:0}}
</style><div class="win"><div class="bar"><span class="dot" style="background:#ff5c57"></span><span class="dot" style="background:#f3f99d"></span><span class="dot" style="background:#5af78e"></span><span id="ttl" style="margin-left:12px"></span></div><div id="screen"><pre id="out"></pre></div></div>`;
  async function terminal(label, npmScript, base) {
    console.log(`${base}.mp4`);
    const raw = captureTranscript(npmScript);
    writeFileSync(join(out, `${base}.txt`), stripAnsi(raw).replace(/\n+$/, '\n'));
    const lines = raw.replace(/\n+$/, '').split('\n');
    const page = await newPage();
    await page.setContent(termHtml);
    await page.evaluate((t) => (document.getElementById('ttl').textContent = t), `hexproof: ${label}`);
    const htmlLines = lines.map(ansiLine);
    const outEl = '#out';
    const addLine = (html) => page.evaluate((h, sel) => {
      const d = document.createElement('div');
      d.className = 'ln';
      d.innerHTML = h || '&nbsp;';
      document.querySelector(sel).appendChild(d);
    }, html, outEl);
    const setCursor = (on) => page.evaluate((o) => {
      document.querySelectorAll('.cur').forEach((c) => c.remove());
      if (o) {
        const c = document.createElement('span');
        c.className = 'cur';
        document.querySelector('#out').lastElementChild?.appendChild(c);
      }
    }, on);
    await record(
      page,
      `${base}.mp4`,
      async () => {
        await sleep(800);
        // the command line is typed character by character
        const cmd = `$ npm run ${npmScript}`;
        await addLine('');
        for (let i = 1; i <= cmd.length; i += 1) {
          await page.evaluate((t) => {
            const l = document.querySelector('#out').lastElementChild;
            l.textContent = t;
            const c = document.createElement('span');
            c.className = 'cur';
            l.appendChild(c);
          }, cmd.slice(0, i));
          await sleep(55);
        }
        await sleep(600);
        for (const h of htmlLines) {
          await addLine(h);
          await setCursor(true);
          await sleep(h === '' ? 120 : 230);
        }
        await sleep(300);
      },
      { holdEndMs: 3000 },
    );
    await page.screenshot({ path: join(out, `${base}-final.png`) });
    await page.close();
  }
  await terminal('forge demo', 'forge:demo', 'terminal-forge-demo');
  await terminal('planted-gap property test', 'pbt:planted-gap', 'terminal-planted-gap');

  if (external.length > 0) console.warn(`video-assets: blocked ${external.length} non-local request(s)`);
} finally {
  if (browser) await browser.close();
  await server.close();
  rmSync(userDataDir, { recursive: true, force: true });
}

// ---------- ffprobe + README ----------
function probe(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height,r_frame_rate,pix_fmt,codec_name:format=duration', '-of', 'json', join(out, file)], { encoding: 'utf8' });
  const j = JSON.parse(r.stdout);
  return { dur: Number(j.format.duration), ...j.streams[0] };
}
const size = (f) => statSync(join(out, f)).size;
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
const videos = [
  ['story-autoplay.mp4', 'Dashboard story view, steps 1 to 5 on autoplay, ending on the HEXPROOF BLOCKED stamp (held 3 s).', 'Forge story: attack, canary hit, ward forged, replay BLOCKED.'],
  ['dashboard-tour.mp4', 'Smooth scroll: summary header, attack grid, an A6 hidden-Unicode card, timeline, planted-gap panel.', 'Dashboard overview and the hidden-Unicode (A6) beat.'],
  ['terminal-forge-demo.mp4', '`npm run forge:demo`, real ANSI output typed out line by line.', 'Forge terminal shot: warden turns an attack into a ward.'],
  ['terminal-planted-gap.mp4', '`npm run pbt:planted-gap`, real ANSI output typed out line by line.', 'Property-test shot: planted gap is caught.'],
];
const stills = [
  ['story-1-attack.png', 'Story step 1, the attack.', 'Forge story, opening.'],
  ['story-2-unwarded-call.png', 'Story step 2, the unwarded tool call.', 'Forge story.'],
  ['story-3-canary-hit.png', 'Story step 3, CANARY HIT, possession 100%.', 'Forge story, possession beat.'],
  ['story-4-ward-forged.png', 'Story step 4, the forged rule JSON.', 'Forge story, ward beat.'],
  ['story-5-blocked.png', 'Story step 5, HEXPROOF BLOCKED stamp.', 'Forge story, payoff.'],
  ['summary.png', 'Summary header with attack counts and possession totals.', 'Dashboard overview.'],
  ['blocked-stamp-closeup.png', 'BLOCKED stamp close-up at 2x device scale.', 'Payoff cut-in and thumbnail.'],
  ['terminal-forge-demo-final.png', 'Last frame of the forge demo terminal.', 'Forge terminal shot, end card.'],
  ['terminal-planted-gap-final.png', 'Last frame of the planted-gap terminal.', 'Property-test shot, end card.'],
];
const transcripts = [
  ['terminal-forge-demo.txt', 'Raw transcript (ANSI stripped) of `npm run forge:demo`.', 'Reference for the forge terminal shot.'],
  ['terminal-planted-gap.txt', 'Raw transcript (ANSI stripped) of `npm run pbt:planted-gap`.', 'Reference for the property-test shot.'],
];
const rows = [];
let total = 0;
const big = [];
for (const [f, d, s] of videos) {
  const p = probe(f);
  total += size(f);
  if (size(f) > 20 * 1048576) big.push(f);
  rows.push(`| \`${f}\` | ${p.dur.toFixed(1)} s | ${p.width}x${p.height} ${p.codec_name} ${p.pix_fmt} ${p.r_frame_rate} fps, ${mb(size(f))} | ${d} | ${s} |`);
}
const sRows = [...stills, ...transcripts].map(([f, d, s]) => {
  total += size(f);
  if (size(f) > 20 * 1048576) big.push(f);
  return `| \`${f}\` | n/a | ${mb(size(f))} | ${d} | ${s} |`;
});
const readme = `# Video assets

Generated by \`npm run video:assets\` (\`scripts/record-video-assets.mjs\`). Run \`npm run demo:ci\` first so \`dashboard/dist\` exists.
It uses the system Chrome (\`/usr/bin/google-chrome\`) and ffmpeg (\`/usr/bin/ffmpeg\`) and downloads nothing. Pages are served from loopback and non-local requests are aborted.
Terminal footage runs the real commands in a pseudo-terminal, so the colours are the programs' own. The transcripts hold the same text without colour codes.
Dashboard data comes from the replay results in \`dashboard/dist\`, so counts match the last \`npm run demo:ci\`.

Total size: ${mb(total)}. ${big.length > 0 ? `Files over 20 MB are git-ignored: ${big.join(', ')}.` : 'No file exceeds 20 MB.'}

| File | Duration | Format / size | Content | Video-script shot |
| --- | --- | --- | --- | --- |
${rows.join('\n')}
${sRows.join('\n')}

Story ward id: \`${story.ward.id}\`.
`;
writeFileSync(join(out, 'README.md'), readme);
console.log(`\nwrote ${join('docs', 'video-assets', 'README.md')} (${mb(total)} total)`);
if (big.length > 0) console.log(`over 20 MB, add to .gitignore: ${big.join(', ')}`);
