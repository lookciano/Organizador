// Multilingual E5 small, CPU only. No model downloads or text transfers at runtime.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const resolve = createRequire(import.meta.url).resolve;
const digest = data => createHash('sha256').update(data).digest('hex');
let ready;
async function loadEncoder() {
  // Release temporary native model buffers before parsing the large vocabulary.
  const ort=await import('onnxruntime-node');
  const session=await ort.InferenceSession.create(resolve('researchbook-e5-multi/model_quantized.onnx'),{
    executionProviders:['cpu'],intraOpNumThreads:1,interOpNumThreads:1,enableCpuMemArena:false,graphOptimizationLevel:'basic'
  });
  const tokenizer = await readFile(resolve('researchbook-e5-multi/tokenizer.json'));
  if (digest(tokenizer) !== '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39') throw Error('Unexpected E5 tokenizer');
  const { vocab } = JSON.parse(tokenizer).model;
  const ids = new Map(), scores = new Float32Array(vocab.length);
  let longest = 0;
  for (let i=4; i<vocab.length; i++) {
    const [piece, score] = vocab[i];
    ids.set(piece,i);
    scores[i]=score;
    longest=Math.max(longest,piece.length);
  }
  // SentencePiece unigram Viterbi segmentation for this model's fixed vocabulary.
  function encode(text) {
    const tokens=[0];
    for (const word of text.normalize('NFKC').trim().split(/\s+/)) {
      const part='▁'+word;
      const n=part.length, best=new Float64Array(n+1).fill(-Infinity);
      const previous=new Uint32Array(n+1), token=new Uint32Array(n+1);
      best[0]=0;
      for(let i=0;i<n;i++) {
        for(let j=i+1;j<=Math.min(n,i+longest);j++) {
          const id=ids.get(part.slice(i,j));
          if(!id && j!==i+1) continue;
          const score=best[i]+(id?scores[id]:-100);
          if(score>best[j]) { best[j]=score; previous[j]=i; token[j]=id||3; }
        }
      }
      const reversed=[];
      for(let i=n;i>0;i=previous[i]) reversed.push(token[i]);
      tokens.push(...reversed.reverse());
      if(tokens.length>=191) break;
    }
    return [...tokens.slice(0,191),2];
  }
  return async text=>{
    const input=encode(text);
    const tensor=data=>new ort.Tensor('int64',BigInt64Array.from(data,BigInt),[1,input.length]);
    const {last_hidden_state:output}=await session.run({input_ids:tensor(input),attention_mask:tensor(input.map(()=>1)),token_type_ids:tensor(input.map(()=>0))});
    const vector=new Float32Array(output.dims[2]);
    const data=output.data;
    for(let i=0;i<data.length;i++) vector[i%vector.length]+=data[i];
    const norm=Math.hypot(...vector)||1;
    return vector.map(x=>x/norm);
  };
}

// No raw documents in the cache. Changes to any passage yield a different key.
const cache=new Map();
let queue=Promise.resolve();
async function vector(project, text) {
  const key=digest(JSON.stringify([project,text]));
  if(cache.has(key))return cache.get(key);
  ready ??= loadEncoder();
  const encoder=await ready;
  if(cache.size>=6000) cache.delete(cache.keys().next().value);
  const task=queue.then(()=>encoder(text));
  queue=task.catch(()=>cache.delete(key));
  cache.set(key,task);
  return task;
}

export async function similarities(project, question, passages) {
  if(!passages.length) return [];
  const query=await vector(project,'query: '+question.slice(0,800));
  const results=[];
  for (const text of passages) {
    const row=await vector(project,'passage: '+text.slice(0,1000));
    results.push(row.reduce((sum,x,i)=>sum+x*query[i],0));
  }
  return results;
}
