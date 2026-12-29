import {test,expect} from '@playwright/test';
import {CUSTOMER,signIn} from './helpers';
import {fmtMoneyShort} from '../lib/format';

for(const width of [360,390,1280])test(`suburb periods stay explicit across every measure at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:1000});
 const counts=[2,1,1,3,1,3,7,3,1,1,0,0];
 const prices=[null,null,null,null,null,2063000,1875000,1841000,1610000,null,null,null];
 const days=[null,null,null,null,null,171.5,83,52.5,36,null,null,null];
 const ratios=[null,null,null,null,null,.0315,.0315,.02,-.074074,null,null,null];
 const monthly=counts.map((sales,i)=>({
  month:`2026-${String(i+1).padStart(2,'0')}`,sales,
  median_price:prices[i],median_days:days[i],sale_vs_cv:ratios[i],
  window_start:`2026-${String(Math.max(1,i-1)).padStart(2,'0')}`,
  window_end:`2026-${String(i+1).padStart(2,'0')}`,pooled_sales:counts.slice(Math.max(0,i-2),i+1).reduce((a,b)=>a+b,0),
 }));
 await page.route('**/api/properties/suburb-stats?**',route=>route.fulfill({json:{
  suburb:'Riverhead',active_listings:27,sold_count:11,median_sold:1610000,
  analysis_window:'recent',period_start:'2026-07',period_end:'2026-09',timing_sales:11,cv_sales:11,asking_count:0,
  median_asking:null,median_days:36,sale_vs_cv:-.074074,median_ppm2:6000,
  from_year:2026,to_year:2026,years_available:[2026,2025],current_month:'2026-12',latest_month:'2026-10',
  sales_this_month:0,monthly,by_beds:[],effects:[],best_method:null,best_edge_pp:null,
  method_note:'Not enough recorded sales to compare at least two methods.',
  by_method:[{method:'auction',sales:1,median_price:950000,median_vs_cv:-.55294,median_days:30,cv_sales:1,timing_sales:1},
  {method:'negotiation',sales:10,median_price:1697500,median_vs_cv:-.07037,median_days:41,cv_sales:10,timing_sales:10}],
 }}));
 await page.route('**/api/dashboards/suburb-trend?**',route=>route.fulfill({json:{
  suburb:'Riverhead',region:'Auckland',listing_count:27,asking_count:0,points:[{batch_id:1,batch_date:'2026-12-19',listing_count:25,median_asking:null,median_market_value:1500000,asking_count:0,valued_count:25},{batch_id:2,batch_date:'2026-12-26',listing_count:27,median_asking:null,median_market_value:1550892,asking_count:0,valued_count:27}],trend_source:'sold',
  sold_yearly_json:JSON.stringify({points:[{year:2025,median:1421250,count:8,change_pct:0},{year:2026,median:1690000,count:23,change_pct:18.9,partial:true,through_month:10}]}),
 }}));
 await signIn(page,CUSTOMER);await page.goto('/trends?suburb=Riverhead');
 await expect(page.getByText('Recent recorded sales',{exact:true})).toBeVisible();
 await expect(page.getByText('Sale prices lower relative to CV',{exact:false})).toBeVisible();
 await expect(page.getByText('Jul 2026–Sep 2026 compared with Apr 2026–Jun 2026',{exact:true})).toBeVisible();
 await expect(page.getByText(/Too few recent sales|More recent sales are too limited/)).toHaveCount(0);
 await expect(page.getByText('11 sales with usable CV',{exact:false})).toBeVisible();
 await expect(page.getByText(/Annual median sale price: Jan–Oct 2026 \(year to date\) compared with Jan–Dec 2025/)).toBeVisible();
 await page.getByRole('button',{name:'Median price',exact:true}).click();
 await expect(page.getByText(/Median sale price lower/)).toBeVisible();
 await expect(page.getByText(/Too few recent sales|More recent sales are too limited/)).toHaveCount(0);
 await expect(page.getByText(/Latest usable reading|Later periods have insufficient/)).toHaveCount(0);
 await page.getByRole('button',{name:'Days to sell',exact:true}).click();
 await expect(page.getByText(/Selling faster/)).toBeVisible();
 await expect(page.getByText(/Too few recent sales|More recent sales are too limited/)).toHaveCount(0);
 await page.getByRole('button',{name:'Sales',exact:true}).click();
 await expect(page.getByText('Jul 2026–Sep 2026 compared with Apr 2026–Jun 2026',{exact:true})).toBeVisible();
 await expect(page.getByText(/More recorded sales/)).toBeVisible();
 await expect(page.getByText(/Too few recent sales|More recent sales are too limited/)).toHaveCount(0);
 const total=page.getByRole('row').filter({hasText:'All methods'});
 await expect(total).toContainText('11');await expect(total).toContainText('$1.61M');await expect(total).toContainText('36');
 await expect(page.getByText('11 sales with timing',{exact:false})).toBeVisible();
 await expect(page.getByText(/comes out ahead/)).toHaveCount(0);
 await expect(page.getByText(/Dec 2026 is incomplete and excluded from the comparison/)).toBeVisible();
 await expect(page.getByText(/softening|improving/)).toHaveCount(0);
 await expect(page.getByRole('region',{name:'Published listing snapshot table'})).toBeVisible();
 await expect(page.getByRole('region',{name:'Published listing snapshot table'}).getByRole('row')).toHaveCount(3);
 expect(await page.evaluate(()=>Math.max(document.body.scrollWidth,document.documentElement.scrollWidth)<=innerWidth+1)).toBe(true);
});

test('real API keeps the selected summary, chart and methods on one population',async({page})=>{
 await signIn(page,CUSTOMER);
 const response=page.waitForResponse(r=>{const u=new URL(r.url());return u.pathname==='/api/properties/suburb-stats'&&u.searchParams.get('suburb')==='Mount Eden'&&u.searchParams.get('analysis_window')==='recent';});
 await page.goto('/trends?suburb=Mount%20Eden');
 const res=await response;expect(res.status()).toBe(200);
 const stats=await res.json();expect(stats.analysis_window).toBe('recent');expect(stats.sold_count).toBeGreaterThan(0);
 expect(stats.best_edge_pp).not.toBeNull();expect(stats.best_edge_pp).toBeLessThan(0.1);
 await expect(page.getByText('Recorded results are effectively level; no clear leading method.',{exact:true})).toBeVisible();
 expect(stats.by_method.reduce((n:number,m:{sales:number})=>n+m.sales,0)).toBe(stats.sold_count);
 const total=page.getByRole('row').filter({hasText:'All methods'});
 await expect(total).toContainText(String(stats.sold_count));
 await expect(total).toContainText(fmtMoneyShort(stats.median_sold));
 await page.getByRole('button',{name:'Median price',exact:true}).click();
 await expect(page.getByTestId('recent-reading-value')).toHaveText(fmtMoneyShort(stats.median_sold));
 await expect(page.getByText(/softening|improving/)).toHaveCount(0);
 const annualResponse=page.waitForResponse(r=>{const u=new URL(r.url());return u.pathname==='/api/properties/suburb-stats'&&u.searchParams.get('suburb')==='Mount Eden'&&u.searchParams.get('analysis_window')==='year';});
 await page.getByLabel('Sales period',{exact:true}).selectOption('');
 const annual=await (await annualResponse).json();
 await expect(total).toContainText(String(annual.sold_count));
 await expect(total).toContainText(fmtMoneyShort(annual.median_sold));
 await expect(page.getByTestId('recent-reading-value')).toHaveCount(0);
 const allMap=page.waitForResponse(r=>{const u=new URL(r.url());return u.pathname==='/api/properties/map'&&u.searchParams.get('dataset')==='sold'&&u.searchParams.get('sold_months')==='0';});
 await page.getByTitle('Every sale on record').click();
 expect((await allMap).status()).toBe(200);
});
