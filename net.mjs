// P2P multiplayer (password rooms) without a server of our own.
// The host's browser runs the game engine (local-server.mjs). Guests connect to the host over WebRTC
// (PeerJS; its free public broker only introduces the two browsers) and their /api calls are relayed.
// The host checks the room password on join and only serves requests whose token it issued to that
// same connection, so a guest cannot act for another seat.
import {handle} from './local-server.mjs';
import {setRelay} from './offline.mjs';
import {seasonId, SEASONS} from './season.mjs';

const PREFIX = 'pokechess-v1-';
const TIMEOUT = 9000;
let peer = null, hostConn = null, pending = new Map(), seq = 0, onDrop = null, misses = 0;
export const net = {role:'solo', code:'', guests:0};

// Online play needs PeerJS (loaded by the GitHub build) and WebRTC; the Claude page has neither.
export const netAvailable = () => typeof globalThis.Peer === 'function' && typeof globalThis.RTCPeerConnection === 'function';
export function onDisconnect(fn){ onDrop = fn; }

function openPeer(id){
  return new Promise((resolve, reject) => {
    const p = id ? new globalThis.Peer(id) : new globalThis.Peer();
    const timer = setTimeout(() => { p.destroy(); reject(new Error('온라인 연결 서버에 닿지 않습니다. 잠시 후 다시 시도하세요.')); }, TIMEOUT);
    p.on('open', () => { clearTimeout(timer); resolve(p); });
    p.on('error', e => { clearTimeout(timer);
      reject(new Error(e?.type === 'unavailable-id' ? '같은 방 코드가 이미 열려 있습니다. 새로 만들어 주세요.'
        : e?.type === 'peer-unavailable' ? '방을 찾지 못했습니다. 방 코드를 확인하거나 방장이 아직 접속해 있는지 확인하세요.'
        : '온라인 연결에 실패했습니다: ' + (e?.type || e?.message || '알 수 없는 오류'))); });
  });
}

export function closeNet(){
  setRelay(null);
  for(const {reject} of pending.values()) reject(new Error('연결이 종료되었습니다.'));
  pending.clear();
  try{ hostConn?.close(); }catch{}
  try{ peer?.destroy(); }catch{}
  peer = null; hostConn = null; Object.assign(net, {role:'solo', code:'', guests:0});
}

// ── Host ──
export async function hostRoom(code, password){
  closeNet();
  peer = await openPeer(PREFIX + code);
  Object.assign(net, {role:'host', code, guests:0});
  peer.on('connection', conn => {
    const tokens = new Set();
    conn.on('open', () => { net.guests++; });
    conn.on('close', () => { net.guests = Math.max(0, net.guests - 1); });
    conn.on('data', msg => {
      if(!msg || typeof msg !== 'object' || typeof msg.path !== 'string') return;
      const reply = r => { try{ conn.send({id:msg.id, status:r.status, body:r.body}); }catch{} };
      const d = msg.payload && typeof msg.payload === 'object' ? {...msg.payload} : {};
      if(msg.path === 'join'){
        if(String(d.code || '').toUpperCase() !== code) return reply({status:404, body:{error:'방을 찾지 못했습니다.'}});
        if(password && String(d.password || '') !== password) return reply({status:403, body:{error:'비밀번호가 맞지 않습니다.'}});
        // 같은 시즌끼리만: 기물·시너지 표가 다르면 화면과 계산이 어긋납니다.
        if(d.season && d.season !== seasonId) return reply({status:409, body:{error:'방장은 '+(SEASONS.find(s => s.id === seasonId)?.name || seasonId)+' 시즌입니다. 로비에서 시즌을 바꾼 뒤 다시 입장하세요.'}});
        delete d.password; delete d.private; delete d.season;
        const r = handle('join', d);
        if(r.status === 200 && r.body?.token) tokens.add(r.body.token);
        return reply(r);
      }
      if(!['state', 'action', 'balance'].includes(msg.path)) return reply({status:404, body:{error:'알 수 없는 요청입니다.'}});
      if(msg.path !== 'balance' && (String(d.code || '').toUpperCase() !== code || !tokens.has(d.token)))
        return reply({status:403, body:{error:'접속 정보가 만료되었습니다.'}});
      reply(handle(msg.path, d));
    });
  });
  peer.on('disconnected', () => { try{ peer?.reconnect(); }catch{} });
}

// ── Guest ──
export async function joinRoom(code){
  closeNet();
  code = String(code).toUpperCase();
  peer = await openPeer();
  hostConn = await new Promise((resolve, reject) => {
    const c = peer.connect(PREFIX + code, {reliable:true});
    const timer = setTimeout(() => reject(new Error('방장에게 연결하지 못했습니다. 네트워크 환경(회사망·일부 모바일망)이 P2P 연결을 막고 있을 수 있습니다.')), TIMEOUT);
    c.on('open', () => { clearTimeout(timer); resolve(c); });
    c.on('error', e => { clearTimeout(timer); reject(new Error('방장 연결 오류: ' + (e?.type || e?.message || ''))); });
    peer.on('error', e => { clearTimeout(timer); reject(new Error(e?.type === 'peer-unavailable' ? '방을 찾지 못했습니다. 방 코드를 확인하거나 방장이 아직 접속해 있는지 확인하세요.' : '온라인 연결에 실패했습니다: ' + (e?.type || ''))); });
  });
  Object.assign(net, {role:'guest', code});
  hostConn.on('data', msg => { const p = pending.get(msg?.id); if(p){ pending.delete(msg.id); p.resolve({status:msg.status, body:msg.body}); } });
  hostConn.on('close', () => { const wasGuest = net.role === 'guest'; closeNet(); if(wasGuest) onDrop?.('방장과의 연결이 끊겼습니다. 방장이 나갔거나 네트워크가 끊겼습니다.'); });
  setRelay((path, payload) => new Promise((resolve, reject) => {
    if(!hostConn?.open) return reject(new Error('방장과 연결되어 있지 않습니다.'));
    const id = ++seq, timer = setTimeout(() => { pending.delete(id); reject(new Error('방장의 응답이 없습니다.'));
      // Two silent replies in a row: the host is gone even if the connection never reported closing.
      if(++misses >= 2 && net.role === 'guest'){ closeNet(); onDrop?.('방장의 응답이 없어 연결을 끊었습니다. 방장이 나갔거나 네트워크가 끊겼습니다.'); } }, TIMEOUT);
    pending.set(id, {resolve:v => { clearTimeout(timer); misses = 0; resolve(v); }, reject:e => { clearTimeout(timer); reject(e); }});
    hostConn.send({id, path, payload});
  }));
}

// Closing the tab: tell the other side right away instead of letting it time out.
if(typeof window !== 'undefined') window.addEventListener('pagehide', () => { if(net.role !== 'solo') closeNet(); });
