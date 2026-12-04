const $ = s => document.querySelector(s);
const state = { guilds: [], guildId: null, data: null, commands: [], page: 'overview', channels: [] };
const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date = value => { const d = new Date(value); return value && !isNaN(d) ? d.toLocaleString() : 'Unknown'; };
async function api(url, options) {
  const response = await fetch(url, Object.assign({ credentials:'same-origin' }, options || {}));
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) showLogin();
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
function showLogin(){ $('#login').classList.remove('hidden'); $('#app').classList.add('hidden'); }
function showApp(){ $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); }
function toast(message){ const n=$('#notice'); n.textContent=message; n.classList.remove('hidden'); setTimeout(()=>n.classList.add('hidden'),4000); }
function stat(label,value,note){ return '<div class="card"><label>'+label+'</label><strong>'+value+'</strong><small>'+note+'</small></div>'; }
function heading(title,subtitle,action){ return '<div class="head"><div><h2>'+title+'</h2><p>'+subtitle+'</p></div>'+(action||'')+'</div>'; }
async function loadGuild(){
  state.data=await api('/api/guilds/'+state.guildId+'/data');
  render();
}
function page(name){
  state.page=name;
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===name));
  const titles={overview:'Overview',commands:'Command catalogue',moderation:'Moderation history',tickets:'Support tickets',settings:'Server settings'};
  $('#title').textContent=titles[name]; $('#crumb').textContent=name.toUpperCase(); render();
}
function overview(){
  const d=state.data;
  const recent=d.moderationCases.slice(0,6);
  let rows=recent.map(c=>'<tr><td>#'+esc(c.caseId)+'</td><td><span class="tag">'+esc(c.action)+'</span></td><td>'+esc(c.target||c.targetUserId||'Unknown')+'</td><td>'+esc(c.executor||c.moderatorId||'Unknown')+'</td><td class="subtle">'+date(c.createdAt)+'</td></tr>').join('');
  $('#content').innerHTML='<div class="cards">'+stat('Moderation cases',d.stats.moderationCases,'Recorded case history')+stat('Open tickets',d.stats.openTickets,'Currently open')+stat('Closed tickets',d.stats.closedTickets,'Saved ticket records')+stat('Commands',state.commands.length,'Available slash commands')+'</div>'+heading('Recent moderation activity','Latest recorded actions for '+esc(d.guild.name),'<button class="save" data-go="moderation">View history</button>')+'<div class="panel">'+(rows?'<table class="table"><thead><tr><th>Case</th><th>Action</th><th>Target</th><th>Moderator</th><th>Date</th></tr></thead><tbody>'+rows+'</tbody></table>':'<div class="empty">No moderation cases have been recorded yet.</div>')+'</div>'+heading('Your Pluto connection','Settings and records are read from the bot’s shared database.')+'<div class="panel"><span class="tag green">Connected</span><p class="subtle">This server is linked to Pluto. Your bot continues running independently of this dashboard.</p></div>';
}
function moderation(){
 const rows=state.data.moderationCases.map(c=>'<tr><td>#'+esc(c.caseId)+'</td><td><span class="tag">'+esc(c.action)+'</span></td><td>'+esc(c.target||c.targetUserId||'Unknown')+'</td><td>'+esc(c.executor||c.moderatorId||'Unknown')+'</td><td>'+esc(c.reason||'No reason provided')+'</td><td class="subtle">'+date(c.createdAt)+'</td></tr>').join('');
 $('#content').innerHTML=heading('Moderation case history','Showing up to 100 most recent cases. '+state.data.stats.moderationCases+' total recorded.')+'<div class="panel">'+(rows?'<table class="table"><thead><tr><th>Case</th><th>Action</th><th>Target</th><th>Moderator</th><th>Reason</th><th>Created</th></tr></thead><tbody>'+rows+'</tbody></table>':'<div class="empty">No moderation cases are available.</div>')+'</div>';
}
function tickets(){
 const rows=state.data.tickets.map(t=>'<tr><td>#'+esc(t.number||'?')+'</td><td>'+esc(t.userId)+'</td><td>'+esc(t.category||'General')+'</td><td><span class="tag '+(t.status==='open'?'green':'red')+'">'+esc(t.status)+'</span></td><td>'+date(t.createdAt)+'</td><td>'+esc(t.claimedBy||'Unclaimed')+'</td></tr>').join('');
 $('#content').innerHTML=heading('Ticket records','Current ticket state stored by Pluto.')+'<div class="panel">'+(rows?'<table class="table"><thead><tr><th>Ticket</th><th>Owner ID</th><th>Category</th><th>Status</th><th>Opened</th><th>Claimed by</th></tr></thead><tbody>'+rows+'</tbody></table>':'<div class="empty">No ticket records are stored for this server. Tickets are currently configured for Pluto’s official support server.</div>')+'</div><p class="subtle">Ticket actions from the website are not enabled in this initial release. Existing Discord ticket controls continue to work.</p>';
}
function commands(){
 const q=state.commands;
 $('#content').innerHTML='<input class="search" id="search" placeholder="Search commands…">'+heading('Command catalogue','Browse the commands currently loaded by Pluto.')+'<div class="command-grid" id="commandList">'+q.map(c=>'<article class="command" data-search="'+esc((c.name+' '+c.description+' '+c.category).toLowerCase())+'"><b>/'+esc(c.name)+'</b><p>'+esc(c.description)+'</p><span class="tag">'+esc(c.category)+'</span></article>').join('')+'</div>';
 $('#search').addEventListener('input',e=>{const v=e.target.value.toLowerCase();document.querySelectorAll('.command').forEach(c=>c.classList.toggle('hidden',!c.dataset.search.includes(v)));});
}
async function settings(){
 const c=state.data.config||{}, l=c.logging||{};
 if(!state.channels.length){try{state.channels=(await api('/api/guilds/'+state.guildId+'/channels')).channels;}catch{}}
 const options='<option value="">Not configured</option>'+state.channels.map(ch=>'<option value="'+ch.id+'" '+(ch.id===(l.channels&&l.channels.audit||c.logChannelId)?'selected':'')+'>#'+esc(ch.name)+'</option>').join('');
 $('#content').innerHTML=heading('Server settings','Changes save to Pluto’s existing server configuration.')+'<div class="panel"><div class="setting"><div><b>Command prefix</b><small>Prefix for Pluto prefix commands.</small></div><input id="prefix" type="text" maxlength="5" value="'+esc(c.prefix||'!')+'"></div><div class="setting"><div><b>Moderation direct messages</b><small>Allow supported moderation actions to DM members.</small></div><input id="dms" class="switch" type="checkbox" '+(c.moderationDms!==false?'checked':'')+'></div><div class="setting"><div><b>Audit logging</b><small>Enable configured audit events.</small></div><input id="logging" class="switch" type="checkbox" '+(l.enabled?'checked':'')+'></div><div class="setting"><div><b>Audit channel</b><small>Destination for audit events.</small></div><select id="channel">'+options+'</select></div><div class="save"><button id="save">Save changes</button></div></div>';
 $('#save').addEventListener('click',async()=>{const b=$('#save');b.disabled=true;b.textContent='Saving…';try{await api('/api/guilds/'+state.guildId+'/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefix:$('#prefix').value,moderationDms:$('#dms').checked,loggingEnabled:$('#logging').checked,auditChannelId:$('#channel').value||null})});toast('Settings saved to Pluto.');await loadGuild();}catch(e){toast(e.message);}finally{b.disabled=false;b.textContent='Save changes';}});
}
function render(){if(!state.data)return;if(state.page==='overview')overview();if(state.page==='commands')commands();if(state.page==='moderation')moderation();if(state.page==='tickets')tickets();if(state.page==='settings')settings();}
async function boot(){
 try{
  const values=await Promise.all([api('/api/me'),api('/api/commands')]);
  state.guilds=values[0].guilds;state.commands=values[1].commands;
  $('#username').textContent=values[0].user.global_name||values[0].user.username;$('#avatar').src=values[0].user.avatarUrl;
  if(!state.guilds.length){showApp();$('#content').innerHTML='<div class="panel empty">No servers found where you have Manage Server permission and Pluto is installed.</div>';return;}
  state.guildId=state.guilds[0].id;$('#guild').innerHTML=state.guilds.map(g=>'<option value="'+g.id+'">'+esc(g.name)+'</option>').join('');showApp();await loadGuild();
 }catch(e){showLogin();}
}
document.addEventListener('click',e=>{const n=e.target.closest('[data-page]');if(n)page(n.dataset.page);const g=e.target.closest('[data-go]');if(g)page(g.dataset.go);});
$('#guild').addEventListener('change',async e=>{state.guildId=e.target.value;state.channels=[];await loadGuild().catch(err=>toast(err.message));});
$('#logout').addEventListener('click',async()=>{await fetch('/auth/logout',{method:'POST',credentials:'same-origin'});showLogin();});
boot();