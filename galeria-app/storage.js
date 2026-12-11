'use strict';
// v1.3: read-only audit and local WebP copies. No write access to GitHub.
const PAGE_LIMIT=1_000_000_000;
const sizeMiB=n=>`${(n/1048576).toLocaleString('pt-BR',{maximumFractionDigits:2})} MiB`;
const sumBytes=rows=>rows.reduce((n,r)=>n+r.bytes,0);
function auditImages(rows){
  const hashes=new Map(),folders=new Map();
  for(const r of rows){
    if(/^[a-f0-9]{64}$/.test(r.sha256||'')){if(!hashes.has(r.sha256))hashes.set(r.sha256,[]);hashes.get(r.sha256).push(r);}
    const path=parent(r)||'(raiz)';const f=folders.get(path)||{path,count:0,bytes:0};f.count++;f.bytes+=r.bytes;folders.set(path,f);
  }
  return {duplicates:[...hashes.values()].filter(g=>g.length>1).map(g=>({rows:g,bytes:sumBytes(g)-g[0].bytes})).sort((a,b)=>b.bytes-a.bytes),folders:[...folders.values()].sort((a,b)=>b.bytes-a.bytes),hashed:rows.filter(r=>/^[a-f0-9]{64}$/.test(r.sha256||'')).length};
}
let auditTab='heavy',auditLimit=60,audit=null;
function metric(label,value){const b=el('div','storage-metric');b.append(el('small','',label),el('strong','',value));return b;}
function canOptimize(r){return !!r&&['PNG','JPG','JPEG','WEBP'].includes(r.format)&&r.animated===false&&r.width>0&&r.height>0&&r.bytes<=32*1048576&&r.width*r.height<=40_000_000;}
function auditAsset(r){const row=el('div','storage-row');const info=el('div','storage-info');info.append(link(r.path,'storage-path',absolute(r.url)),el('small','',imageMeta(r)));row.append(info,button('Ver','secondary',()=>{ $('storageDialog').close();showPreview(r); }));if(canOptimize(r))row.append(button('Otimizar','secondary',()=>{$('storageDialog').close();openOptimizer(r);}));return row;}
function renderAudit(){
  for(const [key,id] of [['heavy','tabHeavy'],['duplicates','tabDuplicate'],['folders','tabFolders']])$(id).setAttribute('aria-pressed',String(auditTab===key));
  $('heavyControls').hidden=auditTab!=='heavy';const host=$('storageRows');host.replaceChildren();let entries=[];
  if(auditTab==='heavy'){
    entries=state.images.filter(r=>r.bytes>=Number($('heavyThreshold').value)).sort((a,b)=>b.bytes-a.bytes);
    $('storageResult').textContent=`${countText(entries.length)} · ${sizeMiB(sumBytes(entries))}. Apenas sugestões de revisão.`;
    for(const r of entries.slice(0,auditLimit))host.append(auditAsset(r));
  }else if(auditTab==='duplicates'){
    entries=audit.duplicates;const extra=entries.reduce((n,g)=>n+g.bytes,0);
    $('storageResult').textContent=`${entries.length} grupos · ${sizeMiB(extra)} de originais redundantes em potencial. ${audit.hashed}/${state.images.length} arquivos analisados por SHA-256. Não exclua arquivos usados no Roll20.`;
    for(const g of entries.slice(0,auditLimit)){const section=el('section','duplicate-group');section.append(el('h3','',`${g.rows.length} cópias idênticas · ${sizeMiB(g.bytes)} em excesso`));for(const r of g.rows)section.append(auditAsset(r));host.append(section);}
  }else{
    entries=audit.folders;$('storageResult').textContent=`${entries.length} pastas com imagens. Totais diretos, sem contar subpastas duas vezes.`;
    for(const f of entries.slice(0,auditLimit)){const row=el('div','storage-row');const info=el('div','storage-info');info.append(el('strong','',f.path),el('small','',`${countText(f.count)} · ${sizeMiB(f.bytes)}`));row.append(info,button('Abrir pasta','secondary',()=>{$('storageDialog').close();$('format').value='';state.format='';selectFolder(f.path==='(raiz)'?'':f.path);}));host.append(row);}
  }
  if(!entries.length)host.append(el('p','tools-hint','Nenhum arquivo encontrado nesta categoria.'));
  $('storageMore').hidden=entries.length<=auditLimit;
}
function openAudit(){
  audit=auditImages(state.images);auditLimit=60;const original=sumBytes(state.images),s=catalogStorage;
  const known=Number.isFinite(s?.publishedBytes),published=known?s.publishedBytes:original;
  $('storageMetrics').replaceChildren(metric('Originais',sizeMiB(original)),metric('Miniaturas',known?sizeMiB(s.thumbnailBytes):'—'),metric('Site publicado',known?sizeMiB(published):'—'),metric('Espaço restante estimado',known?sizeMiB(Math.max(0,PAGE_LIMIT-published)):'—'));
  $('storageProgress').value=Math.min(published,PAGE_LIMIT);
  $('storageNote').textContent=(known?`${(published/PAGE_LIMIT*100).toLocaleString('pt-BR',{maximumFractionDigits:2})}% de 1 GB (1.000.000.000 bytes). Inclui originais, miniaturas, catálogo e arquivos da interface. `:'Catálogo antigo: apenas tamanho dos originais disponível. Republique a galeria. ')+(published>=PAGE_LIMIT?'O total atingiu o limite. ':published>=PAGE_LIMIT*.8?'Atenção: mais de 80% do limite. ':'')+'Não mede histórico Git nem tráfego mensal.';
  renderAudit();$('storageDialog').showModal();
}
$('storageOpen').addEventListener('click',openAudit);$('storageClose').addEventListener('click',()=>$('storageDialog').close());
for(const [key,id] of [['heavy','tabHeavy'],['duplicates','tabDuplicate'],['folders','tabFolders']])$(id).addEventListener('click',()=>{auditTab=key;auditLimit=60;renderAudit();});
$('heavyThreshold').addEventListener('change',()=>{auditLimit=60;renderAudit();});$('storageMore').addEventListener('click',()=>{auditLimit+=60;renderAudit();});
$('storageReport').addEventListener('click',()=>{if(!audit)return;saveBlob(jsonBlob({version:'1.3',generated:new Date().toISOString(),storage:catalogStorage,thresholdBytes:Number($('heavyThreshold').value),heavy:state.images.filter(r=>r.bytes>=Number($('heavyThreshold').value)),duplicates:audit.duplicates,hashed:audit.hashed,folders:audit.folders}),'rpg-assets-armazenamento-'+Date.now()+'.json');});
let opt=null;
function resetOutput(){if(opt?.outputUrl)URL.revokeObjectURL(opt.outputUrl);if(opt){opt.output=null;opt.outputUrl=null;}$('optimizerAfter').removeAttribute('src');$('optimizerAfter').hidden=true;$('optimizerEmpty').hidden=false;$('optimizerOutputLink').removeAttribute('href');$('optimizerOutputLink').hidden=true;$('optimizerAfterMeta').textContent='';$('optimizerDownload').disabled=true;}
function closeOptimizer(){if(opt?.running)return;$('optimizerDialog').close();}
function openOptimizer(r){
  if(!canOptimize(r)){toast('Formato, animação ou tamanho não suportado pela conversão segura.');return;}
  opt={r,running:false,output:null,outputUrl:null,source:null};resetOutput();
  $('optimizerPath').textContent=r.path;$('optimizerBefore').src=absolute(r.url);$('optimizerBeforeMeta').textContent=`${r.width} × ${r.height} · ${sizeMiB(r.bytes)}`;$('optimizerOriginalLink').href=absolute(r.url);
  $('optimizerQuality').value='85';$('qualityValue').textContent='85';$('optimizerSize').value='0';$('optimizerStatus').textContent='A resolução original será mantida por padrão.';$('optimizerDialog').showModal();
}
$('optimizePreview').addEventListener('click',()=>{const r=state.preview;if(!canOptimize(r)){toast('Formato, animação ou tamanho não suportado pela conversão segura.');return;}$('preview').close();openOptimizer(r);});
$('optimizerClose').addEventListener('click',closeOptimizer);$('optimizerDialog').addEventListener('cancel',e=>{if(opt?.running)e.preventDefault();});$('optimizerDialog').addEventListener('close',()=>{resetOutput();$('optimizerBefore').removeAttribute('src');opt=null;});
function changedSettings(){if(!opt||opt.running)return;resetOutput();$('optimizerStatus').textContent='Configurações alteradas. Gere uma nova prévia.';}
$('optimizerQuality').addEventListener('input',()=>{$('qualityValue').textContent=$('optimizerQuality').value;changedSettings();});$('optimizerSize').addEventListener('change',changedSettings);
function targetSize(w,h,max){const scale=max?Math.min(1,max/Math.max(w,h)):1;return [Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))];}
async function loadSource(r){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),60000);try{
    const u=new URL(absolute(r.url));if(u.origin!==base.origin)throw Error('URL externa não suportada.');
    const res=await fetch(u.href,{cache:'no-cache',signal:ctrl.signal,redirect:'error'});if(!res.ok)throw Error('HTTP '+res.status);
    const blob=await res.blob();if(blob.size!==r.bytes||blob.size>32*1048576)throw Error('Tamanho diferente do catálogo ou acima do limite.');
    if(crypto.subtle&&r.sha256){const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');if(hash!==r.sha256)throw Error('Conteúdo diferente do catálogo. Recarregue a galeria.');}
    return blob;
  }finally{clearTimeout(timer);}
}
async function generateWebp(){
  const j=opt;if(!j||j.running)return;resetOutput();j.running=true;for(const id of ['optimizerGenerate','optimizerQuality','optimizerSize','optimizerClose'])$(id).disabled=true;$('optimizerStatus').textContent='Processando imagem…';let bitmap,canvas;
  try{
    if(!j.source)j.source=await loadSource(j.r);bitmap=await createImageBitmap(j.source);
    if(bitmap.width*bitmap.height>40_000_000)throw Error('Imagem acima do limite de 40 megapixels.');
    const [w,h]=targetSize(bitmap.width,bitmap.height,Number($('optimizerSize').value));canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d',{alpha:true});if(!ctx)throw Error('Canvas indisponível.');ctx.imageSmoothingQuality='high';ctx.drawImage(bitmap,0,0,w,h);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',Number($('optimizerQuality').value)/100));if(!blob||blob.type!=='image/webp')throw Error('O navegador não oferece codificação WebP.');
    j.output=blob;j.outputUrl=URL.createObjectURL(blob);$('optimizerAfter').src=j.outputUrl;$('optimizerAfter').hidden=false;$('optimizerEmpty').hidden=true;$('optimizerOutputLink').href=j.outputUrl;$('optimizerOutputLink').hidden=false;
    const saving=j.r.bytes-blob.size,pct=Math.abs(saving)/j.r.bytes*100;
    $('optimizerAfterMeta').textContent=`${w} × ${h} · ${sizeMiB(blob.size)}`;$('optimizerStatus').textContent=saving>0?`Economia potencial: ${sizeMiB(saving)} (${pct.toFixed(1)}%). Compare a qualidade antes de usar.`:saving<0?`A cópia ficou ${pct.toFixed(1)}% maior. Recomenda-se manter o original.`:'O tamanho não mudou.';$('optimizerDownload').disabled=false;
  }catch(e){$('optimizerStatus').textContent='Não foi possível converter: '+e.message;}finally{bitmap?.close();if(canvas){canvas.width=0;canvas.height=0;}j.running=false;for(const id of ['optimizerGenerate','optimizerQuality','optimizerSize','optimizerClose'])$(id).disabled=false;}
}
$('optimizerGenerate').addEventListener('click',generateWebp);$('optimizerDownload').addEventListener('click',()=>{if(opt?.output)saveBlob(opt.output,name(opt.r).replace(/\.[^.]+$/,'')+'-otimizado.webp');});
