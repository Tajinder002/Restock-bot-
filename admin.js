const http = require('node:http');
const crypto = require('node:crypto');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType,
  PermissionFlagsBits,
} = require('discord.js');

function startAdmin({ client, db, save, makeEmbed, cfg }) {
  const secret = process.env.WEBHOOK_SECRET || '';
  const username = process.env.ADMIN_USER || 'admin';
  const password = process.env.ADMIN_PASSWORD || '';
  const host = process.env.DASHBOARD_HOST || '127.0.0.1';
  const port = Number(process.env.DASHBOARD_PORT || 3000);
  db.__meta ||= { products: {}, history: [] };
  db.__meta.products ||= {};
  db.__meta.history ||= [];

  const sendJson = (res, status, value) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(value));
  };
  const readBody = req => new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 65536) { reject(new Error('Request body too large')); req.destroy(); }
    });
    req.on('end', () => {
      try { resolve(JSON.parse(raw || '{}')); } catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
  const safeEqual = (a, b) => {
    const aa = Buffer.from(String(a));
    const bb = Buffer.from(String(b));
    return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
  };
  const validUrl = value => {
    if (!value) return '';
    try {
      const u = new URL(value);
      return ['http:', 'https:'].includes(u.protocol) ? u.toString() : '';
    } catch { return ''; }
  };
  const isAuthorized = req => {
    if (!password) return false;
    const header = String(req.headers.authorization || '');
    if (!header.startsWith('Basic ')) return false;
    let decoded = '';
    try { decoded = Buffer.from(header.slice(6), 'base64').toString('utf8'); } catch { return false; }
    const i = decoded.indexOf(':');
    return i >= 0 && safeEqual(decoded.slice(0, i), username) && safeEqual(decoded.slice(i + 1), password);
  };
  const page = () => [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Restock Admin</title>',
    '<style>*{box-sizing:border-box}body{margin:0;background:#0b1020;color:#e8ecf7;font:15px system-ui}main{max-width:1100px;margin:auto;padding:26px}h1{margin:0}.muted{color:#9aa6c3}.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:22px 0}.card,section{background:#141c31;border:1px solid #293653;border-radius:14px;padding:17px;margin-bottom:15px}.num{font-size:28px;font-weight:700}form{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px}label{display:grid;gap:5px;color:#aeb9d2;font-size:13px}input,button{font:inherit;border-radius:9px;padding:11px;border:1px solid #354566;background:#0e1629;color:white}button{background:#5267ed;border:0;cursor:pointer;font-weight:650}.danger{background:#a63848}table{width:100%;border-collapse:collapse;margin-top:12px}td,th{text-align:left;padding:10px 8px;border-bottom:1px solid #293653}th{font-size:12px;color:#9aa6c3}.pill{color:#8ee0bd}.wide{grid-column:1/-1}@media(max-width:650px){main{padding:14px}table{font-size:12px}}</style></head><body><main>',
    '<h1>Restock Admin</h1><p class="muted">Manage products, automatic alerts and announcement history.</p>',
    '<div class="stats"><div class="card">Products<div class="num" id="nProducts">—</div></div><div class="card">Enabled<div class="num" id="nEnabled">—</div></div><div class="card">Announcements<div class="num" id="nAnnouncements">—</div></div><div class="card">Automatic<div class="num" id="nAutomatic">—</div></div></div>',
    '<section><h2>Register product</h2><form id="productForm">',
    '<label>Product / SKU ID<input name="id" required maxlength="100"></label><label>Product name<input name="name" required maxlength="120"></label>',
    '<label>Price<input name="price" placeholder="$19.99"></label><label>Discord Server ID<input name="guildId" required></label>',
    '<label>Announcement Channel ID<input name="channelId" required></label><label>Buy URL<input name="buyUrl" type="url"></label>',
    '<label class="wide">Image URL<input name="image" type="url"></label><div class="wide"><button>Save product</button> <span id="notice" class="muted"></span></div></form></section>',
    '<section><h2>Products</h2><div id="products">Loading…</div></section><section><h2>Recent announcements</h2><div id="history">Loading…</div></section>',
    '<p class="muted">Webhook endpoint: <code>/webhook/restock</code>. Use the x-restock-secret header.</p></main><script>',
    'const auth="Basic "+btoa(prompt("Admin username:")+":"+prompt("Admin password:"));',
    'async function api(url,options={}){const r=await fetch(url,{...options,headers:{Authorization:auth,"Content-Type":"application/json",...(options.headers||{})}});if(!r.ok)throw Error((await r.text()).slice(0,200));return r.json()}',
    'function esc(s){return String(s??"").replace(/[&<>"]/g,c=>c==="&"?"&amp;":c==="<"?"&lt;":c===">"?"&gt;":"&quot;")}',
    'async function load(){try{const [s,p,h]=await Promise.all([api("/api/stats"),api("/api/products"),api("/api/history")]);nProducts.textContent=s.products;nEnabled.textContent=s.enabled;nAnnouncements.textContent=s.announcements;nAutomatic.textContent=s.automatic;',
    'products.innerHTML=p.length?"<table><tr><th>Product</th><th>Stock</th><th>Server / Channel</th><th>Action</th></tr>"+p.map(x=>"<tr><td>"+esc(x.name)+"<br><small>"+esc(x.id)+"</small></td><td>"+(x.inStock?"<span class=pill>In stock</span>":"Out of stock")+" ("+esc(x.lastStock)+")</td><td>"+esc(x.guildId)+"<br>"+esc(x.channelId)+"</td><td><button class=danger onclick=\\"removeProduct(\\x27"+encodeURIComponent(x.id)+"\\x27)\\">Delete</button></td></tr>").join("")+"</table>":"No products registered.";history.innerHTML=h.length?"<table><tr><th>Product</th><th>Price</th><th>Stock</th><th>Source</th><th>Time</th></tr>"+h.slice(0,30).map(x=>"<tr><td>"+esc(x.product)+"</td><td>"+esc(x.price)+"</td><td>"+esc(x.stock)+"</td><td>"+esc(x.source)+"</td><td>"+esc(new Date(x.createdAt).toLocaleString())+"</td></tr>").join("")+"</table>":"No announcements yet.";}catch(e){alert(e.message)}}',
    'async function removeProduct(id){if(!confirm("Delete this product?"))return;await api("/api/products/"+id,{method:"DELETE"});load()}',
    'productForm.addEventListener("submit",async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(productForm));try{await api("/api/products",{method:"POST",body:JSON.stringify(data)});productForm.reset();notice.textContent="Saved.";load()}catch(err){notice.textContent=err.message}});load();',
    '</script></body></html>'
  ].join('');
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/webhook/restock' && req.method === 'POST') {
        if (!secret) return sendJson(res, 503, { error: 'Set WEBHOOK_SECRET to enable automatic alerts.' });
        if (!safeEqual(req.headers['x-restock-secret'] || '', secret)) return sendJson(res, 401, { error: 'Unauthorized' });
        const body = await readBody(req);
        const id = String(body.productId || body.sku || '').trim();
        const product = db.__meta.products[id];
        if (!id || !product || !product.enabled) return sendJson(res, 404, { error: 'Unknown or disabled productId.' });
        const stock = Number(body.stock ?? 0);
        if (!Number.isFinite(stock) || stock < 0) return sendJson(res, 400, { error: 'stock must be a non-negative number.' });
        const nowAvailable = body.inStock === undefined ? stock > 0 : Boolean(body.inStock);
        const shouldNotify = !product.inStock && nowAvailable;
        product.inStock = shouldNotify ? false : nowAvailable;
        product.lastStock = stock;
        product.lastCheckedAt = new Date().toISOString();
        if (body.price !== undefined) product.price = String(body.price).slice(0, 100);
        if (body.buyUrl && validUrl(body.buyUrl)) product.buyUrl = validUrl(body.buyUrl);
        if (body.image && validUrl(body.image)) product.image = validUrl(body.image);
        save();
        if (!shouldNotify) return sendJson(res, 200, { ok: true, notified: false });
        const guild = await client.guilds.fetch(product.guildId);
        const channel = await guild.channels.fetch(product.channelId);
        if (!channel || channel.type !== ChannelType.GuildText) return sendJson(res, 502, { error: 'Configured channel unavailable.' });
        const me = await guild.members.fetchMe();
        if (!channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
          return sendJson(res, 502, { error: 'Bot lacks channel permissions.' });
        }
        const data = {
          product: String(body.product || product.name).slice(0, 256),
          price: product.price || 'Check store', stock,
          message: String(body.message || 'This product is back in stock!').slice(0, 1500),
          image: product.image || '',
        };
        const components = product.buyUrl ? [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Buy Now').setStyle(ButtonStyle.Link).setURL(product.buyUrl))] : [];
        const message = await channel.send({ embeds: [makeEmbed(guild, data, cfg(product.guildId).settings)], components, allowedMentions: { parse: [] } });
        db.__meta.history.unshift({ id: message.id, guildId: product.guildId, channelId: product.channelId, product: data.product, price: data.price, stock, source: 'webhook', createdAt: new Date().toISOString(), messageUrl: message.url });
        db.__meta.history = db.__meta.history.slice(0, 300);
        product.inStock = true;
        save();
        return sendJson(res, 200, { ok: true, notified: true, messageUrl: message.url });
      }
      if (!url.pathname.startsWith('/admin') && !url.pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'Not found' });
      if (!isAuthorized(req)) {
        res.writeHead(401, { 'www-authenticate': 'Basic realm="Restock Admin"', 'cache-control': 'no-store' });
        return res.end('Authentication required');
      }
      if (url.pathname === '/admin' || url.pathname === '/admin/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(page());
      }
      if (url.pathname === '/api/products' && req.method === 'GET') return sendJson(res, 200, Object.values(db.__meta.products));
      if (url.pathname === '/api/products' && req.method === 'POST') {
        const body = await readBody(req);
        const id = String(body.id || '').trim();
        const name = String(body.name || '').trim();
        const guildId = String(body.guildId || '').trim();
        const channelId = String(body.channelId || '').trim();
        if (!id || !name || !/^\d{17,20}$/.test(guildId) || !/^\d{17,20}$/.test(channelId)) return sendJson(res, 400, { error: 'Product name/ID and valid Discord server/channel IDs are required.' });
        if (body.buyUrl && !validUrl(body.buyUrl)) return sendJson(res, 400, { error: 'Buy URL must be HTTP or HTTPS.' });
        const old = db.__meta.products[id] || {};
        db.__meta.products[id] = { id, name: name.slice(0, 120), guildId, channelId, price: String(body.price || '').slice(0, 100), buyUrl: validUrl(body.buyUrl), image: validUrl(body.image), enabled: true, inStock: Boolean(old.inStock), lastStock: Number(old.lastStock || 0), lastCheckedAt: old.lastCheckedAt || null };
        save();
        return sendJson(res, 201, db.__meta.products[id]);
      }
      const match = url.pathname.match(/^\/api\/products\/([^/]+)$/);
      if (match && req.method === 'DELETE') {
        delete db.__meta.products[decodeURIComponent(match[1])];
        save();
        return sendJson(res, 200, { ok: true });
      }
      if (url.pathname === '/api/history' && req.method === 'GET') return sendJson(res, 200, db.__meta.history.slice(0, 100));
      if (url.pathname === '/api/stats' && req.method === 'GET') {
        const products = Object.values(db.__meta.products);
        return sendJson(res, 200, { products: products.length, enabled: products.filter(p => p.enabled).length, announcements: db.__meta.history.length, automatic: db.__meta.history.filter(h => h.source === 'webhook').length });
      }
      return sendJson(res, 404, { error: 'Not found' });
    } catch (error) {
      console.error('Admin/webhook error:', error);
      return sendJson(res, 400, { error: error.message || 'Request failed' });
    }
  });
  if (!password) {
    console.warn('Admin dashboard disabled: set ADMIN_PASSWORD in .env.');
    return;
  }
  server.listen(port, host, () => {
    console.log('Admin dashboard listening at http://' + host + ':' + port + '/admin');
    if (!secret) console.warn('Automatic restock notifications disabled: set WEBHOOK_SECRET in .env.');
  });
}
module.exports = { startAdmin };
