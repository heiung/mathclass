import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

test('public/app.html declares POST forms and disables auth inputs/buttons until JS binds handlers', async () => {
  const html = await fs.readFile(path.join(ROOT_DIR, 'public/app.html'), 'utf8');

  const emailFormMatch = html.match(/<form\b[^>]*id="email-form"[^>]*>([\s\S]*?)<\/form>/i);
  assert.ok(emailFormMatch, 'missing #email-form');
  assert.match(emailFormMatch[0], /\bmethod="post"/i);
  assert.match(emailFormMatch[0], /\baction="\/login"/i);

  const otpFormMatch = html.match(/<form\b[^>]*id="otp-form"[^>]*>([\s\S]*?)<\/form>/i);
  assert.ok(otpFormMatch, 'missing #otp-form');
  assert.match(otpFormMatch[0], /\bmethod="post"/i);
  assert.match(otpFormMatch[0], /\baction="\/login"/i);

  const googleConsentFormMatch = html.match(/<form\b[^>]*id="google-consent-form"[^>]*>([\s\S]*?)<\/form>/i);
  assert.ok(googleConsentFormMatch, 'missing #google-consent-form');
  assert.match(googleConsentFormMatch[0], /\bmethod="post"/i);
  assert.match(googleConsentFormMatch[0], /\baction="\/login"/i);

  for (const [label, block] of [
    ['#email-form', emailFormMatch[1]],
    ['#otp-form', otpFormMatch[1]],
    ['#google-consent-form', googleConsentFormMatch[1]]
  ]) {
    const controls = [...block.matchAll(/<(input|button)\b[^>]*>/gi)];
    assert.ok(controls.length > 0, `${label} should contain controls`);
    for (const match of controls) {
      assert.match(match[0], /\bdisabled\b/i, `${label} control missing disabled attribute: ${match[0]}`);
    }
  }

  const clientJs = await fs.readFile(path.join(ROOT_DIR, 'src/app/app.js'), 'utf8');
  assert.match(clientJs, /if\s*\(tag\s*===\s*'form'\s*&&\s*!\('method'\s+in\s+props\)\)\s*n\.method\s*=\s*'post'/);
  const emailBindIdx = clientJs.indexOf("$('email-form').onsubmit");
  const otpBindIdx = clientJs.indexOf("$('otp-form').onsubmit");
  const flagIdx = clientJs.indexOf('authHandlersBound = true;');
  assert.ok(emailBindIdx > 0 && otpBindIdx > emailBindIdx && flagIdx > otpBindIdx, 'authHandlersBound must be enabled after form onsubmit handlers are bound');
});

test('Chromium browser keeps auth forms disabled when JS fails and falls back to POST without secrets in URL', async () => {
  const appHtml = await fs.readFile(path.join(ROOT_DIR, 'public/app.html'), 'utf8');
  const appCss = await fs.readFile(path.join(ROOT_DIR, 'src/styles/app.css'), 'utf8');
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/login' || urlPath === '/app.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(appHtml);
      return;
    }
    if (urlPath === '/app.css') {
      res.writeHead(200, { 'content-type': 'text/css; charset=utf-8' });
      res.end(appCss);
      return;
    }
    if (req.method === 'POST' && urlPath === '/login') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><title>POST ok</title>');
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();

    const capturedLogins = [];
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.pathname.startsWith('/app.js')) {
        return route.abort('failed');
      }
      if (url.origin !== baseUrl) {
        return route.abort('blockedbyclient');
      }
      if (url.pathname === '/login' && req.navigationType !== 'other' && req.method() !== 'GET') {
        capturedLogins.push({ method: req.method(), url: req.url(), postData: req.postData() });
        return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Intercepted</title>' });
      }
      if (url.pathname === '/login' && req.url().includes('?')) {
        capturedLogins.push({ method: req.method(), url: req.url(), postData: req.postData() });
        return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Intercepted GET</title>' });
      }
      return route.continue();
    });

    await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' });

    // 1. Khi /app.js bị chặn: trường & nút đều bị vô hiệu hóa, Enter/click không gửi được bí mật lên URL
    const initialState = await page.evaluate(() => {
      const controls = [...document.querySelectorAll('#login button, #login input, #otp-panel button, #otp-panel input')];
      return {
        allDisabled: controls.length > 0 && controls.every(el => el.disabled),
        emailMethod: document.getElementById('email-form')?.getAttribute('method'),
        otpMethod: document.getElementById('otp-form')?.getAttribute('method')
      };
    });
    assert.equal(initialState.allDisabled, true);
    assert.equal(initialState.emailMethod?.toLowerCase(), 'post');
    assert.equal(initialState.otpMethod?.toLowerCase(), 'post');

    await page.click('#email-submit', { force: true });
    await page.keyboard.press('Enter');
    assert.equal(capturedLogins.length, 0);
    assert.equal(new URL(page.url()).search, '');

    // 2. Mô phỏng gỡ disabled thủ công khi không có JS handler: click & Enter đều gửi POST, không rò password/code qua URL
    for (const trigger of ['click', 'enter']) {
      await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' });
      capturedLogins.length = 0;
      await page.evaluate(() => {
        const form = document.getElementById('email-form');
        for (const el of form.querySelectorAll('input, button')) el.disabled = false;
        form.elements.email.value = 'hs@example.com';
        form.elements.password.value = 'SecretPass123!';
      });
      if (trigger === 'click') {
        await Promise.all([
          page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
          page.click('#email-submit')
        ]);
      } else {
        await page.focus('#email-form input[name="password"]');
        await Promise.all([
          page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
          page.keyboard.press('Enter')
        ]);
      }
      assert.equal(capturedLogins.length, 1);
      assert.equal(capturedLogins[0].method, 'POST');
      assert.equal(new URL(capturedLogins[0].url).search, '');
      assert.doesNotMatch(capturedLogins[0].url, /password=/i);
    }

    // 3. Mô phỏng bảng OTP hiện + gỡ disabled thủ công khi không có JS handler: click & Enter gửi POST
    for (const trigger of ['click', 'enter']) {
      await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' });
      capturedLogins.length = 0;
      await page.evaluate(() => {
        document.getElementById('login').hidden = true;
        const otpPanel = document.getElementById('otp-panel');
        otpPanel.hidden = false;
        const form = document.getElementById('otp-form');
        for (const el of form.querySelectorAll('input, button')) el.disabled = false;
        form.elements.code.value = '123456';
      });
      if (trigger === 'click') {
        await Promise.all([
          page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
          page.click('#otp-form button[type="submit"]')
        ]);
      } else {
        await page.focus('#otp-form input.otp-digit-box[data-otp-index="0"]');
        await Promise.all([
          page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
          page.keyboard.press('Enter')
        ]);
      }
      assert.equal(capturedLogins.length, 1);
      assert.equal(capturedLogins[0].method, 'POST');
      assert.equal(new URL(capturedLogins[0].url).search, '');
      assert.doesNotMatch(capturedLogins[0].url, /code=/i);
    }
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('Register consent checkbox renders single column and gates #email-submit until checked on desktop and mobile', async () => {
  const publicDir = path.join(ROOT_DIR, 'dist');
  const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml'
  };
  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    const rel = urlPath === '/login' ? '/app.html' : urlPath;
    const filePath = path.join(publicDir, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
    try {
      const content = await fs.readFile(filePath);
      const ext = path.extname(filePath);
      res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream' });
      res.end(content);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    for (const vp of [{ width: 1280, height: 640 }, { width: 1280, height: 720 }, { width: 1366, height: 768 }, { width: 1536, height: 750 }, { width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport: vp });
      const page = await context.newPage();
      const consoleErrors = [];
      const pageErrors = [];
      page.on('console', msg => {
        if (msg.type() === 'error' && !msg.text().includes('ERR_BLOCKED_BY_CLIENT')) {
          consoleErrors.push(msg.text());
        }
      });
      page.on('pageerror', err => pageErrors.push(err.message));

      await page.route('**/*', route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin !== baseUrl) {
          if (req.resourceType() === 'stylesheet' || req.resourceType() === 'font') {
            return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
          }
          return route.abort('blockedbyclient');
        }
        return route.continue();
      });

      await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
      await page.waitForFunction(() => {
        const btn = document.getElementById('toggle-register');
        return btn && btn.disabled === false;
      });

      const readElementSizes = () => page.evaluate(() => {
        const showcaseEl = document.getElementById('auth-showcase');
        const showcase = showcaseEl?.getBoundingClientRect();
        const coverImg = document.querySelector('#auth-showcase .auth-cover-img');
        const wrapperEl = document.querySelector('.auth-card-wrapper');
        const wrapper = wrapperEl?.getBoundingClientRect();
        const login = document.getElementById('login')?.getBoundingClientRect();
        const logo = document.querySelector('#login .auth-logo-badge')?.getBoundingClientRect();
        const h1 = document.querySelector('#login h1');
        const muted = document.querySelector('#login p.muted');
        const google = document.getElementById('google')?.getBoundingClientRect();
        const emailInput = document.querySelector('#email-form input[name="email"]')?.getBoundingClientRect();
        const passInput = document.querySelector('#email-form input[name="password"]')?.getBoundingClientRect();
        const confirmInput = document.querySelector('#email-form input[name="confirm"]')?.getBoundingClientRect();
        const submit = document.getElementById('email-submit')?.getBoundingClientRect();
        const footerRect = document.querySelector('#login .auth-footer-actions')?.getBoundingClientRect();
        const toggle = document.getElementById('toggle-register')?.getBoundingClientRect();
        const coverRect = coverImg?.getBoundingClientRect();
        const resetBtn = document.getElementById('reset-password')?.getBoundingClientRect();
        const formErr = document.querySelector('#email-form > .form-error');
        return {
          featureItemsCount: document.querySelectorAll('.showcase-feature-item').length,
          coverLoaded: Boolean(coverImg && coverImg.complete && coverImg.naturalWidth === 1200 && coverImg.naturalHeight === 630),
          coverMarginLeft: showcase && coverRect ? Math.round(coverRect.left - showcase.left) : 0,
          coverMarginRight: showcase && coverRect ? Math.round(showcase.right - coverRect.right) : 0,
          loginMarginLeft: wrapper && login ? Math.round(login.left - wrapper.left) : 0,
          loginMarginRight: wrapper && login ? Math.round(wrapper.right - login.right) : 0,
          footerToggleCenterOffset: footerRect && toggle
            ? Math.abs((footerRect.left + footerRect.width / 2) - (toggle.left + toggle.width / 2))
            : 999,
          footerResetCenterOffset: footerRect && resetBtn && !document.getElementById('reset-password')?.hidden
            ? Math.abs((footerRect.left + footerRect.width / 2) - (resetBtn.left + resetBtn.width / 2))
            : 999,
          showcaseLeft: showcase ? Math.round(showcase.left) : -1,
          showcaseRight: showcase ? Math.round(showcase.right) : 0,
          showcaseW: showcase ? Math.round(showcase.width) : 0,
          showcaseH: showcase ? Math.round(showcase.height) : 0,
          wrapperLeft: wrapper ? Math.round(wrapper.left) : 0,
          wrapperRight: wrapper ? Math.round(wrapper.right) : 0,
          wrapperW: wrapper ? Math.round(wrapper.width) : 0,
          wrapperH: wrapper ? Math.round(wrapper.height) : 0,
          wrapperScrollOverflow: wrapperEl ? wrapperEl.scrollHeight - wrapperEl.clientHeight : 0,
          formErrorVisible: Boolean(formErr && !formErr.hidden && formErr.textContent.trim().length > 0),
          loginW: login ? Math.round(login.width) : 0,
          loginH: login ? Math.round(login.height) : 0,
          logoW: logo ? Math.round(logo.width) : 0,
          logoH: logo ? Math.round(logo.height) : 0,
          h1FontSize: h1 ? getComputedStyle(h1).fontSize : '',
          mutedVisible: muted ? getComputedStyle(muted).display !== 'none' : false,
          mutedFontSize: muted ? getComputedStyle(muted).fontSize : '',
          googleH: google ? Math.round(google.height) : 0,
          emailH: emailInput ? Math.round(emailInput.height) : 0,
          passH: passInput ? Math.round(passInput.height) : 0,
          passW: passInput ? Math.round(passInput.width) : 0,
          passBottom: passInput ? Math.round(passInput.bottom) : 0,
          confirmW: confirmInput ? Math.round(confirmInput.width) : 0,
          confirmTop: confirmInput ? Math.round(confirmInput.top) : 0,
          submitH: submit ? Math.round(submit.height) : 0,
          toggleH: toggle ? Math.round(toggle.height) : 0,
          overflowYDesktop: document.documentElement.scrollHeight - window.innerHeight,
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth
        };
      });

      const loginSizes = await readElementSizes();
      assert.equal(loginSizes.featureItemsCount, 0);
      const expectedLogo = vp.width >= 981 && vp.height <= 690 ? 44 : (vp.width >= 981 && vp.height <= 780 ? 50 : 56);
      assert.equal(loginSizes.logoW, expectedLogo);
      assert.equal(loginSizes.logoH, expectedLogo);

      const toastCheck = await page.evaluate(() => {
        const statusEl = document.getElementById('status');
        const loginEl = document.getElementById('login');
        if (!statusEl || !loginEl) return null;
        statusEl.textContent = 'Hướng dẫn đặt lại mật khẩu đã được gửi đến email nếu tài khoản tồn tại.';
        statusEl.className = 'success';
        const stRect = statusEl.getBoundingClientRect();
        const lgRect = loginEl.getBoundingClientRect();
        const overlaps = !(stRect.right <= lgRect.left || stRect.left >= lgRect.right || stRect.bottom <= lgRect.top || stRect.top >= lgRect.bottom);
        const topVal = Math.round(stRect.top);
        statusEl.textContent = '';
        statusEl.className = '';
        return { topVal, overlaps };
      });
      assert.ok(toastCheck && toastCheck.topVal <= 20, `Expected high toast top <= 20px on /login, got ${toastCheck?.topVal}`);
      if (vp.width >= 1280 && vp.height >= 800) {
        assert.equal(toastCheck.overlaps, false, 'Status toast should not overlap login card on wide desktop');
      }

      assert.ok(loginSizes.footerToggleCenterOffset <= 4, `Expected #toggle-register centered at ${vp.width}x${vp.height}, offset=${loginSizes.footerToggleCenterOffset}`);
      assert.ok(loginSizes.footerResetCenterOffset <= 4, `Expected #reset-password centered at ${vp.width}x${vp.height}, offset=${loginSizes.footerResetCenterOffset}`);

      if (vp.width >= 1024) {
        assert.equal(loginSizes.coverLoaded, true, 'Left pane must load full 1200x630 cover image');
        assert.ok(loginSizes.coverMarginLeft >= 32 && loginSizes.coverMarginRight >= 32, `Cover needs side breathing room >= 32px: ${loginSizes.coverMarginLeft}/${loginSizes.coverMarginRight}`);
        assert.ok(loginSizes.loginMarginLeft >= 40 && loginSizes.loginMarginRight >= 40, `Auth form needs side breathing room >= 40px: ${loginSizes.loginMarginLeft}/${loginSizes.loginMarginRight}`);
        assert.ok(loginSizes.showcaseLeft <= 1, `Cover pane must dock flush left: ${loginSizes.showcaseLeft}`);
        assert.ok(loginSizes.showcaseH >= vp.height - 1, `Cover pane must span viewport height: ${loginSizes.showcaseH} vs ${vp.height}`);
        assert.ok(Math.abs(loginSizes.wrapperRight - vp.width) <= 1, `Auth pane must dock flush right: ${loginSizes.wrapperRight} vs ${vp.width}`);
        assert.ok(Math.abs(loginSizes.wrapperLeft - loginSizes.showcaseRight) <= 1, `Split seam mismatch: ${loginSizes.wrapperLeft} vs ${loginSizes.showcaseRight}`);
        assert.ok(loginSizes.wrapperW >= 440 && loginSizes.wrapperW <= 520, `Auth pane width out of range: ${loginSizes.wrapperW}`);
        assert.ok(loginSizes.overflowYDesktop <= 0, `Login vertical overflow at ${vp.width}x${vp.height}: ${loginSizes.overflowYDesktop}`);
        assert.equal(loginSizes.overflowX, false);
      }

      // Simulate an inline login error before switching to register mode to verify cleanup & column lock
      await page.evaluate(() => {
        const form = document.getElementById('email-form');
        let err = form.querySelector(':scope > .form-error');
        if (!err) {
          err = document.createElement('p');
          err.className = 'form-error';
          err.setAttribute('role', 'alert');
          form.prepend(err);
        }
        err.textContent = 'Email hoặc mật khẩu không đúng.';
        err.hidden = false;
      });
      await page.click('#toggle-register');

      const regSizes = await readElementSizes();
      assert.equal(regSizes.formErrorVisible, false, 'Stale login error banner must clear when switching to register');
      assert.equal(regSizes.logoW, loginSizes.logoW);
      assert.equal(regSizes.logoH, loginSizes.logoH);
      assert.equal(regSizes.h1FontSize, loginSizes.h1FontSize);
      assert.equal(regSizes.mutedVisible, true);
      assert.equal(regSizes.mutedFontSize, loginSizes.mutedFontSize);
      assert.ok(Math.abs(regSizes.googleH - loginSizes.googleH) <= 1);
      assert.ok(Math.abs(regSizes.emailH - loginSizes.emailH) <= 1);
      assert.ok(Math.abs(regSizes.passH - loginSizes.passH) <= 1);
      assert.ok(Math.abs(regSizes.submitH - loginSizes.submitH) <= 1);
      assert.ok(Math.abs(regSizes.toggleH - loginSizes.toggleH) <= 1);
      assert.ok(regSizes.confirmTop >= regSizes.passBottom, `Confirm password must be on a separate row below password (${regSizes.confirmTop} < ${regSizes.passBottom})`);
      assert.ok(Math.abs(regSizes.confirmW - regSizes.passW) <= 1, `Password and confirm widths must match (${regSizes.passW} vs ${regSizes.confirmW})`);
      if (vp.width >= 1024) {
        assert.equal(regSizes.coverLoaded, true);
        assert.ok(Math.abs(regSizes.showcaseW - loginSizes.showcaseW) <= 1, `Left pane width shifted: ${loginSizes.showcaseW} vs ${regSizes.showcaseW}`);
        assert.ok(Math.abs(regSizes.wrapperW - loginSizes.wrapperW) <= 1, `Right pane width shifted: ${loginSizes.wrapperW} vs ${regSizes.wrapperW}`);
        assert.ok(Math.abs(regSizes.showcaseH - loginSizes.showcaseH) <= 1, `Left pane height shifted: ${loginSizes.showcaseH} vs ${regSizes.showcaseH}`);
        assert.ok(Math.abs(regSizes.wrapperH - loginSizes.wrapperH) <= 1, `Right pane height shifted: ${loginSizes.wrapperH} vs ${regSizes.wrapperH}`);
        assert.ok(Math.abs(regSizes.wrapperRight - vp.width) <= 1);
        assert.ok(regSizes.wrapperScrollOverflow <= 1, `Right auth pane should not scroll vertically at ${vp.width}x${vp.height}, overflow=${regSizes.wrapperScrollOverflow}`);
        assert.ok(regSizes.overflowYDesktop <= 0, `Register vertical overflow at ${vp.width}x${vp.height}: ${regSizes.overflowYDesktop}`);
      }

      const beforeCheck = await page.evaluate(() => {
        const label = document.getElementById('register-consent-label');
        const termsLabel = document.getElementById('register-terms-label');
        const submit = document.getElementById('email-submit');
        const googleBtn = document.getElementById('google');
        const consent = document.querySelector('#email-form input[name="consent"]');
        const span = label?.querySelector('span:not(.field-error)');
        const termsSpan = termsLabel?.querySelector('span:not(.field-error)');
        const cs = submit ? getComputedStyle(submit) : null;
        const toggleBtn = document.getElementById('toggle-register');
        const footer = document.querySelector('#login .auth-footer-actions');
        const toggleRect = toggleBtn?.getBoundingClientRect();
        const footerRect = footer?.getBoundingClientRect();
        const countLines = (el) => {
          if (!el) return 0;
          const lh = parseFloat(getComputedStyle(el).lineHeight) || 18;
          return Math.max(1, Math.round(el.getBoundingClientRect().height / lh));
        };
        return {
          hasFieldErrorChild: Boolean(label?.querySelector('.field-error')),
          labelVisible: Boolean(label && !label.hidden),
          consentRequired: Boolean(consent?.required),
          consentChecked: Boolean(consent?.checked),
          submitDisabled: Boolean(submit?.disabled),
          googleDisabled: Boolean(googleBtn?.disabled),
          submitOpacity: cs ? Number(cs.opacity) : 1,
          submitCursor: cs ? cs.cursor : '',
          spanWidth: span ? Math.round(span.getBoundingClientRect().width) : 0,
          labelWidth: label ? Math.round(label.getBoundingClientRect().width) : 0,
          privacyLines: countLines(span),
          termsLines: countLines(termsSpan),
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          overflowYDesktop: document.documentElement.scrollHeight - window.innerHeight,
          footerCenterOffset: footerRect && toggleRect
            ? Math.abs((footerRect.left + footerRect.width / 2) - (toggleRect.left + toggleRect.width / 2))
            : 999
        };
      });

      assert.equal(beforeCheck.labelVisible, true);
      assert.equal(beforeCheck.hasFieldErrorChild, false);
      assert.equal(beforeCheck.consentRequired, false);
      assert.equal(beforeCheck.consentChecked, false);
      assert.equal(beforeCheck.submitDisabled, true);
      assert.equal(beforeCheck.googleDisabled, true);
      assert.ok(beforeCheck.submitOpacity < 0.6, `Expected dimmed opacity < 0.6, got ${beforeCheck.submitOpacity}`);
      assert.equal(beforeCheck.submitCursor, 'not-allowed');
      assert.ok(beforeCheck.spanWidth > beforeCheck.labelWidth * 0.65, `Expected single-column text width, got ${beforeCheck.spanWidth}/${beforeCheck.labelWidth}`);
      assert.ok(beforeCheck.privacyLines <= 2, `Expected privacy consent <= 2 lines at ${vp.width}x${vp.height}, got ${beforeCheck.privacyLines}`);
      assert.equal(beforeCheck.termsLines, 1, `Expected terms consent on 1 line at ${vp.width}x${vp.height}, got ${beforeCheck.termsLines}`);
      assert.equal(beforeCheck.overflowX, false);
      if (vp.width >= 1024) {
        assert.ok(beforeCheck.overflowYDesktop <= 0, `Expected register screen to fit without vertical scroll at ${vp.width}x${vp.height}, overflowY=${beforeCheck.overflowYDesktop}`);
      }
      assert.ok(beforeCheck.footerCenterOffset <= 4, `Expected #toggle-register centered at ${vp.width}x${vp.height}, offset=${beforeCheck.footerCenterOffset}`);

      await page.click('#email-submit', { force: true });
      const afterForcedSubmit = await page.evaluate(() => ({
        hasFieldErrorChild: Boolean(document.querySelector('#register-consent-label .field-error')),
        submitDisabled: Boolean(document.getElementById('email-submit')?.disabled)
      }));
      assert.equal(afterForcedSubmit.hasFieldErrorChild, false);
      assert.equal(afterForcedSubmit.submitDisabled, true);

      await page.click('#register-consent-label input[name="consent"]');
      const afterOnlyPrivacy = await page.evaluate(() => ({
        submitDisabled: Boolean(document.getElementById('email-submit')?.disabled),
        googleDisabled: Boolean(document.getElementById('google')?.disabled),
        termsVisible: Boolean(document.getElementById('register-terms-label') && !document.getElementById('register-terms-label').hidden)
      }));
      assert.equal(afterOnlyPrivacy.termsVisible, true);
      assert.equal(afterOnlyPrivacy.submitDisabled, true, 'Checking only privacy consent without Terms of Use must keep submit disabled');
      assert.equal(afterOnlyPrivacy.googleDisabled, true, 'Checking only privacy consent without Terms of Use must keep Google register disabled');

      await page.click('#register-terms-label input[name="consentTerms"]');
      const afterCheck = await page.evaluate(() => {
        const submit = document.getElementById('email-submit');
        const googleBtn = document.getElementById('google');
        const cs = submit ? getComputedStyle(submit) : null;
        return {
          submitDisabled: Boolean(submit?.disabled),
          googleDisabled: Boolean(googleBtn?.disabled),
          submitOpacity: cs ? Number(cs.opacity) : 0
        };
      });
      assert.equal(afterCheck.submitDisabled, false);
      assert.equal(afterCheck.googleDisabled, false);
      assert.equal(afterCheck.submitOpacity, 1);

      await page.click('#register-terms-label input[name="consentTerms"]');
      const afterUncheckTerms = await page.evaluate(() => Boolean(document.getElementById('email-submit')?.disabled && document.getElementById('google')?.disabled));
      assert.equal(afterUncheckTerms, true);

      await page.click('#register-terms-label input[name="consentTerms"]');
      await page.click('#register-consent-label input[name="consent"]');
      const afterUncheck = await page.evaluate(() => Boolean(document.getElementById('email-submit')?.disabled && document.getElementById('google')?.disabled));
      assert.equal(afterUncheck, true);

      await page.click('#toggle-register');
      const backToLogin = await page.evaluate(() => Boolean(document.getElementById('email-submit')?.disabled) || Boolean(document.getElementById('google')?.disabled));
      assert.equal(backToLogin, false);

      assert.deepEqual(pageErrors, []);
      assert.deepEqual(consoleErrors, []);
      await context.close();
    }
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});
