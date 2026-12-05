'use strict';

function orderTotalCents(value) {
  const amount=value.trim().replace(/^\$\s*/,'').replace(/^\./,'0.');
  if (!value.trim()) return null;
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amount)) return undefined;
  const [dollars,cents='']=amount.replaceAll(',','').split('.');
  const total=Number(dollars)*100+Number(cents.padEnd(2,'0'));
  return total<=9999999?total:undefined;
}

function receiptOrder(text) {
  const result={restaurant:'',orderedOn:'',items:[],totalCents:null};
  const pizzas=[];
  let allowsHeading=true,currentPizza;
  for (const raw of text.split(/\r?\n/)) {
    const line=raw.trim();
    if (!line) continue;
    const total=line.match(/^(?:(?:order|grand)\s+)?total(?:\s+paid)?\s*(?::\s*|\s+)\$?\s*([\d,]+\.\d{2})(?:\s+USD)?$/i);
    if (total) {
      const cents=orderTotalCents(total[1]);
      if (cents!==undefined) result.totalCents=cents;
      continue;
    }
    if (/^(?:your )?domino['’]?s (?:pizza|store)\b/i.test(line)) {
      result.restaurant='Domino’s';
      continue;
    }
    if (/@|(?:^|\s)\d{3}[ .-]\d{3}[ .-]\d{4}\b/.test(line)
      || /^\d+\s+.+\s(?:st(?:reet)?|ave(?:nue)?|rd|road|drive|dr|lane|ln|way|boulevard|blvd|court|ct|plaza|pl)\b/i.test(line)
      || /^(?:customer|name|deliver(?:ed|y) to|shipping to|billing to|placed by|phone|e-?mail|address)\b/i.test(line)) continue;
    const restaurant=line.match(/^(?:restaurant|merchant|order from|ordered from)\s*[:–-]\s*(.+)$/i);
    if (restaurant) {
      result.restaurant=restaurant[1].trim().slice(0,120);
      continue;
    }
    const iso=line.match(/^(?:order date|date)\s*:\s*(\d{4}-\d{2}-\d{2})(?=\s|$)/i);
    const usDate=line.match(/^(?:order date|date)\s*:\s*(\d{1,2})\/(\d{1,2})\/(\d{4})(?=\s|$)/i);
    if (iso||usDate) {
      const date=iso?iso[1]:[usDate[3],usDate[1].padStart(2,'0'),usDate[2].padStart(2,'0')].join('-');
      const parsed=new Date(date+'T00:00:00Z');
      if (!Number.isNaN(parsed.getTime())&&parsed.toISOString().slice(0,10)===date) result.orderedOn=date;
      continue;
    }
    const modifiers=line.match(/^(whole(?: pizza)?|(?:left|right) half|toppings)\s*:\s*(.+)$/i);
    if (modifiers&&currentPizza) {
      const toppings=modifiers[2].split(/\s*,\s*/).filter(topping=>
        !/^(?:robust inspired tomato sauce|cheese|garlic crust seasoning)$/i.test(topping)
      );
      if (toppings.length) {
        const half=/^(?:left|right)/i.test(modifiers[1]);
        currentPizza.details.push((half?modifiers[1]+': ':'')+toppings.join(', '));
      }
      continue;
    }
    if (/\b(?:subtotal|total|fee|tax|tip|delivery|pickup|coupon|discount|credit|payment|address|contact|receipt|grubhub|order details|order number)\b/i.test(line)) continue;
    const price=line.match(/\s+\$?\d+(?:,\d{3})*\.\d{2}\s*$/);
    const quantity=line.match(/^\d+\s*[x×]\s*/i)||(price&&line.match(/^[1-9]\s+(?=[A-Za-z])/));
    const label=line.slice(quantity?.[0].length||0,price?.index??line.length).trim();
    if (!label||/^\d+$/.test(label)) continue;
    if (allowsHeading&&!result.restaurant&&!quantity&&!price&&/\b(?:pizza|pizzeria)\b/i.test(label)
      && !/^(?:(?:small|medium|large|personal|pepperoni|cheese|margherita|sicilian)\b|\d)/i.test(label)) {
      result.restaurant=label.slice(0,120);
      allowsHeading=false;
      continue;
    }
    allowsHeading=false;
    if (/\b(?:pizza|pepperoni|margherita|sicilian|calzone|pie)\b/i.test(label)) {
      currentPizza={label,details:[]};
      pizzas.push(currentPizza);
    } else currentPizza=undefined;
  }
  const labels=pizzas.map(({label,details})=>(details.length?details.join(' / ')+' — '+label:label).slice(0,160));
  result.items=[...new Set(labels)].slice(0,24);
  return result;
}

if (typeof module!=='undefined') module.exports={receiptOrder,orderTotalCents};
else startPizzaTracker();

function startPizzaTracker() {
  const $=selector=>document.querySelector(selector);
  const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const config=window.WATCH_CONFIG||{};
  const session=window.FridaySession;
  const code=session.code(),name=session.name();
  const status=$('#pizza-status');
  const editor=$('#pizza-order');
  const form=$('#pizza-order-form');
  const add=$('#pizza-add');
  const orders=$('#pizza-orders');
  const workspace=$('#pizza-workspace');
  const history=$('#pizza-history');
  const selected=$('#pizza-selected');
  const newItems=$('#pizza-new-items');
  const mobile=window.matchMedia('(max-width: 680px)');
  const dateFormat=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeZone:'UTC'});
  const currency=new Intl.NumberFormat(undefined,{style:'currency',currency:'USD'});
  const noteDrafts=new Map();
  let data={people:[],orders:[]};
  let orderId, selectedOrderId, busy=false;
  history.open=!mobile.matches;
  mobile.addEventListener('change',event=>{history.open=!event.matches;});

  async function request(action,payload={}) {
    const deleting=action==='delete';
    const rpc=deleting?'watch_pizza_delete':'watch_pizza_history';
    const body=deleting?{p_code:code,p_order_id:payload.id,p_name:name}:{p_code:code,p_action:action,p_payload:payload};
    const response=await fetch(config.supabaseUrl.replace(/\/$/,'')+'/rest/v1/rpc/'+rpc,{
      method:'POST',
      headers:{'Content-Type':'application/json',apikey:config.supabasePublishableKey},
      body:JSON.stringify(body),
      signal:AbortSignal.timeout(15000)
    });
    const result=await response.json();
    if (response.status===404) throw Error('Shared pizza storage is unavailable. Try again later.');
    if (!response.ok) throw Error(result.message||'Could not load pizza orders.');
    return result;
  }

  function today() {
    const date=new Date();
    return [date.getFullYear(),date.getMonth()+1,date.getDate()].map(part=>String(part).padStart(2,'0')).join('-');
  }

  function closeEditor() {
    editor.hidden=true;
    workspace.hidden=false;
    add.setAttribute('aria-expanded','false');
    add.hidden=false;
    form.reset();
    orderId=undefined;
    $('.pizza-form-error').textContent='';
    $('#pizza-import').open=false;
    $('#pizza-receipt').value='';
    $('#pizza-preview-status').textContent='';
  }

  function orderDate(order) {
    return dateFormat.format(new Date(order.ordered_on+'T00:00:00Z'));
  }

  function ratingSummary(reviews) {
    if (!reviews.length) return 'No ratings yet';
    const average=(reviews.reduce((sum,review)=>sum+review.rating,0)/reviews.length).toFixed(1);
    return `${average}/5 · ${reviews.length} ${reviews.length===1?'rating':'ratings'}`;
  }

  function renderReview(target,reviews,scope) {
    const {id,label}=target;
    const key=scope+':'+id;
    const own=reviews.find(review=>review.name===name);
    const reviewList=reviews.map(review=>`<li><strong>${escape(review.name)}</strong><span>${review.rating}/5</span>${review.notes?`<p>${escape(review.notes)}</p>`:''}</li>`).join('');
    return `<section class="pizza-review-card" data-review-key="${escape(key)}">
      <div class="pizza-review-heading"><h3>${escape(label)}</h3><span class="pizza-average">${ratingSummary(reviews)}</span></div>
      <div class="pizza-score" role="group" aria-label="Your rating for ${escape(label)}">
        ${[1,2,3,4,5].map(value=>`<button type="button" data-rating="${value}" aria-pressed="${own?.rating===value}" aria-label="${value} out of 5">${value}</button>`).join('')}
      </div>
      ${own?`<details class="pizza-note"${noteDrafts.has(key)?' open':''}>
        <summary>${own.notes?'Edit your note':'Add a note'}</summary>
        <form class="pizza-review-form">
          <label><span class="sr-only">Your note for ${escape(label)}</span><textarea name="notes" placeholder="What stood out?" rows="2" maxlength="500">${escape(noteDrafts.get(key)??own.notes)}</textarea></label>
          <button type="submit" class="secondary">Save note</button>
        </form>
      </details>`:''}
      <p class="pizza-form-error error" role="alert"></p>
      ${reviews.length?`<ul class="pizza-reviews" aria-label="Group responses">${reviewList}</ul>`:''}
    </section>`;
  }

  function renderHistory() {
    const query=$('#pizza-search').value.trim().toLowerCase();
    const matches=data.orders.filter(order=>
      [order.restaurant,order.ordered_on,orderDate(order),...order.items.map(item=>item.label)].some(value=>value.toLowerCase().includes(query))
    );
    $('#pizza-order-count').textContent=data.orders.length;
    orders.innerHTML=matches.map(order=>`<li><button type="button" data-order-id="${escape(order.id)}" aria-pressed="${order.id===selectedOrderId}">
      <strong>${escape(order.restaurant)}</strong>
      <span>${escape(orderDate(order))} · ${order.items.length} ${order.items.length===1?'pizza':'pizzas'}${order.total_cents!=null?' · '+escape(currency.format(order.total_cents/100)):''}</span>
    </button></li>`).join('')||`<li class="pizza-muted">${query?'No matching orders.':'No orders yet.'}</li>`;
  }

  function render(message='') {
    add.hidden=false;
    workspace.hidden=false;
    status.textContent=message;
    const order=data.orders.find(item=>item.id===selectedOrderId)||data.orders[0];
    selectedOrderId=order?.id;
    renderHistory();
    if (!order) {
      selected.innerHTML='<p class="pizza-empty">No pizza orders yet. Add one to start rating.</p>';
      return;
    }
    selected.innerHTML=`<div class="pizza-order-heading">
      <h2 tabindex="-1">${escape(order.restaurant)}</h2>
      <time datetime="${escape(order.ordered_on)}">${escape(orderDate(order))}</time>
    </div>
    <div class="pizza-total">
      <div class="pizza-total-heading">
        <span>Order total${order.total_cents==null?'':' · '+escape(currency.format(order.total_cents/100))}</span>
        <button type="button" class="secondary pizza-total-edit" aria-expanded="false" aria-controls="pizza-total-form">${order.total_cents==null?'Add total':'Edit'}</button>
      </div>
      <form id="pizza-total-form" class="pizza-total-form" hidden>
        <label>Order total (USD) <input name="total" inputmode="decimal" maxlength="12" placeholder="e.g. 29.98" value="${order.total_cents==null?'':(order.total_cents/100).toFixed(2)}"></label>
        <button type="submit" class="secondary">Save total</button>
        <p class="pizza-form-error error" role="alert"></p>
      </form>
    </div>
    ${renderReview({id:order.id,label:'Overall order'},order.reviews,'order')}
    <div class="pizza-items">${order.items.map(item=>renderReview(item,item.reviews,'pizza')).join('')}</div>
    <details class="pizza-delete">
      <summary>Delete order</summary>
      <form class="pizza-delete-form">
        <p>Remove this order and all its ratings and notes for everyone?</p>
        <div class="pizza-actions">
          <button type="submit" class="secondary pizza-delete-confirm">Delete order</button>
          <button type="button" class="secondary" data-cancel-delete>Cancel</button>
        </div>
        <p class="pizza-form-error error" role="alert"></p>
      </form>
    </details>`;
  }

  async function save(action,payload,button,error,onSuccess) {
    if (busy) return;
    busy=true;
    error.textContent='';
    const controls=action==='add'
      ? [button,$('#pizza-cancel')].filter(Boolean)
      : [add,...workspace.querySelectorAll('button:not([disabled]), textarea, input')];
    controls.forEach(control=>{control.disabled=true;});
    status.textContent=action==='add'?'Saving order…':action==='set_total'?'Saving total…':action==='delete'?'Deleting order…':'Saving review…';
    try {
      data=await request(action,payload);
      onSuccess();
    } catch (failure) {
      status.textContent='';
      error.textContent=failure.message||'Could not save. Try again.';
    } finally {
      controls.forEach(control=>{control.disabled=false;});
      busy=false;
    }
  }

  function itemFields(items) {
    newItems.innerHTML=items.map((item,index)=>`<div class="pizza-new-item">
      <textarea name="items" aria-label="Pizza ${index+1}" rows="2" maxlength="160" required placeholder="e.g. Pepperoni and banana peppers">${escape(item)}</textarea>
      ${items.length>1?`<button type="button" class="secondary" data-remove-item="${index}" aria-label="Remove pizza ${index+1}">×</button>`:''}
    </div>`).join('');
    $('#pizza-add-item').disabled=items.length>=24;
  }

  function itemValues() {
    return Array.from(newItems.querySelectorAll('textarea'),input=>input.value.replace(/\s+/g,' '));
  }

  add.onclick=()=>{
    if (busy) return;
    add.hidden=true;
    workspace.hidden=true;
    editor.hidden=false;
    add.setAttribute('aria-expanded','true');
    form.elements.ordered_on.value=today();
    itemFields(['']);
    form.elements.restaurant.focus();
  };
  $('#pizza-cancel').onclick=()=>{
    if (busy) return;
    closeEditor();
    add.focus();
  };
  $('#pizza-add-item').onclick=()=>{
    itemFields([...itemValues(),'']);
    newItems.lastElementChild.querySelector('textarea').focus();
  };
  newItems.onclick=event=>{
    const button=event.target.closest('[data-remove-item]');
    if (!button) return;
    const index=Number(button.dataset.removeItem);
    const items=itemValues();
    items.splice(index,1);
    itemFields(items);
    newItems.querySelectorAll('textarea')[Math.min(index,items.length-1)].focus();
  };
  $('#pizza-preview').onclick=()=>{
    const parsed=receiptOrder($('#pizza-receipt').value);
    if (parsed.restaurant) form.elements.restaurant.value=parsed.restaurant;
    if (parsed.orderedOn) form.elements.ordered_on.value=parsed.orderedOn;
    if (parsed.totalCents!==null) form.elements.total.value=(parsed.totalCents/100).toFixed(2);
    if (parsed.items.length) {
      itemFields(parsed.items);
      $('#pizza-import').open=false;
      form.elements.restaurant.focus();
    }
    $('#pizza-preview-status').textContent=parsed.items.length?
      `Found ${parsed.items.length} ${parsed.items.length===1?'pizza':'pizzas'}. Check the order before saving.`:
      'No pizza lines found. You can enter the order below.';
  };

  form.onsubmit=event=>{
    event.preventDefault();
    const restaurant=form.elements.restaurant.value.trim();
    const items=itemValues().map(item=>item.trim()).filter(Boolean);
    const total=orderTotalCents(form.elements.total.value);
    if (!restaurant||!items.length||items.length>24||items.some(item=>item.length>160)) {
      $('.pizza-form-error').textContent='Enter a restaurant and 1–24 pizza names up to 160 characters each.';
      return;
    }
    if (total===undefined) {
      $('.pizza-form-error').textContent='Enter an order total from $0 to $99,999.99.';
      form.elements.total.focus();
      return;
    }
    orderId??=crypto.randomUUID();
    save('add',{id:orderId,restaurant,ordered_on:form.elements.ordered_on.value,items,name,total_cents:total},event.submitter,$('.pizza-form-error'),()=>{
      selectedOrderId=orderId;
      $('#pizza-search').value='';
      if (mobile.matches) history.open=false;
      closeEditor();
      render('Order saved. Tap a number to rate.');
      selected.querySelector('h2').focus();
    });
  };

  $('#pizza-search').oninput=renderHistory;
  orders.onclick=event=>{
    const button=event.target.closest('[data-order-id]');
    if (!button||busy) return;
    selectedOrderId=button.dataset.orderId;
    if (mobile.matches) history.open=false;
    render();
    selected.querySelector('h2').focus();
  };

  function saveReview(card,button,rating,notes) {
    const key=card.dataset.reviewKey;
    const [scope,id]=key.split(':');
    const order=data.orders.find(item=>item.id===selectedOrderId);
    const target=scope==='order'?order:order.items.find(item=>item.id===id);
    const own=target.reviews.find(review=>review.name===name);
    const payload={id,name,rating,notes:notes??own?.notes??''};
    save(scope==='order'?'rate_order':'rate',payload,button,card.querySelector('.pizza-form-error'),()=>{
      if (notes!==undefined) noteDrafts.delete(key);
      render(notes===undefined?'Rating saved.':'Note saved.');
      const updated=selected.querySelector(`[data-review-key="${CSS.escape(key)}"]`);
      updated.querySelector(notes===undefined?`[data-rating="${rating}"]`:'.pizza-note summary').focus({preventScroll:true});
    });
  }

  selected.onclick=event=>{
    const editTotal=event.target.closest('.pizza-total-edit');
    if(editTotal){
      const form=$('#pizza-total-form');
      const opening=form.hidden;
      form.hidden=!opening;
      editTotal.setAttribute('aria-expanded',String(opening));
      editTotal.textContent=opening?'Cancel':data.orders.find(order=>order.id===selectedOrderId)?.total_cents==null?'Add total':'Edit';
      if(opening)form.elements.total.focus();
      else{
        form.reset();
        form.querySelector('.pizza-form-error').textContent='';
      }
      return;
    }
    const cancel=event.target.closest('[data-cancel-delete]');
    if(cancel){
      const confirmation=cancel.closest('.pizza-delete');
      confirmation.open=false;
      confirmation.querySelector('summary').focus();
      return;
    }
    const button=event.target.closest('[data-rating]');
    if (button) saveReview(button.closest('[data-review-key]'),button,Number(button.dataset.rating));
  };
  selected.oninput=event=>{
    if (event.target.name!=='notes') return;
    noteDrafts.set(event.target.closest('[data-review-key]').dataset.reviewKey,event.target.value);
  };
  selected.onsubmit=event=>{
    if (event.target.matches('.pizza-delete-form')) {
      event.preventDefault();
      const order=data.orders.find(item=>item.id===selectedOrderId);
      if(!order)return;
      save('delete',{id:order.id},event.submitter,event.target.querySelector('.pizza-form-error'),()=>{
        noteDrafts.delete('order:'+order.id);
        order.items.forEach(item=>noteDrafts.delete('pizza:'+item.id));
        render('Order deleted.');
        (selected.querySelector('h2')||add).focus();
      });
      return;
    }
    if (event.target.matches('.pizza-total-form')) {
      event.preventDefault();
      const error=event.target.querySelector('.pizza-form-error');
      const total=orderTotalCents(event.target.elements.total.value);
      if (total===undefined) {
        error.textContent='Enter an order total from $0 to $99,999.99.';
        return;
      }
      save('set_total',{id:selectedOrderId,name,total_cents:total},event.submitter,error,()=>{
        render('Order total saved.');
        selected.querySelector('.pizza-total-edit').focus({preventScroll:true});
      });
      return;
    }
    if (!event.target.matches('.pizza-review-form')) return;
    event.preventDefault();
    const card=event.target.closest('[data-review-key]');
    const rating=Number(card.querySelector('[aria-pressed="true"]').dataset.rating);
    saveReview(card,event.submitter,rating,event.target.elements.notes.value.trim());
  };

  async function load() {
    if (!config.supabaseUrl||!config.supabasePublishableKey) {
      status.textContent='Shared pizza storage is unavailable.';
      return;
    }
    if (!code||!name) {
      session.join('pizza');
      return;
    }
    try {
      data=await request('list');
      if (data.people.includes(name)) render();
      else session.join('pizza');
    } catch (error) {
      status.textContent=error.message;
      if (error.message==='Invalid group code') session.join('pizza');
    }
  }
  load();
}
