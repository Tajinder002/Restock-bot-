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
  const host = process.env.DASHBOARD_HOST || '0.0.0.0';
  const port = Number(process.env.PORT || process.env.DASHBOARD_PORT || 3000);
  db.__meta ||= { products: {}, history: [] };
  db.__meta.products ||= {};
  db.__meta.history ||= [];


  const sellAuthConfig = () => db.__meta.sellauth || {};
  const decryptSellAuthKey = () => {
    const stored = sellAuthConfig().apiKey;
    if (!stored || !stored.iv || !stored.tag || !stored.data) return '';
    try {
      const key = crypto.scryptSync(password, 'restock-admin-sellauth:' + username, 32);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(stored.iv, 'hex'));
      decipher.setAuthTag(Buffer.from(stored.tag, 'hex'));
      return Buffer.concat([decipher.update(Buffer.from(stored.data, 'hex')), decipher.final()]).toString('utf8');
    } catch { return ''; }
  };
  const encryptSellAuthKey = value => {
    const key = crypto.scryptSync(password, 'restock-admin-sellauth:' + username, 32);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
    return { iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: data.toString('hex') };
  };
  const sellAuthRequest = async (apiKey, route) => {
    const response = await fetch('https://api.sellauth.com/v1' + route, {
      headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    });
    const raw = await response.text();
    let payload;
    try { payload = JSON.parse(raw); } catch { payload = { message: raw.slice(0, 300) }; }
    if (!response.ok) {
      const error = new Error(payload.message || payload.error || ('SellAuth returned HTTP ' + response.status));
      error.status = response.status;
      throw error;
    }
    return payload;
  };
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
    '<style>*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at top,#17264a 0,#0b1020 48%);color:#e8ecf7;font:15px system-ui}main{max-width:1180px;margin:auto;padding:28px}h1{margin:0;font-size:30px;letter-spacing:-.6px}h2{margin:0 0 14px;font-size:18px}.muted{color:#9aa6c3}.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:22px 0}.card,section{background:linear-gradient(145deg,#17223a,#121a2e);border:1px solid #293b5e;border-radius:16px;padding:19px;margin-bottom:16px;box-shadow:0 8px 24px #0002}.num{font-size:30px;font-weight:750;margin-top:4px}form{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}label{display:grid;gap:6px;color:#aeb9d2;font-size:13px}input,select,button{font:inherit;border-radius:10px;padding:12px;border:1px solid #354566;background:#0c1528;color:white;min-width:0}input:focus,select:focus{outline:2px solid #657bff;border-color:transparent}button{background:#586df4;border:0;cursor:pointer;font-weight:650;transition:filter .15s}button:hover{filter:brightness(1.12)}.secondary{background:#263754}.danger{background:#a63848}.wide{grid-column:1/-1}.actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap}.status{font-size:13px;color:#aab7d3}.error-text{color:#ff9ca8}.hint{font-size:12px;color:#8e9dbb;line-height:1.5}.topline{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}table{width:100%;border-collapse:collapse;margin-top:12px}td,th{text-align:left;padding:11px 8px;border-bottom:1px solid #293653;overflow-wrap:anywhere}th{font-size:12px;color:#9aa6c3}.pill{color:#8ee0bd}.tablewrap{overflow-x:auto}@media(max-width:650px){main{padding:14px}h1{font-size:25px}table{font-size:12px}.card,section{padding:14px}}</style></head><body><main>',
    '<h1>Restock Admin</h1><p class="muted">Manage products, automatic alerts and announcement history.</p>',
    '<div class="stats"><div class="card">Products<div class="num" id="nProducts">—</div></div><div class="card">Enabled<div class="num" id="nEnabled">—</div></div><div class="card">Announcements<div class="num" id="nAnnouncements">—</div></div><div class="card">Automatic<div class="num" id="nAutomatic">—</div></div></div>',
    '<section><div class="topline"><h2>Connected APIs</h2><strong id="apiConnectionCount">0 connected</strong></div><p class="hint">See connected store APIs and remove a saved connection when you no longer need it.</p><div id="apiConnections"><p class="muted">Checking connections…</p></div></section>',
    '<section><div class="topline"><h2>SellAuth connection</h2><span id="sellAuthState" class="status">Not connected</span></div><p class="hint">Connect your SellAuth store to use its API. Your key is encrypted before it is saved and is never sent back to the browser.</p><form id="sellAuthForm"><label class="wide">SellAuth API key<input name="apiKey" type="password" autocomplete="new-password" placeholder="Paste your SellAuth API key"></label><label>Shop<select name="shopId" id="sellAuthShop"><option value="">Test connection to load shops</option></select></label><div class="actions wide"><button type="button" id="testSellAuth">Test connection</button><button type="submit">Save connection</button><button type="button" class="danger" id="removeSellAuth">Remove key</button><span id="sellAuthNotice" class="status"></span></div></form></section>',
    '<section><div class="topline"><h2>SellAuth products</h2><button type="button" class="secondary" id="loadSellAuthProducts">Load products</button></div><p class="hint">Load products from your selected SellAuth shop. Choose a product to fill the registration form, then add its Discord server and channel.</p><div id="sellAuthProducts"><p class="muted">Connect SellAuth and select a shop, then load products.</p></div></section>',
    '<section><h2>Register product</h2><form id="productForm">' ,
    '<label>Product / SKU ID<input name="id" required maxlength="100"></label><label>Product name<input name="name" required maxlength="120"></label>',
    '<label>Price<input name="price" placeholder="$19.99"></label><label>Discord Server ID<input name="guildId" required></label>',
    '<label>Announcement Channel ID<input name="channelId" required></label><label>Buy URL<input name="buyUrl" type="url"></label>',
    '<label class="wide">Image URL<input name="image" type="url"></label><div class="wide"><button>Save product</button> <span id="notice" class="muted"></span></div></form></section>',
    '<section><div class="topline"><h2>Products</h2><button type="button" class="secondary" id="reloadData">Refresh dashboard</button></div><div id="products"><p class="muted">Loading products…</p></div></section><section><h2>Recent announcements</h2><div id="history"><p class="muted">Loading announcements…</p></div></section>',
    '<p class="muted">Webhook endpoint: <code>/webhook/restock</code>. Use the x-restock-secret header.</p></main><script>',
    "const byId=id=>document.getElementById(id);let sellAuthProducts=[];",
    "const productListEl=byId(\"products\"),historyListEl=byId(\"history\"),noticeEl=byId(\"notice\");",
    "async function api(url,options={}){const r=await fetch(url,{credentials:\"same-origin\",...options,headers:{\"Content-Type\":\"application/json\",...(options.headers||{})},cache:\"no-store\"});const raw=await r.text();let data={};try{data=raw?JSON.parse(raw):{}}catch{data={error:raw}}if(!r.ok)throw Error(data.error||data.message||(\"Request failed (\"+r.status+\")\"));return data}",
    "function esc(value){return String(value??\"\").replace(/[&<>\"]/g,ch=>({\"&\":\"&amp;\",\"<\":\"&lt;\",\">\":\"&gt;\", \"\\\"\":\"&quot;\"}[ch]))}",
    "function showError(el,message){el.textContent=message;el.classList.add(\"error-text\")}",
    "function renderProducts(items){if(!Array.isArray(items))throw Error(\"Products response was not a list.\");if(!items.length){productListEl.innerHTML=\"<p class=muted>No products yet. Add your first product using the form above.</p>\";return}productListEl.innerHTML=\"<div class=tablewrap><table><thead><tr><th>Product</th><th>Stock</th><th>Discord destination</th><th>Action</th></tr></thead><tbody>\"+items.map(p=>\"<tr><td><strong>\"+esc(p.name)+\"</strong><br><small class=muted>SKU: \"+esc(p.id)+\"</small></td><td>\"+(p.inStock?\"<span class=pill>In stock</span>\":\"<span class=muted>Out of stock</span>\")+\"<br><small class=muted>Qty: \"+esc(p.lastStock??0)+\"</small></td><td><small>Server: \"+esc(p.guildId)+\"<br>Channel: \"+esc(p.channelId)+\"</small></td><td><button type=button class=danger data-delete-product=\\\"\"+esc(encodeURIComponent(p.id))+\"\\\">Delete</button></td></tr>\").join(\"\")+\"</tbody></table></div>\"}",
    "function renderHistory(items){if(!Array.isArray(items))throw Error(\"Announcements response was not a list.\");if(!items.length){historyListEl.innerHTML=\"<p class=muted>No announcements recorded yet. A record appears here after the bot posts a manual or automatic restock announcement.</p>\";return}historyListEl.innerHTML=\"<div class=tablewrap><table><thead><tr><th>Product</th><th>Price</th><th>Stock</th><th>Type</th><th>Posted</th><th>Discord</th></tr></thead><tbody>\"+items.slice(0,50).map(h=>{const when=h.createdAt?new Date(h.createdAt).toLocaleString():\"Unknown\";const link=h.messageUrl&&/^https:\\/\\//i.test(h.messageUrl)?\"<a target=_blank rel=noopener href=\\\"\"+esc(h.messageUrl)+\"\\\">Open</a>\":\"—\";return \"<tr><td><strong>\"+esc(h.product||\"Restock\")+\"</strong></td><td>\"+esc(h.price||\"—\")+\"</td><td>\"+esc(h.stock??\"—\")+\"</td><td>\"+(h.source===\"webhook\"?\"<span class=pill>Automatic</span>\":\"Manual\")+\"</td><td><small>\"+esc(when)+\"</small></td><td>\"+link+\"</td></tr>\"}).join(\"\")+\"</tbody></table></div>\"}",
    "async function loadApiConnections(){const box=byId(\"apiConnections\"),count=byId(\"apiConnectionCount\");try{const result=await api(\"/api/integrations\");const items=Array.isArray(result.integrations)?result.integrations:[];count.textContent=items.length+\" connected\";if(!items.length){box.innerHTML=\"<p class=muted>No external APIs connected.</p>\";return}box.innerHTML=items.map(item=>\"<div class=topline style=\\\"padding:10px 0;border-bottom:1px solid #293653\\\"><div><strong>\"+esc(item.name)+\"</strong><br><small class=muted>\"+esc(item.detail||\"Connected\")+\"</small></div><button type=button class=danger data-remove-integration=\\\"\"+esc(item.id)+\"\\\">Remove</button></div>\").join(\"\")}catch(error){count.textContent=\"Unavailable\";box.innerHTML=\"<p class=error-text>Could not check API connections: \"+esc(error.message)+\"</p>\"}}",
    "async function load(){const reload=byId(\"reloadData\");if(reload)reload.disabled=true;productListEl.innerHTML=\"<p class=muted>Loading products…</p>\";historyListEl.innerHTML=\"<p class=muted>Loading announcements…</p>\";try{const results=await Promise.allSettled([api(\"/api/stats\"),api(\"/api/products\"),api(\"/api/history\")]);if(results[0].status===\"fulfilled\"){const s=results[0].value;byId(\"nProducts\").textContent=s.products??0;byId(\"nEnabled\").textContent=s.enabled??0;byId(\"nAnnouncements\").textContent=s.announcements??0;byId(\"nAutomatic\").textContent=s.automatic??0}else{showError(productListEl,\"Could not load dashboard stats: \"+results[0].reason.message)}if(results[1].status===\"fulfilled\")renderProducts(results[1].value);else showError(productListEl,\"Could not load products: \"+results[1].reason.message);if(results[2].status===\"fulfilled\")renderHistory(results[2].value);else showError(historyListEl,\"Could not load recent announcements: \"+results[2].reason.message)}finally{if(reload)reload.disabled=false}}",
    "byId(\"apiConnections\").addEventListener(\"click\",async event=>{const button=event.target.closest(\"[data-remove-integration]\");if(!button)return;const id=button.dataset.removeIntegration;if(!confirm(\"Remove this API connection and its saved key?\"))return;button.disabled=true;try{await api(\"/api/integrations/\"+encodeURIComponent(id),{method:\"DELETE\"});byId(\"sellAuthShop\").innerHTML=\"<option value=\\\"\\\">Test connection to load shops</option>\";byId(\"sellAuthState\").textContent=\"Not connected\";byId(\"sellAuthNotice\").textContent=\"Connection removed.\";await loadApiConnections()}catch(error){alert(\"Could not remove connection: \"+error.message);button.disabled=false}});",
    "productListEl.addEventListener(\"click\",async event=>{const button=event.target.closest(\"[data-delete-product]\");if(!button)return;const id=decodeURIComponent(button.dataset.deleteProduct);if(!confirm(\"Delete this product?\"))return;button.disabled=true;try{await api(\"/api/products/\"+encodeURIComponent(id),{method:\"DELETE\"});await load()}catch(error){alert(\"Could not delete product: \"+error.message);button.disabled=false}});",
    "byId(\"reloadData\").addEventListener(\"click\",load);",
    "async function loadSellAuth(){try{const s=await api(\"/api/sellauth/status\");byId(\"sellAuthState\").textContent=s.configured?\"API key saved\":\"Not connected\";if(s.shopId)byId(\"sellAuthShop\").dataset.selected=s.shopId}catch(error){byId(\"sellAuthNotice\").textContent=\"Could not load SellAuth settings: \"+error.message}}",
    "async function testSellAuth(){const message=byId(\"sellAuthNotice\"),form=byId(\"sellAuthForm\");message.textContent=\"Testing API key…\";try{const result=await api(\"/api/sellauth/test\",{method:\"POST\",body:JSON.stringify({apiKey:form.elements.apiKey.value})});const shop=byId(\"sellAuthShop\");shop.innerHTML=\"<option value=\\\"\\\">Choose your shop</option>\"+result.shops.map(s=>\"<option value=\\\"\"+esc(s.id)+\"\\\">\"+esc(s.name)+\" (\"+esc(s.subdomain||\"\")+\")</option>\").join(\"\");const saved=await api(\"/api/sellauth/status\");if(saved.shopId)shop.value=String(saved.shopId);message.textContent=\"Connected. \"+result.shops.length+\" shop(s) found. Select a shop and save.\";byId(\"sellAuthState\").textContent=\"Connected\"}catch(error){message.textContent=error.message;byId(\"sellAuthState\").textContent=\"Connection failed\"}}",
    "async function loadSellAuthProducts(){const box=byId(\"sellAuthProducts\"),button=byId(\"loadSellAuthProducts\");button.disabled=true;box.innerHTML=\"<p class=muted>Loading products from SellAuth…</p>\";try{const result=await api(\"/api/sellauth/products\");sellAuthProducts=Array.isArray(result.products)?result.products:[];if(!sellAuthProducts.length){box.innerHTML=\"<p class=muted>No products were returned by this SellAuth shop.</p>\";return}box.innerHTML=\"<div class=tablewrap><table><thead><tr><th>SellAuth product</th><th>Price</th><th>Variants</th><th>Action</th></tr></thead><tbody>\"+sellAuthProducts.map((p,i)=>{const variants=Array.isArray(p.variants)?p.variants:[];const price=variants[0]?.price??p.price??\"—\";return \"<tr><td><strong>\"+esc(p.name||\"Unnamed product\")+\"</strong><br><small class=muted>ID: \"+esc(p.id)+\"</small></td><td>\"+esc(price)+\"</td><td>\"+variants.length+\"</td><td><button type=button data-use-sellauth=\\\\\"\"+i+\"\\\\\">Use product</button></td></tr>\"}).join(\"\")+\"</tbody></table></div>\"}catch(error){box.innerHTML=\"<p class=error-text>Could not load SellAuth products: \"+esc(error.message)+\"</p>\"}finally{button.disabled=false}}",
    "byId(\"loadSellAuthProducts\").addEventListener(\"click\",loadSellAuthProducts);byId(\"sellAuthProducts\").addEventListener(\"click\",event=>{const button=event.target.closest(\"[data-use-sellauth]\");if(!button)return;const p=sellAuthProducts[Number(button.dataset.useSellauth)];if(!p)return;const variant=Array.isArray(p.variants)?p.variants[0]:null;const form=byId(\"productForm\");form.elements.id.value=String(p.id??\"\");form.elements.name.value=String(p.name??\"\");form.elements.price.value=String(variant?.price??p.price??\"\");form.elements.buyUrl.value=String(p.url??p.product_url??\"\");form.elements.image.value=String(p.image_url??p.image??\"\");byId(\"notice\").textContent=\"SellAuth product loaded. Add your Discord server and channel IDs, then save.\";form.scrollIntoView({behavior:\"smooth\",block:\"center\"})});",
    "byId(\"testSellAuth\").addEventListener(\"click\",testSellAuth);byId(\"sellAuthForm\").addEventListener(\"submit\",async event=>{event.preventDefault();const form=event.currentTarget,message=byId(\"sellAuthNotice\");try{const data=Object.fromEntries(new FormData(form));await api(\"/api/sellauth/config\",{method:\"POST\",body:JSON.stringify(data)});form.elements.apiKey.value=\"\";message.textContent=\"SellAuth settings saved.\";await loadSellAuth()}catch(error){message.textContent=error.message}});",
    "byId(\"removeSellAuth\").addEventListener(\"click\",async()=>{if(!confirm(\"Remove the saved SellAuth API key?\"))return;try{await api(\"/api/sellauth/config\",{method:\"POST\",body:JSON.stringify({clear:true})});byId(\"sellAuthShop\").innerHTML=\"<option value=\\\"\\\">Test connection to load shops</option>\";byId(\"sellAuthNotice\").textContent=\"API key removed.\";await loadSellAuth()}catch(error){byId(\"sellAuthNotice\").textContent=error.message}});",
    "byId(\"productForm\").addEventListener(\"submit\",async event=>{event.preventDefault();const form=event.currentTarget,button=form.querySelector(\"button[type=submit],button:not([type])\");button.disabled=true;noticeEl.textContent=\"Saving product…\";try{const data=Object.fromEntries(new FormData(form));await api(\"/api/products\",{method:\"POST\",body:JSON.stringify(data)});form.reset();noticeEl.textContent=\"Product saved successfully.\";await load()}catch(error){noticeEl.textContent=\"Could not save product: \"+error.message}finally{button.disabled=false}});",
    "loadSellAuth();loadApiConnections();load().catch(error=>{showError(productListEl,'Dashboard failed: '+error.message);showError(historyListEl,'Announcements failed: '+error.message)});",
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
      if (url.pathname === '/api/integrations' && req.method === 'GET') {
        const config = sellAuthConfig();
        const integrations = config.apiKey ? [{ id: 'sellauth', name: 'SellAuth', detail: config.shopId ? 'Shop ID: ' + config.shopId : 'API key saved; shop not selected' }] : [];
        return sendJson(res, 200, { count: integrations.length, integrations });
      }
      if (url.pathname === '/api/integrations/sellauth' && req.method === 'DELETE') {
        delete db.__meta.sellauth;
        save();
        return sendJson(res, 200, { ok: true });
      }
      if (url.pathname === '/api/sellauth/status' && req.method === 'GET') {
        const config = sellAuthConfig();
        return sendJson(res, 200, { configured: Boolean(config.apiKey), shopId: config.shopId || '' });
      }
      if (url.pathname === '/api/sellauth/config' && req.method === 'POST') {
        const body = await readBody(req);
        if (body.clear) {
          delete db.__meta.sellauth;
          save();
          return sendJson(res, 200, { ok: true });
        }
        const apiKey = String(body.apiKey || '').trim();
        const shopId = String(body.shopId || '').trim();
        const existingKey = decryptSellAuthKey();
        const keyToSave = apiKey || existingKey;
        if (!keyToSave) return sendJson(res, 400, { error: 'Paste a SellAuth API key first.' });
        if (apiKey) {
          const shops = await sellAuthRequest(apiKey, '/shops');
          if (!Array.isArray(shops)) return sendJson(res, 502, { error: 'SellAuth returned an unexpected shop list.' });
          if (shopId && !shops.some(shop => String(shop.id) === shopId)) return sendJson(res, 400, { error: 'Selected shop is not available to this API key.' });
        }
        db.__meta.sellauth ||= {};
        if (apiKey) db.__meta.sellauth.apiKey = encryptSellAuthKey(apiKey);
        db.__meta.sellauth.shopId = shopId || db.__meta.sellauth.shopId || '';
        save();
        return sendJson(res, 200, { ok: true });
      }
      if (url.pathname === '/api/sellauth/test' && req.method === 'POST') {
        const body = await readBody(req);
        const apiKey = String(body.apiKey || '').trim() || decryptSellAuthKey();
        if (!apiKey) return sendJson(res, 400, { error: 'Enter your SellAuth API key and try again.' });
        const shops = await sellAuthRequest(apiKey, '/shops');
        if (!Array.isArray(shops)) return sendJson(res, 502, { error: 'SellAuth returned an unexpected shop list.' });
        return sendJson(res, 200, { ok: true, shops: shops.map(shop => ({ id: shop.id, name: shop.name, subdomain: shop.subdomain, url: shop.url })) });
      }
      if (url.pathname === '/api/sellauth/products' && req.method === 'GET') {
        const apiKey = decryptSellAuthKey();
        const shopId = String(sellAuthConfig().shopId || '').trim();
        if (!apiKey) return sendJson(res, 400, { error: 'Save your SellAuth API key first.' });
        if (!shopId) return sendJson(res, 400, { error: 'Select and save a SellAuth shop first.' });
        const payload = await sellAuthRequest(apiKey, '/shops/' + encodeURIComponent(shopId) + '/products');
        const products = Array.isArray(payload) ? payload : (payload.products || payload.data || payload.items || []);
        if (!Array.isArray(products)) return sendJson(res, 502, { error: 'SellAuth returned an unexpected products response.' });
        return sendJson(res, 200, { products });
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
