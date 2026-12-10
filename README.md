# Restock Announcement Bot

A Discord.js v14 bot for posting customizable restock announcements.

## Railway setup

1. Deploy this repository from GitHub.
2. In Railway Variables, add only:
   - `DISCORD_TOKEN` — your Discord bot token.
3. Generate a Railway public domain only if you need to access the service logs or status page. This bot does not host a dashboard or webhook server.

No Client ID is required. The bot reads its application ID from Discord after login and registers its slash commands automatically.

## Discord commands

- `/restock setup channel:#channel` — choose where announcements are posted.
- `/restock setting` — customize the announcement embed.
- `/restock post product price stock [message] [image] [buy_url]` — publish an announcement. The optional Buy Now URL creates a button.

Commands require Manage Server permission. The bot needs View Channel, Send Messages and Embed Links in the announcement channel.

## Data

Guild settings and announcement history are saved in `restock-data.json` beside the bot code. On hosts with temporary filesystems, data may reset when the service is redeployed or restarted. A persistent volume is optional; no environment variable is needed for it.

## Requirements

- Node.js 20.11.0+
- A Discord bot token with the required bot permissions and application command scope
