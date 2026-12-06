'use client';

import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import type { UserSettingsValues } from '@/lib/user-settings';

const defaultUserSettings: UserSettingsValues = {
  maxRiskScore: 55,
  disparateImpactThreshold: 0.8,
  autoBlockDeployment: true,
  requireAuditorSignoff: true,
  emailAlerts: true,
  artifactRetentionDays: 90,
};

export default function SettingsPage() {
  const [settings, setSettings] = useState<UserSettingsValues>(defaultUserSettings);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/settings')
      .then(async (response) => {
        const body = await response.json() as { data?: UserSettingsValues; error?: { message?: string } };
        if (!response.ok || !body.data) throw new Error(body.error?.message ?? 'Unable to load your settings.');
        return body.data;
      })
      .then((data) => {
        if (active) setSettings(data);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load your settings.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const updateSetting = <K extends keyof UserSettingsValues>(key: K, value: UserSettingsValues[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
    setSaved(false);
  };

  const saveSettings = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const body = await response.json() as { data?: UserSettingsValues; error?: { message?: string } };
      if (!response.ok || !body.data) throw new Error(body.error?.message ?? 'Unable to save your settings.');
      setSettings(body.data);
      setSaved(true);
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save your settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8 max-w-[1360px] mx-auto pb-16">
      <header>
        <h1 className="font-serif text-3xl md:text-4xl font-bold tracking-tight text-[#2A0913]">Settings</h1>
        <p className="text-[#6B5A5F] text-sm mt-1">
          Personal risk, governance, notification, and artifact-retention preferences.
        </p>
      </header>

      {error && (
        <p role="alert" className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl p-4">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-4">
          Your personal settings were saved.
        </p>
      )}
      {loading ? (
        <p role="status" className="text-sm text-[#6B5A5F]">Loading your settings…</p>
      ) : (
        <form
          onSubmit={(event) => void saveSettings(event)}
          className="space-y-6 max-w-2xl bg-white p-7 rounded-2xl border border-[#E8DFD5] shadow-xs"
        >
          <div>
            <h2 className="font-serif text-xl font-bold text-[#2A0913]">Your preferences</h2>
            <p className="text-xs text-[#6B5A5F] mt-1">
              These values are private to your signed-in account and do not change another user’s settings.
            </p>
          </div>

          <div className="space-y-5 text-xs">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="max-risk-score" className="font-semibold text-[#2A0913]">Maximum target risk score</label>
                <span className="font-mono font-bold text-[#4A101D] text-sm">{settings.maxRiskScore} / 100</span>
              </div>
              <input
                id="max-risk-score"
                type="range"
                min="0"
                max="100"
                value={settings.maxRiskScore}
                onChange={(event) => updateSetting('maxRiskScore', Number(event.target.value))}
                className="w-full accent-[#4A101D]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="impact-threshold" className="font-semibold text-[#2A0913]">Disparate impact fairness floor</label>
                <span className="font-mono font-bold text-[#4A101D] text-sm">
                  {settings.disparateImpactThreshold.toFixed(2)}
                </span>
              </div>
              <input
                id="impact-threshold"
                type="range"
                min="0.5"
                max="1"
                step="0.05"
                value={settings.disparateImpactThreshold}
                onChange={(event) => updateSetting('disparateImpactThreshold', Number(event.target.value))}
                className="w-full accent-[#4A101D]"
              />
            </div>

            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoBlockDeployment}
                onChange={(event) => updateSetting('autoBlockDeployment', event.target.checked)}
                className="w-4 h-4 accent-[#4A101D]"
              />
              <span className="font-semibold text-[#2A0913]">Flag high-severity findings for remediation</span>
            </label>
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.requireAuditorSignoff}
                onChange={(event) => updateSetting('requireAuditorSignoff', event.target.checked)}
                className="w-4 h-4 accent-[#4A101D]"
              />
              <span className="font-semibold text-[#2A0913]">Require reviewer sign-off for high-risk systems</span>
            </label>
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.emailAlerts}
                onChange={(event) => updateSetting('emailAlerts', event.target.checked)}
                className="w-4 h-4 accent-[#4A101D]"
              />
              <span className="font-semibold text-[#2A0913]">Enable email alerts for high-risk audits</span>
            </label>

            <div>
              <label htmlFor="artifact-retention" className="block font-semibold text-[#2A0913] mb-1.5">
                Artifact retention preference
              </label>
              <select
                id="artifact-retention"
                value={settings.artifactRetentionDays}
                onChange={(event) => updateSetting('artifactRetentionDays', Number(event.target.value))}
                className="w-full px-4 py-2 text-sm bg-white border border-[#D5C7B8] rounded-xl text-[#2A0913]"
              >
                <option value="90">90 days</option>
                <option value="180">180 days</option>
                <option value="365">365 days</option>
              </select>
              <p className="text-[11px] text-[#6B5A5F] mt-1">This preference is stored; automated deletion is not configured.</p>
            </div>
          </div>

          <div className="pt-4 border-t border-[#F0E8DF] flex items-center justify-between gap-4">
            <p className="text-[11px] text-[#6B5A5F]">API keys and shared workspace access are not enabled.</p>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#4A101D] hover:bg-[#5F1525] text-white rounded-xl text-xs font-semibold disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
