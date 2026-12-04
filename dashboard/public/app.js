const $ = s => document.querySelector(s);
const state = { guilds: [], guildId: null, data: null, commands: [], page: 'overview', channels: [], roles: [], joinRoles: [], channelsLoaded: false, rolesLoaded: false, settingsLoading: false };
const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date = value => { const d = new Date(value); return value && !isNaN(d) ? d.toLocaleString() : 'Unknown'; };
async function api(url, options) {
  const response = await fetch(url, Object.assign({ credentials:'same-origin' }, options || {}));
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) showLogin();
  if (!response.ok) { const error = new Error(data.error || 'Request failed.'); error.status = response.status; throw error; }
  return data;
}
function showLogin(){ $('#login').classList.remove('hidden'); $('#app').classList.add('hidden'); }
function showApp(){ $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); }
function toast(message){ const n=$('#notice'); n.textContent=message; n.classList.remove('hidden'); window.clearTimeout(toast.timer); toast.timer=window.setTimeout(()=>n.classList.add('hidden'),4500); }
function stat(label,value,note){ return '<div class="card"><label>'+label+'</label><strong>'+value+'</strong><small>'+note+'</small></div>'; }
function heading(title,subtitle,action){ return '<div class="head"><div><h2>'+title+'</h2><p>'+subtitle+'</p></div>'+(action||'')+'</div>'; }
async function loadGuild(){ state.data=await api('/api/guilds/'+state.guildId+'/data');state.joinRoles=state.data.joinRoles||[];render(); }
function page(name){
 state.page=name;document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===name));
 const titles={overview:'Overview',commands:'Command catalogue',moderation:'Moderation',settings:'Server settings'};
 $('#title').textContent=titles[name];$('#crumb').textContent=name.toUpperCase();render();$('#content').classList.remove('page-enter');void $('#content').offsetWidth;$('#content').classList.add('page-enter');
}
function overview(){
 const d=state.data,recent=d.moderationCases.slice(0,6);
 const rows=recent.map(c=>'<tr><td>#'+esc(c.caseId)+'</td><td><span class="tag">'+esc(c.action)+'</span></td><td>'+esc(c.target||c.targetUserId||'Unknown')+'</td><td>'+esc(c.executor||c.moderatorId||'Unknown')+'</td><td class="subtle">'+date(c.createdAt)+'</td></tr>').join('');
 $('#content').innerHTML='<div class="cards">'+stat('Moderation cases',d.stats.moderationCases,'Recorded case history')+stat('Slash commands',state.commands.length,'Loaded by Pluto’s command loader')+stat('Join roles',state.joinRoles.length,'Automatically assigned roles')+'</div>'+heading('Recent moderation activity','Latest recorded actions for '+esc(d.guild.name),'<button class="mini" data-go="moderation">Manage cases</button>')+'<div class="panel">'+(rows?'<table class="table"><thead><tr><th>Case</th><th>Action</th><th>Target</th><th>Moderator</th><th>Date</th></tr></thead><tbody>'+rows+'</tbody></table>':'<div class="empty">No moderation cases have been recorded yet.</div>')+'</div>'+heading('Pluto connection','Settings and case records are read from the same database used by the bot.')+'<div class="panel"><span class="tag green">Connected</span><p class="subtle">Changes made here are saved to Pluto’s shared server configuration.</p></div>';
}
function moderation(){
 const rows=state.data.moderationCases.map(c=>'<tr><td>#'+esc(c.caseId)+'</td><td><span class="tag">'+esc(c.action)+'</span></td><td>'+esc(c.target||c.targetUserId||'Unknown')+'</td><td>'+esc(c.executor||c.moderatorId||'Unknown')+'</td><td>'+esc(c.reason||'No reason provided')+'</td><td class="subtle">'+date(c.createdAt)+'</td><td><button class="mini" data-edit-case="'+esc(c.caseId)+'">Edit</button> <button class="mini danger" data-delete-case="'+esc(c.caseId)+'">Delete</button></td></tr>').join('');
 $('#content').innerHTML=heading('Moderation actions','Apply actions through Discord and manage Pluto’s case records.')+
 '<div class="panel action-panel"><div class="action-title"><div><b>New moderation action</b><p class="subtle">The action is applied through Discord and recorded as a Pluto case.</p></div></div><div class="action-form"><select id="mod-action"><option value="warn">Warn</option><option value="timeout">Timeout</option><option value="kick">Kick</option><option value="ban">Ban</option><option value="softban">Softban</option><option value="unban">Unban</option></select><input id="mod-target" placeholder="Discord user ID"><input id="mod-reason" placeholder="Reason (optional)"><div id="duration-wrap" class="duration-wrap"><select id="mod-duration"><option value="5">5 minutes</option><option value="10" selected>10 minutes</option><option value="30">30 minutes</option><option value="60">1 hour</option><option value="360">6 hours</option><option value="1440">1 day</option><option value="10080">1 week</option></select></div><button id="run-mod" class="action-button">Apply action</button></div><p class="subtle">Your Discord permissions and Pluto’s bot permissions and role hierarchy are checked before an action is applied.</p></div>'+
 heading('Moderation case history','Up to 100 recent cases · '+state.data.stats.moderationCases+' total recorded.')+
 '<div class="panel">'+(rows?'<table class="table"><thead><tr><th>Case</th><th>Action</th><th>Target</th><th>Moderator</th><th>Reason</th><th>Created</th><th>Manage</th></tr></thead><tbody>'+rows+'</tbody></table>':'<div class="empty">No moderation cases are available.</div>')+'</div>';
 const durationWrap=$('#duration-wrap'); const actionSelect=$('#mod-action'); const syncDuration=()=>durationWrap.classList.toggle('hidden',actionSelect.value!=='timeout'); actionSelect.addEventListener('change',syncDuration); syncDuration();
 $('#run-mod').addEventListener('click',async()=>{
  const b=$('#run-mod');b.disabled=true;b.textContent='Applying…';
  try{const out=await api('/api/guilds/'+state.guildId+'/moderation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:$('#mod-action').value,targetUserId:$('#mod-target').value.trim(),reason:$('#mod-reason').value.trim(),...(actionSelect.value==='timeout'?{duration:Number($('#mod-duration').value)}:{})})});toast(out.actionCompleted?'Discord action completed, but the mod-log post failed: '+out.error:'Action completed and posted to the server’s Audit channel. Case #'+out.case.caseId+' recorded.');await loadGuild();}
  catch(e){toast(e.message);}finally{b.disabled=false;b.textContent='Apply action';}
 });
 document.querySelectorAll('[data-edit-case]').forEach(b=>b.addEventListener('click',async()=>{
  const item=state.data.moderationCases.find(c=>String(c.caseId)===b.dataset.editCase),reason=window.prompt('Edit the reason for case #'+b.dataset.editCase,item?.reason||'');if(reason===null)return;
  try{await api('/api/guilds/'+state.guildId+'/cases/'+b.dataset.editCase,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({reason})});toast('Case reason updated.');await loadGuild();}catch(e){toast(e.message);}
 }));
 document.querySelectorAll('[data-delete-case]').forEach(b=>b.addEventListener('click',async()=>{
  if(!window.confirm('Permanently delete case #'+b.dataset.deleteCase+' from Pluto’s case history?'))return;
  try{await api('/api/guilds/'+state.guildId+'/cases/'+b.dataset.deleteCase,{method:'DELETE'});toast('Case deleted.');await loadGuild();}catch(e){toast(e.message);}
 }));
}
function commands(){
 $('#content').innerHTML='<input class="search" id="search" placeholder="Search commands…">'+heading('Command catalogue','This list is built from Pluto’s approved command loader.')+'<div class="command-grid" id="commandList">'+state.commands.map(c=>'<article class="command" data-search="'+esc((c.name+' '+c.description+' '+c.category).toLowerCase())+'"><b>/'+esc(c.name)+'</b><p>'+esc(c.description)+'</p><span class="tag">'+esc(c.category)+'</span>'+(c.options?.length?'<small class="subtle"> · '+esc(c.options.map(o=>o.name).join(', '))+'</small>':'')+'</article>').join('')+'</div>';
 $('#search').addEventListener('input',e=>{const v=e.target.value.toLowerCase();document.querySelectorAll('.command').forEach(c=>c.classList.toggle('hidden',!c.dataset.search.includes(v)));});
}
async function settings(){
 const c=state.data.config||{},l=c.logging||{},w=state.data.welcome||{};
 if(!state.channelsLoaded || !state.rolesLoaded){
  if(state.settingsLoading) return;
  state.settingsLoading=true;
  $('#content').innerHTML=heading('Settings','Loading this server’s channels and roles…')+'<div class="panel loading-panel"><span class="loader"></span><p>Getting your Discord server configuration</p></div>';
  const results=await Promise.allSettled([
   state.channelsLoaded?Promise.resolve({channels:state.channels}):api('/api/guilds/'+state.guildId+'/channels'),
   state.rolesLoaded?Promise.resolve({roles:state.roles}):api('/api/guilds/'+state.guildId+'/roles')
  ]);
  if(results[0].status==='fulfilled'){state.channels=results[0].value.channels||[];state.channelsLoaded=true;}
  if(results[1].status==='fulfilled'){state.roles=results[1].value.roles||[];state.rolesLoaded=true;}
  state.settingsLoading=false;
  const failed=results.filter(x=>x.status==='rejected');
  if(state.page!=='settings') return;
  if(failed.length){
   const message=failed.map(x=>x.reason?.message||'Unknown error').join('; ');
   $('#content').innerHTML=heading('Settings','Discord did not return all server configuration data.')+'<div class="panel error-panel"><h3>Could not load settings</h3><p>'+esc(message)+'</p><button class="action-button" id="retry-settings">Try again</button></div>';
   $('#retry-settings').addEventListener('click',()=>{state.channelsLoaded=false;state.rolesLoaded=false;settings();});
   return;
  }
  return settings();
 }
 const channelOptions=selected=>'<option value="">Not configured</option>'+state.channels.map(ch=>'<option value="'+ch.id+'" '+(ch.id===selected?'selected':'')+'>#'+esc(ch.name)+'</option>').join('');
 const roleOptions=selected=>'<option value="">Not configured</option>'+state.roles.map(r=>'<option value="'+r.id+'" '+(r.id===selected?'selected':'')+'>'+esc(r.name)+'</option>').join('');
 const managerOptions=state.roles.map(r=>'<option value="'+r.id+'" '+((c.managerRoles||[]).includes(r.id)?'selected':'')+'>'+esc(r.name)+'</option>').join('');
 const audit=(l.channels&&l.channels.audit)||c.logChannelId||'';
 $('#content').innerHTML=heading('Server settings','Manage configuration stored in Pluto’s shared database.')+
 '<div class="settings-layout"><div class="settings-index"><a href="#general-settings">General</a><a href="#audit-settings">Audit logs</a><a href="#welcome-settings">Welcome & goodbye</a><a href="#joinrole-settings">Join roles</a></div><div class="settings-main"><div class="panel" id="general-settings"><h3>General</h3><div class="setting"><div><b>Command prefix</b><small>Prefix for Pluto text commands.</small></div><input id="prefix" type="text" maxlength="5" value="'+esc(c.prefix||'!')+'"></div><div class="setting"><div><b>Moderation direct messages</b><small>Send supported moderation notices to members.</small></div><input id="dms" class="switch" type="checkbox" '+(c.moderationDms!==false?'checked':'')+'></div><div class="setting"><div><b>Primary moderator role</b><small>Configured moderator role.</small></div><select id="mod-role">'+roleOptions(c.modRole||'')+'</select></div><div class="setting"><div><b>Manager roles</b><small>Roles allowed to manage moderation settings.</small></div><select id="manager-roles" multiple size="4">'+managerOptions+'</select></div></div><div class="panel" id="audit-settings"><h3>Audit logs</h3><div class="setting"><div><b>Audit logging</b><small>Enable configured audit events.</small></div><input id="logging" class="switch" type="checkbox" '+(l.enabled?'checked':'')+'></div><div class="setting"><div><b>Audit channel</b><small>Destination for audit events.</small></div><select id="channel">'+channelOptions(audit)+'</select></div><h3>Other destinations</h3><div class="setting"><div><b>Report channel</b><small>Destination for user reports.</small></div><select id="report-channel">'+channelOptions(c.reportChannelId||'')+'</select></div><div class="setting"><div><b>Birthday channel</b><small>Destination for birthday messages.</small></div><select id="birthday-channel">'+channelOptions(c.birthdayChannelId||'')+'</select></div><div class="save"><button id="save">Save settings</button></div></div>'+
 '<div class="settings-section-title"><h3>Welcome & goodbye</h3><p>Choose where Pluto posts member arrival and departure messages.</p></div>'+
 '<div class="panel" id="welcome-settings"><div class="setting"><div><b>Welcome messages</b><small>Turn welcome messages on or off.</small></div><input id="welcome-enabled" class="switch" type="checkbox" '+(w.enabled?'checked':'')+'></div><div class="setting"><div><b>Welcome channel</b><small>Where new-member messages are sent.</small></div><select id="welcome-channel">'+channelOptions(w.channelId||'')+'</select></div><div class="setting"><div><b>Welcome message</b><small>Supports {user}, {username}, {server}, {memberCount}.</small></div><input id="welcome-message" type="text" maxlength="2000" value="'+esc(w.welcomeMessage||'')+'"></div><div class="setting"><div><b>Ping new members</b><small>Mention the member in the welcome message.</small></div><input id="welcome-ping" class="switch" type="checkbox" '+(w.welcomePing?'checked':'')+'></div><div class="setting"><div><b>Welcome image URL</b><small>Optional HTTP or HTTPS image.</small></div><input id="welcome-image" type="text" value="'+esc(w.welcomeImage||'')+'"></div><div class="setting"><div><b>Auto-assigned role</b><small>Single role configured by Pluto’s /autorole feature.</small></div><select id="autorole">'+roleOptions((w.roleIds||[])[0]||'')+'</select></div><h3>Goodbye messages</h3><div class="setting"><div><b>Goodbye messages</b><small>Turn goodbye messages on or off.</small></div><input id="goodbye-enabled" class="switch" type="checkbox" '+(w.goodbyeEnabled?'checked':'')+'></div><div class="setting"><div><b>Goodbye channel</b><small>Where member departure messages are sent.</small></div><select id="goodbye-channel">'+channelOptions(w.goodbyeChannelId||'')+'</select></div><div class="setting"><div><b>Goodbye message</b><small>Message shown when a member leaves.</small></div><input id="leave-message" type="text" maxlength="2000" value="'+esc(w.leaveMessage||'')+'"></div><div class="setting"><div><b>Ping leaving members</b><small>Enable or disable the goodbye ping.</small></div><input id="goodbye-ping" class="switch" type="checkbox" '+(w.goodbyePing?'checked':'')+'></div><div class="save"><button id="save-welcome">Save welcome settings</button></div></div>'+
 '<div class="settings-section-title"><h3>Join roles</h3><p>Choose which roles Pluto assigns automatically when someone joins.</p></div>'+
 '<div class="panel" id="joinrole-settings"><div class="setting"><div><b>Configured join roles</b><small>Select multiple roles to assign to new members.</small></div><select id="join-roles" multiple size="5">'+state.roles.map(r=>'<option value="'+r.id+'" '+(state.joinRoles.includes(r.id)?'selected':'')+'>'+esc(r.name)+'</option>').join('')+'</select></div><div class="save"><button id="save-joinroles">Save join roles</button></div></div>';
 $('#save').addEventListener('click',async()=>{
  const b=$('#save');b.disabled=true;b.textContent='Saving…';
  try{await api('/api/guilds/'+state.guildId+'/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefix:$('#prefix').value,moderationDms:$('#dms').checked,loggingEnabled:$('#logging').checked,auditChannelId:$('#channel').value||null,modRole:$('#mod-role').value||null,managerRoles:Array.from($('#manager-roles').selectedOptions).map(o=>o.value),reportChannelId:$('#report-channel').value||null,birthdayChannelId:$('#birthday-channel').value||null})});toast('Server settings saved to Pluto.');await loadGuild();}
  catch(e){toast(e.message);}finally{b.disabled=false;b.textContent='Save settings';}
 });
 $('#test-logs').addEventListener('click',async()=>{
  const b=$('#test-logs');b.disabled=true;b.textContent='Sending…';
  try{
   const channelId=$('#channel').value;
   if(!channelId) throw new Error('Choose an Audit channel first.');
   await api('/api/guilds/'+state.guildId+'/logging/test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({channelId})});
   toast('Test log sent. Check the selected Audit channel in Discord.');
  }catch(e){toast(e.message);}finally{b.disabled=false;b.textContent='Send test log';}
 });
 $('#save-welcome').addEventListener('click',async()=>{
  const b=$('#save-welcome');b.disabled=true;b.textContent='Saving…';
  try{const role=$('#autorole').value;await api('/api/guilds/'+state.guildId+'/welcome',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled:$('#welcome-enabled').checked,channelId:$('#welcome-channel').value||null,welcomeMessage:$('#welcome-message').value,welcomePing:$('#welcome-ping').checked,welcomeImage:$('#welcome-image').value.trim()||null,roleIds:role?[role]:[],goodbyeEnabled:$('#goodbye-enabled').checked,goodbyeChannelId:$('#goodbye-channel').value||null,leaveMessage:$('#leave-message').value,goodbyePing:$('#goodbye-ping').checked})});toast('Welcome settings saved to Pluto.');await loadGuild();}
  catch(e){toast(e.message);}finally{b.disabled=false;b.textContent='Save welcome settings';}
 });
 $('#save-joinroles').addEventListener('click',async()=>{
  const b=$('#save-joinroles');b.disabled=true;b.textContent='Saving…';
  try{const roleIds=Array.from($('#join-roles').selectedOptions).map(o=>o.value);await api('/api/guilds/'+state.guildId+'/joinroles',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({roleIds})});toast('Join roles updated.');await loadGuild();}
  catch(e){toast(e.message);}finally{b.disabled=false;b.textContent='Save join roles';}
 });
}
function render(){if(!state.data)return;if(state.page==='overview')overview();if(state.page==='commands')commands();if(state.page==='moderation')moderation();if(state.page==='settings')settings();}
async function boot(){
 try{
  const [me,commandData]=await Promise.all([api('/api/me'),api('/api/commands')]);
  state.guilds=me.guilds;state.commands=commandData.commands;
  $('#username').textContent=me.user.global_name||me.user.username;$('#avatar').src=me.user.avatarUrl;
  if(!state.guilds.length){showApp();$('#content').innerHTML='<div class="panel empty">No servers found where you have Manage Server permission and Pluto is installed.</div>';return;}
  state.guildId=state.guilds[0].id;$('#guild').innerHTML=state.guilds.map(g=>'<option value="'+g.id+'">'+esc(g.name)+'</option>').join('');
  showApp();await loadGuild();
 }catch(e){if(e.status===401){showLogin();return;}showApp();$('#content').innerHTML='<div class="panel error-panel"><h3>Could not load your dashboard</h3><p>'+esc(e.message||'A temporary connection issue occurred.')+'</p><button class="action-button" id="retry-dashboard">Try again</button></div>';$('#retry-dashboard')?.addEventListener('click',boot);}
}
document.addEventListener('click',e=>{const n=e.target.closest('[data-page]');if(n)page(n.dataset.page);const g=e.target.closest('[data-go]');if(g)page(g.dataset.go);});
$('#guild').addEventListener('change',async e=>{state.guildId=e.target.value;state.channels=[];state.roles=[];state.channelsLoaded=false;state.rolesLoaded=false;await loadGuild().catch(err=>toast(err.message));});
$('#logout').addEventListener('click',async()=>{await fetch('/auth/logout',{method:'POST',credentials:'same-origin'});showLogin();});
boot();