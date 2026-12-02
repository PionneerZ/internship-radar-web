'use strict';

const storageKey = 'internship-radar-web.owner-key.v1';
const statusText = document.getElementById('owner-status');
const retryButton = document.getElementById('owner-retry');
const unpairButton = document.getElementById('owner-unpair');
const context = new TextEncoder().encode('/internship-radar-web/owner-route/v1');
const tunnelOrigin = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/;
const ticketPattern = /^radar\.v1\.([0-9]{10})\.[a-f0-9]{64}$/;
const unpaired = '请在电脑的实习雷达打开「手机实时版」，用手机相机扫码，在这台设备上完成绑定。';
let pairKey = '';
let attempt = null;
let retryTimer;
let failures = 0;

function decodeBase64(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

function encodeBytes(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}

async function deviceProof(origin,ticket) {
  const database = await new Promise((resolve,reject) => {
    const open = indexedDB.open('radar-owner-device',1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  let pair;
  try {
    const generated = async () => crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
    const get = () => new Promise((resolve,reject) => {
      const req = database.transaction('keys').objectStore('keys').get('identity');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    pair = await get();
    if (!pair) {
      const candidate = await generated();
      await new Promise((resolve,reject) => {
        const tx = database.transaction('keys','readwrite');
        const store = tx.objectStore('keys'), read = store.get('identity');
        read.onsuccess = () => {pair = read.result || candidate; if (!read.result) store.add(pair,'identity')};
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
    }
  } finally {database.close()}
  const time = String(Math.floor(Date.now()/1000));
  const nonce = encodeBytes(crypto.getRandomValues(new Uint8Array(16)));
  const invite = sessionStorage.getItem('radar-pending-invite') || '';
  const message = new TextEncoder().encode(['radar-device-v1',origin,ticket,time,nonce,invite].join('\n'));
  const sig = await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,message);
  return {time,nonce,invite,pub:encodeBytes(await crypto.subtle.exportKey('raw',pair.publicKey)),sig:encodeBytes(sig)};
}

async function connect() {
  if (!pairKey || attempt) return;
  clearTimeout(retryTimer);
  const controller = new AbortController();
  attempt = controller;
  const timeout = setTimeout(() => controller.abort(), 24000);
  retryButton.hidden = true;
  statusText.textContent = '正在连接个人实时版…';
  const fetchOptions = {cache: 'no-store', signal: controller.signal, redirect: 'error'};
  try {
    const routePath = './data/owner-route.json' + (failures ? '?v=' + Math.floor(Date.now()/60000) : '');
    const response = await fetch(routePath, fetchOptions);
    if (!response.ok) throw new Error('route');
    const route = await response.json();
    if (route.schema !== 1 || !route.available || !/^[a-zA-Z0-9_-]{16}$/.test(route.nonce)
        || typeof route.ciphertext !== 'string' || !/^[a-zA-Z0-9_-]{40,800}$/.test(route.ciphertext)) {
      throw new Error('route');
    }
    const decryptionKey = await crypto.subtle.importKey('raw', decodeBase64(pairKey), 'AES-GCM', false, ['decrypt']);
    const bytes = await crypto.subtle.decrypt(
      {name: 'AES-GCM', iv: decodeBase64(route.nonce), additionalData: context},
      decryptionKey,
      decodeBase64(route.ciphertext)
    );
    const target = JSON.parse(new TextDecoder().decode(bytes));
    if (!tunnelOrigin.test(target.origin) || !Number.isInteger(target.expires)
        || target.expires <= Math.floor(Date.now() / 1000)
        || ticketPattern.exec(target.ticket)?.[1] !== String(target.expires)) {
      throw new Error('route');
    }
    const readiness = await fetch(`${target.origin}/owner-ready`, {...fetchOptions, credentials: 'omit'});
    if (!readiness.ok || (await readiness.json()).ready !== true || controller.signal.aborted) throw new Error('gateway');
    const params = new URLSearchParams(location.search);
    const proof = await deviceProof(target.origin,target.ticket);
    const fragment = new URLSearchParams({code:target.ticket,device:JSON.stringify(proof),view:'resume'});
    if (['resume','unread'].includes(params.get('view'))) fragment.set('view',params.get('view'));
    if (/^[a-f0-9]{16}$/.test(params.get('article'))) fragment.set('article',params.get('article'));
    location.replace(target.origin+'/login#'+fragment);
  } catch (error) {
    if (pairKey && attempt === controller) {
      statusText.textContent = error.name === 'OperationError'
        ? '此设备的绑定已失效，请在电脑的「手机实时版」重新扫码。'
        : '个人设备暂时连不上工作台，正在自动重连。请确认电脑已开机联网。';
      if (error.name !== 'OperationError') {
        const delay = [3000, 12000, 60000][Math.min(failures++, 2)];
        retryTimer = setTimeout(() => {
          if (!document.hidden && navigator.onLine) connect();
        }, delay);
      } else failures = 0;
      retryButton.hidden = false;
    }
  } finally {
    clearTimeout(timeout);
    if (attempt === controller) attempt = null;
  }
}

retryButton.addEventListener('click', connect);
unpairButton.addEventListener('click', () => {
  clearTimeout(retryTimer);
  failures = 0;
  attempt?.abort();
  attempt = null;
  pairKey = '';
  localStorage.removeItem(storageKey);
  sessionStorage.removeItem('radar-pending-invite');
  indexedDB.deleteDatabase('radar-owner-device');
  statusText.textContent = unpaired;
  retryButton.hidden = true;
  unpairButton.hidden = true;
});

function readBinding() {
  const params = new URLSearchParams(location.hash.slice(1));
  const invite=params.get('invite');
  const suppliedKey = params.get('pair');
  if (suppliedKey !== null) history.replaceState(null, '', location.pathname + location.search);
  try {
    if (suppliedKey && /^[a-zA-Z0-9_-]{43}$/.test(invite||'')) sessionStorage.setItem('radar-pending-invite',invite);
    if (suppliedKey && /^[a-zA-Z0-9_-]{43}$/.test(suppliedKey) && suppliedKey !== pairKey) {
      attempt?.abort();
      attempt = null;
      localStorage.setItem(storageKey, suppliedKey);
    }
    pairKey = localStorage.getItem(storageKey) || '';
    unpairButton.hidden = !pairKey;
    if (pairKey) connect();
    else statusText.textContent = unpaired;
  } catch {
    statusText.textContent = '浏览器无法保存绑定。请在常用浏览器中打开，再用电脑的「手机实时版」扫码。';
  }
}

window.addEventListener('hashchange', readBinding);
window.addEventListener('online', () => { if (failures) connect(); });
document.addEventListener('visibilitychange', () => {
  if (failures && !document.hidden && navigator.onLine) connect();
});
readBinding();
