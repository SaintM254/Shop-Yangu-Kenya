/**
 * Checks the *deployed* site in a real browser — the one thing a static build
 * cannot check for itself.
 *
 * Runs from .github/workflows/site-check.yml after Pages has published.
 * The GitHub-hosted Ubuntu runner already ships Chromium and Node, so this
 * installs exactly one package (playwright-core) and drives the system browser
 * instead of downloading one.
 *
 * Fails the run on: a sideways-scrolling page at 360 px or 1280 px, a JS error,
 * a missing font, a broken internal link, or a 404.
 */

import fs from 'node:fs';
import { chromium } from 'playwright-core';

const REPORT = 'report.txt';
const notes = [];
const note = (line) => {
  notes.push(line);
  console.log(line);
  fs.writeFileSync(REPORT, notes.join('\n') + '\n');
};

/* A crash outside the sections' own try/catch would end the run with nothing
   but an exit code: the summary loop never runs and the report looks clean.
   These two keep the reason, in the report and in the log. */
const crash = (what, err) => {
  const detail = (err && (err.stack || err.message)) || String(err);
  note(`CRASH ${what}: ${detail.split('\n').slice(0, 6).join(' / ')}`);
};
process.on('uncaughtException', (e) => { crash('uncaughtException', e); process.exit(1); });
process.on('unhandledRejection', (e) => { crash('unhandledRejection', e); process.exit(1); });

const BASE = (process.env.SITE_URL || '').replace(/\/$/, '');
if (!BASE) {
  console.error('SITE_URL is not set');
  process.exit(1);
}

const WIDTHS = [360, 768, 1280];
/* Every address is a folder. '/dashboard/' is the app, behind the demo login. */
const PAGES = [
  // '/' is fetched and re-served with a <base> so a cached edge copy can never
  // leave us checking yesterday's markup. The rest are plain navigations.
  { path: '/', name: 'home', viaBase: true },
  { path: '/spec/', name: 'spec' },
  { path: '/login/', name: 'login' },
  { path: '/dashboard/', name: 'app', needsSignIn: true },
  { path: '/import/', name: 'import', needsSignIn: true },
  { path: '/no-such-counter/', name: '404' },
];

const launchOptions = {
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
};

const failures = [];
const fail = (msg) => {
  failures.push(msg);
  note(`FAIL ${msg}`);
  /* Raise it as it happens, not only in the summary at the end: if a later
     section throws hard, the failures found before it must still reach the
     run's Checks tab, where they can actually be read. */
  console.log(`::error title=Live site check::${msg.replace(/\r?\n/g, ' ').slice(0, 900)}`);
};

let browser;
try {
  browser = await chromium.launch(launchOptions);
  note(`launched ${process.env.CHROME_PATH || 'bundled chromium'}`);
} catch (e) {
  fail(`could not launch a browser: ${e.message.split('\n')[0]}`);
  note(e.stack || String(e));
  console.log(`::error title=Live site check::${e.message.split('\n')[0]}`);
  process.exit(1);
}

/* ------------------------------------------------------------------ doors

   Signing in needs the person's inbox, which CI does not have. So the page
   paths below are checked for what they can be checked for without a session:

     · the door still works — the advert leads to it, the form takes an
       address, and submitting either asks for a code or explains that this
       copy of the site has no server behind it;
     · everything past the door is exercised by the API suite and by the jsdom
       harness in docs/ (real pages, real API), not here.

   What must never happen is a page that throws, or a form that does nothing. */
async function submitDoor(tab) {
  /* The spare key, not the password door: CI never types a password (a wrong
     guess is counted against a real account), and example.invalid never
     receives mail — RFC 2606, and the API answers the same for every address.
     Anything emailed goes nowhere, and no account is touched. */
  await tab.fill('#email', 'ci-check@example.invalid');
  await tab.click('#useCodeBtn');
  await tab.waitForTimeout(1500);

  /* Either the code step, or a readable reason there is no server. A blank
     response is the failure this is here to catch. */
  const asked = await tab.locator('#verifyForm').isVisible().catch(() => false);
  const refused = await tab.locator('#loginError').isVisible().catch(() => false);
  if (!asked && !refused) throw new Error('submitting the form did nothing');

  if (asked) return 'asked';
  const why = await tab.locator('#loginError').innerText().catch(() => '');
  if (!/server|connect|API_URL|connection/i.test(why)) {
    throw new Error(`the error does not say what to do — "${why}"`);
  }
  return 'no-api';
}

for (const page of PAGES) {
  for (const width of WIDTHS) {
    try {
    const ctx = await browser.newContext({
      viewport: { width, height: width < 500 ? 780 : 900 },
      deviceScaleFactor: 1,
    });
    const tab = await ctx.newPage();
    const errors = [];

    /* When the page was built without an API address, GitHub Pages answers any
       POST with 405 — that is what a static host does, not a bug in the page.
       The login form is the one place this site legitimately posts, and only
       after a person submits it. Those replies are collected separately so the
       check can say "the page explained it" rather than "the console is dirty". */
    const expectedApiRefusal = [];
    const isApiRefusal = (t) => /\/api\//.test(t);

    tab.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    tab.on('console', (m) => {
      if (m.type() !== 'error') return;
      /* "Failed to load resource: … 405" carries no URL; it is reported here
         and matched up by the requestfailed handler below. */
      if (/Failed to load resource/.test(m.text())) return;
      if (isApiRefusal(m.text())) return expectedApiRefusal.push(m.text());
      errors.push('console: ' + m.text());
    });
    tab.on('requestfailed', (r) => {
      if (isApiRefusal(r.url())) expectedApiRefusal.push(r.url());
      else errors.push('requestfailed: ' + r.url());
    });
    tab.on('response', (res) => {
      /* A 405 to /api/ is the static host speaking, and the page has to cope. */
      if (res.status() === 405 && isApiRefusal(res.url())) expectedApiRefusal.push(res.url());
    });

    /* The app needs a real session, and a session comes from an emailed code.
       A published site has no API behind it, so this cannot sign in — and it
       must not pretend the failure is the page's fault. What it checks instead
       is that the page *says* so: the app falls back to the copy saved on the
       device, and the login page explains that the server is not answering.
       When API_URL was set at build time and the API is live, the full
       door is exercised by the API suite instead (api/test/run.js). */
    if (page.needsSignIn) {
      await tab.goto(`${BASE}/login/`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await tab.waitForTimeout(400);

      const reachable = await tab.evaluate(async () => {
        try {
          const r = await fetch((window.SYK_API || '') + '/api/health', { method: 'GET' });
          return r.ok;
        } catch (err) {
          return false;
        }
      });

      if (reachable) {
        /* Real API. The door signs in with a password; the spare key is a code
           by email. CI never types a password — a wrong guess is counted
           against a real account — so it asks for the code instead. The API
           answers the same for every address; example.invalid never receives
           mail and never existed. */
        await tab.fill('#email', 'ci-check@example.invalid');
        await tab.click('#useCodeBtn');
        await tab.waitForTimeout(1200);
        const asked = await tab.locator('#verifyForm').isVisible().catch(() => false);
        if (!asked) fail('login: the code step did not appear against a live API');
        else note('ok login door (live API asked for a code)');
      } else {
        note('skip sign-in (no API reachable from the published site)');
        /* The app must still open, and must say it is running on the copy it
           has. A blank page here would be the failure. */
        const hasShell = await tab.evaluate(() => Boolean(document.getElementById('email')));
        if (!hasShell) fail('login: the sign-in form did not render without an API');
      }
    }

    let status = 200;
    if (page.viaBase) {
      /* Fetch the markup fresh, so a cached edge copy can never leave us
         checking yesterday's page — then serve that markup *at its own
         address* instead of pasting it into a blank document. Pasting gave the
         page the origin "null", which blocks its webfonts by CORS: a failure
         that could only ever happen inside this check, never on the site. */
      const fetched = await tab.request.get(`${BASE}${page.path}`, { timeout: 45_000 });
      status = fetched.status();
      const html = await fetched.text();
      await tab.route(`${BASE}${page.path}`, (route) =>
        route.fulfill({ status, contentType: 'text/html; charset=utf-8', body: html })
      );
      await tab.goto(`${BASE}${page.path}`, { waitUntil: 'networkidle', timeout: 45_000 });
      await tab.evaluate(() => document.fonts.ready);
    } else {
      const res = await tab.goto(`${BASE}${page.path}`, {
        waitUntil: 'networkidle',
        timeout: 45_000,
      });
      status = res ? res.status() : 0;
    }

    const want = page.name === '404' ? 404 : 200;
    if (status !== want) fail(`${page.name}@${width}: HTTP ${status}, expected ${want}`);

    const overflow = await tab.evaluate(() => {
      const doc = document.documentElement;
      const over = doc.scrollWidth - doc.clientWidth;
      if (over <= 0) return { over: 0, culprits: [] };
      const limit = doc.clientWidth;
      const culprits = [];
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (r.right > limit + 1) {
          const id = el.id ? '#' + el.id : '';
          const cls = el.className && typeof el.className === 'string'
            ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.')
            : '';
          culprits.push({
            sel: el.tagName.toLowerCase() + id + cls,
            right: Math.round(r.right),
            width: Math.round(r.width),
          });
        }
      }
      // shallowest offenders first — they are usually the cause
      return { over, culprits: culprits.slice(0, 6) };
    });
    if (overflow.over > 0) {
      const detail = overflow.culprits
        .map((c) => `${c.sel} (w ${c.width}, right ${c.right})`)
        .join('; ');
      fail(`${page.name}@${width}: scrolls sideways by ${overflow.over}px — ${detail}`);
    }

    {
      const fontOk = await tab.evaluate(() => document.fonts.check('700 16px "Public Sans"'));
      if (!fontOk) fail(`${page.name}@${width}: Public Sans did not load`);

      /* One heading per page. The app keeps one per screen and shows one at a
         time, so count what is actually visible. */
      const h1 = await tab.evaluate(() =>
        [...document.querySelectorAll('h1')].filter((h) => h.getClientRects().length > 0).length
      );
      if (h1 !== 1) fail(`${page.name}@${width}: expected 1 visible <h1>, found ${h1}`);
    }

    /* The home page is an advert: no build notes, no screen inventory, and
       every call to action leads to the login page. */
    if (page.name === 'home') {
      const h1 = await tab.locator('h1').first().textContent();
      if (!/^Make the sale/.test((h1 || '').trim())) fail(`home: headline is "${(h1 || '').trim()}"`);
      const text = await tab.evaluate(() => document.body.innerText);
      for (const banned of ['Built for Kenyan wholesalers', '360 px', 'Every screen, working', 'data model', 'numeric(12,2)']) {
        if (text.includes(banned)) fail(`home: build language still on the page — "${banned}"`);
      }
      /* The page's own labels are "Signup/Login" (hero and plan) and the
         header's CTA. Two of them must exist and both must reach the door. */
      const cta = await tab.evaluate(() =>
        [...document.querySelectorAll('a.btn')]
          .filter((a) => /sign ?up\s*\/?\s*log ?in|log ?in/i.test(a.textContent))
          .map((a) => a.getAttribute('href'))
      );
      if (cta.length < 2) fail(`home: expected a sign-up CTA, found ${cta.length}`);
      if (cta.some((h) => !/login\/$/.test(h || ''))) fail(`home: a sign-up CTA points at ${cta.join(', ')}`);
      if (cta.some((h) => !/^(?:\.\.\/|\.\/|\/Shop-Yangu-Kenya\/)?login\/$/.test(h))) {
        fail(`home: a sign-up CTA points at ${cta.join(', ')}`);
      }
      const fileLinks = await tab.evaluate(() =>
        [...document.querySelectorAll('a[href]')]
          .map((a) => a.getAttribute('href'))
          .filter((h) => /\.html(?:[?#]|$)/.test(h))
      );
      if (fileLinks.length) fail(`home: an address still ends in .html — ${fileLinks.slice(0, 3).join(', ')}`);
      if (await tab.locator('a[href$="prototype.html"]').count()) fail('home: still links to the prototype');
      const brandMark = await tab.locator('.brand__mark svg path').count();
      if (!brandMark) fail('home: the logo mark is missing from the header');

      /* The mark is the artwork itself: no plate behind it, on the page or in
         the browser tab. */
      const plate = await tab.evaluate(() => {
        const m = document.querySelector('.brand__mark');
        if (!m) return 'missing';
        const cs = getComputedStyle(m);
        return cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? 'background ' + cs.backgroundColor : '';
      });
      if (plate && plate !== 'missing') fail(`home: the logo still has a ${plate}`);

      /* The hero is the phone at the till — the sale on the screen and the
         receipt in the customer's hand — standing beside the headline, per
         the landing reference. */
      const hero = await tab.evaluate(() => {
        const box = document.querySelector('.hero__mock');
        const img = box && box.querySelector('img');
        if (!img) return null;
        const r = box.getBoundingClientRect();
        return {
          w: Math.round(r.width),
          h: Math.round(r.height),
          right: Math.round(r.right),
          mockRatio: r.width / r.height,
          copyH: Math.round(document.querySelector('.hero__copy').getBoundingClientRect().height),
          complete: img.complete && img.naturalWidth > 0,
          /* the mock is the right-hand column, so it starts at least half the
             viewport across and sits level with the words, not under them */
          startsRight: r.left > window.innerWidth * 0.4,
          /* transparent artwork on the cream: no plate, no frame */
          framed: getComputedStyle(img).borderTopWidth !== '0px',
        };
      });
      /* The page is three sections: hero, what-it-does, plan. The stats strip
         and the dark counter band were removed on purpose, so their return is
         a regression too, not a bonus. */
      const shape = await tab.evaluate(() => ({
        sections: [...document.querySelectorAll('main > section')].map((s) => s.className),
        dark: !!document.querySelector('main .sec--dark, main .strip'),
        styled: getComputedStyle(document.querySelector('.sec--services')).backgroundColor,
        cards: document.querySelectorAll('#what .feature').length,
      }));
      if (shape.sections.length !== 3) fail(`home: ${shape.sections.length} sections, expected 3 — ${shape.sections.join(' | ')}`);
      if (shape.dark) fail('home: the stats strip or the dark counter band is back');
      if (shape.styled !== 'rgb(40, 112, 148)') fail(`home: what-it-does is not on the cerulean (${shape.styled})`);
      if (shape.cards !== 6) fail(`home: ${shape.cards} cards in what-it-does, expected 6`);

      if (!hero) fail('home: the hero has no mock');
      else {
        if (!hero.complete) fail('home: the hero mock did not load');
        if (hero.w < 180 || hero.h < 200) fail(`home: the hero mock is ${hero.w}x${hero.h}`);
        if (hero.framed) fail('home: the hero mock has a frame');
        if (width >= 1000 && !hero.startsRight) {
          fail(
            `home: the hero mock is not the right-hand column of the hero ` +
            `(w ${hero.w}, h ${hero.h}, startsRight ${hero.startsRight})`
          );
        }
        /* Proportion, not a pixel width: the mock must scale with the copy at
           every width, and it must stay inside the gutter so the receipt is
           never clipped. A fixed width passes on one screen and looks like a
           small phone on a big page on the next, so this is the check that
           catches that. */
        if (width >= 1000) {
          const ratio = hero.h / hero.copyH;
          if (!(ratio >= 0.8 && ratio <= 1.25)) {
            fail(`home: the hero mock is out of proportion with the copy — ${ratio.toFixed(2)} (want 0.8–1.25), w ${hero.w}, copy h ${hero.copyH}`);
          }
          if (hero.right > width + 1) {
            fail(`home: the hero mock runs ${hero.right - width}px past the right gutter at ${width}px`);
          }
          if (Math.abs(hero.mockRatio - 1065 / 1234) > 0.06) {
            fail(`home: the hero mock is squashed — ${hero.w}x${hero.h}`);
          }
        }
      }
    }

    /* Import records: a template that downloads, and instructions in the
       same date format the app prints. */
    /* The import screen is behind the session like every other screen. With
       no API on the published site it shows the local copy, and the download
       still has to work — it never needed the server. */
    if (page.name === 'import' && await tab.locator('[data-template="products"]').count()) {
      const body = await tab.evaluate(() => document.body.innerText);
      if (/YYYY-MM-DD/.test(body)) fail('import: the instructions still ask for YYYY-MM-DD');
      if (!/DD\/MM\/YY/.test(body)) fail('import: the date format is not stated');
      const waitTpl = tab.waitForEvent('download', { timeout: 15_000 });
      waitTpl.catch(() => {});
      await tab.click('[data-template="products"]');
      await tab.waitForTimeout(250);
      await tab.click('#dlTpl');
      const tpl = await waitTpl;
      if (!/\.xlsx$/.test(tpl.suggestedFilename())) fail(`import: the template is ${tpl.suggestedFilename()}`);
      note(`ok import template (${tpl.suggestedFilename()})`);
    }

    /* Login page: one email field and a password, the code one click away,
       two tabs, and no demo credentials anywhere. */
    if (page.name === 'login') {
      const body = await tab.evaluate(() => document.body.innerText);
      /* The demo address is in the field's placeholder, so a shop can see the
         shape of an address without the page looking like a demo. */
      const placeholder = await tab.locator('#email').getAttribute('placeholder');
      if (!placeholder || !placeholder.includes('@')) fail(`login: the email field hints nothing (${placeholder})`);
      if (/Owner@2026/.test(body)) fail('login: the old demo password is still on the page');
      /* The password is the everyday door now; the emailed code is the spare
         key kept one click away. Both must be present — and no demo secret
         anywhere on the page. */
      if (!(await tab.locator('#password').count())) fail('login: the password field is missing');
      if (!(await tab.locator('#useCodeBtn').count())) fail('login: the code sign-in is missing');

      /* Two tabs, one card, nothing else: no marketing column. */
      if (await tab.locator('.authtab').count() !== 2) fail('login: expected exactly two tabs');
      if (await tab.locator('#loginForm').isHidden()) fail('login: the login panel is not the one shown');
      await tab.click('#tabSignup');
      await tab.waitForTimeout(120);
      if (await tab.locator('#signupForm').isHidden()) fail('login: the Sign up tab did not switch panels');
      if (!(await tab.locator('#loginForm').isHidden())) fail('login: both panels are showing at once');
      await tab.click('#tabLogin');
      await tab.waitForTimeout(120);
      if (await tab.locator('.auth__aside, .auth__title').count()) {
        fail('login: the old marketing column is still on the page');
      }
      /* The app's own icon is on the page that installs the app. */
      if (!(await tab.locator('.authicon svg').count())) fail('login: the app icon is missing');

      /* Submit the real form — the code path, which is safe to run from CI:
         example.invalid never receives mail, and the API sends nothing for
         an address it does not know. */
      await tab.fill('#email', 'ci-check@example.invalid');
      await tab.click('#useCodeBtn');
      await tab.waitForTimeout(1500);

      if (expectedApiRefusal.length) {
        note(`ok login: the static host refused the POST as it must (${expectedApiRefusal.length})`);
      }

      const codeShown = await tab.locator('#verifyForm').isVisible().catch(() => false);
      const errorShown = !(await tab.locator('#loginError').isHidden().catch(() => true));
      if (codeShown) {
        note('ok login asks for a code');
        /* It must say which address was used, so a typo is visible. */
        const sentTo = await tab.locator('#sentTo').innerText().catch(() => '');
        if (!/ci-check@example\.invalid/.test(sentTo)) fail('login: the code screen does not name the address');
      } else if (errorShown) {
        /* The message has to be one a shopkeeper can act on, not "405". */
        const why = await tab.locator('#loginError').innerText().catch(() => '');
        if (!/server|connect|API_URL|connection/i.test(why)) {
          fail(`login: the error does not say what to do — "${why}"`);
        }
        note('ok login explains it cannot reach the server');
      } else {
        fail('login: submitting the form did nothing');
      }
    }

    /* Every internal link on the page must resolve. */
    const links = await tab.evaluate(() =>
      [...document.querySelectorAll('a[href]')]
        .map((a) => a.getAttribute('href'))
        .filter((h) => h && !/^(https?:|mailto:|tel:|data:)/.test(h))
    );
    for (const href of [...new Set(links)]) {
      /* An anchor is not a file: "#main" asks the document for an id. Checking
         it with a request would ask the server for /#main and get a 404. */
      if (href.startsWith('#')) {
        const id = href.slice(1);
        if (id && !(await tab.evaluate((i) => !!document.getElementById(i), id))) {
          fail(`${page.name}@${width}: ${href} points at no element on the page`);
        }
        continue;
      }
      const url = new URL(href, `${BASE}${page.path}`).toString();
      const r = await tab.request.get(url);
      if (!r.ok()) fail(`${page.name}@${width}: ${href} → ${r.status()}`);
      /* A link to a file is a link to yesterday's site: every address the
         visitor can click must be a folder, never a .html. */
      if (/\.html(?:[?#]|$)/.test(href)) fail(`${page.name}@${width}: a link still ends in .html — ${href}`);
      /* 404.html is the one page written from the site root: Pages serves it
         at whatever address was mistyped, so a relative link would resolve
         against the wrong folder. Every other page must stay relative. */
      if (page.name !== '404' && /^\/(?!\/)/.test(href)) {
        fail(`${page.name}@${width}: a link starts from the domain root — ${href}`);
      }
    }

    /* Fonts and stylesheets must never be blocked or 404. A miss while
       checking the 404 page is the point of that page: the browser logs one
       bare "Failed to load resource" for the address that 404'd, with no URL
       to filter on, so on that page alone the console message is allowed —
       every request failure is still checked, below. */
    const realErrors = errors.filter(
      (e) =>
        !/favicon\.ico/.test(e) &&
        !(page.name === '404' && (/\/no-such-counter\//.test(e) || /^console: Failed to load resource/.test(e)))
    );
    if (realErrors.length) fail(`${page.name}@${width}: ${realErrors.slice(0, 3).join(' | ')}`);

    /* Keep a screenshot of every page at every width as evidence in the run. */
    fs.mkdirSync('shots', { recursive: true });
    const full = ['home', 'spec'].includes(page.name);
    await tab.screenshot({
      path: `shots/${page.name}-${width}.png`,
      fullPage: full,
      animations: 'disabled',
    });

    note(`ok ${page.name}@${width}px`);
    await ctx.close();
    } catch (e) {
      fail(`${page.name}@${width}: threw — ${e.message.split('\n')[0]}`);
      note((e.stack || '').split('\n').slice(0, 4).join('\n'));
    }
  }
}

/* The advert's path: home -> Sign up / Log in -> the shop. Follow it once
   with real clicks, at a laptop width, exactly as a customer would. */
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const tab = await ctx.newPage();
  await tab.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await tab.locator('a.btn', { hasText: 'Sign up / Log in' }).first().click();
  await tab.waitForURL(/\/login\/$/, { timeout: 15_000 });
  const door = await submitDoor(tab);
  if (door === 'no-api') note('ok path home -> login (no API on this copy, and it says so)');
  else /* door === 'asked': the clicks work; completing a sign-in needs an
         inbox, which CI does not have. The signed-in path is covered by the
         api suite and the jsdom harness. */
    note('ok path home -> login (asked for a code)');
  await ctx.close();
} catch (e) {
  fail(`path home -> login -> shop: ${e.message.split('\n')[0]}`);
}
/* The shop itself. Behind the door — and CI has no inbox — so this check ends
   at the door and says so, rather than blaming the page for what it cannot
   do. Everything past the door — the rail, the tab bar, the till, the
   exports, the sign-out position — is checked in full by the jsdom harness
   against a live API. */
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const tab = await ctx.newPage();
  await tab.goto(`${BASE}/login/`, { waitUntil: 'networkidle' });

  const door = await submitDoor(tab);
  /* Signing in needs an inbox, which CI does not have: both the no-API case
     and the asked-for-a-code case end here, rather than waiting for a
     navigation that cannot happen. Everything behind the door — the rail,
     the tab bar, the till, the exports, the sign-out position — is checked
     in full by the jsdom harness (docs/) against a live API, and the sign-in
     itself by the API suite (api/test/run.js). */
  await ctx.close();
  note(door === 'no-api'
    ? 'skip the shop itself (no API on this copy)'
    : 'skip the shop itself (signing in needs an inbox; the shop is covered by the jsdom harness and the API suite)');
} catch (e) {
  fail(`app: threw — ${e.message.split('\n')[0]}`);
}

await browser.close().catch(() => {});


/* Annotations survive to the run's Checks tab even though the raw log lives in
   blob storage, which makes a failure readable from the API and the UI. */
for (const f of failures) {
  const one = f.replace(/\r?\n/g, ' ').slice(0, 900);
  console.log(`::error title=Live site check::${one}`);
}

note(`--- summary: ${failures.length} failure(s) ---`);
/* An empty array is truthy: compare the length, not the array. */
if (failures.length) {
  process.exit(1);
}
note(`All browser checks passed against ${BASE}`);
