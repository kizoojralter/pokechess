// Pixel battle effects in the spirit of the DS-era (Gen IV/V) battle animations.
// Everything is drawn procedurally into a low-resolution buffer and scaled up with
// nearest-neighbour sampling, so every effect stays on the same chunky pixel grid.
// Geometry and damage come exclusively from the authoritative replay.
//
// Visual budget follows unit cost:
//   1코스트 – one bold, readable silhouette, 2–3 colours, quick.
//   2코스트 – adds a trail or secondary particles.
//   3코스트 – area shapes, ground marks, caster wind-up.
//   4코스트 – layered, larger, local flashes and debris.
//   5코스트 – multi-phase, field-wide rings / tints / particle storms.
const full = Math.PI * 2;
const lerp = (a, b, f) => a + (b - a) * f;
const clamp = value => Math.max(0, Math.min(1, value));
const rnd = (seed, i) => { const s = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453; return s - Math.floor(s); };
const WHITE = '#ffffff';

// [outline, mid, light, highlight]
const palettes = {
  leaf:['#1d3d2a','#4f9a3a','#a7dc5a','#f2fbb4'],
  seed:['#24402a','#4f8f45','#a6cb62','#e8f3a2'],
  flame:['#6e1f2a','#e1502a','#ffa33e','#fff39a'],
  volt:['#6e4a20','#e9a524','#ffe043','#fffcd0'],
  frost:['#2f5a88','#6fb0d0','#c4eef2','#ffffff'],
  water:['#1f4f88','#3990d0','#86d6f0','#effcff'],
  ghost:['#2c1838','#64368a','#a274d0','#ecd0ff'],
  dark:['#1c1a28','#463358','#a0608a','#f4b0c6'],
  mind:['#5a2e4a','#c0559a','#ff9ccf','#fff0f4'],
  earth:['#3f332c','#86664a','#c49e6c','#f5dcac'],
  steel:['#2e3846','#71879a','#c6dade','#ffffff'],
  toxic:['#3a2242','#86449a','#c482c8','#f2d6ec'],
  body:['#5a3a40','#b4705c','#efb686','#fff4c4'],
  air:['#16385e','#2a9cc8','#8cf2f6','#ffffff'],
  cosmic:['#1e1c48','#4e56b0','#8ad0f0','#f2fbff'],
  space:['#3a1a44','#a04a96','#f39ac8','#fff4f6'],
  sun:['#4e6a20','#a8c444','#f0f68a','#ffffe0'],
  gold:['#5a4626','#b8902e','#f6d670','#fffbe6'],
  rage:['#3c1028','#a8264a','#ff6a5a','#ffd8b8'],
  time:['#1a2c58','#3a72b8','#9ce4ff','#ffffff'],
  hyper:['#6a1414','#e0442a','#ffb040','#fffbe0'],
  heal:['#1f5a3a','#3fbf6a','#9dffb4','#f2fff4'],
  bloom:['#5a1d3a','#e2649a','#ffb3d1','#fff0f6']
};

// name: [tier (= unit cost), palette]
const specs = {
  '씨폭탄':[1,'seed'], '핥기':[1,'mind'], '번개엄니':[1,'volt'], '할퀴기':[1,'body'], '염동력':[1,'mind'],
  '프리즈드라이':[1,'frost'], '파워휩':[1,'leaf'], '스톤샤워':[1,'earth'], '아이언헤드':[1,'steel'], '파도타기':[1,'water'],
  '두번차기':[2,'body'], '바크아웃':[2,'dark'], '병상첨병':[2,'ghost'], '용의파동':[2,'cosmic'], '화염방사':[2,'flame'],
  '스파크':[2,'volt'], '독찌르기':[2,'toxic'], '독가스':[2,'toxic'], '아쿠아제트':[2,'water'], '눈사태':[2,'frost'],
  '도깨비불':[3,'ghost'], '솔라빔':[3,'sun'], '깜짝베기':[3,'dark'], '플레어드라이브':[3,'flame'], '에어슬래시':[3,'air'],
  '지진':[3,'earth'], '코멧펀치':[3,'steel'], '더스트슈트':[3,'toxic'], '충전':[3,'volt'], '날따름':[3,'gold'],
  '메탈버스트':[4,'steel'], '다크홀':[4,'dark'], '파괴광선':[4,'hyper'], '역린':[4,'rage'], '역린 베기':[4,'rage'], '암석포':[4,'earth'],
  '리프블레이드':[4,'leaf'], '고드름침':[4,'frost'], '스피드스타':[4,'gold'], '불꽃엄니':[4,'flame'], '번개':[4,'volt'],
  '전광석화':[1,'air'], '모래지옥':[2,'earth'], '미러코트':[4,'mind'], '신비의힘':[4,'mind'], '시간의포효':[5,'time'], '공간절단':[5,'space'], '새도클로':[5,'ghost'], '섀도다이브':[5,'dark'],
  '매지컬리프':[5,'leaf'], '시드플레어':[5,'sun'], '마그마스톰':[5,'flame'], '심판의뭉치':[5,'gold'],
  // Trait effects
  '풀의 축복':[2,'leaf'], '싸라기눈':[3,'frost'], '대지의 힘':[3,'earth'], '연쇄 전기':[2,'volt'], '후방 침투':[2,'dark'],
  // 5-cost 3★ ultimates
  '공간절단':[5,'space'], '공간절단 베기':[5,'space'], '시간 정지':[5,'time'], '시간 붕괴':[5,'time'], '고스트홀':[5,'ghost'], '고스트홀 흡수':[5,'ghost'],
  '승천':[5,'gold'], '광배':[5,'gold'], '감사의 꽃':[5,'bloom'], '대폭발':[5,'flame'], '대폭발 처치':[5,'flame']
};
const alias = {'섀도클로':'새도클로','잎날':'리프블레이드','심판의뭉치기':'심판의뭉치'};
const getSpec = name => specs[alias[name] || name];
export const moveEffectNames = Object.freeze(Object.keys(specs));
export function effectName(e){
  return [e.move, e.skillName, e.action].find(name => name && getSpec(name)) || null;
}

const enemySide = ['시간의포효','매지컬리프'];
const onLine = ['염동력','아쿠아제트','솔라빔','에어슬래시'];
const cones = {'역린 베기':2,'파도타기':3,'바크아웃':3,'깜짝베기':2,'새도클로':2,'섀도다이브':3};
const disks = {'씨폭탄':1,'플레어드라이브':1,'더스트슈트':1,'암석포':1,'시드플레어':1,'지진':2,'도깨비불':2,'날따름':2,'마그마스톰':2};
const material = {불꽃:'flame',풀:'leaf',전기:'volt',강철:'steel',얼음:'frost',고스트:'ghost',악:'dark',드래곤:'cosmic',땅:'earth',노말:'body'};
const keyCell = p => p.x + ',' + p.y;

// Affected ground is derived from the same hex geometry used by the simulator.
// Enemy-only global abilities highlight actual recipients, including enemies who crossed mid-field.
const fieldMoves = ['싸라기눈','대지의 힘','시간 정지','고스트홀'];
export function targetCells(e, name, casts, board, rules, hits = []){
  // Trait field effects play across the whole board.
  if(fieldMoves.includes(name)) return board;
  if(enemySide.includes(name)) return [...new Map(hits.map(v => [keyCell(v.to), v.to])).values()];
  if(onLine.includes(name)){
    const line = rules.castLine(e.from, e.to, board);
    if(name === '염동력' && hits.length >= 2){
      const stop = line.findIndex(cell => keyCell(cell) === keyCell(hits[1].to));
      if(stop >= 0) return line.slice(0, stop + 1);
    }
    return line;
  }
  if(cones[name]) return rules.cone(e.from, e.to, board, cones[name]).filter(p => keyCell(p) !== keyCell(e.from));
  if(name === '스톤샤워') return board.filter(p => p.y === e.to.y && Math.abs(p.x - e.to.x) <= 1);
  const radius = name === '번개' ? (casts % 3 === 0 ? 2 : 1) : disks[name];
  if(radius) return board.filter(p => rules.hexDistance(p, e.to) <= radius);
  return [e.to];
}
function indexHits(events){
  const bySource = new Map();
  for(const e of events){
    if(e.type !== 'damage' || !e.to || !(e.amount > 0 || e.absorbed > 0)) continue;
    const name = effectName(e); if(!name) continue;
    const key = (e.source ?? e.uid) + '|' + name;
    if(!bySource.has(key)) bySource.set(key, []);
    bySource.get(key).push(e);
  }
  return bySource;
}
function subset(rows, start, end){
  let lo = 0, hi = rows.length;
  while(lo < hi){ const m = (lo + hi) >>> 1; if(rows[m].time < start) lo = m + 1; else hi = m; }
  const out = []; for(let i = lo; i < rows.length && rows[i].time <= end; i++) out.push(rows[i]);
  return out;
}
function canvasLayer(host, name){
  const cv = document.createElement('canvas');
  cv.className = name; cv.setAttribute('aria-hidden', 'true');
  cv.style.imageRendering = 'pixelated';
  host.append(cv);
  return cv;
}
function resize(cv, ctx, w, h){
  if(cv.width === w && cv.height === h) return;
  cv.width = w; cv.height = h; ctx.imageSmoothingEnabled = false;
}
function center(p, width, height, body = false){
  return {x:p.x * width / 100, y:(p.y - (body ? (p.actorHeight || 7) * .46 : 0)) * height / 100};
}
function paintPath(c, pts){
  c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.closePath();
}
function edges(polygons){
  const result = new Map();
  const id = p => Math.round(p.x * 10000) + ',' + Math.round(p.y * 10000);
  for(const poly of polygons) for(let i = 0; i < poly.length; i++){
    const a = poly[i], b = poly[(i + 1) % poly.length], key = [id(a), id(b)].sort().join('/');
    if(result.has(key)) result.delete(key); else result.set(key, [a, b]);
  }
  return [...result.values()];
}
function telegraph(c, e, w, h, f, reduce){
  const p = e.palette, previous = c.globalAlpha;
  if(fieldMoves.includes(e.name)){
    // Whole-field tint: the board takes the effect's colour, then fades back.
    const a = e.name === '대지의 힘' ? .42 : e.name === '고스트홀' ? .55 : .3, k = f < .15 ? f / .15 : 1 - (f - .15) / .85;
    c.fillStyle = e.name === '대지의 힘' ? p[1] : e.name === '고스트홀' ? p[0] : p[2];
    for(const polygon of e.polygons){ paintPath(c, polygon.map(v => center(v, w, h))); c.globalAlpha = previous * a * Math.max(0, k); c.fill(); }
    c.globalAlpha = previous; return;
  }
  for(const polygon of e.polygons){
    paintPath(c, polygon.map(v => center(v, w, h)));
    c.fillStyle = p[2]; c.globalAlpha = previous * (e.instant ? .12 : .095); c.fill();
  }
  c.globalAlpha = previous * .70;
  c.beginPath(); for(const [a, b] of e.edges){ const A = center(a, w, h), B = center(b, w, h); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); }
  c.lineWidth = 2.5; c.strokeStyle = p[0]; c.stroke();
  c.lineWidth = 1; c.strokeStyle = p[3];
  c.setLineDash(e.instant || reduce ? [] : [4, 2]); c.lineDashOffset = reduce ? 0 : -4 * f; c.stroke(); c.setLineDash([]);
  c.globalAlpha = previous;
}
function line(c, pts, color, width = 1){
  c.beginPath(); c.moveTo(...pts[0]); for(const pt of pts.slice(1)) c.lineTo(...pt);
  c.lineWidth = width; c.strokeStyle = color; c.stroke();
}
function reducedMark(c, e, b, r){
  const p = e.palette;
  if(e.phase === 'contact' || e.phase === 'normalHit'){
    const s = e.phase === 'normalHit' ? r * .19 : r * .36;
    for(let i = 0; i < 4; i++){ const t = i * full / 4 + Math.PI / 4; line(c, [[b.x + Math.cos(t) * s * .64, b.y + Math.sin(t) * s * .64], [b.x + Math.cos(t) * s, b.y + Math.sin(t) * s]], p[3], 2); }
  }
}

// ---------------------------------------------------------------------------
// Low-resolution pixel painter. All coordinates are in buffer pixels.
function painter(c){
  const g = {c};
  g.px = (x, y, col, s = 1) => { s = Math.max(1, Math.round(s)); c.fillStyle = col; c.fillRect(Math.round(x - (s - 1) / 2), Math.round(y - (s - 1) / 2), s, s); };
  g.rect = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  g.disc = (x, y, rx, ry = rx, col) => {
    if(rx < .5 || ry < .5){ g.px(x, y, col); return; }
    c.fillStyle = col; const R = Math.ceil(ry);
    for(let dy = -R; dy <= R; dy++){
      const q = 1 - (dy / ry) ** 2; if(q < 0) continue;
      const hw = rx * Math.sqrt(q);
      c.fillRect(Math.round(x - hw), Math.round(y + dy), Math.max(1, Math.round(2 * hw)), 1);
    }
  };
  g.ring = (x, y, rx, ry, t, col, a0 = 0, a1 = full) => {
    const n = Math.max(8, Math.ceil(Math.abs(a1 - a0) * Math.max(rx, ry) * 1.1));
    const s = Math.max(1, Math.round(t)); c.fillStyle = col;
    for(let i = 0; i <= n; i++){
      const th = a0 + (a1 - a0) * i / n;
      c.fillRect(Math.round(x + Math.cos(th) * rx - (s - 1) / 2), Math.round(y + Math.sin(th) * ry - (s - 1) / 2), s, s);
    }
  };
  g.seg = (x0, y0, x1, y1, t, col) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    const s = Math.max(1, Math.round(t)); c.fillStyle = col;
    for(let i = 0; i <= n; i++){
      const k = i / n;
      c.fillRect(Math.round(x0 + (x1 - x0) * k - (s - 1) / 2), Math.round(y0 + (y1 - y0) * k - (s - 1) / 2), s, s);
    }
  };
  g.path = (pts, t, col) => { for(let i = 1; i < pts.length; i++) g.seg(pts[i-1][0], pts[i-1][1], pts[i][0], pts[i][1], t, col); };
  g.poly = (pts, col) => {
    if(pts.length < 3) return;
    let y0 = Infinity, y1 = -Infinity;
    for(const p of pts){ y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    c.fillStyle = col;
    for(let y = Math.floor(y0); y <= Math.ceil(y1); y++){
      const sy = y + .5, xs = [];
      for(let i = 0; i < pts.length; i++){
        const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
        if((ay <= sy && by > sy) || (by <= sy && ay > sy)) xs.push(ax + (sy - ay) / (by - ay) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for(let k = 0; k + 1 < xs.length; k += 2){ const a = Math.round(xs[k]), b = Math.round(xs[k + 1]); if(b > a) c.fillRect(a, y, b - a, 1); }
    }
  };
  g.oval = (x, y, rx, ry, ang, col) => {
    const n = Math.max(12, Math.ceil((rx + ry) * 1.6)), cs = Math.cos(ang), sn = Math.sin(ang), pts = [];
    for(let i = 0; i < n; i++){ const t = i * full / n, u = Math.cos(t) * rx, v = Math.sin(t) * ry; pts.push([x + u * cs - v * sn, y + u * sn + v * cs]); }
    g.poly(pts, col);
  };
  g.star = (x, y, s, col, core = WHITE, outline) => {
    const w = Math.max(1.5, s * .3);
    const four = (S, W, cl) => { g.poly([[x - S, y], [x, y - W], [x + S, y], [x, y + W]], cl); g.poly([[x, y - S], [x + W, y], [x, y + S], [x - W, y]], cl); };
    if(outline) four(s + 1.5, w + 1.2, outline);
    four(s, w, col); four(s * .55, w * .6, core);
  };
  g.orb = (x, y, r, p) => {
    g.disc(x, y, r + 1, r + 1, p[0]); g.disc(x, y, r, r, p[1]);
    g.disc(x - r * .18, y - r * .18, r * .62, r * .62, p[2]);
    g.px(x - r * .38, y - r * .38, p[3], Math.max(1, r * .34));
  };
  g.bolt = (x0, y0, x1, y1, seed, t, col, core, jag) => {
    const d = Math.hypot(x1 - x0, y1 - y0) || 1, n = Math.max(2, Math.round(d / 6));
    const nx = -(y1 - y0) / d, ny = (x1 - x0) / d, pts = [[x0, y0]];
    for(let i = 1; i < n; i++){ const k = i / n, o = (rnd(seed, i) - .5) * 2 * jag; pts.push([x0 + (x1 - x0) * k + nx * o, y0 + (y1 - y0) * k + ny * o]); }
    pts.push([x1, y1]);
    g.path(pts, t + 2, col); g.path(pts, t, core);
    return pts;
  };
  g.flash = (col, amount) => {
    if(amount <= 0) return;
    const prev = c.globalAlpha; c.globalAlpha = prev * Math.min(.24, amount);
    c.fillStyle = col; c.fillRect(0, 0, c.canvas.width, c.canvas.height); c.globalAlpha = prev;
  };
  g.alpha = (a, fn) => { const prev = c.globalAlpha; c.globalAlpha = prev * Math.max(0, Math.min(1, Math.ceil(a * 4) / 4)); fn(); c.globalAlpha = prev; };
  return g;
}

// Thick tapered stroke along a parametric path at(k) for k in [k0,k1].
function streak(g, at, k0, k1, w, outer, inner, edge){
  if(k1 - k0 < .02) return;
  const n = 16, L = [], R = [], L2 = [], R2 = [], E1 = [], E2 = [];
  for(let i = 0; i <= n; i++){
    const k = k0 + (k1 - k0) * i / n, [x, y] = at(k), [x2, y2] = at(Math.min(1, k + .01)), [x3, y3] = at(Math.max(0, k - .01));
    let tx = x2 - x3, ty = y2 - y3; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    const ww = w * Math.pow(Math.sin(Math.PI * k), .75) + .4;
    L.push([x - ty * ww, y + tx * ww]); R.push([x + ty * ww, y - tx * ww]);
    L2.push([x - ty * ww * .42, y + tx * ww * .42]); R2.push([x + ty * ww * .42, y - tx * ww * .42]);
    if(edge){ E1.push([x - ty * (ww + 1.2), y + tx * (ww + 1.2)]); E2.push([x + ty * (ww + 1.2), y - tx * (ww + 1.2)]); }
  }
  if(edge) g.poly([...E1, ...E2.reverse()], edge);
  g.poly([...L, ...R.reverse()], outer);
  if(inner) g.poly([...L2, ...R2.reverse()], inner);
}
const arcAt = (cx, cy, rx, ry, a0, a1) => k => [cx + Math.cos(a0 + (a1 - a0) * k) * rx, cy + Math.sin(a0 + (a1 - a0) * k) * ry];
const lineAt = (x0, y0, x1, y1, bow = 0) => k => {
  const d = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / d, ny = (x1 - x0) / d, o = Math.sin(Math.PI * k) * bow;
  return [lerp(x0, x1, k) + nx * o, lerp(y0, y1, k) + ny * o];
};

// ---------------------------------------------------------------------------
// Shared pixel motifs
function burst(c, x, y, R, p, f, n = 8, seed = c.seed){
  const g = c.g;
  if(f < .22){ const k = f / .22, s = R * (.35 + .35 * k); g.disc(x, y, s, s * .9, p[2]); g.disc(x, y, s * .6, s * .55, p[3]); }
  const rr = R * (.35 + .85 * Math.min(1, f * 1.5));
  g.ring(x, y, rr, rr * .78, f < .45 ? 2 : 1, f < .5 ? p[2] : p[1]);
  for(let i = 0; i < n; i++){
    const th = i * full / n + rnd(seed, i) * .5, d0 = R * (.25 + f * .95), d1 = d0 + R * .38 * (1 - f);
    g.seg(x + Math.cos(th) * d0, y + Math.sin(th) * d0 * .85, x + Math.cos(th) * d1, y + Math.sin(th) * d1 * .85, f < .4 ? 2 : 1, i % 2 ? p[3] : p[2]);
  }
}
function puffs(c, x, y, R, cols, f, seed, n = 6, rise = 0){
  for(let i = 0; i < n; i++){
    const th = i * full / n + rnd(seed, i), d = R * (.25 + .8 * f) * (.7 + .5 * rnd(seed, i + 9));
    const s = R * .32 * (1 - f * .7) * (.7 + .5 * rnd(seed, i + 3));
    const px = x + Math.cos(th) * d, py = y + Math.sin(th) * d * .5 - rise * f;
    c.g.disc(px, py, s + 1, s * .85 + 1, cols[0]); c.g.disc(px, py, s, s * .85, cols[1]);
    if(cols[2]) c.g.disc(px - s * .25, py - s * .25, s * .5, s * .4, cols[2]);
  }
}
function sparkles(c, x, y, R, p, seed, n = 4, f = c.f){
  for(let i = 0; i < n; i++){
    const on = (c.fr + i * 2) % 5 < 3; if(!on) continue;
    const th = rnd(seed, i + 20) * full, d = R * (.4 + .7 * rnd(seed, i + 30));
    const s = Math.max(2, R * .16 * (1 - f * .5));
    c.g.star(x + Math.cos(th) * d, y + Math.sin(th) * d * .7 - R * .2 * f, s, p[3], WHITE);
  }
}
function shards(c, x, y, R, p, f, seed, n = 6, grav = .6){
  for(let i = 0; i < n; i++){
    const th = i * full / n + rnd(seed, i) * .7, sp = R * (.5 + .9 * rnd(seed, i + 5));
    const px = x + Math.cos(th) * sp * f, py = y + Math.sin(th) * sp * f * .8 + grav * R * f * f;
    const s = Math.max(1.5, R * .15 * (1 - f * .4)), a = th + f * 5;
    c.g.poly([[px + Math.cos(a) * s * 1.6, py + Math.sin(a) * s * 1.6], [px + Math.cos(a + 2.2) * s, py + Math.sin(a + 2.2) * s], [px + Math.cos(a + 4) * s, py + Math.sin(a + 4) * s]], i % 2 ? p[1] : p[2]);
  }
}
function converge(c, x, y, R, p, f, seed, n = 8){
  for(let i = 0; i < n; i++){
    const th = i * full / n + rnd(seed, i) * .6 + f * 2, d = R * (1 - f) * (.8 + .4 * rnd(seed, i + 4));
    const px = x + Math.cos(th) * d, py = y + Math.sin(th) * d * .8;
    c.g.seg(px, py, px + Math.cos(th) * R * .18 * (1 - f), py + Math.sin(th) * R * .18 * (1 - f), 2, i % 2 ? p[2] : p[3]);
  }
}
function flame(g, x, y, s, p, wob = 0){
  const layer = (S, col, lift) => g.poly([[x - S * .62, y - lift], [x - S * .5, y - S * .55 - lift], [x + wob * S * .3, y - S * 1.45 - lift], [x + S * .5, y - S * .55 - lift], [x + S * .62, y - lift], [x + S * .35, y + S * .42 - lift], [x - S * .35, y + S * .42 - lift]], col);
  layer(s + 1.2, p[0], 0); layer(s, p[1], 0); layer(s * .66, p[2], -s * .05); layer(s * .34, p[3], -s * .05);
}
function leaf(g, x, y, len, ang, p, alt){
  g.oval(x, y, len + 1, len * .42 + 1, ang, p[0]);
  g.oval(x, y, len, len * .42, ang, alt || p[1]);
  g.oval(x - Math.sin(ang) * len * .12, y + Math.cos(ang) * len * .12 - len * .05, len * .7, len * .18, ang, p[2]);
  g.seg(x - Math.cos(ang) * len * .8, y - Math.sin(ang) * len * .8, x + Math.cos(ang) * len * .6, y + Math.sin(ang) * len * .6, 1, p[3]);
}
function rock(g, x, y, s, rot, p, seed){
  const pts = [], hi = [];
  for(let i = 0; i < 7; i++){ const t = rot + i * full / 7, q = s * (.72 + .3 * rnd(seed, i)); pts.push([x + Math.cos(t) * q, y + Math.sin(t) * q * .85]); }
  g.poly(pts.map(([px, py]) => [x + (px - x) * 1.18 + .5, y + (py - y) * 1.18 + .5]), p[0]);
  g.poly(pts, p[1]);
  for(const [px, py] of pts.slice(3, 6)) hi.push([x + (px - x) * .55 - s * .12, y + (py - y) * .55 - s * .12]);
  hi.push([x - s * .1, y - s * .1]);
  g.poly(hi, p[2]); g.px(x - s * .35, y - s * .35, p[3], Math.max(1, s * .22));
}
function icicle(g, x, y, len, ang, p){
  const cs = Math.cos(ang), sn = Math.sin(ang), w = len * .28;
  const tri = (L, W, col) => g.poly([[x + cs * L, y + sn * L], [x - cs * L * .6 - sn * W, y - sn * L * .6 + cs * W], [x - cs * L * .75, y - sn * L * .75], [x - cs * L * .6 + sn * W, y - sn * L * .6 - cs * W]], col);
  tri(len + 1.5, w + 1.2, p[0]); tri(len, w, p[2]); tri(len * .7, w * .38, WHITE);
}
function fangs(c, x, y, R, close, col, edge){
  const g = c.g, gap = R * (1.05 - close), tw = R * .34;
  for(let i = -1; i <= 1; i++){
    const tx = x + i * tw * 1.05, ty = y - gap;
    g.poly([[tx - tw * .55 - 1, ty - R * .2], [tx + tw * .55 + 1, ty - R * .2], [tx, ty + R * .46 + 1]], edge);
    g.poly([[tx - tw * .5, ty - R * .2], [tx + tw * .5, ty - R * .2], [tx, ty + R * .42]], col);
    const by = y + gap;
    g.poly([[tx - tw * .55 - 1, by + R * .2], [tx + tw * .55 + 1, by + R * .2], [tx, by - R * .46 - 1]], edge);
    g.poly([[tx - tw * .5, by + R * .2], [tx + tw * .5, by + R * .2], [tx, by - R * .42]], col);
  }
}
function hexagon(g, x, y, R, ry, rot, col){
  const pts = []; for(let i = 0; i < 6; i++){ const t = rot + i * full / 6; pts.push([x + Math.cos(t) * R, y + Math.sin(t) * ry]); }
  g.poly(pts, col); return pts;
}
function crack(c, x, y, R, col, seed, n = 5, prog = 1){
  for(let i = 0; i < n; i++){
    const th = i * full / n + rnd(seed, i) * .8; let px = x, py = y; const pts = [[px, py]];
    for(let j = 1; j <= 3; j++){ const d = R * j / 3 * prog, a = th + (rnd(seed, i * 7 + j) - .5) * .9; pts.push([x + Math.cos(a) * d, y + Math.sin(a) * d * .55]); }
    c.g.path(pts, 2, col);
  }
}
function speedLines(c, x, y, R, ang, col, f, seed, n = 3){
  for(let i = 0; i < n; i++){
    const o = (i - (n - 1) / 2) * R * .32, back = R * (1.2 + rnd(seed, i) * .5), nx = -Math.sin(ang), ny = Math.cos(ang);
    const sx = x - Math.cos(ang) * back + nx * o, sy = y - Math.sin(ang) * back + ny * o, len = R * .7 * (1 - f);
    c.g.seg(sx, sy, sx + Math.cos(ang) * len, sy + Math.sin(ang) * len, 1, col);
  }
}

// ---------------------------------------------------------------------------
// Move renderers. Each receives a context: g painter, a/b body points, aG/bG ground points,
// f progress, fr 20-fps frame counter, r cell radius, ang caster→target angle, p palette.
const FX = {
  // ── 5-cost 3★ ultimates ──
  '공간절단':{
    cast(c){ const {g, aG, f, r, p} = c;
      g.alpha(1 - f, () => { g.ring(aG.x, aG.y, r * (.4 + f * 1.6), r * (.18 + f * .7), 2, p[2]); g.ring(aG.x, aG.y, r * (.2 + f * 1.1), r * (.1 + f * .5), 1, p[3]); });
      for(let i = 0; i < 6; i++){ const th = i * full / 6 + f * 3, d = r * (.5 + f * 1.2); g.seg(aG.x + Math.cos(th) * d * .4, aG.y - r * .4 + Math.sin(th) * d * .25, aG.x + Math.cos(th) * d, aG.y - r * .4 + Math.sin(th) * d * .55, 1, i % 2 ? p[2] : p[3]); } }
  },
  '공간절단 베기':{
    cast(c){ const {g, b, f, r, p} = c, k = Math.min(1, f / .35), L = r * 1.9;
      g.alpha(f < .6 ? 1 : 1 - (f - .6) / .4, () => {
        g.seg(b.x - L * k, b.y - L * .55 * k, b.x + L * k, b.y + L * .55 * k, 2, p[3]); g.seg(b.x - L * k, b.y - L * .55 * k + 1, b.x + L * k, b.y + L * .55 * k + 1, 1, p[2]);
        if(f > .15){ const k2 = Math.min(1, (f - .15) / .35); g.seg(b.x + L * k2, b.y - L * .55 * k2, b.x - L * k2, b.y + L * .55 * k2, 2, p[3]); g.seg(b.x + L * k2, b.y - L * .55 * k2 + 1, b.x - L * k2, b.y + L * .55 * k2 + 1, 1, p[1]); } });
      if(f > .3) shards(c, b.x, b.y, r * .9, p, (f - .3) / .7, c.seed, 7, .3); }
  },
  '시간 정지':{
    cast(c){ const {g, f, r, p} = c, zc = c.zc, R0 = Math.min(c.W, c.H) * .32, hand = f < .25 ? f / .25 * full * 1.5 : full * 1.5;
      if(f < .06) g.flash('#cfefff', .16);
      g.alpha(f < .1 ? f / .1 : f > .9 ? (1 - f) / .1 : 1, () => {
        g.ring(zc.x, zc.y, R0, R0 * .5, 2, p[2]); g.ring(zc.x, zc.y, R0 * .93, R0 * .465, 1, p[1]);
        for(let i = 0; i < 12; i++){ const th = i * full / 12; g.seg(zc.x + Math.cos(th) * R0 * .82, zc.y + Math.sin(th) * R0 * .41, zc.x + Math.cos(th) * R0 * .93, zc.y + Math.sin(th) * R0 * .465, 1, p[3]); }
        g.seg(zc.x, zc.y, zc.x + Math.cos(hand - full / 4) * R0 * .75, zc.y + Math.sin(hand - full / 4) * R0 * .375, 2, p[3]);
        g.seg(zc.x, zc.y, zc.x + Math.cos(hand * .2 - full / 4) * R0 * .5, zc.y + Math.sin(hand * .2 - full / 4) * R0 * .25, 2, p[2]);
        g.disc(zc.x, zc.y, r * .12, r * .08, p[3]); });
      for(let i = 0; i < 18; i++) g.px(rnd(c.seed, i) * c.W, rnd(c.seed, i + 40) * c.H, i % 3 ? p[2] : WHITE, 1); }
  },
  '시간 붕괴':{
    cast(c){ const {g, f, r, p} = c, zc = c.zc, R0 = Math.max(c.W, c.H) * .75;
      if(f < .12) g.flash(WHITE, .5 * (1 - f / .12));
      g.alpha(f < .7 ? 1 : 1 - (f - .7) / .3, () => { crack(c, zc.x, zc.y, R0, p[3], c.seed, 14, Math.min(1, f * 4)); crack(c, zc.x, zc.y, R0 * .6, p[2], c.seed + 9, 9, Math.min(1, f * 4)); });
      if(f > .2) for(let i = 0; i < 26; i++){ const q = (f - .2) / .8, x = rnd(c.seed, i) * c.W, y = rnd(c.seed, i + 60) * c.H + q * q * r * 3; g.alpha(1 - q, () => g.seg(x, y, x + r * .18, y + r * .1, 1, i % 2 ? p[3] : p[2])); } }
  },
  '고스트홀':{
    cast(c){ const {g, f, r, p} = c, zc = c.zc, open = Math.min(1, f / .2), R0 = Math.min(c.W, c.H) * .42 * open;
      g.alpha(f > .9 ? (1 - f) / .1 : 1, () => {
        g.disc(zc.x, zc.y, R0 * .55, R0 * .28, p[0]);
        for(let arm = 0; arm < 4; arm++) for(let i = 0; i < 18; i++){ const q = i / 18, th = arm * full / 4 + q * 5 - f * 9, d = R0 * (1 - q * .9);
          g.px(zc.x + Math.cos(th) * d, zc.y + Math.sin(th) * d * .5, q > .6 ? p[3] : arm % 2 ? p[2] : p[1], q > .5 ? 2 : 1); }
        g.ring(zc.x, zc.y, R0, R0 * .5, 2, p[1]); });
      for(let i = 0; i < 10; i++){ const q = (f * 1.4 + rnd(c.seed, i)) % 1, th = rnd(c.seed, i + 20) * full, d = R0 * 1.3 * (1 - q);
        g.alpha(q, () => g.disc(zc.x + Math.cos(th) * d, zc.y + Math.sin(th) * d * .5, r * .07, r * .07, p[2])); } }
  },
  '고스트홀 흡수':{
    cast(c){ const {g, bG, f, r, p} = c, k = 1 - f;
      g.disc(bG.x, bG.y, r * (.25 + f * .55), r * (.12 + f * .25), p[0]);
      g.alpha(k, () => g.ring(bG.x, bG.y, r * (.9 * k + .1), r * (.45 * k + .05), 2, p[2]));
      for(let i = 0; i < 8; i++){ const th = i * full / 8 + f * 4, d = r * .9 * k; g.px(bG.x + Math.cos(th) * d, bG.y - r * .3 * k + Math.sin(th) * d * .5, i % 2 ? p[3] : p[2], 2); } }
  },
  '승천':{
    cast(c){ const {g, a, aG, f, r, p} = c, w = r * (.5 - f * .3);
      g.alpha(f < .2 ? f / .2 : 1 - (f - .2) / .8, () => { g.rect(aG.x - w / 2, 0, w, aG.y, p[3]); g.rect(aG.x - w / 4, 0, w / 2, aG.y, WHITE); });
      sparkles(c, a.x, a.y - r * f * 2, r * .8, p, c.seed, 6); }
  },
  '광배':{
    cast(c){ const {g, a, aG, f, r, p} = c, R0 = r * (1.1 + Math.min(1, f / .25) * .5), cy = a.y - r * .55;
      if(f < .1) g.flash('#fff6c8', .3);
      g.alpha(f > .8 ? (1 - f) / .2 : 1, () => {
        for(let i = 0; i < 16; i++){ const th = i * full / 16 + f * .8; g.seg(a.x + Math.cos(th) * R0 * .55, cy + Math.sin(th) * R0 * .55, a.x + Math.cos(th) * R0 * 1.25, cy + Math.sin(th) * R0 * 1.25, 1, i % 2 ? p[2] : p[3]); }
        g.ring(a.x, cy, R0, R0, 2, p[2]); g.ring(a.x, cy, R0 * .82, R0 * .82, 1, p[3]);
        g.disc(aG.x, aG.y, r * .7, r * .3, p[3]); });
      sparkles(c, a.x, cy, R0 * 1.2, p, c.seed, 6); }
  },
  '감사의 꽃':{
    cast(c){ const {g, a, aG, f, r, p} = c;
      g.alpha(1 - f, () => { g.ring(aG.x, aG.y, r * (.4 + f * 1.8), r * (.2 + f * .9), 2, p[2]); });
      for(let i = 0; i < 12; i++){ const th = i * full / 12 + f * 2, d = r * (.3 + f * 1.6); leaf(g, a.x + Math.cos(th) * d, a.y - r * .2 + Math.sin(th) * d * .6 - f * r * .4, r * .18, th + f * 5, p, i % 2 ? p[2] : p[3]); } }
  },
  '대폭발':{
    cast(c){ const {g, f, r, p} = c, zc = c.zc, R0 = Math.max(c.W, c.H) * .7 * Math.min(1, f / .5);
      if(f < .15) g.flash('#ffe6a0', .55 * (1 - f / .15));
      g.alpha(1 - f, () => { g.ring(zc.x, zc.y, R0, R0 * .5, 3, p[2]); g.ring(zc.x, zc.y, R0 * .8, R0 * .4, 2, p[3]); }); }
  },
  '대폭발 처치':{
    cast(c){ const {bG, f, r, p} = c; puffs(c, bG.x, bG.y - r * 1.2, r * 1.1, [p[1], p[2], p[3]], f, c.seed, 8, r * .3); shards(c, bG.x, bG.y - r * 1.2, r * 1.2, p, f, c.seed + 3, 8, .5); }
  },
  // ── Trait effects ──
  '풀의 축복':{
    cast(c){
      const {g, a, aG, f, r, p} = c;
      g.alpha(1 - f, () => g.ring(aG.x, aG.y, r * (.3 + f * .5), r * (.12 + f * .2), 2, p[2]));
      for(let i = 0; i < 7; i++){ const q = (f * 1.3 + i / 7) % 1, th = i * full / 7 + f * 7, d = r * (.45 - q * .2);
        leaf(g, a.x + Math.cos(th) * d, aG.y - q * r * 1.3, r * .16, th + q * 4, p, i % 2 ? p[2] : p[3]); }
      if(f > .3) sparkles(c, a.x, a.y - r * .3, r * .6, p, c.seed, 3);
    }
  },
  '싸라기눈':{
    cast(c){
      const {g, f, r, p} = c;
      if(f < .12) g.flash('#dff8ff', .14);
      c.zone.forEach((z, i) => { for(let j = 0; j < 2; j++){
        const t0 = rnd(c.seed, i * 3 + j) * .55, k = (f - t0) / .35; if(k < 0 || k > 1.25) continue;
        const x = z.x + (rnd(c.seed, i * 5 + j + 1) - .5) * r * .8;
        if(k <= 1){ const y = z.y - r * 2.2 * (1 - k); g.seg(x + r * .25, y - r * .5, x, y, 1, p[1]); g.disc(x, y, r * .1, r * .1, p[2]); g.px(x - 1, y - 1, WHITE, 1); }
        else { const q = (k - 1) / .25; for(let s2 = 0; s2 < 4; s2++){ const th = s2 * full / 4 + .4, d = r * .25 * q; g.px(x + Math.cos(th) * d, z.y + Math.sin(th) * d * .5, p[3], 1); } }
      } });
      for(let i = 0; i < 26; i++){ const q = (f * 1.6 + rnd(c.seed, 50 + i)) % 1, x = rnd(c.seed, 70 + i) * c.W + Math.sin(q * 5 + i) * r * .3, y = q * c.H;
        g.alpha(1 - f * .7, () => g.px(x, y, i % 3 ? p[3] : WHITE, 1)); }
    },
    hit(c){ const {bG, f, r, p} = c; shards(c, bG.x, bG.y - r * .2, r * .7, p, f, c.seed, 5, .5); }
  },
  '대지의 힘':{
    cast(c){
      // The field turns earthen (floor tint) while dust puffs rise across the board.
      const {f, r, p} = c;
      c.zone.forEach((z, i) => { if(i % 2) return; const t0 = rnd(c.seed, i) * .35, k = (f - t0) / .6; if(k <= 0 || k >= 1) return;
        puffs(c, z.x + (rnd(c.seed, i + 3) - .5) * r * .6, z.y, r * .55, [p[1], p[2], p[3]], k, c.seed + i, 3, r * .35); });
    },
    hit(c){ const {bG, f, r, p} = c; puffs(c, bG.x, bG.y, r * .6, [p[1], p[2], p[3]], f, c.seed, 4, r * .25); }
  },
  '연쇄 전기':{
    flight(c){
      const {g, a, b, f, r, p} = c, arrive = Math.min(1, f / .3), x = lerp(a.x, b.x, arrive), y = lerp(a.y, b.y, arrive);
      const fade = f < .3 ? 1 : 1 - (f - .3) / .7;
      g.alpha(fade, () => {
        g.bolt(a.x, a.y, x, y, c.seed + Math.floor(c.fr / 2), 1, p[1], WHITE, r * .22);
        if(c.fr % 2) g.bolt(a.x, a.y, x, y, c.seed + 31 + c.fr, 1, p[0], p[2], r * .32);
        g.star(x, y, r * (.22 + (c.fr % 2) * .06), p[2], WHITE, p[0]);
      });
    },
    hit(c){ const {g, b, f, r, p} = c; if(f < .4) g.star(b.x, b.y, r * (.36 - f * .3), p[2], WHITE, p[0]); sparkles(c, b.x, b.y, r * .6, p, c.seed, 4); }
  },
  '후방 침투':{
    cast(c){
      const {g, a, b, aG, bG, f, r, p} = c;
      if(f < .45) puffs(c, aG.x, aG.y, r * .7, [p[0], p[1], p[2]], f / .45, c.seed, 6, r * .3);
      const k = Math.min(1, f / .7), x = lerp(a.x, b.x, k), y = lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * r * 1.4;
      if(f < .7) for(let i = 1; i <= 5; i++){ const kk = Math.max(0, k - i * .05), tx = lerp(a.x, b.x, kk), ty = lerp(a.y, b.y, kk) - Math.sin(kk * Math.PI) * r * 1.4; g.disc(tx, ty, r * (.2 - i * .03), r * (.2 - i * .03), i < 3 ? p[1] : p[0]); }
      if(f >= .6){ const q = (f - .6) / .4; puffs(c, bG.x, bG.y, r * .8, [p[0], p[1], p[3]], q, c.seed + 7, 7, r * .2); g.alpha(1 - q, () => g.ring(bG.x, bG.y, r * (.3 + q * .5), r * (.12 + q * .2), 2, p[2])); }
    }
  },
  // ===== 1 cost: bold and legible =====
  '씨폭탄':{
    area:true,
    flight(c){
      const {g, a, b, f, r} = c, h = Math.max(r * 1.4, Math.min(r * 2.4, c.dist * .5));
      const x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f) - Math.sin(f * Math.PI) * h;
      const tang = Math.atan2(b.y - a.y - Math.PI * h * Math.cos(f * Math.PI), b.x - a.x);
      g.oval(x, y, r * .26 + 1, r * .19 + 1, tang, c.p[0]); g.oval(x, y, r * .26, r * .19, tang, c.p[1]);
      g.oval(x - 1, y - 1, r * .14, r * .09, tang, c.p[2]); g.px(x - r * .1, y - r * .08, c.p[3], 2);
      g.poly([[x - r * .05, y - r * .16], [x - r * .26, y - r * .36], [x + r * .06, y - r * .24]], '#75b04c');
    },
    hit(c){
      const {bG, b, f, r} = c;
      burst(c, b.x, b.y, r * .8, c.p, f, 6);
      for(let i = 0; i < 6; i++){
        const th = i * full / 6 + .3, d = r * (.25 + f * .8);
        const x = b.x + Math.cos(th) * d, y = b.y + Math.sin(th) * d * .55 - Math.sin(Math.PI * f) * r * .35 + f * f * r * .3;
        c.g.oval(x, y, r * .1 + 1, r * .07 + 1, th + f * 4, c.p[0]); c.g.oval(x, y, r * .1, r * .07, th + f * 4, c.p[2]);
      }
      if(f > .3) c.g.alpha(1 - f, () => c.g.ring(bG.x, bG.y, r * (.5 + f * .6), r * (.28 + f * .3), 1, c.p[2]));
    }
  },
  '핥기':{
    hit(c){
      const {g, b, f, r, p} = c, ext = f < .45 ? f / .45 : 1 - (f - .45) / .55 * .8;
      const top = b.y - r * 1.25, len = r * 1.3 * ext, w = r * .32;
      g.oval(b.x, top + len / 2, w + 1.2, len / 2 + 1.2, 0, p[0]);
      g.oval(b.x, top + len / 2, w, len / 2, 0, p[1]);
      g.oval(b.x - w * .2, top + len / 2, w * .5, len / 2 * .85, 0, p[2]);
      g.seg(b.x, top + len * .15, b.x, top + len * .85, 1, p[0]);
      if(f > .4) for(let i = 0; i < 3; i++){ const k = (f - .4) / .6; g.disc(b.x + (i - 1) * r * .3, top + len + k * r * .6 + i * 2, 1.5, 2, p[3]); }
      if(f > .35 && f < .75) g.star(b.x + r * .45, b.y - r * .3, r * .22, p[2], WHITE, p[0]);
    }
  },
  '번개엄니':{
    hit(c){
      const {g, b, f, r, p} = c, close = Math.min(1, f / .32);
      fangs(c, b.x, b.y, r * .85, close, WHITE, p[0]);
      if(f > .3){
        const k = (f - .3) / .7;
        for(let i = 0; i < 4; i++){ const th = i * full / 4 + Math.PI / 4 + c.fr * .2, d0 = r * (.3 + k * .4), d1 = d0 + r * .55 * (1 - k * .5);
          g.bolt(b.x + Math.cos(th) * d0, b.y + Math.sin(th) * d0, b.x + Math.cos(th) * d1, b.y + Math.sin(th) * d1, c.seed + c.fr + i, 1, p[1], p[3], r * .1); }
        if(k < .4) g.star(b.x, b.y, r * .45, p[2], WHITE, p[0]);
      }
    }
  },
  '할퀴기':{
    hit(c){
      const {g, b, f, r, p} = c;
      for(let i = 0; i < 3; i++){
        const k = clamp((f - i * .07) / .32), o = (i - 1) * r * .32;
        const x0 = b.x + r * .7 + o, y0 = b.y - r * .75, x1 = b.x - r * .55 + o, y1 = b.y + r * .65;
        if(f < .8) streak(g, lineAt(x0, y0, x1, y1, r * .12), 0, k, r * .13, p[2], WHITE, p[0]);
        else g.alpha((1 - f) / .2, () => streak(g, lineAt(x0, y0, x1, y1, r * .12), 0, 1, r * .13, p[2], WHITE, p[0]));
      }
    }
  },
  '염동력':{
    flight(c){
      const {g, a, b, f, r, p} = c, x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f);
      for(let i = 1; i <= 2; i++){ const k = Math.max(0, f - i * .09); g.ring(lerp(a.x, b.x, k), lerp(a.y, b.y, k), r * (.26 - i * .05), r * (.26 - i * .05), 1, p[2]); }
      const pulse = r * (.24 + .05 * ((c.fr % 4) < 2 ? 1 : 0));
      g.orb(x, y, r * .2, p); g.ring(x, y, pulse + 2, pulse + 2, 1, p[3]);
    },
    hit(c){
      const {g, b, f, r, p} = c;
      for(let i = 0; i < 3; i++){ const k = clamp(f * 1.3 - i * .15); if(k <= 0 || k >= 1) continue; const s = r * (.25 + k * .9); g.ring(b.x, b.y, s, s * .85, 2, i % 2 ? WHITE : p[2]); }
      if(f < .3) g.disc(b.x, b.y, r * .3, r * .3, p[3]);
    }
  },
  '프리즈드라이':{
    hit(c){
      const {g, b, f, r, p} = c;
      if(f < .35){ const k = f / .35; for(let i = 0; i < 6; i++){ const th = i * full / 6, d = r * (1.4 - k * 1.1); icicle(g, b.x + Math.cos(th) * d, b.y + Math.sin(th) * d * .8, r * .22, th + Math.PI, p); } return; }
      if(f < .78){
        hexagon(g, b.x, b.y, r * .72 + 1.5, r * .82 + 1.5, Math.PI / 6, p[0]);
        hexagon(g, b.x, b.y, r * .72, r * .82, Math.PI / 6, p[2]);
        hexagon(g, b.x - r * .1, b.y - r * .12, r * .42, r * .48, Math.PI / 6, p[3]);
        g.seg(b.x - r * .3, b.y - r * .5, b.x - r * .5, b.y - r * .1, 1, WHITE);
        sparkles(c, b.x, b.y, r, p, c.seed, 3);
        return;
      }
      shards(c, b.x, b.y, r * 1.2, p, (f - .78) / .22, c.seed, 8, .3);
    }
  },
  '파워휩':{
    hit(c){
      const {g, a, b, f, r, p} = c, k = Math.min(1, f * 2.6), d = c.dist || 1, nx = -(b.y - a.y) / d, ny = (b.x - a.x) / d;
      const pts = []; for(let i = 0; i <= 18; i++){ const t = i / 18 * k, o = Math.sin(t * 9 + f * 6) * r * .22 * (1 - t * .5); pts.push([lerp(a.x, b.x, t) + nx * o, lerp(a.y, b.y, t) + ny * o]); }
      if(f < .85){ g.path(pts, 4, p[0]); g.path(pts, 2, p[1]); g.path(pts, 1, p[2]); }
      if(f > .35){ const q = (f - .35) / .65; g.star(b.x, b.y - r * .1, r * (.5 - .2 * q), p[2], WHITE, p[0]); speedLines(c, b.x, b.y - r * .4, r * .7, -Math.PI / 2, p[3], q, c.seed); }
    }
  },
  '스톤샤워':{
    flight(c){
      const {g, f, r, p} = c;
      c.zoneB.forEach((z, i) => { const k = clamp(f * 1.15 - i * .07); rock(g, z.x + (rnd(c.seed, i) - .5) * r * .3, z.y - r * 3.2 * (1 - k), r * .3, f * 3 + i, p, c.seed + i); });
    },
    hit(c){
      const {bG, b, f, r, p} = c;
      puffs(c, bG.x, bG.y - r * .1, r * .9, [p[0], p[2], p[3]], f, c.seed, 6, r * .3);
      for(let i = 0; i < 3; i++){ const th = -Math.PI / 2 + (i - 1) * .9, k = f; rock(c.g, b.x + Math.cos(th) * r * .8 * k, b.y + r * .2 - Math.sin(Math.PI * k) * r * .6, r * .13, k * 6 + i, p, c.seed + i); }
    }
  },
  '아이언헤드':{
    flight(c){
      const {g, a, b, f, r, p} = c, x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f) - Math.sin(f * Math.PI) * r * .4, s = r * .22, t = f * 9, pts = [];
      for(let i = 0; i < 4; i++){ const th = t + i * full / 4; pts.push([x + Math.cos(th) * s, y + Math.sin(th) * s]); }
      g.poly(pts.map(([px, py]) => [px + 1, py + 1]), p[0]); g.poly(pts, p[1]); g.seg(pts[0][0], pts[0][1], pts[1][0], pts[1][1], 1, WHITE);
      for(let i = 1; i <= 2; i++){ const k = Math.max(0, f - i * .07); g.px(lerp(a.x, b.x, k), lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * r * .4, p[2], 2); }
    },
    cast(c){
      const {g, a, f, r, p} = c, sweep = (f * 1.6 - .3) * r * 2;
      g.ring(a.x, a.y, r * .6, r * .66, 2, p[0]); g.ring(a.x, a.y, r * .6, r * .66, 1, p[2], -2.4, -.6);
      if(sweep > -r * .5 && sweep < r * .5){ g.seg(a.x + sweep - r * .25, a.y - r * .45, a.x + sweep + r * .25, a.y + r * .45, 3, p[2]); g.seg(a.x + sweep - r * .22, a.y - r * .4, a.x + sweep + r * .22, a.y + r * .4, 1, WHITE); }
      if(f > .5) g.star(a.x + r * .4, a.y - r * .5, r * .2, WHITE, WHITE, p[1]);
    },
    hit(c){
      const {g, b, f, r, p} = c, s = r * (f < .2 ? .7 + f * 1.5 : 1 - f * .5);
      for(let i = 0; i < 8; i++){ const th = i * full / 8 + Math.PI / 8, L = s * (i % 2 ? .6 : 1.05); g.seg(b.x, b.y, b.x + Math.cos(th) * L, b.y + Math.sin(th) * L * .85, i % 2 ? 2 : 4, p[0]); g.seg(b.x, b.y, b.x + Math.cos(th) * L * .85, b.y + Math.sin(th) * L * .72, i % 2 ? 1 : 2, i % 2 ? p[2] : WHITE); }
      g.disc(b.x, b.y, s * .3, s * .28, WHITE);
      if(f > .25) shards(c, b.x, b.y, r, p, (f - .25) / .75, c.seed, 5, .7);
    }
  },
  '파도타기':{
    // A wave front perpendicular to the cast direction rolls outward through the 3-cell cone,
    // widening with the cone; foam leads in the direction of travel.
    cast(c){
      const {g, a, f, r, p, ang} = c, ux = Math.cos(ang), uy = Math.sin(ang), px = -uy, py = ux;
      const reach = Math.max(r * 2, ...c.zoneB.map(q => (q.x - a.x) * ux + (q.y - a.y) * uy)) + r * .3;
      const cross = Math.max(r, ...c.zoneB.map(q => Math.abs((q.x - a.x) * px + (q.y - a.y) * py))) + r * .6;
      const d = r * .4 + (reach - r * .4) * Math.min(1, f * 1.15), half = Math.min(cross, d * 1.1 + r * .4), n = Math.max(8, Math.round(half / 1.6));
      const fade = f > .8 ? (1 - f) / .2 : 1, thick = r * (.55 + .25 * Math.sin(f * Math.PI));
      const front = [], back = [];
      for(let i = -n; i <= n; i++){
        const q = i / n, taper = Math.pow(1 - q * q, .55), o = q * half, wob = Math.sin(q * 6 + c.fr * .8) * r * .08;
        const fx = a.x + ux * (d + wob) + px * o, fy = a.y + uy * (d + wob) + py * o, lift = r * .28 * taper;
        front.push([fx, fy - lift]); back.push([fx - ux * thick * taper, fy - uy * thick * taper]);
      }
      g.alpha(fade, () => {
        g.poly([...front, ...back.slice().reverse()].map(([x, y]) => [x, y + 2]), p[0]);
        g.poly([...front, ...back.slice().reverse()], p[1]);
        g.poly(front.map(([x, y], i) => [lerp(x, back[i][0], .35), lerp(y, back[i][1], .35)]).concat(front.slice().reverse()), p[2]);
        front.forEach(([x, y], i) => { if((i + c.fr) % 3) g.px(x, y, WHITE, 2); else g.px(x + ux * 2, y + uy * 2, p[3], 2); });
        for(let i = 0; i < 6; i++){ const q = rnd(c.seed, i) * 2 - 1, back2 = thick * (1 + rnd(c.seed, i + 6)); if((c.fr + i) % 2) g.px(a.x + ux * (d - back2) + px * q * half * .8, a.y + uy * (d - back2) + py * q * half * .8, p[3], 2); }
      });
    },
    hit(c){
      const {g, b, f, r, p} = c;
      for(let i = 0; i < 6; i++){ const th = -Math.PI / 2 + (i - 2.5) * .45, d = r * f * (.7 + rnd(c.seed, i) * .4);
        const x = b.x + Math.cos(th) * d, y = b.y + Math.sin(th) * d + f * f * r * .9;
        g.disc(x, y, r * .09 + 1, r * .12 + 1, p[0]); g.disc(x, y, r * .09, r * .12, p[2]); g.px(x - 1, y - 1, WHITE); }
      if(f < .4) g.ring(b.x, b.y + r * .3, r * (.3 + f), r * (.15 + f * .5), 2, p[3]);
    }
  },

  // ===== 2 cost: + trail / secondary particles =====
  '두번차기':{
    hit(c){
      const {g, b, f, r, p, ang} = c;
      [[0, -.25, -.2], [.45, .25, .15]].forEach(([t0, ox, oy], i) => {
        const k = (f - t0) / .45; if(k < 0 || k > 1.2) return;
        const x = b.x + ox * r, y = b.y + oy * r;
        if(k < .3) speedLines(c, x, y, r * .8, ang, p[3], k / .3, c.seed + i, 3);
        if(k > .15) { const s = r * (k < .4 ? .55 : .55 - (k - .4) * .4); g.star(x, y, s, p[2], WHITE, p[0]); g.ring(x, y, r * (.3 + k * .4), r * (.25 + k * .3), 1, p[3]); }
      });
    }
  },
  '바크아웃':{
    cast(c){
      const {g, a, f, r, p, ang} = c, reach = Math.max(r * 2, ...c.zoneB.map(q => Math.hypot(q.x - a.x, q.y - a.y))) + r * .3;
      for(let i = 0; i < 3; i++){ const k = clamp(f * 1.35 - i * .17); if(k <= 0 || k >= 1) continue;
        const R = r * .6 + (reach - r * .6) * k, jit = (c.fr % 2) * .6;
        g.ring(a.x, a.y, R + 1.5, R * .85 + 1.5, 4, p[0], ang - .75, ang + .75);
        g.ring(a.x, a.y, R + jit, R * .85 + jit, 2, i === 1 ? p[3] : p[2], ang - .7, ang + .7); }
    },
    hit(c){ const {g, b, f, r, p} = c; g.ring(b.x, b.y, r * (.3 + f * .5), r * (.25 + f * .4), 2, p[2]); if(f < .4) g.star(b.x, b.y, r * .3, p[1], p[3], p[0]); }
  },
  '병상첨병':{
    hit(c){
      const {g, b, f, r, p} = c, open = f < .25 ? f / .25 : f > .8 ? (1 - f) / .2 : 1, w = r * .75, h = r * .42 * open, y = b.y - r * .15;
      const lid = s => { const pts = []; for(let i = 0; i <= 10; i++){ const t = i / 10; pts.push([b.x - w * s + 2 * w * s * t, y - Math.sin(Math.PI * t) * h * s]); } for(let i = 10; i >= 0; i--){ const t = i / 10; pts.push([b.x - w * s + 2 * w * s * t, y + Math.sin(Math.PI * t) * h * s]); } return pts; };
      g.poly(lid(1.12), p[0]);
      if(h > 1){ g.poly(lid(1), '#f4ecff'); g.disc(b.x, y, h * .8, h * .85, p[1]); g.disc(b.x, y, h * .4, h * .55, '#2a0f30'); g.px(b.x - h * .3, y - h * .3, WHITE, 2); }
      for(let i = 0; i < 3; i++){ const th = f * 5 + i * full / 3; flame(g, b.x + Math.cos(th) * r * .9, b.y + Math.sin(th) * r * .45 + r * .2, r * .16, p, Math.sin(c.fr + i)); }
    }
  },
  '용의파동':{
    hit(c){
      const {g, a, b, f, r, p} = c, n = Math.max(3, Math.round(c.dist / (r * .45)));
      for(let i = 0; i <= n; i++){
        const k = ((i / n) + f * 1.2) % 1, x = lerp(a.x, b.x, k), y = lerp(a.y, b.y, k) - Math.sin(Math.PI * k) * r * .2, s = r * (.14 + .2 * k) * (1 + .2 * Math.sin(c.fr + i));
        g.disc(x, y, s + 1, s + 1, p[0]); g.disc(x, y, s, s, i % 2 ? p[1] : p[2]); g.px(x, y, p[3], Math.max(1, s * .5));
        const sp = Math.sin(k * 14 - f * 10) * r * .3; g.px(x - Math.sin(c.ang) * sp, y + Math.cos(c.ang) * sp, p[3], 2);
      }
      if(f > .3) burst(c, b.x, b.y, r * .8, p, (f - .3) / .7, 6);
    }
  },
  '화염방사':{
    hit(c){
      const {g, a, b, f, r, p} = c, n = Math.max(4, Math.min(12, Math.round(c.dist / (r * .35))));
      for(let i = n; i >= 0; i--){
        const k = ((i / n) + f * 1.5) % 1, x = lerp(a.x, b.x, k), y = lerp(a.y, b.y, k), s = r * (.12 + .32 * k);
        const pal = k < .25 ? [p[1], p[2], p[3], WHITE] : k > .8 ? [p[0], p[0], p[1], p[2]] : p;
        flame(g, x, y + s * .4, s, pal, Math.sin(c.fr * 1.3 + i));
      }
      if(f > .2) for(let i = 0; i < 3; i++){ const q = (f * 2 + i / 3) % 1; flame(g, b.x + (i - 1) * r * .4, b.y + r * .2 - q * r * .5, r * .22 * (1 - q), p, 0); }
    }
  },
  '스파크':{
    hit(c){
      const {g, b, f, r, p} = c, s = r * (.3 + ((c.fr % 3) * .05));
      for(let i = 0; i < 5; i++){ const th = i * full / 5 + c.fr * .5, L = r * (.7 + rnd(c.seed + c.fr, i) * .4); g.bolt(b.x, b.y, b.x + Math.cos(th) * L, b.y + Math.sin(th) * L * .8, c.seed + c.fr * 7 + i, 1, p[1], p[3], r * .14); }
      g.orb(b.x, b.y, s, p);
      sparkles(c, b.x, b.y, r, p, c.seed, 3);
    }
  },
  '독찌르기':{
    hit(c){
      const {g, b, f, r, p, ang} = c, k = Math.min(1, f / .25), L = r * 1.5, back = r * (1.8 - k * .9);
      const tx = b.x - Math.cos(ang) * (back - L), ty = b.y - Math.sin(ang) * (back - L), sx = b.x - Math.cos(ang) * back, sy = b.y - Math.sin(ang) * back;
      if(f < .55){ g.seg(sx, sy, tx, ty, 4, p[0]); g.seg(sx, sy, tx, ty, 2, p[2]); icicle(g, tx, ty, r * .3, ang, [p[0], p[1], p[2], p[3]]); }
      if(f > .2) for(let i = 0; i < 5; i++){ const q = clamp((f - .2) * 1.4 - i * .08); if(q <= 0 || q >= 1) continue; const x = b.x + (rnd(c.seed, i) - .5) * r, y = b.y - q * r * .9, s = r * .1 * (1 + q); g.ring(x, y, s, s, 1, p[2]); g.px(x - s * .4, y - s * .4, WHITE); }
      if(f > .2 && f < .5) g.star(b.x, b.y, r * .35, p[2], WHITE, p[0]);
    }
  },
  '독가스':{
    cast(c){ const {a, f, r, p} = c; puffs(c, a.x, a.y + r * .2, r * 1.3, [p[0], p[1], p[2]], f, c.seed, 7, r * .4); },
    hit(c){ const {g, b, f, r, p} = c; for(let i = 0; i < 2; i++){ const q = (f + i * .5) % 1, x = b.x + (i ? .3 : -.3) * r; g.ring(x, b.y - q * r * .7, r * .12, r * .12, 1, p[2]); } }
  },
  '아쿠아제트':{
    flight(c){
      const {g, a, b, f, r, p} = c, k0 = Math.max(0, f - .55), hx = lerp(a.x, b.x, f), hy = lerp(a.y, b.y, f), tx = lerp(a.x, b.x, k0), ty = lerp(a.y, b.y, k0);
      streak(g, lineAt(tx, ty, hx, hy), 0, 1, r * .2, p[1], p[2], p[0]);
      g.seg(tx, ty, hx, hy, 1, WHITE);
      for(let i = 0; i < 4; i++){ const q = rnd(c.seed + c.fr, i), x = lerp(tx, hx, q), y = lerp(ty, hy, q); g.px(x + (rnd(c.seed, i + c.fr) - .5) * r * .5, y + (rnd(c.seed, i + 3 + c.fr) - .5) * r * .4, p[3], 2); }
      g.disc(hx, hy, r * .17, r * .2, p[2]); g.px(hx - 1, hy - 2, WHITE, 2);
    },
    hit(c){ FX['파도타기'].hit(c); }
  },
  '눈사태':{
    hit(c){
      const {g, b, f, r, p, ang} = c;
      for(let i = 0; i < 4; i++){ const k = clamp(f * 1.6 - i * .14); if(k <= 0) continue;
        const x = b.x + (i - 1.5) * r * .32, y = b.y - r * 2.6 * (1 - Math.min(1, k * 1.3)), s = r * (.32 - i * .03);
        if(k < .77){ g.disc(x, y, s + 1, s * .85 + 1, p[0]); g.disc(x, y, s, s * .85, p[3]); g.disc(x + s * .2, y + s * .2, s * .5, s * .4, p[2]); }
      }
      if(f > .45){ const q = (f - .45) / .55; puffs(c, b.x, b.y + r * .1, r, [p[2], WHITE], q, c.seed, 7, r * .2); speedLines(c, b.x, b.y, r, ang, p[2], q, c.seed, 3); }
    }
  },

  // ===== 3 cost: area, wind-up, ground marks =====
  '도깨비불':{
    cast(c){
      const {g, a, f, r, p} = c, R = r * 2.1;
      for(let i = 0; i < 4; i++){ const th = f * full * 1.4 + i * full / 4, x = a.x + Math.cos(th) * R * Math.min(1, f * 3), y = a.y + Math.sin(th) * R * .5 * Math.min(1, f * 3);
        for(let t = 1; t <= 3; t++){ const tt = th - t * .18; g.px(a.x + Math.cos(tt) * R * Math.min(1, f * 3), a.y + Math.sin(tt) * R * .5 * Math.min(1, f * 3) - t, p[2 - (t > 1 ? 1 : 0)], 3 - t * .6); }
        flame(g, x, y, r * .3, p, Math.sin(c.fr * .9 + i)); }
    },
    hit(c){ const {g, b, f, r, p} = c; for(let i = 0; i < 3; i++){ const q = (f * 1.4 + i * .3) % 1; flame(g, b.x + (i - 1) * r * .35, b.y + r * .1 - q * r * .6, r * .24 * (1 - q * .6), p, Math.sin(c.fr + i)); } }
  },
  '솔라빔':{
    cast(c){ const {g, a, f, r, p} = c; converge(c, a.x, a.y, r * 2, p, f, c.seed, 10); const s = r * .32 * f; g.disc(a.x, a.y, s + 1, s + 1, p[2]); g.disc(a.x, a.y, s * .6, s * .6, WHITE); },
    flight(c){
      const {g, a, b, f, r, p} = c, hx = lerp(a.x, b.x, f), hy = lerp(a.y, b.y, f), tk = Math.max(0, f - .85) / .15, tx = lerp(a.x, hx, tk), ty = lerp(a.y, hy, tk);
      const w = r * (.36 + .06 * (c.fr % 2));
      streak(g, lineAt(tx, ty, hx + Math.cos(c.ang) * r * .3, hy + Math.sin(c.ang) * r * .3), 0, 1, w, p[2], p[3], p[1]);
      g.seg(tx, ty, hx, hy, 2, WHITE);
      for(let i = 0; i < 3; i++){ const q = (f * 2 + i / 3) % 1, x = lerp(tx, hx, q), y = lerp(ty, hy, q); g.ring(x, y, w * .7, w * 1.1, 1, p[3], c.ang + Math.PI / 2 - .9, c.ang + Math.PI / 2 + .9); }
      g.disc(a.x, a.y, r * .3, r * .3, p[3]);
    },
    hit(c){ const {b, f, r, p} = c; burst(c, b.x, b.y, r * 1.1, p, f, 10); sparkles(c, b.x, b.y, r, p, c.seed, 3); }
  },
  '깜짝베기':{
    area:true,
    hit(c){
      const {g, a, b, f, r, p, ang} = c, cx = b.x - Math.cos(ang) * r * .9, cy = b.y - Math.sin(ang) * r * .9, k = Math.min(1, f / .3);
      const draw = (R, w, sh) => streak(g, arcAt(cx, cy, R, R * .8, ang - 1.25 + sh, ang + 1.25 + sh), 0, k, w, p[2], WHITE, p[0]);
      if(f < .75){ draw(r * 1.35, r * .2, 0); if(f > .12) g.alpha(.5, () => draw(r * 1.05, r * .12, .25)); }
      else g.alpha((1 - f) / .25, () => draw(r * 1.35, r * .2, 0));
      if(f > .2 && f < .55) g.star(b.x, b.y - r * .1, r * .4, p[3], WHITE, p[0]);
    }
  },
  '플레어드라이브':{
    area:true,
    cast(c){ const {g, a, f, r, p} = c; for(let i = 0; i < 5; i++){ const th = i * full / 5 + f * 3, q = (f * 2 + i / 5) % 1; flame(g, a.x + Math.cos(th) * r * .55, a.y + r * .35 - q * r * .5, r * .26 * (1 - q * .5), p, Math.sin(c.fr + i)); } },
    hit(c){
      const {g, b, bG, f, r, p} = c, R = r * 1.5;
      if(f < .55){ const k = f / .55, s = R * (.35 + .7 * k); g.disc(b.x, b.y, s + 1.5, s * .85 + 1.5, p[0]); g.disc(b.x, b.y, s, s * .85, p[1]); g.disc(b.x, b.y - s * .05, s * .72, s * .62, p[2]); g.disc(b.x, b.y - s * .1, s * .42 * (1 - k * .5), s * .36 * (1 - k * .5), k < .3 ? WHITE : p[3]); }
      else puffs(c, b.x, b.y - r * .2, R, ['#3a2a2a', '#6a5050', '#8a7070'], (f - .55) / .45, c.seed, 8, r * .5);
      g.alpha(1 - f, () => g.ring(bG.x, bG.y, R * (.4 + f * .9), R * (.22 + f * .45), 2, p[2]));
      shards(c, b.x, b.y, R, p, f, c.seed, 8, .8);
    }
  },
  '에어슬래시':{
    flight(c){
      const {g, a, b, f, r, p, ang} = c;
      for(let i = 2; i >= 0; i--){ const k = Math.max(0, f - i * .08), x = lerp(a.x, b.x, k), y = lerp(a.y, b.y, k), R = r * .55;
        const spin = ang + Math.sin(f * 6) * .2;
        const draw = () => streak(g, arcAt(x - Math.cos(spin) * R * .6, y - Math.sin(spin) * R * .6, R, R, spin - 1.1, spin + 1.1), 0, 1, r * .13, p[2], WHITE, p[0]);
        if(i) g.alpha(.5 - i * .15, draw); else draw(); }
    },
    hit(c){
      const {g, b, f, r, p} = c, k = Math.min(1, f / .25);
      if(f < .8){ streak(g, lineAt(b.x - r * .7, b.y - r * .6, b.x + r * .7, b.y + r * .6), 0, k, r * .12, p[2], WHITE, p[0]); streak(g, lineAt(b.x + r * .7, b.y - r * .6, b.x - r * .7, b.y + r * .6), 0, clamp(k * 1.3 - .3), r * .12, p[2], WHITE, p[0]); }
      if(f > .2) puffs(c, b.x, b.y, r * .8, [p[1], p[2]], (f - .2) / .8, c.seed, 5);
    }
  },
  '지진':{
    cast(c){
      const {g, f, r, p} = c, aG = c.zc, ice = palettes.frost;
      crack(c, aG.x, aG.y, r * 2.4, p[0], c.seed, 7, Math.min(1, f * 2.2));
      c.zone.forEach((z, i) => { const d = Math.hypot(z.x - aG.x, z.y - aG.y) / (r * 2.4), k = clamp((f - .15 - d * .25) / .35); if(k <= 0) return;
        const up = k < .6 ? k / .6 : 1 - (k - .6) / .4 * .6, h = r * .9 * up, w = r * .25;
        g.poly([[z.x - w - 1, z.y + 1], [z.x, z.y - h - 1.5], [z.x + w + 1, z.y + 1]], ice[0]);
        g.poly([[z.x - w, z.y], [z.x, z.y - h], [z.x + w, z.y]], ice[2]);
        g.poly([[z.x - w * .3, z.y], [z.x, z.y - h * .9], [z.x + w * .15, z.y]], WHITE);
        if(k < .4) puffs(c, z.x, z.y, r * .5, [p[1], p[2]], k / .4, c.seed + i, 3); });
    },
    hit(c){ const {bG, f, r, p} = c; puffs(c, bG.x, bG.y, r * .7, [p[1], p[2], p[3]], f, c.seed, 4, r * .3); }
  },
  '코멧펀치':{
    hit(c){
      const {g, b, f, r, p, ang} = c;
      for(let i = 0; i < 4; i++){ const t0 = i * .17, k = (f - t0) / .3; if(k < 0 || k > 1) continue;
        const x = b.x + (rnd(c.seed, i) - .5) * r * .8, y = b.y + (rnd(c.seed, i + 4) - .5) * r * .6;
        if(k < .35){ const q = k / .35, sx = x - Math.cos(ang) * r * 1.2 * (1 - q), sy = y - Math.sin(ang) * r * 1.2 * (1 - q); g.seg(sx - Math.cos(ang) * r * .6, sy - Math.sin(ang) * r * .6, sx, sy, 2, p[2]); g.disc(sx, sy, r * .14, r * .14, WHITE); }
        else { const q = (k - .35) / .65; g.star(x, y, r * (.45 - q * .2), p[2], WHITE, p[0]); g.ring(x, y, r * (.2 + q * .4), r * (.18 + q * .3), 1, p[3]); }
      }
    }
  },
  '더스트슈트':{
    area:true,
    flight(c){
      const {g, a, b, f, r, p} = c, h = Math.min(r * 1.6, c.dist * .32), x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f) - Math.sin(f * Math.PI) * h, wob = Math.sin(c.fr * 1.2) * .15;
      g.disc(x, y, r * (.28 + wob * .3) + 1, r * (.24 - wob * .3) + 1, p[0]); g.disc(x, y, r * (.28 + wob * .3), r * (.24 - wob * .3), p[1]);
      g.disc(x - r * .08, y - r * .07, r * .1, r * .08, p[2]); g.ring(x + r * .1, y + r * .05, r * .06, r * .06, 1, p[3]);
      for(let i = 1; i <= 3; i++){ const k = Math.max(0, f - i * .06); g.px(lerp(a.x, b.x, k), lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * h + i * 2, p[1], 3 - i * .6); }
    },
    hit(c){
      const {g, bG, b, f, r, p} = c, R = r * 1.5 * Math.min(1, f * 3);
      g.disc(bG.x, bG.y, R + 1, R * .45 + 1, p[0]); g.disc(bG.x, bG.y, R, R * .45, p[1]); g.disc(bG.x - R * .2, bG.y - R * .06, R * .5, R * .18, p[2]);
      for(let i = 0; i < 6; i++){ const th = -Math.PI / 2 + (i - 2.5) * .5, d = r * f * 1.1; g.disc(b.x + Math.cos(th) * d, b.y + Math.sin(th) * d + f * f * r, 2, 2.5, p[1]); }
      for(let i = 0; i < 3; i++){ const q = (f * 2 + i / 3) % 1; g.ring(bG.x + (i - 1) * R * .5, bG.y - q * r * .3, r * .08 * (1 + q), r * .08 * (1 + q), 1, p[3]); }
    }
  },
  '충전':{
    cast(c){ const {g, a, f, r, p} = c; for(let i = 0; i < 2; i++){ const th = f * 8 + i * Math.PI; g.ring(a.x, a.y, r * .7, r * .4, 2, p[2], th, th + 1.8); g.ring(a.x, a.y, r * .7, r * .4, 1, WHITE, th + .3, th + 1.4); } sparkles(c, a.x, a.y, r * .8, p, c.seed, 2); },
    hit(c){
      const {g, a, b, f, r, p} = c;
      if(f < .7){ g.bolt(a.x, a.y, b.x, b.y, c.seed + c.fr * 3, 2, p[1], WHITE, r * .25); g.bolt(a.x, a.y, b.x, b.y, c.seed + c.fr * 5 + 50, 1, p[2], p[3], r * .35); }
      g.orb(b.x, b.y, r * (.25 + .05 * (c.fr % 2)), p);
      sparkles(c, b.x, b.y, r, p, c.seed, 3);
    }
  },
  '날따름':{
    cast(c){
      const {g, aG, a, f, r, p} = c;
      for(let i = 0; i < 3; i++){ const k = clamp(f * 1.4 - i * .2); if(k <= 0 || k >= 1) continue; const R = r * (.4 + 2 * k); g.ring(aG.x, aG.y, R + 1, R * .5 + 1, 3, p[0]); g.ring(aG.x, aG.y, R, R * .5, 1, k < .5 ? p[3] : p[2]); }
      if((c.fr % 4) < 3){ const y = a.y - r * 1.15; g.rect(a.x - 1.5, y - r * .4, 4, r * .3, p[0]); g.rect(a.x - .5, y - r * .38, 2, r * .26, p[3]); g.rect(a.x - 1.5, y - r * .02, 4, 4, p[0]); g.rect(a.x - .5, y, 2, 2, p[3]); }
    },
    hit(c){ const {g, b, f, r, p} = c; for(let i = 0; i < 3; i++){ const th = i * full / 3 + c.fr; g.bolt(b.x, b.y, b.x + Math.cos(th) * r * .6, b.y + Math.sin(th) * r * .5, c.seed + c.fr + i, 1, p[1], p[3], r * .1); } }
  },

  // ===== 4 cost: layered, bigger, local flashes =====
  '메탈버스트':{
    cast(c){
      const {g, a, f, r, p} = c, R = r * (.8 + .1 * Math.min(1, f * 4));
      g.alpha(.5, () => hexagon(g, a.x, a.y, R, R * 1.05, 0, p[2]));
      const pts = []; for(let i = 0; i < 6; i++){ const t = i * full / 6; pts.push([a.x + Math.cos(t) * R, a.y + Math.sin(t) * R * 1.05]); } pts.push(pts[0]);
      g.path(pts, 3, p[0]); g.path(pts, 1, WHITE);
      const sw = ((f * 2) % 1) * R * 2 - R; g.seg(a.x + sw - r * .2, a.y - R * .8, a.x + sw + r * .2, a.y + R * .8, 2, WHITE);
      sparkles(c, a.x, a.y, R, p, c.seed, 3);
    },
    hit(c){
      const {g, b, f, r, p} = c;
      if(f < .18) g.disc(b.x, b.y, r * (.6 + f * 2), r * (.55 + f * 1.8), WHITE);
      for(let i = 0; i < 10; i++){ const th = i * full / 10 + rnd(c.seed, i) * .3, d = r * (.2 + f * 1.6), s = r * .18 * (1 - f * .5), a = th + f * 8;
        const x = b.x + Math.cos(th) * d, y = b.y + Math.sin(th) * d * .8;
        g.poly([[x + Math.cos(a) * s * 1.4, y + Math.sin(a) * s * 1.4], [x + Math.cos(a + 2.4) * s * .6, y + Math.sin(a + 2.4) * s * .6], [x + Math.cos(a + Math.PI) * s, y + Math.sin(a + Math.PI) * s], [x + Math.cos(a - 2.4) * s * .6, y + Math.sin(a - 2.4) * s * .6]], i % 3 ? p[1] : WHITE); }
      g.ring(b.x, b.y, r * (.4 + f * 1.1), r * (.35 + f * .9), 2, p[2]);
      if(f < .45) g.star(b.x, b.y, r * .6, p[2], WHITE, p[0]);
    }
  },
  '다크홀':{
    flight(c){ const {g, a, b, f, r, p} = c, x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f); g.disc(x, y, r * .3, r * .3, p[1]); g.disc(x, y, r * .2, r * .2, '#0a0812'); g.ring(x, y, r * .34, r * .34, 1, p[3], c.fr * .5, c.fr * .5 + 3); },
    hit(c){
      const {g, b, bG, f, r, p} = c, grow = f < .2 ? f / .2 : f > .8 ? (1 - f) / .2 : 1, R = r * .75 * grow;
      g.alpha(.6, () => g.disc(bG.x, bG.y, r * 1.1 * grow, r * .4 * grow, '#0a0812'));
      for(let i = 0; i < 12; i++){ const th = i * full / 12 + f * 6, d = r * 1.6 * ((1 - ((f * 2 + i / 12) % 1))); g.px(b.x + Math.cos(th) * d, b.y + Math.sin(th) * d * .8, i % 2 ? p[2] : p[3], 2); }
      g.disc(b.x, b.y, R + 2, R + 2, p[1]); g.disc(b.x, b.y, R, R, '#0a0812');
      for(let i = 0; i < 4; i++){ const th = -f * 10 + i * full / 4; g.ring(b.x, b.y, R + 1, R + 1, 2, p[2], th, th + .9); }
      g.ring(b.x, b.y, R * .55, R * .55, 1, p[1], f * 12, f * 12 + 2.5);
    }
  },
  '파괴광선':{
    hit(c){
      const {g, a, b, f, r, p} = c, w = r * (.48 + .08 * (c.fr % 2)) * (f < .1 ? f / .1 : f > .85 ? (1 - f) / .15 : 1);
      g.flash(p[3], f < .12 ? .16 : 0);
      streak(g, lineAt(a.x, a.y, b.x + Math.cos(c.ang) * r * .4, b.y + Math.sin(c.ang) * r * .4), 0, 1, w, p[2], p[3], p[0]);
      g.seg(a.x, a.y, b.x, b.y, Math.max(1, w * .35), WHITE);
      for(let i = 0; i < 4; i++){ const q = (f * 2.5 + i / 4) % 1, x = lerp(a.x, b.x, q), y = lerp(a.y, b.y, q); g.ring(x, y, w * .55, w * 1.3, 2, p[1], c.ang + Math.PI / 2 - 1, c.ang + Math.PI / 2 + 1); }
      g.orb(a.x, a.y, r * .3, p);
      burst(c, b.x, b.y, r * 1.1, p, (f * 3) % 1, 8, c.seed + Math.floor(f * 3));
    }
  },
  '역린':{
    cast(c){ const {g, a, f, r, p} = c; for(let i = 0; i < 7; i++){ const th = i * full / 7 + f * 2, q = (f * 2.5 + i / 7) % 1; flame(g, a.x + Math.cos(th) * r * .65, a.y + r * .4 - q * r * .7, r * .3 * (1 - q * .4), p, Math.sin(c.fr + i)); } if(f < .3) g.flash(p[2], .08); },
    hit(c){ const {b, f, r, p} = c; if(f > .1) shards(c, b.x, b.y, r * .8, p, (f - .1) / .9, c.seed, 5, .5); }
  },
  '역린 베기':{
    cast(c){
      const {g, a, f, r, p, ang} = c, span = 1.05, sq = .78;
      const R = Math.max(r * 2.4, ...c.zoneB.map(q => Math.hypot(q.x - a.x, (q.y - a.y) / sq))) + r * .3;
      const fade = f > .7 ? (1 - f) / .3 : 1;
      [[.62, 3, p[1]], [.82, 2, p[2]], [1, 2, p[3]]].forEach(([k, w, col], j) => {
        const s1 = clamp(f * 1.8 - j * .12); if(s1 <= 0) return;
        const s0 = Math.max(0, s1 - .55), steps = 14;
        g.alpha(fade, () => { for(let i = 0; i < steps; i++){
          const t0 = lerp(s0, s1, i / steps), t1 = lerp(s0, s1, (i + 1) / steps), th0 = ang - span + 2 * span * t0, th1 = ang - span + 2 * span * t1, rr = R * k;
          g.seg(a.x + Math.cos(th0) * rr, a.y + Math.sin(th0) * rr * sq, a.x + Math.cos(th1) * rr, a.y + Math.sin(th1) * rr * sq, i > steps - 3 ? w + 1 : w, i > steps - 3 ? WHITE : col);
        } });
      });
    }
  },
  '암석포':{
    area:true,
    flight(c){
      const {g, a, b, bG, f, r, p} = c, h = Math.min(r * 2.2, c.dist * .4), x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f) - Math.sin(f * Math.PI) * h;
      g.alpha(.35 + .4 * f, () => g.disc(lerp(c.aG.x, bG.x, f), lerp(c.aG.y, bG.y, f), r * .4 * (.5 + f * .5), r * .15 * (.5 + f * .5), '#1a1410'));
      rock(g, x, y, r * .45, f * 8, p, c.seed);
      for(let i = 1; i <= 3; i++){ const k = Math.max(0, f - i * .05); g.px(lerp(a.x, b.x, k), lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * h, p[2], 4 - i); }
    },
    hit(c){
      const {g, b, bG, f, r, p} = c;
      if(f < .15) g.disc(b.x, b.y, r * .9, r * .8, p[3]);
      crack(c, bG.x, bG.y, r * 1.5, p[0], c.seed, 6, Math.min(1, f * 3));
      for(let i = 0; i < 8; i++){ const th = -Math.PI / 2 + (i - 3.5) * .42, d = r * 1.4 * f, x = b.x + Math.cos(th) * d, y = b.y + Math.sin(th) * d + f * f * r * 1.2; rock(g, x, y, r * .14, f * 6 + i, p, c.seed + i); }
      puffs(c, bG.x, bG.y, r * 1.4, [p[0], p[2], p[3]], f, c.seed, 8, r * .3);
    }
  },
  '리프블레이드':{
    flight(c){
      const {g, a, b, f, r, p} = c, x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f);
      for(let i = 1; i <= 2; i++){ const k = Math.max(0, f - i * .12); g.alpha(.5, () => leaf(g, lerp(a.x, b.x, k), lerp(a.y, b.y, k), r * .14, f * 20 - i, p)); }
      leaf(g, x, y, r * .26, f * 22, p);
    },
    hit(c){
      const {g, b, f, r, p} = c, k = Math.min(1, f / .25);
      if(f < .7) streak(g, lineAt(b.x - r * .7, b.y + r * .5, b.x + r * .7, b.y - r * .5, -r * .15), 0, k, r * .13, p[2], p[3], p[0]);
      for(let i = 0; i < 4; i++){ const th = i * full / 4 + .5, d = r * f * .9; leaf(g, b.x + Math.cos(th) * d, b.y + Math.sin(th) * d * .7 + f * f * r * .4, r * .12, th + f * 9, p); }
    }
  },
  '고드름침':{
    flight(c){
      const {g, a, b, f, r, p, ang} = c, x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f);
      for(let i = 1; i <= 3; i++){ const k = Math.max(0, f - i * .07); if((c.fr + i) % 2) g.px(lerp(a.x, b.x, k), lerp(a.y, b.y, k) + (i - 2) * 2, i === 1 ? WHITE : p[2], 2); }
      icicle(g, x, y, r * .34, ang, p);
    },
    hit(c){ const {g, b, f, r, p} = c; shards(c, b.x, b.y, r * .9, p, f, c.seed, 7, .4); if(f < .35) g.star(b.x, b.y, r * .4, p[2], WHITE, p[0]); g.alpha(1 - f, () => g.ring(b.x, b.y, r * (.3 + f * .7), r * (.25 + f * .55), 1, p[3])); }
  },
  '스피드스타':{
    flight(c){
      const {g, a, b, f, r, p} = c, x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f) - Math.sin(f * Math.PI) * r * .5;
      for(let i = 1; i <= 4; i++){ const k = Math.max(0, f - i * .06); g.px(lerp(a.x, b.x, k), lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * r * .5, i < 3 ? p[3] : p[2], 4 - Math.ceil(i / 2)); }
      g.star(x, y, r * .3, p[2], WHITE, p[0]);
    },
    hit(c){ const {g, b, f, r, p} = c; if(f < .4) g.star(b.x, b.y, r * (.45 - f * .4), p[3], WHITE, p[0]); for(let i = 0; i < 5; i++){ const th = i * full / 5 - Math.PI / 2, d = r * (.2 + f * .6); g.star(b.x + Math.cos(th) * d, b.y + Math.sin(th) * d * .7, r * .1 * (1 - f) + 1, p[2], WHITE, p[0]); } }
  },
  // 찌르호크: speed lines wrap the bird, each empowered hit leaves a white-blue streak.
  '전광석화':{
    cast(c){
      const {g, a, f, r, p} = c;
      for(let i = 0; i < 6; i++){ const y = a.y - r * .5 + i * r * .2, q = (f * 2.2 + i * .17) % 1, x0 = a.x - r * .9 + q * r * 1.8;
        g.seg(x0 - r * .35, y, x0, y, i % 2 ? 1 : 2, i % 3 ? p[2] : WHITE); }
      if(f < .5) g.ring(a.x, a.y, r * (.3 + f * .8), r * (.22 + f * .6), 2, p[3]);
      if(f > .3) sparkles(c, a.x, a.y, r * .8, p, c.seed, 3);
    },
    hit(c){
      const {g, b, f, r, p, ang} = c, cs = Math.cos(ang), sn = Math.sin(ang), L = r * .7 * (1 - f * .4);
      g.seg(b.x - cs * L, b.y - sn * L, b.x + cs * L * .3, b.y + sn * L * .3, 3, p[1]);
      g.seg(b.x - cs * L, b.y - sn * L, b.x + cs * L * .3, b.y + sn * L * .3, 1, WHITE);
      if(f < .35) g.star(b.x, b.y, r * (.26 - f * .3) + 1, p[3], WHITE, p[0]);
    },
    minor(c){ FX['전광석화'].hit(c); }
  },
  // 하마돈: a sand vortex opens around the hippo; grains spiral off the target back to it (drain).
  '모래지옥':{
    cast(c){
      const {g, a, f, r, p} = c, R = r * 1.25;
      g.alpha(.85, () => g.disc(a.x, a.y + r * .25, R * (.4 + f * .6), R * (.18 + f * .28), p[0]));
      for(let i = 0; i < 14; i++){ const th = i * full / 14 + f * 5, d = R * (.9 - ((f * 1.5 + i / 14) % 1) * .8);
        g.px(a.x + Math.cos(th) * d, a.y + r * .25 + Math.sin(th) * d * .45, i % 3 ? p[2] : p[3], 2); }
      g.ring(a.x, a.y + r * .25, R * (.5 + f * .5), R * (.22 + f * .24), 1, p[1]);
    },
    hit(c){
      const {g, a, b, f, r, p} = c;
      for(let i = 0; i < 3; i++){ const th = f * 9 + i * full / 3, d = r * .45 * (1 - f * .5); g.ring(b.x + Math.cos(th) * d * .3, b.y + Math.sin(th) * d * .2, d, d * .55, 1, i ? p[2] : p[1]); }
      for(let i = 0; i < 7; i++){ const q = clamp(f * 1.3 - i * .08); if(q <= 0 || q >= 1) continue;
        const x = lerp(b.x, a.x, q) + Math.sin(q * 9 + i) * r * .15, y = lerp(b.y, a.y, q) - Math.sin(q * Math.PI) * r * .5; g.px(x, y, i % 2 ? palettes.heal[2] : p[3], 2); }
      if(f < .3) g.disc(b.x, b.y, r * .2, r * .14, p[3]);
    }
  },
  // 유크시: a rose-pink hex mirror closes around Uxie; when it breaks, star shards fly out.
  '미러코트':{
    cast(c){
      const {g, a, f, r, p} = c, R = r * (.55 + Math.min(1, f * 2.5) * .25), pts = [];
      for(let i = 0; i < 6; i++){ const th = i * full / 6 - Math.PI / 2 + f * .6; pts.push([a.x + Math.cos(th) * R, a.y + Math.sin(th) * R * .95]); }
      g.alpha(.35, () => g.poly(pts, p[2]));
      for(let i = 0; i < 6; i++){ const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % 6]; g.seg(x1, y1, x2, y2, 2, i % 2 ? p[3] : WHITE); }
      const glint = Math.floor(f * 12) % 6; g.star(pts[glint][0], pts[glint][1], r * .14, WHITE, WHITE, p[1]);
    },
    flight(c){
      const {g, a, b, f, r, p} = c, x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f) - Math.sin(f * Math.PI) * r * .7;
      for(let i = 1; i <= 3; i++){ const k = Math.max(0, f - i * .06); g.px(lerp(a.x, b.x, k), lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * r * .7, p[i < 2 ? 3 : 2], 3 - Math.ceil(i / 2)); }
      g.star(x, y, r * .22, p[3], WHITE, p[0]);
    },
    hit(c){
      const {g, b, f, r, p} = c, lift = Math.sin(Math.min(1, f * 1.4) * Math.PI) * r * .35;
      if(f < .4) g.star(b.x, b.y - lift, r * (.5 - f * .6), p[3], WHITE, p[0]);
      for(let i = 0; i < 5; i++){ const th = i * full / 5 - Math.PI / 2, d = r * (.2 + f * .7); g.star(b.x + Math.cos(th) * d, b.y - lift + Math.sin(th) * d * .7, r * .08 * (1 - f) + 1, p[2], WHITE, p[0]); }
      g.ring(b.x, b.y + r * .3, r * (.3 + f * .3), r * (.12 + f * .1), 1, p[1]);
    }
  },
  // 신비의힘: a pink psychic wave rolls out from where Uxie fell.
  '신비의힘':{
    cast(c){
      const {g, a, f, r, p} = c;
      g.flash(p[2], f < .2 ? .12 : 0);
      for(let i = 0; i < 3; i++){ const q = clamp(f * 1.3 - i * .15); if(q <= 0) continue; g.alpha(1 - q, () => g.ring(a.x, a.y, r * (.5 + q * 5), r * (.3 + q * 3), 2, i ? p[2] : p[3])); }
      sparkles(c, a.x, a.y, r * 1.4, p, c.seed, 6);
    }
  },
  '불꽃엄니':{
    hit(c){
      const {g, b, f, r, p} = c, close = Math.min(1, f / .3);
      if(f < .55){ for(let i = 0; i < 5; i++){ const th = i * full / 5 + f * 3; flame(g, b.x + Math.cos(th) * r * .9, b.y + Math.sin(th) * r * .6 + r * .2, r * .22, p, Math.sin(c.fr + i)); } fangs(c, b.x, b.y, r * .95, close, p[3], p[0]); }
      if(f > .28){ const q = (f - .28) / .72; burst(c, b.x, b.y, r * 1.3, p, q, 10); for(let i = 0; i < 4; i++){ const z = (q * 1.5 + i / 4) % 1; flame(g, b.x + (i - 1.5) * r * .4, b.y + r * .3 - z * r * .7, r * .2 * (1 - z), p, 0); } }
    }
  },
  '번개':{
    cast(c){
      const {g, f, r, p} = c, big = c.zone.length > 7, on = (c.fr % 4) !== 2 && f < .7;
      if(big && f < .3) g.flash(p[3], .14 * (1 - f / .3));
      if(on) c.zone.forEach((z, i) => { if(!big && i > 6) return; const sx = z.x + (rnd(c.seed, i) - .5) * r * .8;
        g.bolt(sx, -4, z.x, z.y - r * .1, c.seed + Math.floor(c.fr / 2) * 13 + i, big ? 3 : 2, p[1], WHITE, r * .35);
        g.disc(z.x, z.y, r * .4, r * .2, p[3]); });
      if(f > .15) c.zone.forEach((z, i) => g.alpha(1 - f, () => g.ring(z.x, z.y, r * (.3 + f * .5), r * (.15 + f * .25), 1, p[2])));
    },
    hit(c){ const {g, b, f, r, p} = c; if(f < .4) g.star(b.x, b.y, r * .3, p[2], WHITE, p[0]); for(let i = 0; i < 2; i++){ const th = c.fr * .7 + i * Math.PI; g.bolt(b.x, b.y, b.x + Math.cos(th) * r * .55, b.y + Math.sin(th) * r * .45, c.seed + c.fr + i, 1, p[1], p[3], r * .1); } }
  },

  // ===== 5 cost: multi-phase, field-wide =====
  '시간의포효':{
    cast(c){
      const {g, a, f, r, p, W, H} = c;
      if(f < .25){ converge(c, a.x, a.y, r * 2.2, p, f / .25, c.seed, 12); g.disc(a.x, a.y, r * .4 * f / .25, r * .4 * f / .25, p[3]); return; }
      const k = (f - .25) / .75, far = Math.hypot(W, H);
      g.flash('#d8f4ff', k < .2 ? .2 * (1 - k / .2) : 0);
      for(let i = 0; i < 3; i++){ const q = clamp(k * 1.2 - i * .18); if(q <= 0 || q >= 1) continue; const R = far * q;
        g.ring(a.x, a.y, R + 2, R * .55 + 2, 4, p[0]); g.ring(a.x, a.y, R, R * .55, 2, i === 0 ? WHITE : p[2]);
        for(let t = 0; t < 12; t++){ const th = t * full / 12 + q; g.seg(a.x + Math.cos(th) * R, a.y + Math.sin(th) * R * .55, a.x + Math.cos(th) * (R - r * .5), a.y + Math.sin(th) * (R - r * .5) * .55, 2, p[3]); } }
      c.zone.forEach((z, i) => { if((c.fr + i) % 3) return; g.star(z.x + (rnd(c.seed, i) - .5) * r, z.y - r * .8 - k * r * .5, r * .2, p[2], WHITE); });
    },
    hit(c){
      const {g, b, f, r, p} = c, R = r * .55, rot = f * 4;
      for(let i = 0; i < 8; i++){ const th = rot + i * full / 8; g.rect(b.x + Math.cos(th) * (R + 2) - 1.5, b.y + Math.sin(th) * (R + 2) * .8 - 1.5, 3, 3, p[2]); }
      g.ring(b.x, b.y, R, R * .8, 3, p[0]); g.ring(b.x, b.y, R, R * .8, 1, p[3]);
      g.seg(b.x, b.y, b.x + Math.cos(rot * 2) * R * .7, b.y + Math.sin(rot * 2) * R * .56, 1, WHITE);
      for(let i = 0; i < 3; i++){ const th = f * 6 + i * full / 3; g.star(b.x + Math.cos(th) * r * .55, b.y - r * .9 + Math.sin(th) * r * .15, r * .13, '#ffe680', WHITE); }
    }
  },
  '공간절단':{
    hit(c){
      const {g, b, f, r, p, ang} = c, t = ang + .55, L = r * 3.4, cs = Math.cos(t), sn = Math.sin(t);
      g.flash(p[3], f < .15 ? .2 : f < .3 ? .08 : 0);
      const cut = Math.min(1, f / .18);
      if(f < .25){ streak(g, lineAt(b.x - cs * L, b.y - sn * L, b.x + cs * L, b.y + sn * L), 0, cut, r * .1, p[3], WHITE, p[0]); return; }
      const k = (f - .25) / .75, open = Math.sin(Math.PI * Math.min(1, k * 1.25)) * r * .8, n = 14, top = [], bot = [], rim1 = [], rim2 = [];
      for(let i = 0; i <= n; i++){ const q = i / n, w = Math.sin(Math.PI * q) * open, jag = (i % 2 ? 1 : -1) * r * .06, x = b.x + cs * L * (q * 2 - 1), y = b.y + sn * L * (q * 2 - 1);
        top.push([x - sn * (w + jag), y + cs * (w + jag)]); bot.push([x + sn * (w - jag), y - cs * (w - jag)]);
        rim1.push([x - sn * (w + jag + 2.5), y + cs * (w + jag + 2.5)]); rim2.push([x + sn * (w - jag + 2.5), y - cs * (w - jag + 2.5)]); }
      g.poly(rim1.map(([x, y]) => [x - sn * 2, y + cs * 2]).concat(rim2.map(([x, y]) => [x + sn * 2, y - cs * 2]).reverse()), p[1]);
      g.poly([...rim1, ...rim2.reverse()], p[3]); g.poly([...top, ...bot.reverse()], '#12081e');
      for(let i = 0; i < 6; i++){ const q = rnd(c.seed, i), x = b.x + cs * L * (q * 2 - 1) * .7, y = b.y + sn * L * (q * 2 - 1) * .7; if((c.fr + i) % 3 === 0) g.px(x, y, i % 2 ? p[3] : '#b8a0ff', 2); }
      for(let i = 0; i < 8; i++){ const th = rnd(c.seed, i + 40) * full, d = r * (.5 + k * 1.6); const s = Math.max(1.5, r * .12 * (1 - k)); g.rect(b.x + Math.cos(th) * d - s / 2, b.y + Math.sin(th) * d * .7 - s / 2, s, s, i % 2 ? p[2] : p[3]); }
    }
  },
  '새도클로':{
    area:true,
    hit(c){
      const {g, b, bG, f, r, p, ang} = c, cx = b.x - Math.cos(ang) * r * 1.8, cy = b.y - Math.sin(ang) * r * 1.8;
      g.flash('#140a20', f < .4 ? .18 : 0);
      for(let i = 0; i < 3; i++){ const k = clamp((f - i * .06) / .28), R = r * (2 + i * .42); if(f > .82){ g.alpha((1 - f) / .18, () => streak(g, arcAt(cx, cy, R, R * .8, ang - 1.1, ang + 1.1), 0, 1, r * .2, p[1], p[3], p[0])); continue; }
        g.alpha(.45, () => streak(g, arcAt(cx + 3, cy + 3, R, R * .8, ang - 1.1, ang + 1.1), 0, k, r * .22, '#1a0e26'));
        streak(g, arcAt(cx, cy, R, R * .8, ang - 1.1, ang + 1.1), 0, k, r * .26, p[2], WHITE, p[0]); }
      if(f > .25 && f < .6) g.star(b.x, b.y - r * .1, r * .85, p[3], WHITE, p[0]);
      if(f > .3) g.alpha(1 - f, () => { g.ring(bG.x, bG.y, r * (.6 + f * 1.6), r * (.3 + f * .8), 3, p[0]); g.ring(bG.x, bG.y, r * (.6 + f * 1.6), r * (.3 + f * .8), 1, p[2]); });
      if(f > .3) for(let i = 0; i < 4; i++){ const q = (f * 1.5 + i / 4) % 1; flame(g, b.x + (i - 1.5) * r * .45, b.y + r * .4 - q * r * .9, r * .16 * (1 - q), p, 0); }
    }
  },
  '섀도다이브':{
    cast(c){
      const {g, a, aG, f, r, p, ang} = c;
      if(f < .4){ const k = f / .4; g.flash('#0c0814', .12 * k); g.disc(aG.x, aG.y, r * (.5 + k * .8), r * (.22 + k * .36), '#0c0814'); g.ring(aG.x, aG.y, r * (.5 + k * .8), r * (.22 + k * .36), 1, p[2]);
        for(let i = 0; i < 6; i++){ const q = (k * 2 + i / 6) % 1; g.px(aG.x + (rnd(c.seed, i) - .5) * r * 1.4, a.y - r * .3 + q * r * .7, p[2], 2); } return; }
      const k = (f - .4) / .6, reach = Math.max(r * 2, ...c.zoneB.map(q => Math.hypot(q.x - a.x, q.y - a.y))) + r * .4;
      g.flash('#0c0814', .15 * (1 - k));
      g.alpha(1 - k * .7, () => g.disc(aG.x, aG.y, r * 1.3, r * .58, '#0c0814'));
      for(let i = 0; i < 2; i++){ const R = r * .6 + (reach - r * .6) * clamp(k * 1.3 - i * .2); if(R <= r * .6) continue;
        streak(g, arcAt(a.x, a.y, R, R * .8, ang - .95, ang + .95), 0, 1, r * (.3 - i * .1), i ? p[1] : p[2], WHITE, p[0]); }
    },
    hit(c){ const {b, f, r, p} = c; shards(c, b.x, b.y, r * 1.2, p, f, c.seed, 8, .3); if(f < .4) c.g.star(b.x, b.y, r * .55, p[2], WHITE, p[0]); }
  },
  '매지컬리프':{
    cast(c){
      const {g, a, f, r, W, H} = c, far = Math.hypot(W, H) * .55, out = f < .6 ? f / .6 : 1 - (f - .6) / .4, R = far * out;
      const rainbow = ['#ff6a6a','#ffb04a','#ffe85a','#7fe36a','#5ad0ff','#8a7aff','#ff7ae0'];
      if(f < .2) g.flash('#fff6c8', .1);
      for(let i = 0; i < 18; i++){ const th = i * full / 18 + f * 5, d = R * (.55 + .45 * rnd(c.seed, i)), col = rainbow[(i + c.fr) % rainbow.length];
        leaf(g, a.x + Math.cos(th) * d, a.y + Math.sin(th) * d * .55, r * .2, th + f * 14, palettes.leaf, col); }
      sparkles(c, a.x, a.y, r * 1.5, palettes.sun, c.seed, 4);
    },
    hit(c){ const {g, b, f, r} = c, cols = ['#ff6a6a','#ffe85a','#5ad0ff','#ff7ae0']; if(f < .6) streak(g, lineAt(b.x - r * .6, b.y - r * .4, b.x + r * .6, b.y + r * .4), 0, Math.min(1, f / .2), r * .12, cols[c.fr % 4], WHITE, '#2a2040'); sparkles(c, b.x, b.y, r, palettes.sun, c.seed, 3); }
  },
  '시드플레어':{
    area:true,
    flight(c){
      const {g, a, b, f, r, p} = c, x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f), s = r * (.26 + .05 * (c.fr % 2));
      g.ring(x, y, s + 3, s + 3, 1, p[2]); g.orb(x, y, s * .7, p);
      for(let i = 0; i < 5; i++){ const th = i * full / 5 + f * 9; g.oval(x + Math.cos(th) * s, y + Math.sin(th) * s, r * .1, r * .05, th, '#ffc8e0'); }
    },
    hit(c){
      const {g, b, f, r, p} = c, open = Math.min(1, f / .35);
      g.flash(p[3], f < .1 ? .1 : 0);
      for(let i = 0; i < 8; i++){ const th = i * full / 8 + f, d = r * .55 * open; g.oval(b.x + Math.cos(th) * d, b.y + Math.sin(th) * d * .8, r * .36 * open + 1, r * .17 * open + 1, th, '#a2386a'); g.oval(b.x + Math.cos(th) * d, b.y + Math.sin(th) * d * .8, r * .36 * open, r * .17 * open, th, i % 2 ? '#ff9ac6' : '#ffd0e4'); }
      g.disc(b.x, b.y, r * .22, r * .22, p[2]); g.disc(b.x, b.y, r * .12, r * .12, WHITE);
      g.ring(b.x, b.y, r * (.5 + f * 1.4), r * (.4 + f * 1.1), f < .5 ? 2 : 1, p[2]);
      sparkles(c, b.x, b.y, r * 1.3, p, c.seed, 4);
    }
  },
  '마그마스톰':{
    cast(c){
      const {g, f, r, p} = c, aG = c.zc, R = r * 2.2, grow = Math.min(1, f * 5), end = f > .88 ? (f - .88) / .12 : 0;
      g.alpha(.45, () => g.disc(aG.x, aG.y, R * grow, R * .5 * grow, p[0]));
      g.alpha(.3, () => g.disc(aG.x, aG.y, R * .7 * grow, R * .35 * grow, p[1]));
      for(let ring = 0; ring < 2; ring++){ const rr = R * (ring ? .55 : .95) * grow, dir = ring ? -1 : 1, n = ring ? 7 : 11;
        for(let i = 0; i < n; i++){ const th = dir * f * 9 + i * full / n, x = aG.x + Math.cos(th) * rr, y = aG.y + Math.sin(th) * rr * .5 - r * .35 * (1 - Math.sin(th) * .2);
          flame(g, x, y, r * (ring ? .22 : .28), p, Math.sin(c.fr * .8 + i)); } }
      for(let i = 0; i < 8; i++){ const q = (f * 3 + i / 8) % 1; g.px(aG.x + (rnd(c.seed, i) - .5) * R * 1.6, aG.y - q * r * 2, (c.fr + i) % 2 ? p[3] : p[2], 2); }
      if(end > 0) burst(c, aG.x, aG.y - r * .3, R, p, end, 12);
    },
    hit(c){ const {g, b, f, r, p} = c; for(let i = 0; i < 3; i++){ const th = i * full / 3 + f * 4; g.px(b.x + Math.cos(th) * r * .5, b.y + Math.sin(th) * r * .3 - f * r * .5, p[3], 2); } }
  },
  '심판의뭉치':{
    flight(c){
      const {g, b, f, r, p} = c, sx = b.x - r * 1.6 + rnd(c.seed, 1) * r * 3.2, sy = b.y - r * 5, x = lerp(sx, b.x, f), y = lerp(sy, b.y, f);
      const ang = Math.atan2(b.y - sy, b.x - sx), tk = Math.max(0, f - .35);
      streak(g, lineAt(lerp(sx, b.x, tk), lerp(sy, b.y, tk), x, y), 0, 1, r * .14, p[2], WHITE, p[0]);
      g.star(x, y, r * .3, p[3], WHITE, p[1]);
    },
    hit(c){
      const {g, b, f, r, p} = c, w = r * .5 * (f < .5 ? 1 : 1 - (f - .5) * 2);
      g.flash(p[3], f < .12 ? .14 : 0);
      if(w > .5){ g.rect(b.x - w - 1, 0, 2 * w + 2, b.y + r * .3, p[1]); g.rect(b.x - w, 0, 2 * w, b.y + r * .3, p[2]); g.rect(b.x - w * .45, 0, w * .9, b.y + r * .3, WHITE); }
      for(let i = 0; i < 2; i++){ const q = clamp(f * 1.4 - i * .2); g.ring(b.x, b.y + r * .3, r * (.3 + q * 1.2), r * (.12 + q * .5), 2, i ? p[3] : p[2]); }
      sparkles(c, b.x, b.y, r * 1.1, p, c.seed, 4);
    }
  }
};

// Generic fallbacks scale with tier so unknown or new moves still read correctly.
function genericHit(c){ burst(c, c.b.x, c.b.y, c.r * (.55 + .14 * c.tier), c.p, c.f, 4 + c.tier * 2); }
function genericFlight(c){
  const {g, a, b, f, r, p} = c, x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f);
  for(let i = 1; i <= 2; i++){ const k = Math.max(0, f - i * .08); g.px(lerp(a.x, b.x, k), lerp(a.y, b.y, k), p[2], 3 - i); }
  g.orb(x, y, r * (.14 + .03 * c.tier), p);
}
function minorHit(c){ const {g, b, f, r, p} = c; if(f < .35) g.star(b.x, b.y, r * (.34 - f * .3) + 1, p[2], WHITE, p[0]); g.ring(b.x, b.y, r * (.2 + f * .4), r * (.17 + f * .32), 1, p[3]); }
function chargeGlint(c){ if(c.tier >= 3 && c.f < .55) converge(c, c.a.x, c.a.y, c.r * 1.3, c.p, c.f / .55, c.seed, 4 + c.tier); }

// Basic attacks: small, consistent, element coloured — readable at a glance.
function basicFlight(c){
  const {g, a, b, f, r, p, ang} = c, x = lerp(a.x, b.x, f), y = lerp(a.y, b.y, f);
  if(c.e.action === '연쇄 전기'){ const k = Math.max(0, f - .4); g.bolt(lerp(a.x, b.x, k), lerp(a.y, b.y, k), x, y, c.seed + c.fr, 1, palettes.volt[1], WHITE, r * .15); g.star(x, y, r * .16, palettes.volt[3], WHITE); return; }
  if(c.unitId === '글레이시아'){ FX['고드름침'].flight(c); return; }
  if(c.e.kind === 'magic'){
    for(let i = 1; i <= 3; i++){ const k = Math.max(0, f - i * .07); g.px(lerp(a.x, b.x, k), lerp(a.y, b.y, k), i === 1 ? p[2] : p[1], 4 - i); }
    g.orb(x, y, r * .12, p); return;
  }
  const L = r * .2, cs = Math.cos(ang), sn = Math.sin(ang), W = r * .07;
  g.seg(x - cs * L * 1.8, y - sn * L * 1.8, x - cs * L * .8, y - sn * L * .8, 1, p[2]);
  g.poly([[x + cs * (L + 1.5), y + sn * (L + 1.5)], [x - sn * (W + 1), y + cs * (W + 1)], [x - cs * (L * .6 + 1), y - sn * (L * .6 + 1)], [x + sn * (W + 1), y - cs * (W + 1)]], p[0]);
  g.poly([[x + cs * L, y + sn * L], [x - sn * W, y + cs * W], [x - cs * L * .6, y - sn * L * .6], [x + sn * W, y - cs * W]], p[2]);
  g.px(x + cs * L * .3, y + sn * L * .3, WHITE, 1);
}
function basicHit(c){
  const {g, b, f, r, p} = c;
  if(c.e.kind === 'magic'){ g.ring(b.x, b.y, r * (.15 + f * .35), r * (.13 + f * .3), f < .5 ? 2 : 1, p[2]); if(f < .35) g.disc(b.x, b.y, r * .14, r * .14, p[3]); return; }
  if(f < .4) g.star(b.x, b.y, r * (.32 - f * .2), p[2], WHITE, p[0]);
  else for(let i = 0; i < 4; i++){ const th = i * full / 4 + Math.PI / 4, d = r * (.15 + f * .35); g.px(b.x + Math.cos(th) * d, b.y + Math.sin(th) * d, p[3], 2); }
}
function healFx(c){
  const {g, b, f, r} = c, ghost = c.e.move === '고스트', p = ghost ? palettes.ghost : palettes.heal;
  if(ghost) for(let i = 0; i < 3; i++){ const q = (f + i / 3) % 1, x = b.x + Math.sin(q * 6 + i * 2) * r * .35, y = b.y + r * .3 - q * r * 1.1; g.alpha(1 - q, () => { g.disc(x, y, r * .1, r * .13, p[1]); g.disc(x, y - r * .03, r * .06, r * .08, p[3]); }); }
  for(let i = 0; i < 4; i++){ const q = (f * 1.2 + i / 4) % 1, x = b.x + (rnd(c.seed, i) - .5) * r * .9, y = b.y + r * .2 - q * r * .9, s = Math.max(1, Math.round(r * .07));
    g.rect(x - s * 2, y - s * .5, s * 4, s, p[0]); g.rect(x - s * .5, y - s * 2, s, s * 4, p[0]); g.rect(x - s * 1.5, y, s * 3, Math.max(1, s - 1) || 1, p[2]); g.rect(x, y - s * 1.5, Math.max(1, s - 1) || 1, s * 3, p[2]); }
  g.alpha(1 - f, () => g.ring(b.x, b.y + r * .3, r * (.4 + f * .3), r * (.16 + f * .12), 1, p[2]));
}

const castSpan = [.42, .5, .62, .78, 1.0];
const hitSpan = [.36, .42, .5, .58, .72];
const special = {'공간절단':.8, '공간절단 베기':.45, '시간 정지':2.4, '시간 붕괴':1.1, '고스트홀':3.3, '고스트홀 흡수':.75, '승천':1.3, '광배':1.3, '감사의 꽃':1.2, '대폭발':1.1, '대폭발 처치':.85, '마그마스톰':2.75, '섀도다이브':1.22, '시간의포효':1.25, '매지컬리프':1.25, '도깨비불':.95, '풀의 축복':1.15, '싸라기눈':1.45, '대지의 힘':1.05, '후방 침투':.8};
const zoneHold = {'마그마스톰':2.75, '섀도다이브':1.22, '싸라기눈':1.8, '대지의 힘':1.3, '시간 정지':2.5, '고스트홀':3.4};
const streams = new Set(['화염방사','용의파동','파괴광선','충전']);

export function createMoveFx(layer, events, project, options){
  const {rules, rows, corners, elementOf, tempo = 1} = options;
  const host = layer.parentElement || layer;
  const ground = canvasLayer(host, 'rp-fx-floor'), air = canvasLayer(host, 'rp-fx-air');
  const floor = ground.getContext?.('2d'), ink = air.getContext?.('2d');
  if(!ink || !floor) return () => {};
  const pixel = document.createElement('canvas'), dots = pixel.getContext('2d');
  const cells = Array.from({length:rows * 7}, (_, i) => ({x:i % 7, y:Math.floor(i / 7)}));
  const hits = indexHits(events), castCount = new Map(), effects = [], lastAction = new Map(), centers = new Map(), areaLast = new Map();
  function add(e, phase, span, extra = {}){
    const name = effectName(e), spec = getSpec(name);
    const element = material[elementOf(e)] || 'body', palette = palettes[spec?.[1] || element];
    effects.push({time:e.time, action:e.action, phase, duration:span, name, spec, tier:spec?.[0] || 1, palette, index:e.index ?? effects.length,
      e, unitId:e.id, a:project(e.from), b:project(e.to), ...extra});
  }
  for(const e of events){
    if(!e.from || !e.to) continue;
    const name = effectName(e), source = e.source ?? e.uid, cast = e.type === 'cast', spec = name && getSpec(name), tier = spec?.[0] || 1;
    if(cast && name){
      const count = (castCount.get(source) || 0) + 1; castCount.set(source, count);
      const recipients = subset(hits.get(source + '|' + name) || [], e.time, e.time + .5);
      const footprint = targetCells(e, name, count, cells, rules, recipients);
      if(footprint.length){
        const pre = Math.max(0, e.time - Math.max(0, lastAction.get(source) || 0, e.time - .27 * tempo));
        const polygons = footprint.map(cell => corners(cell));
        const hold = zoneHold[name] ?? .67 * tempo;
        add(e, 'zone', pre + hold, {time:e.time - pre, polygons, edges:edges(polygons), instant:false, release:pre});
      }
      centers.set(source + '|' + name, e.to);
      add(e, 'cast', special[alias[name] || name] ?? castSpan[tier - 1] * tempo, {zoneCells:footprint.map(project)});
    }
    else if(e.type === 'projectile'){ if(name) centers.set(source + '|' + name, e.to); add(e, 'flight', name === '연쇄 전기' ? .42 * tempo : Math.max(.05, e.duration || .2)); }
    else if(e.type === 'move' && name === '후방 침투') add(e, 'cast', special['후방 침투'] * tempo);
    else if(e.type === 'heal' && e.amount > 0) add(e, 'heal', .5 * tempo);
    else if(e.type === 'damage' && (e.amount > 0 || e.absorbed > 0)){
      // Area moves draw their big signature once per volley; other recipients get a small mark.
      const key = source + '|' + name, isArea = name && FX[alias[name] || name]?.area, last = areaLast.get(key);
      const minor = isArea && last != null && e.time - last < .12;
      if(isArea && !minor) areaLast.set(key, e.time);
      add(e, name ? 'contact' : 'normalHit', (name ? (minor ? .32 : streams.has(alias[name] || name) ? .5 : hitSpan[tier - 1]) : .3) * tempo,
        isArea && !minor ? {b:project(centers.get(key) || e.to)} : {minor});
    }
    if(cast || e.type === 'move' || e.type === 'attack') lastAction.set(source, e.time);
  }
  effects.sort((a, b) => a.time - b.time);
  const longest = effects.reduce((v, e) => Math.max(v, e.duration), 0);
  const g = painter(dots);
  return (time, reduce) => {
    const w = layer.clientWidth, h = layer.clientHeight; if(!w || !h) return;
    const density = Math.min(1.5, globalThis.devicePixelRatio || 1);
    const width = Math.max(1, Math.min(1520, Math.round(w * density))), height = Math.max(1, Math.round(width * h / w));
    resize(ground, floor, width, height); resize(air, ink, width, height);
    floor.clearRect(0, 0, width, height); ink.clearRect(0, 0, width, height);
    // One art pixel ≈ 1/380 of the field width, independent of screen size.
    const px = Math.max(2, Math.round(width / 380)), lw = Math.ceil(width / px), lh = Math.ceil(height / px);
    resize(pixel, dots, lw, lh); dots.clearRect(0, 0, lw, lh);
    const active = subset(effects, time - longest, time);
    let drew = false;
    for(const e of active){
      const age = time - e.time; if(age >= e.duration) continue;
      const f = clamp(age / e.duration), p = e.palette, r = Math.max(10, (e.b.width || 8) * width / 100 * .71);
      if(e.phase === 'zone'){
        floor.globalAlpha = clamp(3.2 * (1 - f)); e.instant = age >= e.release;
        telegraph(floor, e, width, height, f, reduce); continue;
      }
      if(reduce){ ink.globalAlpha = clamp(3.4 * (1 - f)); reducedMark(ink, e, center(e.b, width, height, true), r); continue; }
      const A = center(e.a, width, height, true), B = center(e.b, width, height, true), AG = center(e.a, width, height), BG = center(e.b, width, height);
      const s = v => ({x:v.x / px, y:v.y / px});
      const a = s(A), b = s(B);
      const c = {g, e:e.e, a, b, aG:s(AG), bG:s(BG), f, age, fr:Math.floor(age * 20), r:r / px, p, seed:(e.index * 7.13) % 1000, tier:e.tier, W:lw, H:lh,
        ang:Math.atan2(b.y - a.y, b.x - a.x), dist:Math.hypot(b.x - a.x, b.y - a.y), unitId:e.unitId,
        zone:(e.zoneCells || []).map(z => s(center(z, width, height))), zoneB:(e.zoneCells || []).map(z => s(center(z, width, height, true)))};
      c.zc = c.zone.length ? {x:c.zone.reduce((v, z) => v + z.x, 0) / c.zone.length, y:c.zone.reduce((v, z) => v + z.y, 0) / c.zone.length} : c.bG;
      dots.globalAlpha = f > .78 ? Math.max(.25, Math.ceil((1 - f) / .22 * 4) / 4) : 1;
      const fx = e.name ? FX[alias[e.name] || e.name] : null;
      if(e.phase === 'cast'){ if(fx?.cast) fx.cast(c); else chargeGlint(c); }
      else if(e.phase === 'flight'){ if(!e.name) basicFlight(c); else (fx?.flight || genericFlight)(c); }
      else if(e.phase === 'contact'){ if(e.minor) (fx?.minor || minorHit)(c); else (fx?.hit || genericHit)(c); }
      else if(e.phase === 'normalHit') basicHit(c);
      else if(e.phase === 'heal') healFx(c);
      drew = true;
    }
    dots.globalAlpha = 1; ink.globalAlpha = 1; floor.globalAlpha = 1;
    if(drew){ ink.imageSmoothingEnabled = false; ink.drawImage(pixel, 0, 0, lw * px, lh * px); }
  };
}
