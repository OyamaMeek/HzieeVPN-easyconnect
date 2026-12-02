const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  trustedFrame,
  trustedCaptchaUrl,
  isLoginPageUrl,
  resolveAssetsBaseUrl,
  allowedHost,
  authorized,
  parseSocksPort,
  parseStartPid,
  parseAutoReconnectEnabled,
  parseReconnectIntervalMs,
  resolveConfigPath,
  buildSocks5Info,
  defaultRestartContainer,
  qrData,
  sanitizeMessage,
  normalizeAccount,
  maskUsername,
  createCredentialStore,
  classifyAutoLoginResult,
  validatePasswordLogin,
  selectDingTalk,
  selectPassword,
  fetchCaptchaWithReload,
  createServer,
} = require('./atrust_qr.cjs');

const ONE_PIXEL_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=';

function httpRequest(port, method, reqPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

test('only reads official client and DingTalk login frames', () => {
  assert.equal(trustedFrame('https://login.dingtalk.com/oauth2/auth'), true);
  assert.equal(trustedFrame('https://vpn.hziee.edu.cn/portal/index.html'), true);
  assert.equal(trustedFrame('file:///usr/share/sangfor/aTrust/resources/app/web/index.html'), true);
  for (const url of ['https://login.dingtalk.com.evil.test/', 'http://login.dingtalk.com/', 'https://evil.test/', 'file:///etc/passwd']) {
    assert.equal(trustedFrame(url), false);
  }
});

test('only fetches captcha images from trusted official origins', () => {
  assert.equal(trustedCaptchaUrl('https://vpn.hziee.edu.cn/por/login_psw.csp?rnd=1'), true);
  assert.equal(trustedCaptchaUrl('https://127.0.0.1:443/captcha'), true);
  assert.equal(trustedCaptchaUrl('https://localhost.sangfor.com.cn/captcha'), true);
  for (const url of ['http://vpn.hziee.edu.cn/captcha', 'https://evil.test/captcha', 'https://user:pass@vpn.hziee.edu.cn/captcha', 'not-a-url']) {
    assert.equal(trustedCaptchaUrl(url), false);
  }
});

test('recognizes login window URLs before and after pushState and resolves local assets base URL', () => {
  assert.equal(isLoginPageUrl('file:///usr/share/sangfor/aTrust/resources/app/web/index.html?host=https://vpn.hziee.edu.cn#/login'), true);
  assert.equal(isLoginPageUrl('https://vpn.hziee.edu.cn/'), true);
  for (const url of [
    'file:///usr/share/sangfor/aTrust/resources/app/web/tray.html',
    'file:///usr/share/sangfor/aTrust/resources/app/web/qrcode.html',
    'https://login.dingtalk.com/oauth2/challenge.htm',
    'https://evil.test/',
    'http://vpn.hziee.edu.cn/',
  ]) {
    assert.equal(isLoginPageUrl(url), false);
  }

  const fakeElectron = { app: { getAppPath: () => '/usr/share/sangfor/aTrust/resources/app' } };
  const exists = target => target === '/usr/share/sangfor/aTrust/resources/app/web/assets';
  assert.equal(
    resolveAssetsBaseUrl(fakeElectron, 'https://vpn.hziee.edu.cn/', exists),
    'file:///usr/share/sangfor/aTrust/resources/app/web/assets/'
  );
  assert.equal(
    resolveAssetsBaseUrl(fakeElectron, 'file:///usr/share/sangfor/aTrust/resources/app/web/index.html', exists),
    'file:///usr/share/sangfor/aTrust/resources/app/web/assets/'
  );
  assert.equal(
    resolveAssetsBaseUrl(fakeElectron, 'https://vpn.hziee.edu.cn/', () => false),
    './assets/'
  );
});

test('requires allowed loopback or configured high port and exact Origin without token', () => {
  const headers = { host: '127.0.0.1:28081' };
  assert.equal(authorized(headers), true);
  assert.equal(authorized({ ...headers, origin: 'http://127.0.0.1:28081' }), true);
  assert.equal(authorized({ host: '203.0.113.10:58081', origin: 'http://203.0.113.10:58081' }), true);
  assert.equal(authorized({ host: 'vpn.example.com:58081', origin: 'https://vpn.example.com:58081' }), true);
  assert.equal(authorized({ host: '[::1]:58081', origin: 'http://[::1]:58081' }), true);
  assert.equal(allowedHost('203.0.113.10:58081'), true);
  assert.equal(allowedHost('203.0.113.10:28081'), false);
  for (const badHost of ['evil.test', '203.0.113.10:80', '203.0.113.10:18081', 'user:pass@203.0.113.10:58081', '203.0.113.10:58081/x', '']) {
    assert.equal(allowedHost(badHost), false);
  }
  for (const extra of [
    { host: 'evil.test' },
    { host: '203.0.113.10:80' },
    { origin: 'http://evil.test' },
  ]) {
    assert.equal(authorized({ ...headers, ...extra }), false);
  }
});

test('accepts bounded PNG data URLs only', () => {
  assert.equal(qrData('data:image/png;base64,aGVsbG8='), 'data:image/png;base64,aGVsbG8=');
  for (const value of ['https://evil.test/image', 'data:image/svg+xml,<svg/>', 'data:image/png;base64,!!', null]) {
    assert.equal(qrData(value), null);
  }
  assert.equal(qrData('data:image/png;base64,' + 'a'.repeat(300000)), null);
});

test('sanitizes credentials from error messages', () => {
  assert.equal(sanitizeMessage('bad user alice with pass s3cr3t!', ['s3cr3t!', 'alice']), 'bad user [redacted] with pass [redacted]');
  assert.equal(sanitizeMessage(null, ['a']), '');
});

test('DingTalk selector matches both Chinese and English official client labels', () => {
  assert.match(selectDingTalk, /钉钉扫码/);
  assert.match(selectDingTalk, /钉钉扫码登录/);
  assert.match(selectDingTalk, /scan with dingtalk/);
  assert.match(selectDingTalk, /dingtalk/);
  assert.match(selectPassword, /上网账号/);
  assert.match(selectPassword, /password/);
});

test('validates password login payload, coordinates, domain and challenge', () => {
  const active = { challenge: 'ch-1', width: 272, height: 192, master: 'master.c998f688.js', createdAt: Date.now() };
  const valid = validatePasswordLogin({
    username: 'alice',
    password: 'demo-password',
    domain: 'ShenLan',
    challenge: 'ch-1',
    width: 272,
    height: 192,
    coordinates: [[10, 20], [100, 150]],
  }, active);
  assert.equal(valid.ok, true);
  assert.equal(valid.account, 'alice@ShenLan');

  const withDomain = validatePasswordLogin({
    username: 'alice@Custom',
    password: 'demo-password',
    challenge: 'ch-1',
    width: 272,
    height: 192,
    coordinates: [[1, 2]],
  }, active);
  assert.equal(withDomain.ok, true);
  assert.equal(withDomain.account, 'alice@Custom');

  assert.equal(validatePasswordLogin({ username: 'alice', password: 'p', challenge: 'wrong', width: 272, height: 192, coordinates: [[1, 2]] }, active).status, 409);
  assert.equal(validatePasswordLogin({ username: 'alice', password: 'p', challenge: 'ch-1', width: 272, height: 192, coordinates: [[1, 2]] }, null).status, 409);
  for (const patch of [
    { username: '' },
    { password: '' },
    { domain: 'bad domain!' },
    { width: 200 },
    { height: 100 },
    { coordinates: [] },
    { coordinates: [[-1, 5]] },
    { coordinates: [[272, 5]] },
    { coordinates: [[5, 192]] },
    { coordinates: [[1.5, 5]] },
    { coordinates: Array.from({ length: 11 }, () => [1, 1]) },
  ]) {
    const res = validatePasswordLogin({
      username: 'alice',
      password: 'demo-password',
      domain: 'ShenLan',
      challenge: 'ch-1',
      width: 272,
      height: 192,
      coordinates: [[10, 20]],
      ...patch,
    }, active);
    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
  }
});

test('unified high-port web server supports password captcha flow, DingTalk QR, and stays online after login', async () => {
  let statusValue = 'logout';
  let dingTalkRefreshes = 0;
  let loginCalls = 0;

  const server = createServer({
    publicPorts: [58081],
    instanceId: 'inst-login-test',
    getLoginStatus: () => statusValue,
    readDingTalk: async ({ refresh }) => {
      if (refresh) dingTalkRefreshes += 1;
      return { image: ONE_PIXEL_PNG, frames: ['https://login.dingtalk.com/login/qrcode.htm'], sources: ['file:///usr/share/sangfor/aTrust/resources/app/web/index.html'] };
    },
    fetchCaptcha: async () => ({
      image: ONE_PIXEL_PNG,
      width: 272,
      height: 192,
      master: 'master.c998f688.js',
      contents: { isDestroyed: () => false },
    }),
    submitPassword: async ({ account, password, answer }) => {
      loginCalls += 1;
      if (password === 'wrong-pass') {
        return { status: 'auth-error', code: 75500001, message: `failed for ${account} with ${password}`, graphCheckCodeEnable: 1 };
      }
      assert.equal(account, 'alice@ShenLan');
      assert.deepEqual(answer, { coordinates: [[20, 30], [100, 120]], width: 272, height: 192 });
      statusValue = 'online';
      return { status: 'auth-returned', code: 0, message: 'Succeeded' };
    },
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const apiHeaders = {
    Host: '203.0.113.10:58081',
    Origin: 'http://203.0.113.10:58081',
  };

  try {
    const page = await httpRequest(port, 'GET', '/', { Host: '203.0.113.10:58081' });
    assert.equal(page.status, 200);
    assert.equal(page.headers['cache-control'], 'no-store');
    assert.match(page.body, /密码登录/);
    assert.match(page.body, /钉钉扫码/);
    assert.match(page.body, /重启容器重新登录/);

    const denied = await httpRequest(port, 'GET', '/status', { Host: '203.0.113.10:58081', Origin: 'http://evil.test' });
    assert.equal(denied.status, 403);

    const directStatus = await httpRequest(port, 'GET', '/status?mode=password', { Host: '203.0.113.10:58081' });
    assert.equal(directStatus.status, 200);
    const directBody = JSON.parse(directStatus.body);
    assert.equal(directBody.status, 'logout');
    assert.equal(directBody.loggedIn, false);
    assert.equal(directBody.restarting, false);
    assert.equal(directBody.instanceId, 'inst-login-test');
    assert.equal(directBody.socks5, null);

    const qrRes = await httpRequest(port, 'POST', '/refresh', apiHeaders);
    assert.equal(qrRes.status, 200);
    assert.equal(dingTalkRefreshes, 1);
    assert.equal(JSON.parse(qrRes.body).image, ONE_PIXEL_PNG);

    const cap1 = await httpRequest(port, 'POST', '/password/captcha', apiHeaders);
    assert.equal(cap1.status, 200);
    const cap1Body = JSON.parse(cap1.body);
    assert.equal(cap1Body.width, 272);
    assert.equal(cap1Body.height, 192);
    assert.ok(cap1Body.challenge);

    const pwdStatus = await httpRequest(port, 'GET', '/status?mode=password', apiHeaders);
    assert.equal(pwdStatus.status, 200);
    assert.equal(JSON.parse(pwdStatus.body).captchaActive, true);

    const badLogin = await httpRequest(port, 'POST', '/password/login', { ...apiHeaders, 'Content-Type': 'application/json' }, JSON.stringify({
      username: 'alice',
      password: 'wrong-pass',
      domain: 'ShenLan',
      challenge: cap1Body.challenge,
      width: 272,
      height: 192,
      coordinates: [[20, 30]],
    }));
    assert.equal(badLogin.status, 400);
    const badBody = JSON.parse(badLogin.body);
    assert.equal(badBody.ok, false);
    assert.doesNotMatch(badBody.error, /wrong-pass/);
    assert.doesNotMatch(badBody.error, /alice/);

    const cap2 = await httpRequest(port, 'POST', '/password/captcha', apiHeaders);
    const cap2Body = JSON.parse(cap2.body);
    const okPayload = JSON.stringify({
      username: 'alice',
      password: 'good-password',
      domain: 'ShenLan',
      challenge: cap2Body.challenge,
      width: 272,
      height: 192,
      coordinates: [[20, 30], [100, 120]],
    });
    const okLogin = await httpRequest(port, 'POST', '/password/login', { ...apiHeaders, 'Content-Type': 'application/json' }, okPayload);
    assert.equal(okLogin.status, 200);
    const okBody = JSON.parse(okLogin.body);
    assert.equal(okBody.ok, true);
    assert.equal(okBody.status, 'online');
    assert.equal(okBody.loggedIn, true);
    assert.equal(okBody.restarting, false);
    assert.equal(okBody.instanceId, 'inst-login-test');
    assert.deepEqual(okBody.socks5, {
      host: '127.0.0.1',
      port: 1080,
      address: '127.0.0.1:1080',
      auth: false,
      localOnly: true,
    });
    assert.equal(loginCalls, 2);

    // Web service must remain open after login succeeds
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(server.listening, true);

    const pageAfterLogin = await httpRequest(port, 'GET', '/', { Host: '203.0.113.10:58081' });
    assert.equal(pageAfterLogin.status, 200);
    assert.match(pageAfterLogin.body, /重启容器重新登录/);

    const statusAfterLogin = await httpRequest(port, 'GET', '/status?mode=password', apiHeaders);
    assert.equal(statusAfterLogin.status, 200);
    const afterBody = JSON.parse(statusAfterLogin.body);
    assert.equal(afterBody.status, 'online');
    assert.equal(afterBody.loggedIn, true);
    assert.equal(afterBody.restarting, false);
    assert.equal(afterBody.socks5.address, '127.0.0.1:1080');

    const capWhileOnline = await httpRequest(port, 'POST', '/password/captcha', apiHeaders);
    assert.equal(capWhileOnline.status, 409);
    assert.equal(JSON.parse(capWhileOnline.body).loggedIn, true);
    assert.equal(server.listening, true);

    // If session later logs out, the persistent web server accepts login again
    statusValue = 'logout';
    const capAfterDrop = await httpRequest(port, 'POST', '/password/captcha', apiHeaders);
    assert.equal(capAfterDrop.status, 200);
    assert.ok(JSON.parse(capAfterDrop.body).challenge);
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
});

test('POST /restart enforces origin check, triggers container restart once, and reports restarting status', async () => {
  let restartCalls = 0;
  let releaseBusy = null;
  const busyEntered = new Promise(resolve => {
    releaseBusy = resolve;
  });
  let unblockBusy = null;
  const busyBlocker = new Promise(resolve => {
    unblockBusy = resolve;
  });
  let restartDoneResolve = null;
  const restartDone = new Promise(resolve => {
    restartDoneResolve = resolve;
  });

  const server = createServer({
    publicPorts: [58081],
    instanceId: 'inst-restart-test',
    restartDelayMs: 25,
    getLoginStatus: () => 'online',
    readDingTalk: async () => {
      releaseBusy();
      await busyBlocker;
      return { image: null, frames: [], sources: [] };
    },
    fetchCaptcha: async () => { throw new Error('unused'); },
    submitPassword: async () => { throw new Error('unused'); },
    restartContainer: () => {
      restartCalls += 1;
      restartDoneResolve();
    },
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const apiHeaders = {
    Host: '203.0.113.10:58081',
    Origin: 'http://203.0.113.10:58081',
  };

  try {
    const getNotAllowed = await httpRequest(port, 'GET', '/restart', apiHeaders);
    assert.equal(getNotAllowed.status, 404);

    const badOrigin = await httpRequest(port, 'POST', '/restart', {
      Host: '203.0.113.10:58081',
      Origin: 'http://evil.test',
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(restartCalls, 0);

    const res1 = await httpRequest(port, 'POST', '/restart', apiHeaders);
    assert.equal(res1.status, 202);
    const body1 = JSON.parse(res1.body);
    assert.equal(body1.ok, true);
    assert.equal(body1.restarting, true);
    assert.equal(body1.instanceId, 'inst-restart-test');

    // Status during restart reflects restarting=true and login endpoints return 503
    const statusDuring = await httpRequest(port, 'GET', '/status?mode=password', apiHeaders);
    assert.equal(statusDuring.status, 200);
    const statusBody = JSON.parse(statusDuring.body);
    assert.equal(statusBody.status, 'restarting');
    assert.equal(statusBody.restarting, true);
    assert.equal(statusBody.loggedIn, false);
    assert.equal(statusBody.socks5, null);

    const capDuring = await httpRequest(port, 'POST', '/password/captcha', apiHeaders);
    assert.equal(capDuring.status, 503);
    assert.equal(JSON.parse(capDuring.body).restarting, true);

    // Duplicate POST /restart is idempotent and does not fire restartContainer twice
    const res2 = await httpRequest(port, 'POST', '/restart', apiHeaders);
    assert.equal(res2.status, 202);
    assert.equal(JSON.parse(res2.body).restarting, true);

    await restartDone;
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(restartCalls, 1);
  } finally {
    unblockBusy();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
});

test('POST /restart succeeds even while another client operation is busy', async () => {
  let restartCalls = 0;
  let markBusy = null;
  const enteredBusy = new Promise(resolve => { markBusy = resolve; });
  let releaseBusy = null;
  const holdBusy = new Promise(resolve => { releaseBusy = resolve; });
  let restartDoneResolve = null;
  const restartDone = new Promise(resolve => { restartDoneResolve = resolve; });

  const server = createServer({
    publicPorts: [58081],
    restartDelayMs: 10,
    getLoginStatus: () => 'logout',
    readDingTalk: async () => {
      markBusy();
      await holdBusy;
      return { image: null, frames: [], sources: [] };
    },
    fetchCaptcha: async () => { throw new Error('unused'); },
    submitPassword: async () => { throw new Error('unused'); },
    restartContainer: () => {
      restartCalls += 1;
      restartDoneResolve();
    },
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const apiHeaders = {
    Host: '203.0.113.10:58081',
    Origin: 'http://203.0.113.10:58081',
  };

  try {
    const slowRefresh = httpRequest(port, 'POST', '/refresh', apiHeaders);
    await Promise.race([
      enteredBusy,
      slowRefresh.then(() => { throw new Error('expected /refresh to wait in busy handler'); }),
    ]);

    const restartRes = await httpRequest(port, 'POST', '/restart', apiHeaders);
    assert.equal(restartRes.status, 202);
    assert.equal(JSON.parse(restartRes.body).restarting, true);

    await restartDone;
    assert.equal(restartCalls, 1);

    releaseBusy();
    await slowRefresh;
  } finally {
    releaseBusy();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
});

test('parseStartPid and defaultRestartContainer signal ATRUST_START_PID with SIGUSR1 or fallback to PID 1 SIGTERM', () => {
  assert.equal(parseStartPid('1'), 1);
  assert.equal(parseStartPid('42'), 42);
  for (const invalid of [undefined, '', '0', '-5', 'abc', '12.5']) {
    assert.equal(parseStartPid(invalid), null);
  }

  const calls = [];
  const fakeKill = (pid, sig) => calls.push([pid, sig]);
  assert.deepEqual(
    defaultRestartContainer({ env: { ATRUST_START_PID: '42' }, kill: fakeKill }),
    { pid: 42, signal: 'SIGUSR1' },
  );
  assert.deepEqual(
    defaultRestartContainer({ env: {}, kill: fakeKill }),
    { pid: 1, signal: 'SIGTERM' },
  );
  assert.deepEqual(calls, [[42, 'SIGUSR1'], [1, 'SIGTERM']]);
});

test('atrust_qr.html hides hidden containers, omits token gate, displays SOCKS5 port after login, stays open, and exposes container restart', () => {
  const html = fs.readFileSync(path.join(__dirname, 'atrust_qr.html'), 'utf8');
  assert.match(html, /\[hidden\]\{display:none !important\}/);
  assert.doesNotMatch(html, /id="tokenGate"/);
  assert.doesNotMatch(html, /id="tokenInput"/);
  assert.doesNotMatch(html, /Authorization/);
  assert.match(html, /id="socksInfo"[^>]*hidden/);
  assert.match(html, /id="socksAddress"/);
  assert.match(html, /id="socksPort"/);
  assert.match(html, /无账号密码/);
  assert.match(html, /仅允许本地连接/);
  assert.doesNotMatch(html, /自动关闭/);
  assert.match(html, /id="restartContainer"/);
  assert.match(html, /id="restartConfirm"[^>]*hidden/);
  assert.match(html, /id="confirmRestart"/);
  assert.match(html, /\/restart/);
  assert.match(html, /重启容器重新登录/);
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'expected inline script block');
  assert.doesNotThrow(() => new Function(scriptMatch[1]));
});

test('parseSocksPort and buildSocks5Info enforce local-only no-auth metadata', () => {
  assert.equal(parseSocksPort(undefined), 1080);
  assert.equal(parseSocksPort('1080'), 1080);
  assert.equal(parseSocksPort('11080'), 11080);
  for (const invalid of ['', '0', '-1', '70000', 'abc', '1080.5']) {
    assert.equal(parseSocksPort(invalid), 1080);
  }
  assert.deepEqual(buildSocks5Info(11080), {
    host: '127.0.0.1',
    port: 11080,
    address: '127.0.0.1:11080',
    auth: false,
    localOnly: true,
  });
});

test('GET /status returns configured local-only no-auth SOCKS5 port only after login and keeps server open', async () => {
  let statusValue = 'logout';
  const server = createServer({
    publicPorts: [58081],
    socksPort: 11080,
    instanceId: 'inst-socks-test',
    getLoginStatus: () => statusValue,
    readDingTalk: async () => ({ image: ONE_PIXEL_PNG, frames: [], sources: [] }),
    fetchCaptcha: async () => { throw new Error('unused'); },
    submitPassword: async () => { throw new Error('unused'); },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const headers = { Host: '203.0.113.10:58081', Origin: 'http://203.0.113.10:58081' };
  try {
    const before = await httpRequest(port, 'GET', '/status?mode=dingtalk', headers);
    assert.equal(before.status, 200);
    assert.equal(JSON.parse(before.body).socks5, null);

    statusValue = 'online';
    const after = await httpRequest(port, 'GET', '/status?mode=dingtalk', headers);
    assert.equal(after.status, 200);
    const body = JSON.parse(after.body);
    assert.equal(body.status, 'online');
    assert.equal(body.loggedIn, true);
    assert.equal(body.restarting, false);
    assert.equal(body.instanceId, 'inst-socks-test');
    assert.deepEqual(body.socks5, {
      host: '127.0.0.1',
      port: 11080,
      address: '127.0.0.1:11080',
      auth: false,
      localOnly: true,
    });
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(server.listening, true);
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
});

test('fetchCaptchaWithReload reuses valid form without reloading window', async () => {
  let reloadCalls = 0;
  const form = { url: 'https://vpn.hziee.edu.cn/passport/v1/public/checkCode?rnd=1', master: 'master.js', contents: { session: 's1' } };
  const result = await fetchCaptchaWithReload({
    findForm: async () => form,
    reloadForm: async () => {
      reloadCalls += 1;
      return form;
    },
    readImage: async () => Buffer.from('valid-image'),
    decodeImage: () => ({
      isEmpty: () => false,
      getSize: () => ({ width: 272, height: 192 }),
      toPNG: () => Buffer.from([1, 2, 3]),
    }),
    wait: async () => {},
  });
  assert.equal(reloadCalls, 0);
  assert.equal(result.width, 272);
  assert.equal(result.height, 192);
  assert.equal(result.image, 'data:image/png;base64,' + Buffer.from([1, 2, 3]).toString('base64'));
});

test('fetchCaptchaWithReload reloads login window when stale session returns non-image JSON', async () => {
  let reloadCalls = 0;
  let readCalls = 0;
  const staleForm = { url: 'https://vpn.hziee.edu.cn/passport/v1/public/checkCode?rnd=1', master: 'master.js', contents: { session: 'stale' } };
  const freshForm = { url: 'https://vpn.hziee.edu.cn/passport/v1/public/checkCode?rnd=2', master: 'master.js', contents: { session: 'fresh' } };
  const result = await fetchCaptchaWithReload({
    findForm: async () => staleForm,
    reloadForm: async () => {
      reloadCalls += 1;
      return freshForm;
    },
    readImage: async (_url, session) => {
      readCalls += 1;
      if (session === 'stale') {
        return Buffer.from(JSON.stringify({ code: 75500002, message: '会话无效' }));
      }
      return Buffer.from('fresh-image');
    },
    decodeImage: bytes => {
      if (bytes.toString('utf8').startsWith('{')) {
        return { isEmpty: () => true };
      }
      return {
        isEmpty: () => false,
        getSize: () => ({ width: 272, height: 192 }),
        toPNG: () => Buffer.from([4, 5, 6]),
      };
    },
    wait: async () => {},
  });
  assert.equal(reloadCalls, 1);
  assert.equal(readCalls, 2);
  assert.equal(result.contents, freshForm.contents);
  assert.equal(result.width, 272);
});

test('fetchCaptchaWithReload retries briefly after reload if session initializes asynchronously', async () => {
  let reloadCalls = 0;
  let readCalls = 0;
  const freshForm = { url: 'https://vpn.hziee.edu.cn/passport/v1/public/checkCode?rnd=2', master: 'master.js', contents: { session: 'fresh' } };
  const result = await fetchCaptchaWithReload({
    findForm: async () => null,
    reloadForm: async () => {
      reloadCalls += 1;
      return freshForm;
    },
    readImage: async () => {
      readCalls += 1;
      if (readCalls === 1) {
        return Buffer.from(JSON.stringify({ code: 75500002, message: '会话无效' }));
      }
      return Buffer.from('ready-image');
    },
    decodeImage: bytes => (bytes.toString('utf8').startsWith('{')
      ? { isEmpty: () => true }
      : { isEmpty: () => false, getSize: () => ({ width: 272, height: 192 }), toPNG: () => Buffer.from([7, 8]) }),
    wait: async () => {},
  });
  assert.equal(reloadCalls, 1);
  assert.equal(readCalls, 2);
  assert.equal(result.width, 272);
});

test('fetchCaptchaWithReload fails with sanitized hint if captcha stays invalid after reload', async () => {
  let reloadCalls = 0;
  const form = { url: 'https://vpn.hziee.edu.cn/passport/v1/public/checkCode?rnd=1', master: 'master.js', contents: { session: 's1' } };
  await assert.rejects(
    () => fetchCaptchaWithReload({
      findForm: async () => form,
      reloadForm: async () => {
        reloadCalls += 1;
        return form;
      },
      readImage: async () => Buffer.from(JSON.stringify({ code: 75500002, message: '会话无效' })),
      decodeImage: () => ({ isEmpty: () => true }),
      wait: async () => {},
    }),
    /官方验证码返回内容不是有效图片.*75500002.*会话无效/,
  );
  assert.equal(reloadCalls, 1);
});

test('parses auto-reconnect env vars, normalizes accounts, and masks usernames', () => {
  assert.equal(parseAutoReconnectEnabled(undefined), true);
  assert.equal(parseAutoReconnectEnabled(''), true);
  assert.equal(parseAutoReconnectEnabled('1'), true);
  assert.equal(parseAutoReconnectEnabled('true'), true);
  for (const off of ['0', 'false', 'FALSE', 'no', 'off']) {
    assert.equal(parseAutoReconnectEnabled(off), false);
  }

  assert.equal(parseReconnectIntervalMs(undefined), 15000);
  assert.equal(parseReconnectIntervalMs('30'), 30000);
  assert.equal(parseReconnectIntervalMs('5'), 5000);
  for (const invalid of ['0', '4', '3601', '-1', 'abc']) {
    assert.equal(parseReconnectIntervalMs(invalid), 15000);
  }

  assert.equal(resolveConfigPath(undefined), '/root/.atrust-web/credentials.json');
  assert.equal(resolveConfigPath(''), '/root/.atrust-web/credentials.json');
  assert.equal(resolveConfigPath('/tmp/custom.json'), path.resolve('/tmp/custom.json'));

  assert.deepEqual(normalizeAccount('20220101', ''), {
    ok: true,
    username: '20220101',
    domain: 'ShenLan',
    account: '20220101@ShenLan',
  });
  assert.deepEqual(normalizeAccount('20220101@Custom', 'Ignored'), {
    ok: true,
    username: '20220101',
    domain: 'Custom',
    account: '20220101@Custom',
  });
  assert.equal(normalizeAccount('', 'ShenLan').ok, false);
  assert.equal(normalizeAccount('bad@bad domain!', '').ok, false);

  assert.equal(maskUsername('ab'), '***');
  assert.equal(maskUsername('abcd'), 'a***d');
  assert.equal(maskUsername('abcdef'), 'ab***f');
  assert.equal(maskUsername('20220101'), '20****01');
  assert.equal(maskUsername(''), null);
});

test('createCredentialStore persists credentials atomically with 0600 permissions and never exposes password in summary', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atrust-cred-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'nested', 'credentials.json');
  const store = createCredentialStore(configPath);

  assert.equal(store.load(), null);
  assert.deepEqual(store.toPublicSummary(), {
    configured: false,
    usernameMasked: null,
    domain: 'ShenLan',
    hasPassword: false,
    autoReconnect: false,
    updatedAt: null,
  });

  const saved = store.save({
    username: '20220101',
    domain: 'ShenLan',
    password: 'super-secret-password',
    autoReconnect: true,
  });
  assert.equal(saved.account, '20220101@ShenLan');
  assert.equal(saved.autoReconnect, true);

  const fileStat = fs.statSync(configPath);
  const dirStat = fs.statSync(path.dirname(configPath));
  assert.equal(fileStat.mode & 0o777, 0o600);
  assert.equal(dirStat.mode & 0o777, 0o700);

  // Fresh store instance reads persisted file across restarts
  const reloadedStore = createCredentialStore(configPath);
  const loaded = reloadedStore.load();
  assert.equal(loaded.username, '20220101');
  assert.equal(loaded.domain, 'ShenLan');
  assert.equal(loaded.account, '20220101@ShenLan');
  assert.equal(loaded.password, 'super-secret-password');
  assert.equal(loaded.autoReconnect, true);

  const summary = reloadedStore.toPublicSummary();
  assert.equal(summary.configured, true);
  assert.equal(summary.usernameMasked, '20****01');
  assert.equal(summary.domain, 'ShenLan');
  assert.equal(summary.hasPassword, true);
  assert.equal(summary.autoReconnect, true);
  assert.equal('password' in summary, false);
  assert.doesNotMatch(JSON.stringify(summary), /super-secret-password|20220101/);

  // Malformed file is ignored safely
  fs.writeFileSync(configPath, '{not-json', { mode: 0o600 });
  assert.equal(reloadedStore.load(), null);

  reloadedStore.clear();
  assert.equal(fs.existsSync(configPath), false);
  assert.doesNotThrow(() => reloadedStore.clear());
});

test('classifyAutoLoginResult distinguishes success, captcha_required, transient errors, and auth failures', () => {
  assert.equal(classifyAutoLoginResult({ code: 0, message: 'Succeeded' }).outcome, 'success');
  assert.equal(classifyAutoLoginResult({ code: 75500000, graphCheckCodeEnable: 1, message: 'The characters has expired' }).outcome, 'captcha_required');
  assert.equal(classifyAutoLoginResult({ code: 123, graphCheckCodeEnable: '1' }).outcome, 'captcha_required');
  assert.equal(classifyAutoLoginResult({ code: 75500002, message: '会话无效' }).outcome, 'transient');
  assert.equal(classifyAutoLoginResult({ message: 'network timeout' }).outcome, 'transient');

  const authErr = classifyAutoLoginResult(
    { code: 75500001, message: 'Invalid password for alice@ShenLan with s3cr3t' },
    ['s3cr3t', 'alice', 'alice@ShenLan'],
  );
  assert.equal(authErr.outcome, 'auth_failed');
  assert.doesNotMatch(authErr.message, /s3cr3t|alice/);
});

test('config API saves/toggles/clears local credentials and password login supports saveCredentials and useSavedCredentials', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atrust-web-cfg-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'credentials.json');
  let statusValue = 'logout';
  const submitted = [];

  const server = createServer({
    publicPorts: [58081],
    configPath,
    getLoginStatus: () => statusValue,
    readDingTalk: async () => ({ image: null, frames: [], sources: [] }),
    fetchCaptcha: async () => ({
      image: ONE_PIXEL_PNG,
      width: 272,
      height: 192,
      master: 'master.c998f688.js',
      contents: { isDestroyed: () => false },
    }),
    submitPassword: async params => {
      submitted.push(params);
      statusValue = 'online';
      return { status: 'auth-returned', code: 0, message: 'Succeeded' };
    },
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const headers = {
    Host: '203.0.113.10:58081',
    Origin: 'http://203.0.113.10:58081',
  };

  try {
    // Reject cross-origin config write
    const denied = await httpRequest(port, 'POST', '/config', {
      Host: '203.0.113.10:58081',
      Origin: 'http://evil.test',
      'Content-Type': 'application/json',
    }, JSON.stringify({ username: '20220101', password: 'demo-password' }));
    assert.equal(denied.status, 403);

    // Login with saveCredentials=true persists credentials on disk
    const cap1 = JSON.parse((await httpRequest(port, 'POST', '/password/captcha', headers)).body);
    const loginRes = await httpRequest(port, 'POST', '/password/login', { ...headers, 'Content-Type': 'application/json' }, JSON.stringify({
      username: '20220101',
      domain: 'ShenLan',
      password: 'saved-secret-password',
      saveCredentials: true,
      autoReconnect: true,
      challenge: cap1.challenge,
      width: 272,
      height: 192,
      coordinates: [[15, 25]],
    }));
    assert.equal(loginRes.status, 200);
    const loginBody = JSON.parse(loginRes.body);
    assert.equal(loginBody.ok, true);
    assert.equal(loginBody.savedConfig.configured, true);
    assert.equal(loginBody.savedConfig.usernameMasked, '20****01');
    assert.equal(loginBody.savedConfig.autoReconnect, true);
    assert.doesNotMatch(loginRes.body, /saved-secret-password|20220101/);
    assert.equal(submitted[0].rememberPwd, true);
    assert.equal(fs.existsSync(configPath), true);
    assert.equal(fs.statSync(configPath).mode & 0o777, 0o600);

    // Toggle autoReconnect via POST /config without resending password
    const toggleRes = await httpRequest(port, 'POST', '/config', { ...headers, 'Content-Type': 'application/json' }, JSON.stringify({
      autoReconnect: false,
    }));
    assert.equal(toggleRes.status, 200);
    const toggleBody = JSON.parse(toggleRes.body);
    assert.equal(toggleBody.savedConfig.configured, true);
    assert.equal(toggleBody.savedConfig.autoReconnect, false);
    assert.doesNotMatch(toggleRes.body, /saved-secret-password/);

    // Drop session and re-login with captcha using useSavedCredentials=true (no username/password sent)
    statusValue = 'logout';
    const cap2 = JSON.parse((await httpRequest(port, 'POST', '/password/captcha', headers)).body);
    const savedLoginRes = await httpRequest(port, 'POST', '/password/login', { ...headers, 'Content-Type': 'application/json' }, JSON.stringify({
      useSavedCredentials: true,
      challenge: cap2.challenge,
      width: 272,
      height: 192,
      coordinates: [[30, 40]],
    }));
    assert.equal(savedLoginRes.status, 200);
    assert.equal(submitted.length, 2);
    assert.equal(submitted[1].account, '20220101@ShenLan');
    assert.equal(submitted[1].password, 'saved-secret-password');
    assert.equal(submitted[1].rememberPwd, true);

    // GET /config never exposes password
    const getCfg = await httpRequest(port, 'GET', '/config', headers);
    assert.equal(getCfg.status, 200);
    assert.doesNotMatch(getCfg.body, /saved-secret-password|20220101/);

    // DELETE /config removes persisted file
    const delCfg = await httpRequest(port, 'DELETE', '/config', headers);
    assert.equal(delCfg.status, 200);
    assert.equal(JSON.parse(delCfg.body).savedConfig.configured, false);
    assert.equal(fs.existsSync(configPath), false);
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
});

test('auto-reconnect detects disconnect, reconnects using local config, and recovers online status', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atrust-auto-rc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'credentials.json');
  createCredentialStore(configPath).save({
    username: '20220101',
    domain: 'ShenLan',
    password: 'auto-rc-password',
    autoReconnect: true,
  });

  let statusValue = 'online';
  const attempts = [];
  let resolveReconnected = null;
  const reconnectedPromise = new Promise(resolve => { resolveReconnected = resolve; });

  const server = createServer({
    publicPorts: [58081],
    configPath,
    reconnectIntervalMs: 30,
    reconnectMaxBackoffMs: 120,
    getLoginStatus: () => statusValue,
    readDingTalk: async () => ({ image: null, frames: [], sources: [] }),
    fetchCaptcha: async () => { throw new Error('unused'); },
    submitPassword: async () => { throw new Error('unused'); },
    autoReconnect: async params => {
      attempts.push(params);
      statusValue = 'online';
      resolveReconnected();
      return { status: 'auth-returned', code: 0, message: 'Succeeded' };
    },
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const headers = { Host: '203.0.113.10:58081', Origin: 'http://203.0.113.10:58081' };

  try {
    // While online, monitor does not reconnect
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(attempts.length, 0);

    // Simulate VPN disconnect
    statusValue = 'logout';
    await Promise.race([
      reconnectedPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('expected automatic reconnect on disconnect')), 1500)),
    ]);

    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].account, '20220101@ShenLan');
    assert.equal(attempts[0].password, 'auto-rc-password');
    assert.equal(attempts[0].rememberPwd, true);

    const st = JSON.parse((await httpRequest(port, 'GET', '/status?mode=password', headers)).body);
    assert.equal(st.status, 'online');
    assert.equal(st.loggedIn, true);
    assert.equal(st.reconnect.enabled, true);
    assert.equal(st.reconnect.state, 'idle');
    assert.equal(st.reconnect.reconnectCount, 1);
    assert.equal(st.reconnect.lastError, null);
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
});

test('auto-reconnect pauses on captcha_required or auth_failed without looping and resumes on config update or manual login', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atrust-rc-pause-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'credentials.json');
  const store = createCredentialStore(configPath);
  store.save({
    username: '20220101',
    domain: 'ShenLan',
    password: 'old-password',
    autoReconnect: true,
  });

  let statusValue = 'logout';
  let modeBehavior = 'captcha';
  let attemptCount = 0;

  const server = createServer({
    publicPorts: [58081],
    configPath,
    reconnectIntervalMs: 25,
    reconnectMaxBackoffMs: 100,
    getLoginStatus: () => statusValue,
    readDingTalk: async () => ({ image: null, frames: [], sources: [] }),
    fetchCaptcha: async () => { throw new Error('unused'); },
    submitPassword: async () => { throw new Error('unused'); },
    autoReconnect: async ({ password }) => {
      attemptCount += 1;
      if (modeBehavior === 'captcha') {
        return { status: 'auth-error', code: 75500000, graphCheckCodeEnable: 1, message: 'The characters has expired' };
      }
      if (modeBehavior === 'auth_failed') {
        return { status: 'auth-error', code: 75500001, message: `Wrong password ${password}` };
      }
      statusValue = 'online';
      return { status: 'auth-returned', code: 0, message: 'Succeeded' };
    },
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const headers = { Host: '203.0.113.10:58081', Origin: 'http://203.0.113.10:58081' };

  try {
    // 1. Wait for first attempt -> captcha_required, then ensure it does NOT keep retrying
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.equal(attemptCount, 1);
    const st1 = JSON.parse((await httpRequest(port, 'GET', '/status?mode=password', headers)).body);
    assert.equal(st1.reconnect.state, 'captcha_required');

    // Manual POST /reconnect reports 409 + captchaRequired: true
    const manualCaptcha = await httpRequest(port, 'POST', '/reconnect', headers);
    assert.equal(manualCaptcha.status, 409);
    assert.equal(JSON.parse(manualCaptcha.body).captchaRequired, true);
    assert.equal(attemptCount, 2);

    // 2. User completes login manually -> status goes online -> re-arms auto-reconnect
    statusValue = 'online';
    const stOnline = JSON.parse((await httpRequest(port, 'GET', '/status?mode=password', headers)).body);
    assert.equal(stOnline.reconnect.state, 'idle');

    // 3. Disconnect again with auth_failed -> pauses once and redacts password
    modeBehavior = 'auth_failed';
    statusValue = 'logout';
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.equal(attemptCount, 3);
    const stAuthErr = JSON.parse((await httpRequest(port, 'GET', '/status?mode=password', headers)).body);
    assert.equal(stAuthErr.reconnect.state, 'auth_failed');
    assert.doesNotMatch(stAuthErr.reconnect.lastError || '', /old-password/);

    // 4. Updating config via POST /config clears auth_failed pause and immediately reconnects
    modeBehavior = 'succeed';
    const updateRes = await httpRequest(port, 'POST', '/config', { ...headers, 'Content-Type': 'application/json' }, JSON.stringify({
      username: '20220101',
      domain: 'ShenLan',
      password: 'new-valid-password',
      autoReconnect: true,
    }));
    assert.equal(updateRes.status, 200);
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.equal(statusValue, 'online');
    assert.equal(attemptCount, 4);
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
});

test('auto-reconnect retries transient errors and keeps GET /status responsive while reconnecting', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atrust-rc-transient-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const configPath = path.join(dir, 'credentials.json');
  createCredentialStore(configPath).save({
    username: '20220101',
    domain: 'ShenLan',
    password: 'transient-password',
    autoReconnect: true,
  });

  let statusValue = 'logout';
  let calls = 0;
  let releaseFirstCall = null;
  let firstCallEnteredResolve = null;
  const firstCallEntered = new Promise(resolve => { firstCallEnteredResolve = resolve; });
  const holdFirstCall = new Promise(resolve => { releaseFirstCall = resolve; });
  let secondCallDoneResolve = null;
  const secondCallDone = new Promise(resolve => { secondCallDoneResolve = resolve; });

  const server = createServer({
    publicPorts: [58081],
    configPath,
    reconnectIntervalMs: 25,
    reconnectMaxBackoffMs: 60,
    getLoginStatus: () => statusValue,
    readDingTalk: async () => ({ image: null, frames: [], sources: [] }),
    fetchCaptcha: async () => { throw new Error('unused'); },
    submitPassword: async () => { throw new Error('unused'); },
    autoReconnect: async () => {
      calls += 1;
      if (calls === 1) {
        firstCallEnteredResolve();
        await holdFirstCall;
        throw new Error('temporary network timeout');
      }
      statusValue = 'online';
      secondCallDoneResolve();
      return { status: 'auth-returned', code: 0, message: 'Succeeded' };
    },
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const headers = { Host: '203.0.113.10:58081', Origin: 'http://203.0.113.10:58081' };

  try {
    await Promise.race([
      firstCallEntered,
      new Promise((_, reject) => setTimeout(() => reject(new Error('expected first reconnect attempt')), 1000)),
    ]);

    // While auto-reconnect is in-flight, GET /status still returns 200 with state=reconnecting
    const statusWhile = await httpRequest(port, 'GET', '/status?mode=password', headers);
    assert.equal(statusWhile.status, 200);
    assert.equal(JSON.parse(statusWhile.body).reconnect.state, 'reconnecting');

    releaseFirstCall();
    await Promise.race([
      secondCallDone,
      new Promise((_, reject) => setTimeout(() => reject(new Error('expected transient retry to succeed')), 1500)),
    ]);

    assert.equal(statusValue, 'online');
    assert.equal(calls, 2);
  } finally {
    releaseFirstCall();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
});

test('atrust_qr.html exposes local credential persistence and auto-reconnect controls', () => {
  const html = fs.readFileSync(path.join(__dirname, 'atrust_qr.html'), 'utf8');
  for (const pattern of [
    /id="reconnectBanner"/,
    /id="useSavedCreds"/,
    /id="saveCredsOnLogin"/,
    /id="autoReconnectToggle"/,
    /id="saveConfigBtn"/,
    /id="reconnectNowBtn"/,
    /id="clearConfigBtn"/,
    /\/config/,
    /\/reconnect/,
    /useSavedCredentials/,
    /saveCredentials/,
  ]) {
    assert.match(html, pattern);
  }
});
