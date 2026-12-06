import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const SAMPLE_DATA_DIR = path.resolve(__dirname, '..', '..', 'sample_data');

async function createHrSystemViaWizard(
  page: import('@playwright/test').Page,
  systemName: string,
) {
  await page.goto('/systems/new');
  await expect(page.getByRole('heading', { name: /Register AI System/i })).toBeVisible();

  await page.locator('input[name="name"]').fill(systemName);
  await page
    .locator('textarea[name="description"]')
    .fill('Applicant screening assistant for early-stage recruitment triage.');
  await page
    .locator('textarea[name="purpose"]')
    .fill('Screen candidate resumes and rank them for recruiter review.');
  await page
    .locator('textarea[name="intendedUse"]')
    .fill('Assist recruiters in initial applicant review and shortlist planning.');
  await page.locator('input[name="owner"]').fill('talent-ops');
  await page.getByRole('button', { name: /Continue to Step 2/i }).click();

  await page.locator('select[name="modelType"]').selectOption('tabular_classifier');
  await page.locator('input[name="domainContext"]').fill('hiring');
  for (const attr of ['gender', 'age']) {
    const unselectedBtn = page.getByRole('button', { name: new RegExp(`^\\+\\s*${attr}$`, 'i') });
    if (await unselectedBtn.isVisible()) {
      await unselectedBtn.click();
    }
    await expect(
      page.getByRole('button', { name: new RegExp(`^✓\\s*${attr}$`, 'i') }),
    ).toBeVisible();
  }
  await page.locator('select[name="riskTier"]').selectOption('high');
  await page.getByRole('button', { name: /Continue to Step 3/i }).click();

  const fileInputs = page.locator('input[type="file"]');
  await fileInputs.nth(0).setInputFiles(path.join(SAMPLE_DATA_DIR, 'hr_recruitment.csv'));
  await fileInputs.nth(1).setInputFiles(path.join(SAMPLE_DATA_DIR, 'hr_model.joblib'));
  await fileInputs.nth(2).setInputFiles(path.join(SAMPLE_DATA_DIR, 'hr_model_card.md'));
  await page.getByRole('button', { name: /Continue to Review/i }).click();

  await page.getByRole('button', { name: /Create Assessment & Register/i }).click();
  await page.waitForURL(/\/systems\/[^/]+$/);
  await expect(page.getByRole('heading', { name: systemName })).toBeVisible();
}

test.describe('HR Recruitment AI End-to-End Journey', () => {
  test('registers HR system, runs full assessment with opt-in security, inspects governance, and downloads valid PDF', async ({
    page,
  }) => {
    const uniqueSystemName = `HR Recruitment AI E2E ${Date.now()}`;
    await createHrSystemViaWizard(page, uniqueSystemName);

    const securityPosts: string[] = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('/run/security')) {
        securityPosts.push(req.url());
      }
    });

    const securityConsentCheckbox = page.getByRole('checkbox', {
      name: /Authorize controlled mock security scan/i,
    });
    await expect(securityConsentCheckbox).not.toBeChecked();
    await securityConsentCheckbox.check();
    await expect(securityConsentCheckbox).toBeChecked();

    await page.getByRole('button', { name: /Run full assessment/i }).click();

    await expect(page.getByRole('progressbar')).toBeVisible();
    await expect(
      page.getByRole('status').filter({ hasText: /Assessment completed/i }),
    ).toBeVisible({
      timeout: 60_000,
    });
    expect(securityPosts.length).toBe(1);

    await expect(page.getByTestId('score-coverage')).toContainText(/% coverage/i);
    await expect(page.getByText(/Not assessed/i)).toHaveCount(0);

    await page.getByRole('tab', { name: 'Governance' }).click();
    await expect(page.getByRole('heading', { name: /Governance/i })).toBeVisible();
    await page.getByRole('tab', { name: 'Overview' }).click();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('link', { name: /Download report \(PDF\)/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename().toLowerCase()).toContain('.pdf');

    const downloadedPath = await download.path();
    expect(downloadedPath).toBeTruthy();
    if (downloadedPath) {
      const pdfBytes = await readFile(downloadedPath);
      expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    }
  });

  test('does not execute security scan without explicit user consent and handles incomplete failure cleanly', async ({
    page,
  }) => {
    const uniqueSystemName = `HR Consent & Failure E2E ${Date.now()}`;
    await createHrSystemViaWizard(page, uniqueSystemName);

    const securityPosts: string[] = [];
    const scorePosts: string[] = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('/run/security')) {
        securityPosts.push(req.url());
      }
      if (req.method() === 'POST' && req.url().endsWith('/score')) {
        scorePosts.push(req.url());
      }
    });

    // Inject a 503 failure on M2 data-risk to verify incomplete assessments never mark completed
    await page.route('**/api/assessments/*/run/data-risk', async (route) => {
      if (route.request().method() === 'POST') {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: { message: 'ML service temporarily unavailable during E2E check' },
          }),
        });
        return;
      }
      await route.continue();
    });

    await expect(
      page.getByRole('checkbox', { name: /Authorize controlled mock security scan/i }),
    ).not.toBeChecked();

    await page.getByRole('button', { name: /Run full assessment/i }).click();

    const alert = page
      .getByRole('alert')
      .filter({ hasText: /ML service temporarily unavailable during E2E check/i });
    await expect(alert).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();

    expect(securityPosts).toHaveLength(0);
    expect(scorePosts).toHaveLength(0);
    await expect(page.getByRole('link', { name: /Download report \(PDF\)/i })).toHaveCount(0);
  });
});
