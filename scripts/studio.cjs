#!/usr/bin/env node
// Offline, deterministic layout of reviewed images. All coordinates are integer px.
'use strict'
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto')
// Prefer Codex's local runtime when present. Never install packages or change PATH.
function dependency(name){
  const cached = path.join(require('node:os').homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','node','node_modules',name)
  return require(fs.existsSync(cached) ? cached : name)
}
const sharp=dependency('sharp'), {PNG}=dependency('pngjs')
const hash = b => crypto.createHash('sha256').update(b).digest('hex')
const json = o => JSON.stringify(o,null,2)+'\n'
const read = f => JSON.parse(fs.readFileSync(f,'utf8'))
function requireThat(ok, msg) { if (!ok) throw new Error(msg) }
function inside(root, rel) {
  requireThat(typeof rel==='string' && rel.length && !path.isAbsolute(rel), 'relative project path required')
  const file=fs.realpathSync(path.resolve(root,rel))
  requireThat(file.startsWith(fs.realpathSync(root)+path.sep) && fs.statSync(file).isFile(), 'outside project or non-file')
  return file
}
function write(root,rel,data) {
  const f=path.join(root,rel)
  fs.mkdirSync(path.dirname(f),{recursive:true})
  fs.writeFileSync(f,data,{flag:'wx'})
}
function asset(root,a) {
  const b=fs.readFileSync(inside(root,a.file))
  requireThat(hash(b)===a.sha256,'asset hash mismatch '+a.file)
  requireThat((b[0]===137 && b.toString('ascii',1,4)==='PNG') || (b[0]===255 && b[1]===216), 'PNG/JPEG only')
  return b
}
const id=s=>s!=='constructor'&&s!=='prototype'&&typeof s==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/.test(s)
const validInts=(v,len)=>Array.isArray(v)&&v.length===len&&v.every(Number.isSafeInteger)
const col=s=>typeof s==='string'&&/^#[\da-f]{6}$/i.test(s)
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const url=b=>'data:image/png;base64,'+b.toString('base64')
function layer(label,b,x,y,w,h){
  return '<g id="'+label+'"><image x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" xlink:href="'+url(b)+'"/></g>'
}
const svg=(w,h,g)=>'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'">'+g+'</svg>'
const raster=async s=>PNG.sync.read(await sharp(Buffer.from(s)).png().toBuffer())
const rgb=im=>PNG.sync.write(im,{colorType:2})
function merge(base, over, dx, dy, allowShadowTrim=false) {
  let trimmed=0
  for(let y=0;y<over.height;y++)for(let x=0;x<over.width;x++){
    const i=(y*over.width+x)*4, a=over.data[i+3]
    if (!a) continue
    if(x+dx<0||y+dy<0||x+dx>=base.width||y+dy>=base.height) {
      requireThat(allowShadowTrim && a<=128, 'clipped product')
      trimmed++
      continue
    }
    const j=((y+dy)*base.width+x+dx)*4
    for(let k=0;k<3;k++)base.data[j+k]=Math.round((over.data[i+k]*a+base.data[j+k]*(255-a))/255)
    base.data[j+3]=255
  }
  return trimmed
}
function preflight(m) {
  requireThat(m.version===4 && m.sku && validInts(m.size,2) && m.size.every(v=>v>0&&v<=8192) && m.size[0]*m.size[1]<=24000000,'invalid format, SKU or dimensions')
  requireThat(['product','concept'].includes(m.mode) && Array.isArray(m.panels) && m.panels.length,'mode or panels')
  const seen=new Set()
  for(const p of m.panels){
    requireThat(id(p.id)&&!seen.has(p.id)&&['Main','Details'].includes(p.role),'duplicate or invalid panel')
    seen.add(p.id)
    requireThat(id(p.asset)&&id(p.scene)&&Object.hasOwn(m.assets,p.asset)&&Object.hasOwn(m.scenes,p.scene),p.id+' missing source')
    const a=m.assets[p.asset], b=m.scenes[p.scene]
    requireThat(a.sku===m.sku && a.view && ['S','A','B','C','D'].includes(a.grade),p.id+' SKU/view/grade')
    for(const f of [a,b]){
      requireThat(typeof f.source==='string'&&f.source.trim()&&['cleared','pending'].includes(f.rights),p.id+' missing provenance, reference-only or prohibited')
    }
    requireThat(a.sha256!==b.sha256 && b.empty===true,p.id+' separate approved empty scene required')
    requireThat(m.mode==='concept'||['S','A','B'].includes(a.grade),p.id+' unverified product grade')
    requireThat(validInts(p.place,3)&&p.place[2]>0&&p.place[2]<=8192,p.id+' expected x,y,width')
    requireThat(p.lines?.every(l=>Array.isArray(l)&&l.length===4&&id(l[3])&&Object.hasOwn(m.styles,l[3])&&l[1]>=0&&l[2]>0&&l[1]<m.size[0]&&l[2]<=m.size[1]),p.id+' line origin or style')
    requireThat(Array.isArray(p.copy)&&Array.isArray(p.lines)&&JSON.stringify(p.lines.map(l=>l[0]))===JSON.stringify(p.copy),p.id+' approved copy mismatch')
    requireThat(p.copy.every(s=>typeof s==='string'&&s.trim()&&!/[\x00-\x1f]/.test(s)),p.id+' invalid copy')
  }
}
function typeLayer(m,p) {
  const parts=p.lines.map(([s,x,y,key])=>{
    const f=m.styles[key]
    requireThat(f&&typeof f.font==='string'&&f.font.trim()&&Number.isInteger(f.size)&&f.size>0&&f.size<=1024&&col(f.color)&&validInts([x,y],2),'invalid type style')
    return '<text x="'+x+'" y="'+y+'" font-family="'+esc(f.font)+'" font-size="'+f.size+'" font-weight="400" fill="'+f.color+'">'+esc(s)+'</text>'
  })
  if(p.rule){
    const [x,y,end,c]=p.rule
    requireThat(validInts([x,y,end],3)&&col(c),'invalid divider')
    parts.push('<line x1="'+x+'" x2="'+end+'" y1="'+y+'" y2="'+y+'" stroke="'+c+'" stroke-width="3"/>')
  }
  return '<g id="Copy">'+parts.join('\n')+'</g>'
}
function shadowLayer(p) {
  if(!p.shadow)return ''
  requireThat(validInts(p.shadow,2),'invalid shadow centre')
  const [cx,cy]=p.shadow
  return '<g id="Contact-shadow"><defs><radialGradient id="b"><stop offset="0" stop-color="#1b0f03" stop-opacity="0.69"/><stop offset="0.61" stop-color="#1b1006" stop-opacity="0.42"/><stop offset="1" stop-color="#210f02" stop-opacity="0"/></radialGradient></defs><ellipse cx="'+(cx+18)+'" cy="'+(cy-1)+'" rx="231" ry="32" fill="url(#b)"/><ellipse cx="'+(cx+134)+'" cy="'+(cy-16)+'" rx="346" ry="59" fill="url(#b)" opacity="0.52"/></g>'
}
async function compose(m,p,root) {
  const [w,h]=m.size, a=m.assets[p.asset], b=m.scenes[p.scene], [x,y,width]=p.place
  const photo=asset(root,a), bg=asset(root,b)
  const source=sharp(photo,{limitInputPixels:48000000}), meta=await source.metadata()
  requireThat(!meta.orientation||meta.orientation===1,'prepare upright master')
  const crop=p.crop||[0,0,meta.width,meta.height]
  requireThat(validInts(crop,4)&&crop[2]>0&&crop[3]>0,'invalid crop')
  if(p.crop)source.extract({left:crop[0],top:crop[1],width:crop[2],height:crop[3]})
  const height=Math.round(crop[3]*width/crop[2])
  requireThat(height>0&&height<=8192&&width*height<=24000000,'product out of range')
  if(width!==crop[2])source.resize({width,kernel:'lanczos3'})
  const buf=(!p.crop && width===meta.width && meta.format==='png')?photo:await source.png().toBuffer()
  const product=PNG.sync.read(buf)
  requireThat(product.width===width&&Math.abs(product.height-height)<=1,'bad aspect')
  const base=await sharp(bg,{limitInputPixels:48000000}).resize(w,h,{fit:'cover'}).flatten({background:'#fff'}).png().toBuffer()
  const scene=PNG.sync.read(base)
  const shadow=shadowLayer(p), type=typeLayer(m,p), textSVG=svg(w,h,type)
  if(shadow)merge(scene,await raster(svg(w,h,shadow)),0,0)
  const trim=merge(scene,product,x,y,p.trimShadow===true)
  const glyph=await raster(textSVG)
  let overlap=0, margin=Math.min(w,h), painted=0
  let x0=w,y0=h,x1=0,y1=0
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    if(!glyph.data[(j*w+i)*4+3])continue
    painted++
    margin=Math.min(margin,i,j,w-i-1,h-j-1)
    x0=Math.min(x0,i);y0=Math.min(y0,j);x1=Math.max(x1,i);y1=Math.max(y1,j)
    if(i>=x&&j>=y&&i<x+width&&j<y+product.height&&product.data[((j-y)*width+i-x)*4+3]>0)overlap++
  }
  requireThat(!overlap && (!p.copy.length || (margin>0 && painted>0)),p.id+' type clipped or overlaps subject')
  merge(scene,glyph,0,0)
  const edit=svg(w,h,layer('Background',base,0,0,w,h)+shadow+layer('Product',buf,x,y,width,product.height)+type)
  return {scene,product,buf,edit,textSVG,trim,roi:painted?[x0,y0,x1+1,y1+1]:null}
}

// Half-open bounds in exported PNG coordinates, including for individual regions.
function includePixel(box,x,y) {
  if(!box)return [x,y,x+1,y+1]
  box[0]=Math.min(box[0],x)
  box[1]=Math.min(box[1],y)
  box[2]=Math.max(box[2],x+1)
  box[3]=Math.max(box[3],y+1)
  return box
}
function compare(expected,actual,p) {
  const {scene,product}=expected, [x,y]=p.place
  requireThat(actual.width===scene.width && actual.height===scene.height,'canvas mismatch')
  const ref=scene.data, out=actual.data
  function differs(i){return ref.readUInt32LE(i)!==out.readUInt32LE(i)}
  let changed=0,diffBounds=null
  for(let i=0;i<ref.length;i+=4){
    if(!differs(i))continue
    const pixel=i/4
    diffBounds=includePixel(diffBounds,pixel%scene.width,Math.floor(pixel/scene.width))
    changed++
  }
  const named={}
  const [w,h]=[product.width,product.height]
  for(const [key,box] of Object.entries({...p.regions,subject:[0,0,w,h]})){
    const [left,top,r,b]=box
    requireThat(id(key)&&validInts(box,4)&&left>=0&&top>=0&&r<=w&&b<=h&&r>left&&b>top,'invalid protected region '+key)
    let pixels=0,opaque=0,delta=0,deltaOpaque=0,regionBounds=null
    const opaqueBytes=Buffer.alloc((b-top)*(r-left)*4)
    for(let v=top;v<b;v++)for(let u=left;u<r;u++){
      const alpha=product.data[4*(v*w+u)+3]
      if(!alpha||u+x<0||v+y<0||u+x>=scene.width||v+y>=scene.height)continue
      const i=((v+y)*scene.width+u+x)*4
      pixels++
      if(differs(i)){
        regionBounds=includePixel(regionBounds,u+x,v+y)
        delta++
      }
      if(alpha===255){
        if(product.data.readUInt32LE(4*(v*w+u))!==out.readUInt32LE(i))deltaOpaque++
        opaqueBytes.writeUInt32LE(out.readUInt32LE(i),opaque++*4)
      }
    }
    requireThat(pixels>0,'empty protected region '+key)
    named[key]={pixels,opaque,delta,deltaOpaque,diffBounds:regionBounds,opaqueHash:hash(opaqueBytes.subarray(0,opaque*4))}
  }
  return {changed,diffBounds,named}
}
const draft=p=>'04-Design/'+p.id
async function build(file,dir){
  return buildVersion(read(file),path.dirname(file),dir)
}
async function buildVersion(m,root,dir){
  preflight(m)
  requireThat(!fs.existsSync(dir),'choose a fresh version')
  const save=(f,data)=>write(dir,f,data)
  for(const [name,group] of [['01-Originals',m.assets],['03-Backgrounds',m.scenes]]){
    for(const [k,a] of Object.entries(group)){
      requireThat(id(k),'bad asset ID')
      requireThat(['cleared','pending'].includes(a.rights),'unusable material in project')
      const bytes=asset(root,a)
      a.file=name+'/'+k+(bytes[0]===255?'.jpg':'.png')
      save(a.file,bytes)
    }
  }
  const requests=[]
  for(const p of m.panels){
    const e=await compose(m,p,dir)
    const png=rgb(e.scene), f=draft(p)
    save(f+'.png',png);save(f+'.svg',e.edit);save(f+'.text.svg',e.textSVG)
    save('02-Product-Assets/'+p.id+'.png',e.buf)
    for(const width of [200,360])save('08-Preview/'+p.id+'-'+width+'.png',await sharp(png).resize({width}).png().toBuffer())
    requests.push({id:p.id,file:f+'.png',roi:e.roi,size:m.size})
  }
  save('09-QA/ocr-input.json',json(requests))
  save('04-Design/lock.json',json(m))
  return {version:4,count:m.panels.length,lock:hash(json(m))}
}
function evaluate(m,p,rec,evidence){
  const a=m.assets[p.asset], b=m.scenes[p.scene], v=evidence?.[p.id]
  const fail=[],review=[]
  if(rec.changed||!rec.layersOK||Object.values(rec.named).some(k=>k.delta||k.deltaOpaque))fail.push('pixel or layer mismatch')
  if(m.mode==='product' && (a.identityChecked!==true||typeof a.identityEvidence!=='string'||!a.identityEvidence.trim()))review.push('verify SKU and view')
  if(!p.regions||!Object.keys(p.regions).length||Object.hasOwn(p.regions,'subject'))review.push('no marked regions')
  if(p.place[2]>(p.crop?.[2]??rec.sourceWidth)&&!p.resolutionReview)review.push('upscaled, verify resolution')
  if(!v || v.sha256!==rec.sha256 || v.lock!==rec.lock)review.push('missing or stale evidence')
  else {
    const same=x=>JSON.stringify(x)===JSON.stringify(p.copy)
    const ocr=v.ocr
    const bound=ocr?.sha256===rec.sha256&&Array.isArray(ocr.full)&&Array.isArray(ocr.region)
    rec.ocrExact=!!(bound&&(same(ocr.region)||same(ocr.wide)))
    if(!bound)review.push('full-image OCR evidence')
    if(bound&&ocr.full.some(t=>!p.copy.includes(t))&&!v.extraReview?.trim())review.push('classify extra text')
    if(p.copy.length&&!rec.ocrExact){
      if(!(bound && same(v.verifiedLines) && v.ocrReview?.trim()))review.push('resolve OCR against approved copy')
    }
    for(const k of ['identity','logo','label','noExtraText','visual','mobile','series']){
      if(v[k]===false)fail.push(k)
      else if(v[k]!==true)review.push(k)
    }
    if(!v.notes?.trim())review.push('visual evidence')
    if(v.conflict===true)fail.push('confirmed SKU or copy conflict')
  }
  const rights=a.rights==='cleared'&&b.rights==='cleared'&&[a.permission,b.permission].every(s=>typeof s==='string'&&s.trim())?'cleared':'pending'
  const status=fail.length?'FAIL':review.length?'REVIEW':m.mode==='concept'?'CONCEPT':'PASS'
  const route=status==='PASS'?(rights==='cleared'?'05-Approved/'+p.role:'07-Review/Rights'):status==='CONCEPT'?'06-Concepts/'+p.role:'07-Review/'+status
  return {fail,review,rights,status,route}
}
async function audit(dir,seal,evidence={},dest) {
  const lock=fs.readFileSync(inside(dir,'04-Design/lock.json'))
  requireThat(hash(lock)===seal,'untrusted lock, use original digest')
  const m=JSON.parse(lock)
  preflight(m)
  if(dest)requireThat(!fs.existsSync(dest),'choose a new QA output')
  const rows=[],pairs=[],files=[]
  for(const p of m.panels) {
    try {
      const expected=await compose(m,p,dir), f=draft(p)
      const load=n=>fs.readFileSync(inside(dir,n))
      const png=load(f+'.png')
      const meta=await sharp(png,{limitInputPixels:24000000}).metadata()
      requireThat(meta.format==='png'&&meta.width===m.size[0]&&meta.height===m.size[1]&&!(meta.pages>1)&&!meta.hasProfile&&(!meta.orientation||meta.orientation===1),'PNG geometry or colour profile changed')
      const actual=PNG.sync.read(png)
      let previewsOK=true
      for(const width of [200,360]){
        const fresh=await sharp(png).resize({width}).png().toBuffer()
        previewsOK=previewsOK && load('08-Preview/'+p.id+'-'+width+'.png').equals(fresh)
      }
      const layersOK=previewsOK&&load(f+'.svg').equals(Buffer.from(expected.edit))&&load(f+'.text.svg').equals(Buffer.from(expected.textSVG))&&load('02-Product-Assets/'+p.id+'.png').equals(expected.buf)
      const rec={id:p.id,sha256:hash(png),lock:seal,asset:m.assets[p.asset].sha256,placement:p.place,
        crop:p.crop||null,sourceWidth:(await sharp(asset(dir,m.assets[p.asset])).metadata()).width,
        trim:expected.trim,layersOK,...compare(expected,actual,p)}
      Object.assign(rec,evaluate(m,p,rec,evidence))
      rows.push(rec)
      if(dest)files.push([rec,png])
    } catch(err) {
      rows.push({id:p.id,status:'FAIL',fail:[err.message],route:'07-Review/FAIL'})
    }
  }
  for(let i=0;i<rows.length;i++)for(const r of rows.slice(i+1)){
    const q=rows[i]
    if(!r.named||!q.named)continue
    const aligned=r.asset===q.asset && JSON.stringify(r.crop)===JSON.stringify(q.crop) && r.placement[2]===q.placement[2] && r.named.subject.opaque>0
    const match=aligned?r.named.subject.opaqueHash===q.named.subject.opaqueHash:null
    pairs.push({a:q.id,b:r.id,aligned,opaqueEqual:match})
  }
  const report={sku:m.sku,lock:seal,rows,pairs}
  if(dest){
    for(const [r,png] of files)write(dest,r.route+'/'+r.id+'.png',png)
    write(dest,'09-QA/report.json',json(report))
  }
  return report
}
// Regenerate one damaged export only. Never learn from damaged pixels or old OCR.
async function restore(dir,seal,panel,fresh) {
  const lock=fs.readFileSync(inside(dir,'04-Design/lock.json'))
  requireThat(hash(lock)===seal,'untrusted lock')
  const m=JSON.parse(lock)
  preflight(m)
  const item=m.panels.find(p=>p.id===panel)
  requireThat(item && fresh && (m.repairRound??0)<2,'unknown panel, missing new version or repair limit')
  m.panels=[item]
  m.assets={[item.asset]:m.assets[item.asset]}
  m.scenes={[item.scene]:m.scenes[item.scene]}
  m.repairRound=(m.repairRound??0)+1
  m.parentLock=seal
  return buildVersion(m,dir,fresh)
}
module.exports={build,audit,restore,compare,compose,evaluate,preflight,hash}
if(require.main===module){
  const [op,a,b,c,d]=process.argv.slice(2)
  ;(async()=>{
    requireThat(a&&b&&['build','audit','restore'].includes(op),'build brief.json NEW_VERSION | audit VERSION LOCK_SHA256 [review.json|-] [NEW_QA_OUTPUT] | restore VERSION LOCK_SHA256 PANEL NEW_VERSION')
    const r=op==='build'?await build(a,b):op==='restore'?await restore(a,b,c,d):await audit(a,b,c&&c!=='-'?read(c):{},d)
    console.log(json(r))
    if(r.rows?.some(x=>x.status==='FAIL'))process.exitCode=1
    else if(r.rows?.some(x=>x.status==='REVIEW'))process.exitCode=2
  })().catch(e=>{console.error(e.message);process.exitCode=1})
}
