import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import { chromium } from 'playwright';

const web = process.env.BOOKSELF_SMOKE_WEB_URL ?? 'http://localhost:3000';
const api = process.env.BOOKSELF_SMOKE_API_URL ?? 'http://localhost:8080';
const diagnosticsDir = process.env.BOOKSELF_SMOKE_DIAGNOSTICS_DIR?.trim() ?? '';
const browser = await chromium.launch();
const page = await browser.newPage();

function sanitizeDiagnostics(text) {
  return String(text)
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]');
}

async function signUp() {
  await page.goto(web + '/login');
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click();
  await page.getByLabel('E-mail', { exact: true }).fill('smoke-' + randomUUID() + '@example.test');
  await page.getByLabel('Senha', { exact: true }).fill('SyntheticAccount-13!');
  await page.locator('form').getByRole('button', { name: 'Criar conta', exact: true }).click();
  await page.waitForURL((url) => new URL(url).pathname === '/');
  await page.getByRole('heading', { name: 'Sua biblioteca' }).waitFor();
  const request = page.waitForRequest(
    (candidate) =>
      candidate.url().startsWith(api + '/v1/books') &&
      candidate.headers().authorization?.startsWith('Bearer '),
  );
  await page.goto(web + '/books');
  const authorization = (await request).headers().authorization;
  return async (path, method = 'GET', body, status = 200) => {
    const response = await page.evaluate(
      async ({ url, method, authorization, body }) => {
        const reply = await globalThis.fetch(url, {
          method,
          headers: { Authorization: authorization, 'Content-Type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        return { status: reply.status, body: await reply.text() };
      },
      { url: api + path, method, authorization, body },
    );
    assert.equal(response.status, status, method + ' ' + path);
    return JSON.parse(response.body);
  };
}

try {
  await page.goto(web + '/');
  await page.waitForURL((url) => new URL(url).pathname === '/login');
  assert.equal(await page.getByText('Modo demonstração').count(), 0);
  const request = await signUp();
  const book = await request(
    '/v1/books',
    'POST',
    {
      title: 'Livro do teste',
      author: 'Autor sintético',
      totalPages: 100,
      format: 'physical',
      status: 'in_progress',
    },
    201,
  );
  const updated = await request('/v1/books/' + book.id, 'PATCH', { currentPage: 10 });
  assert.equal(updated.details.currentPage, 10);

  const plan = await request(
    '/v1/bible/plans',
    'POST',
    {
      name: 'Plano do teste',
      planType: 'sequential',
    },
    201,
  );
  await request('/v1/bible/plans/' + plan.id + '/chapters', 'PUT', {
    bookCode: 'GEN',
    chapters: [1],
    completed: true,
  });
  const savedPlan = await request('/v1/bible/plans/' + plan.id);
  assert.deepEqual(savedPlan.completedChapters.GEN, [1]);

  const media = await request(
    '/v1/media',
    'POST',
    {
      title: 'Filme do teste',
      type: 'movie',
      creator: 'Autoria sintética',
    },
    201,
  );
  await page.reload();
  await page.getByText(book.title, { exact: true }).first().waitFor();
  await page.goto(web + '/media?saved');
  await page.getByText(media.title, { exact: true }).first().waitFor();

  await page.goto(web + '/bible');
  await page.locator('p').filter({ hasText: plan.name }).first().waitFor();
  await page
    .getByRole('heading', { name: /1\s+de\s+1\.?189\s+capítulos\s+lidos/ })
    .first()
    .waitFor();

  await page.goto(web + '/account');
  await page.getByRole('button', { name: 'Sair da conta Firebase' }).click();
  await page.waitForURL((url) => new URL(url).pathname === '/login');
  await page.getByRole('button', { name: 'Criar conta', exact: true }).waitFor();
  const secondAccount = await signUp();
  await secondAccount('/v1/books/' + book.id, 'GET', undefined, 404);
  await secondAccount('/v1/bible/plans/' + plan.id, 'GET', undefined, 404);
  await secondAccount('/v1/media/' + media.id, 'GET', undefined, 404);
  assert.equal(await page.getByText(book.title, { exact: true }).count(), 0);
} catch (error) {
  if (diagnosticsDir) {
    mkdirSync(diagnosticsDir, { recursive: true });
    await page
      .screenshot({ path: join(diagnosticsDir, 'web-smoke-failure.png'), fullPage: true })
      .catch(() => {});
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
    writeFileSync(
      join(diagnosticsDir, 'web-smoke-error.txt'),
      sanitizeDiagnostics(`url=${page.url()}\n${message}\n`),
    );
  }
  throw error;
} finally {
  await browser.close();
}
