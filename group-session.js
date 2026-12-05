(() => {
  const destinations={pizza:'pizza.html',predictions:'predictions.html'};
  function read(storage,key){
    try{return JSON.parse(storage.getItem(key))||'';}catch{return '';}
  }
  window.FridaySession={
    code:()=>read(localStorage,'friday-code')||read(sessionStorage,'friday-code'),
    name:()=>read(localStorage,'friday-name'),
    join(destination){
      if(Object.hasOwn(destinations,destination))location.replace('index.html?next='+destination);
    },
    resume(){
      const next=new URLSearchParams(location.search).get('next');
      if(Object.hasOwn(destinations,next))location.replace(destinations[next]);
    }
  };
})();
