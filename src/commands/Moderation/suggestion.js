import { SlashCommandBuilder, EmbedBuilder, ChannelType, MessageFlags } from 'discord.js';

const SUGGESTION_FORUM_ID = '1578137079211368618';
const EMBED_COLOR = 0xA78BFA;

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

        const suggestion = interaction.options.getString('suggestion', true).trim();
        const forum = await client.channels.fetch(SUGGESTION_FORUM_ID).catch(() => null);

        if (!forum || forum.type !== ChannelType.GuildForum) {
            return interaction.editReply({
                content: 'The suggestions forum is currently unavailable. Please try again later or contact the Pluto team.',
            });
        }

        const timestamp = Math.floor(Date.now() / 1000);
        const user = interaction.user;
        const server = interaction.guild;

        const suggestionEmbed = new EmbedBuilder()
            .setColor(EMBED_COLOR)
            .setTitle('New Suggestion')
            .setDescription(suggestion)
            .addFields(
                {
                    name: 'Submitted by',
                    value: `@${user.username}\n` + `User ID: \`${user.id}\``,
                    inline: true,
                },
                {
                    name: 'Server',
                    value: `${server.name}\nServer ID: \`${server.id}\``,
                    inline: true,
                },
                {
                    name: 'Submitted',
                    value: `<t:${timestamp}:F>\n<t:${timestamp}:R>`,
                    inline: false,
                },
            )
            .setThumbnail(user.displayAvatarURL({ size: 256 }))
            .setFooter({ text: 'Pluto ✦ Suggestions' })
            .setTimestamp(new Date(timestamp * 1000));

        const promptEmbed = new EmbedBuilder()
            .setColor(EMBED_COLOR)
            .setDescription('Have an idea you would like to share? Submit your own suggestion in any server with **/suggestion**.')
            .setFooter({ text: 'Thank you for helping us improve Pluto ✦' });

        const thread = await forum.threads.create({
            name: `Suggestion by ${user.username}`.slice(0, 100),
            message: {
                embeds: [suggestionEmbed, promptEmbed],
                allowedMentions: { parse: [] },
            },
            reason: `Suggestion submitted by ${user.username} (${user.id}) from ${server.name} (${server.id})`,
        });

        await interaction.editReply({
            content: `Your suggestion has been submitted successfully: ${thread.url}`,
        });
    },
};
