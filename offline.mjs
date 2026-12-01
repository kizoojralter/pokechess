// Routes the client's /api/* requests to the in-browser engine.
import {handle} from './local-server.mjs';

const realFetch = globalThis.fetch.bind(globalThis);
// Online guest: requests go to the host's engine instead (set by net.mjs).
let relay = null;
export function setRelay(fn){ relay = fn; }
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input?.url || String(input);
  const at = url.indexOf('api/');
  if(at < 0 || !/(^|\/|\.\/)api\//.test(url)) return realFetch(input, init);
  const path = url.slice(at + 4).split('?')[0];
  let payload = {};
  try{ if(init.body) payload = JSON.parse(init.body); }catch{}
  if(init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  // Yield once so the client keeps its asynchronous assumptions.
  await new Promise(r => setTimeout(r, 0));
  const {status, body} = relay ? await relay(path, payload) : handle(path, payload);
  return new Response(JSON.stringify(body), {status, headers:{'Content-Type':'application/json'}});
};
