const $ = s => document.querySelector(s);
const state = { roblox: null, guilds: [], guildId: null, data: null, commands: [], page: 'overview', channels: [], roles: [], joinRoles: [], channelsLoaded: false, rolesLoaded: false, settingsLoading: false };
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
 const titles={overview:'Overview',commands:'Command catalogue',moderation:'Moderation',settings:'Server settings',roblox:'Roblox Management'};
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
  try{const out=await api('/api/guilds/'+state.guildId+'/moderation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:$('#mod-action').value,targetUserId:$('#mod-target').value.trim(),reason:$('#mod-reason').value.trim(),...(actionSelect.value==='timeout'?{duration:Number($('#mod-duration').value)}:{})})});toast(out.actionCompleted?'Discord action completed, but the mod-log post failed: '+out.error:'Action completed and posted to the server’s Audit channel. Case #'+out.case.caseId+' recorded.'+(out.dmSent?' Member notified by DM.': ' DM not delivered (they may have DMs closed, or notices are disabled).'));await loadGuild();}
  catch(e){toast(e.message);}finally{b.disabled=false;b.textContent='Apply action';}
 });
 document.querySelectorAll('[data-edit-case]').forEach(b=>b.addEventListener('click',async()=>{
  const item=state.data.moderationCases.find(c=>String(c.caseId)===b.dataset.editCase),reason=window.prompt('Edit the reason for case #'+b.dataset.editCase,item?.reason||'');if(reason===null)return;
  try{const out=await api('/api/guilds/'+state.guildId+'/cases/'+b.dataset.editCase,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({reason})});toast('Case reason updated.'+(out.dmSent?' Member notified by DM.':' DM not delivered.'));await loadGuild();}catch(e){toast(e.message);}
 }));
 document.querySelectorAll('[data-delete-case]').forEach(b=>b.addEventListener('click',async()=>{
  if(!window.confirm('Permanently delete case #'+b.dataset.deleteCase+' from Pluto’s case history?'))return;
  try{const out=await api('/api/guilds/'+state.guildId+'/cases/'+b.dataset.deleteCase,{method:'DELETE'});toast('Case deleted.'+(out.dmSent?' Member notified by DM.':' DM not delivered.'));await loadGuild();}catch(e){toast(e.message);}
 }));
}
function commands(){
 $('#content').innerHTML='<input class="search" id="search" placeholder="Search commands…">'+heading('Command catalogue','This list is built from Pluto’s approved command loader.')+'<div class="command-grid" id="commandList">'+state.commands.map(c=>'<article class="command" data-search="'+esc((c.name+' '+c.description+' '+c.category).toLowerCase())+'"><b>/'+esc(c.name)+'</b><p>'+esc(c.description)+'</p><span class="tag">'+esc(c.category)+'</span>'+(c.options?.length?'<small class="subtle"> · '+esc(c.options.map(o=>o.name).join(', '))+'</small>':'')+'</article>').join('')+'</div>';
 $('#search').addEventListener('input',e=>{const v=e.target.value.toLowerCase();document.querySelectorAll('.command').forEach(c=>c.classList.toggle('hidden',!c.dataset.search.includes(v)));});
}
async function settings(){
 const c=state.data.config||{},l=c.logging||{};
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
 '<div class="settings-layout"><div class="settings-index"><a href="#general-settings">General</a><a href="#audit-settings">Audit logs</a><a href="#joinrole-settings">Join roles</a></div><div class="settings-main"><div class="panel" id="general-settings"><h3>General</h3><div class="setting"><div><b>Command prefix</b><small>Prefix for Pluto text commands.</small></div><input id="prefix" type="text" maxlength="5" value="'+esc(c.prefix||'!')+'"></div><div class="setting"><div><b>Moderation direct messages</b><small>Send supported moderation notices to members.</small></div><input id="dms" class="switch" type="checkbox" '+(c.moderationDms!==false?'checked':'')+'></div><div class="setting"><div><b>Primary moderator role</b><small>Configured moderator role.</small></div><select id="mod-role">'+roleOptions(c.modRole||'')+'</select></div><div class="setting"><div><b>Manager roles</b><small>Roles allowed to manage moderation settings.</small></div><select id="manager-roles" multiple size="4">'+managerOptions+'</select></div></div><div class="panel" id="audit-settings"><h3>Audit logs</h3><div class="setting"><div><b>Audit logging</b><small>Enable configured audit events.</small></div><input id="logging" class="switch" type="checkbox" '+(l.enabled?'checked':'')+'></div><div class="setting"><div><b>Audit channel</b><small>Destination for audit events.</small></div><select id="channel">'+channelOptions(audit)+'</select></div><div class="save"><button id="save">Save settings</button></div></div>'+
 '<div class="settings-section-title"><h3>Join roles</h3><p>Choose which roles Pluto assigns automatically when someone joins.</p></div>'+
 '<div class="panel" id="joinrole-settings"><div class="setting"><div><b>Configured join roles</b><small>Select multiple roles to assign to new members.</small></div><select id="join-roles" multiple size="5">'+state.roles.map(r=>'<option value="'+r.id+'" '+(state.joinRoles.includes(r.id)?'selected':'')+'>'+esc(r.name)+'</option>').join('')+'</select></div><div class="save"><button id="save-joinroles">Save join roles</button></div></div>';
 $('#save').addEventListener('click',async()=>{
  const b=$('#save');b.disabled=true;b.textContent='Saving…';
  try{await api('/api/guilds/'+state.guildId+'/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefix:$('#prefix').value,moderationDms:$('#dms').checked,loggingEnabled:$('#logging').checked,auditChannelId:$('#channel').value||null,modRole:$('#mod-role').value||null,managerRoles:Array.from($('#manager-roles').selectedOptions).map(o=>o.value),})});toast('Server settings saved to Pluto.');await loadGuild();}
  catch(e){toast(e.message);}finally{b.disabled=false;b.textContent='Save settings';}
 });
 $('#save-joinroles').addEventListener('click',async()=>{
  const b=$('#save-joinroles');b.disabled=true;b.textContent='Saving…';
  try{const roleIds=Array.from($('#join-roles').selectedOptions).map(o=>o.value);await api('/api/guilds/'+state.guildId+'/joinroles',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({roleIds})});toast('Join roles updated.');await loadGuild();}
  catch(e){toast(e.message);}finally{b.disabled=false;b.textContent='Save join roles';}
 });
}

async function robloxManagement(){
 $('#content').innerHTML=heading('Roblox community management','Connect a Roblox account with group access to start managing your community.')+'<div class="panel loading-panel"><span class="loader"></span><p>Checking your Roblox connection…</p></div>';
 try{
  const data=await api('/api/guilds/'+state.guildId+'/roblox');state.roblox=data;
  if(!data.connected){
   $('#content').innerHTML=heading('Roblox Management','Bring your Roblox group and Discord server together.')+
   '<div class="roblox-hero"><div><span class="tag">ROBLOX INTEGRATION</span><h2>One place for your Roblox community.</h2><p>Connect the Roblox account that manages your group. Pluto will use the permissions you approve to load your group and its roles.</p><button class="action-button" id="connect-roblox">Connect Roblox account</button><small>Secure Roblox OAuth 2.0 · Your password is never shared with Pluto</small></div><div class="roblox-mark">R</div></div>'+
   '<div class="roblox-modules"><article class="panel platform-card"><b>Activity Management</b><p>Staff sessions, minutes, quotas and leaderboards.</p><span class="tag">Setup after group connection</span></article><article class="panel platform-card"><b>Ranking Center</b><p>Manage group roles with permission checks and audit history.</p><span class="tag">Setup after group connection</span></article><article class="panel platform-card"><b>Applications</b><p>Build applications, review submissions and approve candidates.</p><span class="tag">Module setup</span></article><article class="panel platform-card"><b>Sessions</b><p>Schedule trainings, shifts and interviews with attendance.</p><span class="tag">Module setup</span></article><article class="panel platform-card"><b>Staff Management</b><p>Profiles, activity, rank history, warnings and inactivity.</p><span class="tag">Module setup</span></article><article class="panel platform-card"><b>Role Binds</b><p>Sync Roblox group ranks to Discord roles.</p><span class="tag">Setup after group connection</span></article></div>';
   $('#connect-roblox').addEventListener('click',async()=>{const b=$('#connect-roblox');b.disabled=true;b.textContent='Opening Roblox…';try{const out=await api('/api/guilds/'+state.guildId+'/roblox/connect',{method:'POST'});location.href=out.url;}catch(e){toast(e.message);b.disabled=false;b.textContent='Connect Roblox account';}});
   return;
  }
  const account=data.account||{},group=data.group;
  $('#content').innerHTML=heading('Roblox Management','Your Roblox account is securely connected to this Discord server.')+
  '<div class="cards">'+stat('Roblox account',esc(account.username||'Connected'),esc(account.displayName||''))+stat('Group connection',group?esc(group.name):'Not selected',group?'Group ID '+esc(group.id):'Add the group you want Pluto to manage')+stat('Authorization','Active','OAuth 2.0 group access')+'</div>'+
  '<div class="panel roblox-group-panel"><h3>Connect a Roblox group</h3><p>Enter the group ID. Pluto will verify access and load the group roles available to your authorized account.</p><div class="roblox-group-form"><input id="roblox-group-id" inputmode="numeric" placeholder="Roblox group ID" value="'+esc(group?.id||'')+'"><button id="load-roblox-group" class="action-button">Connect group</button></div><div id="roblox-group-result" class="subtle">'+(group?'Connected to '+esc(group.name):'No group selected yet.')+'</div></div>'+
  '<div class="roblox-modules"><article class="panel"><b>Activity Management</b><p>Staff sessions, minutes, quotas and leaderboards.</p><span class="tag">Next setup module</span></article><article class="panel"><b>Ranking Center</b><p>Group roles and authorized rank management.</p><span class="tag">Group access ready</span></article><article class="panel"><b>Applications</b><p>Custom questions, reviews and applicant decisions.</p><span class="tag">Next setup module</span></article><article class="panel"><b>Sessions</b><p>Trainings, shifts, interviews and attendance.</p><span class="tag">Next setup module</span></article><article class="panel"><b>Staff Management</b><p>Profiles, activity, rank history and warnings.</p><span class="tag">Next setup module</span></article><article class="panel"><b>Role Binds</b><p>Map Roblox group ranks to Discord roles.</p><span class="tag">Next setup module</span></article></div>'+
  '<div class="panel roblox-disconnect"><div><b>Roblox authorization</b><p>Disconnecting revokes Pluto’s stored group access for this server.</p></div><button class="mini danger" id="disconnect-roblox">Disconnect</button></div>';
  $('#load-roblox-group').addEventListener('click',async()=>{const b=$('#load-roblox-group'),result=$('#roblox-group-result');b.disabled=true;b.textContent='Checking group…';result.textContent='Verifying your group access with Roblox…';try{const out=await api('/api/guilds/'+state.guildId+'/roblox/group',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({groupId:$('#roblox-group-id').value.trim()})});result.textContent='Connected to '+out.group.name+'. '+out.roles.length+' group roles loaded.';toast('Roblox group connected.');await robloxManagement();}catch(e){result.textContent=e.message;toast(e.message);}finally{b.disabled=false;b.textContent='Connect group';}});
  $('#disconnect-roblox').addEventListener('click',async()=>{if(!confirm('Disconnect Roblox group access for this server?'))return;try{await api('/api/guilds/'+state.guildId+'/roblox',{method:'DELETE'});toast('Roblox access disconnected.');await robloxManagement();}catch(e){toast(e.message);}});
 }catch(e){$('#content').innerHTML=heading('Roblox Management','We could not load the Roblox connection.')+'<div class="panel error-panel">'+esc(e.message)+'</div>';}
}

function render(){if(!state.data)return;if(state.page==='overview')overview();if(state.page==='commands')commands();if(state.page==='moderation')moderation();if(state.page==='settings')settings();if(state.page==='roblox')robloxManagement();}
async function boot(){
 try{
  const [me,commandData]=await Promise.all([api('/api/me'),api('/api/commands')]);
  state.guilds=me.guilds;state.commands=commandData.commands;
  $('#username').textContent=me.user.global_name||me.user.username;$('#avatar').src=me.user.avatarUrl;
  if(!state.guilds.length){showApp();$('#content').innerHTML='<div class="panel empty">No servers found where you have Manage Server permission and Pluto is installed.</div>';return;}
  state.guildId=state.guilds.find(g=>g.id===new URLSearchParams(location.search).get('guild'))?.id||state.guilds[0].id;$('#guild').innerHTML=state.guilds.map(g=>'<option value="'+g.id+'">'+esc(g.name)+'</option>').join('');
  showApp();$('#guild').value=state.guildId;await loadGuild();if(new URLSearchParams(location.search).get('roblox')==='connected'){page('roblox');history.replaceState({},'',location.pathname+'?guild='+state.guildId+'#roblox');}
 }catch(e){if(e.status===401){showLogin();return;}showApp();$('#content').innerHTML='<div class="panel error-panel"><h3>Could not load your dashboard</h3><p>'+esc(e.message||'A temporary connection issue occurred.')+'</p><button class="action-button" id="retry-dashboard">Try again</button></div>';$('#retry-dashboard')?.addEventListener('click',boot);}
}
document.addEventListener('click',e=>{const n=e.target.closest('[data-page]');if(n)page(n.dataset.page);const g=e.target.closest('[data-go]');if(g)page(g.dataset.go);});
$('#guild').addEventListener('change',async e=>{state.guildId=e.target.value;state.channels=[];state.roles=[];state.channelsLoaded=false;state.rolesLoaded=false;await loadGuild().catch(err=>toast(err.message));});
$('#logout').addEventListener('click',async()=>{await fetch('/auth/logout',{method:'POST',credentials:'same-origin'});showLogin();});
boot();