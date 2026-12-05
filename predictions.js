(() => {
  'use strict';
  const $=selector=>document.querySelector(selector);
  const config=window.WATCH_CONFIG||{};
  const session=window.FridaySession;
  const loadStatus=$('#predictions-load');
  const ballotForm=$('#predictions-ballot');
  const groupBallots=$('#group-ballots');
  const queenList=$('#prediction-queens');
  const ballotStatus=$('#prediction-status');
  // Season 19 promo portraits by MTV / World of Wonder, supplied to Them.
  const portraitIds={
    'aggy-dune':68823145,'apple-aday':68823146,'bea-effay':68823148,'eda-mame':68823161,
    fabi:68823166,'julie-j':68823167,'lisa-jalopy':68823192,'orusha-san-miguel':68823253,
    'queen-onya':68823193,'safari-kelli':68823194,'tammy-fay-carrington':68823195,
    'the-girl-named-jack':68823199,'trudy-tective':68823201,'vanity-unfair':68823204
  };
  const code=session.code(),person=session.name();
  let cast=[],ballots=[],ranking=[],guesses={},dirty=false;
  const bitchCount=count=>count===0?'no bitches':`${count} ${count===1?'bitch':'bitches'}`;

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
    photo.width=90;
    photo.height=110;
    photo.loading='lazy';
    photo.decoding='async';
    photo.addEventListener('error',()=>{photo.hidden=true;},{once:true});
    photo.src=`https://www.them.us/media-library/${id}.jpg?id=${portraitIds[id]}&width=240`;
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
    $('#prediction-progress').textContent=`${ranked}/${cast.length} ranked · ${bitchCount(guessed)}`;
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
    const list=$('#group-ballot-list');
    if(submitted.length){
      $('#group-ballot-count').textContent=`${submitted.length} ${submitted.length===1?'ballot':'ballots'} saved`;
      list.setAttribute('aria-label','Group ballot comparison');
      renderBallots(list,submitted);
      return;
    }
    $('#group-ballot-count').textContent='Sample ballots';
    list.setAttribute('aria-label','Sample ballot comparison');
    const queenIds=cast.map(queen=>queen.id);
    renderBallots(list,[
      {name:'Sample ballot 1',ranking:queenIds,guesses:{[queenIds[2]]:true,[queenIds[8]]:true}},
      {name:'Sample ballot 2',ranking:[...queenIds.slice(5),...queenIds.slice(0,5)],guesses:{[queenIds[0]]:true,[queenIds[10]]:true,[queenIds[12]]:true}}
    ]);
  }

  function positionBallots(initial=false){
    const complete=ranking.length===cast.length&&ranking.every(Boolean);
    const groupFirst=groupBallots.parentElement.firstElementChild===groupBallots;
    if(complete&&!groupFirst)ballotForm.before(groupBallots);
    if(!complete&&groupFirst)groupBallots.before(ballotForm);
    if(initial||complete!==groupFirst)groupBallots.open=complete;
    if(!initial&&complete&&!groupFirst)groupBallots.querySelector('summary').focus();
  }

  function renderBallots(list,entries){
    list.hidden=false;

    const table=node('table','','ballot-table');
    table.append(node('caption',list.getAttribute('aria-label'),'sr-only'));
    const header=table.createTHead().insertRow();
    const body=table.createTBody();
    const columns=[null,...entries];
    const ranks=entries.map(ballot=>new Map(ballot.ranking.map((id,index)=>[id,index+1])));
    const rows=cast.map(queen=>{
      const row=node('tr');
      const name=node('th');
      name.scope='row';
      name.append(queenLabel('span',queen));
      row.append(name);
      entries.forEach((ballot,index)=>{
        const rank=ranks[index].get(queen.id);
        const cell=node('td',rank??'–',rank?'ballot-rank':'ballot-rank ballot-unranked');
        if(ballot.guesses[queen.id]===true){
          const star=node('span','★','ballot-star');
          star.setAttribute('aria-hidden','true');
          cell.append(star,node('span',', marked Bitch','sr-only'));
        }
        row.append(cell);
      });
      return {id:queen.id,row};
    });

    function sortRows(index){
      const voter=columns[index];
      const order=ranks[index-1];
      const unranked=cast.length+1;
      const sorted=order?[...rows].sort((a,b)=>(order.get(a.id)??unranked)-(order.get(b.id)??unranked)):rows;
      list.dataset.sortVoter=voter?.name||'';
      for(const cell of header.cells)cell.removeAttribute('aria-sort');
      header.cells[index].setAttribute('aria-sort','ascending');
      body.append(...sorted.map(entry=>entry.row));
    }

    columns.forEach((voter,index)=>{
      const cell=node('th');
      const label=voter?(voter.name===person?`${voter.name} (you)`:voter.name):'Queen';
      const button=node('button',label,'ballot-sort');
      button.type='button';
      button.setAttribute('aria-label',voter?`Sort by ${voter.name}’s ranks`:'Sort queens alphabetically');
      button.addEventListener('click',()=>sortRows(index));
      cell.scope='col';
      cell.append(button);
      header.append(cell);
    });
    sortRows(Math.max(0,columns.findIndex(voter=>voter?.name===list.dataset.sortVoter)));
    const scrollLeft=list.scrollLeft;
    list.replaceChildren(table);
    list.scrollLeft=scrollLeft;
  }

  function openBallot(){
    const saved=ballots.find(ballot=>ballot.name===person);
    ranking=cast.map((_,index)=>saved?.ranking[index]||null);
    guesses=Object.fromEntries(Object.entries(saved?.guesses||{}).filter(([,value])=>value===true));
    buildBallot();
    renderGroup();
    positionBallots(true);
    $('#predictions-board').hidden=false;
    loadStatus.textContent='';
  }

  async function enter(){
    loadStatus.textContent='Loading predictions…';
    const response=await api('list');
    cast=response.cast;
    ballots=response.ballots;
    if(cast.length!==14){
      loadStatus.textContent='The Season 19 ballot will open when all 14 queens are available.';
      return;
    }
    if(response.people.includes(person)){
      openBallot();
      return;
    }
    session.join('predictions');
  }

  function showEntryError(error){
    if(error.cause==='code'){session.join('predictions');return;}
    loadStatus.textContent=error.cause?error.message:'Couldn’t load predictions. Try again.';
  }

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
      positionBallots();
    }catch(error){
      ballotStatus.textContent=error.message;
    }finally{
      fields.disabled=false;
      updateBallot();
    }
  });

  if(!config.supabaseUrl||!config.supabasePublishableKey){
    loadStatus.textContent='Predictions require the shared Friday Night site.';
  }else if(code&&person){
    void enter().catch(showEntryError);
  }else{
    session.join('predictions');
  }
})();
