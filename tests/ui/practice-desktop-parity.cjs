'use strict';
// Compare against the source/CSS backup taken before responsive work began.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const {PNG} = require('pngjs');
const launchChromium = require('./chromium.cjs');
const output = path.resolve('.local/practice-responsive/desktop-parity');

(async()=>{
  await fs.mkdir(output,{recursive:true});
  const [originalCss,currentCss]=await Promise.all([fs.readFile('.local/practice-responsive/app.before.css','utf8'),fs.readFile('src/styles/app.css','utf8')]);
  const normalize=value=>value.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').trimEnd();
  assert.equal(normalize(currentCss.split('/* Practice rooms:')[0]),normalize(originalCss),'all pre-existing CSS must remain unchanged');
  const browser=await launchChromium();
  const results=[];
  const screens=[['thptqg','room'],['hsa','room'],['tsa','room'],['hsa','wait'],['hsa','combo'],['thptqg','result'],['hsa','result'],['tsa','result'],['hsa','summary'],['thptqg','lobby'],['hsa','lobby'],['tsa','lobby']].filter(item=>!process.env.MC_PARITY_SCREEN||item.join(':')===process.env.MC_PARITY_SCREEN);
  try {
    for(const width of (process.env.MC_PARITY_WIDTHS||'1280,1440,1920').split(',').map(Number))for(const [type,screen] of screens){
      const images=[];
      const layouts=[];
      for(const baseline of [true,false]){
        const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
        await page.clock.install({time:new Date('2026-11-12T01:00:00Z')});
        await page.clock.pauseAt(new Date('2026-11-12T01:00:00Z'));
        await page.goto(`http://127.0.0.1:5182/?type=${type}&screen=${screen}${baseline?'&baseline=1':''}`);
        await page.evaluate(()=>document.fonts.ready);
        assert.ok(await page.evaluate(()=>document.fonts.check('16px Inter')),'use the website font, not a fallback');
        await page.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode().catch(()=>{}))));
        await page.clock.runFor(50);
        assert.equal(await page.locator('.mc-device-experience-notice').count(),0,'desktop must have no device notice');
        layouts.push(await page.evaluate(()=>{
          const selectors=['.mc-room-header','.mc-tsa-header','.mc-hsa-9s-topbar','.mc-thptqg-layout','.mc-thptqg-sidebar','.mc-tsa-body-layout','.mc-tsa-center-workspace','.mc-tsa-passage-pane','.mc-tsa-question-pane','.mc-tsa-sidebar','.mc-option-row','.mc-hsa-passage-cluster','.mc-result-2col-layout','.mc-result-left-col','.mc-result-right-col','.session-grid-card','.session-grid-cta-btn'];
          return selectors.flatMap(selector=>[...document.querySelectorAll(selector)].map(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {selector,x:r.x,y:r.y,width:r.width,height:r.height,font:s.font,fontFamily:s.fontFamily,color:s.color,background:s.background,padding:s.padding,border:s.border,borderRadius:s.borderRadius,display:s.display,flexDirection:s.flexDirection,gap:s.gap,gridTemplateColumns:s.gridTemplateColumns};}));
        }));
        const file=path.join(output,`${type}-${screen}-${width}-${baseline?'original':'current'}.png`);
        const bytes=await page.screenshot({path:file,animations:'disabled'});
        images.push(PNG.sync.read(bytes).data);
        await page.close();
      }
      assert.equal(images[0].length,images[1].length);
      assert.deepEqual(layouts[1],layouts[0],`${type}/${screen}/${width}: desktop geometry and styles must match`);
      let changedPixels=0;
      let materiallyChangedPixels=0;
      for(let i=0;i<images[0].length;i+=4){
        const delta=Math.max(...[0,1,2,3].map(c=>Math.abs(images[0][i+c]-images[1][i+c])));
        if(delta)changedPixels++;
        // Chromium image resampling can round a color channel by 1/255.
        if(delta>1)materiallyChangedPixels++;
      }
      results.push({width,type,screen,changedPixels,materiallyChangedPixels,layoutMatches:true});
      await fs.writeFile(path.join(output,'results.json'),JSON.stringify(results,null,2));
      assert.equal(materiallyChangedPixels,0,`${type}/${screen}/${width}: desktop must match the original screenshot (1/255 raster rounding only)`);
    }
    console.log(`PASS: ${results.length} desktop screenshots, geometry and styles match the original; unchanged pre-existing CSS (only 1/255 raster rounding tolerated).`);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
