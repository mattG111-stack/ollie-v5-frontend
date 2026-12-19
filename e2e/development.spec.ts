import {test,expect} from '@playwright/test';
import {CUSTOMER,signIn,firstListingId} from './helpers';

test('development is user-triggered, saved and reopened without another purchase',async({page})=>{
  let purchases=0,saved=false;
  const payload={status:'completed',available:true,saved_at:'2026-12-19T08:00:00Z',parcel_id:'fixture-parcel',notice:'Preliminary planning aid only. Not for excavation. Lodge beforeUdig.co.nz before digging.',result:{
    parcel:{found:true,linz_id:'fixture-parcel',appellation:'Fixture parcel'},
    council:{name:'Fixture Council',pipe_feed_available:true},
    subdivision_summary:{has_pipe_crossing_parcel:true,crossing_pipe_count:1},
    pipes_crossing_parcel:[{network:'wastewater',diameter_mm:150,material:'Clay',install_date:'1978'}],
    attribution:[{name:'Fixture Council',licence:'CC BY 4.0'}],
    geojson:{type:'FeatureCollection',features:[{type:'Feature',properties:{kind:'parcel'},geometry:{type:'Polygon',coordinates:[[[174.77,-36.87],[174.771,-36.87],[174.771,-36.869],[174.77,-36.869],[174.77,-36.87]]]}},{type:'Feature',properties:{network:'wastewater'},geometry:{type:'LineString',coordinates:[[174.77,-36.87],[174.771,-36.869]]}}]}}};
  await page.route('**/api/development/**',async route=>{
    if(route.request().method()==='POST'){purchases++;saved=true;}
    await route.fulfill({json:saved?payload:{status:'not_checked',available:true,result:null,notice:payload.notice}});
  });
  await signIn(page,CUSTOMER);
  const id=await firstListingId();
  await page.goto(`/property/${id}`);
  const panel=page.getByRole('region',{name:'Development checks'});
  const button=panel.getByRole('button',{name:'Check development',exact:true});
  await expect(button).toBeEnabled();
  expect(purchases).toBe(0);
  await button.click();
  await expect(panel).toContainText('Saved to this property');
  await expect(panel).toContainText('1 recorded pipe crossing');
  await expect(panel).toContainText('Fixture Council — CC BY 4.0');
  await expect(panel.getByRole('img',{name:'Satellite view with saved parcel and council infrastructure overlay'})).toBeVisible();
  expect(purchases).toBe(1);
  await panel.getByRole('button',{name:'Close development check'}).click();
  await panel.getByRole('button',{name:'View saved development check'}).click();
  expect(purchases).toBe(1);
  await page.reload();
  await panel.getByRole('button',{name:'View saved development check'}).click();
  await expect(panel).toContainText('1 recorded pipe crossing');
  expect(purchases).toBe(1);
});
