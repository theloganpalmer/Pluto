import crypto from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { db } from '../utils/database/wrapper.js';
const DASHBOARD_HOST=process.env.DASHBOARD_URL||process.env.RAILWAY_SERVICE_PLUTO_DASHBOARD_URL||'';
const BASE_URL=(/^https?:\\/\\//i.test(DASHBOARD_HOST)?DASHBOARD_HOST:'https://'+DASHBOARD_HOST).replace(/\\/$/,'');
const SECRET=process.env.VERIFICATION_OAUTH_SECRET||'';
export default {customId:'pluto_verify_oauth',async execute(interaction){
 if(!interaction.guildId)return interaction.reply({content:'Verification can only be started inside a server.',flags:MessageFlags.Ephemeral});
 if(!BASE_URL||SECRET.length<32)return interaction.reply({content:'Online verification is temporarily unavailable. Contact a server administrator.',flags:MessageFlags.Ephemeral});
 const nonce=crypto.randomBytes(24).toString('hex'),expiresAt=Date.now()+300000;
 const body=Buffer.from(JSON.stringify({guildId:interaction.guildId,userId:interaction.user.id,nonce,expiresAt})).toString('base64url');
 const signature=crypto.createHmac('sha256',SECRET).update(body).digest('base64url');
 await db.set('temp:pluto_verification_state:'+nonce,{guildId:interaction.guildId,userId:interaction.user.id,expiresAt},300);
 const url=BASE_URL+'/verify/start?state='+encodeURIComponent(body+'.'+signature);
 return interaction.reply({content:'Continue to Discord to securely verify your account. This link expires in 5 minutes and is tied to your Discord account.',components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Continue with Discord').setStyle(ButtonStyle.Link).setURL(url))],flags:MessageFlags.Ephemeral});
}};
