// Easy mode presents the renderer’s flat stack as contiguous groups, top first.
export function createStack(host, pick, apply){
  host.innerHTML=`<div class="layers-head">
          <h2 id="layers-h">Layers</h2>
          <span class="count" id="count"></span>
        </div>
        <div class="tools" id="tools" hidden>
          <button type="button" class="btn ghost small" id="groupBtn" disabled>Group selected</button>
          <span class="count" id="selHint">Tick two or more layers to group them.</span>
        </div>
        <p class="note" id="note" hidden>Top of the list sits on top of your design. Drag the handle or use the arrows; arrows also move layers in and out of groups.</p>
        <div id="layers-wrap" aria-labelledby="layers-h"></div>
        <p class="sr" id="status" role="status" aria-live="polite"></p>`;
  const ids=new WeakMap();
  let active;
  function refresh(layers,current,side){
    active=current;
    say('');
    state.side=side==='back'?'back':'front';
    state.editing=null;
    const rows=state.items[state.side]=[];
    for(const layer of [...layers].reverse()){
      if(!ids.has(layer)) ids.set(layer,'l'+(++uid));
      const meta=layer.easyGroup;
      const row={id:ids.get(layer),layer,type:layer.mode==='art'?'picture':'words',
        name:layer.name||layer.filename||layer.text.trim().slice(0,32)||'Text',
        src:layer.image,hidden:!layer.visible,locked:!!layer.locked};
      if(!meta || !/^g[0-9a-f-]{36}$/.test(meta.id)){rows.push(row);continue}
      let g=rows.at(-1);
      if(g?.id!==meta.id){
        g={kind:'group',id:rows.some(r=>r.id===meta.id)?'g'+crypto.randomUUID():meta.id,
          name:String(meta.name),open:!!meta.open,locked:!!meta.locked,hidden:!!meta.hidden,children:[]};
        rows.push(g);
      }
      if(g.hidden)row.hidden=!!meta.childHidden;
      if(g.locked)row.locked=!!meta.childLocked;
      g.children.push(row);
    }
    render(true);
  }
  function commit(){
    const stack=info().reverse().map(({l,group:g})=>{
      const layer=l.layer;
      layer.visible=!hiddenOf(l,g);
      layer.locked=lockedOf(l,g);
      if(g)layer.easyGroup={id:g.id,name:g.name,open:g.open,locked:g.locked,hidden:g.hidden,
        childHidden:l.hidden,childLocked:l.locked};
      else delete layer.easyGroup;
      return layer;
    });
    active=apply(stack);
  }
  var state={side:'front',kind:'picture',items:{front:[],back:[]},sel:{front:{},back:{}},editing:null,focus:null};
  var $=function(s){return host.querySelector(s)};
  var uid=0,gcount=0,dragId=null;
  var wrapEl=$('#layers-wrap');
  function items(){return state.items[state.side]}
  function sel(){return state.sel[state.side]}
  function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
  function say(m){$('#status').textContent=m}
  function toggle(group,attr,val){group.querySelectorAll('button').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset[attr]===val))})}

  function find(id,arr,group){
    arr=arr||items();
    for(var i=0;i<arr.length;i++){
      var it=arr[i];
      if(String(it.id)===String(id))return {arr:arr,idx:i,item:it,group:group||null};
      if(it.kind==='group'){var r=find(id,it.children,it);if(r)return r}
    }
    return null;
  }
  function flat(){var o=[];items().forEach(function(it){if(it.kind==='group')o=o.concat(it.children);else o.push(it)});return o}
  function lockedOf(it,group){return !!(it.locked||(group&&group.locked))}
  function hiddenOf(it,group){return !!(it.hidden||(group&&group.hidden))}
  function info(){var o=[];items().forEach(function(it){if(it.kind==='group')it.children.forEach(function(c){o.push({l:c,group:it})});else o.push({l:it,group:null})});return o}
  function cleanup(){['front','back'].forEach(function(k){state.items[k]=state.items[k].filter(function(it){return it.kind!=='group'||it.children.length})})}

  /* ---- icons ---- */
  function svg(d,w){return '<svg width="'+(w||18)+'" height="'+(w||18)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>'}
  var IC={eye:svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    eyeoff:svg('<path d="M3 3l18 18"/><path d="M10.6 6.1A9.7 9.7 0 0112 6c6 0 10 6 10 6a17 17 0 01-3.2 3.9M6.6 7.6A17 17 0 002 12s4 7 10 7c1.6 0 3-.4 4.3-1"/><path d="M9.9 10a3 3 0 004.1 4.1"/>'),
    lock:svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>'),
    unlock:svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 017.5-1.5"/>'),up:svg('<path d="M6 15l6-6 6 6"/>'),down:svg('<path d="M6 9l6 6 6-6"/>'),
    del:svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 001 1h8a1 1 0 001-1l1-12M9 7V4h6v3"/>'),
    ungroup:svg('<path d="M3 7h6l2 2h10v10H3z"/><path d="M9 14h6"/>'),
    open:svg('<path d="M6 9l6 6 6-6"/>'),closed:svg('<path d="M9 6l6 6-6 6"/>')};
  var GRIP='<span class="grip" aria-hidden="true"><svg width="14" height="20" viewBox="0 0 14 20" fill="currentColor"><circle cx="4" cy="4" r="1.6"/><circle cx="10" cy="4" r="1.6"/><circle cx="4" cy="10" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="4" cy="16" r="1.6"/><circle cx="10" cy="16" r="1.6"/></svg></span>';
  function ib(act,id,label,icon,dis,cls){return '<button type="button" class="icon '+(cls||'')+'" data-act="'+act+'" data-id="'+id+'" aria-label="'+esc(label)+'"'+(dis?' disabled':'')+'>'+icon+'</button>'}

  /* ---- rows ---- */
  function toggles(it,group,name){
    var lk=!!it.locked,hd=!!it.hidden,glk=!!(group&&group.locked),ghd=!!(group&&group.hidden);
    var eyeOn=hd||ghd,lockOn=lk||glk;
    return ib('vis',it.id,ghd?name+' is hidden by its group':(hd?'Show ':'Hide ')+name,eyeOn?IC.eyeoff:IC.eye,ghd,eyeOn?'on':'')
      +ib('lock',it.id,glk?name+' is locked by its group':(lk?'Unlock ':'Lock ')+name,lockOn?IC.lock:IC.unlock,glk,lockOn?'on':'');
  }
  function layerRow(l,arr,idx,group,isTop){
    var n=esc(l.name),lk=lockedOf(l,group),hd=hiddenOf(l,group);
    var canUp=group?true:idx>0,canDown=group?true:idx<arr.length-1;
    var th=l.type==='picture'?'<img src="'+esc(l.src||'')+'" alt="">':'T';
    var tag=(l.type==='picture'?'Picture':'Words')+(isTop?' · top':'')+(hd?' · hidden':'')+(lk?' · locked':'');
    return '<li><div class="row'+(hd?' is-hidden':'')+(lk?' is-locked':'')+'" draggable="'+(lk?'false':'true')+'" data-id="'+l.id+'">'+GRIP
      +'<input type="checkbox" class="chk" data-id="'+l.id+'" aria-label="Select '+n+'"'+(sel()[l.id]?' checked':'')+(lk?' disabled':'')+'>'
      +'<span class="thumb">'+th+'</span><button type="button" class="lname" data-act="pick" data-id="'+l.id+'" aria-pressed="'+(l.layer===active)+'">'+n+'<small>'+tag+'</small></button>'
      +'<span class="ctl">'+ib('up',l.id,'Move '+l.name+' up',IC.up,!canUp||lk)+ib('down',l.id,'Move '+l.name+' down',IC.down,!canDown||lk)+toggles(l,group,l.name)+ib('del',l.id,'Remove '+l.name,IC.del,lk,'del')+'</span></div></li>';
  }
  function groupRow(g,arr,idx,topId){
    var n=esc(g.name),lk=!!g.locked,hd=!!g.hidden,editing=String(state.editing)===String(g.id);
    var cnt=g.children.length+(g.children.length===1?' layer':' layers')+(hd?' · hidden':'')+(lk?' · locked':'');
    var name=editing
      ?'<input class="ginput" type="text" maxlength="30" value="'+n+'" aria-label="Group name">'
      :'<button type="button" class="gname" data-act="rename" data-id="'+g.id+'" aria-label="'+(lk?'Group ':'Rename group ')+n+'"'+(lk?' disabled':'')+'>'+n+'<small>'+cnt+'</small></button>';
    var kids=g.open?'<ul class="kids">'+g.children.map(function(c,i){return layerRow(c,g.children,i,g,c.id===topId)}).join('')+'</ul>':'';
    return '<li><div class="row ghead'+(hd?' is-hidden':'')+(lk?' is-locked':'')+'" draggable="'+(editing||lk?'false':'true')+'" data-id="'+g.id+'" data-kind="group">'+GRIP
      +'<button type="button" class="icon" data-act="toggle" data-id="'+g.id+'" aria-expanded="'+g.open+'" aria-label="'+(g.open?'Collapse ':'Expand ')+n+'">'+(g.open?IC.open:IC.closed)+'</button>'
      +name+'<span class="ctl">'+ib('up',g.id,'Move group '+g.name+' up',IC.up,idx===0||lk)+ib('down',g.id,'Move group '+g.name+' down',IC.down,idx===arr.length-1||lk)+toggles(g,null,g.name)+ib('ungroup',g.id,'Ungroup '+g.name,IC.ungroup,lk)+'</span></div>'+kids+'</li>';
  }

  function updateTools(){
    var n=Object.keys(sel()).length,btn=$('#groupBtn');
    btn.disabled=n<2;btn.textContent=n>=2?'Group selected ('+n+')':'Group selected';
    $('#selHint').textContent=n>=2?'':(n===1?'Tick one more layer.':'Tick two or more layers to group them.');
  }

  function render(refresh=false){
    if(!refresh)commit();
    var list=items(),fl=flat(),S=sel();
    Object.keys(S).forEach(function(k){if(!info().some(function(x){return String(x.l.id)===k&&!lockedOf(x.l,x.group)}))delete S[k]});
    var gs=list.filter(function(i){return i.kind==='group'}).length;
    $('#count').textContent=fl.length?fl.length+(fl.length===1?' layer':' layers')+(gs?' · '+gs+(gs===1?' group':' groups'):''):'';
    $('#tools').hidden=fl.length<2;$('#note').hidden=fl.length<2;
    updateTools();
    if(!list.length){
      wrapEl.innerHTML='<p class="empty">Nothing on the '+state.side+' yet. Add a picture or words above.</p>';
    }else{
      var topId=fl.length?fl[0].id:null;
      wrapEl.innerHTML='<ul class="layers">'+list.map(function(it,i){
        return it.kind==='group'?groupRow(it,list,i,topId):layerRow(it,list,i,null,it.id===topId);
      }).join('')+'</ul>';
    }
    if(state.editing!==null){var inp=wrapEl.querySelector('.ginput');if(inp){inp.focus();inp.select()}}
    else if(state.focus){
      for(var i=0;i<state.focus.length;i++){var el=wrapEl.querySelector(state.focus[i]);if(el&&!el.disabled){el.focus();break}}
    }
    state.focus=null;
  }

  /* ---- operations ---- */
  function step(id,dir){
    var f=find(id);if(!f)return false;
    var it=f.item,arr=f.arr,i=f.idx,j=i+dir;
    if(j>=0&&j<arr.length){
      var nb=arr[j];
      if(it.kind!=='group'&&nb.kind==='group'&&nb.open&&!nb.locked){
        arr.splice(i,1);
        if(dir<0)nb.children.push(it);else nb.children.unshift(it);
        return true;
      }
      arr[i]=nb;arr[j]=it;return true;
    }
    if(f.group){
      var g=find(f.group.id);
      arr.splice(i,1);
      g.arr.splice(dir<0?g.idx:g.idx+1,0,it);
      return true;
    }
    return false;
  }
  function groupSelected(){
    var S=sel(),chosen=info().filter(function(x){return S[x.l.id]&&!lockedOf(x.l,x.group)}).map(function(x){return x.l});
    if(chosen.length<2)return;
    var first=find(chosen[0].id);
    var g={kind:'group',id:'g'+crypto.randomUUID(),name:'Group '+(++gcount),open:true,children:[]};
    if(first.group){var pg=find(first.group.id);pg.arr.splice(pg.idx,0,g)}else first.arr.splice(first.idx,0,g);
    chosen.forEach(function(l){var f=find(l.id);f.arr.splice(f.idx,1);g.children.push(l)});
    state.sel[state.side]={};
    cleanup();state.editing=g.id;render();
    say(chosen.length+' layers grouped. Type a name for the group.');
  }

  wrapEl.addEventListener('click',function(e){
    var b=e.target.closest('button[data-act]');if(!b||b.disabled)return;
    var id=b.dataset.id,act=b.dataset.act,f=find(id);if(!f)return;
    var it=f.item,lk=lockedOf(it,f.group);
    function keep(){state.focus=['button[data-act="'+act+'"][data-id="'+id+'"]']}
    if(act==='pick'){pick(it.layer);return}
    if(act==='vis'){it.hidden=!it.hidden;keep();render();say(it.name+(it.hidden?' hidden':' shown'));return}
    if(act==='lock'){
      it.locked=!it.locked;
      if(it.locked&&it.kind==='group')it.children.forEach(function(c){delete sel()[c.id]});
      keep();render();say(it.name+(it.locked?' locked':' unlocked'));return;
    }
    if(act==='toggle'){it.open=!it.open;keep();render();return}
    if(lk)return;
    if(act==='del'){f.arr.splice(f.idx,1);delete sel()[id];cleanup();render();say(it.name+' removed');return}
    if(act==='rename'){state.editing=id;render();return}
    if(act==='ungroup'){
      f.arr.splice.apply(f.arr,[f.idx,1].concat(it.children));
      state.focus=null;render();say(it.name+' ungrouped');return;
    }
    if(step(id,act==='up'?-1:1)){
      cleanup();
      var other=act==='up'?'down':'up';
      state.focus=['button[data-act="'+act+'"][data-id="'+id+'"]','button[data-act="'+other+'"][data-id="'+id+'"]'];
      render();say(it.name+' moved '+act);
    }
  });
  wrapEl.addEventListener('change',function(e){
    var c=e.target.closest('.chk');if(!c)return;
    if(c.checked)sel()[c.dataset.id]=true;else delete sel()[c.dataset.id];
    updateTools();
  });
  $('#groupBtn').addEventListener('click',groupSelected);

  function commitName(inp,save){
    if(state.editing===null)return;
    var f=find(state.editing),id=state.editing;state.editing=null;
    if(f&&save){var v=inp.value.trim();if(v){f.item.name=v;say('Group renamed to '+v)}}
    state.focus=['button[data-act="rename"][data-id="'+id+'"]'];
    render();
  }
  wrapEl.addEventListener('keydown',function(e){
    if(!e.target.classList.contains('ginput'))return;
    if(e.key==='Enter'){e.preventDefault();commitName(e.target,true)}
    else if(e.key==='Escape'){e.preventDefault();commitName(e.target,false)}
  });
  wrapEl.addEventListener('focusout',function(e){if(e.target.classList.contains('ginput'))commitName(e.target,true)});

  /* ---- drag and drop ---- */
  function clearMarks(){wrapEl.querySelectorAll('.row').forEach(function(r){r.classList.remove('drop-before','drop-after','drop-into','dragging')})}
  function inside(dragged,targetId){ // is target within the dragged group?
    return dragged.kind==='group'&&dragged.children.some(function(c){return String(c.id)===String(targetId)});
  }
  wrapEl.addEventListener('dragstart',function(e){
    var row=e.target.closest&&e.target.closest('.row');if(!row)return;
    dragId=row.dataset.id;row.classList.add('dragging');
    e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',dragId);
  });
  function plan(d,t,before){
    if(lockedOf(d.item,d.group))return null;
    if(d.item.kind!=='group'&&t.group&&t.group.locked)return null;
    if(t.item.kind==='group'&&d.item.kind!=='group'&&!before&&t.item.open&&!t.item.locked)return 'into';
    return before?'before':'after';
  }
  wrapEl.addEventListener('dragover',function(e){
    if(dragId===null)return;
    var row=e.target.closest('.row');if(!row||row.dataset.id===dragId)return;
    var d=find(dragId);if(!d||inside(d.item,row.dataset.id))return;
    var r=row.getBoundingClientRect(),before=e.clientY<r.top+r.height/2;
    var mode=plan(d,find(row.dataset.id),before);if(!mode)return;
    e.preventDefault();
    wrapEl.querySelectorAll('.drop-before,.drop-after,.drop-into').forEach(function(x){x.classList.remove('drop-before','drop-after','drop-into')});
    row.classList.add('drop-'+(mode==='into'?'into':mode));
  });
  wrapEl.addEventListener('drop',function(e){
    if(dragId===null)return;
    var row=e.target.closest('.row');if(!row||row.dataset.id===dragId)return;
    var d=find(dragId);if(!d||inside(d.item,row.dataset.id))return;
    var r=row.getBoundingClientRect(),before=e.clientY<r.top+r.height/2,rid=row.dataset.id;
    var mode=plan(d,find(rid),before);if(!mode)return;
    e.preventDefault();
    d.arr.splice(d.idx,1);
    var t=find(rid),arr,at;
    if(mode==='into'){arr=t.item.children;at=0}
    else if(t.item.kind==='group'){arr=t.arr;at=t.idx+(mode==='before'?0:1)}
    else if(t.group&&d.item.kind==='group'){var g=find(t.group.id);arr=g.arr;at=g.idx+(mode==='before'?0:1)}
    else{arr=t.arr;at=t.idx+(mode==='before'?0:1)}
    arr.splice(at,0,d.item);
    var nm=d.item.name;dragId=null;cleanup();render();say(nm+' moved');
  });
  wrapEl.addEventListener('dragend',function(){dragId=null;clearMarks()});
  return refresh;
}
