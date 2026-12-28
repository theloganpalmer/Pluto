import { SlashCommandBuilder, EmbedBuilder, ChannelType, MessageFlags } from 'discord.js';

const SUGGESTION_FORUM_ID = '1578137079211368618';
const EMBED_COLOR = 0xA78BFA;

async function publishSuggestion({ guild, user, client, suggestion }) {
    const forum = await client.channels.fetch(SUGGESTION_FORUM_ID).catch(() => null);

    if (!forum || forum.type !== ChannelType.GuildForum) {
        throw new Error('The suggestions forum is currently unavailable. Please try again later or contact the Pluto team.');
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const suggestionEmbed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle('New Suggestion')
        .setDescription(suggestion)
        .addFields(
            {
                name: 'Submitted by',
                value: `@${user.username}\nUser ID: \`${user.id}\``,
                inline: true,
            },
            {
                name: 'Server',
                value: `${guild.name}\nServer ID: \`${guild.id}\``,
                inline: true,
            },
            {
                name: 'Submitted',
                value: `<t:${timestamp}:F>\n<t:${timestamp}:R>`,
                inline: false,
            },
        )
        .setThumbnail(user.displayAvatarURL({ size: 256 }))
        .setFooter({ text: 'Pluto ✦ Suggestions | Auto-close: 5 hours' })
        .setTimestamp(new Date(timestamp * 1000));

    const promptEmbed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setDescription('Have an idea you would like to share? Submit your own suggestion in any server with **/suggestion** or your server prefix followed by **suggestion**.')
        .setFooter({ text: 'Thank you for helping us improve Pluto ✦' });

    const thread = await forum.threads.create({
        name: `Suggestion by ${user.username}`.slice(0, 100),
        message: {
            embeds: [suggestionEmbed, promptEmbed],
            allowedMentions: { parse: [] },
        },
        reason: `Suggestion submitted by ${user.username} (${user.id}) from ${guild.name} (${guild.id})`,
    });

    // Lock immediately so the suggestion is read-only from the moment it is published.
    await thread.setLocked(true, 'Suggestions are read-only; automatic closure is scheduled after five hours.');
    return thread;
}

export async function closeExpiredSuggestionThreads(client) {
    const forum = await client.channels.fetch(SUGGESTION_FORUM_ID).catch(() => null);
    if (!forum || forum.type !== ChannelType.GuildForum) return;

    const activeThreads = await forum.threads.fetchActive();
    const cutoff = Date.now() - (5 * 60 * 60 * 1000);

    for (const thread of activeThreads.threads.values()) {
        if (thread.parentId !== SUGGESTION_FORUM_ID || thread.createdTimestamp > cutoff) continue;

        try {
            const starterMessage = await thread.fetchStarterMessage();
            const footerText = starterMessage?.embeds?.[0]?.footer?.text || '';
            if (!footerText.includes('Auto-close: 5 hours')) continue;

            if (!thread.locked) {
                await thread.setLocked(true, 'Suggestion threads are read-only.');
            }
            await thread.setArchived(true, 'Suggestion automatically closed five hours after submission.');
        } catch (error) {
            // Keep processing other suggestions if one thread cannot be closed.
            console.error(`Unable to auto-close suggestion thread ${thread.id}:`, error);
        }
    }
}

export default {
    data: new SlashCommandBuilder()
        .setName('suggestion')
        .setDescription('Submit a suggestion for Pluto or the community')
        .addStringOption((option) =>
            option
                .setName('suggestion')
                .setDescription('Tell us what you would like to suggest')
                .setMinLength(5)
                .setMaxLength(1500)
                .setRequired(true),
        ),
    category: 'Moderation',

    async execute(interaction, _config, client) {
        if (!interaction.inGuild() || !interaction.guild) {
            return interaction.reply({
                content: 'You can only submit suggestions from a server.',
                flags: MessageFlags.Ephemeral,
            });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        try {
            const suggestion = interaction.options.getString('suggestion', true).trim();
            const thread = await publishSuggestion({
                guild: interaction.guild,
                user: interaction.user,
                client,
                suggestion,
            });

            return interaction.editReply({
                content: `Your suggestion has been submitted successfully: ${thread.url}`,
            });
        } catch (error) {
            return interaction.editReply({
                content: error.message || 'Your suggestion could not be submitted. Please try again later.',
            });
        }
    },

    // Prefix commands use the same guild-specific prefix resolved by messageCreate.
    // Example: !suggestion Please add a server-wide suggestion board.
    async prefixExecute(messageContext, _config, client) {
        const suggestion = messageContext.options.getString('suggestion')?.trim();

        if (!messageContext.guild || !suggestion) {
            return messageContext.reply({
                content: 'Usage: [prefix]suggestion <your suggestion>',
            });
        }

        if (suggestion.length < 5 || suggestion.length > 1500) {
            return messageContext.reply({
                content: 'Your suggestion must be between 5 and 1,500 characters.',
            });
        }

        try {
            const thread = await publishSuggestion({
                guild: messageContext.guild,
                user: messageContext.user,
                client,
                suggestion,
            });

            return messageContext.reply({
                content: `Your suggestion has been submitted successfully: ${thread.url}`,
            });
        } catch (error) {
            return messageContext.reply({
                content: error.message || 'Your suggestion could not be submitted. Please try again later.',
            });
        }
    },
};
