import {test,expect} from '@playwright/test';
import {ADMIN,CUSTOMER,signIn} from './helpers';
test('explicit map deep link updates an existing list view',async({page})=>{
  await signIn(page,CUSTOMER);
  await page.goto('/properties?view=list');
  await expect(page.getByRole('button',{name:'Map',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'◉ Open on map',exact:true}).click();
  await expect(page.getByRole('button',{name:'Zoom in',exact:true})).toBeVisible();
});
test('activity tracking keeps authentication on page exit',async({page})=>{
  await signIn(page,CUSTOMER);
  await page.goto('/properties');
  await expect(page.getByRole('button',{name:'Map',exact:true})).toBeVisible();
  const result=page.waitForResponse(r=>r.url().includes('/api/activity/page')&&r.request().method()==='POST');
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  expect((await result).status()).toBe(204);
});

for (const format of ['csv','xlsx']) {
 test(`admin ${format} export retains private preview scope`,async({page})=>{
  await signIn(page,ADMIN);
  await page.evaluate(()=>sessionStorage.setItem('apex_preview','1'));
  await page.route(`**/api/properties/export.${format}*`,async route=>{
   const request=route.request();
   expect(new URL(request.url()).searchParams.get('preview')).toBe('1');
   expect(request.headers()['authorization']).toMatch(/^Bearer /);
   await route.fulfill({status:200,contentType:'application/octet-stream',body:'isolated export scope fixture'});
  });
  await page.goto('/properties');
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:format==='csv'?'⤓ Export all to CSV':'⤓ Live data + checks (Excel)',exact:true}).click();
  expect((await download).suggestedFilename()).toContain(`.${format}`);
 });
}
