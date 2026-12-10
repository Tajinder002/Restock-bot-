require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const { startAdmin } = require('./admin');
const {
  Client, GatewayIntentBits, PermissionFlagsBits, ChannelType, EmbedBuilder,
  ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle, SlashCommandBuilder,
  REST, Routes, MessageFlags,
} = require('discord.js');

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const DATA_DIR = process.env.DATA_DIR || __dirname;
const DATA_FILE = path.join(DATA_DIR, 'restock-data.json');
if (!TOKEN || !CLIENT_ID) throw new Error('Set DISCORD_TOKEN and CLIENT_ID in your .env file.');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DEFAULTS = Object.freeze({
  authorText: '{server} • RESTOCK ALERT',
  titleTemplate: '🚀 {product} is BACK IN STOCK!',
  descriptionTemplate: '{message}\n\n🛍️ **Available now — order while stock lasts!**',
  priceLabel: '💰  PRICE', stockLabel: '📦  AVAILABLE STOCK',
  footerText: 'THANK YOU FOR SHOPPING WITH US', color: '22B8CF',
  showServerIcon: true, showTimestamp: true,
});
const FIELDS = {
  authorText: { label: 'Author text', inputLabel: 'Author text (use {server})', max: 256, placeholder: '{server} • RESTOCK ALERT' },
  titleTemplate: { label: 'Title', inputLabel: 'Title (use {product})', max: 256, placeholder: '🚀 {product} is BACK IN STOCK!' },
  descriptionTemplate: { label: 'Description', inputLabel: 'Description (use {message})', max: 4000, paragraph: true, placeholder: 'Your restock announcement text...' },
  priceLabel: { label: 'Price label', inputLabel: 'Price field label', max: 256, placeholder: '💰 PRICE' },
  stockLabel: { label: 'Stock label', inputLabel: 'Stock field label', max: 256, placeholder: '📦 AVAILABLE STOCK' },
  footerText: { label: 'Footer text', inputLabel: 'Footer text', max: 2048, placeholder: 'THANK YOU FOR SHOPPING WITH US' },
  color: { label: 'Embed color', inputLabel: 'Hex color, with or without #', max: 7, placeholder: '#22B8CF' },
};
let db = {};
try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { db = {}; }
function save() { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); }
function cfg(guildId) {
  if (!db[guildId]) db[guildId] = { channelId: null, settings: { ...DEFAULTS } };
  db[guildId].settings = { ...DEFAULTS, ...(db[guildId].settings || {}) };
  return db[guildId];
}
function isAdmin(i) { return i.memberPermissions?.has(PermissionFlagsBits.ManageGuild); }
function replace(text, values) {
  return String(text ?? '').replace(/\{(product|price|stock|message|server)\}/gi, (m, k) => values[k.toLowerCase()] ?? m);
}
function makeEmbed(guild, data, settings) {
  const icon = guild.iconURL({ extension: 'png', size: 128 });
  const values = { ...data, stock: Number(data.stock).toLocaleString(), server: guild.name };
  const color = /^[0-9a-f]{6}$/i.test(settings.color) ? parseInt(settings.color, 16) : 0x22b8cf;
  const e = new EmbedBuilder().setColor(color);
  const author = replace(settings.authorText, values).slice(0, 256).trim();
  const title = replace(settings.titleTemplate, values).slice(0, 256).trim();
  const description = replace(settings.descriptionTemplate, values).slice(0, 4096).trim();
  if (author) e.setAuthor({ name: author, ...(settings.showServerIcon && icon ? { iconURL: icon } : {}) });
  if (title) e.setTitle(title);
  if (description) e.setDescription(description);
  const fields = [];
  const priceLabel = replace(settings.priceLabel, values).slice(0, 256).trim();
  const stockLabel = replace(settings.stockLabel, values).slice(0, 256).trim();
  if (priceLabel) fields.push({ name: priceLabel, value: `**${data.price}**`, inline: true });
  if (stockLabel) fields.push({ name: stockLabel, value: `**${values.stock}**`, inline: true });
  if (fields.length) e.addFields(fields);
  const footer = replace(settings.footerText, values).slice(0, 2048).trim();
  if (footer) e.setFooter({ text: footer });
  if (settings.showTimestamp) e.setTimestamp();
  if (settings.showServerIcon && icon) e.setThumbnail(icon);
  if (data.image) e.setImage(data.image);
  if (!author && !title && !description && !fields.length && !footer && !data.image && !(settings.showServerIcon && icon)) e.setTitle(data.product.slice(0, 256));
  return e;
}
function settingsPanel(guild, notice = '') {
  const s = cfg(guild.id).settings;
  const show = (v, n = 850) => String(v || '').trim() ? (String(v).length > n ? `${String(v).slice(0, n - 3)}...` : String(v)) : '_Hidden_';
  const embed = new EmbedBuilder().setTitle('🛍️ Restock Announcement Settings')
    .setDescription([notice, 'Choose an option below. Changes save automatically.', '', '**Placeholders:** `{product}` `{price}` `{stock}` `{message}` `{server}`'].filter(Boolean).join('\n'))
    .setColor(/^[0-9a-f]{6}$/i.test(s.color) ? parseInt(s.color, 16) : 0x22b8cf)
    .addFields(
      { name: 'Author', value: show(s.authorText) }, { name: 'Title', value: show(s.titleTemplate) },
      { name: 'Description', value: show(s.descriptionTemplate) },
      { name: 'Price label', value: show(s.priceLabel), inline: true }, { name: 'Stock label', value: show(s.stockLabel), inline: true },
      { name: 'Footer', value: show(s.footerText) }, { name: 'Embed color', value: `#${s.color}`, inline: true },
      { name: 'Server icon', value: s.showServerIcon ? 'Shown' : 'Hidden', inline: true },
      { name: 'Timestamp', value: s.showTimestamp ? 'Shown' : 'Hidden', inline: true },
    );
  const menu = new StringSelectMenuBuilder().setCustomId('restock:field').setPlaceholder('Choose what to edit...')
    .addOptions(Object.entries(FIELDS).map(([value, f]) => ({ label: f.label, value, description: `Edit ${f.label.toLowerCase()}` })));
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('restock:icon').setLabel(s.showServerIcon ? 'Hide server icon' : 'Show server icon').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('restock:timestamp').setLabel(s.showTimestamp ? 'Hide timestamp' : 'Show timestamp').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('restock:preview').setLabel('Preview').setEmoji('👁️').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('restock:reset').setLabel('Reset defaults').setStyle(ButtonStyle.Danger),
  );
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu), buttons] };
}
function settingModal(key, value) {
  const f = FIELDS[key];
  const input = new TextInputBuilder().setCustomId('value').setLabel(f.inputLabel.slice(0, 45))
    .setStyle(f.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short).setMaxLength(f.max)
    .setRequired(false).setPlaceholder(f.placeholder);
  if (value) input.setValue(String(value).slice(0, f.max));
  return new ModalBuilder().setCustomId(`restock:modal:${key}`).setTitle(`Edit ${f.label}`.slice(0, 45)).addComponents(new ActionRowBuilder().addComponents(input));
}
const commands = [
  new SlashCommandBuilder().setName('restock').setDescription('Manage restock announcements')
    .addSubcommand(s => s.setName('setup').setDescription('Choose the announcement channel')
      .addChannelOption(o => o.setName('channel').setDescription('Text channel for restock alerts').addChannelTypes(ChannelType.GuildText).setRequired(true)))
    .addSubcommand(s => s.setName('setting').setDescription('Customize the restock announcement embed'))
    .addSubcommand(s => s.setName('post').setDescription('Publish a restock announcement')
      .addStringOption(o => o.setName('product').setDescription('Product name').setRequired(true).setMaxLength(256))
      .addStringOption(o => o.setName('price').setDescription('Product price').setRequired(true).setMaxLength(256))
      .addIntegerOption(o => o.setName('stock').setDescription('Available quantity').setRequired(true).setMinValue(1))
      .addStringOption(o => o.setName('message').setDescription('Announcement message').setMaxLength(1500))
      .addStringOption(o => o.setName('image').setDescription('Product image URL (optional)').setMaxLength(1000))
      .addStringOption(o => o.setName('buy_url').setDescription('Buy Now button URL (optional)').setMaxLength(1000)))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).toJSON(),
];
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// Start the web dashboard independently of Discord command registration.
// This keeps /admin available even if Discord's API is temporarily unavailable.
try {
  startAdmin({ client, db, save, makeEmbed, cfg });
} catch (error) {
  console.error('Admin dashboard failed to start:', error);
}

client.once('ready', async () => {
  console.log(`Logged in as ${client.user.tag}`);
  try {
    await new REST({ version: '10' }).setToken(TOKEN).put(Routes.applicationCommands(CLIENT_ID), { body: commands });
    console.log('Restock slash commands registered.');
  } catch (e) {
    console.error('Command registration failed:', e);
  }
});
client.on('interactionCreate', async i => {
  try {
    if (!i.guild) return;
    const c = cfg(i.guild.id);
    if (i.isChatInputCommand() && i.commandName === 'restock') {
      const sub = i.options.getSubcommand();
      if (!isAdmin(i)) return i.reply({ content: 'You need Manage Server permission.', flags: MessageFlags.Ephemeral });
      if (sub === 'setup') {
        c.channelId = i.options.getChannel('channel', true).id; save();
        return i.reply({ content: `Restock announcements will be posted in <#${c.channelId}>.`, flags: MessageFlags.Ephemeral });
      }
      if (sub === 'setting') return i.reply({ ...settingsPanel(i.guild), flags: MessageFlags.Ephemeral });
      if (sub === 'post') {
        if (!c.channelId) return i.reply({ content: 'Run `/restock setup` first.', flags: MessageFlags.Ephemeral });
        const product = i.options.getString('product', true).trim();
        const price = i.options.getString('price', true).trim();
        const stock = i.options.getInteger('stock', true);
        const message = i.options.getString('message')?.trim() || 'Our product has just been restocked!';
        const rawImage = i.options.getString('image')?.trim() || '';
        const rawBuyUrl = i.options.getString('buy_url')?.trim() || '';
        let image = '';
        if (rawImage) { try { const u = new URL(rawImage); if (!['http:', 'https:'].includes(u.protocol)) throw new Error(); image = u.toString(); } catch { return i.reply({ content: 'Image must be a valid HTTP or HTTPS URL.', flags: MessageFlags.Ephemeral }); } }
        let buyUrl = '';
        if (rawBuyUrl) { try { const u = new URL(rawBuyUrl); if (!['http:', 'https:'].includes(u.protocol)) throw new Error(); buyUrl = u.toString(); } catch { return i.reply({ content: 'Buy URL must be a valid HTTP or HTTPS URL.', flags: MessageFlags.Ephemeral }); } }
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const channel = await i.guild.channels.fetch(c.channelId).catch(() => null);
        if (!channel || channel.type !== ChannelType.GuildText) { c.channelId = null; save(); return i.editReply('Saved announcement channel is missing. Run `/restock setup` again.'); }
        const me = await i.guild.members.fetchMe();
        if (!channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) return i.editReply(`I need View Channel, Send Messages and Embed Links in <#${channel.id}>.`);
        const components = buyUrl ? [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Buy Now').setStyle(ButtonStyle.Link).setURL(buyUrl))] : [];
        const sentMessage = await channel.send({ embeds: [makeEmbed(i.guild, { product, price, stock, message, image }, c.settings)], components, allowedMentions: { parse: [] } });
        db.__meta.history.unshift({ id: sentMessage.id, guildId: i.guild.id, channelId: channel.id, product, price, stock, source: 'manual', createdAt: new Date().toISOString(), messageUrl: sentMessage.url });
        db.__meta.history = db.__meta.history.slice(0, 300);
        save();
        return i.editReply(`Restock announcement for **${product}** posted in <#${channel.id}>.`);
      }
    }
    if (i.isStringSelectMenu() && i.customId === 'restock:field') {
      if (!isAdmin(i)) return i.reply({ content: 'Manage Server permission required.', flags: MessageFlags.Ephemeral });
      const key = i.values[0]; if (!FIELDS[key]) return i.reply({ content: 'Unknown setting.', flags: MessageFlags.Ephemeral });
      return i.showModal(settingModal(key, c.settings[key]));
    }
    if (i.isButton() && i.customId.startsWith('restock:')) {
      if (!isAdmin(i)) return i.reply({ content: 'Manage Server permission required.', flags: MessageFlags.Ephemeral });
      if (i.customId === 'restock:icon') { c.settings.showServerIcon = !c.settings.showServerIcon; save(); return i.update(settingsPanel(i.guild, 'Server icon setting updated.')); }
      if (i.customId === 'restock:timestamp') { c.settings.showTimestamp = !c.settings.showTimestamp; save(); return i.update(settingsPanel(i.guild, 'Timestamp setting updated.')); }
      if (i.customId === 'restock:reset') { c.settings = { ...DEFAULTS }; save(); return i.update(settingsPanel(i.guild, 'Settings reset to defaults.')); }
      if (i.customId === 'restock:preview') {
        const preview = makeEmbed(i.guild, { product: 'Example Product', price: '$19.99', stock: 25, message: 'This is a preview of your restock announcement.', image: '' }, c.settings);
        return i.reply({ embeds: [preview], flags: MessageFlags.Ephemeral });
      }
    }
    if (i.isModalSubmit() && i.customId.startsWith('restock:modal:')) {
      if (!isAdmin(i)) return i.reply({ content: 'Manage Server permission required.', flags: MessageFlags.Ephemeral });
      const key = i.customId.slice('restock:modal:'.length); if (!FIELDS[key]) return i.reply({ content: 'Unknown setting.', flags: MessageFlags.Ephemeral });
      let value = i.fields.getTextInputValue('value').trim();
      if (key === 'color') { value = value.replace(/^#/, ''); if (!/^[0-9a-f]{6}$/i.test(value)) return i.reply({ content: 'Enter a valid 6-digit HEX color, such as #22B8CF.', flags: MessageFlags.Ephemeral }); value = value.toUpperCase(); }
      c.settings[key] = value; save();
      return i.reply({ ...settingsPanel(i.guild, `${FIELDS[key].label} saved.`), flags: MessageFlags.Ephemeral });
    }
  } catch (e) {
    console.error('Restock interaction error:', e);
    const msg = { content: 'Something went wrong while handling this restock action. Check the bot console.', flags: MessageFlags.Ephemeral };
    if (i.deferred || i.replied) await i.followUp(msg).catch(() => {}); else await i.reply(msg).catch(() => {});
  }
});
client.login(TOKEN);