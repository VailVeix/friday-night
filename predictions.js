(() => {
  'use strict';
  const $=selector=>document.querySelector(selector);
  const config=window.WATCH_CONFIG||{};
  const read=(storage,key)=>{
    try{return JSON.parse(storage.getItem(key))||'';}catch{return '';}
  };
  const persist=(storage,key,value)=>{
    try{storage.setItem(key,JSON.stringify(value));}catch{}
  };
  const codeForm=$('#predictions-sign-in');
  const nameForm=$('#predictions-identity');
  const loadStatus=$('#predictions-load');
  const rankPanel=$('#prediction-ranking');
  const guessPanel=$('#prediction-guesses');
  const rankList=$('#rank-queens');
  const guessList=$('#guess-queens');
  let code=read(localStorage,'friday-code')||read(sessionStorage,'friday-code');
  let person=read(localStorage,'friday-name');
  let cast=[], people=[], ranking=[], guesses={};

  async function api(action,payload={}){
    const response=await fetch(config.supabaseUrl.replace(/\/$/,'')+'/rest/v1/rpc/predictions_api',{
      method:'POST',
      headers:{'Content-Type':'application/json',apikey:config.supabasePublishableKey},
      body:JSON.stringify({p_code:code,p_action:action,p_payload:payload}),
      signal:AbortSignal.timeout(15000)
    });
    const body=await response.json();
    if(!response.ok){
      if(body.message==='Invalid group code')throw new Error('That group code didn’t work.',{cause:'code'});
      if(body.code==='PGRST202')throw new Error('Predictions will open when the group host finishes database setup.',{cause:'setup'});
      throw new Error('Predictions couldn’t be reached. Please try again.');
    }
    return body;
  }

  function node(tag,text='',className=''){
    const element=document.createElement(tag);
    element.textContent=text;
    if(className)element.className=className;
    return element;
  }

  function updateRanks(){
    for(const select of rankList.querySelectorAll('select')){
      const index=ranking.indexOf(select.dataset.queen);
      select.value=index<0?'':String(index);
    }
    const count=ranking.filter(Boolean).length;
    $('#rank-count').textContent=`${count} of ${cast.length} ranked`;
    $('#save-rank').disabled=count!==cast.length;
  }

  function updateGuesses(){
    for(const button of guessList.querySelectorAll('button')){
      button.setAttribute('aria-pressed',String(guesses[button.dataset.queen]===(button.dataset.guess==='yes')));
    }
    $('#guess-count').textContent=`${Object.keys(guesses).length} of ${cast.length} guessed`;
  }

  function buildBallot(){
    const rankRows=[],guessRows=[];
    for(const queen of cast){
      const rankRow=node('li','','prediction-queen');
      const label=node('label',queen.name);
      const select=node('select');
      select.id='rank-'+queen.id;
      select.dataset.queen=queen.id;
      label.htmlFor=select.id;
      select.add(new Option('Unranked',''));
      cast.forEach((_,index)=>select.add(new Option(String(index+1),String(index))));
      rankRow.append(label,select);
      rankRows.push(rankRow);

      const guessRow=node('li','','prediction-queen');
      const buttons=node('div','','prediction-answers');
      buttons.setAttribute('role','group');
      buttons.setAttribute('aria-label',queen.name);
      for(const [value,label] of [['yes','Bitch'],['no','Not']]){
        const button=node('button',label,'prediction-answer');
        button.type='button';
        button.dataset.queen=queen.id;
        button.dataset.guess=value;
        buttons.append(button);
      }
      guessRow.append(node('span',queen.name,'prediction-queen-name'),buttons);
      guessRows.push(guessRow);
    }
    rankList.replaceChildren(...rankRows);
    guessList.replaceChildren(...guessRows);
    updateRanks();
    updateGuesses();
  }

  async function openBallot(name){
    const saved=await api('ballot',{name});
    person=name;
    persist(localStorage,'friday-name',name);
    ranking=cast.map((_,index)=>saved.ranking[index]||null);
    guesses=saved.guesses;
    buildBallot();
    nameForm.hidden=true;
    $('#predictions-ballot').hidden=false;
    loadStatus.textContent='';
  }

  async function enter(){
    loadStatus.textContent='Loading predictions…';
    const response=await api('list');
    persist(localStorage,'friday-code',code);
    codeForm.hidden=true;
    cast=response.cast;
    people=response.people;
    if(cast.length!==14){
      loadStatus.textContent='The Season 19 ballot will open when all 14 queens are available.';
      return;
    }
    if(people.includes(person)){
      await openBallot(person);
      return;
    }
    $('#predictions-name').replaceChildren(new Option('Choose your name',''),...people.map(name=>new Option(name,name)));
    nameForm.hidden=false;
    loadStatus.textContent='';
  }

  function showEntryError(error){
    loadStatus.textContent=error.cause?error.message:'Couldn’t load predictions. Try again.';
    codeForm.hidden=error.cause==='setup';
  }

  codeForm.addEventListener('submit',async event=>{
    event.preventDefault();
    event.submitter.disabled=true;
    code=$('#predictions-code').value.trim();
    try{
      await enter();
      $('#predictions-code').value='';
    }catch(error){showEntryError(error);}
    finally{event.submitter.disabled=false;}
  });

  nameForm.addEventListener('submit',async event=>{
    event.preventDefault();
    event.submitter.disabled=true;
    try{await openBallot($('#predictions-name').value);}
    catch(error){
      if(error.cause==='code'){
        showEntryError(error);
        nameForm.hidden=true;
      }else loadStatus.textContent='Couldn’t load your ballot. Try again.';
    }finally{event.submitter.disabled=false;}
  });

  function showRank(show){
    rankPanel.hidden=!show;
    guessPanel.hidden=show;
    $('#show-rank').setAttribute('aria-pressed',String(show));
    $('#show-guess').setAttribute('aria-pressed',String(!show));
  }
  $('#show-rank').addEventListener('click',()=>showRank(true));
  $('#show-guess').addEventListener('click',()=>showRank(false));

  rankList.addEventListener('change',event=>{
    const {value,dataset:{queen}}=event.target;
    const previous=ranking.indexOf(queen);
    if(value===''){
      if(previous>=0)ranking[previous]=null;
    }else{
      const destination=Number(value);
      if(previous>=0)ranking[previous]=ranking[destination];
      ranking[destination]=queen;
    }
    $('#rank-status').textContent='';
    updateRanks();
  });

  guessList.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const {queen,guess}=button.dataset;
    const answer=guess==='yes';
    if(guesses[queen]===answer)delete guesses[queen];
    else guesses[queen]=answer;
    $('#guess-status').textContent='';
    updateGuesses();
  });

  async function save(event,action,payload,fields,status){
    event.preventDefault();
    fields.disabled=true;
    event.submitter.disabled=true;
    status.textContent='Saving…';
    try{
      await api(action,{name:person,...payload});
      status.textContent='Saved.';
    }catch(error){
      status.textContent=error.message;
    }finally{
      fields.disabled=false;
      event.submitter.disabled=false;
    }
  }
  rankPanel.addEventListener('submit',event=>save(event,'rank',{ranking},$('#rank-fields'),$('#rank-status')));
  guessPanel.addEventListener('submit',event=>save(event,'guess',{guesses},$('#guess-fields'),$('#guess-status')));

  if(!config.supabaseUrl||!config.supabasePublishableKey){
    loadStatus.textContent='Predictions require the shared Friday Night site.';
  }else if(code){
    void enter().catch(showEntryError);
  }else{
    loadStatus.textContent='';
    codeForm.hidden=false;
  }
})();
