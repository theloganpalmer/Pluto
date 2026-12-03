import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  AttachmentBuilder,
  ChannelType,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
} from 'discord.js';
import { logger } from '../utils/logger.js';

const EMBED_COLOR = 0xA78BFA;
const STATE_PREFIX = 'pluto:tickets:';
const locks = new Map();

function stateKey(guildId) {
  return `${STATE_PREFIX}${guildId}:state:v1`;
}

export async function getTicketState(client, guildId) {
  const stored = await client.db.get(stateKey(guildId), {});
  return stored && typeof stored === 'object' ? stored : {};
}

export async function saveTicketState(client, guildId, state) {
  await client.db.set(stateKey(guildId), state);
}

async function withGuildLock(guildId, task) {
  const previous = locks.get(guildId) || Promise.resolve();
  let release;
  const current = new Promise(resolve => { release = resolve; });
  const queued = previous.then(() => current);
  locks.set(guildId, queued);
  await previous;
  try {
    return await task();
  } finally {
    release();
    if (locks.get(guildId) === queued) locks.delete(guildId);
  }
}

export function buildTicketPanel() {
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR)
    .setTitle('💜 Pluto | Support Centre')
    .setDescription(
      'Need a hand? Our support team is here to help. Select the button below to open a private support ticket.\n\n' +
      '**Before opening a ticket:**\n' +
      '• Choose the category that best matches your request.\n' +
      '• Explain the issue clearly and include any useful details.\n' +
      '• Please be patient while a staff member responds.\n\n' +
      'Your ticket will only be visible to you and the authorized support team.'
    )
    .setFooter({ text: 'Pluto ✦ Official Support' });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('ticketOpen')
      .setLabel('Open a Ticket')
      .setEmoji('🎫')
      .setStyle(ButtonStyle.Primary)
  );
  return { embeds: [embed], components: [row] };
}

export function buildTicketControls(status = 'open') {
  const row = new ActionRowBuilder();
  if (status === 'open') {
    row.addComponents(
      new ButtonBuilder().setCustomId('ticketClaim').setLabel('Claim Ticket').setEmoji('🙋').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('ticketClose').setLabel('Close Ticket').setEmoji('🔒').setStyle(ButtonStyle.Secondary),
    );
  } else {
    row.addComponents(
      new ButtonBuilder().setCustomId('ticketReopen').setLabel('Reopen Ticket').setEmoji('🔓').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('ticketDelete').setLabel('Delete Ticket').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
    );
  }
  return [row];
}

export function buildCategoryMenu() {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('ticketCategory')
    .setPlaceholder('Choose a ticket category')
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(
      { label: 'General Support', value: 'general', description: 'Questions and general assistance', emoji: '💬' },
      { label: 'Bug Report', value: 'bug', description: 'Report a problem with Pluto', emoji: '🐛' },
      { label: 'Feature Request', value: 'feature', description: 'Suggest an improvement', emoji: '💡' },
      { label: 'Other', value: 'other', description: 'Anything that does not fit above', emoji: '📌' },
    );
  return new ActionRowBuilder().addComponents(menu);
}

function isSupportGuild(client, guildId) {
  return Boolean(client.supportGuildId && guildId === client.supportGuildId);
}

function isStaff(member, config) {
  return Boolean(
    member?.permissions?.has(PermissionFlagsBits.ManageGuild) ||
    (config?.staffRoleId && member?.roles?.cache?.has(config.staffRoleId))
  );
}

export async function openTicketCategory(interaction, client) {
  if (!interaction.guild || !isSupportGuild(client, interaction.guild.id)) {
    return interaction.reply({ content: 'Tickets are only available in Pluto’s official support server.', ephemeral: true });
  }
  const state = await getTicketState(client, interaction.guild.id);
  if (!state.config?.staffRoleId || !state.config?.logChannelId) {
    return interaction.reply({ content: 'The ticket system has not been configured yet. Please contact a support server administrator.', ephemeral: true });
  }
  const existing = Object.values(state.tickets || {}).find(ticket => ticket.userId === interaction.user.id && ticket.status === 'open');
  if (existing) {
    const channel = await interaction.guild.channels.fetch(existing.channelId).catch(() => null);
    if (channel) {
      return interaction.reply({ content: `You already have an open ticket: ${channel}`, ephemeral: true });
    }
    delete state.tickets[existing.channelId];
    await saveTicketState(client, interaction.guild.id, state);
  }
  return interaction.reply({
    content: 'Please choose the category that best describes your request.',
    components: [buildCategoryMenu()],
    ephemeral: true,
  });
}

export async function createTicket(interaction, client, category) {
  const guild = interaction.guild;
  if (!guild || !isSupportGuild(client, guild.id)) {
    return interaction.update({ content: 'Tickets are only available in Pluto’s official support server.', components: [] });
  }

  await interaction.deferUpdate();
  const result = await withGuildLock(guild.id, async () => {
    const state = await getTicketState(client, guild.id);
    const config = state.config;
    if (!config?.staffRoleId || !config?.logChannelId) throw new Error('Ticket system is not configured.');
    const existing = Object.values(state.tickets || {}).find(ticket => ticket.userId === interaction.user.id && ticket.status === 'open');
    if (existing) {
      const existingChannel = await guild.channels.fetch(existing.channelId).catch(() => null);
      if (existingChannel) return { existingChannel };
      delete state.tickets[existing.channelId];
    }

    const number = (Number(state.nextNumber) || 0) + 1;
    const parent = config.categoryId ? await guild.channels.fetch(config.categoryId).catch(() => null) : null;
    const permissionOverwrites = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
      { id: config.staffRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
    ];
    const channel = await guild.channels.create({
      name: `ticket-${String(number).padStart(4, '0')}-${interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 18) || 'member'}`,
      type: ChannelType.GuildText,
      topic: `Pluto support ticket #${number} | Owner: ${interaction.user.id} | Category: ${category}`,
      parent: parent?.type === ChannelType.GuildCategory ? parent.id : undefined,
      permissionOverwrites,
      reason: `Support ticket #${number} opened by ${interaction.user.tag}`,
    });

    const ticket = {
      channelId: channel.id,
      guildId: guild.id,
      number,
      userId: interaction.user.id,
      category,
      status: 'open',
      claimedBy: null,
      createdAt: Date.now(),
      closedAt: null,
      closedBy: null,
    };
    state.nextNumber = number;
    state.tickets = { ...(state.tickets || {}), [channel.id]: ticket };
    await saveTicketState(client, guild.id, state);

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle(`🎫 Support Ticket #${number}`)
      .setDescription(`Hello ${interaction.user}, thanks for contacting Pluto Support. Please describe what you need help with and a team member will be with you shortly.`)
      .addFields(
        { name: 'Opened by', value: `${interaction.user} (${interaction.user.tag})`, inline: true },
        { name: 'Category', value: categoryLabel(category), inline: true },
        { name: 'Status', value: '🟢 Open', inline: true },
      )
      .setFooter({ text: 'Pluto ✦ Official Support' })
      .setTimestamp();
    await channel.send({
      content: `${interaction.user} <@&${config.staffRoleId}>`,
      embeds: [embed],
      components: buildTicketControls('open'),
      allowedMentions: { users: [interaction.user.id], roles: [config.staffRoleId] },
    });
    return { channel };
  });

  if (result.existingChannel) {
    return interaction.editReply({ content: `You already have an open ticket: ${result.existingChannel}`, components: [] });
  }
  return interaction.editReply({ content: `💜 Your private ticket has been created: ${result.channel}`, components: [] });
}

function categoryLabel(category) {
  return ({ general: 'General Support', bug: 'Bug Report', feature: 'Feature Request', other: 'Other' })[category] || 'General Support';
}

async function getTicketForChannel(client, interaction) {
  const state = await getTicketState(client, interaction.guild.id);
  return { state, ticket: state.tickets?.[interaction.channel.id] || null };
}

async function createTranscript(channel, ticket) {
  const collected = [];
  let before;
  for (let page = 0; page < 10; page += 1) {
    const messages = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
    if (!messages?.size) break;
    collected.push(...messages.values());
    before = messages.last()?.id;
    if (messages.size < 100) break;
  }
  collected.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const lines = [
    `Pluto Support Transcript | Ticket #${ticket.number}`,
    `Guild: ${ticket.guildId}`,
    `Owner: ${ticket.userId}`,
    `Category: ${categoryLabel(ticket.category)}`,
    `Created: ${new Date(ticket.createdAt).toISOString()}`,
    '',
  ];
  for (const message of collected) {
    const attachments = Array.from(message.attachments.values()).map(item => item.url).join(' ');
    lines.push(`[${new Date(message.createdTimestamp).toISOString()}] ${message.author?.tag || 'Unknown'} (${message.author?.id || 'unknown'}): ${message.content || '[no text]'}${attachments ? ` | Attachments: ${attachments}` : ''}`);
  }
  return new AttachmentBuilder(Buffer.from(lines.join('\n'), 'utf8'), { name: `ticket-${ticket.number}-transcript.txt` });
}

export async function handleTicketButton(interaction, client, action) {
  if (!interaction.guild || !isSupportGuild(client, interaction.guild.id)) {
    return interaction.reply({ content: 'Ticket controls are only available in Pluto’s official support server.', ephemeral: true });
  }
  if (action === 'open') return openTicketCategory(interaction, client);
  const { state, ticket } = await getTicketForChannel(client, interaction);
  if (!ticket) return interaction.reply({ content: 'This ticket record could not be found.', ephemeral: true });
  const staff = isStaff(interaction.member, state.config);
  const isOwner = ticket.userId === interaction.user.id;
  if (action === 'claim') {
    if (!staff) return interaction.reply({ content: 'Only authorized support staff can claim tickets.', ephemeral: true });
    if (ticket.status !== 'open') return interaction.reply({ content: 'This ticket is not open.', ephemeral: true });
    if (ticket.claimedBy) return interaction.reply({ content: `This ticket is already claimed by <@${ticket.claimedBy}>.`, ephemeral: true });
    ticket.claimedBy = interaction.user.id;
    await saveTicketState(client, interaction.guild.id, state);
    return interaction.reply({ content: `🙋 ${interaction.user} claimed this ticket.`, allowedMentions: { users: [interaction.user.id] } });
  }
  if (action === 'close') {
    if (!staff && !isOwner) return interaction.reply({ content: 'Only the ticket owner or support staff can close this ticket.', ephemeral: true });
    if (ticket.status !== 'open') return interaction.reply({ content: 'This ticket is already closed.', ephemeral: true });
    await interaction.deferReply({ ephemeral: true });
    const transcript = await createTranscript(interaction.channel, ticket);
    const logChannel = await interaction.guild.channels.fetch(state.config.logChannelId).catch(() => null);
    if (logChannel?.isTextBased() && logChannel.send) {
      const logEmbed = new EmbedBuilder().setColor(EMBED_COLOR).setTitle(`🔒 Ticket #${ticket.number} Closed`)
        .addFields(
          { name: 'Opened by', value: `<@${ticket.userId}>`, inline: true },
          { name: 'Closed by', value: `${interaction.user}`, inline: true },
          { name: 'Category', value: categoryLabel(ticket.category), inline: true },
        ).setTimestamp();
      await logChannel.send({ embeds: [logEmbed], files: [transcript], allowedMentions: { parse: [] } });
    }
    ticket.status = 'closed';
    ticket.closedAt = Date.now();
    ticket.closedBy = interaction.user.id;
    await saveTicketState(client, interaction.guild.id, state);
    await interaction.channel.permissionOverwrites.edit(ticket.userId, { SendMessages: false, AddReactions: false });
    await interaction.channel.setName(`closed-${String(ticket.number).padStart(4, '0')}`).catch(() => {});
    const closedEmbed = new EmbedBuilder().setColor(EMBED_COLOR).setTitle(`🔒 Ticket #${ticket.number} Closed`)
      .setDescription(`This ticket was closed by ${interaction.user}. A staff member can reopen it if further assistance is needed.`)
      .setTimestamp();
    const last = await interaction.channel.messages.fetch({ limit: 10 });
    const panelMessage = last.find(message => message.author.id === client.user.id && message.components.length);
    if (panelMessage) await panelMessage.edit({ embeds: [closedEmbed], components: buildTicketControls('closed') }).catch(() => {});
    return interaction.editReply({ content: 'Ticket closed and transcript sent to the staff log.' });
  }
  if (action === 'reopen') {
    if (!staff) return interaction.reply({ content: 'Only authorized support staff can reopen tickets.', ephemeral: true });
    if (ticket.status !== 'closed') return interaction.reply({ content: 'This ticket is already open.', ephemeral: true });
    ticket.status = 'open';
    ticket.closedAt = null;
    ticket.closedBy = null;
    await saveTicketState(client, interaction.guild.id, state);
    await interaction.channel.permissionOverwrites.edit(ticket.userId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true });
    await interaction.channel.setName(`ticket-${String(ticket.number).padStart(4, '0')}-reopened`).catch(() => {});
    const embed = new EmbedBuilder().setColor(EMBED_COLOR).setTitle(`🔓 Ticket #${ticket.number} Reopened`)
      .setDescription(`This ticket has been reopened by ${interaction.user}. Please continue the conversation here.`).setTimestamp();
    await interaction.message.edit({ embeds: [embed], components: buildTicketControls('open') });
    return interaction.reply({ content: 'Ticket reopened.', ephemeral: true });
  }
  if (action === 'delete') {
    if (!staff) return interaction.reply({ content: 'Only authorized support staff can delete tickets.', ephemeral: true });
    if (ticket.status !== 'closed') return interaction.reply({ content: 'Close the ticket before deleting it.', ephemeral: true });
    await interaction.reply({ content: 'Ticket will be deleted in a few seconds.', ephemeral: true });
    delete state.tickets[interaction.channel.id];
    await saveTicketState(client, interaction.guild.id, state);
    setTimeout(() => interaction.channel.delete('Closed support ticket deleted by staff').catch(error => logger.warn(`Could not delete ticket channel: ${error.message}`)), 3000);
  }
}

export async function configureTicketSystem(client, guild, { panelChannel, staffRole, logChannel, categoryChannel }) {
  if (!isSupportGuild(client, guild.id)) throw new Error('Ticket setup can only be used in Pluto’s official support server.');
  if (!client.db || typeof client.db.get !== 'function' || typeof client.db.set !== 'function') throw new Error('Persistent database is unavailable.');
  const state = await getTicketState(client, guild.id);
  const config = {
    staffRoleId: staffRole.id,
    logChannelId: logChannel.id,
    categoryId: categoryChannel?.id || null,
    panelChannelId: panelChannel.id,
  };
  const message = await panelChannel.send(buildTicketPanel());
  state.config = config;
  state.panelMessageId = message.id;
  state.tickets = state.tickets || {};
  state.nextNumber = Number(state.nextNumber) || 0;
  await saveTicketState(client, guild.id, state);
  return message;
}
