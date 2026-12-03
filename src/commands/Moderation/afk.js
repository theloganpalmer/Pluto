import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } from 'discord.js';
const keyFor = id => `guild:${id}:afk_statuses`;
export default {
  data: new SlashCommandBuilder().setName('afk').setDescription('Set or remove your AFK status')
    .addSubcommand(s => s.setName('set').setDescription('Add AFK before your server nickname')
      .addStringOption(o => o.setName('reason').setDescription('Optional AFK reason').setMaxLength(150)))
    .addSubcommand(s => s.setName('remove').setDescription('Remove AFK from your server nickname')),
  category: 'Moderation',
  async execute(interaction, _config, client) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const guild = interaction.guild;
    if (!guild) return interaction.editReply({ content: 'Use this command in a server.', flags: MessageFlags.Ephemeral });
    const member = await guild.members.fetch(interaction.user.id);
    const data = (await client.db.get(keyFor(guild.id), {})) || {};
    if (interaction.options.getSubcommand() === 'set') {
      const reason = interaction.options.getString('reason') || 'AFK';
      const oldName = member.nickname || member.user.username;
      const cleanName = oldName.replace(/^\[?AFK\]?\s*[|•-]?\s*/i, '').trim();
      const newName = `AFK | ${cleanName}`.slice(0, 32);
      if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageNicknames) || member.roles.highest.position >= guild.members.me.roles.highest.position) return interaction.editReply({ content: 'Pluto cannot update your nickname. Check its Manage Nicknames permission and role hierarchy.', flags: MessageFlags.Ephemeral });
      await member.setNickname(newName, 'AFK enabled through Pluto');
      data[member.id] = { reason, originalNickname: member.nickname, createdAt: Date.now() };
      await client.db.set(keyFor(guild.id), data);
      return interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle('AFK Enabled').setDescription(`Your nickname is now **${newName}**.\nReason: ${reason}`).setFooter({ text: 'Pluto ✦' })], flags: MessageFlags.Ephemeral });
    }
    if (guild.members.me?.permissions.has(PermissionFlagsBits.ManageNicknames) && member.roles.highest.position < guild.members.me.roles.highest.position) {
      const current = member.nickname || member.user.username;
      const restored = current.replace(/^\[?AFK\]?\s*[|•-]?\s*/i, '').trim();
      if (restored !== current) await member.setNickname(restored || null, 'AFK removed through Pluto');
    }
    delete data[member.id];
    await client.db.set(keyFor(guild.id), data);
    return interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle('AFK Removed').setDescription('Your AFK status has been removed.').setFooter({ text: 'Pluto ✦' })], flags: MessageFlags.Ephemeral });
  },
};