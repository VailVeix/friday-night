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
  // Season 19 promo portraits by MTV / World of Wonder, supplied to Them.
  const portraitIds={
    'aggy-dune':68823145,'apple-aday':68823146,'bea-effay':68823148,'eda-mame':68823161,
    fabi:68823166,'julie-j':68823167,'lisa-jalopy':68823192,'orusha-san-miguel':68823253,
    'queen-onya':68823193,'safari-kelli':68823194,'tammy-fay-carrington':68823195,
    'the-girl-named-jack':68823199,'trudy-tective':68823201,'vanity-unfair':68823204
  };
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

  function queenLabel(tag,{id,name}){
    const label=node(tag,name,'prediction-queen-name');
    if(!Object.hasOwn(portraitIds,id))return label;
    const photo=node('img','','prediction-portrait');
    photo.alt='';
    photo.width=42;
    photo.height=48;
    photo.loading='lazy';
    photo.decoding='async';
    photo.addEventListener('error',()=>{photo.hidden=true;},{once:true});
    photo.src=`https://www.them.us/media-library/${id}.jpg?id=${portraitIds[id]}&width=144`;
    label.prepend(photo);
    return label;
  }

  function updateBallot(){
    for(const input of queenList.querySelectorAll('input')){
      const index=ranking.indexOf(input.dataset.queen);
      input.value=index<0?'':String(index+1);
    }
    for(const button of queenList.querySelectorAll('button')){
      button.setAttribute('aria-pressed',String(guesses[button.dataset.queen]===true));
    }
    const ranked=ranking.filter(Boolean).length,guessed=Object.keys(guesses).length;
    $('#prediction-progress').textContent=`${ranked}/${cast.length} ranked · ${guessed} tagged`;
    $('#save-predictions').disabled=!dirty;
  }

  function buildBallot(){
    const rows=cast.map(queen=>{
      const row=node('li','','prediction-queen');
      const name=queenLabel('label',queen);
      const rank=node('input');
      rank.id='rank-'+queen.id;
      rank.dataset.queen=queen.id;
      rank.type='number';
      rank.inputMode='numeric';
      rank.min=1;
      rank.max=cast.length;
      rank.placeholder='–';
      name.htmlFor=rank.id;
      rank.setAttribute('aria-label','Elimination rank for '+queen.name);

      const button=node('button','Bitch','prediction-answer');
      button.type='button';
      button.dataset.queen=queen.id;
      button.setAttribute('aria-label','Bitch prediction for '+queen.name);
      row.append(name,rank,button);
      return row;
    });
    queenList.replaceChildren(...rows);
    updateBallot();
  }

  function renderGroup(){
    const submitted=ballots.filter(ballot=>ballot.ranking.some(Boolean)||Object.values(ballot.guesses).some(value=>value===true));
    $('#group-ballot-count').textContent=submitted.length
      ? `${submitted.length} ${submitted.length===1?'ballot':'ballots'} saved`
      : 'Saved rankings and guesses will show up here.';
    renderBallots($('#group-ballot-list'),submitted);
  }

  function renderBallots(list,entries){
    const existing=list.querySelector('details');
    const opened=new Set([...list.querySelectorAll('details[open]')].map(card=>card.dataset.person));
    const firstOther=entries.find(ballot=>ballot.name!==person)||entries[0];
    const queens=new Map(cast.map(queen=>[queen.id,queen]));
    list.replaceChildren(...entries.map(ballot=>{
      const card=node('details','','group-ballot');
      card.dataset.person=ballot.name;
      card.open=existing?opened.has(ballot.name):ballot===firstOther;
      const ranked=ballot.ranking.flatMap((queen,index)=>queen?[[queen,index+1]]:[]);
      const guessed=Object.keys(ballot.guesses).filter(queen=>ballot.guesses[queen]===true);
      const summary=node('summary');
      summary.append(node('strong',ballot.name===person?`${ballot.name} (you)`:ballot.name));
      summary.append(node('span',`${ranked.length} ranked · ${guessed.length} tagged`));

      const unranked=guessed.filter(queen=>!ballot.ranking.includes(queen)).map(queen=>[queen,null]);
      const results=node('ul','','group-predictions');
      for(const [queen,rank] of [...ranked,...unranked]){
        const row=node('li');
        const rankLabel=node('span',rank===null?'–':String(rank),'group-rank');
        rankLabel.setAttribute('aria-label',rank===null?'Unranked':'Rank '+rank);
        row.append(rankLabel,queenLabel('span',queens.get(queen)||{id:queen,name:queen}));
        if(guessed.includes(queen))row.append(node('span','Bitch','group-answer'));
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
    guesses=Object.fromEntries(Object.entries(saved?.guesses||{}).filter(([,value])=>value===true));
    buildBallot();
    renderGroup();
    const queenIds=cast.map(queen=>queen.id);
    renderBallots($('#sample-ballot-list'),[
      {name:'Sample ballot 1',ranking:queenIds,guesses:{[queenIds[2]]:true,[queenIds[8]]:true}},
      {name:'Sample ballot 2',ranking:[...queenIds.slice(5),...queenIds.slice(0,5)],guesses:{[queenIds[0]]:true,[queenIds[10]]:true,[queenIds[12]]:true}}
    ]);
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

  function commitRank(input){
    const {value,dataset:{queen}}=input;
    const previous=ranking.indexOf(queen);
    if(!input.validity.valid){
      updateBallot();
      ballotStatus.textContent=`Enter a whole number from 1 to ${cast.length}.`;
      return;
    }
    if(value===(previous<0?'':String(previous+1)))return;
    if(value===''){
      if(previous>=0)ranking[previous]=null;
    }else{
      const destination=input.valueAsNumber-1;
      if(previous>=0)ranking[previous]=ranking[destination];
      ranking[destination]=queen;
    }
    changed();
  }

  queenList.addEventListener('input',event=>{
    if(event.target.matches('input')&&event.target.validity.valid)$('#save-predictions').disabled=false;
  });
  queenList.addEventListener('change',event=>commitRank(event.target));

  queenList.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const {queen}=button.dataset;
    if(guesses[queen])delete guesses[queen];
    else guesses[queen]=true;
    changed();
  });

  ballotForm.addEventListener('submit',async event=>{
    event.preventDefault();
    if(document.activeElement?.matches('#prediction-queens input'))commitRank(document.activeElement);
    if(!dirty){updateBallot();return;}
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
