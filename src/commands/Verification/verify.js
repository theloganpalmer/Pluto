import { SlashCommandBuilder, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { infoEmbed, successEmbed } from '../../utils/embeds.js';
import { verifyUser } from '../../services/verificationService.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';
import { createRobloxAuthorizationUrl, createDiscordAuthorizationUrl, getRobloxLinkByDiscordId } from '../../services/robloxOAuthService.js';

export default {
  data: new SlashCommandBuilder()
    .setName('verify')
    .setDescription('Verify yourself and link your Roblox account when required'),
  category: 'Verification',
  async execute(interaction, _config, client) {
    if (!interaction.guildId) {
      return InteractionHelper.safeReply(interaction, {
        content: 'Use this command inside the server you want to verify in.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const guildConfig = await getGuildConfig(client, interaction.guildId);
    const verification = guildConfig?.verification;
    if (!verification?.enabled) {
      return InteractionHelper.safeReply(interaction, {
        embeds: [infoEmbed('Verification Unavailable', 'This server has not enabled Pluto verification.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const panels = Array.isArray(verification.panels)
      ? verification.panels.filter(panel => panel.enabled !== false && panel.roleId)
      : [];
    const member = await interaction.guild.members.fetch(interaction.user.id);
    const linked = await getRobloxLinkByDiscordId(interaction.user.id);

    // Each configured panel represents an independent verification requirement.
    // Prefer a requirement the member has not completed yet.
    const pendingPanel = panels.find(panel => {
      const hasRole = member.roles.cache.has(panel.roleId);
      const needsRoblox = panel.mode === 'roblox' || panel.mode === 'both';
      return !hasRole || (needsRoblox && !linked);
    });

    if (pendingPanel) {
      const requiresRoblox = pendingPanel.mode === 'roblox' || pendingPanel.mode === 'both';
      if (!requiresRoblox) {
        try {
          const url = await createDiscordAuthorizationUrl(interaction.guildId, interaction.user.id, pendingPanel.id);
          return InteractionHelper.safeReply(interaction, {
            embeds: [{ color: 0xA78BFA, title: 'Verify with Discord', description: 'Continue with Discord to confirm your account. Pluto only receives your Discord identity. This link is tied to your Discord account and expires in 10 minutes.', footer: { text: 'Pluto ✦ Secure Discord Verification' } }],
            components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Continue with Discord').setStyle(ButtonStyle.Link).setURL(url))],
            flags: MessageFlags.Ephemeral,
          });
        } catch (error) {
          return InteractionHelper.safeReply(interaction, { embeds: [infoEmbed('Discord Verification Unavailable', error.message || 'Please contact a server administrator.')], flags: MessageFlags.Ephemeral });
        }
      }
      if (!requiresRoblox) {
      try {
        const url = await createDiscordAuthorizationUrl(interaction.guildId, interaction.user.id);
        return InteractionHelper.safeReply(interaction, {
          embeds: [{ color: 0xA78BFA, title: 'Verify with Discord', description: 'Continue with Discord to confirm your account. Pluto only receives your Discord identity. This link is tied to your Discord account and expires in 10 minutes.', footer: { text: 'Pluto ✦ Secure Discord Verification' } }],
          components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Continue with Discord').setStyle(ButtonStyle.Link).setURL(url))],
          flags: MessageFlags.Ephemeral,
        });
      } catch (error) {
        return InteractionHelper.safeReply(interaction, { embeds: [infoEmbed('Discord Verification Unavailable', error.message || 'Please contact a server administrator.')], flags: MessageFlags.Ephemeral });
      }
    }
    if (requiresRoblox && !linked) {
        try {
          const url = await createRobloxAuthorizationUrl(interaction.guildId, interaction.user.id, pendingPanel.id);
          return InteractionHelper.safeReply(interaction, {
            embeds: [{
              color: 0xA78BFA,
              title: 'Verify with Roblox',
              description: 'You have completed any Discord verification that is already assigned to your account. Continue to Roblox to link your account and complete this verification requirement. Pluto receives your Roblox identity and public profile information only. Your Roblox password is never shared with Pluto.',
              footer: { text: 'Pluto ✦ Secure Roblox Verification' },
            }],
            components: [new ActionRowBuilder().addComponents(
              new ButtonBuilder().setLabel('Continue with Roblox').setStyle(ButtonStyle.Link).setURL(url),
            )],
            flags: MessageFlags.Ephemeral,
          });
        } catch (error) {
          return InteractionHelper.safeReply(interaction, {
            embeds: [infoEmbed('Roblox Verification Unavailable', error.message || 'Please contact a server administrator.')],
            flags: MessageFlags.Ephemeral,
          });
        }
      }

      const result = await verifyUser(client, interaction.guildId, interaction.user.id, {
        source: requiresRoblox ? 'roblox_oauth' : 'command_self',
        moderatorId: null,
        roleId: pendingPanel.roleId,
      });
      return InteractionHelper.safeReply(interaction, {
        embeds: [result.status === 'already_verified'
          ? infoEmbed('Already Verified', 'You have already completed this verification requirement.')
          : successEmbed('Verification Complete', `You have completed the **${requiresRoblox ? 'Roblox' : 'general server'}** verification requirement and received the **${result.roleName}** role.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    // Backwards compatibility for servers still using the original single-panel configuration.
    const mode = verification.mode || 'general';
    const requiresRoblox = mode === 'roblox' || mode === 'both';
    if (requiresRoblox && !linked) {
      try {
        const url = await createRobloxAuthorizationUrl(interaction.guildId, interaction.user.id);
        return InteractionHelper.safeReply(interaction, {
          embeds: [{
            color: 0xA78BFA,
            title: 'Verify with Roblox',
            description: 'Continue to Roblox to confirm ownership of your account. Pluto receives your Roblox identity and public profile information only. Your Roblox password is never shared with Pluto.',
            footer: { text: 'Pluto ✦ Secure Roblox Verification' },
          }],
          components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setLabel('Continue with Roblox').setStyle(ButtonStyle.Link).setURL(url),
          )],
          flags: MessageFlags.Ephemeral,
        });
      } catch (error) {
        return InteractionHelper.safeReply(interaction, {
          embeds: [infoEmbed('Roblox Verification Unavailable', error.message || 'Please contact a server administrator.')],
          flags: MessageFlags.Ephemeral,
        });
      }
    }

    const result = await verifyUser(client, interaction.guildId, interaction.user.id, {
      source: requiresRoblox ? 'roblox_oauth' : 'command_self',
      moderatorId: null,
    });
    return InteractionHelper.safeReply(interaction, {
      embeds: [result.status === 'already_verified'
        ? infoEmbed('Already Verified', requiresRoblox ? 'Your Roblox account is linked and you already have access.' : 'You are already verified.')
        : successEmbed('Verification Complete', requiresRoblox
          ? 'Your Roblox account is linked and your verified role has been assigned.'
          : `You have been verified and given the **${result.roleName}** role. Welcome to the server!`)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
