import {season} from './season.mjs';
// Sprite pack: the player loads their own image files (zip or folder). They are kept in
// this browser only (IndexedDB) and mapped onto the game's asset paths. Without a pack,
// pieces show generated tokens, or a hosted ./assets folder if one exists next to the page.
const DB = 'pokechess-sprites', STORE = 'files';
const urls = new Map();
let hosted = false;

function openDb(){
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function readAll(){
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const out = [], tx = db.transaction(STORE, 'readonly'), cur = tx.objectStore(STORE).openCursor();
    cur.onsuccess = () => { const c = cur.result; if(c){ out.push([c.key, c.value]); c.continue(); } else resolve(out); };
    cur.onerror = () => reject(cur.error);
  });
}
async function writeAll(entries, clear){
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE);
    if(clear) st.clear();
    for(const [k, v] of entries) st.put(v, k);
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
  });
}
if(typeof indexedDB !== 'undefined') try{ for(const [key, blob] of await readAll()) urls.set(key, URL.createObjectURL(blob)); }catch{}
if(!urls.size && typeof document !== 'undefined'){
  // A self-hosted copy (e.g. GitHub Pages) can ship an assets/ folder: detect it by the arena art or a pack.json marker.
  for(const probe of ['./assets/sinnoh-arena.png', './assets/pack.json']){
    try{ const r = await fetch(probe, {method:'HEAD', cache:'no-store'}); if(r.ok && /image|json/.test(r.headers.get('content-type') || '')){ hosted = true; break; } }catch{}
  }
}
// Hosted folder missing a picture: fall back to the generated token instead of a broken image.
if(typeof document !== 'undefined') document.addEventListener('error', e => {
  const img = e.target;
  if(!hosted || img?.tagName !== 'IMG' || img.dataset.tokenFallback) return;
  const m = (img.getAttribute('src') || '').match(/^\.\/(assets\/.+)$/); if(!m) return;
  img.dataset.tokenFallback = '1'; img.src = token(decodeURIComponent(m[1]).normalize('NFC'), img.alt || '');
}, true);
const ARENA = season.arenaArt || 'assets/sinnoh-arena.png';
const arena = urls.get(ARENA) || (hosted ? './' + ARENA : null);
if(arena && typeof document !== 'undefined') document.documentElement.style.setProperty('--arena-art', 'url("' + arena + '")');

const hue = s => { let h = 0; for(const c of s) h = (h * 31 + c.codePointAt(0)) % 360; return h; };
const tokenCache = new Map();
function token(path, label){
  const key = path + '|' + label;
  if(tokenCache.has(key)) return tokenCache.get(key);
  const unit = !/assets\/(traits|items|components)\//.test(path);
  const text = (label || path.split('/').pop().replace(/\.png$/, '')).slice(0, unit ? 2 : 1);
  const h = hue(label || path), esc = t => t.replace(/[&<>"]/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;'}[c]));
  const svg = unit
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" shape-rendering="crispEdges"><ellipse cx="32" cy="58" rx="22" ry="5" fill="#0005"/><rect x="5" y="8" width="54" height="50" rx="18" fill="hsl(${h} 38% 28%)"/><rect x="8" y="11" width="48" height="44" rx="15" fill="hsl(${h} 55% 62%)"/><rect x="14" y="15" width="16" height="7" rx="3.5" fill="#fff6"/><text x="32" y="41" font-family="sans-serif" font-weight="800" font-size="19" text-anchor="middle" fill="hsl(${h} 45% 16%)">${esc(text)}</text></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="3" y="3" width="26" height="26" rx="7" fill="hsl(${h} 35% 34%)"/><rect x="5" y="5" width="22" height="22" rx="6" fill="hsl(${h} 50% 58%)"/><text x="16" y="21" font-family="sans-serif" font-weight="800" font-size="13" text-anchor="middle" fill="hsl(${h} 45% 14%)">${esc(text)}</text></svg>`;
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  tokenCache.set(key, url); return url;
}
export function asset(path, label){
  const key = path.normalize('NFC');
  if(urls.has(key)) return urls.get(key);
  if(hosted) return './' + path.split('/').map(encodeURIComponent).join('/');
  return token(key, label);
}
export const packSize = () => urls.size;

// ---------------------------------------------------------------- loading
function normalize(name){
  const clean = name.replace(/\\/g, '/').normalize('NFC');
  if(!/\.(png|gif|webp|jpe?g)$/i.test(clean)) return null;
  const at = clean.indexOf('assets/');
  if(at >= 0) return clean.slice(at);
  const parts = clean.split('/');
  const known = parts.findIndex(p => ['evolution', 'forms', 'traits', 'items', 'components'].includes(p));
  if(known >= 0) return 'assets/' + parts.slice(known).join('/');
  return 'assets/' + parts.at(-1);
}
async function unzip(file){
  const buf = new Uint8Array(await file.arrayBuffer()), dv = new DataView(buf.buffer), dec = new TextDecoder();
  let eocd = -1;
  for(let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if(dv.getUint32(i, true) === 0x06054b50){ eocd = i; break; }
  if(eocd < 0) throw Error('zip 파일을 읽을 수 없습니다.');
  const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  const out = [];
  for(let n = 0; n < count; n++){
    if(dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), nameLen = dv.getUint16(p + 28, true),
      extra = dv.getUint16(p + 30, true), comment = dv.getUint16(p + 32, true), local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extra + comment;
    const key = normalize(name); if(!key) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true), raw = buf.subarray(start, start + size);
    let data;
    if(method === 0) data = raw;
    else if(method === 8) data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else continue;
    const type = /\.png$/i.test(key) ? 'image/png' : /\.gif$/i.test(key) ? 'image/gif' : /\.webp$/i.test(key) ? 'image/webp' : 'image/jpeg';
    out.push([key, new Blob([data], {type})]);
  }
  return out;
}
async function importFiles(files){
  const entries = [];
  for(const f of files){
    if(/\.zip$/i.test(f.name)) entries.push(...await unzip(f));
    else { const key = normalize(f.webkitRelativePath || f.name); if(key) entries.push([key, f]); }
  }
  if(!entries.length) throw Error('그림 파일을 찾지 못했습니다.');
  // A full pack replaces what is stored; a handful of images (new Pokémon) is added on top.
  await writeAll(entries, entries.length >= 60);
  return entries.length;
}

// ---------------------------------------------------------------- UI
function mount(){
  const host = document.querySelector('.headerinner'); if(!host) return;
  const btn = document.createElement('button');
  btn.className = 'pack-button'; btn.type = 'button';
  btn.textContent = urls.size ? '그림 팩 ✓' : '그림 팩';
  btn.title = '포켓몬 그림 불러오기';
  host.insertBefore(btn, host.querySelector('.help'));
  const dlg = document.createElement('dialog'); dlg.className = 'pack-dialog';
  dlg.innerHTML = `<h2>그림 팩</h2>
    <p class="pack-state"></p>
    <p class="pack-help">가지고 있는 스프라이트 zip 파일(예: 포켓체스-스프라이트.zip)이나 그림 폴더를 선택하세요. 파일 이름으로 각 기물, 진화 단계, 특성·아이템 아이콘에 자동으로 연결됩니다. 그림은 이 브라우저에만 저장되고 페이지에는 올라가지 않습니다. 같이 하는 사람도 같은 팩을 불러와야 똑같이 보입니다.</p>
    <div class="pack-actions"><label class="pack-pick">zip 파일 선택<input type="file" accept=".zip,image/*" multiple hidden data-zip></label>
    <label class="pack-pick">폴더 선택<input type="file" webkitdirectory multiple hidden data-dir></label>
    <button type="button" data-clear>지우기</button><button type="button" data-close>닫기</button></div>`;
  document.body.append(dlg);
  const state = dlg.querySelector('.pack-state');
  const paint = msg => { state.textContent = msg || (urls.size ? '불러온 그림 ' + urls.size + '개가 적용되어 있습니다.' : '그림 팩이 없습니다. 지금은 이름 토큰으로 표시됩니다.'); };
  paint();
  btn.onclick = () => { paint(); dlg.showModal(); };
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
  const load = async input => {
    if(!input.files?.length) return;
    paint('불러오는 중…');
    try{ const n = await importFiles([...input.files]); paint(n + '개를 저장했습니다. 다시 불러옵니다…'); setTimeout(() => location.reload(), 500); }
    catch(e){ paint('불러오지 못했습니다: ' + e.message); }
    input.value = '';
  };
  dlg.querySelector('[data-zip]').onchange = e => load(e.target);
  dlg.querySelector('[data-dir]').onchange = e => load(e.target);
  dlg.querySelector('[data-clear]').onclick = async () => { try{ await writeAll([], true); }catch{} paint('지웠습니다. 다시 불러옵니다…'); setTimeout(() => location.reload(), 400); };
}
if(typeof document === 'undefined'){} else if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();

// Self-hosted copy (e.g. GitHub Pages) with ./assets.zip beside the page: every visitor's browser
// unpacks it automatically, so the site owner can upload one zip instead of hundreds of images.
if(!urls.size && !hosted && typeof document !== 'undefined' && !/claudeusercontent|claude\.ai/.test(location.hostname)){
  try{
    const r = await fetch('./assets.zip', {cache:'no-cache'});
    if(r.ok && /zip|octet-stream/.test(r.headers.get('content-type') || '')){
      for(const [key, blob] of await unzip(await r.blob())) urls.set(key, URL.createObjectURL(blob));
      const art = urls.get(ARENA);
      if(art) document.documentElement.style.setProperty('--arena-art', 'url("' + art + '")');
    }
  }catch{}
}
