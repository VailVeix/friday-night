(() => {
  'use strict';
  const $=selector=>document.querySelector(selector);
  const config=window.WATCH_CONFIG||{};
  const deleteDialog=$('#delete-person-dialog');
  let password='',busy=false,deleteName='';
  const setBusy=value=>{busy=value;document.querySelectorAll('button').forEach(button=>button.disabled=value);};
  async function rpc(action,payload={}){
    if(!config.supabaseUrl||!config.supabasePublishableKey)throw new Error('Admin is available on the live website.');
    const deleting=action==='delete_person';
    const endpoint=deleting?'watch_admin_delete':'watch_admin';
    const body=deleting?{p_password:password,p_name:payload.name}:{p_password:password,p_action:action,p_payload:payload};
    const response=await fetch(config.supabaseUrl.replace(/\/$/,'')+'/rest/v1/rpc/'+endpoint,{
      method:'POST',headers:{apikey:config.supabasePublishableKey,'Content-Type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(20000)
    });
    const result=await response.json();
    if(!response.ok){
      const allowed=['Invalid admin password','That name is already on the list','Enter a name between 1 and 40 characters','Group is reserved for shared watch history','Use at least 12 characters, up to 72 bytes','Choose an admin password different from the group code','Choose a person to delete'];
      throw new Error(allowed.includes(result.message)?result.message:'Could not save this change. Please try again.');
    }
    return result;
  }
  function render(people){
    $('#people-count').textContent=people.length;
    $('#people-list').replaceChildren(...people.map(name=>{
      const row=document.createElement('li'),avatar=document.createElement('span'),label=document.createElement('span');
      avatar.className='admin-avatar';avatar.textContent=Array.from(name).slice(0,2).join('');avatar.setAttribute('aria-hidden','true');
      label.textContent=name;
      const remove=document.createElement('button');
      remove.type='button';remove.className='secondary admin-delete';remove.textContent='Delete';
      remove.setAttribute('aria-label','Delete user '+name);
      remove.onclick=()=>{
        deleteName=name;
        $('#delete-person-description').textContent=`Remove ${name} from the roster and delete their watch-list responses and Drag Race ballot? Their Pizza ratings will be hidden. Watch history and Pizza orders will be kept.`;
        $('#delete-person-error').textContent='';
        deleteDialog.showModal();
      };
      row.append(avatar,label,remove);
      return row;
    }));
  }
  $('#cancel-delete-person').onclick=()=>deleteDialog.close();
  deleteDialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  $('#delete-person').onsubmit=async event=>{
    event.preventDefault();
    if(busy||!deleteName)return;
    setBusy(true);
    $('#delete-person-error').textContent='';
    $('#people-status').textContent='';
    try{
      const people=await rpc('delete_person',{name:deleteName});
      deleteDialog.close();
      render(people);
      $('#people-status').textContent=deleteName+' removed from the roster.';
      $('#person-name').focus();
    }catch(error){$('#delete-person-error').textContent=error.message;}
    finally{setBusy(false);}
  };
  $('#admin-login').onsubmit=async event=>{
    event.preventDefault();if(busy)return;setBusy(true);$('#login-error').textContent='';password=$('#admin-password').value;
    try{render(await rpc('list'));$('#admin-password').value='';$('#login-panel').hidden=true;$('#manage-panel').hidden=false;$('#person-name').focus();}
    catch(error){password='';$('#login-error').textContent=error.message;}
    finally{setBusy(false);}
  };
  $('#admin-logout').onclick=()=>{
    if(busy)return;password='';document.querySelectorAll('form').forEach(form=>form.reset());
    document.querySelectorAll('.error,.admin-status').forEach(node=>node.textContent='');$('#people-list').replaceChildren();
    $('#manage-panel').hidden=true;$('#login-panel').hidden=false;$('#admin-password').focus();
  };
  $('#add-person').onsubmit=async event=>{
    event.preventDefault();if(busy)return;setBusy(true);$('#people-error').textContent='';$('#people-status').textContent='';
    const name=$('#person-name').value.trim().replace(/\s+/g,' ');
    try{render(await rpc('add_person',{name}));$('#person-name').value='';$('#people-status').textContent=name+' added to the watch list.';$('#person-name').focus();}
    catch(error){$('#people-error').textContent=error.message;}finally{setBusy(false);}
  };
  $('#change-password').onsubmit=async event=>{
    event.preventDefault();if(busy)return;$('#password-error').textContent='';$('#password-status').textContent='';
    const next=$('#new-password').value;
    if(next!==$('#confirm-password').value){$('#password-error').textContent='Passwords do not match.';return;}
    setBusy(true);
    try{await rpc('change_password',{password:next});password=next;$('#change-password').reset();$('#password-status').textContent='Admin password updated.';}
    catch(error){$('#password-error').textContent=error.message;}finally{setBusy(false);}
  };
})();
