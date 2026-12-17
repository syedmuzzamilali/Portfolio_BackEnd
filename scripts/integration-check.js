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
    await Resume.create([{ title: 'Public resume', isActive: true }, { title: 'Private resume', isActive: false }]);
    await mongoose.disconnect();

    server = spawn(process.execPath, ['server.js'], {
      cwd: require('path').resolve(__dirname, '..'),
      env: { ...process.env, MONGODB_URI: uri, MONGODB_ATLAS_URI: uri, JWT_SECRET: 'local-integration-test-secret', PORT: '53127', CONTACT_DISABLE_EMAIL: 'true', EMAIL_USER: '', EMAIL_PASS: '', CRON_SECRET: '' },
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
    const credentials = { email: 'tester@example.test', password: 'test-password-123' };
    assert.equal((await request('/auth/login', 'POST', { ...credentials, password: 'wrong' })).status, 401);
    const login = await request('/auth/login', 'POST', credentials);
    assert.equal(login.status, 200);
    const token = login.body.token;
    assert.ok(token);
    const profile = await request('/auth/profile', 'GET', undefined, token);
    assert.equal(profile.status, 200);
    assert.equal(profile.body.user.email, credentials.email);
    assert.equal(profile.body.user.password, undefined);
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
    const created = await request('/projects', 'POST', { title: 'Test project', description: 'Test description', githubUrls: ['https://github.com/example/repo'], liveUrls: ['https://example.com'], featuredTechnologies: ['Node.js'] }, token);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.project._id;
    const updated = await request(`/projects/${id}`, 'PUT', { title: 'Updated project', liveUrls: ['https://example.org'] }, token);
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    const publicProject = await request(`/projects/${id}`);
    assert.equal(publicProject.status, 200);
    assert.equal(publicProject.body.project.title, 'Updated project');
    assert.deepEqual(publicProject.body.project.liveUrls, ['https://example.org']);
    assert.equal((await request('/projects')).status, 200);
    assert.equal((await request('/settings')).status, 200);
    assert.equal((await request('/resumes')).status, 200);
    const publicResumes = await request('/resumes?isActive=false');
    assert.deepEqual(publicResumes.body.resumes.map(item => item.title), ['Public resume']);
    assert.equal((await request('/resumes/admin/all')).status, 401);
    assert.equal((await request('/resumes/admin/all', 'GET', undefined, token)).body.resumes.length, 2);
    assert.equal((await request('/institutes')).status, 200);
    assert.equal((await request('/categories')).status, 200);
    const contact = await request('/contact', 'POST', { name: 'Test visitor', email: 'visitor@example.test', message: 'This is a test message.' });
    assert.equal(contact.status, 201, JSON.stringify(contact.body));
    const inbox = await request('/contact', 'GET', undefined, token);
    assert.equal(inbox.status, 200);
    assert.ok(inbox.body.contacts.some(item => item.email === 'visitor@example.test'));
    assert.equal(inbox.body.contacts.find(item => item.email === 'visitor@example.test').subject, 'Portfolio inquiry');
    assert.equal((await request('/contact', 'POST', { name: 'Test visitor', email: 'invalid', message: 'short' })).status, 400);
    assert.equal((await request('/contact')).status, 401);
    const path = require('path');
    const frontendRoot = path.resolve(__dirname, '../../Portfolio_FrontEnd');
    const { createServer } = require(path.join(frontendRoot, 'node_modules/vite'));
    process.env.VITE_API_BASE_URL = 'http://127.0.0.1:53127';
    frontend = await createServer({ root: frontendRoot, logLevel: 'silent', server: { host: '127.0.0.1', port: 53128, strictPort: true, hmr: false } });
    await frontend.listen();
    const viaFrontend = await fetch(`http://127.0.0.1:53128/api/v1/projects/${id}`);
    assert.equal(viaFrontend.status, 200);
    assert.equal((await viaFrontend.json()).project.title, 'Updated project');
    assert.equal((await request(`/projects/${id}`, 'PUT', { isActive: false }, token)).status, 200);
    assert.equal((await request(`/projects/${id}`)).status, 404);
    assert.equal((await request(`/projects/admin/${id}`)).status, 401);
    assert.equal((await request(`/projects/admin/${id}`, 'GET', undefined, token)).status, 200);
    assert.equal((await request(`/projects/${id}`, 'DELETE', undefined, token)).status, 200);
    assert.equal((await request(`/projects/${id}`)).status, 404);
    console.log('Passed: readiness, authentication, hero, about, education, experience, skills, certification visibility, project CRUD, contact inbox, and frontend proxy.');
  } finally {
    if (frontend) await frontend.close();
    if (server) server.kill();
    if (mongoose.connection.readyState) await mongoose.disconnect();
    if (database) await database.stop();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
