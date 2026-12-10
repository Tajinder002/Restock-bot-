# Restock Announcement Bot v2

Discord.js v14 bot with automatic restock webhooks, Buy Now buttons and a password-protected admin dashboard.

## Deploy on Railway

1. Create a Railway project and deploy this GitHub repository.
2. In the service Variables tab, add:
   - `DISCORD_TOKEN` — your Discord bot token
   - `CLIENT_ID` — your Discord application ID
   - `ADMIN_USER` — dashboard username
   - `ADMIN_PASSWORD` — a long unique password
   - `WEBHOOK_SECRET` — a long random webhook secret
   - `DATA_DIR=/app/data`
   - `DASHBOARD_HOST=0.0.0.0`
3. Railway provides the `PORT` variable. The dashboard listens on it automatically; do not hard-code a port.
4. Generate a public domain for the Railway service in Networking. Use that HTTPS domain for the store webhook URL: `https://YOUR-RAILWAY-DOMAIN/webhook/restock`.
5. Add a Railway Volume mounted at `/app/data` so product configuration and announcement history survive redeploys/restarts.

The dashboard is served at `https://YOUR-RAILWAY-DOMAIN/admin`. Protect it with the dashboard credentials and keep the password secret. The webhook endpoint is authenticated separately by `WEBHOOK_SECRET`.

## Requirements
- Node.js 20.11.0+
- Discord application and bot token
- A store/platform that can send inventory webhooks, or an integration that forwards stock events

## Install
1. Clone the repository.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and fill in the values.
4. Keep `DASHBOARD_HOST=127.0.0.1` unless remote access is protected by HTTPS/reverse proxy or a private VPN.
5. Run `npm start`.

## Discord commands
- `/restock setup channel:#channel` — configure the default announcement channel.
- `/restock setting` — customize the embed.
- `/restock post product price stock [message] [image] [buy_url]` — post manually; `buy_url` adds a Buy Now link button.

The bot needs View Channel, Send Messages and Embed Links in announcement channels. Commands require Manage Server.

## Admin dashboard
Open `http://127.0.0.1:3000/admin` on the machine running the bot. Enter `ADMIN_USER` and `ADMIN_PASSWORD` when prompted.

Register each product with its store product/SKU ID, name, price, Discord server ID, announcement channel ID and optional Buy URL/image. The dashboard shows product stock state and recent announcement history.

Do not expose the dashboard directly to the public internet. Use HTTPS and network access controls for remote access.

## Automatic restock webhook
Configure your store to POST to `https://YOUR_HOST/webhook/restock`.

Headers:
- `Content-Type: application/json`
- `x-restock-secret: YOUR_WEBHOOK_SECRET`

Example JSON body:
```json
{
  "productId": "SKU-123",
  "product": "Example Product",
  "price": "$19.99",
  "stock": 12,
  "inStock": true,
  "buyUrl": "https://store.example/products/example",
  "image": "https://store.example/images/example.png",
  "message": "Back in stock!"
}
```

A notification is sent only when a product changes from unavailable to available. Send an event with `stock: 0` or `inStock: false` when it sells out, so a later restock can trigger again.

This is a generic webhook receiver, not a crawler for arbitrary websites. Your store must support outgoing webhooks or an integration must forward stock events to this endpoint.

## Security and storage
- Product settings and announcement history are stored in `DATA_DIR/restock-data.json`.
- Never commit `.env`.
- Use unique, long values for `ADMIN_PASSWORD` and `WEBHOOK_SECRET`.
- Keep the dashboard on localhost unless protected by HTTPS and access controls.
