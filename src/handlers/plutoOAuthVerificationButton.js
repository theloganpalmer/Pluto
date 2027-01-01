import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { getGuildConfig } from '../services/config/guildConfig.js';
import { verifyUser } from '../services/verificationService.js';
import { getRobloxLinkByDiscordId, createRobloxAuthorizationUrl, createDiscordAuthorizationUrl } from '../services/robloxOAuthService.js';

export default {
  customId: 'pluto_verify_oauth',
  async execute(interaction, _client, args = []) {
    if (!interaction.guildId) {
      return interaction.reply({ content: 'Verification can only be started inside a server.', flags: MessageFlags.Ephemeral });
    }

    const config = await getGuildConfig(interaction.client, interaction.guildId);
    const rootVerification = config?.verification;
    const panelId = args[0] || null;
    const verification = panelId
      ? (rootVerification?.panels || []).find(panel => panel.id === panelId && panel.enabled !== false)
      : rootVerification;
    if (!verification?.enabled) {
      return interaction.reply({ content: 'Verification is not enabled in this server.', flags: MessageFlags.Ephemeral });
    }

    const mode = verification.mode || 'general';
    if (mode === 'general') {
      try {
        const url = await createDiscordAuthorizationUrl(interaction.guildId, interaction.user.id, panelId);
        return interaction.reply({
          content: 'Continue with Discord to confirm your account. Pluto only receives your Discord identity. This link is tied to your Discord account and expires in 10 minutes.',
          components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Continue with Discord').setStyle(ButtonStyle.Link).setURL(url))],
          flags: MessageFlags.Ephemeral,
        });
      } catch (error) {
        return interaction.reply({ content: error.message || 'Discord verification is temporarily unavailable.', flags: MessageFlags.Ephemeral });
      }
    }

    if (mode === 'roblox' || mode === 'both') {
      const linked = await getRobloxLinkByDiscordId(interaction.user.id);
      if (!linked) {
        try {
          const url = await createRobloxAuthorizationUrl(interaction.guildId, interaction.user.id, panelId);
          return interaction.reply({
            content: 'Continue to Roblox to securely link your account. This link expires in 10 minutes and is tied to your Discord account. Pluto never receives your Roblox password.',
            components: [new ActionRowBuilder().addComponents(
              new ButtonBuilder().setLabel('Continue with Roblox').setStyle(ButtonStyle.Link).setURL(url),
            )],
            flags: MessageFlags.Ephemeral,
          });
        } catch (error) {
          return interaction.reply({ content: error.message || 'Roblox verification is temporarily unavailable.', flags: MessageFlags.Ephemeral });
        }
      }
    }

    const result = await verifyUser(interaction.client, interaction.guildId, interaction.user.id, {
      source: mode === 'general' ? 'verification_panel' : 'roblox_oauth',
      moderatorId: null,
      roleId: verification.roleId,
    });
    return interaction.reply({
      content: result.status === 'already_verified'
        ? 'You are already verified. You can access the server.'
        : `Verification complete. You have been given the **${result.roleName}** role.`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
