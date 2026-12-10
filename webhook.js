const http = require('node:http');
const crypto = require('node:crypto');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType,
  PermissionFlagsBits,
} = require('discord.js');

function startWebhook({ client, db, save, makeEmbed, cfg }) {
  const secret = process.env.WEBHOOK_SECRET || '';
  const host = process.env.DASHBOARD_HOST || '0.0.0.0';
  const port = Number(process.env.PORT || process.env.DASHBOARD_PORT || 3000);

  db.__meta ||= { products: {}, history: [] };
  db.__meta.products ||= {};
  db.__meta.history ||= [];
  if (db.__meta.sellauth) {
    delete db.__meta.sellauth;
    save();
  }

  const sendJson = (res, status, value) => {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    });
    res.end(JSON.stringify(value));
  };

  const readBody = req => new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 65536) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try { resolve(JSON.parse(raw || '{}')); }
      catch { reject(new Error('Invalid JSON')); }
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
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) ? url.toString() : '';
    } catch {
      return '';
    }
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');

      if (url.pathname !== '/webhook/restock' || req.method !== 'POST') {
        return sendJson(res, 404, { error: 'Not found' });
      }
      if (!secret) {
        return sendJson(res, 503, { error: 'Set WEBHOOK_SECRET to enable automatic alerts.' });
      }
      if (!safeEqual(req.headers['x-restock-secret'] || '', secret)) {
        return sendJson(res, 401, { error: 'Unauthorized' });
      }

      const body = await readBody(req);
      const id = String(body.productId || body.sku || '').trim();
      const product = db.__meta.products[id];
      if (!id || !product || !product.enabled) {
        return sendJson(res, 404, { error: 'Unknown or disabled productId.' });
      }

      const stock = Number(body.stock ?? 0);
      if (!Number.isFinite(stock) || stock < 0) {
        return sendJson(res, 400, { error: 'stock must be a non-negative number.' });
      }

      const nowAvailable = body.inStock === undefined ? stock > 0 : Boolean(body.inStock);
      const shouldNotify = !product.inStock && nowAvailable;
      product.inStock = shouldNotify ? false : nowAvailable;
      product.lastStock = stock;
      product.lastCheckedAt = new Date().toISOString();
      if (body.price !== undefined) product.price = String(body.price).slice(0, 100);
      if (body.buyUrl && validUrl(body.buyUrl)) product.buyUrl = validUrl(body.buyUrl);
      if (body.image && validUrl(body.image)) product.image = validUrl(body.image);
      save();

      if (!shouldNotify) {
        return sendJson(res, 200, { ok: true, notified: false });
      }

      const guild = await client.guilds.fetch(product.guildId);
      const channel = await guild.channels.fetch(product.channelId);
      if (!channel || channel.type !== ChannelType.GuildText) {
        return sendJson(res, 502, { error: 'Configured channel unavailable.' });
      }

      const me = await guild.members.fetchMe();
      if (!channel.permissionsFor(me)?.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
      ])) {
        return sendJson(res, 502, { error: 'Bot lacks channel permissions.' });
      }

      const data = {
        product: String(body.product || product.name).slice(0, 256),
        price: product.price || 'Check store',
        stock,
        message: String(body.message || 'This product is back in stock!').slice(0, 1500),
        image: product.image || '',
      };
      const components = product.buyUrl
        ? [new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setLabel('Buy Now')
              .setStyle(ButtonStyle.Link)
              .setURL(product.buyUrl),
          )]
        : [];

      const message = await channel.send({
        embeds: [makeEmbed(guild, data, cfg(product.guildId).settings)],
        components,
        allowedMentions: { parse: [] },
      });

      db.__meta.history.unshift({
        id: message.id,
        guildId: product.guildId,
        channelId: product.channelId,
        product: data.product,
        price: data.price,
        stock,
        source: 'webhook',
        createdAt: new Date().toISOString(),
        messageUrl: message.url,
      });
      db.__meta.history = db.__meta.history.slice(0, 300);
      product.inStock = true;
      save();

      return sendJson(res, 200, {
        ok: true,
        notified: true,
        messageUrl: message.url,
      });
    } catch (error) {
      console.error('Restock webhook error:', error);
      return sendJson(res, 400, { error: error.message || 'Request failed' });
    }
  });

  server.listen(port, host, () => {
    console.log('Restock webhook listening on ' + host + ':' + port + '/webhook/restock');
    if (!secret) {
      console.warn('Automatic restock notifications disabled: set WEBHOOK_SECRET in .env.');
    }
  });

  return server;
}

module.exports = { startWebhook };
