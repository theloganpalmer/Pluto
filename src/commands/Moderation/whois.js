import { SlashCommandBuilder, MessageFlags, EmbedBuilder } from 'discord.js';
export default {
  data: new SlashCommandBuilder().setName('whois').setDescription('Show detailed information about a server member')
    .addUserOption(o => o.setName('user').setDescription('Member to inspect').setRequired(true)),
  category: 'Moderation',
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const selectedUser = interaction.options.getUser('user', true);
    const member = await interaction.guild.members.fetch(selectedUser.id).catch(() => null);
    const user = member?.user || await interaction.client.users.fetch(selectedUser.id).catch(() => selectedUser);
    const created = Math.floor(user.createdTimestamp / 1000);
    const joined = member?.joinedTimestamp ? Math.floor(member.joinedTimestamp / 1000) : null;
    const roles = member ? member.roles.cache.filter(r => r.id !== interaction.guild.id).sort((a,b)=>b.position-a.position).map(r=>r.toString()).slice(0,15) : [];
    const embed = new EmbedBuilder().setColor(0xA78BFA).setTitle(`Whois · ${user.tag}`).setThumbnail(user.displayAvatarURL({ size: 512 }))
      .addFields(
        { name: 'User ID', value: user.id, inline: true },
        { name: 'Bot Account', value: user.bot ? 'Yes' : 'No', inline: true },
        { name: 'Account Created', value: `<t:${created}:F>\n<t:${created}:R>`, inline: true },
        { name: 'Joined Server', value: joined ? `<t:${joined}:F>\n<t:${joined}:R>` : 'Not a current member', inline: true },
        { name: 'Nickname', value: member?.nickname || 'None', inline: true },
        { name: 'Highest Role', value: member?.roles.highest?.toString() || 'None', inline: true },
        { name: 'Roles', value: roles.length ? roles.join(', ').slice(0,1000) : 'None', inline: false },
      ).setFooter({ text: 'Pluto ✦' }).setTimestamp();
    return interaction.editReply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};