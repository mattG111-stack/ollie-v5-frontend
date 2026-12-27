import {test,expect} from '@playwright/test';
import {CUSTOMER,signIn} from './helpers';

for(const width of [390,1280])test(`suburb periods stay explicit across every measure at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:1000});
 const monthly=Array.from({length:12},(_,i)=>({
  month:`2026-${String(i+1).padStart(2,'0')}`,sales:i+1,
  median_price:i>8?null:2063000-i*50000,median_days:i>8?null:100-i*5,
  sale_vs_cv:i>8?null:0.04-i*0.01,
  window_start:`2026-${String(Math.max(1,i-1)).padStart(2,'0')}`,
  window_end:`2026-${String(i+1).padStart(2,'0')}`,pooled_sales:12,
 }));
 await page.route('**/api/properties/suburb-stats?**',route=>route.fulfill({json:{
  suburb:'Riverhead',active_listings:27,sold_count:23,median_sold:1690000,
  median_asking:1700000,median_days:46,sale_vs_cv:-0.0379,median_ppm2:6000,
  from_year:2026,to_year:2026,years_available:[2026,2025],current_month:'2026-12',latest_month:'2026-10',
  sales_this_month:0,monthly,by_beds:[],by_method:[],effects:[],
 }}));
 await page.route('**/api/dashboards/suburb-trend?**',route=>route.fulfill({json:{
  suburb:'Riverhead',region:'Auckland',points:[],trend_source:'sold',
  sold_yearly_json:JSON.stringify({points:[{year:2025,median:1421250,count:8,change_pct:0},{year:2026,median:1690000,count:23,change_pct:18.9,partial:true,through_month:10}]}),
 }}));
 await signIn(page,CUSTOMER);await page.goto('/trends?suburb=Riverhead');
 await expect(page.getByText('Recent recorded sales',{exact:true})).toBeVisible();
 await expect(page.getByText('Sale prices lower relative to CV',{exact:false})).toBeVisible();
 await expect(page.getByText('Jul 2026–Sep 2026 compared with Apr 2026–Jun 2026',{exact:true})).toBeVisible();
 await expect(page.getByText(/Latest usable reading ends Sep 2026/)).toBeVisible();
 await expect(page.getByText(/Annual median sale price: Jan–Oct 2026 \(year to date\) compared with Jan–Dec 2025/)).toBeVisible();
 await page.getByRole('button',{name:'Median price',exact:true}).click();
 await expect(page.getByText(/Median sale price lower/)).toBeVisible();
 await page.getByRole('button',{name:'Days to sell',exact:true}).click();
 await expect(page.getByText(/Selling faster/)).toBeVisible();
 await page.getByRole('button',{name:'Sales',exact:true}).click();
 await expect(page.getByText('Nov 2026 compared with Aug 2026',{exact:true})).toBeVisible();
 await expect(page.getByText(/More recorded sales/)).toBeVisible();
 await expect(page.getByText(/Dec 2026 is incomplete and excluded from the comparison/)).toBeVisible();
 await expect(page.getByText(/softening|improving/)).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
