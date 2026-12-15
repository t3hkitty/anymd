import React, { useEffect, useState } from 'react';
import {
  SANDBOX_PRESETS,
  generateSandboxDbForPreset,
  previewSandboxRoleAccess,
  type SandboxPresetId,
  type SandboxRole,
} from '../testing/sandboxBuilderEngine';

export interface SandboxBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSandboxGenerated?: (dbName: string, records: { path: string; title: string; yaml: string }[]) => void;
}

const ROLES: SandboxRole[] = ['creator', 'it_crowd', 'accounting_client', 'staff'];

export const SandboxBuilderModal: React.FC<SandboxBuilderModalProps> = ({
  isOpen,
  onClose,
  onSandboxGenerated,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [presetId, setPresetId] = useState<SandboxPresetId>('tp_roll');
  const [funIcons, setFunIcons] = useState<boolean>(true);
  const [previewRole, setPreviewRole] = useState<SandboxRole>('creator');
  const [generatedResult, setGeneratedResult] = useState<ReturnType<
    typeof generateSandboxDbForPreset
  > | null>(null);
  const [frameIdx, setFrameIdx] = useState<number>(0);

  useEffect(() => {
    if (!generatedResult?.visual || generatedResult.visual.mode !== 'bunny') return;
    const timer = setInterval(() => {
      setFrameIdx((i) => (i + 1) % generatedResult.visual!.frames.length);
    }, 550);
    return () => clearInterval(timer);
  }, [generatedResult]);

  if (!isOpen) return null;

  const preset = SANDBOX_PRESETS.find((p) => p.id === presetId) || SANDBOX_PRESETS[0];
  const rolePreview = previewSandboxRoleAccess(preset, previewRole);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-[#8B5CF6]/50 bg-[#151221] p-5 text-slate-100 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
          <div>
            <h2 className="text-base font-bold text-[#C4B5FD]">
              Guided Sandbox Builder (Step {step} of 3)
            </h2>
            <p className="text-[11px] text-slate-400">
              1. Pick Extension / Plugin &rarr; 2. Review &amp; Toggle Permissions &rarr; 3. Generate Sample DB &amp; Inspect
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-neutral-700 px-2.5 py-1 text-xs text-slate-300"
          >
            Close
          </button>
        </div>

        {step === 1 && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {SANDBOX_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPresetId(p.id)}
                  className={`rounded-lg border p-2.5 text-left text-xs transition ${
                    presetId === p.id
                      ? 'border-[#8B5CF6] bg-[#8B5CF6]/20 text-white'
                      : 'border-neutral-800 bg-[#0d0b14] text-slate-300 hover:border-[#8B5CF6]/50'
                  }`}
                >
                  <div className="font-semibold">{p.label}</div>
                  <div className="font-mono text-[10px] text-slate-400">{p.dbName}</div>
                </button>
              ))}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="rounded-lg bg-[#8B5CF6] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#7C3AED]"
              >
                Next: Review Permissions &rarr;
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-neutral-800 bg-[#0d0b14] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#C4B5FD]">{preset.dbName}</span>
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={funIcons}
                    onChange={(e) => setFunIcons(e.target.checked)}
                    className="accent-[#8B5CF6]"
                  />
                  <span>funIcons (Uncheck for Suit Mode)</span>
                </label>
              </div>
              <div className="font-mono text-[11px] text-slate-300">
                R: {preset.readRoles.length ? preset.readRoles.join(', ') : 'none'} · RW:{' '}
                {preset.writeRoles.length ? preset.writeRoles.join(', ') : 'none'}
              </div>
              {!preset.linked && (
                <div className="rounded border border-amber-500/50 bg-amber-950/30 p-2 text-amber-200">
                  Warning: Creating a DB for an unlinked extension grants <strong>no R/RW privileges</strong>.
                </div>
              )}
            </div>

            <div className="rounded-lg border border-neutral-800 bg-[#0d0b14] p-3 space-y-2">
              <div className="font-semibold text-[#C4B5FD]">Live Role / Permission Preview</div>
              <div className="flex flex-wrap gap-1.5">
                {ROLES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setPreviewRole(r)}
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                      previewRole === r
                        ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-200'
                        : 'border-neutral-700 text-slate-300'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <div className="font-mono text-[11px] text-slate-200">
                Status: {rolePreview.statusCode} · Read: {rolePreview.canRead ? 'ALLOW' : '403'} · Write:{' '}
                {rolePreview.canWrite ? 'ALLOW' : '403'} · private_notes: {rolePreview.privateNotesPreview}
              </div>
            </div>

            <div className="flex justify-between">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="rounded border border-neutral-700 px-3 py-1.5 text-slate-300"
              >
                &larr; Back
              </button>
              <button
                type="button"
                onClick={() => {
                  const res = generateSandboxDbForPreset(preset.id, {
                    generateAnyway: false,
                    funIcons,
                  });
                  setGeneratedResult(res);
                  if (res.ok && onSandboxGenerated) {
                    onSandboxGenerated(res.dbName, res.records);
                  }
                  setStep(3);
                }}
                className="rounded-lg bg-[#8B5CF6] px-4 py-1.5 font-bold text-white hover:bg-[#7C3AED]"
              >
                Generate Sample DB &rarr;
              </button>
            </div>
          </div>
        )}

        {step === 3 && generatedResult && (
          <div className="space-y-3 text-xs">
            {generatedResult.warning && (
              <div className="rounded-lg border border-amber-500/50 bg-amber-950/30 p-3 text-amber-200 space-y-2">
                <div>{generatedResult.warning}</div>
                {!generatedResult.ok && (
                  <button
                    type="button"
                    onClick={() => {
                      const forced = generateSandboxDbForPreset(preset.id, {
                        generateAnyway: true,
                        funIcons,
                      });
                      setGeneratedResult(forced);
                    }}
                    className="rounded bg-amber-600 px-3 py-1 font-bold text-white hover:bg-amber-500"
                  >
                    Generate Anyway
                  </button>
                )}
              </div>
            )}

            {generatedResult.visual && generatedResult.visual.mode === 'bunny' && (
              <pre className="rounded-lg border border-[#8B5CF6]/40 bg-[#0d0b14] p-3 font-mono text-xs text-pink-300">
                {generatedResult.visual.frames[frameIdx]}
              </pre>
            )}
            {generatedResult.visual && generatedResult.visual.mode === 'suit' && (
              <div className="rounded-lg border border-rose-500/50 bg-rose-950/30 p-2 font-mono text-xs text-rose-200">
                {generatedResult.visual.badge}
              </div>
            )}

            {generatedResult.records.length > 0 && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3 space-y-1">
                <div className="font-bold text-emerald-300">
                  Generated {generatedResult.dbName} ({generatedResult.records.length} live record(s)) ✓
                </div>
                {generatedResult.records.map((rec) => (
                  <div key={rec.path} className="font-mono text-[10px] text-slate-300">
                    {rec.path} — {rec.title}
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-between">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="rounded border border-neutral-700 px-3 py-1.5 text-slate-300"
              >
                &larr; Back
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-emerald-600 px-4 py-1.5 font-bold text-white hover:bg-emerald-500"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
