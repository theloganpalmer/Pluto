import { SlashCommandBuilder, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, MessageFlags } from 'discord.js';
import { createEmbed, successEmbed } from '../../utils/embeds.js';
import { getModerationCases, updateModerationCaseReason, logEvent } from '../../utils/moderation.js';
import { sendModerationNotice } from '../../services/moderation/moderationService.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
export default {
    data: new SlashCommandBuilder()
        .setName('cases')
        .setDescription('View moderation cases and audit logs')
        
        .setDMPermission(false)
        .addStringOption(option =>
            option.setName('filter')
                .setDescription('Filter cases by type or user')
                .addChoices(
                    { name: 'All Cases', value: 'all' },
                    { name: 'Bans', value: 'Member Banned' },
                    { name: 'Kicks', value: 'Member Kicked' },
                    { name: 'Timeouts', value: 'Member Timed Out' },
                    { name: 'Warnings', value: 'User Warned' },
                    { name: 'Softbans', value: 'Member Softbanned' },
                    { name: 'Purges', value: 'Messages Purged' },
                    { name: 'Channel Locks', value: 'Channel Locked' },
                    { name: 'Channel Unlocks', value: 'Channel Unlocked' },
                    { name: 'Slowmode Changes', value: 'Channel Slowmode Updated' }
                )
        )
        .addUserOption(option =>
            option.setName('user')
                .setDescription('Filter cases by specific user')
        )
        .addIntegerOption(option =>
            option.setName('case_id')
                .setDescription('Case number to edit when using new_reason')
                .setMinValue(1)
        )
        .addStringOption(option =>
            option.setName('new_reason')
                .setDescription('New reason for the selected case')
                .setMaxLength(500)
        )
        .addBooleanOption(option =>
            option.setName('statistics')
                .setDescription('Show moderation statistics instead of the case list')
        )
        .addIntegerOption(option =>
            option.setName('limit')
                .setDescription('Number of cases to show (default: 10)')
                .setMinValue(1)
                .setMaxValue(50)
        ),

    category: 'moderation',
    requiredPermissions: PermissionFlagsBits.ViewAuditLog,

    async execute(interaction, config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction);
        if (!deferSuccess) {
            logger.warn(`Cases interaction defer failed`, {
                userId: interaction.user.id,
                guildId: interaction.guildId,
                commandName: 'cases'
            });
            return;
        }

        try {
            const caseIdToEdit = interaction.options.getInteger('case_id');
            const newReason = interaction.options.getString('new_reason');
            if (caseIdToEdit || newReason) {
                if (!caseIdToEdit || !newReason?.trim()) {
                    throw new Error('To edit a case reason, provide both **case_id** and **new_reason**.');
                }

                const updated = await updateModerationCaseReason(
                    interaction.guild.id,
                    caseIdToEdit,
                    newReason.trim(),
                    interaction.user.id,
                );
                if (!updated.success) {
                    throw new Error(`Case #${caseIdToEdit} was not found in this server.`);
                }

                await logEvent({
                    client,
                    guild: interaction.guild,
                    event: {
                        action: 'Case Reason Updated',
                        target: `Case #${caseIdToEdit}`,
                        executor: `${interaction.user.tag} (${interaction.user.id})`,
                        reason: `Previous reason: ${updated.previousReason} | New reason: ${newReason.trim()}`,
                        caseId: caseIdToEdit,
                        metadata: { moderatorId: interaction.user.id, caseId: caseIdToEdit },
                    },
                });

                let dmSent = false;
                if (updated.case?.targetUserId) {
                    try {
                        const target = await client.users.fetch(updated.case.targetUserId);
                        dmSent = await sendModerationNotice({
                            user: target,
                            guild: interaction.guild,
                            moderator: interaction.user,
                            action: 'Case Reason Updated',
                            reason: `The reason for case #${caseIdToEdit} was updated to: ${newReason.trim()}`,
                            caseId: caseIdToEdit,
                        });
                    } catch (dmError) {
                        logger.warn('Could not deliver case update DM', { caseId: caseIdToEdit, userId: updated.case.targetUserId, error: dmError.message });
                    }
                }

                return await InteractionHelper.safeEditReply(interaction, {
                    embeds: [successEmbed('Case Reason Updated', `Reason for case **#${caseIdToEdit}** has been updated.${dmSent ? '\\n\\nThe affected member was notified by DM.' : '\\n\\nThe case was updated, but a DM could not be delivered.'}\n\n**New reason:** ${newReason.trim()}`)],
                });
            }

            if (interaction.options.getBoolean('statistics')) {
                const allCases = await getModerationCases(interaction.guild.id, { limit: 1000 });
                const count = (action) => allCases.filter((entry) => entry.action === action).length;
                const statsEmbed = createEmbed({
                    title: 'Moderation Statistics',
                    description: [
                        `**Total retained cases:** ${allCases.length}`,
                        '',
                        `**Bans:** ${count('Member Banned')}`,
                        `**Softbans:** ${count('Member Softbanned')}`,
                        `**Kicks:** ${count('Member Kicked')}`,
                        `**Timeouts:** ${count('Member Timed Out')}`,
                        `**Timeout removals:** ${count('Member Untimeouted')}`,
                        `**Unbans:** ${count('Member Unbanned')}`,
                        `**Warnings issued:** ${count('User Warned')}`,
                        `**Warning changes:** ${count('Warning Deleted') + count('Warnings Cleared')}`,
                        `**Purges:** ${count('Messages Purged')}`,
                        `**Channel locks:** ${count('Channel Locked')}`,
                        `**Channel unlocks:** ${count('Channel Unlocked')}`,
                        `**Slowmode changes:** ${count('Channel Slowmode Updated')}`,
                    ].join('\\n'),
                    footer: 'Statistics cover the latest 1,000 retained cases.',
                });
                return await InteractionHelper.safeEditReply(interaction, { embeds: [statsEmbed] });
            }

            const filterType = interaction.options.getString('filter') || 'all';
            const targetUser = interaction.options.getUser('user');
            const limit = interaction.options.getInteger('limit') || 10;

            const filters = {
                limit,
                action: filterType === 'all' ? undefined : filterType,
                userId: targetUser?.id
            };

            const cases = await getModerationCases(interaction.guild.id, filters);

            if (cases.length === 0) {
                throw new Error(targetUser 
                    ? `No moderation cases found for ${targetUser.tag}`
                    : `No ${filterType === 'all' ? '' : filterType} cases found in this server.`
                );
            }

            const CASES_PER_PAGE = 5;
            const totalPages = Math.ceil(cases.length / CASES_PER_PAGE);
            let currentPage = 1;

            const createCasesEmbed = (page) => {
                const startIndex = (page - 1) * CASES_PER_PAGE;
                const endIndex = startIndex + CASES_PER_PAGE;
                const pageCases = cases.slice(startIndex, endIndex);

                const embed = createEmbed({
                    title: 'Moderation Cases',
                    description: `Showing moderation cases for **${interaction.guild.name}**\n\n**Page ${page} of ${totalPages}**`
                });

                pageCases.forEach(case_ => {
                    const date = new Date(case_.createdAt).toLocaleDateString();
                    const time = new Date(case_.createdAt).toLocaleTimeString();
                    
                    embed.addFields({
                        name: `Case #${case_.caseId} - ${case_.action}`,
                        value: `**Target:** ${case_.target}\n**Moderator:** ${case_.executor}\n**Date:** ${date} at ${time}\n**Reason:** ${case_.reason || 'No reason provided'}`,
                        inline: false
                    });
                });

                embed.setFooter({
                    text: `Total cases: ${cases.length} | Filter: ${filterType}${targetUser ?` | User: ${targetUser.tag}`: ''}`
                });

                return embed;
            };

            const createNavigationRow = (page) => {
                const row = new ActionRowBuilder();
                
                const prevButton = new ButtonBuilder()
                    .setCustomId('prev_page')
                    .setLabel('⬅️ Previous')
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(page === 1);

                const pageInfoButton = new ButtonBuilder()
                    .setCustomId('page_info')
                    .setLabel(`Page ${page}/${totalPages}`)
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(true);

                const nextButton = new ButtonBuilder()
                    .setCustomId('next_page')
                    .setLabel('Next ➡️')
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(page === totalPages);

                row.addComponents(prevButton, pageInfoButton, nextButton);
                return row;
            };

            const message = await interaction.editReply({ 
                embeds: [createCasesEmbed(currentPage)], 
                components: [createNavigationRow(currentPage)]
            });

            const collector = message.createMessageComponentCollector({
                componentType: ComponentType.Button,
time: 120000
            });

            collector.on('collect', async (buttonInteraction) => {
                await buttonInteraction.deferUpdate();

                if (buttonInteraction.user.id !== interaction.user.id) {
                    await buttonInteraction.followUp({
                        content: 'You cannot use these buttons. Run `/cases` to get your own case view.',
                        flags: MessageFlags.Ephemeral
                    });
                    return;
                }

                const { customId } = buttonInteraction;

                if (customId === 'prev_page' && currentPage > 1) {
                    currentPage--;
                } else if (customId === 'next_page' && currentPage < totalPages) {
                    currentPage++;
                }

                await interaction.editReply({
                    embeds: [createCasesEmbed(currentPage)],
                    components: [createNavigationRow(currentPage)]
                });
            });

            collector.on('end', async () => {
                const disabledRow = createNavigationRow(currentPage);
                disabledRow.components.forEach(button => button.setDisabled(true));
                
                try {
                    await message.edit({
                        components: [disabledRow]
                    });
                } catch (error) {
                }
            });

        } catch (error) {
            logger.error('Error in cases command:', error);
            return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'An error occurred while retrieving moderation cases. Please try again later.' });
        }
    }
};