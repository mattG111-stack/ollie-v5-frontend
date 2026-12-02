import assert from 'node:assert/strict';
import {readFile,writeFile,unlink} from 'node:fs/promises';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const files=[];
const options={compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}};
try {
 const formatFile=new URL('../.guide-format-test.mjs',import.meta.url);files.push(formatFile);
 await writeFile(formatFile,ts.transpileModule(await readFile(new URL('../lib/format.ts',import.meta.url),'utf8'),options).outputText);
 const {askingText,isPriceGuide}=await import(formatFile.href);
 const t=(key,vars={})=>({'price.guide':`Enquiries over ${vars.v}`,'price.working':`Estimated working price ${vars.v}`}[key]??key);
 assert.equal(isPriceGuide('guide',null),true);assert.equal(isPriceGuide('fixed','enquiries over'),true);assert.equal(isPriceGuide('fixed','advertised'),false);
 assert.equal(askingText(595000,'guide',t,false,true),'Enquiries over $595,000');
 assert.equal(askingText(595000,'fixed',t,false,true,'enquiries over'),'Enquiries over $595,000');
 assert.equal(askingText(595000,'fixed',t,false,true,'advertised'),'$595,000');
 const chartFile=new URL('../.guide-chart-test.mjs',import.meta.url);files.push(chartFile);
 let chartSource=await readFile(new URL('../components/SaleHistoryChart.tsx',import.meta.url),'utf8');chartSource=chartSource.replace('"@/lib/format"',JSON.stringify(formatFile.href));
 await writeFile(chartFile,ts.transpileModule(chartSource,options).outputText);
 const Chart=(await import(chartFile.href)).default;
 const html=renderToStaticMarkup(React.createElement(Chart,{sales:[{date:'2025-06-30',price:495000}],asking:595000,askingLabel:'Price guide',ourValue:593000}));
 assert.match(html,/Price guide/);assert.doesNotMatch(html,/>ASKING</);
 console.log('Guide formatter and rendered history chart passed.');
} finally {await Promise.all(files.map(f=>unlink(f).catch(()=>{})));}
