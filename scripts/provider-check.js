const assert = require('node:assert/strict');
const sharp = require('sharp');
const { createCanvas } = require('canvas');

module.exports = async function providerCheck(request, token, contactId, upload) {
  const image = await sharp({
    create: { width: 640, height: 360, channels: 3, background: '#355447' }
  }).png().toBuffer();

  const preview = await upload('/upload/projects/image', 'image', image, 'image/png', 'mock-homepage.png', token);
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  assert.match(preview.body.url, /^https:\/\/assets\.example\.test\/portfolio\/projects\//);
  const document = await upload('/upload/projects/file', 'file', image, 'image/png', 'mock-attachment.png', token);
  assert.equal(document.status, 200, JSON.stringify(document.body));
  assert.equal((await request('/upload/file/' + encodeURIComponent(document.body.publicId), 'DELETE', undefined, token)).status, 200);
  const unsupported = await upload('/upload/projects/image', 'image', Buffer.from('plain text'), 'text/plain', 'mock.txt', token);
  assert.ok(unsupported.status >= 400);

  const canvas = createCanvas(600, 300, 'pdf');
  const context = canvas.getContext('2d');
  context.textDrawingMode = 'glyph';
  context.font = '20px Sans';
  context.fillText('Certificate of Completion', 20, 50);
  context.fillText('Modern Web Development', 20, 90);
  const pdf = canvas.toBuffer('application/pdf');
  const extraction = await require('../utils/PDFService').extractTextFromPDF(pdf);
  assert.equal(extraction.metadata.pages, 1);
  assert.match(extraction.text, /Modern Web Development/);

  const pdfPreview = await upload('/admin/certifications/extract-details', 'file', pdf, 'application/pdf',
    'Google_ModernWebDevelopment_2026.pdf', token);
  assert.equal(pdfPreview.status, 200, JSON.stringify(pdfPreview.body));
  assert.match(pdfPreview.body.extractedData.previewImageUrl, /^https:\/\/assets\.example\.test\//);
  assert.match(pdfPreview.body.extractedData.certificateFile.originalUrl, /^https:\/\/assets\.example\.test\//);

  const record = await request('/admin/certifications', 'POST', {
    title: 'Fixture PDF Certificate', issuer: 'Fixture Academy', issueDate: '2026-06-01',
    certificateFile: { originalUrl: `data:application/pdf;base64,${pdf.toString('base64')}` },
    status: 'draft', visibility: 'private'
  }, token);
  assert.equal(record.status, 201, JSON.stringify(record.body));
  const regenerated = await request(`/admin/certifications/${record.body.certification._id}/generate-image`, 'POST', {}, token);
  assert.equal(regenerated.status, 200, JSON.stringify(regenerated.body));
  assert.match(regenerated.body.imageUrl, /^https:\/\/assets\.example\.test\//);
  const credential = { credentialId: 'fixture-credential-1' };
  const update = `/admin/certifications/${record.body.certification._id}`;
  assert.equal((await request(update, 'PUT', credential, token)).status, 200);
  const duplicate = await request('/admin/certifications', 'POST', {
    ...credential, title: 'Duplicate Certificate', issuer: 'Fixture Academy', issueDate: '2026-06-01'
  }, token);
  assert.equal(duplicate.status, 409);
  assert.equal((await request(update, 'PUT', { credentialId: '' }, token)).status, 200);

  const resume = await upload('/resumes/upload', 'file', pdf, 'application/pdf', 'mock-resume.pdf', token, {
    title: 'Integration resume', type: 'resume', tags: '["fixture"]'
  });
  assert.equal(resume.status, 201, JSON.stringify(resume.body));
  assert.deepEqual(resume.body.resume.tags, ['fixture']);
  assert.equal((await request('/resumes/' + resume.body.resume._id, 'DELETE', undefined, token)).status, 200);

  const certificate = await upload('/admin/certifications/extract-details', 'file', image, 'image/png',
    'Google_ModernWebDevelopment_2026.png', token);
  assert.equal(certificate.status, 200, JSON.stringify(certificate.body));
  assert.match(certificate.body.extractedData.title, /Modern Web Development/i);
  assert.equal(certificate.body.extractedData.issuer, 'Google');
  assert.match(certificate.body.extractedData.previewImageUrl, /^https:\/\/assets\.example\.test\//);

  const config = await request('/contact/email-config-status', 'GET', undefined, token);
  assert.equal(config.body.canSendEmail, true);
  const reply = await request(`/contact/${contactId}/reply`, 'PUT', { replyMessage: 'Thanks for your test message.' }, token);
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  const thread = await request(`/contact/${contactId}/thread`, 'GET', undefined, token);
  assert.equal(thread.body.thread.at(-1).status, 'sent');
  const failed = await request('/contact/compose', 'POST', {
    to: 'unavailable@example.test', subject: 'Mock failure', message: 'Test provider rejection.'
  }, token);
  assert.equal(failed.status, 500);
  const sent = await request('/contact/sent', 'GET', undefined, token);
  assert.equal(sent.body.stats.sent, 1);
  assert.equal(sent.body.stats.failed, 1);

  const importInbox = () => request('/contact/import-emails', 'POST', { fullSync: true }, token);
  assert.equal((await importInbox()).body.imported, 1);
  assert.equal((await importInbox()).body.imported, 0);
  const inbox = await request('/contact?search=Mock%20mailbox', 'GET', undefined, token);
  assert.equal(inbox.body.contacts[0].email, 'mock-sender@example.test');

  const profile = await request('/github/profile/portfolio-fixture');
  const repos = await request('/github/repos/portfolio-fixture');
  const calendar = await request('/github/contributionCalendar/portfolio-fixture');
  assert.equal(profile.body.profile.login, 'portfolio-fixture');
  assert.equal(repos.body.repositories[0].name, 'demo-project');
  assert.equal(calendar.body.calendar.weeks[0].days[0].count, 3);
  console.log('Passed with mock providers: uploads and deletion, SMTP success and rejection, IMAP import and deduplication, GitHub profile and calendar, PDF text, and certificate OCR and image preview.');
};
