const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

module.exports = async function checkBrowser(baseUrl, credentials, projectId, linkOnlyProjectId, portraitFixture) {
  const browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
    headless: true
  });
  const pageErrors = [];
  const apiErrors = [];

  try {
    const publicPage = await browser.newPage();
    publicPage.on('pageerror', error => pageErrors.push(error.message));
    await publicPage.setRequestInterception(true);
    publicPage.on('request', request => {
      const url = request.url();
      if (url === 'https://project.example.test/') {
        return request.respond({ contentType: 'text/html', body: '<script type="module" src="/app.js"></script>' });
      }
      if (url === 'https://project.example.test/app.js') {
        return request.respond({ contentType: 'text/javascript', body: "document.body.innerHTML = '<h1>Hosted project fixture</h1>';" });
      }
      if (url === 'https://blocked.example.test/') {
        return request.respond({ headers: { 'X-Frame-Options': 'DENY' }, contentType: 'text/html', body: '<h1>Blocked fixture</h1>' });
      }
      if (url === baseUrl + '/api/v1/hero') {
        return request.respond({ contentType: 'application/json', body: JSON.stringify({ hero: {
          name: 'Test User', role: 'Developer', tagline: 'Building applications', backgroundImage: portraitFixture
        } }) });
      }
      return url.startsWith(baseUrl) || url.startsWith('data:') ? request.continue() : request.abort();
    });
    await publicPage.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await publicPage.goto(baseUrl);
    await publicPage.waitForSelector('#home a[href="#projects"]');
    await publicPage.waitForSelector('#home img');
    assert.ok(await publicPage.evaluate(() => {
      const button = document.querySelector('#home a[href="#projects"]').getBoundingClientRect();
      const portrait = document.querySelector('#home img').getBoundingClientRect();
      return button.bottom <= window.innerHeight && button.bottom <= portrait.top && document.documentElement.scrollWidth <= window.innerWidth;
    }), 'The mobile hero action should be visible above the portrait');
    await publicPage.setViewport({ width: 1366, height: 900 });
    await publicPage.goto(baseUrl + '/#projects');
    await publicPage.waitForSelector('#projects');
    await publicPage.$eval('#projects', section => section.scrollIntoView());
    await publicPage.waitForSelector('#projects h2');
    assert.equal(await publicPage.$eval('#projects h2', heading => heading.textContent), 'Selected work');
    const card = await publicPage.waitForSelector('#projects button[aria-label="Preview Website preview fixture"]');
    assert.equal(await card.evaluate(button => button.closest('article').querySelector('[aria-label="Technologies"]').textContent), 'Test skill');
    await card.click();
    const gallery = '[aria-label="Website preview"]';
    const liveLink = `${gallery} a[href="https://project.example.test/"]`;
    await publicPage.waitForSelector(liveLink);
    assert.equal(await publicPage.$eval(liveLink, link => link.target), '_blank');
    await publicPage.waitForFunction(selector => document.querySelector(`${selector} img[alt$="screenshot 1"]`)?.naturalWidth === 320, {}, gallery);
    await publicPage.click(`${gallery} button[aria-label="Show screenshot 2"]`);
    await publicPage.waitForFunction(selector => document.querySelector(`${selector} img[alt$="screenshot 2"]`)?.naturalWidth === 320, {}, gallery);
    await publicPage.click(`${gallery} button[aria-label="Show screenshot 3"]`);
    await publicPage.waitForFunction(selector => document.querySelector(`${selector} [role="status"]`)?.textContent.includes('Screenshot unavailable'), {}, gallery);
    assert.ok(await publicPage.$(liveLink), 'The live link remains available if the screenshot cannot load');
    await publicPage.click(`${gallery} + a[href="/work/${projectId}"]`);
    await publicPage.waitForSelector(`main article ${liveLink}`);
    assert.match(publicPage.url(), new RegExp(`/work/${projectId}$`));
    await publicPage.goto(baseUrl + '/#projects');
    const liveCard = await publicPage.waitForSelector('#projects button[aria-label="Preview Link-only fixture"]');
    await liveCard.click();
    await publicPage.waitForSelector(`${gallery} iframe[src="https://project.example.test/"]`);
    await publicPage.goto(baseUrl + '/work/' + linkOnlyProjectId);
    await publicPage.waitForSelector(liveLink);
    assert.equal(await publicPage.$(`${gallery} iframe`), null, 'The hosted page should load only on request');
    await publicPage.click(`${gallery} button:nth-of-type(1)`);
    const frame = await publicPage.waitForFrame(candidate => candidate.url() === 'https://project.example.test/');
    await frame.waitForSelector('h1');
    assert.equal(await frame.$eval('h1', heading => heading.textContent), 'Hosted project fixture');
    assert.equal(await publicPage.$eval(`${gallery} iframe`, iframe => iframe.hasAttribute('credentialless') && !iframe.sandbox.contains('allow-top-navigation')), true);
    const blocked = publicPage.waitForResponse(response => response.url() === 'https://blocked.example.test/');
    await publicPage.click(`${gallery} div:nth-of-type(2) button`);
    assert.equal((await blocked).headers()['x-frame-options'], 'DENY');
    assert.equal(await publicPage.$eval(`${gallery} a[href="https://blocked.example.test/"]`, link => link.target), '_blank');
    await publicPage.click(`${gallery} div:nth-of-type(2) button`);
    assert.equal(await publicPage.$(`${gallery} iframe`), null);
    console.log('Passed in Chromium: compact mobile hero, screenshot gallery, live embedding, and direct link for blocked embeds.');

    const sessions = await Promise.all(Array.from({ length: 5 }, async () => {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      page.on('pageerror', error => pageErrors.push(error.message));
      page.on('response', response => {
        if (response.url().includes('/api/v1/') && response.status() >= 400) {
          const line = `${response.status()} ${new URL(response.url()).pathname}`;
          const limit = response.headers()['ratelimit-limit'];
          apiErrors.push(limit ? `${line} (limit ${limit})` : line);
        }
      });
      await page.setViewport({ width: 1440, height: 960 });
      await page.goto(baseUrl + '/admin');
      await page.waitForSelector('#email');
      await page.type('#email', credentials.email);
      await page.type('#password', credentials.password);
      await page.click('button[type="submit"]');
      await page.waitForSelector('nav[aria-label="Portfolio management"], form [role="alert"]');
      const signInError = await page.$eval('form', form => form.querySelector('[role="alert"]')?.textContent).catch(() => null);
      assert.equal(signInError ?? null, null, `Sign-in failed: ${signInError}; API responses: ${apiErrors.join(', ')}`);
      await page.waitForFunction(() => document.querySelector('main h1')?.textContent === 'Overview');
      await page.waitForFunction(() => !document.body.innerText.includes('Loading overview…'));
      assert.equal(await page.$('[role="alert"]'), null);
      return page;
    }));

    const [desktop, mobile] = sessions;
    await desktop.click('a[href="/admin?section=projects&new=1"]');
    await desktop.waitForSelector('#project-title');
    await desktop.waitForSelector('input[aria-label="Live website URL 1"]');
    assert.equal(await desktop.$eval('main details', details => details.open), false);
    assert.ok(await desktop.evaluate(() => document.body.innerText.includes('Hidden')));
    await desktop.$eval('main details summary', summary => summary.scrollIntoView({ block: 'center' }));
    await desktop.locator('main details summary').click();
    await desktop.waitForFunction(() => document.querySelector('main details')?.open);
    await desktop.click('nav a[href="/admin"]');
    await desktop.waitForSelector('main h1');
    const sections = {
      projects: 'Projects Management', education: 'Education Management',
      experience: 'Experience Management', skills: 'Skills Management',
      certifications: 'Certificates Management', resumes: 'Resume & CV Management',
      institutes: 'Institutes Management', hero: 'Hero Section', about: 'About Section',
      'social-contact': 'Social & Contact Information', contacts: 'Messages', settings: 'Settings'
    };
    for (const [section, title] of Object.entries(sections)) {
      await desktop.click(`nav a[href="/admin?section=${section}"]`);
      await desktop.waitForSelector(`nav a[href="/admin?section=${section}"][aria-current="page"]`);
      try {
        await desktop.waitForFunction(expected => {
          const main = document.querySelector('#workspace-content');
          const headings = [...(main?.querySelectorAll('h1,h2,h3') || [])];
          return headings.some(heading => heading.textContent.includes(expected)) ||
                 main?.textContent.includes('Something went wrong loading this section.');
        }, { timeout: 5000 }, title);
      } catch (error) {
        const current = await desktop.$eval('#workspace-content', main => main.innerText.slice(0, 400));
        throw new Error(`Could not load ${section}: ${current}; browser errors: ${pageErrors.join(', ')}; API errors: ${apiErrors.join(', ')}`, { cause: error });
      }
      const mainText = await desktop.$eval('#workspace-content', main => main.innerText);
      assert.ok(!mainText.includes('Something went wrong loading this section.'), `${section}: ${mainText}`);
    }

    await desktop.waitForSelector('input[name="title"]');
    await desktop.type('input[name="title"]', ' Updated');
    const [saved] = await Promise.all([
      desktop.waitForResponse(response => response.url().endsWith('/api/v1/admin/settings') && response.request().method() === 'POST'),
      desktop.click('form button[type="submit"]')
    ]);
    assert.equal(saved.status(), 200);
    assert.match((await saved.json()).settings.site.title, /Updated$/);
    console.log('Chromium opened all twelve management sections and saved settings.');

    await mobile.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await mobile.reload();
    await mobile.click('button[aria-label="Open navigation"]');
    await mobile.click('nav a[href="/admin?section=projects"]');
    await mobile.waitForFunction(() => document.querySelector('#workspace-content h2')?.textContent === 'Projects Management');
    assert.equal(await mobile.$eval('button[aria-label="Open navigation"]', button => button.getAttribute('aria-expanded')), 'false');
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

    await desktop.click('button[aria-label="Sign out of this session"]');
    await desktop.waitForSelector('#password');
    await Promise.all(sessions.slice(1).map(async page => {
      await page.goto(baseUrl + '/admin');
      await page.waitForFunction(() => document.querySelector('main h1')?.textContent === 'Overview');
      await page.waitForFunction(() => !document.body.innerText.includes('Loading overview…'));
      assert.equal(await page.$('[role="alert"]'), null);
    }));

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(apiErrors, []);
    console.log('Passed in Chromium: public home, five separate sign-ins, admin navigation, mobile layout, and sign-out isolation.');
  } finally {
    await browser.close();
  }
};
