import type { PDFDocumentProxy } from 'pdfjs-dist'
import { dataURL, release, renderPage, snapshot } from './pdf'

export const exportPageLimit = 120
const budget = 32 * 1024 * 1024

const style = `
*{box-sizing:border-box}body{margin:0;background:#222e28;color:#faf7e9;font:16px system-ui;text-align:center;height:100dvh;display:flex;flex-direction:column}h1{font:22px Georgia;margin:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}main{min-height:0;flex:1;display:grid;place-items:center;perspective:900px;overflow:hidden;touch-action:pan-y pinch-zoom}img{max-width:97%;max-height:100%;object-fit:contain;box-shadow:0 5px 25px #0008}img.turn{transform-origin:left center;animation:curl .32s ease-out}img.back{transform-origin:right center;animation:back .32s ease-out}@keyframes curl{from{transform:rotateY(74deg);filter:brightness(.7)}}@keyframes back{from{transform:rotateY(-74deg);filter:brightness(.7)}}footer{display:flex;align-items:center;justify-content:center;gap:10px;padding:10px 4px}button{font:inherit;padding:9px;color:inherit;border:1px solid #ffffff65;border-radius:8px;background:#344c3e}input{max-width:35vw;accent-color:#b2cdb0}span{font-size:13px}button:disabled{opacity:.5}@media(prefers-reduced-motion:reduce){img{animation:none!important}}
`

const script = `
const pages=Array.from(document.querySelectorAll('template')).map(template=>template.content.querySelector('img').getAttribute('src'));
const image=document.getElementById('page'), range=document.getElementById('range'), position=document.getElementById('position'), previous=document.getElementById('previous'), next=document.getElementById('next');
let current=0;
function show(index,animate){
  const target=Math.max(0,Math.min(pages.length-1,index));
  const backwards=target<current;
  current=target;
  image.className='';
  if(animate){void image.offsetWidth;image.className=backwards?'back':'turn'}
  image.src=pages[current];image.alt='Page '+(current+1);
  range.value=String(current+1);position.textContent=(current+1)+' / '+pages.length;
  previous.disabled=current===0;next.disabled=current===pages.length-1;
}
range.max=String(pages.length);
range.addEventListener('input',()=>show(Number(range.value)-1,false));
previous.addEventListener('click',()=>show(current-1,true));
next.addEventListener('click',()=>show(current+1,true));
document.addEventListener('keydown',event=>{if(event.target===range)return;if(event.key==='ArrowLeft')show(current-1,true);if(event.key==='ArrowRight')show(current+1,true)});
let start;
image.addEventListener('touchstart',event=>{start=event.touches.length===1?event.touches[0]:undefined},{passive:true});
image.addEventListener('touchend',event=>{if(!start)return;const end=event.changedTouches[0],x=end.clientX-start.clientX,y=end.clientY-start.clientY;start=undefined;if(Math.abs(x)>48&&Math.abs(x)>Math.abs(y)*1.4)show(current+(x>0?-1:1),true)},{passive:true});
show(0,false);
`

function escape(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export async function exportBook(
  pdf: PDFDocumentProxy, title: string, signal: AbortSignal, progress: (current: number) => void,
) {
  if (pdf.numPages > exportPageLimit) {
    throw new Error(`HTML export supports up to ${exportPageLimit} pages to limit memory use.`)
  }
  const illustrations: string[] = []
  let length = 0
  for (let number = 1; number <= pdf.numPages; number++) {
    const canvas = await renderPage(pdf, number, 860, signal, 1_350_000)
    try {
      const image = await dataURL(await snapshot(canvas, 0.77))
      signal.throwIfAborted()
      length += image.length
      if (length > budget) throw new Error('The rendered export exceeded 32 MB. Read this book in Paperfold.')
      illustrations.push(`<template><img src="${image}" alt=""></template>`)
      progress(number)
    } finally {
      release(canvas)
    }
    // Yield between pages to keep the cancel control responsive.
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  const nonce = crypto.randomUUID()
  const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<title>${escape(title)}</title><style nonce="${nonce}">${style}</style></head><body>
<h1>${escape(title)}</h1><main><img id="page" alt="Page 1"></main>
<footer><button id="previous">Previous</button><input id="range" type="range" min="1" value="1" aria-label="Reading position"><button id="next">Next</button><span id="position" role="status"></span></footer>
${illustrations.join('')}<script nonce="${nonce}">${script}</script></body></html>`
  return new Blob([html], { type: 'text/html;charset=utf-8' })
}
