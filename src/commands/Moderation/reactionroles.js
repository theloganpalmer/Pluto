import { SlashCommandBuilder, ChannelType, EmbedBuilder, MessageFlags, PermissionsBitField } from 'discord.js';

const keyFor = guildId => 'guild:' + guildId + ':reaction_roles';
const emojiKey = emoji => emoji.id ? 'id:' + emoji.id : 'name:' + emoji.name;
const canManage = interaction => Boolean(interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageRoles) || interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator));
const blockedRolePermissions = [
  PermissionsBitField.Flags.Administrator,
  PermissionsBitField.Flags.ManageGuild,
  PermissionsBitField.Flags.ManageRoles,
  PermissionsBitField.Flags.ManageChannels,
  PermissionsBitField.Flags.ManageWebhooks,
  PermissionsBitField.Flags.BanMembers,
  PermissionsBitField.Flags.KickMembers,
  PermissionsBitField.Flags.ModerateMembers,
];

export default {
  data: new SlashCommandBuilder().setName('reactionroles').setDescription('Create and manage reaction role messages')
    .addSubcommand(s => s.setName('create').setDescription('Post a reaction role message')
      .addChannelOption(o => o.setName('channel').setDescription('Where to post the panel').addChannelTypes(ChannelType.GuildText).setRequired(true))
      .addStringOption(o => o.setName('title').setDescription('Panel title').setMaxLength(200).setRequired(true))
      .addStringOption(o => o.setName('description').setDescription('Panel instructions').setMaxLength(1500).setRequired(true))
      .addStringOption(o => o.setName('emoji').setDescription('Emoji members react with').setRequired(true))
      .addRoleOption(o => o.setName('role').setDescription('Role assigned by this reaction').setRequired(true)))
    .addSubcommand(s => s.setName('list').setDescription('List this server’s reaction roles'))
    .addSubcommand(s => s.setName('remove').setDescription('Remove one reaction role mapping')
      .addStringOption(o => o.setName('message_id').setDescription('Reaction role panel message ID').setRequired(true))
      .addStringOption(o => o.setName('emoji').setDescription('The emoji mapping to remove').setRequired(true))),
  category: 'Moderation',
  async execute(interaction, _config, client) {
    if (!canManage(interaction)) return interaction.reply({ content: 'You need Manage Roles or Administrator to manage reaction roles.', flags: MessageFlags.Ephemeral });
    const guildId = interaction.guildId, records = (await client.db.get(keyFor(guildId), {})) || {};
    const action = interaction.options.getSubcommand();
    if (action === 'list') {
      const rows = Object.values(records).flat();
      if (!rows.length) return interaction.reply({ content: 'There are no reaction role mappings in this server.', flags: MessageFlags.Ephemeral });
      return interaction.reply({ content: '**Reaction role mappings**\n' + rows.map(r => 'Message ' + r.messageId + ' · ' + r.emojiDisplay + ' → <@&' + r.roleId + '>').join('\n'), flags: MessageFlags.Ephemeral });
    }
    if (action === 'remove') {
      const messageId = interaction.options.getString('message_id', true), rawEmoji = interaction.options.getString('emoji', true);
      const parsedId = rawEmoji.match(/<a?:[^:]+:(\d+)>/)?.[1] || null;
      const targetKey = parsedId ? 'id:' + parsedId : 'name:' + rawEmoji;
      const messageRows = records[messageId] || [];
      const filtered = messageRows.filter(row => row.emojiKey !== targetKey);
      if (filtered.length === messageRows.length) return interaction.reply({ content: 'I could not find that emoji mapping for this message.', flags: MessageFlags.Ephemeral });
      if (filtered.length) records[messageId] = filtered; else delete records[messageId];
      await client.db.set(keyFor(guildId), records);
      return interaction.reply({ content: 'Reaction role mapping removed. The panel message remains in the channel.', flags: MessageFlags.Ephemeral });
    }
    const channel = interaction.options.getChannel('channel'), title = interaction.options.getString('title', true);
    const description = interaction.options.getString('description', true), emojiText = interaction.options.getString('emoji', true);
    const role = interaction.options.getRole('role');
    if (!channel?.isTextBased?.() || !role || role.managed || role.id === guildId) return interaction.reply({ content: 'Choose a text channel and a role Pluto can assign.', flags: MessageFlags.Ephemeral });
    if (blockedRolePermissions.some(permission => role.permissions.has(permission))) {
      return interaction.reply({ content: 'For security, reaction roles cannot grant administrator, moderation, or server-management permissions.', flags: MessageFlags.Ephemeral });
    }
    const botMember = interaction.guild.members.me;
    if (!botMember?.permissions.has(PermissionsBitField.Flags.ManageRoles) || role.position >= botMember.roles.highest.position) return interaction.reply({ content: 'Pluto needs Manage Roles, and the selected role must be below Pluto’s highest role.', flags: MessageFlags.Ephemeral });
    const embed = new EmbedBuilder().setColor(0xA78BFA).setTitle(title).setDescription(description + '\n\nReact with ' + emojiText + ' to receive <@&' + role.id + '>.').setFooter({ text: 'Pluto ✦ Reaction Roles' });
    const message = await channel.send({ embeds: [embed] });
    let reaction;
    try { reaction = await message.react(emojiText); }
    catch { await message.delete().catch(() => {}); return interaction.reply({ content: 'That emoji could not be added. Use a valid Unicode emoji or a custom emoji available to Pluto.', flags: MessageFlags.Ephemeral }); }
    records[message.id] ||= [];
    records[message.id].push({ messageId: message.id, channelId: channel.id, roleId: role.id, emojiKey: emojiKey(reaction.emoji), emojiDisplay: reaction.emoji.toString(), createdBy: interaction.user.id, createdAt: Date.now() });
    await client.db.set(keyFor(guildId), records);
    return interaction.reply({ content: 'Reaction role panel created: ' + message.url, flags: MessageFlags.Ephemeral });
  }
};
