const ORIGIN = 'https://fietsinruil.fietsserviceid.nl';
const EVENTS = new Set(['open','valuation_complete','offer_created','offer_download','offer_print_requested','app_installed','license_activated','trial_request_click','license_request_click','help_opened']);
const cors = {'Access-Control-Allow-Origin':ORIGIN,'Cache-Control':'no-store','Vary':'Origin'};
export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/count' || request.method !== 'POST' || request.headers.get('Origin') !== ORIGIN) return new Response(null,{status:403});
    if (request.headers.get('Sec-GPC') === '1' || request.headers.get('DNT') === '1') return new Response(null,{status:204,headers:cors});
    if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('text/plain') || !request.body) return new Response(null,{status:400,headers:cors});
    const reader = request.body.getReader();
    let data = new Uint8Array(0);
    try {
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        if (data.length + value.length > 64) { await reader.cancel(); return new Response(null,{status:413,headers:cors}); }
        const next = new Uint8Array(data.length + value.length); next.set(data); next.set(value,data.length); data = next;
      }
    } finally { reader.releaseLock(); }
    const parts = new TextDecoder().decode(data).split(':');
    const [event,source] = parts;
    if (parts.length !== 2 || !EVENTS.has(event) || !(event === 'open' ? ['linkedin','facebook','other'].includes(source) : source === 'all')) return new Response(null,{status:400,headers:cors});
    const day = new Date().toISOString().slice(0,10);
    try {
      await env.STATS.prepare('INSERT INTO daily_counts(day,event,source,n) VALUES (?1,?2,?3,1) ON CONFLICT(day,event,source) DO UPDATE SET n=n+1').bind(day,event,source).run();
      return new Response(null,{status:204,headers:cors});
    } catch { return new Response(null,{status:503,headers:cors}); }
  },
  async scheduled(_event,env) {
    await env.STATS.prepare("DELETE FROM daily_counts WHERE day < date('now','-180 days')").run();
  }
};
