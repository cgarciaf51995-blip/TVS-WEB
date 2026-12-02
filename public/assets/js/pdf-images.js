/* Normalize browser-decoded images before inserting them into jsPDF. */
(function(root){
'use strict';
function loadImage(source){return new Promise((resolve,reject)=>{
 const img=new Image();img.crossOrigin='anonymous';img.decoding='async';
 img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('No se pudo cargar la fotografía para el PDF.'));img.src=source;
});}
async function opaqueJpeg(source){
 if(!source)return null;
 const img=await loadImage(source),width=img.naturalWidth||img.width,height=img.naturalHeight||img.height;
 if(!(width>0&&height>0))throw new Error('La fotografía no tiene dimensiones válidas.');
 const scale=Math.min(1,2400/Math.max(width,height));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
 const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw new Error('No se pudo preparar la fotografía para el PDF.');
 ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 ctx.drawImage(img,0,0,canvas.width,canvas.height);
 const result=canvas.toDataURL('image/jpeg',0.98);
 if(!result.startsWith('data:image/jpeg;'))throw new Error('No se pudo convertir la fotografía del PDF.');
 return result;
}
root.TVSPdfImages={opaqueJpeg};
})(typeof window==='object'?window:globalThis);
