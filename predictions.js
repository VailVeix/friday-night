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
  const ballotForm=$('#predictions-ballot');
  const queenList=$('#prediction-queens');
  const ballotStatus=$('#prediction-status');
  let code=read(localStorage,'friday-code')||read(sessionStorage,'friday-code');
  let person=read(localStorage,'friday-name');
  let cast=[],ballots=[],ranking=[],guesses={},dirty=false;

  async function api(action,payload={}){
    const response=await fetch(config.supabaseUrl.replace(/\/$/,'')+'/rest/v1/rpc/predictions_board',{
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

  function updateBallot(){
    for(const select of queenList.querySelectorAll('select')){
      const index=ranking.indexOf(select.dataset.queen);
      select.value=index<0?'':String(index);
    }
    for(const button of queenList.querySelectorAll('button')){
      button.setAttribute('aria-pressed',String(guesses[button.dataset.queen]===(button.dataset.guess==='yes')));
    }
    const ranked=ranking.filter(Boolean).length,guessed=Object.keys(guesses).length;
    $('#prediction-progress').textContent=`${ranked}/${cast.length} ranked · ${guessed}/${cast.length} guessed`;
    $('#save-predictions').disabled=!dirty;
  }

  function buildBallot(){
    const rows=cast.map(queen=>{
      const row=node('li','','prediction-queen');
      const name=node('label',queen.name,'prediction-queen-name');
      const select=node('select');
      select.id='rank-'+queen.id;
      select.dataset.queen=queen.id;
      name.htmlFor=select.id;
      select.setAttribute('aria-label','Elimination rank for '+queen.name);
      select.add(new Option('–',''));
      cast.forEach((_,index)=>select.add(new Option(String(index+1),String(index))));

      const group=node('div','','prediction-answers');
      group.setAttribute('role','group');
      group.setAttribute('aria-label','Bitch or not for '+queen.name);
      for(const [value,label] of [['yes','Bitch'],['no','Not']]){
        const button=node('button',label,'prediction-answer');
        button.type='button';
        button.dataset.queen=queen.id;
        button.dataset.guess=value;
        group.append(button);
      }
      row.append(name,select,group);
      return row;
    });
    queenList.replaceChildren(...rows);
    updateBallot();
  }

  function renderGroup(){
    const list=$('#group-ballot-list');
    const existing=list.querySelector('details');
    const opened=new Set([...list.querySelectorAll('details[open]')].map(card=>card.dataset.person));
    const submitted=ballots.filter(ballot=>ballot.ranking.some(Boolean)||Object.keys(ballot.guesses).length);
    const firstOther=submitted.find(ballot=>ballot.name!==person)||submitted[0];
    $('#group-ballot-count').textContent=submitted.length
      ? `${submitted.length} ${submitted.length===1?'ballot':'ballots'} saved`
      : 'Saved rankings and guesses will show up here.';
    const queens=new Map(cast.map(queen=>[queen.id,queen.name]));
    list.replaceChildren(...submitted.map(ballot=>{
      const card=node('details','','group-ballot');
      card.dataset.person=ballot.name;
      card.open=existing?opened.has(ballot.name):ballot===firstOther;
      const ranked=ballot.ranking.flatMap((queen,index)=>queen?[[queen,index+1]]:[]);
      const guessed=Object.keys(ballot.guesses);
      const summary=node('summary');
      summary.append(node('strong',ballot.name===person?`${ballot.name} (you)`:ballot.name));
      summary.append(node('span',`${ranked.length} ranked · ${guessed.length} guessed`));

      const unranked=guessed.filter(queen=>!ballot.ranking.includes(queen)).map(queen=>[queen,null]);
      const results=node('ul','','group-predictions');
      for(const [queen,rank] of [...ranked,...unranked]){
        const row=node('li');
        const rankLabel=node('span',rank===null?'–':String(rank),'group-rank');
        rankLabel.setAttribute('aria-label',rank===null?'Unranked':'Rank '+rank);
        row.append(rankLabel,node('span',queens.get(queen)));
        if(guessed.includes(queen)){
          const answer=ballot.guesses[queen]?'Bitch':'Not';
          row.append(node('span',answer,'group-answer'));
        }
        results.append(row);
      }
      card.append(summary,results);
      return card;
    }));
  }

  function openBallot(name){
    person=name;
    persist(localStorage,'friday-name',name);
    const saved=ballots.find(ballot=>ballot.name===name);
    ranking=cast.map((_,index)=>saved?.ranking[index]||null);
    guesses=saved?.guesses||{};
    buildBallot();
    renderGroup();
    nameForm.hidden=true;
    $('#predictions-board').hidden=false;
    loadStatus.textContent='';
  }

  async function enter(){
    loadStatus.textContent='Loading predictions…';
    const response=await api('list');
    persist(localStorage,'friday-code',code);
    codeForm.hidden=true;
    cast=response.cast;
    ballots=response.ballots;
    if(cast.length!==14){
      loadStatus.textContent='The Season 19 ballot will open when all 14 queens are available.';
      return;
    }
    if(response.people.includes(person)){
      openBallot(person);
      return;
    }
    $('#predictions-name').replaceChildren(new Option('Choose your name',''),...response.people.map(name=>new Option(name,name)));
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

  nameForm.addEventListener('submit',event=>{
    event.preventDefault();
    openBallot($('#predictions-name').value);
  });

  function changed(){
    dirty=true;
    ballotStatus.textContent='';
    updateBallot();
  }

  queenList.addEventListener('change',event=>{
    const {value,dataset:{queen}}=event.target;
    const previous=ranking.indexOf(queen);
    if(value===''){
      if(previous>=0)ranking[previous]=null;
    }else{
      const destination=Number(value);
      if(previous>=0)ranking[previous]=ranking[destination];
      ranking[destination]=queen;
    }
    changed();
  });

  queenList.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const {queen,guess}=button.dataset;
    const answer=guess==='yes';
    if(guesses[queen]===answer)delete guesses[queen];
    else guesses[queen]=answer;
    changed();
  });

  ballotForm.addEventListener('submit',async event=>{
    event.preventDefault();
    const fields=$('#prediction-fields');
    fields.disabled=true;
    event.submitter.disabled=true;
    ballotStatus.textContent='Saving…';
    try{
      const response=await api('save',{name:person,ranking,guesses});
      ballots=response.ballots;
      dirty=false;
      ballotStatus.textContent='Saved.';
      renderGroup();
    }catch(error){
      ballotStatus.textContent=error.message;
    }finally{
      fields.disabled=false;
      updateBallot();
    }
  });

  if(!config.supabaseUrl||!config.supabasePublishableKey){
    loadStatus.textContent='Predictions require the shared Friday Night site.';
  }else if(code){
    void enter().catch(showEntryError);
  }else{
    loadStatus.textContent='';
    codeForm.hidden=false;
  }
})();
