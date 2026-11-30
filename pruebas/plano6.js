/* Interfaz nueva: reparto de la pantalla, barra superior, una sola barra de herramientas, atajos, grosor fino, tema oscuro, galería con vista previa,
 * lista «Antes de publicar» y versión móvil */
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path'); const C = require('./common'); const SC = __dirname;
const ROOT = path.resolve(__dirname, '..');
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html'; fs.readFile(path.join(ROOT, p), (e, d) => { if (e) { r.writeHead(404); r.end(); } else { const t = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png' }[p.split('.').pop()] || 'application/octet-stream'; r.writeHead(200, { 'Content-Type': t }); r.end(d); } }); }).listen(8914);
const out = (...a) => console.log(...a); const errs = [];
const arranque = async (b, vw, vh, extra = {}) => {
  const ctx = await b.newContext({ viewport: { width: vw, height: vh }, acceptDownloads: true, ...extra }); const page = await ctx.newPage();
  page.on('pageerror', e => errs.push('pageerror: ' + e.message)); page.on('console', m => m.type() === 'error' && !/404/.test(m.text()) && errs.push('console: ' + m.text())); await C.mockNet(page);
  await page.goto('http://localhost:8914/index.html'); await page.waitForFunction(() => window.__plano && window.__plano.net.ready);
  await page.evaluate(([a, c]) => window.__plano.map.setView([a, c], 16.6), C.ll(2, 2)); await page.waitForTimeout(300); return page;
};
const clickLL = async (page, la, lo) => { const [x, y] = await page.evaluate(([la, lo]) => { const m = window.__plano.map, p = m.latLngToContainerPoint([la, lo]), r = m.getContainer().getBoundingClientRect(); return [r.left + p.x, r.top + p.y]; }, [la, lo]); await page.mouse.click(x, y); await page.waitForTimeout(150); };
const areaMapa = page => page.evaluate(() => { const m = document.getElementById('map').getBoundingClientRect(); return { w: Math.round(m.width), h: Math.round(m.height), pct: Math.round(m.width * m.height / (innerWidth * innerHeight) * 100) }; });
(async () => {
  const b = await chromium.launch();
  /* ───── Escritorio ───── */
  const page = await arranque(b, 1440, 900);
  const a0 = await areaMapa(page); out('1. mapa en escritorio:', JSON.stringify(a0), '(antes de la nueva interfaz: 74 %) → ok:', a0.pct >= 62);
  const pos = await page.evaluate(() => { const b = document.getElementById('btnPanel').getBoundingClientRect(), p = document.getElementById('side').getBoundingClientRect(); return { bordeDelPanel: Math.round(p.right), pestana: Math.round(b.left), centrada: Math.abs((b.top + b.height / 2) - innerHeight / 2) < 30 }; });
  await page.click('#btnPanel'); await page.waitForTimeout(300); const a1 = await areaMapa(page); out('   con el panel oculto:', JSON.stringify(a1), '| pestaña en el borde:', JSON.stringify(pos), '→ ok:', a1.pct > a0.pct && Math.abs(pos.bordeDelPanel - pos.pestana) <= 2 && pos.centrada);
  await page.click('[data-act=tab][data-t=nombres]'); const reabre = await page.evaluate(() => !document.getElementById('app').classList.contains('sinpanel')); out('   al pulsar una herramienta el panel se muestra solo:', reabre);
  await page.click('#btnPanel'); await page.click('#btnPanel'); await page.waitForTimeout(200);
  // barra superior
  await page.fill('#nombre', 'Cabalgata de Reyes'); await page.dispatchEvent('#nombre', 'input'); const g1 = await page.textContent('#txtGuardado'); await page.waitForTimeout(600); const g2 = await page.textContent('#txtGuardado');
  out('2. nombre →', await page.evaluate(() => window.__plano.S.p.nombre), '| chip:', g1, '→', g2, '| localidad:', await page.textContent('#chipLoc'));
  // una sola barra de herramientas: no hay barra flotante ni barra de estado, y la atribución de OpenStreetMap sigue visible
  const sin = await page.evaluate(() => ({ flotante: !!document.getElementById('herr'), estado: !!document.getElementById('status'), barraSuperior: !!document.getElementById('top'), atribucion: /OpenStreetMap/.test(document.querySelector('.leaflet-control-attribution').textContent), pestanas: [...document.querySelectorAll('#tabs button')].map(x => x.textContent.trim()) }));
  out('3. barras:', JSON.stringify(sin), '→ ok:', !sin.flotante && !sin.estado && !sin.barraSuperior && sin.atribucion && sin.pestanas.length === 6);
  // trazo con atajo T y grosor mínimo de 0,5
  await page.click('[data-act=tab][data-t=trazos]'); await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.keyboard.press('t'); const dib = await page.evaluate(() => !!window.__plano.S.dib); await clickLL(page, ...C.ll(1, 0)); await clickLL(page, ...C.ll(1, 4)); await page.click('[data-act=terminar]'); await page.waitForTimeout(400);
  const min = await page.evaluate(() => document.querySelector('[data-o=t][data-k=ancho]').min); await page.evaluate(() => { const i = document.querySelector('[data-o=t][data-k=ancho]'); i.value = '0.5'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await page.waitForTimeout(300);
  out('   atajo T activa el dibujo:', dib, '| trazos:', await page.evaluate(() => window.__plano.S.p.trazos.length), '| grosor mínimo del deslizador:', min, '| grosor aplicado:', await page.evaluate(() => window.__plano.S.p.trazos[0].ancho));
  await page.screenshot({ path: SC + '/155-trazo-fino.png' });
  // contorno de las flechas: proporcional al grosor y opcional
  const cont = await page.evaluate(() => { const c = document.querySelector('[data-o=fl][data-k=contorno]'); return !!c && c.checked; }); await page.evaluate(() => { const c = document.querySelector('[data-o=fl][data-k=contorno]'); c.click(); }); await page.waitForTimeout(300);
  out('   contorno de la flecha: opción presente y activa por defecto:', cont, '| tras apagarla:', await page.evaluate(() => window.__plano.S.p.trazos[0].flechas.contorno)); await page.screenshot({ path: SC + '/156-flecha-sin-contorno.png' });
  // atajos de teclado
  await page.mouse.click(5, 880); await page.keyboard.press('n'); const k0 = await page.evaluate(() => ({ tab: window.__plano.S.tab, col: window.__plano.S.colocar && window.__plano.S.colocar.k })); await page.keyboard.press('Escape');
  await page.keyboard.press('s'); const k1 = await page.evaluate(() => window.__plano.S.tab); await page.keyboard.press('e'); const k2 = await page.evaluate(() => window.__plano.S.tab);
  out('4. atajos: N →', JSON.stringify(k0), '| S →', k1, '| E →', k2, '| pestaña marcada en la barra azul:', await page.evaluate(() => [...document.querySelectorAll('#tabs button.on')].map(x => x.dataset.t)));
  // Mis planos: miniatura y búsqueda
  await page.click('[data-act=ir-planos]'); await page.click('[data-act=bib-guardar]'); await page.waitForTimeout(500);
  const m1 = await page.evaluate(() => { const i = document.querySelector('.tarj .mini img'); return i ? i.src.slice(0, 22) + '… (' + Math.round(i.src.length / 1024) + ' KB)' : null; });
  await page.fill('#filtroPlanos', 'zzz'); const f1 = await page.evaluate(() => document.querySelectorAll('.tarj').length); await page.fill('#filtroPlanos', 'cabalgata'); const f2 = await page.evaluate(() => document.querySelectorAll('.tarj').length);
  out('6. Mis planos: vista previa', m1, '| búsqueda «zzz» →', f1, '| «cabalgata» →', f2); await page.screenshot({ path: SC + '/150-planos.png' });
  // Antes de publicar
  await page.click('[data-act=ir-exportar]'); await page.waitForTimeout(300); const c1 = await page.evaluate(() => [...document.querySelectorAll('#chequeos .chk')].map(x => x.textContent.replace(/\s+/g, ' ').slice(0, 60)));
  await page.evaluate(() => window.__plano.map.setView([40.2, -5.7], 15)); await page.waitForTimeout(500); const c2 = await page.evaluate(() => [...document.querySelectorAll('#chequeos .chk')].map(x => x.textContent.replace(/\s+/g, ' ').slice(0, 50)).filter(x => /fuera/.test(x)));
  out('7. Antes de publicar:', c1.length, 'comprobaciones; con el mapa lejos →', JSON.stringify(c2)); await page.evaluate(() => window.__plano.map.setView([38.9565 + 0.0008 * 2, -5.8612], 16.6)); await page.waitForTimeout(300);
  await page.screenshot({ path: SC + '/151-exportar.png' });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=png]')]); out('   descarga PNG:', dl.suggestedFilename());
  // tema oscuro
  await page.click('#btnTema'); const t1 = await page.evaluate(() => document.documentElement.getAttribute('data-tema')); await page.screenshot({ path: SC + '/152-oscuro.png' });
  await page.reload(); await page.waitForFunction(() => window.__plano && window.__plano.net.ready); out('8. tema oscuro:', t1, '| tras recargar:', await page.evaluate(() => document.documentElement.getAttribute('data-tema')));
  await page.click('#btnTema');
  /* ───── Móvil ───── */
  const mov = await arranque(b, 390, 844, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const am = await areaMapa(mov); const rail = await mov.evaluate(() => { const r = document.getElementById('rail').getBoundingClientRect(); return { y: Math.round(r.top), h: Math.round(r.height), w: Math.round(r.width) }; });
  const botones = await mov.evaluate(() => ['btnUndo', 'btnRedo', 'btnTema'].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }));
  const tabsOk = await mov.evaluate(() => [...document.querySelectorAll('#tabs button')].every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }));
  out('9. móvil: pestaña del panel oculta:', await mov.evaluate(() => getComputedStyle(document.getElementById('btnPanel')).display === 'none'), '| deshacer, rehacer y tema a la vista:', JSON.stringify(botones), '| las 6 pestañas caben:', tabsOk, '|', '| barra de herramientas abajo:', JSON.stringify(rail), '| desborda en horizontal:', await mov.evaluate(() => document.documentElement.scrollWidth > innerWidth));
  await mov.evaluate(() => document.querySelector('[data-act=tab][data-t=trazos]').click()); await mov.click('[data-act=nuevo]'); await clickLL(mov, ...C.ll(1, 0)); await clickLL(mov, ...C.ll(1, 4)); await mov.click('[data-act=terminar]'); await mov.waitForTimeout(400);
  out('   dibujar un trazo en móvil → trazos:', await mov.evaluate(() => window.__plano.S.p.trazos.length)); await mov.screenshot({ path: SC + '/153-movil.png' });
  await mov.click('[data-act=tab][data-t=senales]'); await mov.waitForTimeout(200); await mov.screenshot({ path: SC + '/154-movil-senales.png' });
  out('ERRORES:', JSON.stringify(errs)); await b.close(); srv.close();
})();
