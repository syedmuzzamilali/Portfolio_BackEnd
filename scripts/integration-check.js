// Runs against an isolated, temporary MongoDB instance and sends no email.
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const { spawn } = require('child_process');
const assert = require('assert/strict');

async function run() {
  let database;
  let server;
  let frontend;
  try {
    database = await MongoMemoryServer.create();
    const uri = database.getUri('portfolio_test');
    await mongoose.connect(uri);
    const User = require('../models/User');
    await User.create({ username: 'tester', email: 'tester@example.test', password: 'test-password-123', role: 'admin', isActive: true });
    const Resume = require('../models/Resume');
    const [publicResume, privateResume] = await Resume.create([
      { title: 'Public resume', isActive: true, uploadedBy: (await User.findOne())._id, url: 'https://example.com/resume.pdf' },
      { title: 'Private resume', isActive: false }
    ]);
    await mongoose.disconnect();

    server = spawn(process.execPath, ['--require', './scripts/mock-providers.js', 'server.js'], {
      cwd: require('path').resolve(__dirname, '..'),
      env: { ...process.env, MONGODB_URI: uri, MONGODB_ATLAS_URI: uri, JWT_SECRET: 'temporary-portfolio-integration-test-secret', PORT: '53127', FRONTEND_URL: 'http://127.0.0.1:53128', CONTACT_DISABLE_EMAIL: 'false', EMAIL_USER: 'portfolio-test@example.test', EMAIL_PASS: 'mock-only',
        GITHUB_TOKEN: 'mock-only', CLOUDINARY_CLOUD_NAME: 'mock-cloud', CLOUDINARY_API_KEY: 'mock-only',
        CLOUDINARY_API_SECRET: 'mock-only', CRON_SECRET: '' },
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
    });
    let logs = '';
    server.stdout.on('data', chunk => { logs += chunk.toString(); });
    server.stderr.on('data', chunk => { logs += chunk.toString(); });
    const base = 'http://127.0.0.1:53127/api/v1';
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (server.exitCode !== null) throw new Error(`Server exited: ${logs}`);
      try { ready = (await fetch(`${base}/ready`)).ok; } catch (_) { /* starting */ }
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    assert.ok(ready, `Server did not become ready: ${logs}`);
    async function request(path, method = 'GET', body, token) {
      const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: response.status, body: await response.json() };
    }
    async function upload(path, field, buffer, mime, filename, token, fields = {}) {
      const form = new FormData();
      form.append(field, new Blob([buffer], { type: mime }), filename);
      for (const [key, value] of Object.entries(fields)) form.append(key, value);
      const response = await fetch(base + path, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form
      });
      return { status: response.status, body: await response.json() };
    }
    const credentials = { email: 'tester@example.test', password: 'test-password-123' };
    const logins = await Promise.all(Array.from({ length: 5 }, () => request('/auth/login', 'POST', credentials)));
    for (const login of logins) assert.equal(login.status, 200, JSON.stringify(login.body));
    const tokens = logins.map(login => login.body.token);
    assert.equal(new Set(tokens).size, 5);
    for (const profile of await Promise.all(tokens.map(token => request('/auth/profile', 'GET', undefined, token)))) {
      assert.equal(profile.body.user.email, credentials.email);
      assert.equal(profile.body.user.authVersion, undefined);
    }
    assert.equal((await request('/auth/login', 'POST', { ...credentials, password: 'wrong' })).status, 401);
    const [token, logoutToken, ...otherTokens] = tokens;
    assert.ok(token);
    const profile = await request('/auth/profile', 'GET', undefined, token);
    assert.equal(profile.status, 200);
    assert.equal(profile.body.user.email, credentials.email);
    assert.equal(profile.body.user.password, undefined);
    const logout = await fetch(base + '/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${logoutToken}` } });
    assert.equal(logout.status, 204);
    assert.equal((await request('/auth/profile', 'GET', undefined, logoutToken)).status, 401);
    assert.equal((await request('/settings', 'GET', undefined, logoutToken)).body.settings.notifications, undefined);
    for (const activeToken of [token, ...otherTokens]) {
      assert.equal((await request('/auth/profile', 'GET', undefined, activeToken)).status, 200);
    }
    assert.equal((await request('/auth/register', 'POST', { username: 'intruder', email: 'intruder@example.test', password: 'password123' })).status, 401);
    assert.equal((await request('/auth/change-password', 'PUT', { currentPassword: 'wrong', newPassword: 'new-password-123' }, token)).status, 400);
    const hero = await request('/hero', 'POST', { name: 'Test User', role: 'Developer', tagline: 'Building applications' }, token);
    assert.equal(hero.status, 200, JSON.stringify(hero.body));
    const publicHero = await request('/hero');
    assert.equal(publicHero.status, 200, JSON.stringify(publicHero.body));
    assert.equal(publicHero.body.hero.name, 'Test User');
    const about = await request('/about', 'POST', { summary: 'Test summary', professionalBackground: 'Test background' }, token);
    assert.equal(about.status, 200, JSON.stringify(about.body));
    assert.equal((await request('/about')).body.about.summary, 'Test summary');
    const education = await request('/education', 'POST', { institution: 'Test Institute', degree: 'Computer Science', isActive: true }, token);
    assert.equal(education.status, 201, JSON.stringify(education.body));
    assert.ok((await request('/education')).body.education.some(item => item._id === education.body.education._id));
    const experience = await request('/experience', 'POST', { title: 'Developer', company: 'Test Company', isActive: true }, token);
    assert.equal(experience.status, 201, JSON.stringify(experience.body));
    assert.ok((await request('/experience')).body.experience.some(item => item._id === experience.body.experience._id));
    const skill = await request('/skills', 'POST', { name: 'Test skill', category: 'Other', proficiency: 'Advanced' }, token);
    assert.equal(skill.status, 201, JSON.stringify(skill.body));
    assert.ok((await request('/skills')).body.skills.some(item => item._id === skill.body.skill._id));
    const invalidSkill = await request('/skills', 'POST', { name: '', category: 'Other', proficiency: 'Advanced' }, token);
    assert.equal(invalidSkill.status, 400);
    const certificate = await request('/admin/certifications', 'POST', { title: 'Test Certificate', issuer: 'Test Issuer', issueDate: '2024-01-01', status: 'draft', visibility: 'private' }, token);
    assert.equal(certificate.status, 201, JSON.stringify(certificate.body));
    const adminCertificates = await request('/admin/certifications/admin/all', 'GET', undefined, token);
    assert.equal(adminCertificates.status, 200, JSON.stringify(adminCertificates.body));
    assert.ok(adminCertificates.body.certifications.some(item => item.title === 'Test Certificate'));
    const certificateId = adminCertificates.body.certifications.find(item => item.title === 'Test Certificate')._id;
    const adminCertificate = await request(`/admin/certifications/admin/${certificateId}`, 'GET', undefined, token);
    assert.equal(adminCertificate.status, 200, JSON.stringify(adminCertificate.body));
    assert.ok(!(await request('/certifications')).body.certifications.some(item => item.title === 'Test Certificate'));
    assert.equal((await request('/projects', 'POST', { title: 'Denied', description: 'Denied' })).status, 401);
    const created = await request('/projects', 'POST', { title: 'Test project', description: 'Test description', githubUrls: ['https://github.com/example/repo'], liveUrls: ['https://example.com'], featuredTechnologies: ['Node.js'], startDate: '2025-04-01', startPrecision: 'month', startLabel: 'Apr 2025' }, token);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.project._id;
    assert.equal(created.body.project.startLabel, 'Apr 2025');
    const updated = await request(`/projects/${id}`, 'PUT', {
      title: 'Updated project', liveUrls: ['https://example.org'], endDate: '2025-06-01',
      expectedUpdatedAt: created.body.project.updatedAt
    }, token);
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    assert.match(updated.body.project.endDate, /^2025-06-01/);
    const staleEdit = await request(`/projects/${id}`, 'PUT', {
      title: 'Stale edit', expectedUpdatedAt: created.body.project.updatedAt
    }, otherTokens[0]);
    assert.equal(staleEdit.status, 409);
    const report = await request(`/projects/${id}/reports`, 'POST', {
      title: 'Hidden report', type: 'link', link: { url: 'https://example.org/report' }, visible: false
    }, token);
    assert.equal(report.status, 201);
    assert.equal((await request(`/projects/admin/${id}`, 'GET', undefined, token)).body.project.reports.length, 1);
    const publicProject = await request(`/projects/${id}`);
    assert.equal(publicProject.status, 200);
    assert.equal(publicProject.body.project.title, 'Updated project');
    assert.deepEqual(publicProject.body.project.liveUrls, ['https://example.org']);
    assert.equal(publicProject.body.project.reports.length, 0);
    assert.equal((await request('/projects')).status, 200);
    assert.equal((await request('/settings')).status, 200);
    assert.equal((await request('/resumes')).status, 200);
    const publicResumes = await request('/resumes?isActive=false');
    assert.deepEqual(publicResumes.body.resumes.map(item => item.title), ['Public resume']);
    assert.equal(publicResumes.body.resumes[0].uploadedBy, undefined);
    assert.equal((await request(`/resumes/${privateResume._id}`)).status, 404);
    const download = await fetch(base + `/resumes/${publicResume._id}/download`, { redirect: 'manual' });
    assert.equal(download.status, 302);
    assert.equal(download.headers.get('location'), 'https://example.com/resume.pdf');
    assert.equal((await request(`/resumes/${publicResume._id}`)).body.resume.downloadCount, 1);
    assert.equal((await request(`/resumes/${publicResume._id}`, 'PUT', { title: 'Updated resume' }, token)).body.resume.title, 'Updated resume');
    assert.equal((await request('/resumes/admin/all')).status, 401);
    assert.equal((await request('/resumes/admin/all', 'GET', undefined, token)).body.resumes.length, 2);
    assert.equal((await request('/institutes')).status, 200);
    assert.equal((await request('/admin/overview')).status, 401);
    const overview = await request('/admin/overview', 'GET', undefined, token);
    assert.equal(overview.status, 200);
    assert.equal(overview.body.projects, 1);
    assert.equal(overview.body.skills, 1);
    assert.equal(overview.body.certifications, 1);
    assert.equal((await request('/settings', 'POST', { notifications: { projectUpdates: true } }, token)).status, 200);
    const updatedSettings = await request('/settings', 'POST', { site: { title: 'Test portfolio' } }, otherTokens[0]);
    assert.equal(updatedSettings.body.settings.notifications.projectUpdates, true);
    assert.equal((await request('/categories')).status, 200);
    const contact = await request('/contact', 'POST', { name: 'Test visitor', email: 'visitor@example.test', message: 'This is a test message.' });
    assert.equal(contact.status, 201, JSON.stringify(contact.body));
    const inbox = await request('/contact', 'GET', undefined, token);
    assert.equal(inbox.status, 200);
    assert.ok(inbox.body.contacts.some(item => item.email === 'visitor@example.test'));
    assert.equal(inbox.body.contacts.find(item => item.email === 'visitor@example.test').subject, 'Portfolio inquiry');
    assert.equal((await request('/contact', 'POST', { name: 'Test visitor', email: 'invalid', message: 'short' })).status, 400);
    assert.equal((await request('/contact')).status, 401);
    const inboxOverview = await request('/admin/overview', 'GET', undefined, token);
    assert.equal(inboxOverview.body.unread, 1);
    assert.equal(inboxOverview.body.recent[0].subject, 'Portfolio inquiry');
    assert.equal((await request('/contact?search=inquiry&limit=1', 'GET', undefined, token)).body.pagination.total, 1);
    assert.equal((await request('/contact?search=.%2A', 'GET', undefined, token)).body.pagination.total, 0);
    await require('./provider-check')(request, token, inbox.body.contacts.find(item => item.email === 'visitor@example.test')._id, upload);

    assert.equal((await request('/education/' + education.body.education._id, 'PUT', { isActive: false }, token)).status, 200);
    assert.equal((await request('/education')).body.education.length, 0);
    assert.equal((await request('/education/admin/all', 'GET', undefined, token)).body.education.length, 1);
    assert.equal((await request('/resumes/upload', 'POST', {}, token)).status, 400);
    assert.equal((await request('/projects/' + id + '/refresh-screenshot', 'POST', {}, token)).status, 410);
    assert.equal((await request('/projects/invalid-id')).status, 404);
    const path = require('path');
    const frontendRoot = path.resolve(__dirname, '../../Portfolio_FrontEnd');
    const { createServer } = require(path.join(frontendRoot, 'node_modules/vite'));
    process.env.API_PROXY_TARGET = 'http://127.0.0.1:53127';
    process.chdir(frontendRoot);
    frontend = await createServer({ root: frontendRoot, logLevel: 'silent', optimizeDeps: { disabled: true }, server: { host: '127.0.0.1', port: 53128, strictPort: true, hmr: false } });
    await frontend.listen();
    const viaFrontend = await fetch(`http://127.0.0.1:53128/api/v1/projects/${id}`);
    assert.equal(viaFrontend.status, 200);
    assert.equal((await viaFrontend.json()).project.title, 'Updated project');
    assert.equal((await request(`/projects/${id}`, 'PUT', { isActive: false }, token)).status, 200);
    assert.equal((await request(`/projects/${id}`)).status, 404);
    assert.equal((await request(`/projects/admin/${id}`)).status, 401);
    assert.equal((await request(`/projects/admin/${id}`, 'GET', undefined, token)).status, 200);
    assert.equal((await request('/projects/admin/all', 'GET', undefined, token)).body.projects.length, 1);
    if (process.env.PORTFOLIO_TEST_BROWSER === 'true') {
      await frontend.close();
      frontend = null;
      const build = spawn(process.execPath, [path.join(frontendRoot, 'node_modules/vite/bin/vite.js'), 'build'], {
        cwd: frontendRoot, stdio: ['ignore', 'ignore', 'inherit']
      });
      await new Promise((resolve, reject) => {
        build.once('error', reject);
        build.once('exit', code => code === 0 ? resolve() : reject(new Error(`Frontend build failed: ${code}`)));
      });
      const { preview } = require(path.join(frontendRoot, 'node_modules/vite'));
      frontend = await preview({ root: frontendRoot, logLevel: 'silent', preview: { host: '127.0.0.1', port: 53128, strictPort: true } });
      const screenshots = await Promise.all(['#26463c', '#d8a752'].map(async background => {
        const png = await require('sharp')({
          create: { width: 320, height: 180, channels: 3, background }
        }).png().toBuffer();
        return `data:image/png;base64,${png.toString('base64')}`;
      }));
      const previewProject = await request('/projects', 'POST', {
        title: 'Website preview fixture', description: 'Synthetic project for browser verification.',
        technologies: ['Test skill'], featuredTechnologies: ['Test skill'],
        liveUrls: ['https://project.example.test/'], screenshots: [...screenshots, '/missing-fixture-screenshot.png']
      }, token);
      assert.equal(previewProject.status, 201, JSON.stringify(previewProject.body));
      const linked = await request('/projects', 'POST', {
        title: 'Link-only fixture', description: 'A hosted project with no images.',
        liveUrls: ['https://project.example.test/', 'https://blocked.example.test/']
      }, token);
      assert.equal(linked.status, 201, JSON.stringify(linked.body));
      await require('./browser-check')('http://127.0.0.1:53128', credentials, previewProject.body.project._id, linked.body.project._id, screenshots[0]);
    }
    assert.equal((await request(`/projects/${id}`, 'DELETE', undefined, token)).status, 200);
    assert.equal((await request(`/projects/${id}`)).status, 404);
    const newPassword = 'new-password-123';
    assert.equal((await request('/auth/change-password', 'PUT', { currentPassword: credentials.password, newPassword }, token)).status, 200);
    for (const activeToken of [token, ...otherTokens]) {
      assert.equal((await request('/auth/profile', 'GET', undefined, activeToken)).status, 401);
    }
    assert.equal((await request('/auth/login', 'POST', credentials)).status, 401);
    assert.equal((await request('/auth/login', 'POST', { ...credentials, password: newPassword })).status, 200);
    console.log('Passed: five concurrent sessions, logout isolation, password-change revocation, content CRUD, visibility, overview, settings, contact inbox, and frontend proxy.');
  } finally {
    if (frontend?.close) await frontend.close();
    else if (frontend) await new Promise(resolve => frontend.httpServer.close(resolve));
    if (server) server.kill();
    if (mongoose.connection.readyState) await mongoose.disconnect();
    if (database) await database.stop();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
