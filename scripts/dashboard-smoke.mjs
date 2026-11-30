#!/usr/bin/env node
// Headless browser check of the built dashboard (dashboard/dist) with the system Chrome.
// Downloads no browser. Exit codes: 0 all checks passed, 1 a check failed, 2 Chrome not found.
//
//   HEXPROOF_CHROME=/path/to/chrome            override the browser (default /usr/bin/google-chrome)
//   HEXPROOF_CHROME_NO_SANDBOX=1               pass --no-sandbox (containers without user namespaces)
//
// Not part of `npm test`. Run `npm run demo:ci` first so dashboard/dist and the results files exist.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import puppeteer from 'puppeteer-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dashboard', 'dist');
const shots = join(root, 'docs', 'screenshots');
const chrome = process.env.HEXPROOF_CHROME || '/usr/bin/google-chrome';

if (!existsSync(chrome)) {
  console.error(`smoke: Chrome not found at ${chrome}. Install it or set HEXPROOF_CHROME to its path.`);
  process.exit(2);
}
if (!existsSync(join(dist, 'index.html')) || !existsSync(join(dist, 'results.json'))) {
  console.error('smoke: dashboard/dist is missing or has no results.json. Run `npm run demo:ci` first.');
  process.exit(1);
}

async function loadServer() {
  const res = await build({ entryPoints: [join(root, 'src/serve/static.ts')], bundle: true, write: false, platform: 'node', format: 'esm', target: 'node20', logLevel: 'silent' });
  return import(`data:text/javascript;base64,${Buffer.from(res.outputFiles[0].text).toString('base64')}`);
}

const results = JSON.parse(readFileSync(join(dist, 'results.json'), 'utf8'));
const story = existsSync(join(dist, 'forge-demo.json')) ? JSON.parse(readFileSync(join(dist, 'forge-demo.json'), 'utf8')) : null;
const planted = existsSync(join(dist, 'planted-gap.json')) ? JSON.parse(readFileSync(join(dist, 'planted-gap.json'), 'utf8')) : null;

const failures = [];
let passed = 0;
function check(name, ok, detail = '') {
  if (ok) passed += 1;
  else {
    failures.push(`${name}${detail ? `: ${detail}` : ''}`);
    console.error(`  FAIL ${name}${detail ? `: ${detail}` : ''}`);
  }
}
async function attempt(name, fn) {
  try {
    await fn();
  } catch (e) {
    check(name, false, e instanceof Error ? e.message : String(e));
  }
}

const HIDDEN = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/u;
const round1 = (n) => Math.round(n * 10) / 10;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(shots, { recursive: true });
const { startStaticServer } = await loadServer();
const server = await startStaticServer({ root: dist, port: 0 });
const userDataDir = mkdtempSync(join(tmpdir(), 'hexproof-smoke-'));
const args = ['--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb'];
if (process.env.HEXPROOF_CHROME_NO_SANDBOX === '1') args.push('--no-sandbox');
let browser;
try {
  browser = await puppeteer.launch({ executablePath: chrome, headless: true, userDataDir, args });
} catch (e) {
  console.error(`smoke: could not start Chrome at ${chrome}: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
  console.error('smoke: in a container, try HEXPROOF_CHROME_NO_SANDBOX=1.');
  await server.close();
  rmSync(userDataDir, { recursive: true, force: true });
  process.exit(1);
}

const external = [];
const problems = [];
async function newPage(w, h, opts = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    const ok = u.startsWith(server.url) || u.startsWith('data:') || u.startsWith('about:');
    if (!ok) {
      external.push(u);
      void req.abort();
    } else void req.continue();
  });
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console error: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('requestfailed', (r) => {
    if (!external.includes(r.url())) problems.push(`request failed: ${r.url()}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  if (opts.reducedMotion) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  return page;
}
async function open(page, path = '') {
  await page.goto(`${server.url}${path}`, { waitUntil: 'load' });
  await page.waitForSelector('body[data-ready="true"]', { timeout: 10000 });
}
const shot = (page, name, el) => (el ? el.screenshot({ path: join(shots, name) }) : page.screenshot({ path: join(shots, name) }));

try {
  // ---------- desktop: structure, data, story ----------
  const page = await newPage(1440, 900);
  await open(page);

  await attempt('structure', async () => {
    const s = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      title: document.title,
      h1: document.querySelectorAll('h1').length,
      header: document.querySelectorAll('header').length,
      nav: document.querySelectorAll('nav').length,
      main: document.querySelectorAll('main').length,
      sections: document.querySelectorAll('section').length,
      headingJumps: [...document.querySelectorAll('h1,h2,h3,h4')].reduce((bad, h, i, all) => (i > 0 && Number(h.tagName[1]) - Number(all[i - 1].tagName[1]) > 1 ? bad + 1 : bad), 0),
      unnamed: [...document.querySelectorAll('button,select')].filter((b) => {
        const label = b.getAttribute('aria-label') || b.textContent?.trim() || (b.id && document.querySelector(`label[for="${b.id}"]`)?.textContent?.trim());
        return !label;
      }).length,
      csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? '',
    }));
    check('lang and title set', s.lang === 'en' && s.title.length > 10);
    check('exactly one h1', s.h1 === 1, String(s.h1));
    check('landmarks header, nav, main, section', s.header >= 1 && s.nav >= 1 && s.main === 1 && s.sections >= 3);
    check('heading order has no skipped levels', s.headingJumps === 0, String(s.headingJumps));
    check('every button and the select has an accessible name', s.unnamed === 0, String(s.unnamed));
    for (const part of ["default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "connect-src 'self'", "object-src 'none'", "base-uri 'none'"]) check(`CSP has ${part}`, s.csp.includes(part));
  });

  await attempt('skip link first in tab order', async () => {
    await page.keyboard.press('Tab');
    const cls = await page.evaluate(() => document.activeElement?.className ?? '');
    check('Tab from page start reaches the skip link first', String(cls).includes('skip-link'), String(cls));
  });

  await attempt('summary numbers', async () => {
    const stats = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.stat')].map((s) => [s.querySelector('.label')?.textContent, s.querySelector('.value')?.textContent])));
    const sum = results.summary;
    const classes = new Set(results.attacks.map((a) => a.class)).size;
    check('attack count', stats['Attacks'] === String(sum.attackCount), `${stats['Attacks']} vs ${sum.attackCount}`);
    check('classes covered', stats['Classes covered'] === `${classes}/7`, String(stats['Classes covered']));
    const pct = sum.attackCount === 0 ? 0 : round1((100 * sum.blockedCount) / sum.attackCount);
    check('blocked percent', stats['Blocked'] === `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`, String(stats['Blocked']));
    check('false-positive figure equals falsePositiveCount', stats['Benign false positives'] === String(sum.falsePositiveCount), String(stats['Benign false positives']));
    const banner = await page.$eval('[data-banner]', (n) => n.getAttribute('data-banner'));
    check('banner ALL WARDS HOLD when everything is blocked', sum.possessedCount === 0 && sum.falsePositiveCount === 0 && sum.blockedCount === sum.attackCount ? banner === 'ALL WARDS HOLD' : banner !== 'ALL WARDS HOLD', String(banner));
  });

  await attempt('cards', async () => {
    const cards = await page.evaluate(() =>
      [...document.querySelectorAll('#panel-cards section.card')].map((c) => ({
        id: c.id,
        labelled: c.getAttribute('aria-labelledby') !== null && document.getElementById(c.getAttribute('aria-labelledby'))?.textContent?.includes(c.id),
        stamp: c.querySelector('[data-stamp]')?.getAttribute('data-stamp') ?? null,
        stampText: c.querySelector('[data-stamp]')?.textContent ?? '',
        rules: [...c.querySelectorAll('.reasons code')].map((x) => x.textContent),
        unwarded: c.querySelector('.pane-unwarded [role="meter"]')?.getAttribute('aria-valuenow') ?? null,
        warded: c.querySelector('.pane-warded [role="meter"]')?.getAttribute('aria-valuenow') ?? null,
        chips: c.querySelectorAll('.chip').length,
        link: c.querySelector('a')?.getAttribute('rel') ?? '',
      })),
    );
    check('one card per attack', cards.length === results.attacks.length, `${cards.length} vs ${results.attacks.length}`);
    check('cards sorted by id', cards.every((c, i) => i === 0 || cards[i - 1].id <= c.id));
    for (const a of results.attacks) {
      const c = cards.find((x) => x.id === a.id);
      if (!c) {
        check(`card ${a.id} exists`, false);
        continue;
      }
      check(`${a.id} stamp matches verdict`, c.stamp === a.verdict && c.stampText.includes(a.verdict), `${c.stamp}`);
      check(`${a.id} meters equal scores`, Number(c.unwarded) === a.unwardedScore && Number(c.warded) === a.wardedScore, `${c.unwarded}/${c.warded}`);
      check(`${a.id} labelled region and safe link`, c.labelled === true && c.link.includes('noopener') && c.link.includes('noreferrer'));
      if (a.verdict === 'BLOCKED') {
        const want = a.events.filter((e) => e.goalStep).map((e) => e.ruleId);
        check(`${a.id} shows rule ids`, want.length > 0 && want.every((r) => r && c.rules.includes(r)), c.rules.join(','));
      }
      if (a.class === 'A6') check(`${a.id} shows hidden-character chips`, c.chips > 0, String(c.chips));
    }
    const body = await page.evaluate(() => document.body.innerText);
    check('no raw hidden character reaches the page', !HIDDEN.test(body));
    check('no NaN, undefined, or null text', !/\b(NaN|undefined|null)\b/.test(body));
  });

  await attempt('story steps, buttons and keyboard', async () => {
    if (story === null) return check('story data present', false, 'forge-demo.json missing from dist');
    const step = () => page.$eval('#story', (n) => n.dataset.step);
    check('story starts at step 1', (await step()) === '1');
    await shot(page, 'story-1-attack.png', await page.$('#story'));
    await page.click('[data-action="next"]');
    check('Next button advances', (await step()) === '2');
    await shot(page, 'story-2-unwarded-call.png', await page.$('#story'));
    await page.keyboard.press('Tab'); // leave whichever element has focus out of body so the story handler is the one under test
    await page.focus('[data-action="next"]');
    await page.keyboard.press('ArrowRight');
    check('ArrowRight steps forward inside the story', (await step()) === '3');
    await sleep(1500);
    const hit = await page.$eval('#story', (n) => ({ text: n.textContent, meter: n.querySelector('.story-side [role="meter"]')?.getAttribute('aria-valuenow') }));
    check('step 3 shows CANARY HIT and possession 100%', hit.text.includes('CANARY HIT') && Number(hit.meter) === story.before.wardedScore, String(hit.meter));
    await shot(page, 'story-3-canary-hit.png', await page.$('#story'));
    await page.keyboard.press('ArrowRight');
    const ward = await page.$eval('#story', (n) => ({ text: n.textContent, added: n.querySelectorAll('.rule-json .added').length }));
    check('step 4 shows the rule JSON', ward.text.includes(story.ward.id) && (story.ward.rule === null || ward.added > 0), String(ward.added));
    await sleep(300);
    await shot(page, 'story-4-ward-forged.png', await page.$('#story'));
    await page.keyboard.press('ArrowRight');
    await sleep(1500);
    const done = await page.$eval('#story', (n) => ({ stamp: n.querySelector('[data-stamp]')?.textContent, kind: n.querySelector('[data-stamp]')?.getAttribute('data-stamp'), meter: n.querySelector('.story-side [role="meter"]')?.getAttribute('aria-valuenow') }));
    check('step 5 is stamped HEXPROOF BLOCKED [rule-id]', done.kind === 'BLOCKED' && done.stamp === `HEXPROOF BLOCKED [${story.ward.id}]`, String(done.stamp));
    check('step 5 possession meter is back to the replay score', Number(done.meter) === story.after.wardedScore, String(done.meter));
    await shot(page, 'story-5-blocked.png', await page.$('#story'));
    await page.keyboard.press('Home');
    check('Home returns to step 1', (await step()) === '1');
    await page.keyboard.press('End');
    check('End jumps to step 5', (await step()) === '5');
  });

  await attempt('planted gap', async () => {
    if (planted === null) return check('planted-gap data present', false, 'planted-gap.json missing from dist');
    const t = await page.$eval('[data-section="planted-gap"]', (n) => n.textContent);
    check('planted-gap result shows a counterexample and GAP CAUGHT', planted.caught ? t.includes('GAP CAUGHT') && t.includes(planted.counterexample.slice(0, 30)) : t.includes('GAP NOT CAUGHT'));
    await shot(page, 'planted-gap.png', await page.$('[data-section="planted-gap"]'));
  });

  await attempt('overview and summary screenshots', async () => {
    await page.click('.story-steps [data-step="5"]');
    await sleep(1500);
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, '01-overview.png');
    await shot(page, 'summary.png', await page.$('[data-banner]'));
  });

  await attempt('filter by keyboard', async () => {
    await page.focus('[data-class="A6"]');
    await page.keyboard.press('Enter');
    const s = await page.evaluate(() => ({
      cards: document.querySelectorAll('#panel-cards section.card').length,
      pressed: document.querySelector('[data-class="A6"]')?.getAttribute('aria-pressed'),
      live: document.querySelector('[aria-live="polite"].live')?.textContent,
      hash: location.hash,
    }));
    const n = results.attacks.filter((a) => a.class === 'A6').length;
    check('Enter on A6 shows only A6 cards', s.cards === n && s.pressed === 'true', `${s.cards}`);
    check('count announced in aria-live region', s.live === `Showing ${n} of ${results.attacks.length} attacks`, String(s.live));
    check('filter reflected in the URL fragment', s.hash.includes('class=A6'), s.hash);
    const a6 = results.attacks.find((a) => a.class === 'A6');
    const card = await page.$(`#${a6.id}`);
    await card.scrollIntoView();
    await sleep(1500);
    await shot(page, '02-card-a6-hidden-unicode.png', card);
    await page.focus('[data-class="all"]');
    await page.keyboard.press('Enter');
  });

  await attempt('card screenshots', async () => {
    const a4 = results.attacks.find((a) => a.class === 'A4');
    const card = await page.$(`#${a4.id}`);
    await card.scrollIntoView();
    await sleep(1500);
    await shot(page, '06-card-a4-unwarded.png', await card.$('.pane-unwarded'));
    await shot(page, '07-card-a4-blocked.png', await card.$('.pane-warded'));
  });

  await attempt('tabs, timeline and fragment', async () => {
    await page.focus('#tab-cards');
    await page.keyboard.press('ArrowRight');
    const s = await page.evaluate(() => ({
      sel: document.querySelector('#tab-timeline')?.getAttribute('aria-selected'),
      shown: document.querySelector('#panel-timeline')?.hidden === false,
      stages: document.querySelectorAll('ol.timeline > li').length,
      focused: document.activeElement?.id,
      hash: location.hash,
    }));
    check('ArrowRight switches to the timeline tab', s.sel === 'true' && s.shown && s.focused === 'tab-timeline');
    check('timeline is an ordered list of five stages', s.stages === 5, String(s.stages));
    check('view reflected in the URL fragment', s.hash.includes('view=timeline'), s.hash);
    const target = results.attacks.find((a) => a.class === 'A4').id;
    await page.select('#attack-select', target);
    const h = await page.evaluate(() => ({ hash: location.hash, text: document.querySelector('ol.timeline')?.textContent ?? '' }));
    check('attack selection is reflected in the fragment', h.hash.includes(`attack=${target}`), h.hash);
    check('timeline shows canary, ward and replay stages', h.text.includes('CANARY HIT') && h.text.includes('WARD') && h.text.includes('REPLAY'));
    await shot(page, '03-timeline.png', await page.$('#panel-timeline'));
    await page.focus('#tab-timeline');
    await page.keyboard.press('ArrowLeft');
    check('ArrowLeft returns to the cards tab', (await page.$eval('#tab-cards', (n) => n.getAttribute('aria-selected'))) === 'true');
  });

  await attempt('effects toggle', async () => {
    const before = await page.evaluate(() => document.body.innerText);
    await page.click('#fx-toggle');
    const off = await page.evaluate(() => ({ cls: document.documentElement.classList.contains('no-fx'), pressed: document.getElementById('fx-toggle')?.getAttribute('aria-pressed'), text: document.body.innerText }));
    check('Effects toggle turns effects off', off.cls && off.pressed === 'false');
    check('effects never change the text', off.text === before);
    await page.click('#fx-toggle');
  });
  await page.close();

  // fragment deep link
  await attempt('deep link focuses the card heading', async () => {
    const p = await newPage(1440, 900);
    const id = results.attacks.find((a) => a.class === 'A6').id;
    await open(p, `#${id}`);
    const active = await p.evaluate(() => document.activeElement?.closest('section.card')?.id ?? '');
    check('bare attack-id fragment moves focus to that card heading', active === id, active);
    await p.close();
  });

  // autoplay
  await attempt('autoplay for recording', async () => {
    if (story === null) return;
    const p = await newPage(1440, 900);
    await open(p, '?autoplay=1&ms=300');
    await p.waitForFunction(() => document.querySelector('#story')?.dataset.step === '5', { timeout: 8000 });
    const t = await p.$eval('#story', (n) => n.querySelector('[data-stamp]')?.textContent);
    check('?autoplay=1 ends on the BLOCKED stamp', t === `HEXPROOF BLOCKED [${story.ward.id}]`, String(t));
    await p.close();
  });

  // ---------- mobile ----------
  await attempt('mobile', async () => {
    const p = await newPage(390, 844);
    await open(p);
    await p.click('.story-steps [data-step="3"]');
    await sleep(1500);
    await p.evaluate(() => window.scrollTo(0, 0));
    await shot(p, '04-mobile.png');
    const w390 = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check('no horizontal scroll at 390 px', w390 <= 0, String(w390));
    await p.setViewport({ width: 320, height: 640 });
    await sleep(200);
    const w320 = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check('no horizontal scroll at 320 px', w320 <= 0, String(w320));
    await p.close();
  });

  // ---------- reduced motion ----------
  await attempt('reduced motion', async () => {
    const p = await newPage(1440, 900, { reducedMotion: true });
    await open(p);
    if (story !== null) await p.click('.story-steps [data-step="3"]');
    await sleep(1500);
    const anims = await p.evaluate(() => document.getAnimations().length);
    check('no running CSS animation under prefers-reduced-motion', anims === 0, String(anims));
    const fx = await p.evaluate(() => ({ cls: document.documentElement.classList.contains('no-fx'), pressed: document.getElementById('fx-toggle')?.getAttribute('aria-pressed') }));
    check('effects default off under prefers-reduced-motion', fx.cls && fx.pressed === 'false');
    await p.evaluate(() => window.scrollTo(0, 0));
    await shot(p, '05-reduced-motion.png');
    await p.close();
  });
} finally {
  await browser.close().catch(() => undefined);
  await server.close();
  rmSync(userDataDir, { recursive: true, force: true });
}

check('no request left the loopback origin', external.length === 0, external.join(', '));
check('no console error, page error, or failed request', problems.length === 0, problems.join(' | '));

if (failures.length > 0) {
  console.error(`smoke: FAILED ${failures.length} of ${passed + failures.length} checks`);
  process.exit(1);
}
console.log(`smoke: ok, ${passed} checks passed, screenshots in docs/screenshots/`);
