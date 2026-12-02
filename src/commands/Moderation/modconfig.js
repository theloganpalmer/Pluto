import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
} from 'discord.js';
import { createEmbed, successEmbed, infoEmbed } from '../../utils/embeds.js';
import { getGuildConfig, updateGuildConfig } from '../../services/config/guildConfig.js';

function canManageSettings(member, guild, config) {
  const managerRoles = Array.isArray(config?.managerRoles) ? config.managerRoles : [];
  const hasManagerRole = managerRoles.some((roleId) => member.roles?.cache?.has(roleId));
  return guild.ownerId === member.id || member.permissions.has(PermissionFlagsBits.Administrator)
    || member.permissions.has(PermissionFlagsBits.ManageGuild) || hasManagerRole;
}

export default {
  data: new SlashCommandBuilder()
    .setName('modconfig')
    .setDescription('Configure Pluto moderation roles and logging.')
    .setDMPermission(false)
    .addSubcommand((sub) => sub.setName('manager-add').setDescription('Add a manager role.')
      .addRoleOption((o) => o.setName('role').setDescription('Role allowed to manage moderation settings.').setRequired(true)))
    .addSubcommand((sub) => sub.setName('manager-remove').setDescription('Remove a manager role.')
      .addRoleOption((o) => o.setName('role').setDescription('Manager role to remove.').setRequired(true)))
    .addSubcommand((sub) => sub.setName('manager-list').setDescription('Show configured manager roles.'))
    .addSubcommand((sub) => sub.setName('moderator-role').setDescription('Set or clear the primary moderator role.')
      .addRoleOption((o) => o.setName('role').setDescription('Moderator role. Leave empty to clear.').setRequired(false)))
    .addSubcommand((sub) => sub.setName('log-channel').setDescription('Set the moderation audit-log channel.')
      .addChannelOption((o) => o.setName('channel').setDescription('Text channel for moderation logs.').addChannelTypes(ChannelType.GuildText).setRequired(false))
      .addBooleanOption((o) => o.setName('disable').setDescription('Clear the current moderation log channel.').setRequired(false)))
    .addSubcommand((sub) => sub.setName('settings').setDescription('View the current moderation configuration.')),

  category: 'Moderation',

  async execute(interaction, _config, client) {
    if (!interaction.guild) return;
    const current = await getGuildConfig(client, interaction.guild.id);
    if (!canManageSettings(interaction.member, interaction.guild, current)) {
      return interaction.reply({ embeds: [infoEmbed('Permission Required', 'Only the server owner, an administrator, or a member with Manage Server can change moderation settings.')], flags: MessageFlags.Ephemeral });
    }

    const sub = interaction.options.getSubcommand();

    if (sub === 'manager-add' || sub === 'manager-remove') {
      const role = interaction.options.getRole('role', true);
      const roles = new Set(Array.isArray(current.managerRoles) ? current.managerRoles : []);
      if (sub === 'manager-add') roles.add(role.id);
      else roles.delete(role.id);
      const managerRoles = [...roles];
      await updateGuildConfig(client, interaction.guild.id, { managerRoles });
      return interaction.reply({
        embeds: [successEmbed(sub === 'manager-add' ? 'Manager Role Added' : 'Manager Role Removed',
          sub === 'manager-add' ? `${role} can now manage moderation settings and use moderation commands.` : `${role} was removed from the manager role list.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'manager-list') {
      const roles = (current.managerRoles || []).map((id) => interaction.guild.roles.cache.get(id)).filter(Boolean);
      return interaction.reply({
        embeds: [createEmbed({ title: 'Moderation Manager Roles', description: roles.length ? roles.map((role) => `• ${role} (${role.id})`).join('\n') : 'No manager roles configured. Add one with `/modconfig manager-add`.', color: 'primary' })],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'moderator-role') {
      const role = interaction.options.getRole('role');
      await updateGuildConfig(client, interaction.guild.id, { modRole: role?.id ?? null });
      return interaction.reply({
        embeds: [successEmbed('Moderator Role Updated', role ? `${role} is now the primary moderator role.` : 'The primary moderator role has been cleared.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'log-channel') {
      const channel = interaction.options.getChannel('channel');
      const disable = interaction.options.getBoolean('disable') === true;
      if (!channel && !disable) {
        return interaction.reply({ embeds: [infoEmbed('Choose a Channel', 'Select a text channel or set **disable** to true to clear the current moderation log channel.')], flags: MessageFlags.Ephemeral });
      }
      const logging = {
        ...(current.logging || {}),
        enabled: !disable,
        channels: { ...(current.logging?.channels || {}), audit: disable ? null : channel.id },
      };
      await updateGuildConfig(client, interaction.guild.id, { logging, logChannelId: disable ? null : channel.id, enableLogging: !disable });
      return interaction.reply({
        embeds: [successEmbed('Moderation Logging Updated', disable ? 'Moderation audit logging has been disabled.' : `Moderation logs will be sent to ${channel}.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    const modRole = current.modRole ? interaction.guild.roles.cache.get(current.modRole) : null;
    const managerRoles = (current.managerRoles || []).map((id) => interaction.guild.roles.cache.get(id)).filter(Boolean);
    const auditId = current.logging?.channels?.audit || current.logChannelId;
    const auditChannel = auditId ? interaction.guild.channels.cache.get(auditId) : null;
    return interaction.reply({
      embeds: [createEmbed({
        title: 'Pluto Moderation Settings',
        description: [
          `**Moderator role:** ${modRole || 'Not set'}`,
          `**Manager roles:** ${managerRoles.length ? managerRoles.join(', ') : 'None configured'}`,
          `**Audit log channel:** ${auditChannel || 'Not set'}`,
          `**Logging:** ${current.logging?.enabled ? 'Enabled' : 'Disabled'}`,
        ].join('\n'),
        color: 'primary',
        footer: 'Use /modconfig to update these settings.',
      })],
      flags: MessageFlags.Ephemeral,
    });
  },
};
