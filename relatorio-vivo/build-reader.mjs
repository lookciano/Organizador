// Lazy browser-only readers. No document data or OCR requests go to a CDN.
import {build} from 'esbuild'
import {mkdir,copyFile} from 'node:fs/promises'
const dir='dist/rv-reader'
await mkdir(dir,{recursive:true})
await build({entryPoints:['relatorio-vivo/reader.mjs'],outdir:dir,bundle:true,
  format:'esm',splitting:true,minify:true,platform:'browser',target:'es2022',
  chunkNames:'lib-[hash]',define:{global:'globalThis'}})
for(const [source,name] of [
  ['pdfjs-dist/legacy/build/pdf.worker.min.mjs','pdf.worker.mjs'],
  ['tesseract.js/dist/worker.min.js','worker.min.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js','ocr.wasm.js'],
  ['@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz','por.traineddata.gz']
])await copyFile('node_modules/'+source,dir+'/'+name)
