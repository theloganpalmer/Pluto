import crypto from 'node:crypto';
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
  .addSubcommand(s=>s.setName('disable').setDescription('Disable all verification panels in this server')),
 async execute(interaction, _config, client) {
  return withErrorHandling(async()=>{
   if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) throw createError('Manage Guild required',ErrorTypes.PERMISSION,'You need Manage Server permission to configure verification.');
   const sub=interaction.options.getSubcommand();
   const config=await getGuildConfig(client,interaction.guildId);
   if(sub==='disable'){config.verification={...(config.verification||{}),enabled:false,panels:(config.verification?.panels||[]).map(panel=>({...panel,enabled:false}))};await setGuildConfig(client,interaction.guildId,config);return InteractionHelper.safeReply(interaction,{embeds:[successEmbed('Verification Disabled','All verification panels in this server have been disabled.')]});}
   const mode=interaction.options.getString('mode')||'general';
   if(!process.env.VERIFICATION_OAUTH_SECRET||process.env.VERIFICATION_OAUTH_SECRET.length<32||!process.env.DASHBOARD_URL) throw createError('OAuth environment missing',ErrorTypes.CONFIGURATION,'Verification is not configured on the hosting service yet.');
   const channel=interaction.options.getChannel('channel'),role=interaction.options.getRole('verified_role'),logChannel=interaction.options.getChannel('log_channel');
   const me=interaction.guild.members.me||await interaction.guild.members.fetchMe();
   if(role.id===interaction.guildId||role.managed||role.position>=me.roles.highest.position) throw createError('Invalid role hierarchy',ErrorTypes.PERMISSION,'Choose a normal role positioned below Pluto’s highest role.');
   if(!me.permissions.has(PermissionFlagsBits.ManageRoles)) throw createError('Manage Roles missing',ErrorTypes.PERMISSION,'Pluto needs Manage Roles permission.');
   if(!me.permissions.has(PermissionFlagsBits.ManageChannels)) throw createError('Manage Channels missing',ErrorTypes.PERMISSION,'Pluto needs Manage Channels permission to restrict the server to verification channels until members are verified.');
   const message=interaction.options.getString('message')|| (mode==='general'?'Verify your Discord account to receive access to the server.':mode==='roblox'?'Link your Roblox account to receive access to the server.':'Complete Discord and Roblox verification to receive access to the server.');
   const panelId=crypto.randomUUID().replace(/-/g,'').slice(0,16);
   await InteractionHelper.safeDefer(interaction);
   const panel=await channel.send({embeds:[createEmbed({title:mode==='general'?'Server Verification':mode==='roblox'?'Roblox Verification':'Server and Roblox Verification',description:message,color:getColor('success')})],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('pluto_verify_oauth:'+panelId).setLabel(mode==='general'?'Verify':mode==='roblox'?'Verify with Roblox':'Complete Verification').setStyle(ButtonStyle.Success).setEmoji('✅'))]});
   const panelConfig={id:panelId,enabled:true,mode,provider:mode==='general'?'discord_oauth2':'roblox_oauth2',channelId:channel.id,messageId:panel.id,roleId:role.id,logChannelId:logChannel?.id||null,message,createdAt:new Date().toISOString()};
   const existingPanels=Array.isArray(config.verification?.panels)?config.verification.panels:[];
   const legacyPanel=config.verification?.enabled&&config.verification?.channelId&&config.verification?.roleId
    ? [{id:'legacy',enabled:true,mode:config.verification.mode||'general',provider:config.verification.provider,channelId:config.verification.channelId,messageId:config.verification.messageId,roleId:config.verification.roleId,logChannelId:config.verification.logChannelId||null,message:config.verification.message||'Verify to receive access.'}]
    : [];
   const panels=[...existingPanels,...legacyPanel.filter(old=>!existingPanels.some(item=>item.id===old.id)),panelConfig];
   const verificationConfig={...(config.verification||{}),enabled:true,panels,lockdownEnabled:true};
   const lockedChannels=await applyVerificationGuildLock(interaction.guild,verificationConfig);
   config.verification=verificationConfig;
   await setGuildConfig(client,interaction.guildId,config);
   return InteractionHelper.safeEditReply(interaction,{embeds:[successEmbed('Verification Panel Created','Type: '+mode+'\\nPanel: '+channel+'\\nVerified role: '+role+'\\nPanel ID: `'+panelId+'`\\nTotal panels: '+panels.length+'\\nAccess updated across '+lockedChannels+' channels.\\nLogs: '+(logChannel||'Disabled'))]});
  },{command:'verification',subcommand:interaction.options.getSubcommand()})(interaction);
 }
};
