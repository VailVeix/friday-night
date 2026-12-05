'use strict';

function receiptOrder(text) {
  const result={restaurant:'',orderedOn:'',items:[]};
  let allowsHeading=true;
  for (const raw of text.split(/\r?\n/)) {
    const line=raw.trim();
    if (!line) continue;
    if (/@|(?:^|\s)\d{3}[ .-]\d{3}[ .-]\d{4}\b/.test(line)
      || /^\d+\s+.+\s(?:st(?:reet)?|ave(?:nue)?|rd|road|drive|dr|lane|ln|way|boulevard|blvd|court|ct|plaza|pl)\b/i.test(line)
      || /^(?:customer|name|deliver(?:ed|y) to|shipping to|billing to|placed by|phone|e-?mail|address)\b/i.test(line)) continue;
    const restaurant=line.match(/^(?:restaurant|merchant|order from|ordered from)\s*[:–-]\s*(.+)$/i);
    if (restaurant) {
      result.restaurant=restaurant[1].trim().slice(0,120);
      continue;
    }
    const date=line.match(/^(?:order date|date)\s*:\s*(\d{4}-\d{2}-\d{2})$/i);
    if (date) {
      result.orderedOn=date[1];
      continue;
    }
    if (/\b(?:subtotal|total|fee|tax|tip|delivery|pickup|discount|credit|payment|address|contact|receipt|grubhub|order details|order number)\b/i.test(line)) continue;
    const price=line.match(/\s+\$?\d+(?:,\d{3})*\.\d{2}\s*$/);
    const quantity=line.match(/^\d+\s*[x×]\s*/i)||(price&&line.match(/^[1-9]\s+(?=[A-Za-z])/));
    const label=line.slice(quantity?.[0].length||0,price?.index??line.length).trim();
    if (!label) continue;
    if (allowsHeading&&!result.restaurant&&!quantity&&!price&&/\b(?:pizza|pizzeria)\b/i.test(label)
      && !/^(?:(?:small|medium|large|personal|pepperoni|cheese|margherita|sicilian)\b|\d)/i.test(label)) {
      result.restaurant=label.slice(0,120);
      allowsHeading=false;
      continue;
    }
    allowsHeading=false;
    if (/\b(?:pizza|pepperoni|margherita|sicilian|calzone|pie)\b/i.test(label)) result.items.push(label.slice(0,160));
  }
  result.items=[...new Set(result.items)].slice(0,24);
  return result;
}

if (typeof module!=='undefined') module.exports={receiptOrder};
else startPizzaTracker();

function startPizzaTracker() {
  const $=selector=>document.querySelector(selector);
  const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const read=(store,key)=>{
    try { return JSON.parse(store.getItem(key)); }
    catch { return null; }
  };
  const config=window.WATCH_CONFIG||{};
  const code=read(localStorage,'friday-code')||read(sessionStorage,'friday-code');
  const identity=$('#pizza-identity');
  const status=$('#pizza-status');
  const editor=$('#pizza-order');
  const form=$('#pizza-order-form');
  const add=$('#pizza-add');
  const orders=$('#pizza-orders');
  const dateFormat=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeZone:'UTC'});
  let name=read(localStorage,'friday-name')||'';
  let data={people:[],orders:[]};
  let orderId, busy=false;

  async function request(action,payload={}) {
    const response=await fetch(config.supabaseUrl.replace(/\/$/,'')+'/rest/v1/rpc/watch_pizza',{
      method:'POST',
      headers:{'Content-Type':'application/json',apikey:config.supabasePublishableKey},
      body:JSON.stringify({p_code:code,p_action:action,p_payload:payload}),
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
    add.setAttribute('aria-expanded','false');
    form.reset();
    orderId=undefined;
    $('.pizza-form-error').textContent='';
    $('#pizza-import').open=false;
    $('#pizza-receipt').value='';
    $('#pizza-preview-status').textContent='';
    add.focus();
  }

  function renderItem(item) {
    const reviews=item.reviews;
    const own=reviews.find(review=>review.name===name);
    const average=reviews.length
      ? `${(reviews.reduce((sum,review)=>sum+review.rating,0)/reviews.length).toFixed(1)} / 5 · ${reviews.length} ${reviews.length===1?'rating':'ratings'}`
      : 'No ratings yet';
    const reviewList=reviews.map(review=>`<li><strong>${escape(review.name)}</strong> · ${review.rating} / 5${review.notes?`<p>${escape(review.notes)}</p>`:''}</li>`).join('');
    return `<section class="pizza-item">
      <div class="pizza-item-heading"><h3>${escape(item.label)}</h3><span class="pizza-average">${average}</span></div>
      ${reviews.length?`<ul class="pizza-reviews">${reviewList}</ul>`:''}
      <details><summary>${own?'Edit your rating':'Rate this pizza'}</summary>
        <form class="pizza-review-form" data-pizza-id="${escape(item.id)}" aria-label="Rate ${escape(item.label)}">
          <label>Rating <select name="rating" required>
            <option value="">Choose 1–5</option>
            ${[5,4,3,2,1].map(value=>`<option value="${value}"${own?.rating===value?' selected':''}>${value} / 5</option>`).join('')}
          </select></label>
          <label>Notes <span class="pizza-muted">(optional)</span><textarea name="notes" rows="2" maxlength="500">${escape(own?.notes)}</textarea></label>
          <p class="pizza-form-error error" role="alert"></p>
          <div class="pizza-actions"><button type="submit" class="primary">Save rating</button></div>
        </form>
      </details>
    </section>`;
  }

  function render(message='') {
    add.hidden=false;
    status.textContent=message||(!data.orders.length?'No pizza orders yet.':'');
    orders.innerHTML=data.orders.map(order=>`<article class="pizza-panel">
      <div class="pizza-order-heading">
        <h2>${escape(order.restaurant)}</h2>
        <time datetime="${escape(order.ordered_on)}">${dateFormat.format(new Date(order.ordered_on+'T00:00:00Z'))}</time>
      </div>
      ${order.items.map(renderItem).join('')}
    </article>`).join('');
  }

  async function save(event,action,payload,onSuccess) {
    if (busy) return;
    busy=true;
    const submit=event.submitter;
    const error=event.currentTarget.querySelector('.pizza-form-error');
    error.textContent='';
    if (submit) submit.disabled=true;
    try {
      data=await request(action,payload);
      onSuccess();
    } catch (failure) {
      error.textContent=failure.message||'Could not save. Try again.';
    } finally {
      if (submit) submit.disabled=false;
      busy=false;
    }
  }

  add.onclick=()=>{
    if (busy) return;
    if (!editor.hidden) { closeEditor(); return; }
    editor.hidden=false;
    add.setAttribute('aria-expanded','true');
    form.elements.ordered_on.value=today();
    form.elements.restaurant.focus();
  };
  $('#pizza-cancel').onclick=()=>{ if (!busy) closeEditor(); };
  $('#pizza-preview').onclick=()=>{
    const parsed=receiptOrder($('#pizza-receipt').value);
    if (parsed.restaurant) form.elements.restaurant.value=parsed.restaurant;
    if (parsed.orderedOn) form.elements.ordered_on.value=parsed.orderedOn;
    if (parsed.items.length) form.elements.items.value=parsed.items.join('\n');
    $('#pizza-preview-status').textContent=parsed.items.length
      ? 'Check the order below before saving.'
      : 'No pizza lines found. Enter the pizza names below.';
  };

  form.onsubmit=event=>{
    event.preventDefault();
    const restaurant=form.elements.restaurant.value.trim();
    const items=[...new Set(form.elements.items.value.split(/\r?\n/).map(item=>item.trim()).filter(Boolean))];
    if (!restaurant||!items.length||items.length>24||items.some(item=>item.length>160)) {
      $('.pizza-form-error').textContent='Enter a restaurant and 1–24 pizza names up to 160 characters each.';
      return;
    }
    orderId??=crypto.randomUUID();
    save(event,'add',{id:orderId,restaurant,ordered_on:form.elements.ordered_on.value,items,name},()=>{
      closeEditor();
      render('Order saved.');
    });
  };

  orders.onsubmit=event=>{
    const review=event.target;
    if (!review.matches('.pizza-review-form')) return;
    event.preventDefault();
    const id=review.dataset.pizzaId;
    save(event,'rate',{id,name,rating:Number(review.elements.rating.value),notes:review.elements.notes.value.trim()},()=>{
      render('Rating saved.');
      orders.querySelector(`[data-pizza-id="${CSS.escape(id)}"]`).parentElement.querySelector('summary').focus();
    });
  };

  identity.onsubmit=event=>{
    event.preventDefault();
    name=$('#pizza-name').value;
    if (!data.people.includes(name)) return;
    try { localStorage.setItem('friday-name',JSON.stringify(name)); } catch {}
    identity.hidden=true;
    render();
  };

  async function load() {
    if (!config.supabaseUrl||!config.supabasePublishableKey) {
      status.textContent='Shared pizza storage is unavailable.';
      return;
    }
    if (!code) {
      status.textContent='';
      $('#pizza-entry').hidden=false;
      return;
    }
    try {
      data=await request('list');
      if (data.people.includes(name)) render();
      else {
        status.textContent='';
        $('#pizza-name').insertAdjacentHTML('beforeend',data.people.map(person=>`<option value="${escape(person)}">${escape(person)}</option>`).join(''));
        identity.hidden=false;
      }
    } catch (error) {
      status.textContent=error.message;
      if (error.message==='Invalid group code') $('#pizza-entry').hidden=false;
    }
  }
  load();
}
