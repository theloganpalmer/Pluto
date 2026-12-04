import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder, AttachmentBuilder } from 'discord.js';
import { getModerationCases } from '../../utils/moderation.js';

function formatCase(caseEntry) {
  const createdAt = caseEntry.createdAt ? new Date(caseEntry.createdAt) : null;
  const timestamp = createdAt && !Number.isNaN(createdAt.getTime())
    ? createdAt.toISOString()
    : 'Unknown date';
  const lines = [
    `Case #${caseEntry.caseId ?? 'Unknown'}`,
    `Action: ${caseEntry.action || 'Unknown'}`,
    `Target: ${caseEntry.target || caseEntry.targetUserId || 'Unknown'}`,
    `Target ID: ${caseEntry.targetUserId || 'Not recorded'}`,
    `Moderator: ${caseEntry.executor || caseEntry.moderatorId || 'Unknown'}`,
    `Moderator ID: ${caseEntry.moderatorId || 'Not recorded'}`,
    `Reason: ${caseEntry.reason || 'No reason provided'}`,
    `Duration: ${caseEntry.duration || 'Not applicable / not recorded'}`,
    `Created: ${timestamp}`,
  ];

  if (caseEntry.updatedAt) {
    lines.push(`Last updated: ${new Date(caseEntry.updatedAt).toISOString()}`);
  }
  if (caseEntry.metadata && typeof caseEntry.metadata === 'object') {
    const metadata = Object.entries(caseEntry.metadata)
      .filter(([key, value]) => value !== undefined && value !== null && !['userId', 'moderatorId'].includes(key))
      .map(([key, value]) => `  ${key}: ${String(value)}`);
    if (metadata.length) lines.push('Additional details:', ...metadata);
  }

  return lines.join('\\n');
}

export default {
  data: new SlashCommandBuilder().setName('modlogs').setDescription('View or export moderation history for this server')
    .setDefaultMemberPermissions(PermissionFlagsBits.ViewAuditLog)
    .addIntegerOption(o => o.setName('limit').setDescription('Number of entries to show (1-20)').setMinValue(1).setMaxValue(20))
    .addUserOption(o => o.setName('user').setDescription('Only show moderation history for this member'))
    .addBooleanOption(o => o.setName('export').setDescription('Download the matching case history as a text file')),
  category: 'Moderation',
  async execute(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ViewAuditLog)) {
      return interaction.reply({ content: 'You need View Audit Log.', flags: MessageFlags.Ephemeral });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const selectedUser = interaction.options.getUser('user');
    const shouldExport = interaction.options.getBoolean('export') === true;
    const limit = shouldExport ? 1000 : (interaction.options.getInteger('limit') || 10);
    const cases = await getModerationCases(interaction.guild.id, {
      ...(selectedUser ? { userId: selectedUser.id } : {}),
      limit,
    });

    if (shouldExport) {
      if (!cases.length) {
        return interaction.editReply({ content: selectedUser
          ? `No moderation history was found for ${selectedUser.tag}.`
          : 'No moderation history was found for this server.' });
      }

      const header = [
        'PLUTO MODERATION HISTORY EXPORT',
        `Server: ${interaction.guild.name} (${interaction.guild.id})`,
        selectedUser ? `Member: ${selectedUser.tag} (${selectedUser.id})` : 'Member: All recorded members',
        `Exported: ${new Date().toISOString()}`,
        `Cases included: ${cases.length}`,
        '',
        'NOTE: This file contains private moderation information. Share it only with authorized staff.',
        '',
        '============================================================',
        '',
      ].join('\\n');
      const body = cases.map(formatCase).join('\\n\\n============================================================\\n\\n');
      const attachment = new AttachmentBuilder(Buffer.from(header + body + '\\n', 'utf8'), {
        name: `pluto-modlogs-${interaction.guild.id}-${selectedUser?.id || 'server'}-${Date.now()}.txt`,
        description: 'Private moderation case history export',
      });
      return interaction.editReply({
        content: `Here is the moderation history export (${cases.length} case${cases.length === 1 ? '' : 's'}). Keep this file restricted to authorized staff.`,
        files: [attachment],
      });
    }

    const description = cases.length
      ? cases.map(c => `**#${c.caseId} · ${c.action}**\\nTarget: ${c.target || c.targetUserId || 'Unknown'}\\nModerator: ${c.executor || c.moderatorId || 'Unknown'}\\nReason: ${c.reason || 'No reason provided'}\\n<t:${Math.floor(new Date(c.createdAt).getTime()/1000)}:R>`).join('\\n\\n').slice(0, 4000)
      : selectedUser ? `No moderation logs were found for ${selectedUser.tag}.` : 'No moderator logs were found.';
    const embed = new EmbedBuilder().setColor(0xA78BFA)
      .setTitle(selectedUser ? `Moderation History · ${selectedUser.tag}` : 'Recent Moderator Logs')
      .setDescription(description)
      .setFooter({ text: `Pluto ✦ · ${cases.length} entries` });
    return interaction.editReply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
