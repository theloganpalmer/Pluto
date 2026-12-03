import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } from 'discord.js';
import { getModerationCases } from '../../utils/moderation.js';
export default {
  data: new SlashCommandBuilder().setName('modlogs').setDescription('View the most recent moderator actions in this server')
    .setDefaultMemberPermissions(PermissionFlagsBits.ViewAuditLog)
    .addIntegerOption(o => o.setName('limit').setDescription('Number of entries to show').setMinValue(1).setMaxValue(20)),
  category: 'Moderation',
  async execute(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ViewAuditLog)) return interaction.reply({ content: 'You need View Audit Log.', flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const limit = interaction.options.getInteger('limit') || 10;
    const cases = await getModerationCases(interaction.guild.id, { limit });
    const description = cases.length ? cases.map(c => `**#${c.caseId} · ${c.action}**\nTarget: ${c.target}\nModerator: ${c.executor}\nReason: ${c.reason || 'No reason provided'}\n<t:${Math.floor(new Date(c.createdAt).getTime()/1000)}:R>`).join('\n\n').slice(0, 4000) : 'No moderator logs were found.';
    return interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle('Recent Moderator Logs').setDescription(description).setFooter({ text: `Pluto ✦ · ${cases.length} entries` })], flags: MessageFlags.Ephemeral });
  },
};