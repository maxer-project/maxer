import { EventEmitter } from 'node:events';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';

const require = createRequire(import.meta.url);
const https = require('node:https');
const dns = require('node:dns/promises');
const originalLookup = dns.lookup.bind(dns);
const host = process.env.MAXER_TEST_PUBLIC_PAGE_HOST;
const marker = process.env.MAXER_TEST_PUBLIC_PAGE_MARKER;
const blockFile = process.env.MAXER_TEST_PUBLIC_PAGE_BLOCK_FILE;
const requestLog = process.env.MAXER_TEST_PUBLIC_PAGE_REQUEST_LOG;
if (!host || !marker || !blockFile || !requestLog) throw new Error('Active-crawl test HTTP fixture is not configured.');

dns.lookup = async (hostname, options) => {
  if (String(hostname).toLowerCase() === host.toLowerCase()) {
    return [{ address: '93.184.216.34', family: 4 }];
  }
  return originalLookup(hostname, options);
};

https.request = (input, options, callback) => {
  const url = new URL(String(input));
  const request = new EventEmitter();
  request.setTimeout = () => {};
  request.destroy = (error) => {
    if (error) request.emit('error', error);
    request.emit('close');
  };
  request.end = () => {
    appendFileSync(requestLog, JSON.stringify({ path: url.pathname, blocked: url.pathname === '/jobs/store-associate-1' && existsSync(blockFile) }) + '\\n', { mode: 0o600 });
    if (url.hostname.toLowerCase() !== host.toLowerCase()) {
      request.emit('error', new Error('Test fixture refused an unexpected host.'));
      return;
    }
    if (url.pathname === '/jobs/store-associate-1' && existsSync(blockFile)) {
      writeFileSync(marker, 'worker reached the in-flight job page\n', { mode: 0o600 });
      return;
    }
    let contentType = 'text/html; charset=utf-8';
    let body = '<html><body>Careers</body></html>';
    if (url.pathname === '/robots.txt') {
      contentType = 'text/plain; charset=utf-8';
      body = 'User-agent: *\nAllow: /\nSitemap: ' + url.origin + '/sitemap.xml\n';
    } else if (url.pathname === '/sitemap.xml') {
      contentType = 'application/xml; charset=utf-8';
      body = '<urlset><url><loc>' + url.origin + '/jobs/store-associate-1</loc></url></urlset>';
    } else if (url.pathname === '/careers') {
      body = '<html><head><title>Crash Fixture Retail Careers</title></head><body><a href="/jobs/store-associate-1">Store Associate</a></body></html>';
    } else if (url.pathname === '/jobs/store-associate-1') {
      const posting = {
        '@context': 'https://schema.org',
        '@type': 'JobPosting',
        identifier: 'active-crawl-crash-job-1',
        title: 'Store Associate',
        hiringOrganization: { '@type': 'Organization', name: 'Crash Fixture Retail' },
        jobLocation: { address: { addressLocality: 'Bloomington', addressRegion: 'MN', addressCountry: 'US' } },
        employmentType: 'FULL_TIME',
        description: 'Assist customers, restock shelves, maintain store presentation, and support daily retail operations.',
        datePosted: '2026-11-16',
        url: url.toString()
      };
      body = '<html><head><script type="application/ld+json">' +
        JSON.stringify(posting).replace(/<\//g, '<\\/') +
        '</script></head><body>Store Associate</body></html>';
    }
    const response = new EventEmitter();
    response.statusCode = 200;
    response.headers = { 'content-type': contentType, 'content-length': String(Buffer.byteLength(body)) };
    response.destroy = (error) => { if (error) response.emit('error', error); };
    callback(response);
    queueMicrotask(() => {
      response.emit('data', Buffer.from(body));
      response.emit('end');
      request.emit('close');
    });
  };
  return request;
};
syncBuiltinESMExports();
