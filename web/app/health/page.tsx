'use client';

import { useEffect, useState } from 'react';

interface HealthApiResponse {
  status?: string;
  services?: {
    database?: { status?: string };
    mlService?: { status?: string };
  };
}

export default function HealthPage() {
  const [mlStatus, setMlStatus] = useState<string>('Checking...');
  const [dbStatus, setDbStatus] = useState<string>('Checking...');

  useEffect(() => {
    let active = true;

    fetch('/api/health')
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Health endpoint returned ${response.status}`);
        }
        return (await response.json()) as HealthApiResponse;
      })
      .then((payload) => {
        if (!active) return;
        setMlStatus(payload.services?.mlService?.status ?? 'unavailable');
        setDbStatus(payload.services?.database?.status ?? 'unavailable');
      })
      .catch(() => {
        if (!active) return;
        setMlStatus('unavailable');
        setDbStatus('unavailable');
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-3xl font-bold text-slate-800">System Health</h2>
        <p className="text-slate-500 mt-1">Status of all Warden AI services</p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
          <div className="flex justify-between items-center">
            <h3 className="font-semibold text-slate-800">ML Service (FastAPI)</h3>
            <span
              className={`px-2 py-1 rounded text-xs font-medium ${
                mlStatus === 'ok' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
              }`}
            >
              {mlStatus === 'ok' ? 'Online' : mlStatus === 'Checking...' ? 'Checking' : 'Offline / Error'}
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-2">Provides ML models, SHAP, fairness metrics.</p>
          <div className="mt-4 text-xs font-mono bg-slate-50 p-2 rounded text-slate-600 break-words">
            Status detail: {mlStatus}
          </div>
        </div>

        <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
          <div className="flex justify-between items-center">
            <h3 className="font-semibold text-slate-800">Database (PostgreSQL)</h3>
            <span
              className={`px-2 py-1 rounded text-xs font-medium ${
                dbStatus === 'ok' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
              }`}
            >
              {dbStatus === 'ok' ? 'Online' : dbStatus === 'Checking...' ? 'Checking' : 'Offline / Error'}
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-2">Stores systems, assessments, and findings.</p>
          <div className="mt-4 text-xs font-mono bg-slate-50 p-2 rounded text-slate-600">
            Status detail: {dbStatus}
          </div>
        </div>
      </div>
    </div>
  );
}
