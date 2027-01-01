import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { getGuildConfig, setGuildConfig } from '../../services/config/guildConfig.js';
import { createEmbed, successEmbed } from '../../utils/embeds.js';
import { getColor } from '../../config/bot.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { createError, ErrorTypes, withErrorHandling } from '../../utils/errorHandler.js';
import { applyVerificationGuildLock } from '../../services/verificationAccessService.js';

export default {
 data: new SlashCommandBuilder().setName('verification').setDescription('Configure secure Discord OAuth2 verification')
  .addSubcommand(s=>s.setName('setup').setDescription('Create an OAuth2 verification panel')
   .addChannelOption(o=>o.setName('channel').setDescription('Panel channel').addChannelTypes(ChannelType.GuildText).setRequired(true))
   .addRoleOption(o=>o.setName('verified_role').setDescription('Role assigned after verification').setRequired(true))
   .addChannelOption(o=>o.setName('log_channel').setDescription('Optional verification log channel').addChannelTypes(ChannelType.GuildText).setRequired(false))
   .addStringOption(o=>o.setName('mode').setDescription('Choose what members must complete').addChoices(
    {name:'General server verification',value:'general'},
    {name:'Roblox account verification',value:'roblox'},
    {name:'Both general and Roblox verification',value:'both'}
   ).setRequired(false))
   .addStringOption(o=>o.setName('message').setDescription('Panel message').setMaxLength(1800)))
  .addSubcommand(s=>s.setName('disable').setDescription('Disable OAuth2 verification')),
 async execute(interaction, _config, client) {
  return withErrorHandling(async()=>{
   if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) throw createError('Manage Guild required',ErrorTypes.PERMISSION,'You need Manage Server permission to configure verification.');
   const sub=interaction.options.getSubcommand();
   const config=await getGuildConfig(client,interaction.guildId);
   if(sub==='disable'){config.verification={...(config.verification||{}),enabled:false};await setGuildConfig(client,interaction.guildId,config);return InteractionHelper.safeReply(interaction,{embeds:[successEmbed('Verification Disabled','Verification is disabled.')]});}
   const mode=interaction.options.getString('mode')||'general';
   if(!process.env.VERIFICATION_OAUTH_SECRET||process.env.VERIFICATION_OAUTH_SECRET.length<32||!process.env.DASHBOARD_URL) throw createError('OAuth environment missing',ErrorTypes.CONFIGURATION,'Verification is not configured on the hosting service yet.');
   if((mode==='roblox'||mode==='both')&&(!process.env.VERIFICATION_OAUTH_SECRET||process.env.VERIFICATION_OAUTH_SECRET.length<32||!process.env.DASHBOARD_URL)) throw createError('Roblox OAuth environment missing',ErrorTypes.CONFIGURATION,'Roblox OAuth is not configured on Pluto yet.');
   const channel=interaction.options.getChannel('channel'),role=interaction.options.getRole('verified_role'),logChannel=interaction.options.getChannel('log_channel');
   const me=interaction.guild.members.me||await interaction.guild.members.fetchMe();
   if(role.id===interaction.guildId||role.managed||role.position>=me.roles.highest.position) throw createError('Invalid role hierarchy',ErrorTypes.PERMISSION,'Choose a normal role positioned below Pluto’s highest role.');
   if(!me.permissions.has(PermissionFlagsBits.ManageRoles)) throw createError('Manage Roles missing',ErrorTypes.PERMISSION,'Pluto needs Manage Roles permission.');
   if(!me.permissions.has(PermissionFlagsBits.ManageChannels)) throw createError('Manage Channels missing',ErrorTypes.PERMISSION,'Pluto needs Manage Channels permission to restrict the server to the verification channel until members are verified.');
   const message=interaction.options.getString('message')||'Verify your Discord account to receive access to the server.';
   await InteractionHelper.safeDefer(interaction);
   const panel=await channel.send({embeds:[createEmbed({title:'Server Verification',description:message,color:getColor('success')})],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('pluto_verify_oauth').setLabel(mode==='general'?'Verify':'Verify with Roblox').setStyle(ButtonStyle.Success).setEmoji('✅'))]});
   const verificationConfig={enabled:true,mode,provider:mode==='general'?'discord_oauth2':'roblox_oauth2',channelId:channel.id,messageId:panel.id,roleId:role.id,logChannelId:logChannel?.id||null,message,lockdownEnabled:true};
   const lockedChannels=await applyVerificationGuildLock(interaction.guild,verificationConfig);
   config.verification=verificationConfig;
   await setGuildConfig(client,interaction.guildId,config);
   return InteractionHelper.safeEditReply(interaction,{embeds:[successEmbed('Verification Enabled','Panel: '+channel+'\\nVerified role: '+role+'\\nAccess locked across '+lockedChannels+' channels.\\nOnly the verification channel is visible before verification.\\nLogs: '+(logChannel||'Disabled'))]});
  },{command:'verification',subcommand:interaction.options.getSubcommand()})(interaction);
 }
};
