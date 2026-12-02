/**
 * ✦ PLUTO ✦  — all-in-one moderation & utility bot
 * Moderation (ban/kick/warn/cases) • Giveaways • Music • Counting • Info
 *
 * Requires Node 18+ and discord.js v14.
 * Install:  npm i discord.js dotenv
 *           (music, optional) npm i @discordjs/voice play-dl opusscript libsodium-wrappers ffmpeg-static
 * .env:     TOKEN=your_bot_token   (DISCORD_TOKEN also works)
 *           GUILD_ID=optional_server_id_for_instant_command_updates
 *           OWNER_IDS=optional,comma,separated,user_ids
 *           MAINTENANCE_MODE=false
 */

// Works whether your project is CommonJS or "type": "module" — paste it anywhere and run it.
(async () => {
try { await import('dotenv/config'); } catch { /* dotenv optional — host env vars work too */ }
const fs = await import('node:fs');
const path = await import('node:path');
const os = await import('node:os');
const {
  Client, GatewayIntentBits, EmbedBuilder, SlashCommandBuilder, REST, Routes,
  PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType,
  ActivityType, Collection, MessageFlags, Events, version: djsVersion,
} = await import('discord.js');

// Music libraries are optional: if they aren't installed, everything else still works.
let voice = null, play = null;
try {
  voice = await import('@discordjs/voice');
  const pd = await import('play-dl');
  play = pd.default ?? pd;
} catch {
  console.warn('✦ Music disabled — run: npm i @discordjs/voice play-dl opusscript libsodium-wrappers ffmpeg-static');
}
const {
  joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus,
  VoiceConnectionStatus, entersState, NoSubscriberBehavior,
} = voice ?? {};

const TOKEN = process.env.TOKEN || process.env.DISCORD_TOKEN;

const BOT_VERSION = '1.0.0';
const EPHEMERAL = MessageFlags.Ephemeral;

// ───────────────────────────── Config ────────────────────────────────────────
const CONFIG = {
  // Owners can bypass cooldowns and still use the bot in maintenance mode.
  // .env: OWNER_IDS=123,456   MAINTENANCE_MODE=true
  owners: (process.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean),
  maintenanceMode: process.env.MAINTENANCE_MODE === 'true',

  // Default wait between command uses, in seconds (owners bypass).
  defaultCooldown: 3,

  // status: 'online' | 'idle' | 'dnd' | 'invisible'
  // type: ActivityType.Playing | Listening | Watching | Competing | Custom
  // (for Custom, the visible text is `state`, and `name` is just required by Discord)
  presence: {
    status: 'online',
    activities: [{ name: 'over the cosmos ✦ /help', type: ActivityType.Watching }],
  },

  giveaways: {
    defaultDuration: 864e5,   // 24 hours (used when /giveaway start has no duration)
    minDuration: 3e5,         // 5 minutes
    maxDuration: 2592e6,      // 30 days
    minWinners: 1,
    maxWinners: 10,
  },

  // Set any feature to false to turn it (and its commands) off globally.
  features: { moderation: true, giveaways: true, music: !!voice, counting: true, info: true },

  messages: {
    noPermission: 'You do not have permission to use this command.',
    cooldownActive: 'Please wait **{time}** before using this command again.',
    errorOccurred: 'Something went wrong while running that. Please try again!',
    commandDisabled: 'This command has been disabled.',
    maintenanceMode: 'Pluto is in maintenance mode right now — check back soon ✦',
  },
};

const getMsg = (key, repl = {}) =>
  Object.entries(repl).reduce((m, [k, v]) => m.replaceAll(`{${k}}`, String(v)), CONFIG.messages[key] ?? key);

const CATEGORY_OF = {
  ban: 'moderation', unban: 'moderation', kick: 'moderation', warn: 'moderation', warnings: 'moderation',
  case: 'moderation', cases: 'moderation', setlogs: 'moderation',
  giveaway: 'giveaways',
  play: 'music', skip: 'music', stop: 'music', pause: 'music', resume: 'music', volume: 'music',
  loop: 'music', nowplaying: 'music', queue: 'music',
  counting: 'counting',
  serverinfo: 'info', botinfo: 'info', help: 'info',
};
const featureOn = (cmdName) => CONFIG.features[CATEGORY_OF[cmdName] ?? 'info'] !== false;
const isOwner = (id) => CONFIG.owners.includes(String(id));
const cooldowns = new Map();

// ───────────────────────────── Aesthetic palette ─────────────────────────────
const COLORS = {
  primary:  0xA78BFA, // soft violet (Pluto's signature)
  success:  0x86EFAC, // mint
  error:    0xFB7185, // rose
  warn:     0xFCD34D, // honey
  info:     0x93C5FD, // sky
  ban:      0xF43F5E, // crimson-rose
  kick:     0xFB923C, // apricot
  unban:    0x6EE7B7, // seafoam
  music:    0xC084FC, // orchid
  giveaway: 0xF9A8D4, // bubblegum
  counting: 0x67E8F9, // aqua
  muted:    0x94A3B8, // slate
};

const base = (color = COLORS.primary) =>
  new EmbedBuilder().setColor(color).setFooter({ text: 'Pluto ✦' }).setTimestamp();
const errorEmbed = (desc) => base(COLORS.error).setTitle('✦ Oops').setDescription(desc);
const successEmbed = (desc) => base(COLORS.success).setDescription(`✦ ${desc}`);

// ───────────────────────────── Tiny JSON database ────────────────────────────
const DB_PATH = path.join(process.cwd(), 'pluto-data.json');
let db = { guilds: {}, giveaways: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(DB_PATH, 'utf8')) }; } catch { /* first run */ }

let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFile(DB_PATH, JSON.stringify(db, null, 2), (err) => err && console.error('Save failed:', err));
  }, 400);
}
function gd(guildId) {
  return (db.guilds[guildId] ??= {
    caseCounter: 0,
    cases: [],
    logChannel: null,
    counting: { channelId: null, count: 0, lastUserId: null, highScore: 0, totalCorrect: 0, ruins: 0 },
  });
}

// ───────────────────────────── Helpers ───────────────────────────────────────
function parseDuration(str) {
  const units = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 };
  let total = 0, matched = false;
  for (const m of str.toLowerCase().matchAll(/(\d+)\s*([smhdw])/g)) {
    total += parseInt(m[1], 10) * units[m[2]];
    matched = true;
  }
  return matched ? total : null;
}
function formatUptime(ms) {
  const s = Math.floor(ms / 1000);
  const parts = [[Math.floor(s / 86400), 'd'], [Math.floor(s / 3600) % 24, 'h'], [Math.floor(s / 60) % 60, 'm'], [s % 60, 's']];
  return parts.filter(([v]) => v > 0).map(([v, u]) => `${v}${u}`).join(' ') || '0s';
}
function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
const ts = (ms, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;
const trunc = (str, n) => (str.length > n ? str.slice(0, n - 1) + '…' : str);

// ───────────────────────────── Client ────────────────────────────────────────
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // needed for counting (enable in Developer Portal)
    GatewayIntentBits.GuildVoiceStates,
  ],
});

// ═════════════════════════════════════════════════════════════════════════════
//  MODERATION — cases, ban, kick, warn, unban
// ═════════════════════════════════════════════════════════════════════════════
const CASE_META = {
  ban:   { emoji: '🔨', color: COLORS.ban,   label: 'Ban' },
  kick:  { emoji: '👢', color: COLORS.kick,  label: 'Kick' },
  warn:  { emoji: '⚠️', color: COLORS.warn,  label: 'Warning' },
  unban: { emoji: '🕊️', color: COLORS.unban, label: 'Unban' },
};

function caseEmbed(c) {
  const meta = CASE_META[c.type];
  return base(meta.color)
    .setTitle(`${meta.emoji} Case #${c.id} • ${meta.label}`)
    .setDescription(
      `**User** › ${c.userTag} (\`${c.userId}\`)\n` +
      `**Moderator** › ${c.modTag} (<@${c.modId}>)\n` +
      `**When** › ${ts(c.createdAt, 'f')} (${ts(c.createdAt)})\n` +
      `**Reason** › ${c.reason}`
    );
}

async function createCase(guild, data) {
  const d = gd(guild.id);
  const entry = { id: ++d.caseCounter, ...data, createdAt: Date.now() };
  d.cases.push(entry);
  save();
  if (d.logChannel) {
    const ch = await guild.channels.fetch(d.logChannel).catch(() => null);
    ch?.send({ embeds: [caseEmbed(entry)] }).catch(() => {});
  }
  return entry;
}

async function dmUser(user, embed) {
  try { await user.send({ embeds: [embed] }); return true; } catch { return false; }
}

function hierarchyError(i, target, action, needBotRank = true) {
  if (!target) return null; // not in server (e.g. banning by ID)
  if (target.id === i.user.id) return `You can't ${action} yourself.`;
  if (target.id === client.user.id) return `I can't ${action} myself!`;
  if (target.id === i.guild.ownerId) return `You can't ${action} the server owner.`;
  if (i.user.id !== i.guild.ownerId && target.roles.highest.position >= i.member.roles.highest.position)
    return 'That member has a role equal to or higher than yours.';
  if (needBotRank && target.roles.highest.position >= i.guild.members.me.roles.highest.position)
    return `That member's top role is higher than or equal to mine, so I can't ${action} them.`;
  return null;
}

const modDM = (guild, type, reason, caseId) => {
  const meta = CASE_META[type];
  const verb = { ban: 'banned from', kick: 'kicked from', warn: 'warned in' }[type];
  return base(meta.color)
    .setTitle(`${meta.emoji} You were ${verb} ${guild.name}`)
    .setDescription(`**Reason** › ${reason}\n**Case** › #${caseId}`)
    .setThumbnail(guild.iconURL());
};

const modReply = (c, extra = '') => caseEmbed(c).setDescription(caseEmbed(c).data.description + extra);

// ═════════════════════════════════════════════════════════════════════════════
//  GIVEAWAYS
// ═════════════════════════════════════════════════════════════════════════════
function giveawayEmbed(gw) {
  const winnersText = gw.winnerIds?.length ? gw.winnerIds.map((id) => `<@${id}>`).join(', ') : 'No valid entries 😢';
  if (gw.ended) {
    return base(COLORS.muted)
      .setTitle(`🎁 ${gw.prize}`)
      .setDescription(
        `**Giveaway ended** ${ts(gw.endsAt)}\n\n` +
        `**Winner${gw.winnerIds.length === 1 ? '' : 's'}** › ${winnersText}\n` +
        `**Hosted by** › <@${gw.hostId}>\n**Entries** › ${gw.entries.length}`
      );
  }
  return base(COLORS.giveaway)
    .setTitle(`🎁 ${gw.prize}`)
    .setDescription(
      `Press the button below to enter!\n\n` +
      `**Ends** › ${ts(gw.endsAt)} (${ts(gw.endsAt, 'f')})\n` +
      `**Hosted by** › <@${gw.hostId}>\n` +
      `**Winners** › ${gw.winners}\n**Entries** › ${gw.entries.length}`
    );
}
const giveawayRow = (gw) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('pluto_gw_enter').setLabel('Enter').setEmoji('🎉')
      .setStyle(ButtonStyle.Primary).setDisabled(gw.ended)
  );

async function endGiveaway(gw, { reroll = false } = {}) {
  const pool = [...gw.entries];
  const winners = [];
  while (winners.length < gw.winners && pool.length) winners.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  gw.ended = true;
  gw.winnerIds = winners;
  save();

  const channel = await client.channels.fetch(gw.channelId).catch(() => null);
  if (!channel) return winners;
  const msg = await channel.messages.fetch(gw.messageId).catch(() => null);
  if (msg) await msg.edit({ embeds: [giveawayEmbed(gw)], components: [giveawayRow(gw)] }).catch(() => {});

  const announce = base(winners.length ? COLORS.giveaway : COLORS.muted)
    .setTitle(reroll ? '🔁 Giveaway rerolled!' : '🎉 Giveaway ended!')
    .setDescription(
      winners.length
        ? `Congratulations ${winners.map((id) => `<@${id}>`).join(', ')}!\nYou won **${gw.prize}** ✨`
        : `Nobody entered **${gw.prize}** 😢`
    );
  await channel.send({
    content: winners.map((id) => `<@${id}>`).join(' ') || undefined,
    embeds: [announce],
    reply: { messageReference: gw.messageId, failIfNotExists: false },
  }).catch(() => {});
  return winners;
}

async function handleGiveawayButton(i) {
  const gw = db.giveaways[i.message.id];
  if (!gw || gw.ended)
    return i.reply({ embeds: [errorEmbed('This giveaway has already ended.')], flags: EPHEMERAL });
  const idx = gw.entries.indexOf(i.user.id);
  const joined = idx === -1;
  if (joined) gw.entries.push(i.user.id); else gw.entries.splice(idx, 1);
  save();
  await i.reply({
    embeds: [base(joined ? COLORS.success : COLORS.warn).setDescription(joined ? "🎉 You're in! Good luck ✨" : '👋 You left the giveaway.')],
    flags: EPHEMERAL,
  });
  i.message.edit({ embeds: [giveawayEmbed(gw)] }).catch(() => {});
}

// ═════════════════════════════════════════════════════════════════════════════
//  MUSIC
// ═════════════════════════════════════════════════════════════════════════════
const queues = new Map();

function createQueue(i, voiceChannel) {
  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId: voiceChannel.guild.id,
    adapterCreator: voiceChannel.guild.voiceAdapterCreator,
    selfDeaf: true,
  });
  const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
  connection.subscribe(player);

  const q = {
    guildId: voiceChannel.guild.id, textChannel: i.channel, connection, player,
    songs: [], loop: 'off', volume: 50, resource: null, idleTimer: null, skipped: false,
  };

  player.on(AudioPlayerStatus.Idle, () => onSongEnd(q));
  player.on('error', (err) => {
    console.error('Player error:', err.message);
    q.textChannel.send({ embeds: [errorEmbed(`Playback error: ${trunc(err.message, 200)}`)] }).catch(() => {});
  });
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch { destroyQueue(q.guildId); }
  });

  queues.set(q.guildId, q);
  return q;
}

function destroyQueue(guildId) {
  const q = queues.get(guildId);
  if (!q) return;
  clearTimeout(q.idleTimer);
  q.songs = [];
  try { q.player.stop(true); } catch {}
  try { q.connection.destroy(); } catch {}
  queues.delete(guildId);
}

function onSongEnd(q) {
  const finished = q.songs.shift();
  if (finished) {
    if (q.loop === 'track' && !q.skipped) q.songs.unshift(finished);
    else if (q.loop === 'queue') q.songs.push(finished);
  }
  q.skipped = false;
  if (q.songs.length) return playSong(q, true);

  q.textChannel.send({ embeds: [base(COLORS.music).setDescription('🎶 The queue has finished. Add more with `/play`!')] }).catch(() => {});
  clearTimeout(q.idleTimer);
  q.idleTimer = setTimeout(() => {
    q.textChannel.send({ embeds: [base(COLORS.muted).setDescription('💤 Left the voice channel due to inactivity.')] }).catch(() => {});
    destroyQueue(q.guildId);
  }, 120_000);
}

async function playSong(q, announce = true) {
  const song = q.songs[0];
  try {
    const stream = await play.stream(song.url, { quality: 2 });
    const resource = createAudioResource(stream.stream, { inputType: stream.type, inlineVolume: true });
    resource.volume.setVolume(q.volume / 100);
    q.resource = resource;
    q.player.play(resource);
    if (announce) q.textChannel.send({ embeds: [songEmbed(song, 'Now Playing')] }).catch(() => {});
  } catch (err) {
    console.error('Stream error:', err.message);
    q.textChannel.send({ embeds: [errorEmbed(`Couldn't play **${trunc(song.title, 80)}** — skipping.`)] }).catch(() => {});
    q.songs.shift();
    if (q.songs.length) return playSong(q, true);
    q.skipped = false;
  }
}

function songEmbed(song, heading) {
  const e = base(COLORS.music)
    .setAuthor({ name: `♪ ${heading}` })
    .setTitle(trunc(song.title, 250))
    .setURL(song.url)
    .addFields(
      { name: 'Duration', value: song.duration, inline: true },
      { name: 'Requested by', value: `<@${song.requestedBy}>`, inline: true },
    );
  if (song.thumbnail) e.setThumbnail(song.thumbnail);
  return e;
}

function progressBar(elapsedMs, totalSec) {
  const size = 14;
  const pos = totalSec ? Math.min(size - 1, Math.floor((elapsedMs / (totalSec * 1000)) * size)) : 0;
  return '▬'.repeat(pos) + '🔘' + '▬'.repeat(size - 1 - pos);
}

const toSong = (v, userId) => ({
  title: v.title || 'Unknown title',
  url: v.url,
  duration: v.durationRaw || fmtTime(v.durationInSec || 0),
  durationSec: v.durationInSec || 0,
  thumbnail: v.thumbnails?.[0]?.url,
  requestedBy: userId,
});

async function resolveSongs(query, userId) {
  const kind = play.yt_validate(query);
  if (kind === 'video') {
    const info = await play.video_basic_info(query);
    return [toSong(info.video_details, userId)];
  }
  if (kind === 'playlist') {
    const pl = await play.playlist_info(query, { incomplete: true });
    const vids = await pl.all_videos();
    return vids.slice(0, 50).map((v) => toSong(v, userId));
  }
  const results = await play.search(query, { limit: 1, source: { youtube: 'video' } });
  return results.length ? [toSong(results[0], userId)] : [];
}

function voiceCheck(i, requireQueue = true) {
  const vc = i.member.voice?.channel;
  if (!vc) return { error: 'Join a voice channel first!' };
  const q = queues.get(i.guildId);
  if (requireQueue && !q) return { error: 'Nothing is playing right now.' };
  if (q && q.connection.joinConfig.channelId !== vc.id)
    return { error: `I'm already playing in <#${q.connection.joinConfig.channelId}>.` };
  return { vc, q };
}

// ═════════════════════════════════════════════════════════════════════════════
//  COMMANDS
// ═════════════════════════════════════════════════════════════════════════════
const commands = new Collection();
const add = (data, execute) => commands.set(data.name, { data, execute });
const guildOnly = (b) => b.setDMPermission(false);

// ───────── /ban ─────────
add(
  guildOnly(new SlashCommandBuilder().setName('ban').setDescription('Ban a member from the server')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption((o) => o.setName('user').setDescription('Who to ban').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Why they are being banned').setMaxLength(500))
    .addIntegerOption((o) => o.setName('delete_days').setDescription('Days of their messages to delete (0-7)').setMinValue(0).setMaxValue(7))),
  async (i) => {
    const user = i.options.getUser('user');
    const member = i.options.getMember('user');
    const reason = i.options.getString('reason') ?? 'No reason provided';
    const days = i.options.getInteger('delete_days') ?? 0;

    const err = hierarchyError(i, member, 'ban');
    if (err) return i.reply({ embeds: [errorEmbed(err)], flags: EPHEMERAL });
    if (member && !member.bannable) return i.reply({ embeds: [errorEmbed("I don't have permission to ban that member.")], flags: EPHEMERAL });

    await i.deferReply();
    const pending = await createCase(i.guild, { type: 'ban', userId: user.id, userTag: user.tag, modId: i.user.id, modTag: i.user.tag, reason });
    const dmd = member ? await dmUser(user, modDM(i.guild, 'ban', reason, pending.id)) : false;
    try {
      await i.guild.members.ban(user, { reason: `${i.user.tag}: ${reason}`, deleteMessageSeconds: days * 86400 });
    } catch (e) {
      const d = gd(i.guild.id); d.cases = d.cases.filter((c) => c.id !== pending.id); save();
      return i.editReply({ embeds: [errorEmbed(`Couldn't ban that user: ${e.message}`)] });
    }
    await i.editReply({ embeds: [modReply(pending, `\n**DM sent** › ${dmd ? 'Yes' : 'No (DMs closed)'}`)] });
  }
);

// ───────── /unban ─────────
add(
  guildOnly(new SlashCommandBuilder().setName('unban').setDescription('Unban a user by ID')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addStringOption((o) => o.setName('user_id').setDescription('The ID of the banned user').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason for the unban').setMaxLength(500))),
  async (i) => {
    const id = i.options.getString('user_id').trim();
    const reason = i.options.getString('reason') ?? 'No reason provided';
    const ban = await i.guild.bans.fetch(id).catch(() => null);
    if (!ban) return i.reply({ embeds: [errorEmbed("That user isn't banned (or the ID is invalid).")], flags: EPHEMERAL });
    await i.guild.members.unban(id, `${i.user.tag}: ${reason}`);
    const c = await createCase(i.guild, { type: 'unban', userId: id, userTag: ban.user.tag, modId: i.user.id, modTag: i.user.tag, reason });
    await i.reply({ embeds: [caseEmbed(c)] });
  }
);

// ───────── /kick ─────────
add(
  guildOnly(new SlashCommandBuilder().setName('kick').setDescription('Kick a member from the server')
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .addUserOption((o) => o.setName('user').setDescription('Who to kick').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Why they are being kicked').setMaxLength(500))),
  async (i) => {
    const user = i.options.getUser('user');
    const member = i.options.getMember('user');
    const reason = i.options.getString('reason') ?? 'No reason provided';
    if (!member) return i.reply({ embeds: [errorEmbed("That user isn't in this server.")], flags: EPHEMERAL });
    const err = hierarchyError(i, member, 'kick');
    if (err) return i.reply({ embeds: [errorEmbed(err)], flags: EPHEMERAL });
    if (!member.kickable) return i.reply({ embeds: [errorEmbed("I don't have permission to kick that member.")], flags: EPHEMERAL });

    await i.deferReply();
    const c = await createCase(i.guild, { type: 'kick', userId: user.id, userTag: user.tag, modId: i.user.id, modTag: i.user.tag, reason });
    const dmd = await dmUser(user, modDM(i.guild, 'kick', reason, c.id));
    try {
      await member.kick(`${i.user.tag}: ${reason}`);
    } catch (e) {
      const d = gd(i.guild.id); d.cases = d.cases.filter((x) => x.id !== c.id); save();
      return i.editReply({ embeds: [errorEmbed(`Couldn't kick that member: ${e.message}`)] });
    }
    await i.editReply({ embeds: [modReply(c, `\n**DM sent** › ${dmd ? 'Yes' : 'No (DMs closed)'}`)] });
  }
);

// ───────── /warn ─────────
add(
  guildOnly(new SlashCommandBuilder().setName('warn').setDescription('Warn a member')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('user').setDescription('Who to warn').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Why they are being warned').setRequired(true).setMaxLength(500))),
  async (i) => {
    const user = i.options.getUser('user');
    const member = i.options.getMember('user');
    const reason = i.options.getString('reason');
    if (user.bot) return i.reply({ embeds: [errorEmbed("You can't warn a bot.")], flags: EPHEMERAL });
    const err = hierarchyError(i, member, 'warn', false);
    if (err) return i.reply({ embeds: [errorEmbed(err)], flags: EPHEMERAL });

    await i.deferReply();
    const c = await createCase(i.guild, { type: 'warn', userId: user.id, userTag: user.tag, modId: i.user.id, modTag: i.user.tag, reason });
    const total = gd(i.guild.id).cases.filter((x) => x.type === 'warn' && x.userId === user.id).length;
    const dmd = await dmUser(user, modDM(i.guild, 'warn', reason, c.id).setFooter({ text: `Pluto ✦ • Total warnings: ${total}` }));
    await i.editReply({ embeds: [modReply(c, `\n**Total warnings** › ${total}\n**DM sent** › ${dmd ? 'Yes' : 'No (DMs closed)'}`)] });
  }
);

// ───────── /warnings ─────────
add(
  guildOnly(new SlashCommandBuilder().setName('warnings').setDescription("View a member's warnings")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('user').setDescription('Whose warnings to view').setRequired(true))),
  async (i) => {
    const user = i.options.getUser('user');
    const warns = gd(i.guildId).cases.filter((c) => c.type === 'warn' && c.userId === user.id);
    const e = base(COLORS.warn).setAuthor({ name: user.tag, iconURL: user.displayAvatarURL() }).setTitle(`⚠️ Warnings (${warns.length})`);
    e.setDescription(
      warns.length
        ? warns.slice(-10).reverse().map((c) => `**#${c.id}** • ${ts(c.createdAt)} • by <@${c.modId}>\n╰ ${trunc(c.reason, 120)}`).join('\n\n')
        : 'No warnings — squeaky clean ✨'
    );
    await i.reply({ embeds: [e] });
  }
);

// ───────── /case ─────────
add(
  guildOnly(new SlashCommandBuilder().setName('case').setDescription('Look up a single moderation case')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addIntegerOption((o) => o.setName('id').setDescription('Case number').setRequired(true).setMinValue(1))),
  async (i) => {
    const c = gd(i.guildId).cases.find((x) => x.id === i.options.getInteger('id'));
    if (!c) return i.reply({ embeds: [errorEmbed('No case found with that number.')], flags: EPHEMERAL });
    await i.reply({ embeds: [caseEmbed(c)] });
  }
);

// ───────── /cases ─────────
add(
  guildOnly(new SlashCommandBuilder().setName('cases').setDescription('List recent moderation cases')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('user').setDescription('Only show cases for this user'))
    .addStringOption((o) => o.setName('type').setDescription('Only show this type')
      .addChoices({ name: 'Ban', value: 'ban' }, { name: 'Kick', value: 'kick' }, { name: 'Warn', value: 'warn' }, { name: 'Unban', value: 'unban' }))),
  async (i) => {
    const user = i.options.getUser('user');
    const type = i.options.getString('type');
    let list = gd(i.guildId).cases;
    if (user) list = list.filter((c) => c.userId === user.id);
    if (type) list = list.filter((c) => c.type === type);
    const shown = list.slice(-10).reverse();
    const e = base(COLORS.primary).setTitle(`📒 Cases${user ? ` • ${user.tag}` : ''}`)
      .setDescription(
        shown.length
          ? shown.map((c) => `**#${c.id}** ${CASE_META[c.type].emoji} **${CASE_META[c.type].label}** — <@${c.userId}> • ${ts(c.createdAt)}\n╰ ${trunc(c.reason, 70)}`).join('\n')
          : 'No cases found ✨'
      )
      .setFooter({ text: `Pluto ✦ • Showing ${shown.length} of ${list.length}` });
    await i.reply({ embeds: [e] });
  }
);

// ───────── /setlogs ─────────
add(
  guildOnly(new SlashCommandBuilder().setName('setlogs').setDescription('Set the channel where new cases are logged')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addChannelOption((o) => o.setName('channel').setDescription('Log channel').addChannelTypes(ChannelType.GuildText).setRequired(true))),
  async (i) => {
    const ch = i.options.getChannel('channel');
    gd(i.guildId).logChannel = ch.id; save();
    await i.reply({ embeds: [successEmbed(`Mod logs will now be sent to ${ch}.`)] });
  }
);

// ───────── /giveaway ─────────
add(
  guildOnly(new SlashCommandBuilder().setName('giveaway').setDescription('Manage giveaways')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('start').setDescription('Start a giveaway')
      .addStringOption((o) => o.setName('prize').setDescription('What are you giving away?').setRequired(true).setMaxLength(200))
      .addStringOption((o) => o.setName('duration').setDescription('e.g. 30m, 2h, 1d, 1h30m (default 24h)'))
      .addIntegerOption((o) => o.setName('winners').setDescription(`Number of winners (1-${CONFIG.giveaways.maxWinners})`).setMinValue(CONFIG.giveaways.minWinners).setMaxValue(CONFIG.giveaways.maxWinners)))
    .addSubcommand((s) => s.setName('end').setDescription('End a giveaway early')
      .addStringOption((o) => o.setName('message_id').setDescription('Giveaway message ID').setRequired(true)))
    .addSubcommand((s) => s.setName('reroll').setDescription('Pick new winners for an ended giveaway')
      .addStringOption((o) => o.setName('message_id').setDescription('Giveaway message ID').setRequired(true)))
    .addSubcommand((s) => s.setName('list').setDescription('List active giveaways'))),
  async (i) => {
    const sub = i.options.getSubcommand();

    if (sub === 'start') {
      const prize = i.options.getString('prize');
      const G = CONFIG.giveaways;
      const durStr = i.options.getString('duration');
      const ms = durStr ? parseDuration(durStr) : G.defaultDuration;
      const winners = i.options.getInteger('winners') ?? G.minWinners;
      if (!ms || ms < G.minDuration || ms > G.maxDuration)
        return i.reply({ embeds: [errorEmbed(`Duration must be between **${formatUptime(G.minDuration)}** and **${formatUptime(G.maxDuration)}** — try \`30m\`, \`2h\`, or \`1d\`.`)], flags: EPHEMERAL });
      const gw = { guildId: i.guildId, channelId: i.channelId, messageId: null, prize, hostId: i.user.id, endsAt: Date.now() + ms, winners, entries: [], ended: false, winnerIds: [] };
      try {
        const msg = await i.channel.send({ embeds: [giveawayEmbed(gw)], components: [giveawayRow(gw)] });
        gw.messageId = msg.id;
        db.giveaways[msg.id] = gw; save();
      } catch {
        return i.reply({ embeds: [errorEmbed("I couldn't post in this channel — check my permissions.")], flags: EPHEMERAL });
      }
      return i.reply({ embeds: [successEmbed('Giveaway started!')], flags: EPHEMERAL });
    }

    if (sub === 'list') {
      const active = Object.values(db.giveaways).filter((g) => g.guildId === i.guildId && !g.ended);
      const e = base(COLORS.giveaway).setTitle('🎁 Active Giveaways').setDescription(
        active.length
          ? active.map((g) => `**${trunc(g.prize, 60)}** — ends ${ts(g.endsAt)} • ${g.entries.length} entries\n╰ [Jump](https://discord.com/channels/${g.guildId}/${g.channelId}/${g.messageId}) • ID \`${g.messageId}\``).join('\n\n')
          : 'No active giveaways right now.'
      );
      return i.reply({ embeds: [e] });
    }

    const gw = db.giveaways[i.options.getString('message_id').trim()];
    if (!gw || gw.guildId !== i.guildId) return i.reply({ embeds: [errorEmbed('No giveaway found with that message ID.')], flags: EPHEMERAL });

    if (sub === 'end') {
      if (gw.ended) return i.reply({ embeds: [errorEmbed('That giveaway has already ended.')], flags: EPHEMERAL });
      await i.deferReply({ flags: EPHEMERAL });
      gw.endsAt = Date.now();
      await endGiveaway(gw);
      return i.editReply({ embeds: [successEmbed('Giveaway ended.')] });
    }

    if (sub === 'reroll') {
      if (!gw.ended) return i.reply({ embeds: [errorEmbed("That giveaway hasn't ended yet.")], flags: EPHEMERAL });
      await i.deferReply({ flags: EPHEMERAL });
      await endGiveaway(gw, { reroll: true });
      return i.editReply({ embeds: [successEmbed('Rerolled!')] });
    }
  }
);

// ───────── Music commands ─────────
add(
  guildOnly(new SlashCommandBuilder().setName('play').setDescription('Play a song or playlist from YouTube')
    .addStringOption((o) => o.setName('query').setDescription('Song name or YouTube link').setRequired(true))),
  async (i) => {
    const { vc, q, error } = voiceCheck(i, false);
    if (error) return i.reply({ embeds: [errorEmbed(error)], flags: EPHEMERAL });
    const perms = vc.permissionsFor(i.guild.members.me);
    if (!perms.has(PermissionFlagsBits.Connect) || !perms.has(PermissionFlagsBits.Speak))
      return i.reply({ embeds: [errorEmbed("I need **Connect** and **Speak** permissions in that voice channel.")], flags: EPHEMERAL });

    await i.deferReply();
    let songs;
    try { songs = await resolveSongs(i.options.getString('query'), i.user.id); }
    catch (e) { return i.editReply({ embeds: [errorEmbed(`Search failed: ${trunc(e.message, 200)}`)] }); }
    if (!songs.length) return i.editReply({ embeds: [errorEmbed('No results found for that search.')] });

    const queue = q ?? createQueue(i, vc);
    try { await entersState(queue.connection, VoiceConnectionStatus.Ready, 20_000); }
    catch { destroyQueue(i.guildId); return i.editReply({ embeds: [errorEmbed("I couldn't connect to the voice channel.")] }); }

    const wasEmpty = queue.songs.length === 0;
    clearTimeout(queue.idleTimer);
    queue.textChannel = i.channel;
    queue.songs.push(...songs);

    if (songs.length > 1)
      await i.editReply({ embeds: [base(COLORS.music).setDescription(`🎶 Added **${songs.length}** songs from the playlist to the queue.`)] });
    else if (wasEmpty)
      await i.editReply({ embeds: [songEmbed(songs[0], 'Now Playing')] });
    else
      await i.editReply({ embeds: [songEmbed(songs[0], `Added to queue • #${queue.songs.length - 1}`)] });

    if (wasEmpty) await playSong(queue, songs.length > 1);
  }
);

add(guildOnly(new SlashCommandBuilder().setName('skip').setDescription('Skip the current song')), async (i) => {
  const { q, error } = voiceCheck(i);
  if (error) return i.reply({ embeds: [errorEmbed(error)], flags: EPHEMERAL });
  q.skipped = true;
  q.player.stop();
  await i.reply({ embeds: [base(COLORS.music).setDescription('⏭️ Skipped!')] });
});

add(guildOnly(new SlashCommandBuilder().setName('stop').setDescription('Stop the music and leave the channel')), async (i) => {
  const { error } = voiceCheck(i);
  if (error) return i.reply({ embeds: [errorEmbed(error)], flags: EPHEMERAL });
  destroyQueue(i.guildId);
  await i.reply({ embeds: [base(COLORS.music).setDescription('⏹️ Stopped the music and cleared the queue.')] });
});

add(guildOnly(new SlashCommandBuilder().setName('pause').setDescription('Pause the music')), async (i) => {
  const { q, error } = voiceCheck(i);
  if (error) return i.reply({ embeds: [errorEmbed(error)], flags: EPHEMERAL });
  q.player.pause();
  await i.reply({ embeds: [base(COLORS.music).setDescription('⏸️ Paused.')] });
});

add(guildOnly(new SlashCommandBuilder().setName('resume').setDescription('Resume the music')), async (i) => {
  const { q, error } = voiceCheck(i);
  if (error) return i.reply({ embeds: [errorEmbed(error)], flags: EPHEMERAL });
  q.player.unpause();
  await i.reply({ embeds: [base(COLORS.music).setDescription('▶️ Resumed.')] });
});

add(
  guildOnly(new SlashCommandBuilder().setName('volume').setDescription('Set the music volume')
    .addIntegerOption((o) => o.setName('percent').setDescription('1 - 100').setRequired(true).setMinValue(1).setMaxValue(100))),
  async (i) => {
    const { q, error } = voiceCheck(i);
    if (error) return i.reply({ embeds: [errorEmbed(error)], flags: EPHEMERAL });
    q.volume = i.options.getInteger('percent');
    q.resource?.volume?.setVolume(q.volume / 100);
    await i.reply({ embeds: [base(COLORS.music).setDescription(`🔊 Volume set to **${q.volume}%**`)] });
  }
);

add(
  guildOnly(new SlashCommandBuilder().setName('loop').setDescription('Set loop mode')
    .addStringOption((o) => o.setName('mode').setDescription('Loop mode').setRequired(true)
      .addChoices({ name: 'Off', value: 'off' }, { name: 'Current track', value: 'track' }, { name: 'Whole queue', value: 'queue' }))),
  async (i) => {
    const { q, error } = voiceCheck(i);
    if (error) return i.reply({ embeds: [errorEmbed(error)], flags: EPHEMERAL });
    q.loop = i.options.getString('mode');
    const label = { off: 'Off', track: '🔂 Current track', queue: '🔁 Whole queue' }[q.loop];
    await i.reply({ embeds: [base(COLORS.music).setDescription(`Loop mode: **${label}**`)] });
  }
);

add(guildOnly(new SlashCommandBuilder().setName('nowplaying').setDescription('Show the current song')), async (i) => {
  const q = queues.get(i.guildId);
  if (!q?.songs.length) return i.reply({ embeds: [errorEmbed('Nothing is playing right now.')], flags: EPHEMERAL });
  const song = q.songs[0];
  const elapsed = q.resource?.playbackDuration ?? 0;
  const e = songEmbed(song, 'Now Playing').setDescription(`\`${fmtTime(elapsed / 1000)}\` ${progressBar(elapsed, song.durationSec)} \`${song.duration}\``);
  await i.reply({ embeds: [e] });
});

add(guildOnly(new SlashCommandBuilder().setName('queue').setDescription('Show the music queue')), async (i) => {
  const q = queues.get(i.guildId);
  if (!q?.songs.length) return i.reply({ embeds: [errorEmbed('The queue is empty.')], flags: EPHEMERAL });
  const [current, ...rest] = q.songs;
  const lines = rest.slice(0, 10).map((s, n) => `\`${n + 1}.\` [${trunc(s.title, 55)}](${s.url}) • \`${s.duration}\``);
  const e = base(COLORS.music).setTitle('🎶 Music Queue')
    .setDescription(
      `**Now playing**\n[${trunc(current.title, 60)}](${current.url}) • \`${current.duration}\`\n\n` +
      (lines.length ? `**Up next**\n${lines.join('\n')}` : '*Nothing queued after this.*') +
      (rest.length > 10 ? `\n\n…and **${rest.length - 10}** more` : '')
    )
    .setFooter({ text: `Pluto ✦ • Loop: ${q.loop} • Volume: ${q.volume}%` });
  await i.reply({ embeds: [e] });
});

// ───────── /counting ─────────
add(
  guildOnly(new SlashCommandBuilder().setName('counting').setDescription('Counting game')
    .addSubcommand((s) => s.setName('setup').setDescription('Set the counting channel (Manage Server)')
      .addChannelOption((o) => o.setName('channel').setDescription('Counting channel').addChannelTypes(ChannelType.GuildText).setRequired(true)))
    .addSubcommand((s) => s.setName('disable').setDescription('Turn counting off (Manage Server)'))
    .addSubcommand((s) => s.setName('reset').setDescription('Reset the count to 0 (Manage Server)'))
    .addSubcommand((s) => s.setName('stats').setDescription('View counting stats'))),
  async (i) => {
    const sub = i.options.getSubcommand();
    const c = gd(i.guildId).counting;

    if (sub === 'stats') {
      const e = base(COLORS.counting).setTitle('🔢 Counting Stats').addFields(
        { name: 'Current count', value: `**${c.count}**`, inline: true },
        { name: 'Next number', value: `**${c.count + 1}**`, inline: true },
        { name: 'High score', value: `🏆 **${c.highScore}**`, inline: true },
        { name: 'Total correct', value: `${c.totalCorrect}`, inline: true },
        { name: 'Times ruined', value: `${c.ruins}`, inline: true },
        { name: 'Channel', value: c.channelId ? `<#${c.channelId}>` : 'Not set', inline: true },
      );
      return i.reply({ embeds: [e] });
    }

    if (!i.memberPermissions.has(PermissionFlagsBits.ManageGuild))
      return i.reply({ embeds: [errorEmbed('You need the **Manage Server** permission for that.')], flags: EPHEMERAL });

    if (sub === 'setup') {
      const ch = i.options.getChannel('channel');
      Object.assign(c, { channelId: ch.id, count: 0, lastUserId: null }); save();
      await i.reply({ embeds: [successEmbed(`Counting is live in ${ch}!`)] });
      return ch.send({ embeds: [base(COLORS.counting).setTitle('🔢 Counting has begun!')
        .setDescription('Count up together starting at **1**.\n\n• No counting twice in a row\n• One wrong number resets everything to 0\n• Non-number messages are ignored, so chat away!')] }).catch(() => {});
    }
    if (sub === 'disable') {
      c.channelId = null; c.count = 0; c.lastUserId = null; save();
      return i.reply({ embeds: [successEmbed('Counting has been disabled.')] });
    }
    if (sub === 'reset') {
      c.count = 0; c.lastUserId = null; save();
      return i.reply({ embeds: [successEmbed('The count has been reset to **0**.')] });
    }
  }
);

client.on('messageCreate', async (msg) => {
  if (msg.author.bot || !msg.guild || !CONFIG.features.counting) return;
  const c = gd(msg.guild.id).counting;
  if (!c.channelId || msg.channel.id !== c.channelId) return;
  const content = msg.content.trim();
  if (!/^\d{1,15}$/.test(content)) return; // let people chat

  const n = parseInt(content, 10);
  let failReason = null;
  if (msg.author.id === c.lastUserId) failReason = "You can't count twice in a row!";
  else if (n !== c.count + 1) failReason = `Expected **${c.count + 1}** but got **${n}**.`;

  if (failReason) {
    const reached = c.count;
    c.count = 0; c.lastUserId = null; c.ruins++; save();
    await msg.react('❌').catch(() => {});
    return msg.channel.send({
      embeds: [base(COLORS.error).setTitle('💥 The count was ruined!')
        .setDescription(`${msg.author} messed up at **${reached}**.\n${failReason}\n\nStart again from **1**.\n🏆 High score: **${c.highScore}**`)],
    }).catch(() => {});
  }

  c.count = n; c.lastUserId = msg.author.id; c.totalCorrect++;
  const record = n > c.highScore;
  if (record) c.highScore = n;
  save();
  await msg.react(record ? '🏆' : '✅').catch(() => {});
});

// ───────── /serverinfo ─────────
add(guildOnly(new SlashCommandBuilder().setName('serverinfo').setDescription('Show information about this server')), async (i) => {
  const g = i.guild;
  const owner = await g.fetchOwner().catch(() => null);
  const ch = g.channels.cache;
  const count = (...types) => ch.filter((c) => types.includes(c.type)).size;
  const verification = ['None', 'Low', 'Medium', 'High', 'Very High'][g.verificationLevel] ?? 'Unknown';

  const e = base(COLORS.primary)
    .setTitle(`✦ ${g.name}`)
    .setDescription(g.description ?? null)
    .setThumbnail(g.iconURL({ size: 256 }))
    .addFields(
      { name: '👑 Owner', value: owner ? `${owner.user}` : 'Unknown', inline: true },
      { name: '📅 Created', value: `${ts(g.createdTimestamp)}\n${ts(g.createdTimestamp, 'D')}`, inline: true },
      { name: '🆔 Server ID', value: `\`${g.id}\``, inline: true },
      { name: '👥 Members', value: `${g.memberCount}`, inline: true },
      { name: '🎭 Roles', value: `${g.roles.cache.size - 1}`, inline: true },
      { name: '😀 Emojis', value: `${g.emojis.cache.size}`, inline: true },
      { name: '💬 Channels', value: `Text: **${count(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum)}**\nVoice: **${count(ChannelType.GuildVoice, ChannelType.GuildStageVoice)}**\nCategories: **${count(ChannelType.GuildCategory)}**`, inline: true },
      { name: '💎 Boosts', value: `Tier **${g.premiumTier}**\n${g.premiumSubscriptionCount ?? 0} boosts`, inline: true },
      { name: '🛡️ Verification', value: verification, inline: true },
    );
  const banner = g.bannerURL({ size: 1024 });
  if (banner) e.setImage(banner);
  await i.reply({ embeds: [e] });
});

// ───────── /botinfo ─────────
add(new SlashCommandBuilder().setName('botinfo').setDescription('Show information about Pluto'), async (i) => {
  const users = client.guilds.cache.reduce((a, g) => a + g.memberCount, 0);
  const mem = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1);
  const e = base(COLORS.primary)
    .setTitle('✦ Pluto')
    .setDescription('An all-in-one moderation & utility bot — moderation, music, giveaways, counting and more.')
    .setThumbnail(client.user.displayAvatarURL({ size: 256 }))
    .addFields(
      { name: '🏷️ Tag', value: client.user.tag, inline: true },
      { name: '🆔 ID', value: `\`${client.user.id}\``, inline: true },
      { name: '📦 Version', value: `v${BOT_VERSION}`, inline: true },
      { name: '🌌 Servers', value: `${client.guilds.cache.size}`, inline: true },
      { name: '👥 Users', value: `${users}`, inline: true },
      { name: '⌨️ Commands', value: `${commands.size}`, inline: true },
      { name: '📡 Ping', value: `${Math.round(client.ws.ping)}ms`, inline: true },
      { name: '⏱️ Uptime', value: formatUptime(client.uptime ?? 0), inline: true },
      { name: '🧠 Memory', value: `${mem} MB`, inline: true },
      { name: '⚙️ Stack', value: `Node ${process.version}\ndiscord.js v${djsVersion}`, inline: true },
      { name: '🖥️ Host', value: `${os.type()} ${os.arch()}`, inline: true },
      { name: '📅 Created', value: ts(client.user.createdTimestamp), inline: true },
    );
  await i.reply({ embeds: [e] });
});

// ───────── /help ─────────
add(new SlashCommandBuilder().setName('help').setDescription('See everything Pluto can do'), async (i) => {
  const e = base(COLORS.primary)
    .setTitle('✦ Pluto — Command Guide')
    .setThumbnail(client.user.displayAvatarURL({ size: 256 }))
    .addFields(
      { name: '🔨 Moderation', value: '`/ban` `/unban` `/kick` `/warn` `/warnings` `/case` `/cases` `/setlogs`' },
      { name: '🎁 Giveaways', value: '`/giveaway start` `end` `reroll` `list`' },
      { name: '🎶 Music', value: '`/play` `/skip` `/pause` `/resume` `/stop` `/queue` `/nowplaying` `/loop` `/volume`' },
      { name: '🔢 Counting', value: '`/counting setup` `disable` `reset` `stats`' },
      { name: '📊 Info', value: '`/serverinfo` `/botinfo` `/help`' },
    );
  await i.reply({ embeds: [e] });
});

// ═════════════════════════════════════════════════════════════════════════════
//  EVENTS
// ═════════════════════════════════════════════════════════════════════════════
client.once(Events.ClientReady, async () => {
  console.log(`✦ Pluto online as ${client.user.tag}`);
  client.user.setPresence({ activities: CONFIG.presence.activities, status: CONFIG.presence.status });

  try {
    const rest = new REST({ version: '10' }).setToken(TOKEN);
    const body = commands.filter((c) => featureOn(c.data.name)).map((c) => c.data.toJSON());
    const route = process.env.GUILD_ID
      ? Routes.applicationGuildCommands(client.user.id, process.env.GUILD_ID)
      : Routes.applicationCommands(client.user.id);
    await rest.put(route, { body });
    console.log(`✦ Registered ${body.length} slash commands${process.env.GUILD_ID ? ' (guild)' : ' (global)'}`);
  } catch (e) { console.error('Command registration failed:', e); }

  // Giveaway timer (survives restarts since giveaways live in the JSON file)
  setInterval(async () => {
    for (const gw of Object.values(db.giveaways)) {
      if (!gw.ended && gw.endsAt <= Date.now()) await endGiveaway(gw).catch(console.error);
    }
  }, 10_000);
});

client.on('interactionCreate', async (i) => {
  try {
    if (CONFIG.maintenanceMode && !isOwner(i.user.id) && (i.isButton() || i.isChatInputCommand()))
      return await i.reply({ embeds: [base(COLORS.warn).setDescription(`🛠️ ${getMsg('maintenanceMode')}`)], flags: EPHEMERAL });

    if (i.isButton() && i.customId === 'pluto_gw_enter') {
      if (!featureOn('giveaway')) return await i.reply({ embeds: [errorEmbed(getMsg('commandDisabled'))], flags: EPHEMERAL });
      return await handleGiveawayButton(i);
    }
    if (!i.isChatInputCommand()) return;
    const cmd = commands.get(i.commandName);
    if (!cmd) return;
    if (!featureOn(i.commandName))
      return await i.reply({ embeds: [errorEmbed(getMsg('commandDisabled'))], flags: EPHEMERAL });

    if (!isOwner(i.user.id)) {
      const key = `${i.user.id}:${i.commandName}`;
      const readyAt = cooldowns.get(key);
      if (readyAt && readyAt > Date.now())
        return await i.reply({ embeds: [base(COLORS.warn).setDescription(`⏳ ${getMsg('cooldownActive', { time: `${Math.ceil((readyAt - Date.now()) / 1000)}s` })}`)], flags: EPHEMERAL });
      cooldowns.set(key, Date.now() + CONFIG.defaultCooldown * 1000);
      setTimeout(() => cooldowns.delete(key), CONFIG.defaultCooldown * 1000);
    }
    await cmd.execute(i);
  } catch (err) {
    console.error(`Error in /${i.commandName ?? i.customId}:`, err);
    const payload = { embeds: [errorEmbed(getMsg('errorOccurred'))], flags: EPHEMERAL };
    if (i.deferred) i.editReply({ embeds: payload.embeds }).catch(() => {});
    else if (i.replied) i.followUp(payload).catch(() => {});
    else i.reply(payload).catch(() => {});
  }
});

process.on('unhandledRejection', (e) => console.error('Unhandled rejection:', e));
process.on('SIGINT', () => { try { fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2)); } catch {} process.exit(0); });

if (!TOKEN) { console.error('Missing TOKEN (or DISCORD_TOKEN) — add it to your .env or host environment.'); process.exit(1); }
await client.login(TOKEN);

})().catch((e) => { console.error(e); process.exit(1); });
