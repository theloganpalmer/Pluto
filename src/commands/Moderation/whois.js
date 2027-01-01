import { SlashCommandBuilder, MessageFlags, EmbedBuilder } from 'discord.js';
import { getRobloxLinkByDiscordId } from '../../services/robloxOAuthService.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';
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
    const [roblox, guildConfig] = await Promise.all([
      getRobloxLinkByDiscordId(user.id).catch(() => null),
      getGuildConfig(interaction.client, interaction.guildId).catch(() => null),
    ]);
    const verification = guildConfig?.verification;
    const verifiedRole = verification?.roleId
      ? interaction.guild.roles.cache.get(verification.roleId)
      : null;
    const serverVerificationStatus = !verification?.enabled
      ? 'Not configured'
      : !verifiedRole
        ? 'Verified role unavailable'
        : member?.roles.cache.has(verifiedRole.id)
          ? 'Verified'
          : 'Not verified';
    const verificationMode = verification?.enabled
      ? ({ general: 'General server verification', roblox: 'Roblox verification', both: 'General + Roblox verification' }[verification.mode || 'general'] || 'General server verification')
      : 'Disabled';
    const embed = new EmbedBuilder().setColor(0xA78BFA).setTitle(`Whois · ${user.tag}`).setThumbnail(user.displayAvatarURL({ size: 512 }))
      .addFields(
        { name: 'User ID', value: user.id, inline: true },
        { name: 'Bot Account', value: user.bot ? 'Yes' : 'No', inline: true },
        { name: 'Account Created', value: `<t:${created}:F>\n<t:${created}:R>`, inline: true },
        { name: 'Joined Server', value: joined ? `<t:${joined}:F>\n<t:${joined}:R>` : 'Not a current member', inline: true },
        { name: 'Nickname', value: member?.nickname || 'None', inline: true },
        { name: 'Highest Role', value: member?.roles.highest?.toString() || 'None', inline: true },
        { name: 'Roles', value: roles.length ? roles.join(', ').slice(0,1000) : 'None', inline: false },
        { name: 'Server Verification', value: serverVerificationStatus, inline: true },
        { name: 'Verification Mode', value: verificationMode, inline: true },
        { name: 'Verified Role', value: verifiedRole ? verifiedRole.toString() : 'Not configured', inline: true },
        { name: 'Roblox Verification', value: roblox ? 'Verified and linked' : 'Not linked', inline: true },
        { name: 'Roblox Username', value: roblox ? '[' + String(roblox.username || 'Unknown') + '](' + String(roblox.profileUrl || ('https://www.roblox.com/users/' + roblox.robloxId + '/profile')) + ')' : 'Not linked', inline: true },
        { name: 'Roblox Display Name', value: roblox?.displayName || 'Not linked', inline: true },
        { name: 'Roblox User ID', value: roblox?.robloxId || 'Not linked', inline: true },
        { name: 'Roblox Account Created', value: roblox?.accountCreatedAt ? '<t:' + Math.floor(roblox.accountCreatedAt) + ':F>' : 'Unavailable', inline: true },
        { name: 'Roblox Linked', value: roblox?.linkedAt ? '<t:' + Math.floor(new Date(roblox.linkedAt).getTime() / 1000) + ':R>' : 'Not linked', inline: true },
        { name: 'Roblox Avatar', value: roblox?.picture ? '[View avatar](' + roblox.picture + ')' : 'Unavailable', inline: true },
      ).setFooter({ text: 'Pluto ✦' }).setTimestamp();
    return interaction.editReply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};