import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import NewSystemWizardPage from '@/app/systems/new/page';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    back: vi.fn(),
  }),
}));

describe('NewSystemWizardPage Component', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders Step 1 initially with title and progress stepper', () => {
    render(<NewSystemWizardPage />);
    expect(screen.getByText('Register AI System')).toBeDefined();
    expect(screen.getByText('Step 1: System Identification & Purpose')).toBeDefined();
    expect(screen.getByLabelText(/System Name/i)).toBeDefined();
    expect(screen.getByLabelText(/System Purpose/i)).toBeDefined();
  });

  it('shows inline validation errors when submitting empty step 1', async () => {
    render(<NewSystemWizardPage />);
    const continueBtn = screen.getByRole('button', { name: /Continue to Step 2/i });
    fireEvent.click(continueBtn);

    await waitFor(() => {
      expect(screen.getByText('System name must be at least 3 characters')).toBeDefined();
      expect(screen.getByText(/Purpose must be at least 10 characters/i)).toBeDefined();
      expect(screen.getByText(/Intended use must be at least 10 characters/i)).toBeDefined();
      expect(screen.getByText(/Owner or responsible team name is required/i)).toBeDefined();
    });
  });

  it('prefills HR Recruitment AI demo data on prefill click', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/samples/hr_recruitment.csv')) {
        return new Response('name,gender\nCandidate,woman', { status: 200 });
      }
      return new Response(JSON.stringify({ data: { suggestedTier: 'high', rationale: 'Risk tier' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }));
    render(<NewSystemWizardPage />);
    const prefillBtn = screen.getByRole('button', { name: /Prefill HR AI Demo/i });
    fireEvent.click(prefillBtn);

    const nameInput = screen.getByLabelText(/System Name/i) as HTMLInputElement;
    const ownerInput = screen.getByLabelText(/Responsible Owner/i) as HTMLInputElement;
    await waitFor(() => {
      expect(nameInput.value).toBe('HR Recruitment AI');
      expect(ownerInput.value).toBe('People Operations & AI Team');
    });
  });

  it('restores the saved wizard step after refresh', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: { suggestedTier: 'high', rationale: 'Risk tier' } })));
    localStorage.setItem('warden_wizard_intake_draft_v1', JSON.stringify({
      currentStep: 2,
      maxAccessibleStep: 3,
      step2: {
        modelType: 'tabular_classifier',
        domainContext: 'hiring',
        sensitiveAttributes: ['gender'],
        riskTier: 'high',
        suggestedRiskTier: 'high',
        riskRationale: 'Hiring is a high-risk domain.',
      },
    }));

    render(<NewSystemWizardPage />);

    await waitFor(() => {
      expect(screen.getByText('Step 2: Model Architecture & Risk Context')).toBeDefined();
    });
  });
});
