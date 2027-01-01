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
 const base='/api/guilds/'+state.guildId+'/roblox';
 const escRole=(v)=>esc(v);
 $('#content').innerHTML=heading('Roblox Management','Connect your group and manage its staff, activity and operations.')+'<div class="panel loading-panel"><span class="loader"></span><p>Loading your Roblox workspace…</p></div>';
 try{
  const connection=await api(base);state.roblox=connection;
  if(!connection.connected || !connection.group){
   $('#content').innerHTML=heading('Roblox Management','Connect the Roblox account and group you are using for this Discord server.')+
    '<div class="roblox-hero"><div><span class="tag">ROBLOX INTEGRATION</span><h2>Bring your community into Pluto.</h2><p>Authorize your Roblox account, then connect the group you want to manage. Each Discord server keeps its own Roblox connection.</p><button class="action-button" id="connect-roblox">'+(connection.connected?'Reconnect Roblox account':'Connect Roblox account')+'</button></div><div class="roblox-mark">R</div></div>'+
    (connection.connected?'<div class="panel roblox-group-panel"><h3>Choose your test group</h3><p>Enter the Roblox group ID you want Pluto to manage.</p><div class="roblox-group-form"><input id="roblox-group-id" inputmode="numeric" placeholder="Roblox group ID"><button id="load-roblox-group" class="action-button">Connect group</button></div></div>':'');
   $('#connect-roblox').addEventListener('click',async()=>{const b=$('#connect-roblox');b.disabled=true;b.textContent='Opening Roblox…';try{const out=await api(base+'/connect',{method:'POST'});location.href=out.url;}catch(e){toast(e.message);b.disabled=false;b.textContent='Connect Roblox account';}});
   $('#load-roblox-group')?.addEventListener('click',async()=>{const b=$('#load-roblox-group');b.disabled=true;b.textContent='Checking…';try{const out=await api(base+'/group',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({groupId:$('#roblox-group-id').value.trim()})});toast('Connected '+out.group.name+' with '+out.roles.length+' roles.');await robloxManagement();}catch(e){toast(e.message);}finally{b.disabled=false;b.textContent='Connect group';}});
   return;
  }
  const data=await api(base+'/manage');state.rbxData=data;
  const tabs=[['overview','Overview'],['activity','Activity'],['ranking','Ranking'],['applications','Applications'],['sessions','Sessions'],['staff','Staff'],['binds','Role binds']];
  const tab=state.rbxTab||'overview';
  const nav='<div class="roblox-tabs">'+tabs.map(([id,label])=>'<button class="mini '+(tab===id?'active':'')+'" data-rbx-tab="'+id+'">'+label+'</button>').join('')+'</div>';
  let body='';
  if(tab==='overview'){
   body='<div class="cards">'+stat('Connected group',esc(data.group.name),'Group ID '+esc(data.group.id))+stat('Group roles',data.group.roles.length,'Available destination ranks')+stat('Tracked staff',data.activity.length,'Activity profiles recorded')+stat('Applications',data.applicationsList.length,'Recent submissions')+'</div>'+
   '<div class="roblox-modules">'+[['activity','Activity Management','Track server-side playtime, weekly quotas and staff activity.'],['ranking','Ranking Center','Promote and demote members using your authorized group access.'],['applications','Application Center','Build forms and review incoming staff applications.'],['sessions','Session Management','Schedule trainings, shifts and record attendance.'],['staff','Staff Management','Keep staff notes, warnings and strikes in one place.'],['binds','Discord Role Binds','Synchronize Discord roles with Roblox group ranks.']].map(x=>'<button class="panel platform-card" data-rbx-tab="'+x[0]+'"><b>'+x[1]+'</b><p>'+x[2]+'</p><span class="tag">Open module →</span></button>').join('')+'</div>'+
   '<div class="panel"><b>Connected as '+esc(data.group.name)+'</b><p class="subtle">Roblox account: '+esc(state.roblox.account?.username||'Connected')+' · Group ID '+esc(data.group.id)+'</p><button class="mini" id="refresh-roblox-group">Refresh group roles</button> <button class="mini danger" id="disconnect-roblox">Disconnect this server</button></div>'+
   '<div class="panel"><h3>Roblox management activity</h3>'+(data.audit?.length?data.audit.slice(0,12).map(a=>'<article class="application-row"><div><b>'+esc(a.action.replaceAll('_',' '))+'</b><p>'+esc(a.detail)+'</p><small class="subtle">'+date(a.at)+'</small></div></article>').join(''):'<div class="empty">No management actions recorded yet.</div>')+'</div>';
  }
  if(tab==='activity'){
   const activityRows=data.activity.map(a=>'<tr><td>'+esc(a.username||a.userId)+'</td><td>'+esc(a.totalMinutes||0)+' min</td><td>'+esc(a.weeklyMinutes||0)+' / '+esc(data.settings.activity.quotaMinutes)+' min</td><td><span class="tag">'+((a.weeklyMinutes||0)>=data.settings.activity.quotaMinutes?'Quota met':'Below quota')+'</span></td><td>'+date(a.lastSeenAt)+'</td><td><button class="mini" data-reset-activity="'+esc(a.userId)+'">Reset week</button></td></tr>').join('');
   body=heading('Activity Management','Track staff time from your Roblox experience. The integration runs in ServerScriptService, not in a client LocalScript.')+
   '<div class="cards">'+stat('Weekly quota',esc(data.settings.activity.quotaMinutes)+' min','Required per staff member')+stat('Tracked users',data.activity.length,'Seen by the integration')+stat('Tracking',data.settings.activity.enabled?'Enabled':'Not installed','Server heartbeat')+'</div>'+
   '<div class="panel"><h3>Activity requirements</h3><div class="setting"><div><b>Weekly minutes</b><small>Required minutes for each staff member.</small></div><input id="rbx-quota" type="number" min="0" max="10080" value="'+esc(data.settings.activity.quotaMinutes)+'"></div><div class="setting"><div><b>Minimum group rank to track</b><small>Only players at or above this Roblox group rank count as staff activity.</small></div><input id="rbx-min-rank" type="number" min="1" max="255" value="'+esc(data.settings.activity.minimumRank||2)+'"></div><div class="save"><button id="save-activity" class="action-button">Save requirements</button><button id="generate-activity" class="mini">Generate / rotate Studio script</button></div><p class="subtle">Rotating the script key immediately invalidates the previous integration. Regenerate the script after enabling applications so it includes the in-game application link.</p><p class="subtle">In Roblox chat, staff can use <b>/inactive 7 reason</b>, applicants can use <b>/apply answer 1|answer 2</b>, and session attendees can use <b>/attend SESSION_ID</b>.</p><pre id="activity-script" class="code-panel">Generate your private Studio integration script to begin tracking.</pre></div>'+
   '<div class="panel"><h3>Staff activity</h3>'+(activityRows?'<table class="table"><thead><tr><th>Roblox user</th><th>Total</th><th>This week / quota</th><th>Status</th><th>Last active</th><th>Actions</th></tr></thead><tbody>'+activityRows+'</tbody></table>':'<div class="empty">No activity has been received yet. Install the Studio script to begin.</div>')+'</div>'+
   '<div class="panel"><h3>Inactivity notices</h3>'+(data.inactivityNotices?.length?data.inactivityNotices.map(n=>'<article class="application-row"><div><b>'+esc(n.username)+'</b><span class="tag">'+esc(n.status)+'</span><p>'+esc(n.reason)+'</p><p class="subtle">Until '+date(n.until)+' · Submitted '+date(n.submittedAt)+'</p></div>'+(n.status==='pending'?'<div><button class="mini" data-review-inactivity="'+esc(n.id)+'" data-status="approved">Approve</button> <button class="mini danger" data-review-inactivity="'+esc(n.id)+'" data-status="rejected">Reject</button></div>':'')+'</article>').join(''):'<div class="empty">No inactivity notices have been submitted. Staff can submit one in-game with /inactive days reason after installing the Studio script.</div>')+'</div>';
  }
  if(tab==='ranking'){
   if(!state.rolesLoaded){try{const roles=await api('/api/guilds/'+state.guildId+'/roles');state.roles=roles.roles||[];state.rolesLoaded=true;}catch(e){toast('Could not load Discord roles: '+e.message);}}
   const allowedRankRoles=data.settings.ranking?.allowedDiscordRoleIds||[];
   body=heading('Ranking Center','Change a member’s group role using the connected account’s group:write permission.')+
   '<div class="panel"><h3>Change a member’s rank</h3><div class="action-form"><input id="rank-username" placeholder="Roblox username or user ID"><select id="rank-role">'+data.group.roles.map(r=>'<option value="'+escRole(r.id)+'">'+esc(r.name)+' · rank '+esc(r.rank??'')+'</option>').join('')+'</select><button id="apply-rank" class="action-button">Update group rank</button></div><p class="subtle">Roblox enforces the authorizing account’s group permissions and rank hierarchy. Pluto cannot bypass Roblox restrictions.</p></div>'+
   '<div class="panel"><h3>Ranking permissions</h3><p class="subtle">Choose which Discord roles may use the Ranking Center. Leave empty to allow users who already have access to manage this Discord server.</p><select id="rank-allowed-roles" multiple size="6">'+state.roles.filter(r=>r.id!==state.guildId).map(r=>'<option value="'+r.id+'" '+(allowedRankRoles.includes(r.id)?'selected':'')+'>'+esc(r.name)+'</option>').join('')+'</select><div class="save"><button id="save-rank-permissions" class="mini">Save ranking permissions</button></div></div>'+
   '<div class="panel"><h3>Available group roles</h3><table class="table"><thead><tr><th>Role</th><th>Rank</th><th>Role ID</th></tr></thead><tbody>'+data.group.roles.map(r=>'<tr><td>'+esc(r.name)+'</td><td>'+esc(r.rank??'—')+'</td><td>'+esc(r.id)+'</td></tr>').join('')+'</tbody></table></div>';
  }
  if(tab==='applications'){
   const form=data.settings.applications||{};
   const publicLink=form.enabled&&form.publicToken?(location.origin+'/apply?guild='+encodeURIComponent(state.guildId)+'&token='+encodeURIComponent(form.publicToken)):'';
   body=heading('Application Center','Create a staff application and review submissions in Pluto.')+
   '<div class="panel"><h3>Application form</h3><div class="setting"><div><b>Accept applications</b><small>Enable or pause new submissions.</small></div><input id="app-enabled" type="checkbox" '+(form.enabled?'checked':'')+'></div><input id="app-title" placeholder="Form title" value="'+esc(form.title||'Staff Application')+'"><textarea id="app-description" rows="3" placeholder="Introduction">'+esc(form.description||'')+'</textarea><textarea id="app-questions" rows="6" placeholder="One question per line">'+esc((form.questions||[]).join('\n'))+'</textarea><label class="field-label">Minimum Roblox group rank required to apply (0 = any rank)</label><input id="app-min-rank" type="number" min="0" max="255" value="'+esc(form.minimumRank||0)+'"><label class="field-label">Automatically assign this Roblox role when an application is accepted</label><select id="app-auto-rank"><option value="">Do not automatically rank</option>'+data.group.roles.map(r=>'<option value="'+esc(r.id)+'" '+(String(r.id)===String(form.autoRankRoleId||'')?'selected':'')+'>'+esc(r.name)+'</option>').join('')+'</select><div class="save"><button id="save-app-form" class="action-button">Save application form</button>'+(publicLink?'<a class="mini" href="'+esc(publicLink)+'" target="_blank" rel="noopener">Preview public form ↗</a>':'')+'</div>'+(publicLink?'<p class="subtle">Public application link: <a href="'+esc(publicLink)+'" target="_blank" rel="noopener">'+esc(publicLink)+'</a></p>':'<p class="subtle">Save with applications enabled to generate a shareable public form link.</p>')+'</div>'+
   '<div class="panel"><h3>Submissions</h3>'+(data.applicationsList.length?data.applicationsList.map(a=>'<article class="application-row"><div><b>'+esc(a.username)+'</b><span class="tag">'+esc(a.status)+'</span><p class="subtle">'+date(a.submittedAt)+'</p>'+a.answers.map((answer,i)=>'<p><b>Q'+(i+1)+':</b> '+esc(answer)+'</p>').join('')+'</div>'+(a.status==='pending'?'<div><button class="mini" data-review-app="'+esc(a.id)+'" data-status="accepted">Accept</button> <button class="mini danger" data-review-app="'+esc(a.id)+'" data-status="rejected">Reject</button></div>':'')+'</article>').join(''):'<div class="empty">No applications have been submitted.</div>')+'</div>';
  }
  if(tab==='sessions'){
   body=heading('Session Management','Schedule trainings, shifts and interviews, then record attendance.')+
   '<div class="panel"><h3>Schedule a session</h3><div class="action-form"><input id="session-title" placeholder="Session title"><select id="session-type"><option>Training</option><option>Shift</option><option>Interview</option><option>Meeting</option></select><input id="session-start" type="datetime-local"><input id="session-host" placeholder="Host name"><input id="session-channel" placeholder="Discord announcement channel ID (optional)"><button id="create-session" class="action-button">Schedule session</button></div></div>'+
   '<div class="panel"><h3>Upcoming and recent sessions</h3>'+(data.sessions.length?data.sessions.map(s=>'<article class="application-row"><div><b>'+esc(s.title)+'</b><span class="tag">'+esc(s.type)+' · '+esc(s.status)+'</span><p class="subtle">'+date(s.startsAt)+' · Host: '+esc(s.host)+'</p><p>'+s.attendees.length+' attendees</p><input data-attendee-name="'+esc(s.id)+'" placeholder="Roblox username"><button class="mini" data-checkin="'+esc(s.id)+'">Record attendance</button></div></article>').join(''):'<div class="empty">No sessions scheduled.</div>')+'</div>';
  }
  if(tab==='staff'){
   const profiles=Object.entries(data.staff||{});
   body=heading('Staff Management','Maintain a staff record by Roblox user ID.')+
   '<div class="panel"><h3>Add a staff record</h3><div class="action-form"><input id="staff-user" placeholder="Roblox user ID"><select id="staff-action"><option value="note">Note</option><option value="warning">Warning</option><option value="strike">Strike</option></select><input id="staff-text" placeholder="Reason or staff note"><button id="save-staff" class="action-button">Save staff record</button></div></div>'+
   '<div class="panel"><h3>Staff records</h3>'+(profiles.length?profiles.map(([id,p])=>'<article class="application-row"><div><b>Roblox user '+esc(id)+'</b><p>'+p.warnings.length+' warnings / strikes · '+p.notes.length+' notes</p>'+(p.rankHistory||[]).slice(0,5).map(h=>'<p>Rank changed to '+esc(h.roleName)+' <small class="subtle">'+date(h.changedAt)+'</small></p>').join('')+p.warnings.slice(0,5).map(w=>'<p><span class="tag">'+esc(w.type)+'</span> '+esc(w.text)+' <small class="subtle">'+date(w.at)+'</small></p>').join('')+p.notes.slice(0,3).map(n=>'<p>Note: '+esc(n.text)+' <small class="subtle">'+date(n.at)+'</small></p>').join('')+'</div></article>').join(''):'<div class="empty">No staff records yet.</div>')+'</div>';
  }
  if(tab==='binds'){
   if(!state.rolesLoaded){try{const roles=await api('/api/guilds/'+state.guildId+'/roles');state.roles=roles.roles||[];state.rolesLoaded=true;}catch(e){toast('Could not load Discord roles: '+e.message);}}
   body=heading('Discord Role Binds','Map a Roblox group role to a Discord role, then synchronize members who have linked their Roblox account through Pluto.')+
   '<div class="panel"><h3>Role mappings</h3><div id="role-bind-rows">'+(data.settings.roleBinds||[]).map((b,i)=>bindRow(i,b,data.group.roles)).join('')+'</div><div class="save"><button id="add-bind" class="mini">Add mapping</button><button id="save-binds" class="action-button">Save mappings</button><button id="sync-binds" class="mini">Sync linked members</button></div><p class="subtle">Only members with an existing Pluto Roblox verification link can be synchronized. Discord role hierarchy and permissions still apply.</p></div>';
  }
  $('#content').innerHTML=heading('Roblox Management',esc(data.group.name)+' · '+esc(data.group.id))+nav+body+
   '<div class="panel roblox-disconnect"><div><b>Roblox group connection</b><p>Connected as '+esc(state.roblox.account?.username||'Roblox account')+' · '+esc(data.group.name)+'</p></div><button class="mini danger" id="disconnect-roblox">Disconnect</button></div>';
  document.querySelectorAll('[data-rbx-tab]').forEach(b=>b.addEventListener('click',()=>{state.rbxTab=b.dataset.rbxTab;robloxManagement();}));
  document.querySelectorAll('[data-remove-bind]').forEach(b=>b.addEventListener('click',()=>b.closest('.bind-row')?.remove()));
  $('#refresh-roblox-group')?.addEventListener('click',async()=>{try{const out=await api(base+'/group',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({groupId:data.group.id})});toast('Group roles refreshed: '+out.roles.length+' roles.');await robloxManagement();}catch(e){toast(e.message);}});
  $('#disconnect-roblox')?.addEventListener('click',async()=>{if(!confirm('Disconnect Roblox access for this Discord server?'))return;try{await api(base,{method:'DELETE'});toast('Roblox connection removed from this server.');await robloxManagement();}catch(e){toast(e.message);}});
  document.querySelectorAll('[data-reset-activity]').forEach(b=>b.addEventListener('click',async()=>{if(!confirm('Reset this member’s weekly activity minutes?'))return;try{await api(base+'/activity/'+b.dataset.resetActivity+'/reset',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope:'week'})});toast('Weekly activity reset.');await robloxManagement();}catch(e){toast(e.message);}}));
  document.querySelectorAll('[data-review-inactivity]').forEach(b=>b.addEventListener('click',async()=>{const note=prompt('Optional review note:')||'';try{await api(base+'/activity/inactivity/'+b.dataset.reviewInactivity+'/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:b.dataset.status,note})});toast('Inactivity notice '+b.dataset.status+'.');await robloxManagement();}catch(e){toast(e.message);}}));
  $('#save-activity')?.addEventListener('click',async()=>{try{await api(base+'/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({activity:{quotaMinutes:Number($('#rbx-quota').value),minimumRank:Number($('#rbx-min-rank').value)}})});toast('Activity requirements saved.');await robloxManagement();}catch(e){toast(e.message);}});
  $('#generate-activity')?.addEventListener('click',async()=>{if(!confirm('Generate a new private integration key? Any existing Studio script will stop working.'))return;try{const out=await api(base+'/activity/integration',{method:'POST'});$('#activity-script').textContent=out.script;toast('Studio integration script generated. Copy it into ServerScriptService.');}catch(e){toast(e.message);}});
  $('#save-rank-permissions')?.addEventListener('click',async()=>{const allowedDiscordRoleIds=Array.from($('#rank-allowed-roles').selectedOptions).map(o=>o.value);try{await api(base+'/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({ranking:{allowedDiscordRoleIds}})});toast('Ranking permissions saved.');await robloxManagement();}catch(e){toast(e.message);}});
  $('#apply-rank')?.addEventListener('click',async()=>{const b=$('#apply-rank');b.disabled=true;try{const out=await api(base+'/rank',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:$('#rank-username').value.trim(),roleId:$('#rank-role').value})});toast('Rank updated for Roblox user '+out.userId+'.');await robloxManagement();}catch(e){toast(e.message);}finally{b.disabled=false;}});
  $('#save-app-form')?.addEventListener('click',async()=>{try{await api(base+'/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({applications:{enabled:$('#app-enabled').checked,title:$('#app-title').value,description:$('#app-description').value,questions:$('#app-questions').value.split('\n').map(x=>x.trim()).filter(Boolean),minimumRank:Number($('#app-min-rank').value),autoRankRoleId:$('#app-auto-rank').value||null}})});toast('Application form saved.');await robloxManagement();}catch(e){toast(e.message);}});
  document.querySelectorAll('[data-review-app]').forEach(b=>b.addEventListener('click',async()=>{const note=prompt('Optional reviewer note:')||'';try{await api(base+'/applications/'+b.dataset.reviewApp+'/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:b.dataset.status,note})});toast('Application '+b.dataset.status+'.');await robloxManagement();}catch(e){toast(e.message);}}));
  $('#create-session')?.addEventListener('click',async()=>{try{const startsAt=new Date($('#session-start').value).toISOString();await api(base+'/sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:$('#session-title').value,type:$('#session-type').value,startsAt,host:$('#session-host').value,channelId:$('#session-channel').value||null})});toast('Session scheduled.');await robloxManagement();}catch(e){toast(e.message);}});
  document.querySelectorAll('[data-checkin]').forEach(b=>b.addEventListener('click',async()=>{const input=document.querySelector('[data-attendee-name="'+b.dataset.checkin+'"]');try{await api(base+'/sessions/'+b.dataset.checkin+'/attendance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:input.value})});toast('Attendance recorded.');await robloxManagement();}catch(e){toast(e.message);}}));
  $('#save-staff')?.addEventListener('click',async()=>{try{await api(base+'/staff/'+encodeURIComponent($('#staff-user').value.trim()),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:$('#staff-action').value,text:$('#staff-text').value})});toast('Staff record saved.');await robloxManagement();}catch(e){toast(e.message);}});
  $('#add-bind')?.addEventListener('click',()=>{const host=$('#role-bind-rows'),i=host.children.length;host.insertAdjacentHTML('beforeend',bindRow(i,{},data.group.roles));host.lastElementChild.querySelector('[data-remove-bind]')?.addEventListener('click',e=>e.currentTarget.closest('.bind-row')?.remove());});
  $('#save-binds')?.addEventListener('click',async()=>{const binds=Array.from(document.querySelectorAll('.bind-row')).map(row=>({discordRoleId:row.querySelector('[data-bind-discord]').value,robloxRoleId:row.querySelector('[data-bind-roblox]').value})).filter(b=>b.discordRoleId&&b.robloxRoleId);try{await api(base+'/role-binds',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({binds})});toast('Role mappings saved.');await robloxManagement();}catch(e){toast(e.message);}});
  $('#sync-binds')?.addEventListener('click',async()=>{try{const out=await api(base+'/role-binds/sync',{method:'POST'});toast('Role sync complete. Updated '+out.synced+', skipped '+out.skipped+'.');}catch(e){toast(e.message);}});
 }catch(e){$('#content').innerHTML=heading('Roblox Management','We could not load your Roblox workspace.')+'<div class="panel error-panel">'+esc(e.message)+'</div>';}
}
function bindRow(index,b,roles){
 return '<div class="bind-row"><select data-bind-discord><option value="">Select Discord role</option>'+state.roles.map(r=>'<option value="'+r.id+'" '+(String(r.id)===String(b.discordRoleId)?'selected':'')+'>'+esc(r.name)+'</option>').join('')+'</select><select data-bind-roblox><option value="">Select Roblox role</option>'+roles.map(r=>'<option value="'+esc(r.id)+'" '+(String(r.id)===String(b.robloxRoleId)?'selected':'')+'>'+esc(r.name)+'</option>').join('')+'</select><button class="mini danger" type="button" data-remove-bind>Remove</button></div>';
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