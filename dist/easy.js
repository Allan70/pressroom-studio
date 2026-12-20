// Easy mode = a reversible layer over the original studio. Pro mode = the original UI, restored exactly.
const $ = id => document.getElementById(id), q = s => document.querySelector(s);
const html = document.documentElement, body = document.body;
const el = (t, c, h) => { const e = document.createElement(t); if (c) e.className = c; if (h != null) e.innerHTML = h; return e };
const STEPS = [['Pick your item', 'Choose a colour and browse the products.'], ['Add your design', 'Add pictures and words. Each one becomes a layer.'], ['Ready to buy?', 'Check it, then tap Buy.']];

// ---------- reversible helpers ----------
let moved = [], undo = [];
const mv = (node, target) => { if (!node || node.__mark) return; const m = document.createComment('home'); node.before(m); node.__mark = m; moved.push(node); target.append(node) };
const prop = (node, key, val) => { const o = node[key]; node[key] = val; undo.push(() => node[key] = o) };
const fire = (n, ...t) => t.forEach(x => n.dispatchEvent(new Event(x, { bubbles: true })));

// ---------- easy shell (hidden in Pro by CSS) ----------
const app = el('div', 'easy-app', `
<div class="easy-stage"><div id="easyStageSlot"></div><p class="easy-drag">Tap artwork to edit · drag to spin · pinch to zoom</p></div>
<section class="easy-card"><div class="easy-body">
  <div class="easy-dots" id="easyDots">${STEPS.map(() => '<i></i>').join('')}</div>
  <p class="easy-count" id="easyCount"></p><h1 id="easyTitle" tabindex="-1"></h1><p class="easy-hint" id="easyHint"></p>
  <div data-slot="0"><div class="easy-now">Colour: <b id="easyColour"></b></div></div>
  <div data-slot="1"><h3>What do you want to add?</h3></div>
  <div data-slot="2"><p class="easy-sum" id="easySum"></p><div id="easySizes" class="easy-chips" role="group" aria-label="Size"></div></div>
</div><div class="easy-nav"><button id="easyBack" class="easy-ghost">Back</button><button id="easyNext" class="easy-primary">Next</button></div></section>`);
q('main').prepend(app);
const slot = i => app.querySelector(`[data-slot="${i}"]`);
const mkChips = (host, items, onPick) => { host.innerHTML = ''; items.forEach(([label, val]) => { const b = el('button', 'chip', label); b.type = 'button'; b.dataset.v = val; b.onclick = () => onPick(val); host.append(b) }) };

// Extras that only exist in Easy: font chips, word colours, size chips
const textExtras = el('div', 'easy-text-extras', '<h3>Style</h3><div class="easy-chips" id="easyFonts"></div><h3>Word colour</h3><div class="easy-chips" id="easyInks"></div>');
const fonts = [['Plain', 'Arial'], ['Classic', 'Georgia'], ['Typewriter', 'Courier New'], ['Round', 'Verdana']];
mkChips(textExtras.querySelector('#easyFonts'), fonts, v => { $('textFont').value = v; fire($('textFont'), 'input', 'change'); syncChips() });
mkChips(textExtras.querySelector('#easyInks'), ['#222527', '#ffffff', '#344c3d', '#b76e55', '#b4a4c6', '#e5ddc9'].map(c => ['', c]), v => { $('ink').value = v; fire($('ink'), 'input', 'change'); syncChips() });
textExtras.querySelectorAll('#easyInks .chip').forEach(b => { b.style.setProperty('--c', b.dataset.v); b.setAttribute('aria-label', 'Colour ' + b.dataset.v); b.classList.add('dot') });
const sizeHost = $('easySizes');
const sizeList = () => [...$('size').options].map(o => [o.textContent, o.value]);
function syncChips() {
  if (!body.classList.contains('easy')) return;
  textExtras.querySelectorAll('#easyFonts .chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === $('textFont').value));
  textExtras.querySelectorAll('#easyInks .chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.v.toLowerCase() === $('ink').value.toLowerCase()));
  sizeHost.querySelectorAll('.chip').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === $('size').value));
  sizeHost.hidden = $('sizeWrap').hidden;
  textExtras.hidden = $('textPanel').hidden;
  $('easyColour').textContent = $('colorName').textContent;
  const t = q('#products .selected')?.textContent || 'Your item';
  $('easySum').innerHTML = `<b>${t}</b> · ${$('colorName').textContent}`;

  const side = $('printSide'); if (side && side.options[1]) $('easySide').hidden = side.options[1].hidden || side.options[1].disabled;
}

for(const id of ['front','back']){
  $(id).addEventListener('click',()=>{
    const side=$('printSide');
    if(body.classList.contains('easy') && side.value!==id){
      side.value=id;
      fire(side,'change');
    }
  });
}
new MutationObserver(syncChips).observe($('printSide'),{subtree:true,attributes:true,attributeFilter:['disabled','hidden']});
// ---------- enter / leave ----------
let guideSaved, current = null;
function enter() {
  if (body.classList.contains('easy')) return;
  body.classList.add('easy');
  // stage
  mv(q('.viewport-shell'), $('easyStageSlot'));
  // step 1
  mv($('swatches'), slot(0));
  const cc = q('.studio-custom-colour'); prop(cc.querySelector('label'), 'textContent', 'Any colour you like'); mv(cc, slot(0));
  mv($('products'), slot(0)); mv($('productTransform'), slot(0));
  // step 2: design
  prop($('artTab'), 'textContent', 'Picture'); prop($('textTab'), 'textContent', 'Words');
  prop(q('label.upload'), 'innerHTML', '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/></svg> <strong>Choose a picture</strong> <span>From your phone or computer. PNG or JPG.</span>');
  prop($('clearArt'), 'textContent', 'Remove'); prop($('designText'), 'placeholder', 'Type your words here'); prop($('designText'), 'rows', 3);
  prop($('textBold'), 'innerHTML', 'Bold');
  mv(q('.seg.wide'), slot(1)); mv($('artPanel'), slot(1)); mv($('textPanel'), slot(1));
  slot(1).append(textExtras); textExtras.querySelector('#easyBold')?.remove();
  const boldHost = el('div', 'easy-chips'); boldHost.id = 'easyBold'; textExtras.append(boldHost); mv($('textBold'), boldHost);




  const side = el('div', 'easy-side', '<h3>Which side?</h3>'); side.id = 'easySide'; mv(q('.view-controls .seg'), side);
  slot(1).prepend(side);
  mv($('addWords'),slot(1));
  prop($('addWords'),'textContent','Add words');
  mv($('easyStack'),slot(1));
  mv($('layers'),slot(1));
  document.dispatchEvent(new Event('easy-enter'));
  // step 3: buy
  mv(q('.order-row'), slot(2)); mv(q('.total'), slot(2));
  prop($('add'), 'innerHTML', 'Buy it'); prop($('add'), 'className', 'easy-primary easy-buy'); mv($('add'), slot(2));
  prop($('download'), 'innerHTML', 'Save a picture to share'); prop($('download'), 'className', 'easy-ghost'); mv($('download'), slot(2));
  // scene tweaks (restored on leave)
  guideSaved = $('printGuides').checked; $('printGuides').checked = false; fire($('printGuides'), 'input', 'change');
  mkChips(sizeHost, sizeList(), v => { $('size').value = v; fire($('size'), 'input', 'change'); syncChips() });
  go(current ?? 0); poke();
}
function leave() {
  document.dispatchEvent(new Event('finish-layer-transform'));
  if (!body.classList.contains('easy')) return;
  undo.reverse().forEach(f => f()); undo = [];
  moved.reverse().forEach(n => { n.__mark.replaceWith(n); n.__mark = null }); moved = [];
  textExtras.remove(); app.querySelectorAll('.easy-slider,.easy-move,.easy-more,.easy-side').forEach(e => e.remove());
  body.classList.remove('easy');
  $('printGuides').checked = guideSaved; fire($('printGuides'), 'input', 'change');
  poke();
}
const poke = () => {
  const angle=Math.round(Number($('visualRotation').value));
  $('visualRotationValue').textContent=body.classList.contains('easy')&&angle?(angle<0?'Right ':'Left ')+Math.abs(angle)+'°':angle+'°'; window.dispatchEvent(new Event('resize')); requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))) };

// ---------- wizard ----------
let s = 0;
document.addEventListener('edit-viewport-layer',()=>{
 if(s!==1)go(1);
 syncChips();
});
function go(n) {
  document.dispatchEvent(new Event('finish-layer-transform'));
  s = current = Math.max(0, Math.min(STEPS.length - 1, n));
  app.querySelectorAll('[data-slot]').forEach((e, i) => e.hidden = i !== s);
  $('easyTitle').textContent = STEPS[s][0]; $('easyHint').textContent = STEPS[s][1];
  $('easyCount').textContent = `Step ${s + 1} of ${STEPS.length}`;
  [...$('easyDots').children].forEach((d, i) => d.className = i < s ? 'done' : i === s ? 'now' : '');
  $('easyBack').style.visibility = s ? 'visible' : 'hidden'; $('easyNext').hidden = s === STEPS.length - 1;
  resetBuy(); syncChips();
  if (matchMedia('(max-width:860px)').matches) app.querySelector('.easy-body').scrollTo({ top: 0, behavior: 'instant' });
}
$('easyBack').onclick = () => go(s - 1); $('easyNext').onclick = () => go(s + 1);
for (const id of ['products', 'swatches']) app.addEventListener('click', e => { if (e.target.closest('#' + id)) setTimeout(syncChips, 60) });
app.addEventListener('input', () => syncChips()); app.addEventListener('click', e => { if (e.target.closest('.seg,.easy-more')) setTimeout(syncChips, 60) });
new MutationObserver(syncChips).observe($('textPanel'), { attributes: true, attributeFilter: ['hidden'] });
$('upload').addEventListener('change', () => { if (body.classList.contains('easy') && s < 1) go(1) });

// Buying a plain item needs a deliberate second tap
let armed = false, timer;
const hasDesign = () => $('layers').dataset.printable==='true';
function resetBuy() { armed = false; clearTimeout(timer); if (body.classList.contains('easy')) $('add').innerHTML = 'Buy it' }
$('add').addEventListener('click', e => {
  if (!body.classList.contains('easy')) return;
  if (hasDesign() || armed) { resetBuy(); return }
  e.stopImmediatePropagation(); armed = true; $('add').innerHTML = 'No design yet. Tap again to buy it plain'; timer = setTimeout(resetBuy, 6000);
}, true);

// Checkout: optional fields tucked away (Easy only)
new MutationObserver(() => {
  const f = document.getElementById('checkoutForm');
  if (!f || f.dataset.easy || !body.classList.contains('easy')) return; f.dataset.easy = '1';
  const opt = el('details', 'easy-more', '<summary>Gift wrap or notes (optional)</summary>');
  opt.append(f.querySelector('[name=packaging]').closest('label'), f.querySelector('[name=notes]').closest('label')); f.querySelector('.check-label').before(opt);
}).observe(body, { childList: true, subtree: true });

// ---------- mode switch ----------
const sw = el('div', '', '<button type="button" data-mode="easy">Easy</button><button type="button" data-mode="pro">Pro</button>');
sw.id = 'modeToggle'; sw.setAttribute('role', 'group'); sw.setAttribute('aria-label', 'Interface mode');
q('header').insertBefore(sw, $('bag')); q('header').insertBefore($('themeToggle'), $('bag'));
function setMode(m, save = true) {
  const changed=save && (m==='easy')!==body.classList.contains('easy');
  if(changed)document.dispatchEvent(new Event('mode-changing'));
  m === 'pro' ? leave() : enter();
  if(changed)document.dispatchEvent(new Event('mode-changed'));
  sw.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m));
  if (save) try { localStorage.setItem('pressroom-mode', m) } catch { }
}
sw.onclick = e => { const b = e.target.closest('button'); if (b) setMode(b.dataset.mode) };
let saved = 'easy'; try { saved = localStorage.getItem('pressroom-mode') || 'easy' } catch { }
if(new URLSearchParams(location.search).get('editor')==='pro')saved='pro';
setMode(saved === 'pro' ? 'pro' : 'easy', false);
// Shared theme: the 3D backdrop follows light/dark in BOTH modes (until the user picks their own backdrop)
let userBg = false;
document.addEventListener('click', e => { if (e.isTrusted && e.target.closest('.backgrounds')) userBg = true }, true);
$('backgroundColor').addEventListener('input', e => { if (e.isTrusted) userBg = true });
$('backgroundMode').addEventListener('change', e => { if (e.isTrusted) userBg = true });
const applyBackdrop = () => { if (!userBg) q(`[data-bg="${html.dataset.theme === 'light' ? '#e9ecdf' : '#252c32'}"]`)?.click() };
new MutationObserver(applyBackdrop).observe(html, { attributes: true, attributeFilter: ['data-theme'] });
document.addEventListener('studio-ready', () => { applyBackdrop(); if (body.classList.contains('easy')) { syncChips(); poke() } });
