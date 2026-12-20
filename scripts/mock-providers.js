// Loaded only by the disposable integration server. Unknown provider requests fail locally.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Writable } = require('node:stream');
const axios = require('axios');
const cloudinary = require('cloudinary').v2;
const nodemailer = require('nodemailer');
const imap = require('imap-simple');
const tesseract = require('tesseract.js');

const assets = new Map();
let nextAsset = 0;
function saveAsset(buffer, options) {
  assert.ok(buffer.length, 'Provider received an empty upload');
  const publicId = `${options.folder}/asset-${++nextAsset}`;
  assets.set(publicId, buffer);
  return { public_id: publicId, secure_url: `https://assets.example.test/${publicId}`, bytes: buffer.length };
}

cloudinary.uploader.upload = async (data, options) => {
  assert.match(data, /^data:[^;]+;base64,/);
  return saveAsset(Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'), options);
};
cloudinary.uploader.upload_stream = (options, callback) => {
  const chunks = [];
  return new Writable({
    write(chunk, encoding, done) { chunks.push(chunk); done(); },
    final(done) {
      try { callback(null, saveAsset(Buffer.concat(chunks), options)); }
      catch (error) { callback(error); }
      done();
    }
  });
};
cloudinary.uploader.destroy = async publicId => {
  assert.ok(assets.delete(publicId), 'Tried to delete an unknown test asset');
  return { result: 'ok' };
};

const createTransport = nodemailer.createTransport.bind(nodemailer);
nodemailer.createTransport = () => {
  const transport = createTransport({ streamTransport: true, buffer: true });
  return {
    async sendMail(message) {
      if (message.to === 'unavailable@example.test') throw new Error('Simulated SMTP rejection');
      return transport.sendMail(message);
    }
  };
};

const mailboxMessage = [
  'From: Mock Sender <mock-sender@example.test>',
  'To: contact@syedmuzzamilali.me',
  'Subject: Mock mailbox import',
  'Message-ID: <mock-mailbox-message@example.test>',
  'Date: Mon, 01 Jun 2026 12:00:00 +0000',
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset=UTF-8',
  '', 'This message came from the mock inbox.'
].join('\r\n');

imap.connect = async () => Object.assign(new EventEmitter(), {
  async openBox(name) { assert.equal(name, 'INBOX'); },
  async search() { return [{ attributes: { uid: 1 }, parts: [{ which: '', body: mailboxMessage }] }]; },
  end() {}
});

axios.defaults.adapter = async config => {
  const endpoint = `${config.method} ${config.url}`;
  const responses = {
    'get https://api.github.com/users/portfolio-fixture': { login: 'portfolio-fixture', public_repos: 1 },
    'get https://api.github.com/users/portfolio-fixture/repos': [{ id: 1, name: 'demo-project' }],
    'post https://api.github.com/graphql': {
      data: { user: { contributionsCollection: { contributionCalendar: {
        totalContributions: 3,
        weeks: [{ contributionDays: [{ date: '2026-06-01', contributionCount: 3, weekday: 1 }] }]
      } } } }
    }
  };
  if (!Object.hasOwn(responses, endpoint)) throw new Error(`Unexpected provider request in integration test: ${endpoint}`);
  return { config, data: responses[endpoint], headers: {}, status: 200, statusText: 'OK' };
};

tesseract.createWorker = async () => ({
  async recognize(buffer) {
    assert.ok(buffer.length, 'OCR received an empty document');
    return { data: { text: 'Specialization Modern Web Development This course was issued by Google on June 1, 2026.' } };
  }
});
