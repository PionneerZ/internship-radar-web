'use strict';

const storageKey = 'internship-radar-web.owner-key.v1';
const inviteKey = 'radar-pending-invite';
const databaseName = 'radar-owner-device';
const statusText = document.getElementById('owner-status');
const retryButton = document.getElementById('owner-retry');
const unpairButton = document.getElementById('owner-unpair');
const recoveryForm = document.getElementById('owner-recovery');
const recoveryInput = document.getElementById('owner-recovery-code');
const heading = document.getElementById('owner-heading');
const hint = document.getElementById('owner-hint');
const submit = document.getElementById('owner-submit');
const showCode = document.getElementById('owner-show-code');
const encoder = new TextEncoder();
const context = encoder.encode('/internship-radar-web/owner-route/v1');
const tunnelOrigin = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/;
const ticketPattern = /^radar\.v1\.([0-9]{10})\.[a-f0-9]{64}$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const accessCodePattern = /^(radar-join-v1|radar-v1)\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/;
const codeContext = '/internship-radar-web/device-code/v1';
let entryGeneration = 0;
let binding = null;
let attempt = null;
let retryTimer;
let failures = 0;

function decodeBase64(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

function encodeBytes(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function readDeviceCode(value) {
  const legacy = accessCodePattern.exec(value);
  if (legacy) return {pair:legacy[2], invite:legacy[1] === 'radar-join-v1' ? legacy[3] : '',
    recovery:legacy[1] === 'radar-v1' ? legacy[3] : ''};
  const code = value.normalize('NFKC').toUpperCase().replace(/[-\s]/g, '');
  if (!/^[A-HJ-NP-Z2-9]{16}$/.test(code)) throw new Error('请输入完整设备码，短横线和空格都可以保留。');
  const derive = purpose => crypto.subtle.digest('SHA-256', encoder.encode(codeContext + '/' + purpose + '\n' + code));
  const tag = encodeBytes(new Uint8Array(await derive('index')).slice(0, 12));
  let manifest;
  for (const version of ['codes=' + Math.floor(Date.now() / 60000), 'v=' + Date.now()]) {
    try {
      const response = await fetch('./data/owner-route.json?' + version,
        {cache:'no-store', credentials:'omit', signal:AbortSignal.timeout(8000)});
      if (response.ok) manifest = await response.json();
      if (manifest?.device_codes?.[tag]) break;
    } catch { /* Try a fresh copy when a CDN edge is slow. */ }
  }
  if (!manifest) throw new Error('暂时无法读取设备码，请再点一次进入。');
  const wrapped = manifest?.device_codes?.[tag];
  if (typeof wrapped !== 'string' || !/^[A-Za-z0-9_-]{80}$/.test(wrapped)) {
    throw new Error('未找到这个设备码。请检查输入，或使用新分配的码。');
  }
  const bytes = decodeBase64(wrapped);
  const key = await crypto.subtle.importKey('raw', await derive('wrap'), 'AES-GCM', false, ['decrypt']);
  const pair = await crypto.subtle.decrypt(
    {name:'AES-GCM', iv:bytes.slice(0, 12), additionalData:encoder.encode(codeContext)}, key, bytes.slice(12));
  return {pair:encodeBytes(pair), invite:encodeBytes(await derive('invite')), recovery:'', manifest};
}

async function keys(mode, operation) {
  const database = await new Promise((resolve, reject) => {
    const open = indexedDB.open(databaseName, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = database.transaction('keys', mode);
      const result = operation(tx.objectStore('keys'));
      tx.oncomplete = () => resolve(result.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    database.close();
  }
}

function readKey(name) {
  return keys('readonly', store => store.get(name));
}

function readStorage(storage, key) {
  try { return window[storage].getItem(key) || ''; } catch { return ''; }
}

async function deviceIdentity(canEnroll) {
  const saved = await readKey('identity');
  if (saved) return saved;
  if (!canEnroll) throw new Error('identity');
  const candidate = await crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-256'}, false, ['sign', 'verify']);
  const read = await keys('readwrite', store => {
    const current = store.get('identity');
    current.onsuccess = () => {
      if (!current.result) store.add(candidate, 'identity');
    };
    return current;
  });
  return read || candidate;
}

async function deviceProof(target, credentials) {
  const identity = await deviceIdentity(Boolean(credentials.invite || credentials.recovery));
  const pub = encodeBytes(await crypto.subtle.exportKey('raw', identity.publicKey));
  const time = String(target.issued_at);
  const nonce = encodeBytes(crypto.getRandomValues(new Uint8Array(16)));
  let invite = credentials.invite;
  if (credentials.recovery) {
    const verifier = await crypto.subtle.digest('SHA-256', encoder.encode(credentials.recovery));
    const key = await crypto.subtle.importKey('raw', verifier, {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
    const challenge = encoder.encode(['radar-recovery-v1', target.origin, target.ticket, time, nonce, pub].join('\n'));
    invite = 'r.' + encodeBytes(await crypto.subtle.sign('HMAC', key, challenge));
  }
  const message = encoder.encode(['radar-device-v1', target.origin, target.ticket, time, nonce, invite].join('\n'));
  const sig = await crypto.subtle.sign({name:'ECDSA', hash:'SHA-256'}, identity.privateKey, message);
  return {time, nonce, invite, pub, sig:encodeBytes(sig)};
}

async function decryptRoute(box, key) {
  if (box?.schema !== 1 || !box.available || !/^[A-Za-z0-9_-]{16}$/.test(box.nonce)
      || typeof box.ciphertext !== 'string' || !/^[A-Za-z0-9_-]{40,800}$/.test(box.ciphertext)) {
    throw new Error('route');
  }
  const plaintext = await crypto.subtle.decrypt(
    {name:'AES-GCM', iv:decodeBase64(box.nonce), additionalData:context}, key, decodeBase64(box.ciphertext)
  );
  const target = JSON.parse(new TextDecoder().decode(plaintext));
  if (!tunnelOrigin.test(target.origin) || !Number.isInteger(target.expires)
      || ticketPattern.exec(target.ticket)?.[1] !== String(target.expires)) throw new Error('route');
  return target;
}

async function liveRoute(pair, options, published) {
  const key = await crypto.subtle.importKey('raw', decodeBase64(pair), 'AES-GCM', false, ['decrypt']);
  if (!published) {
    try {
      const version = failures ? '?v=' + Math.floor(Date.now() / 60000) : '';
      const response = await fetch('./data/owner-route.json' + version, options);
      if (response.ok) published = await response.json();
    } catch { /* An earlier encrypted route can locate a gateway that is still running. */ }
  }
  const cached = await readKey('route');
  const tried = new Set();
  for (const locator of [published, cached]) {
    if (!locator || options.signal.aborted) continue;
    try {
      const {origin} = await decryptRoute(locator, key);
      if (tried.has(origin)) continue;
      tried.add(origin);
      const response = await fetch(origin + '/owner-ready?ticket=1', options);
      if (!response.ok) continue;
      const data = await response.json();
      const target = await decryptRoute(data.route, key);
      if (data.ready === true && target.origin === origin && Number.isInteger(target.issued_at)
          && target.expires > target.issued_at) {
        return {target, route:data.route, formEntry:data.owner_entry === 'form-v1'};
      }
    } catch { /* Retry on the other locator if the tunnel rotated or the file is unavailable. */ }
  }
  throw new Error('gateway');
}

function destinations() {
  const query = new URLSearchParams(location.search);
  const context = new URLSearchParams();
  const view = query.get('view');
  context.set('view', ['unread', 'devices'].includes(view) ? view : 'resume');
  if (/^[a-f0-9]{16}$/.test(query.get('article'))) context.set('article', query.get('article'));
  if (query.get('retry') === '1') context.set('retry', '1');
  return context;
}

function enterByForm(origin, fields) {
  const form = document.createElement('form');
  form.method = 'post';
  form.action = origin + '/owner-enter';
  form.hidden = true;
  for (const [name, value] of fields) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.append(input);
  }
  document.body.append(form);
  form.submit();
}

async function connect() {
  if (!binding || attempt) return;
  clearTimeout(retryTimer);
  const controller = new AbortController();
  const credentials = binding;
  attempt = controller;
  const timeout = setTimeout(() => controller.abort(), 24000);
  retryButton.hidden = true;
  recoveryForm.hidden = true;
  heading.textContent = '正在打开实习雷达';
  hint.hidden = true;
  delete statusText.dataset.error;
  statusText.textContent = '正在连接个人实时版…';
  try {
    const {target, route, formEntry} = await liveRoute(credentials.pair, {
      cache:'no-store', credentials:'omit', redirect:'error', signal:controller.signal
    }, credentials.manifest);
    delete credentials.manifest;
    const proof = await deviceProof(target, credentials);
    if (controller.signal.aborted) throw new Error('gateway');
    await keys('readwrite', store => {
      store.put(route, 'route');
      return store.put(credentials.pair, 'binding');
    });
    if (controller.signal.aborted) return;
    if (credentials.invite || credentials.recovery) navigator.storage?.persist?.().catch(() => {});
    const destination = destinations();
    if (formEntry) {
      destination.set('code', target.ticket);
      destination.set('device', JSON.stringify(proof));
      try { sessionStorage.removeItem(inviteKey); } catch {}
      enterByForm(target.origin, destination);
      return;
    }
    const fragment = new URLSearchParams({code:target.ticket, device:JSON.stringify(proof)});
    location.replace(target.origin + '/login?' + destination + '#' + fragment);
  } catch (error) {
    if (attempt !== controller) return;
    if (error.message === 'identity') {
      showRecovery('此浏览器需要设备码，请输入后继续。');
      return;
    }
    delete credentials.manifest;
    showRecovery('暂时连不上实习雷达，正在自动重连。');
    const delay = [3000, 12000, 60000][Math.min(failures++, 2)];
    retryTimer = setTimeout(() => {
      if (!document.hidden && navigator.onLine) connect();
    }, delay);
    retryButton.hidden = false;
  } finally {
    clearTimeout(timeout);
    if (attempt === controller) attempt = null;
  }
}

function showRecovery(message = '') {
  heading.textContent = '输入设备码';
  hint.hidden = false;
  statusText.textContent = message;
  statusText.toggleAttribute('data-error', Boolean(message));
  recoveryForm.hidden = false;
  retryButton.hidden = true;
}

function stopAttempt() {
  clearTimeout(retryTimer);
  failures = 0;
  attempt?.abort();
  attempt = null;
  binding = null;
}

retryButton.addEventListener('click', connect);
unpairButton.addEventListener('click', async () => {
  if (!confirm('清除后，这个浏览器需要新的设备码。确定清除？')) return;
  ++entryGeneration;
  stopAttempt();
  unpairButton.disabled = true;
  try {
    await keys('readwrite', store => store.clear());
    try { localStorage.removeItem(storageKey); } catch {}
    try { sessionStorage.removeItem(inviteKey); } catch {}
    unpairButton.hidden = true;
    showRecovery();
  } catch {
    statusText.textContent = '此浏览器暂时无法清除登录信息。';
  } finally {
    unpairButton.disabled = false;
  }
});

showCode.addEventListener('click', () => {
  const reveal = recoveryInput.type === 'password';
  recoveryInput.type = reveal ? 'text' : 'password';
  showCode.textContent = reveal ? '隐藏' : '显示';
  showCode.setAttribute('aria-pressed', String(reveal));
});

recoveryForm.addEventListener('submit', async event => {
  event.preventDefault();
  const generation = ++entryGeneration;
  stopAttempt();
  submit.disabled = true;
  delete statusText.dataset.error;
  statusText.textContent = '正在验证设备码…';
  try {
    const resolved = await readDeviceCode(recoveryInput.value.trim());
    if (generation !== entryGeneration) return;
    binding = resolved;
    recoveryInput.value = '';
    await connect();
  } catch (error) {
    if (generation === entryGeneration) showRecovery(error instanceof Error && error.name === 'Error'
      ? error.message : '设备码暂时无法验证，请重试。');
  } finally {
    submit.disabled = false;
  }
});

async function readBinding() {
  const generation = ++entryGeneration;
  const fragment = new URLSearchParams(location.hash.slice(1));
  const query = new URLSearchParams(location.search);
  const activation = fragment.get('open');
  const suppliedKey = activation === null ? fragment.get('pair') : activation.slice(0, 43);
  const invite = activation === null ? fragment.get('invite') : activation.slice(43);
  const invited = tokenPattern.test(suppliedKey) && tokenPattern.test(invite);
  try {
    if (suppliedKey !== null) history.replaceState(null, '', location.pathname + location.search);
    const saved = await readKey('binding') || readStorage('localStorage', storageKey);
    if (generation !== entryGeneration) return;
    const pair = invited ? suppliedKey : saved;
    unpairButton.hidden = !tokenPattern.test(saved);
    if (!invited && query.get('access') === 'code-required') {
      try { sessionStorage.removeItem(inviteKey); } catch {}
      showRecovery('这个授权未能启用当前浏览器。请输入这台设备可用的码。');
    } else if (tokenPattern.test(pair)) {
      stopAttempt();
      if (invited) {
        try { sessionStorage.setItem(inviteKey, invite); } catch {}
      }
      binding = {pair, invite:invited ? invite : readStorage('sessionStorage', inviteKey), recovery:''};
      connect();
    } else {
      showRecovery();
    }
  } catch {
    showRecovery('浏览器未能保存设备密钥。请用常用浏览器的普通窗口打开。');
  }
}

window.addEventListener('hashchange', readBinding);
window.addEventListener('online', () => { if (failures) connect(); });
document.addEventListener('visibilitychange', () => {
  if (failures && !document.hidden && navigator.onLine) connect();
});
readBinding();
