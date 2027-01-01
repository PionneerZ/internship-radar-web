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
const element = id => document.getElementById(id);
const board = element('jobs');
const previewState = element('preview-state');
const checkLive = element('check-live');
const term = element('job-search');
const previewId = 'radar-preview-v1';
let expiresTimer;
let updateTimer;
let rows = [];
let sector = '全部';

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
  const previewKey = await crypto.subtle.importKey('raw', await derive('guest-preview'), 'AES-GCM', false, ['decrypt']);
  return {pair:encodeBytes(pair), invite:encodeBytes(await derive('invite')), recovery:'', manifest,
    preview:{tag, key:previewKey}};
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

async function directory(options) {
  try {
    const response = await fetch('./data/owner-route.json?v=' + Date.now(), options);
    if (response.ok) return await response.json();
  } catch { /* An earlier encrypted route may still locate the gateway. */ }
}

async function liveRoute(pair, options, published) {
  const key = await crypto.subtle.importKey('raw', decodeBase64(pair), 'AES-GCM', false, ['decrypt']);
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

function renderJobs() {
  const query = term.value.trim().toLowerCase().split(/\s+/);
  const selected = rows.filter(row => {
    const haystack = [row.title, row.company, row.kind, row.city].join(' ').toLowerCase();
    return (sector === '全部' || sector === row.sector) && query.every(s => haystack.includes(s));
  });
  for (const button of element('sectors').children) {
    button.setAttribute('aria-pressed', String(sector === button.dataset.sector));
  }
  element('result').textContent = selected.length
    ? '共 ' + selected.length + ' 个岗位 · 点击岗位查看官网详情和申请条件'
    : '没有匹配的岗位，请换个关键词或清空筛选。';
  const list = document.createDocumentFragment();
  const text = (tag, value) => {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  };
  for (const row of selected) {
    const li = document.createElement('li');
    const link = document.createElement('a');
    link.href = row.source;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const company = text('span', row.company);
    if (row.kind) company.append(text('small', row.kind));
    link.append(text('strong', row.title), company, text('span', row.city || '地点见官网'), text('b', '官网 ↗'));
    li.append(link);
    list.append(li);
  }
  element('job-list').replaceChildren(list);
}

function clearPreview() {
  clearTimeout(expiresTimer);
  clearTimeout(updateTimer);
  rows = [];
  sector = '全部';
  term.value = '';
  element('job-list').replaceChildren();
  board.hidden = true;
  element('login').hidden = false;
  document.title = '实习雷达 · 设备码登录';
  try { sessionStorage.removeItem(previewId); } catch {}
  keys('readwrite', store => store.delete(previewId)).catch(() => {});
}

async function openPreview(credentials, manifest, controller) {
  const access = credentials.preview;
  const box = manifest?.guest_preview?.[access?.tag];
  if (!access || !manifest?.device_codes?.[access.tag] || typeof box !== 'string'
      || !/^[A-Za-z0-9_-]{70,524288}$/.test(box)) return false;
  const bytes = decodeBase64(box);
  const data = await crypto.subtle.decrypt({
    name:'AES-GCM', iv:bytes.slice(0, 12),
    additionalData:encoder.encode('/internship-radar-web/guest-preview/v1/' + access.tag)
  }, access.key, bytes.slice(12));
  const preview = JSON.parse(new TextDecoder().decode(data));
  const ttl = preview.expires * 1000 - Date.now();
  if (attempt !== controller || !Number.isInteger(preview.expires) || !Number.isInteger(preview.issued)
      || ttl <= 0 || ttl > 1860000 || preview.expires - preview.issued > 1800
      || !Array.isArray(preview.jobs) || !preview.jobs.length
      || !preview.jobs.every(row => /^https:\/\/(join\.qq\.com|www\.hotjob\.cn|cicc\.zhiye\.com|talent\.baidu\.com)\//.test(row.source)
        && ['金融','互联网'].includes(row.sector) && row.company && row.title && row.checked)) return false;
  const initial = board.hidden;
  rows = preview.jobs;
  const times = rows.map(r => r.checked.slice(5,16).replace('T', ' ')).sort();
  const end = times.at(-1);
  const range = times[0] === end ? end : times[0] + ' 至 ' +
    (times[0].slice(0,5) === end.slice(0,5) ? end.slice(6) : end);
  element('checked').textContent = '官网核验时间 ' + range + '（北京时间）· 在招状态以官网为准';
  previewState.textContent = !credentials.pair && manifest.available
    ? '当前为只读预览。实时入口已发布，可重新输入设备码完成绑定。'
    : (initial ? '' : '已检查更新。') + '实时通道暂时离线，可先浏览官网岗位。设备码尚未绑定。';
  checkLive.textContent = !credentials.pair && manifest.available ? '输入设备码' : '检查更新';
  checkLive.dataset.enter = String(!credentials.pair && manifest.available);
  const choices = ['全部', '金融', '互联网'].map(name => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.sector = name;
    button.textContent = name + ' ' + rows.filter(r => name === '全部' || name === r.sector).length;
    button.onclick = () => { sector = name; renderJobs(); };
    return button;
  });
  element('sectors').replaceChildren(...choices);
  renderJobs();
  element('login').hidden = true;
  board.hidden = false;
  document.title = '官网实习岗位 · 实习雷达';
  if (initial) element('jobs-title').focus({preventScroll:true});
  // A tab may restore a read-only preview. Never store the code, invitation,
  // pairing secret or device credentials to make a preview survive reload.
  try { sessionStorage.setItem(previewId, access.tag); } catch {}
  keys('readwrite', store => store.put({...access, expires:preview.expires}, previewId)).catch(() => {});
  clearTimeout(expiresTimer);
  clearTimeout(updateTimer);
  expiresTimer = setTimeout(() => leavePreview('这份预览已到期，请重新输入设备码读取最新岗位。'), ttl);
  // One refresh per new publication, with no enrollment and no retry loop.
  if (ttl > 90000) {
    updateTimer = setTimeout(async () => {
      if (attempt || binding !== credentials || document.hidden) return;
      const refresh = new AbortController();
      attempt = refresh;
      checkLive.disabled = true;
      try {
        const updated = await directory({cache:'no-store', credentials:'omit', redirect:'error',
          signal:AbortSignal.timeout(8000)});
        if (attempt !== refresh || !updated) return;
        if (!updated.guest_preview?.[access.tag]) {
          leavePreview('这份预览已结束，请重新验证设备码。');
        } else if (updated.guest_preview[access.tag] !== box) {
          await openPreview(credentials, updated, refresh);
        }
      } catch { /* The current snapshot still expires at its original deadline. */ }
      finally {
        if (attempt === refresh) attempt = null;
        checkLive.disabled = false;
      }
    }, ttl - 60000);
  }
  return true;
}

function leavePreview(message = '') {
  ++entryGeneration;
  stopAttempt();
  clearPreview();
  showRecovery(message);
  recoveryInput.focus();
}

term.addEventListener('input', renderJobs);
element('clear-search').onclick = () => { term.value = ''; sector = '全部'; renderJobs(); term.focus(); };
element('leave-preview').onclick = () => leavePreview();
checkLive.onclick = () => checkLive.dataset.enter === 'true' ? leavePreview() : connect();

async function connect() {
  if (!binding || attempt) return;
  const controller = new AbortController();
  const credentials = binding;
  attempt = controller;
  const timeout = setTimeout(() => controller.abort(), 10000);
  checkLive.disabled = true;
  if (!board.hidden) previewState.textContent = '正在检查岗位和实时入口…';
  retryButton.hidden = true;
  recoveryForm.hidden = true;
  heading.textContent = '正在打开实习雷达';
  hint.hidden = true;
  delete statusText.dataset.error;
  statusText.textContent = '正在连接实习雷达…';
  const options = {cache:'no-store', credentials:'omit', redirect:'error', signal:controller.signal};
  let manifest = credentials.manifest;
  delete credentials.manifest;
  try {
    manifest ||= await directory(options);
    if (attempt !== controller) return;
    if (!credentials.pair || (manifest?.available === false && manifest.guest_preview?.[credentials.preview?.tag])) {
      throw new Error('gateway');
    }
    const {target, route, formEntry} = await liveRoute(credentials.pair, options, manifest);
    const proof = await deviceProof(target, credentials);
    if (controller.signal.aborted) throw new Error('gateway');
    await keys('readwrite', store => {
      store.put(route, 'route');
      return store.put(credentials.pair, 'binding');
    });
    if (controller.signal.aborted) return;
    if (!board.hidden) clearPreview();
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
    try {
      if (await openPreview(credentials, manifest, controller)) return;
    } catch { /* Never render an unreadable or modified response. */ }
    if (attempt !== controller) return;
    if (!board.hidden && !manifest) {
      previewState.textContent = '更新失败，仍显示上次核验的岗位。可稍后再检查。';
      return;
    }
    if (!board.hidden || !credentials.pair) {
      leavePreview('当前预览已失效，请重新输入可用的设备码。');
      return;
    }
    heading.textContent = '实时通道暂时离线';
    statusText.textContent = '登录尚未完成。可以稍后重试，或换一个设备码。';
    hint.hidden = true;
    retryButton.hidden = false;
    recoveryForm.hidden = false;
  } finally {
    clearTimeout(timeout);
    checkLive.disabled = false;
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
  if (!board.hidden) {
    stopAttempt();
    clearPreview();
  }
  const fragment = new URLSearchParams(location.hash.slice(1));
  const query = new URLSearchParams(location.search);
  const activation = fragment.get('open');
  const suppliedKey = activation === null ? fragment.get('pair') : activation.slice(0, 43);
  const invite = activation === null ? fragment.get('invite') : activation.slice(43);
  const invited = tokenPattern.test(suppliedKey) && tokenPattern.test(invite);
  try {
    if (suppliedKey !== null) history.replaceState(null, '', location.pathname + location.search);
    if (!invited && !query.has('access') && readStorage('sessionStorage', previewId)) {
      const preview = await readKey(previewId);
      if (generation !== entryGeneration) return;
      if (preview?.tag === readStorage('sessionStorage', previewId) && preview.expires * 1000 > Date.now()) {
        binding = {preview};
        return connect();
      }
    }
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
readBinding();
