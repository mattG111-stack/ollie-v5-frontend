import assert from 'node:assert/strict';
import {readFile,writeFile,unlink} from 'node:fs/promises';
import ts from 'typescript';
const files=[];
async function load(name){
 const file=new URL(`../.period-test-${name}.mjs`,import.meta.url);files.push(file);
 await writeFile(file,ts.transpileModule(await readFile(new URL(`../lib/${name}.ts`,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText);
 return import(file.href);
}
try{
 const {marketVerdict}=await load('marketDirection');
 const {seriesPath}=await load('seriesPath');
 assert.equal(seriesPath([null,10,20],i=>i*10,v=>v),'M10,10 L20,20');
 assert.equal(seriesPath([10,null,20],i=>i*10,v=>v),'M0,10 M20,20');
 assert.equal(seriesPath([null,null],i=>i,v=>v),'');
 assert.equal(seriesPath([10,NaN,20],i=>i,v=>v),'M0,10 M2,20');
 const {readingCopy,readingWords,readingPeriod,annualPeriod}=await load('marketPeriods');
 const months=Array.from({length:12},(_,i)=>({month:`2026-${String(i+1).padStart(2,'0')}`}));
 const values=[null,null,2063000,2063000,2063000,2063000,1875000,1841000,1610000,null,null,9999999];
 const v=marketVerdict(values.map((x,i)=>i===11?null:x),'median_price');
 const r=readingCopy(months,v,'median_price','2026-12');
 assert.equal(r.period,'Jul 2026–Sep 2026');
 assert.equal(r.comparison,'Jul 2026–Sep 2026 compared with Apr 2026–Jun 2026');
 assert.equal(r.movement,'Median sale price lower');
 assert.equal(r.notice,'Showing Jul 2026–Sep 2026. More recent sales are too limited to show a reliable trend.');assert.match(r.partial,/Dec 2026 is incomplete/);
 assert.equal(readingPeriod({...months[5],window_start:'2026-01',window_end:'2026-06'},'median_price'),'Jan 2026–Jun 2026');
 assert.equal(readingPeriod(months[5],'sales'),'Jun 2026');
 assert.equal(readingPeriod({month:'2026-01',window_start:'2026-01',window_end:'2026-01'},'median_days'),'Jan 2026');
 assert.equal(readingPeriod({month:'2026-01'},'median_price'),'Nov 2025–Jan 2026');
 for (const [metric,up,down,flat] of [
 ['median_price','Median sale price higher','Median sale price lower','Median sale price steady'],
 ['median_days','Selling slower','Selling faster','Selling time steady'],
 ['sales','More recorded sales','Fewer recorded sales','Recorded sales steady'],
 ['sale_vs_cv','Sale prices higher relative to CV','Sale prices lower relative to CV','Sale prices relative to CV steady']]){
  assert.equal(readingWords(metric,1,false),up);assert.equal(readingWords(metric,-1,false),down);assert.equal(readingWords(metric,0,true),flat);
  for(const delta of [-1,0,1])assert.doesNotMatch(readingWords(metric,delta,delta===0),/softening|improving/);
 }
 for(const [metric,reason] of [
 ['median_price','More recent sales are too limited to show a reliable trend.'],
 ['sales','More recent sales are too limited to show a reliable trend.'],
 ['median_days','Too few recent sales include a recorded selling time to show a reliable trend.'],
 ['sale_vs_cv','Too few recent sales have a comparable CV to show a reliable trend.']]) {
  const copy=readingCopy(months,v,metric,'2026-12');
  assert.equal(copy.notice,`Showing ${copy.period}. ${reason}`);
  assert.doesNotMatch(copy.notice,/usable reading|insufficient recorded data/);
 }
 const older=readingCopy([{month:'2025-03',window_start:'2024-10',window_end:'2025-03'}],{...v,index:0,thin:true},'median_price','2026-12');
 assert.equal(older.notice,'Showing Oct 2024–Mar 2025. More recent sales are too limited to show a reliable trend.');
 const empty=readingCopy(months,marketVerdict(months.map(()=>null),'median_price'),'median_price','2026-12');
 assert.equal(empty.movement,'');assert.match(empty.comparison,/Not enough earlier data/);assert.equal(empty.notice,null);
 const current=readingCopy(months,marketVerdict(months.map((_,i)=>i===11?null:100+i),'median_days'),'median_days','2026-12');
 assert.equal(current.notice,null);assert.match(current.comparison,/Nov 2026/);
 assert.equal(annualPeriod(2026,true,10),'Jan–Oct 2026 (year to date)');
 assert.equal(annualPeriod(2025,false,null),'Jan–Dec 2025');
 assert.equal(annualPeriod(2026,true,null),'2026 year to date');
 assert.equal(annualPeriod(2026,true,99),'2026 year to date');
 console.log('Market periods: all four measures, actual/legacy windows, stale/sparse/partial data, year boundaries and annual comparisons passed.');
}finally{await Promise.all(files.map(f=>unlink(f).catch(()=>{})));}
