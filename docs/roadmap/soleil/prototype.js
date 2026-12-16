// Renders docs/roadmap/soleil/prototype.wgsl headless (Playwright's bundled shell)
// into artifacts/soleil/*.png: AgX, 16 jittered samples. BENCH=1 also prints the
// median GPU time with each component removed. No window is opened.
const path=require('path');
const fs=require('fs');const {chromium}=require('playwright');const http=require('http');
(async()=>{const s=http.createServer((q,r)=>{r.setHeader('Content-Type','text/html');r.end('<!doctype html>');});await new Promise(r=>s.listen(0,'127.0.0.1',r));
const b=await chromium.launch({args:['--no-sandbox','--enable-unsafe-webgpu','--ignore-gpu-blocklist','--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan','--use-angle=vulkan','--enable-dawn-features=allow_unsafe_apis']});
const p=await b.newPage();p.on('console',m=>console.log(m.text()));await p.goto('http://127.0.0.1:'+s.address().port);
const views=JSON.parse(fs.readFileSync(process.argv[2]||path.join(__dirname,'vues.json')));
const out=await p.evaluate(async({code,views,bench})=>{
 const W=1280,H=720;const ad=await navigator.gpu.requestAdapter();const dev=await ad.requestDevice({requiredFeatures:['timestamp-query']});
 dev.addEventListener('uncapturederror',e=>console.log('GPUERR',e.error.message.slice(0,600)));
 const m=dev.createShaderModule({code});for(const x of (await m.getCompilationInfo()).messages)console.log(x.type,x.lineNum,x.message);
 const bgl=dev.createBindGroupLayout({entries:[{binding:0,visibility:2,buffer:{}}]});const layout=dev.createPipelineLayout({bindGroupLayouts:[bgl]});
 const mk=async c=>dev.createRenderPipelineAsync({layout,vertex:{module:m,entryPoint:'vs'},fragment:{module:m,entryPoint:'fs',constants:c,targets:[{format:'rgba16float'}]}});
 const t0=performance.now();const full=await mk({});console.log('compile ms',Math.round(performance.now()-t0),ad.info.vendor,ad.info.architecture);
 const V={tout:full};if(bench)for(const k of ['SURF','LOOPS','PROM','SPIC'])V['-'+k]=await mk({[k]:0});
 const ub=dev.createBuffer({size:96,usage:72});const bg=dev.createBindGroup({layout:bgl,entries:[{binding:0,resource:{buffer:ub}}]});
 const tex=dev.createTexture({size:[W,H],format:'rgba16float',usage:17});const bpr=W*8;const rb=dev.createBuffer({size:bpr*H,usage:9});
 const qs=dev.createQuerySet({type:'timestamp',count:2}),qb=dev.createBuffer({size:16,usage:0x200|4}),qr=dev.createBuffer({size:16,usage:9});
 const half=h=>{const s=h&0x8000?-1:1,e=h>>10&31,f=h&1023;return e===0?s*f*2**-24:e===31?1e4:s*(1+f/1024)*2**(e-15);};const T=new Float32Array(65536);for(let i=0;i<65536;i++)T[i]=half(i);
 const N=16,acc=new Float32Array(W*H*3),res=[];
 const nrm=a=>{const l=Math.hypot(...a);return a.map(x=>x/l)},cr=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 const sig=x=>{const c=[15.5,-40.14,31.96,-6.868,.4298,.1191,-.00232],x2=x*x,x4=x2*x2;return 15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+.4298*x2+.1191*x-.00232;};
 const agx=(r,g,b)=>{const M=[[.842479,.0784336,.0792237],[.0423282,.878468,.0791661],[.0423757,.0784336,.879142]],I=[[1.19687901,-.09802088,-.09902974],[-.0528968517,1.1519031299,-.0989611768],[-.0529716355,-.0980434501,1.1510736726]];
  let v=M.map(m=>m[0]*r+m[1]*g+m[2]*b).map(x=>sig(Math.min(1,Math.max(0,(Math.log2(Math.max(x,1e-10))+12.47393)/16.5))));
  const l=.2126*v[0]+.7152*v[1]+.0722*v[2];v=v.map(x=>l+1.25*(Math.pow(Math.max(x,0),1.12)-l));return I.map(m=>m[0]*v[0]+m[1]*v[1]+m[2]*v[2]);};
 const draw=async(pipe,v,i,read)=>{const f=nrm(v.at.map((x,i)=>x-v.pos[i])),r=nrm(cr(f,v.up||[0,1,0])),up=cr(r,f),focal=1/Math.tan(v.fov*Math.PI/360);const jx=((i%4-1.5)/4)*2/H,jy=((Math.floor(i/4)-1.5)/4)*2/H;
   dev.queue.writeBuffer(ub,0,new Float32Array([W,H,i,v.expo,...v.pos,focal,...r,jx,...up,jy,-f[0],-f[1],-f[2],0,v.t||20,2/(focal*H),v.ha??1,v.loop??1]));
   const e=dev.createCommandEncoder(),ps=e.beginRenderPass({colorAttachments:[{view:tex.createView(),loadOp:'clear',storeOp:'store'}],timestampWrites:{querySet:qs,beginningOfPassWriteIndex:0,endOfPassWriteIndex:1}});
   ps.setPipeline(pipe);ps.setBindGroup(0,bg);ps.draw(3);ps.end();e.resolveQuerySet(qs,0,2,qb,0);e.copyBufferToBuffer(qb,0,qr,0,16);if(read)e.copyTextureToBuffer({texture:tex},{buffer:rb,bytesPerRow:bpr},[W,H]);dev.queue.submit([e.finish()]);
   await qr.mapAsync(1);const q=new BigUint64Array(qr.getMappedRange()),ms=Number(q[1]-q[0])/1e6;qr.unmap();return ms;};
 for(const v of views){acc.fill(0);const t={};for(const k in V){const a=[];for(let i=0;i<12;i++)a.push(await draw(V[k],v,i,false));a.sort((x,y)=>x-y);t[k]=a[6].toFixed(2);}
  for(let i=0;i<N;i++){await draw(full,v,i,true);await rb.mapAsync(1);const d=new Uint16Array(rb.getMappedRange());for(let k=0,j=0;k<d.length;k+=4){acc[j++]+=Math.min(T[d[k]],30);acc[j++]+=Math.min(T[d[k+1]],30);acc[j++]+=Math.min(T[d[k+2]],30);}rb.unmap();}
  const c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d'),im=g.createImageData(W,H);let mx=0;for(let k=0,j=0;k<im.data.length;k+=4,j+=3){const o=agx(acc[j]/N,acc[j+1]/N,acc[j+2]/N);im.data[k]=o[0]*255;im.data[k+1]=o[1]*255;im.data[k+2]=o[2]*255;im.data[k+3]=255;}g.putImageData(im,0,0);
  res.push({name:v.name,t,png:c.toDataURL('image/png').split(',')[1]});}
 return res;},{code:fs.readFileSync(path.join(__dirname,'prototype.wgsl'),'utf8'),views,bench:process.env.BENCH==='1'});
const dir=path.join(__dirname,'../../../artifacts/soleil');fs.mkdirSync(dir,{recursive:true});
for(const r of out){fs.writeFileSync(path.join(dir,r.name+'.png'),Buffer.from(r.png,'base64'));console.log(r.name.padEnd(8),JSON.stringify(r.t));}
await b.close();s.close();})().catch(e=>{console.error(String(e).slice(0,900));process.exit(1)});
