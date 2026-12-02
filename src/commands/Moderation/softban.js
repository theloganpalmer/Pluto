import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { successEmbed } from '../../utils/embeds.js';
import { ModerationService, sendModerationNotice } from '../../services/moderation/moderationService.js';
import { logModerationAction } from '../../utils/moderation.js';

export default {
  category: 'Moderation',
  data: new SlashCommandBuilder()
    .setName('softban')
    .setDescription('Ban and immediately unban a member to remove recent messages.')
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption((o) => o.setName('target').setDescription('Member to softban').setRequired(true))
    .addIntegerOption((o) => o.setName('delete-days').setDescription('Days of messages to delete (0-7)').setMinValue(0).setMaxValue(7))
    .addStringOption((o) => o.setName('reason').setDescription('Reason for the softban')),

  async execute(interaction) {
    const user = interaction.options.getUser('target', true);
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);
    const reason = interaction.options.getString('reason') || 'No reason provided';
    const deleteDays = interaction.options.getInteger('delete-days') ?? 1;

    if (!member) return interaction.reply({ embeds: [successEmbed('Member Not Found', 'That user is not currently in this server.')], ephemeral: true });
    if (user.id === interaction.user.id || user.id === interaction.client.user.id) {
      return interaction.reply({ embeds: [successEmbed('Invalid Target', 'You cannot softban yourself or the bot.')], ephemeral: true });
    }

    ModerationService.assertModerationHierarchy(interaction.member, member, 'softban');
    if (!member.bannable) throw new Error('I cannot softban this member. Check my role position and Ban Members permission.');

    await interaction.deferReply({ ephemeral: true });
    await interaction.guild.members.ban(user.id, { reason, deleteMessageSeconds: deleteDays * 86400 });
    await interaction.guild.members.unban(user.id, `Softban completed by ${interaction.user.tag}: ${reason}`);

    const caseId = await logModerationAction({
      client: interaction.client,
      guild: interaction.guild,
      event: {
        action: 'Member Softbanned',
        target: `${user.tag} (${user.id})`,
        executor: `${interaction.user.tag} (${interaction.user.id})`,
        reason,
        metadata: { userId: user.id, moderatorId: interaction.user.id, deleteDays },
      },
    });
    await sendModerationNotice({ user, guild: interaction.guild, moderator: interaction.member, action: 'Softban', reason, caseId, duration: `${deleteDays} day(s) of messages removed` });
    return interaction.editReply({ embeds: [successEmbed('Softban Complete', `**User:** ${user.tag}\n**Reason:** ${reason}\n**Case:** #${caseId}`)] });
  },
};
